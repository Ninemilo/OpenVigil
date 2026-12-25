"""Trusted process launches, tree identity and containment shared by roles and commands."""

from __future__ import annotations

import asyncio
import ctypes
import os
import subprocess  # nosec B404
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from windops_backend.operations.load_resources import (
    ProcessIdentity,
    ResourceObservationError,
    read_process,
)

MAX_MEMBERS = 64


class ProcessControlError(RuntimeError):
    """Safe fixed code only; argv, environment and private logs never escape."""


@dataclass(frozen=True, slots=True)
class TrustedLaunch:
    argv: tuple[str, ...] = field(repr=False)
    cwd: Path = field(repr=False)
    env: Mapping[str, str] = field(repr=False)
    private_log: Path = field(repr=False)


def _validate_trusted_launch(launch: TrustedLaunch, workspace: Path) -> None:
    if (
        not isinstance(launch.argv, tuple)
        or not 1 <= len(launch.argv) <= 64
        or any(not isinstance(arg, str) or "\0" in arg for arg in launch.argv)
        or sum(len(arg) for arg in launch.argv) > 32_000
        or not Path(launch.argv[0]).is_absolute()
        or not Path(launch.argv[0]).is_file()
        or len(launch.env) > 512
        or any(
            not isinstance(key, str)
            or not isinstance(value, str)
            or "\0" in key + value
            or "=" in key
            or len(key + value) > 32_767
            for key, value in launch.env.items()
        )
    ):
        raise ValueError("INVALID_TRUSTED_LAUNCH")
    for path in (launch.cwd, launch.private_log):
        if not path.is_absolute() or not path.resolve().is_relative_to(workspace):
            raise ValueError("PROCESS_PATH_OUTSIDE_WORKSPACE")
        for parent in (path, *path.parents):
            if parent.is_symlink() or parent.is_junction():
                raise ValueError("PROCESS_LINKED_PATH")
            if parent == workspace:
                break


class _BasicLimits(ctypes.Structure):
    _fields_ = [
        ("process_time", ctypes.c_int64),
        ("job_time", ctypes.c_int64),
        ("flags", ctypes.c_uint32),
        ("minimum_working_set", ctypes.c_size_t),
        ("maximum_working_set", ctypes.c_size_t),
        ("active_process_limit", ctypes.c_uint32),
        ("affinity", ctypes.c_size_t),
        ("priority_class", ctypes.c_uint32),
        ("scheduling_class", ctypes.c_uint32),
    ]


class _IoCounters(ctypes.Structure):
    _fields_ = [
        (name, ctypes.c_uint64)
        for name in (
            "read_operations",
            "write_operations",
            "other_operations",
            "read_bytes",
            "write_bytes",
            "other_bytes",
        )
    ]


class _ExtendedLimits(ctypes.Structure):
    _fields_ = [
        ("basic", _BasicLimits),
        ("io", _IoCounters),
        ("process_memory", ctypes.c_size_t),
        ("job_memory", ctypes.c_size_t),
        ("peak_process_memory", ctypes.c_size_t),
        ("peak_job_memory", ctypes.c_size_t),
    ]


class _JobPids(ctypes.Structure):
    _fields_ = [
        ("assigned", ctypes.c_uint32),
        ("count", ctypes.c_uint32),
        ("pids", ctypes.c_size_t * MAX_MEMBERS),
    ]


class _WindowsJob:
    def __init__(self) -> None:
        loader = getattr(ctypes, "WinDLL", None)
        if not callable(loader):
            raise ProcessControlError("PROCESS_PLATFORM_UNSUPPORTED")
        self.api: Any = loader("kernel32", use_last_error=True)
        signatures = {
            "CreateJobObjectW": ((ctypes.c_void_p, ctypes.c_wchar_p), ctypes.c_void_p),
            "SetInformationJobObject": (
                (ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32),
                ctypes.c_int,
            ),
            "AssignProcessToJobObject": ((ctypes.c_void_p, ctypes.c_void_p), ctypes.c_int),
            "QueryInformationJobObject": (
                (ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32, ctypes.c_void_p),
                ctypes.c_int,
            ),
            "TerminateJobObject": ((ctypes.c_void_p, ctypes.c_uint32), ctypes.c_int),
            "CloseHandle": ((ctypes.c_void_p,), ctypes.c_int),
            "OpenProcess": ((ctypes.c_uint32, ctypes.c_int, ctypes.c_uint32), ctypes.c_void_p),
            "IsProcessInJob": ((ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p), ctypes.c_int),
        }
        for name, (arguments, result) in signatures.items():
            function = getattr(self.api, name)
            function.argtypes, function.restype = arguments, result
        self.handle: int | None = self.api.CreateJobObjectW(None, None)
        if not self.handle:
            raise ProcessControlError("JOB_CREATE_FAILED")
        limits = _ExtendedLimits()
        limits.basic.flags = 0x2000 | 0x8  # KILL_ON_JOB_CLOSE | ACTIVE_PROCESS; no breakaway.
        limits.basic.active_process_limit = MAX_MEMBERS
        if not self.api.SetInformationJobObject(
            self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)
        ):
            self.close()
            raise ProcessControlError("JOB_LIMITS_FAILED")

    def assign(self, process: subprocess.Popen[bytes]) -> None:
        handle = getattr(process, "_handle", None)  # CPython's retained native Popen handle.
        if handle is None or not self.api.AssignProcessToJobObject(self.handle, int(handle)):
            raise ProcessControlError("JOB_ASSIGNMENT_FAILED")

    def pids(self) -> tuple[int, ...]:
        if self.handle is None:
            return ()
        # An incomplete list within the fixed buffer can be transient during exit.
        # Only a complete snapshot can establish membership or an empty Job.
        for _ in range(2):
            result = _JobPids()
            if not self.api.QueryInformationJobObject(
                self.handle, 3, ctypes.byref(result), ctypes.sizeof(result), None
            ):
                raise ProcessControlError("JOB_MEMBERS_UNAVAILABLE")
            if max(result.assigned, result.count) > MAX_MEMBERS:
                raise ProcessControlError("JOB_MEMBER_BOUND_EXCEEDED")
            if result.count == result.assigned:
                return tuple(int(result.pids[index]) for index in range(result.count))
        raise ProcessControlError("JOB_MEMBER_BOUND_EXCEEDED")

    def terminate(self) -> None:
        if self.handle is not None and not self.api.TerminateJobObject(self.handle, 137):
            raise ProcessControlError("JOB_TERMINATION_FAILED")

    def contains(self, pid: int) -> bool:
        process = self.api.OpenProcess(0x1000, False, pid)
        if not process:
            get_error = getattr(ctypes, "get_last_error", None)
            if callable(get_error) and get_error() == 87:
                return False
            raise ProcessControlError("JOB_MEMBER_IDENTITY_UNAVAILABLE")
        try:
            contained = ctypes.c_int()
            if not self.api.IsProcessInJob(process, self.handle, ctypes.byref(contained)):
                raise ProcessControlError("JOB_MEMBER_IDENTITY_UNAVAILABLE")
            return bool(contained.value)
        finally:
            if not self.api.CloseHandle(process):
                raise ProcessControlError("PROCESS_HANDLE_CLOSE_FAILED")

    def close(self) -> None:
        if self.handle is not None:
            if not self.api.CloseHandle(self.handle):
                raise ProcessControlError("JOB_CLOSE_FAILED")
            self.handle = None


class _ProcessTree(Protocol):
    process: subprocess.Popen[bytes]
    identity: ProcessIdentity


def _verify_root(owned: _ProcessTree) -> None:
    if owned.process.pid != owned.identity.pid:
        raise ProcessControlError("PROCESS_IDENTITY_CHANGED")
    if owned.process.poll() is None:
        try:
            read_process(owned.identity)
        except ResourceObservationError as exc:
            raise ProcessControlError("PROCESS_IDENTITY_CHANGED") from exc


def _posix(name: str, *arguments: int) -> int | None:
    operation = getattr(os, name, None)
    if not callable(operation):
        raise ProcessControlError("PROCESS_PLATFORM_UNSUPPORTED")
    value = operation(*arguments)
    return int(value) if value is not None else None


def _linux_members(owned: _ProcessTree) -> tuple[int, ...]:
    _verify_root(owned)
    if owned.process.poll() is not None:
        # The guardian exits normally only after its adopted children are reaped.
        # An unexpectedly dead guardian cannot establish future group ownership.
        if owned.process.returncode == 0:
            return ()
        raise ProcessControlError("GUARDIAN_EXITED_UNEXPECTEDLY")
    pending = [owned.process.pid]
    seen: set[int] = set()
    while pending:
        pid = pending.pop()
        if pid in seen:
            continue
        if len(seen) >= MAX_MEMBERS:
            raise ProcessControlError("PROCESS_MEMBER_BOUND_EXCEEDED")
        seen.add(pid)
        try:
            if (
                _posix("getsid", pid) != owned.process.pid
                or _posix("getpgid", pid) != owned.process.pid
            ):
                raise ProcessControlError("PROCESS_CONTAINMENT_CHANGED")
            raw = Path(f"/proc/{pid}/task/{pid}/children").read_text(encoding="ascii")
        except ProcessLookupError:
            continue
        except FileNotFoundError:
            continue
        if len(raw) > 4096:
            raise ProcessControlError("PROCESS_MEMBER_BOUND_EXCEEDED")
        pending.extend(int(value) for value in raw.split())
    return tuple(sorted(seen))


async def _finish_despite_cancellation[T](task: asyncio.Task[T]) -> tuple[T, bool]:
    cancelled = False
    while True:
        try:
            return await asyncio.shield(task), cancelled
        except asyncio.CancelledError:
            if task.done() and task.cancelled():
                raise
            cancelled = True

"""Decode container identities and rounded Docker CLI metrics for owned service runs."""

from __future__ import annotations

import json
import re
from datetime import datetime
from decimal import ROUND_CEILING, Decimal
from typing import Any

from windops_backend.operations.load_services_resources import ContainerRole, ContainerSample

_ROLE_ORDER: tuple[ContainerRole, ...] = ("postgres", "redis", "minio", "neo4j")


class StackError(RuntimeError):
    """Only a fixed safe code reaches the public report."""


def _container_identity(entry: dict[str, Any]) -> tuple[str, str, str, str, int]:
    """Freeze both immutable container and running-instance identity."""
    state = entry.get("State")
    if not isinstance(state, dict) or state.get("Running") is not True:
        raise StackError("STACK_CONTAINER_NOT_RUNNING")
    cid, image, created = entry.get("Id"), entry.get("Image"), entry.get("Created")
    started, pid = state.get("StartedAt"), state.get("Pid")
    if (
        not isinstance(cid, str)
        or re.fullmatch(r"[0-9a-f]{64}", cid) is None
        or not isinstance(image, str)
        or re.fullmatch(r"sha256:[0-9a-f]{64}", image) is None
        or not isinstance(created, str)
        or not isinstance(started, str)
        or type(pid) is not int
        or pid <= 0
    ):
        raise StackError("STACK_CONTAINER_IDENTITY_INVALID")
    for value in (created, started):
        try:
            stamp = datetime.fromisoformat(value)
            if len(value) > 40 or stamp.utcoffset() is None or stamp.year < 2000:
                raise ValueError()
        except ValueError:
            raise StackError("STACK_CONTAINER_IDENTITY_INVALID") from None
    return cid, image, created, started, pid


def _memory_bytes(value: Any) -> int:
    # Docker CLI formats memory in human-readable units. These are converted
    # rounded display values, not exact raw engine counters. Keep that provenance.
    if not isinstance(value, str):
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    match = re.fullmatch(
        r"([0-9]{1,16}(?:\.[0-9]{1,9})?)\s*(B|kB|KB|MB|GB|TB|KiB|MiB|GiB|TiB)", value
    )
    if match is None:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    scales = {
        "B": 1,
        "kB": 1000,
        "KB": 1000,
        "MB": 1000**2,
        "GB": 1000**3,
        "TB": 1000**4,
        "KiB": 1024,
        "MiB": 1024**2,
        "GiB": 1024**3,
        "TiB": 1024**4,
    }
    count = int((Decimal(match[1]) * scales[match[2]]).to_integral_value(rounding=ROUND_CEILING))
    if count > 1024**5:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    return count


def _memory_usage(value: Any) -> int:
    if not isinstance(value, str) or len(value) > 100 or value.count("/") != 1:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    usage, limit = (_memory_bytes(part.strip()) for part in value.split("/"))
    if limit <= 0 or usage > limit:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    return usage


def _cpu_percent(value: Any) -> float:
    if not isinstance(value, str) or re.fullmatch(r"[0-9]{1,7}(?:\.[0-9]{1,9})?%", value) is None:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    number = Decimal(value[:-1])
    if number > 1_000_000:
        raise StackError("STACK_CONTAINER_METRICS_INVALID")
    return float(number)


def _parse_container_stats(
    text: str, containers: dict[str, str], observed_at: datetime
) -> dict[str, ContainerSample]:
    rows = text.splitlines()
    if len(rows) != 4:
        raise StackError("STACK_CONTAINER_METRICS_MISSING")
    samples: dict[str, ContainerSample] = {}
    by_id = {containers[role]: role for role in _ROLE_ORDER}
    for line in rows:
        row = json.loads(line)
        if not isinstance(row, dict):
            raise StackError("STACK_CONTAINER_METRICS_INVALID")
        cid = row.get("ID")
        if not isinstance(cid, str) or cid not in by_id or cid in samples:
            raise StackError("STACK_CONTAINER_STATS_IDENTITY_MISMATCH")
        samples[cid] = ContainerSample(
            role=by_id[cid],
            container_id=cid,
            observed_at=observed_at,
            running=True,
            memory_working_set_bytes=_memory_usage(row.get("MemUsage")),
            cpu_percent=_cpu_percent(row.get("CPUPerc")),
        )
    return samples

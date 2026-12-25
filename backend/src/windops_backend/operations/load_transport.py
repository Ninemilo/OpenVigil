"""Shared load-test transport validation, private logging, strict JSON and task cleanup."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import re
import time
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from contextvars import ContextVar
from types import MappingProxyType
from urllib.parse import urlsplit

_HEADER_NAME = re.compile(r"[!#$%&'*+.^_`|~0-9A-Za-z-]+\Z")
_PATH = re.compile(
    r"/api/v1/(?:diagnoses|maintenance-plans|turbines|health/assessments|"
    r"scada/(?:history|measurements)|knowledge/(?:documents|parser-capabilities)|"
    r"turbines/[A-Za-z0-9_-]{1,128}/(?:health|scada)|"
    r"knowledge/documents/[A-Za-z0-9_-]{1,128}(?:/passages)?)\Z"
)
_PRIVATE_TRANSPORT = ContextVar("load_runner_private_transport", default=False)


def _private_map(values: Mapping[str, str], *, headers: bool = False) -> Mapping[str, str]:
    if not isinstance(values, Mapping) or len(values) > 32:
        raise ValueError("invalid private request parameters")
    copied: dict[str, str] = {}
    total = 0
    for key, value in values.items():
        if not isinstance(key, str) or not isinstance(value, str):
            raise ValueError("invalid private request parameters")
        if (
            not key
            or len(key) > 128
            or len(value) > 4096
            or "\r" in key + value
            or "\n" in key + value
        ):
            raise ValueError("invalid private request parameters")
        total += len(key.encode("utf-8")) + len(value.encode("utf-8"))
        if headers and (
            _HEADER_NAME.fullmatch(key) is None
            or not value.isascii()
            or any(ord(char) < 32 or ord(char) == 127 for char in value)
            or key.lower() in {"host", "content-length", "transfer-encoding", "proxy-authorization"}
        ):
            raise ValueError("invalid private HTTP headers")
        copied[key] = value
    if total > 16 * 1024:
        raise ValueError("private request parameters exceed bound")
    return MappingProxyType(copied)


def _loopback_origin(origin: str) -> str:
    try:
        parts = urlsplit(origin)
        address = ipaddress.ip_address(parts.hostname or "")
        valid = (
            parts.scheme in {"http", "https"}
            and address.is_loopback
            and parts.port is not None
            and 0 < parts.port <= 65535
            and parts.username is None
            and parts.password is None
            and parts.path in {"", "/"}
            and not parts.query
            and not parts.fragment
            and not any(char.isspace() for char in origin)
            and "%" not in origin
        )
    except (ValueError, TypeError, AttributeError):
        valid = False
    if not valid:
        raise ValueError("an explicit literal loopback HTTP origin and port are required") from None
    return origin.rstrip("/")


class _HidePrivateTransport(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        return not _PRIVATE_TRANSPORT.get()


@contextmanager
def _quiet_transport() -> Iterator[set[asyncio.Task[None] | asyncio.Task[bool]]]:
    """Suppress SDK URL/header debug logs only in this execution's async context."""
    names = {
        "httpx",
        "httpcore",
        "httpcore.connection",
        "httpcore.connection_pool",
        "httpcore.http11",
        "httpcore.http2",
        "httpcore.proxy",
        "httpcore.http_proxy",
        "httpcore.socks_proxy",
    }
    names.update(name for name in logging.Logger.manager.loggerDict if name.startswith("httpcore."))
    loggers = [logging.getLogger(name) for name in names]
    guard = _HidePrivateTransport()
    for logger in loggers:
        logger.addFilter(guard)
    token = _PRIVATE_TRANSPORT.set(True)
    unsettled: set[asyncio.Task[None] | asyncio.Task[bool]] = set()

    def remove_when_settled(task: asyncio.Task[None] | asyncio.Task[bool] | None = None) -> None:
        if task is not None and not task.cancelled():
            task.exception()
        if all(task.done() for task in unsettled):
            for logger in loggers:
                logger.removeFilter(guard)

    try:
        yield unsettled
    finally:
        _PRIVATE_TRANSPORT.reset(token)
        for task in unsettled:
            task.add_done_callback(remove_when_settled)
        remove_when_settled()


async def _settle(
    tasks: Sequence[asyncio.Task[None] | asyncio.Task[bool]],
    *,
    deadline: float,
    cancel: bool,
    unsettled: set[asyncio.Task[None] | asyncio.Task[bool]],
) -> bool:
    if not tasks:
        return True
    if cancel:
        for task in tasks:
            if not task.done():
                task.cancel()
    done, pending = await asyncio.wait(tasks, timeout=max(0, deadline - time.perf_counter()))
    passed = not pending
    for task in done:
        if task.cancelled():
            passed = passed and cancel
        elif task.exception() is not None:
            passed = False
    for task in pending:
        task.cancel()
    # No unbounded gather after cancellation. The process owner must terminate a
    # misbehaving task that ignores cancellation; the public result fails cleanup.
    unsettled.update(pending)
    return passed


def _strict_json(raw: bytes) -> object:
    def no_constant(value: str) -> object:
        raise ValueError("nonfinite JSON value")

    def unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
        result: dict[str, object] = {}
        for key, value in pairs:
            if key in result:
                raise ValueError("duplicate JSON key")
            result[key] = value
        return result

    return json.loads(raw.decode("utf-8"), parse_constant=no_constant, object_pairs_hook=unique)

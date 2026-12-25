"""Validate document processing transitions and compute attempt durations."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from windops_backend.models import DomainEvent
from windops_backend.storage import OutboxEvent

MAX_EVENTS = 64


def _utc(value: datetime) -> datetime:
    # The production SQLite representation drops tzinfo from UTC DateTime.
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _time(value: datetime | None) -> str | None:
    return _utc(value).isoformat() if value is not None else None


def _duration(start: datetime | None, end: datetime | None, warnings: list[str]) -> float | None:
    if start is None or end is None:
        return None
    value = (_utc(end) - _utc(start)).total_seconds() * 1000
    if value < 0:
        warnings.append("clock_inconsistent")
        return None
    return value


def _positive_attempt(payload: dict[str, Any]) -> int | None:
    value = payload.get("attempt")
    return value if type(value) is int and 1 <= value <= MAX_EVENTS else None


def _timeline(
    events: list[DomainEvent],
    parse_job: OutboxEvent | None,
    index_job: OutboxEvent | None,
    accepted_at: datetime,
    indexed_at: datetime | None,
) -> dict[str, Any]:
    warnings: list[str] = []
    ordered = sorted(events, key=lambda row: row.sequence)
    if any(
        _utc(left.occurred_at) > _utc(right.occurred_at)
        for left, right in zip(ordered, ordered[1:], strict=False)
    ):
        warnings.append("clock_inconsistent")
    starts: dict[int, list[DomainEvent]] = {}
    finishes: dict[int, list[DomainEvent]] = {}
    parsed = [event for event in ordered if event.event_type == "knowledge.document.parsed"]
    terminal_failures = []
    for event in ordered:
        payload = event.payload
        if not isinstance(payload, dict):
            warnings.append("event_payload_invalid")
            continue
        if event.event_type == "knowledge.document.parse.started":
            attempt = _positive_attempt(payload)
            if parse_job is None or payload.get("event_id") != parse_job.id or attempt is None:
                warnings.append("start_identity_missing_or_mismatched")
                continue
            starts.setdefault(attempt, []).append(event)
        elif event.event_type in {"knowledge.document.parse.failed", "knowledge.document.parsed"}:
            attempt = _positive_attempt(payload)
            if attempt is None:
                warnings.append("finish_attempt_unknown")
            elif parse_job is not None:
                # Existing failed events omit event_id. Only the unique, bound
                # parse job permits the document+attempt association.
                if payload.get("event_id", parse_job.id) != parse_job.id:
                    warnings.append("finish_job_mismatched")
                else:
                    finishes.setdefault(attempt, []).append(event)
            if event.event_type.endswith("failed"):
                if payload.get("terminal") is True:
                    terminal_failures.append(event)
                elif type(payload.get("terminal")) is not bool:
                    warnings.append("failure_terminality_unknown")
    attempts = []
    retry_waits = []
    for attempt in sorted(starts):
        beginning, ending = starts[attempt], finishes.get(attempt, [])
        start = beginning[0] if len(beginning) == 1 else None
        finish = ending[0] if len(ending) == 1 else None
        if start is None or len(ending) > 1:
            warnings.append("ambiguous_attempt_events")
        if start is not None and finish is not None and finish.sequence <= start.sequence:
            warnings.append("attempt_sequence_inconsistent")
            finish = None
        state = (
            "paired"
            if start is not None and finish is not None
            else ("finish_identity_unknown" if parsed else "interrupted_no_terminal_event")
        )
        attempts.append(
            {
                "attempt": attempt,
                "status": state,
                "start_sequence": start.sequence if start is not None else None,
                "finish_sequence": finish.sequence if finish is not None else None,
                "started_at": _time(start.occurred_at) if start is not None else None,
                "finished_at": _time(finish.occurred_at) if finish is not None else None,
                "service_interval_ms": _duration(
                    start.occurred_at if start is not None else None,
                    finish.occurred_at if finish is not None else None,
                    warnings,
                ),
            }
        )
        following = starts.get(attempt + 1, [])
        if finish is not None and len(following) == 1:
            retry_waits.append(
                {
                    "after_attempt": attempt,
                    "wait_ms": _duration(finish.occurred_at, following[0].occurred_at, warnings)
                    if following[0].sequence > finish.sequence
                    else None,
                }
            )
    if any(attempt not in starts for attempt in finishes):
        warnings.append("finish_without_start")
    all_starts = [items[0] for items in starts.values() if len(items) == 1]
    first = min(all_starts, key=lambda row: row.sequence) if all_starts else None
    terminal = (
        parsed[0]
        if len(parsed) == 1
        else (terminal_failures[0] if len(terminal_failures) == 1 else None)
    )
    return {
        "clock": "application_utc_not_database_commit_time",
        "cross_process_clock_synchronization": "not_verified",
        "attempts": attempts,
        "retry_waits": retry_waits,
        "first_parse_queue_wait_ms": _duration(
            parse_job.created_at if parse_job is not None else None,
            first.occurred_at if first is not None else None,
            warnings,
        ),
        "parse_end_to_end_ms": _duration(
            accepted_at,
            terminal.occurred_at if terminal is not None else None,
            warnings,
        ),
        "index_queue_to_persisted_ms": _duration(
            index_job.created_at if index_job is not None else None,
            indexed_at,
            warnings,
        ),
        "index_end_to_end_ms": _duration(accepted_at, indexed_at, warnings),
        "latest_index_claim_to_processed_ms": _duration(
            index_job.claimed_at if index_job is not None else None,
            index_job.processed_at if index_job is not None else None,
            warnings,
        ),
        "warnings": sorted(set(warnings)),
        "pure_ocr_cpu_time": "not_available",
        "dispatch_history": "not_available",
        "index_attempt_history": "not_available",
        "attempt_history_complete": bool(attempts)
        and not warnings
        and all(item["status"] == "paired" for item in attempts),
    }

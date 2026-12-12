"""Freeze the shared WT-023 telemetry and verify it against the ingest database."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, cast

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from windops_backend.models import IngestReceipt, ScadaSample
from windops_backend.operations.workflow_eval_contracts import (
    ReceiptInput,
    SampleInput,
    parse_bundle_json,
    read_artifact_bytes,
)
from windops_backend.schemas import ScadaIngestRequest, ScadaSampleIn
from windops_backend.services.ingest import _as_utc, _payload_hash

JOINT_SOURCE_TEMPLATE = Path(__file__).resolve().parents[1] / (
    "tests/fixtures/workflow-eval/wt023-telemetry.json"
)
_PHASES = ("normal", "anomaly")
_MAX_PACKET_BYTES = 16 * 1024


@dataclass(frozen=True, slots=True)
class JointTelemetry:
    raw_sha256: str
    size_bytes: int
    source_id: str
    receipts: tuple[ReceiptInput, ...]
    samples: tuple[SampleInput, ...]


def _load_template() -> dict[str, Any]:
    raw = read_artifact_bytes(JOINT_SOURCE_TEMPLATE, max_bytes=_MAX_PACKET_BYTES)
    return cast(dict[str, Any], parse_bundle_json(raw))


def _packets(template: dict[str, Any], anchor: datetime) -> dict[str, ScadaIngestRequest]:
    packets = {}
    for phase in _PHASES:
        samples = []
        for row in template[phase]:
            payload = dict(row)
            offset = payload.pop("observed_offset_seconds")
            samples.append(
                ScadaSampleIn(
                    **payload,
                    turbine_id=template["turbine_id"],
                    observed_at=anchor + timedelta(seconds=offset),
                )
            )
        packets[phase] = ScadaIngestRequest(source_id=template["source_id"], samples=samples)
    return packets


def materialize_joint_source(path: Path, *, anchor: datetime) -> None:
    if anchor.utcoffset() is None:
        raise ValueError("WT-023 telemetry anchor must include a timezone")
    packets = _packets(_load_template(), anchor.astimezone(UTC))
    data = {
        phase: packet.model_dump(mode="json", exclude_none=True)
        for phase, packet in packets.items()
    }
    with path.open("xb") as stream:
        stream.write((json.dumps(data, indent=2, allow_nan=False) + "\n").encode("utf-8"))


async def verify_joint_source(session: AsyncSession, path: Path) -> JointTelemetry:
    raw = read_artifact_bytes(path, max_bytes=_MAX_PACKET_BYTES)
    data = parse_bundle_json(raw)
    if not isinstance(data, dict) or set(data) != set(_PHASES):
        raise ValueError("WT-023 source packet must contain normal and anomaly batches")
    packets = {phase: ScadaIngestRequest.model_validate(data[phase]) for phase in _PHASES}
    template = _load_template()
    anchor = packets["normal"].samples[0].observed_at - timedelta(
        seconds=template["normal"][0]["observed_offset_seconds"]
    )
    if packets != _packets(template, anchor) or any(
        len(batch.samples) != 3 for batch in packets.values()
    ):
        raise ValueError("WT-023 source packet differs from the frozen telemetry template")

    source_id = packets["normal"].source_id
    payloads = [payload for batch in packets.values() for payload in batch.samples]
    event_ids = {payload.source_event_id for payload in payloads}
    rows = (
        await session.execute(
            select(IngestReceipt, ScadaSample)
            .outerjoin(ScadaSample, ScadaSample.source_event_id == IngestReceipt.source_event_id)
            .where(
                or_(
                    IngestReceipt.source_id == source_id,
                    IngestReceipt.source_event_id.in_(event_ids),
                )
            )
        )
    ).all()
    persisted = {receipt.source_event_id: (receipt, sample) for receipt, sample in rows}
    if (
        len(event_ids) != len(payloads)
        or len(rows) != len(payloads)
        or persisted.keys() != event_ids
    ):
        raise ValueError(
            "WT-023 persisted telemetry does not cover exactly the frozen source events"
        )

    receipts = []
    samples = []
    for payload in payloads:
        receipt, sample = persisted[payload.source_event_id]
        received_at = _as_utc(receipt.received_at)
        if (
            receipt.source_id != source_id
            or receipt.disposition != "accepted"
            or receipt.payload_hash != _payload_hash(payload, source_id)
            or received_at < payload.observed_at
            or sample is None
            or sample.source_id != source_id
            # The single-sample path clocks the measurement after creating the receipt.
            or _as_utc(sample.received_at) < received_at
            or _as_utc(sample.observed_at) != payload.observed_at
            or sample.source_sequence != payload.source_sequence
            or sample.turbine_id != payload.turbine_id
            or sample.variable != payload.variable
            or sample.value != payload.value
            or sample.unit != payload.unit
            or sample.quality != payload.quality
            or sample.attributes != {**payload.attributes, "quality_code": payload.quality_code}
        ):
            raise ValueError(
                "WT-023 persisted receipt or sample differs from the frozen source event"
            )
        receipts.append(ReceiptInput(source_id=source_id, received_at=received_at, payload=payload))
        samples.append(SampleInput(sample_id=sample.id, source_event_id=payload.source_event_id))
    return JointTelemetry(
        raw_sha256=hashlib.sha256(raw).hexdigest(),
        size_bytes=len(raw),
        source_id=source_id,
        receipts=tuple(receipts),
        samples=tuple(samples),
    )

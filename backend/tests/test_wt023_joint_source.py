from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from fastapi import FastAPI
from httpx import AsyncClient
from scripts.wt023_joint_source import materialize_joint_source, verify_joint_source
from sqlalchemy import select

from windops_backend.models import ScadaSample


async def test_joint_source_checks_actual_ingest_receipts_and_samples(
    app: FastAPI, client: AsyncClient, tmp_path: Path
) -> None:
    path = tmp_path / "wt023-source.json"
    anchor = datetime.now(UTC)
    materialize_joint_source(path, anchor=anchor)
    with pytest.raises(FileExistsError):
        materialize_joint_source(path, anchor=anchor)
    raw = path.read_bytes()
    packets = json.loads(raw)
    for phase in ("normal", "anomaly"):
        response = await client.post("/api/v1/scada/ingest", json=packets[phase])
        assert response.status_code == 202, response.text
        assert response.json()["accepted"] == 3

    async with app.state.session_factory() as session:
        telemetry = await verify_joint_source(session, path)
        assert telemetry.raw_sha256 == hashlib.sha256(raw).hexdigest()
        assert telemetry.size_bytes == len(raw)
        assert telemetry.source_id == "business-e2e"
        assert [receipt.payload.source_event_id for receipt in telemetry.receipts] == [
            "E2E-NORMAL-VIB",
            "E2E-NORMAL-TEMP",
            "E2E-NORMAL-POWER",
            "E2E-ANOMALY",
            "E2E-ANOMALY-MEMBER-1",
            "E2E-ANOMALY-MEMBER-2",
        ]
        assert len({sample.sample_id for sample in telemetry.samples}) == 6

        shifted = tmp_path / "different-run.json"
        materialize_joint_source(shifted, anchor=anchor - timedelta(seconds=1))
        with pytest.raises(ValueError, match="persisted receipt or sample differs"):
            await verify_joint_source(session, shifted)

        packets["anomaly"]["samples"][0]["unit"] = "cm/s"
        altered = tmp_path / "different-template.json"
        altered.write_text(json.dumps(packets), encoding="utf-8")
        with pytest.raises(ValueError, match="differs from the frozen telemetry template"):
            await verify_joint_source(session, altered)

        row = await session.scalar(
            select(ScadaSample).where(ScadaSample.source_event_id == "E2E-ANOMALY")
        )
        assert row is not None
        row.value = 0
        await session.flush()
        with pytest.raises(ValueError, match="persisted receipt or sample differs"):
            await verify_joint_source(session, path)

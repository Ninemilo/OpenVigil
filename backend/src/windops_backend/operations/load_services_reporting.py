"""Project service workload observations into document and resource evidence."""

from __future__ import annotations

from typing import Any

from windops_backend.operations.load_contracts import (
    MIN_TAIL_SAMPLES,
    ResourceObservation,
    nearest_rank,
)
from windops_backend.operations.load_document_contracts import (
    DocumentBatchResult,
    DocumentInput,
)
from windops_backend.operations.load_document_receipt import OwnedDocumentEvidenceSpec
from windops_backend.operations.load_services_inputs import ServicesInputs


def evidence_manifest(
    inputs: ServicesInputs,
    documents: dict[str, DocumentInput],
    batches: dict[str, DocumentBatchResult],
    *,
    workload: str | None = None,
    expect_accepted: bool = False,
) -> tuple[OwnedDocumentEvidenceSpec, ...]:
    observed = {d.document_id: d.accepted for batch in batches.values() for d in batch.documents}
    result = []
    for planned in inputs.documents:
        if workload is not None and planned.workload != workload:
            continue
        item = documents[planned.alias]
        accepted = observed.get(item.document_id, True if expect_accepted else False)
        result.append(
            OwnedDocumentEvidenceSpec(
                document_alias=planned.alias,
                document_id=item.document_id,
                artifact_sha256=item.artifact_sha256,
                document_version=item.document_version,
                tenant_id=item.tenant_id,
                wind_farm_id=item.wind_farm_id,
                turbine_id=item.turbine_id,
                submission="accepted"
                if accepted is True
                else "submission_unknown"
                if accepted is None
                else "not_accepted",
                embedding_provider="deterministic_test",
                embedding_model="sha256-token-projection-v1",
                embedding_dimensions=1536,
                expected_passages=planned.expected_passages,
            )
        )
    return tuple(result)


def document_summary(batch: DocumentBatchResult, planned: int) -> dict[str, Any]:
    durations = []
    for document in batch.documents:
        start = document.stages[0].started_monotonic
        finish = document.stages[-1].finished_monotonic
        if document.outcome == "indexed" and start is not None and finish is not None:
            durations.append((finish - start) * 1000)
    indexed = sum(d.outcome == "indexed" for d in batch.documents)
    tail_observed = len(durations) >= MIN_TAIL_SAMPLES
    return {
        "unit": "document_source_validation_through_index_observed_ms",
        "planned": planned,
        "indexed": indexed,
        "non_success": planned - indexed,
        "error_rate": (planned - indexed) / planned,
        "observed_success_durations_ms": durations,
        "p95_ms": nearest_rank(durations, 0.95) if tail_observed else None,
        "p99_ms": nearest_rank(durations, 0.99) if tail_observed else None,
        "tail_evidence": "observed" if tail_observed else "insufficient_samples",
        "maximum_response_bytes": max(
            (
                sample.response_bytes
                for sample in batch.http_samples
                if sample.response_bytes is not None
            ),
            default=None,
        ),
        "http_requests": len(batch.http_samples),
        "qualified": False,
    }


def resource_observation(raw: dict[str, Any]) -> ResourceObservation:
    peaks = [
        p["observed_peak_rss_bytes"]
        for p in raw["processes"]
        if p["observed_peak_rss_bytes"] is not None
    ]
    observed = raw["process_rss"]["complete_observation_slots"]
    return ResourceObservation(
        available=bool(peaks and observed),
        expected_samples=raw["expected_slot_count"],
        observed_samples=observed,
        peak_process_rss_bytes=max(peaks) if peaks else None,
        peak_total_rss_bytes=raw["process_rss"]["observed_peak_total_bytes"],
    )

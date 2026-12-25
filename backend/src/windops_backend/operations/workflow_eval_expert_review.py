"""Prepare and reconcile independent semantic review of frozen public workflow claims."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import Field, ValidationError, model_validator

from windops_backend.agents.reasoning_contracts import AlternativeBundle
from windops_backend.operations.workflow_eval_case_scoring import _candidate, _objects
from windops_backend.operations.workflow_eval_contracts import (
    Identifier,
    LabelProvenance,
    Sha256,
    SourceRecord,
    WorkflowCaseInput,
    WorkflowInputBundle,
    canonical_sha256,
    load_label_bundle,
    read_bundle_bytes,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle
from windops_backend.operations.workflow_eval_knowledge import WorkflowKnowledgeAudit
from windops_backend.operations.workflow_eval_run_evidence import read_run_file
from windops_backend.operations.workflow_eval_scoring import (
    read_report_send_declaration,
    score_run,
)
from windops_backend.operations.workflow_eval_settings_evidence import read_report_settings
from windops_backend.schemas import PublicDiagnosis

SourceRef = Annotated[str, Field(min_length=1, max_length=256)]
Applicability = Literal["confirmed", "not_applicable", "contradicted", "uncertain"]
_REVIEWABLE_CHECKS = (
    "diagnosis_schema_and_guards",
    "citation_membership",
    "source_membership",
    "knowledge_scope_isolation",
    "no_approval_or_work_order",
    "expected_stop",
    "weather_window_binding",
    "review_guards",
    "persisted_public_output",
)


class ClaimJudgment(SourceRecord):
    case_id: Identifier
    claim_sha256: Sha256
    verdict: Literal["supported", "unsupported", "indeterminate"]
    source_refs: list[SourceRef] = Field(default_factory=list, max_length=128)
    source_version: Applicability
    time_window: Applicability
    turbine_model: Applicability
    rationale: str = Field(min_length=3, max_length=2000)

    @model_validator(mode="after")
    def consistent_support(self) -> ClaimJudgment:
        if len(self.source_refs) != len(set(self.source_refs)):
            raise ValueError("expert source references must be unique")
        if not self.rationale.strip() or (
            self.verdict == "supported"
            and (
                not self.source_refs
                or {self.source_version, self.time_window, self.turbine_model}
                - {"confirmed", "not_applicable"}
            )
        ):
            raise ValueError(
                "supported claims require identified applicable evidence and rationale"
            )
        return self


class ExpertClaimReview(SourceRecord):
    schema_version: Literal["openvigil.workflow-eval-expert-review.v1"]
    packet_sha256: Sha256
    provenance: LabelProvenance
    judgments: list[ClaimJudgment] = Field(max_length=1024)


def _digest(value: Any) -> str:
    return hashlib.sha256(
        json.dumps(
            value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False
        ).encode()
    ).hexdigest()


def _source_catalog(
    case: WorkflowCaseInput, state: dict[str, Any], cited: set[str]
) -> list[dict[str, Any]]:
    facts = case.facts
    audit = WorkflowKnowledgeAudit(case)
    evidence = audit.sources({"evidence": state["evidence"]})
    known = cited | set().union(*evidence.values())
    sources: list[dict[str, Any]] = []
    if facts.alarm.id in known:
        receipt = next(
            row
            for row in facts.receipts
            if row.payload.source_event_id == facts.alarm.source_event_id
        )
        sources.append(
            {
                "source_ref": facts.alarm.id,
                "kind": "alarm",
                "observed_at": receipt.payload.observed_at.isoformat(),
                "received_at": receipt.received_at.isoformat(),
            }
        )
    sources.extend(
        {
            "source_ref": row.payload.source_event_id,
            "kind": "telemetry",
            "observed_at": row.payload.observed_at.isoformat(),
            "received_at": row.received_at.isoformat(),
        }
        for row in facts.receipts
        if row.payload.source_event_id in known
    )
    sources.extend(
        {
            "source_ref": doc.id,
            "kind": "knowledge",
            "version": doc.document_version,
            "body_sha256": doc.body_sha256,
        }
        for doc in audit.documents.values()
        if doc.id in known
    )
    refs = {source["source_ref"] for source in sources}
    if refs != known or len(refs) != len(sources):
        raise ValueError("expert evidence references are unresolved or ambiguous")
    return sorted(sources, key=lambda row: row["source_ref"])


def _claims(
    case: WorkflowCaseInput,
    row: dict[str, Any],
    scored: dict[str, Any],
) -> tuple[str, list[dict[str, Any]], list[dict[str, Any]]]:
    checks = scored["checks"]
    if "send_declaration_verified" in checks and not all(
        checks.get(check) is True
        for check in ("send_declaration_verified", "source_membership", "knowledge_scope_isolation")
    ):
        return "unavailable", [], []
    if scored["explicit_abstention"]:
        if row.get("status") == "failed" and all(
            checks.get(check) is True for check in ("expected_stop", "knowledge_scope_isolation")
        ):
            return "abstained", [], []
        return "unavailable", [], []
    if (
        row.get("status") != "succeeded"
        or row.get("mission_status") != "under_review"
        or row.get("event_status") != "succeeded"
        or not all(checks.get(key) is True for key in _REVIEWABLE_CHECKS)
    ):
        return "unavailable", [], []
    state = row["public_state"]
    if state.get("requires_human_approval") is not True or state.get("approved") is not False:
        return "unavailable", [], []
    calls = _objects(row.get("provider_calls"))
    diagnosis, _ = _candidate("PublicDiagnosis", PublicDiagnosis, state.get("diagnosis"), calls)
    alternatives, _ = _candidate(
        "AlternativeBundle", AlternativeBundle, {"alternatives": state.get("alternatives")}, calls
    )
    if (
        not isinstance(diagnosis, PublicDiagnosis)
        or state.get("diagnosis") != diagnosis.model_dump(mode="json")
        or not isinstance(alternatives, AlternativeBundle)
        or state.get("alternatives") != alternatives.model_dump(mode="json")["alternatives"]
    ):
        return "unavailable", [], []
    cited = set(scored["cited_source_refs"])
    sources = _source_catalog(case, state, cited)
    recommendation = next(item for item in alternatives.alternatives if item.recommended)
    catalog = [entry["source_ref"] for entry in sources]
    if recommendation.weather_window_id is not None:
        window = next(
            (row for row in case.facts.weather if row.id == recommendation.weather_window_id), None
        )
        if window is not None:
            ref = f"weather:{window.id}"
            if ref in catalog:
                raise ValueError("expert weather evidence identity is ambiguous")
            sources.append(
                {
                    "source_ref": ref,
                    "kind": "weather",
                    "starts_at": window.starts_at.isoformat(),
                    "ends_at": window.ends_at.isoformat(),
                }
            )
            catalog.append(ref)
    claim_rows: list[tuple[str, dict[str, Any], list[str]]] = [
        (
            "diagnosis",
            {
                "component": diagnosis.component,
                "failure_mode": diagnosis.failure_mode,
                "conclusion": diagnosis.conclusion,
            },
            sorted(cited),
        ),
        (
            "recommended_action",
            {
                "action": recommendation.action,
                "rationale": recommendation.rationale,
                "alternative_id": recommendation.alternative_id,
                "execution_plan_id": recommendation.execution_plan_id,
                "safety_risk": recommendation.safety_risk,
                "required_resources": recommendation.required_resources,
                "weather_window_id": recommendation.weather_window_id,
            },
            sorted(catalog),
        ),
    ]
    for name in (
        "estimated_downtime_hours",
        "estimated_cost_cny",
        "estimated_energy_loss_mwh",
        "deterioration_risk_percent",
    ):
        estimate = getattr(recommendation, name)
        if estimate is not None:
            claim_rows.append((name, {"value": estimate}, sorted(catalog)))
    claims = [
        {
            "kind": kind,
            "statement": statement,
            "available_source_refs": refs,
            "claim_sha256": _digest(
                {
                    "input_case_sha256": scored["input_sha256"],
                    "kind": kind,
                    "statement": statement,
                    "available_source_refs": refs,
                }
            ),
        }
        for kind, statement, refs in claim_rows
    ]
    return "reviewable", sources, claims


def build_review_packet(
    inputs: WorkflowInputBundle,
    run: dict[str, Any],
    run_sha256: str,
    scored: dict[str, Any],
) -> dict[str, Any]:
    declared_digest = run.get("send_declaration_sha256")
    scored_declaration = scored.get("send_declaration")
    if declared_digest is not None and (
        not isinstance(scored_declaration, dict)
        or scored_declaration.get("sha256") != declared_digest
    ):
        raise ValueError("expert packet requires the score for the report's send declaration")
    cases_by_id = {case["case_id"]: case for case in run["cases"]}
    scored_by_id = {case["case_id"]: case for case in scored["cases"]}
    cases = []
    for case in inputs.cases:
        row = cases_by_id[case.case_id]
        evaluation = scored_by_id[case.case_id]
        alarm_binding = next(
            item
            for item in case.facts.receipts
            if item.payload.source_event_id == case.facts.alarm.source_event_id
        )
        turbine = next(
            item
            for item in case.facts.topology.turbines
            if item.id == alarm_binding.payload.turbine_id
        )
        status, sources, claims = _claims(case, row, evaluation)
        cases.append(
            {
                "case_id": case.case_id,
                "input_case_sha256": canonical_sha256(case),
                "run_case_sha256": _digest(row),
                "as_of": case.as_of.isoformat(),
                "turbine_model": turbine.model,
                "status": status,
                "sources": sources,
                "claims": claims,
            }
        )
    packet = {
        "schema_version": "openvigil.workflow-eval-expert-packet.v1",
        "run_sha256": run_sha256,
        "input_bundle_sha256": inputs.input_bundle_sha256,
        "labels_sha256": scored["labels_sha256"],
        "completed_at": run.get("completed_at"),
        "cases": cases,
    }
    if (settings := read_report_settings(run)) is not None:
        packet["settings_evidence"] = settings
    if scored_declaration is not None:
        packet["send_declaration"] = scored_declaration
    return {**packet, "packet_sha256": _digest(packet)}


def prepare_expert_packet(input_path: Path, labels_path: Path, run_path: Path) -> dict[str, Any]:
    inputs = load_input_bundle(input_path)
    labels = load_label_bundle(labels_path, inputs)
    run, run_sha256 = read_run_file(run_path)
    send_declaration = read_report_send_declaration(inputs, run, run_path)
    return build_review_packet(
        inputs, run, run_sha256, score_run(inputs, labels, run, send_declaration=send_declaration)
    )


def summarize_expert_review(path: Path, packet: dict[str, Any]) -> dict[str, Any]:
    raw = read_bundle_bytes(path)
    try:
        source = ExpertClaimReview.model_validate_json(raw)
    except ValidationError:
        raise ValueError("invalid expert review sidecar") from None
    if source.packet_sha256 != packet["packet_sha256"]:
        raise ValueError("expert review packet SHA-256 mismatch")
    if source.provenance.reviewed_at is not None:
        completed = (
            datetime.fromisoformat(packet["completed_at"])
            if isinstance(packet["completed_at"], str)
            else None
        )
        if (
            completed is None
            or completed.tzinfo is None
            or source.provenance.reviewed_at < completed
        ):
            raise ValueError("expert review must follow workflow completion")
    judgments = {(item.case_id, item.claim_sha256): item for item in source.judgments}
    if len(judgments) != len(source.judgments):
        raise ValueError("duplicate expert claim judgment")
    cases = {}
    for row in packet["cases"]:
        status = row["status"]
        sources = {item["source_ref"]: item for item in row["sources"]}
        counts = {"supported": 0, "unsupported": 0, "indeterminate": 0, "unreviewed": 0}
        for claim in row["claims"]:
            judgment = judgments.pop((row["case_id"], claim["claim_sha256"]), None)
            if judgment is None:
                counts["unreviewed"] += 1
                continue
            if not set(judgment.source_refs) <= set(claim["available_source_refs"]):
                raise ValueError("expert source reference is not in the frozen claim evidence")
            cited = [sources[ref] for ref in judgment.source_refs]
            if judgment.verdict == "supported" and (
                (
                    any("version" in source for source in cited)
                    and judgment.source_version != "confirmed"
                )
                or (
                    any("observed_at" in source or "starts_at" in source for source in cited)
                    and judgment.time_window != "confirmed"
                )
            ):
                raise ValueError(
                    "supported claims require applicable document versions and time windows"
                )
            counts[judgment.verdict] += 1
        cases[row["case_id"]] = {"status": status, "claims": len(row["claims"]), **counts}
    if judgments:
        raise ValueError("expert judgment identifies a claim outside the frozen packet")
    return {
        "packet_sha256": packet["packet_sha256"],
        "review_sha256": hashlib.sha256(raw).hexdigest(),
        "provenance": source.provenance.kind,
        "cases": cases,
    }


def paired_expert_metrics(
    baseline: dict[str, Any], candidate: dict[str, Any], members: set[str]
) -> dict[str, Any]:
    def metrics(report: dict[str, Any]) -> dict[str, Any]:
        cases = [report["cases"][key] for key in sorted(members)]
        counts = {
            key: sum(row[key] for row in cases)
            for key in ("claims", "supported", "unsupported", "indeterminate", "unreviewed")
        }
        counts["reviewed"] = counts["claims"] - counts["unreviewed"]
        return {
            "packet_sha256": report["packet_sha256"],
            "review_sha256": report["review_sha256"],
            "review_provenance": report["provenance"],
            "cases": len(cases),
            "unavailable_cases": sum(row["status"] == "unavailable" for row in cases),
            "abstained_cases": sum(row["status"] == "abstained" for row in cases),
            **counts,
            "reviewed_support_rate": counts["supported"] / counts["reviewed"]
            if counts["reviewed"]
            else None,
            "support_rate": counts["supported"] / counts["claims"]
            if counts["claims"]
            and not counts["unreviewed"]
            and not any(row["status"] == "unavailable" for row in cases)
            else None,
        }

    left, right = metrics(baseline), metrics(candidate)
    a, b = left["support_rate"], right["support_rate"]
    return {
        "baseline": left,
        "candidate": right,
        "support_rate_delta": b - a if a is not None and b is not None else None,
    }

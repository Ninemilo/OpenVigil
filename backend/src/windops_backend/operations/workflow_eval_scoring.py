"""Independent, label-bound scoring of public production workflow observations.

These checks establish report consistency and declared-label agreement, not expert
qualification, semantic entailment, source authenticity, or a provider invoice.
"""

from __future__ import annotations

import math
from decimal import Decimal, InvalidOperation, localcontext
from pathlib import Path
from typing import Any

from windops_backend.operations.workflow_eval_budget import LEDGER_PRECISION
from windops_backend.operations.workflow_eval_case_cost import audit_case_costs, settled_usage
from windops_backend.operations.workflow_eval_case_scoring import _case_score, _finite, _objects
from windops_backend.operations.workflow_eval_contracts import (
    WorkflowCaseLabel,
    WorkflowInputBundle,
    WorkflowLabelBundle,
    canonical_sha256,
)
from windops_backend.operations.workflow_eval_run_evidence import (
    PRE_REVIEW_NODES as PRE_REVIEW_NODES,
)
from windops_backend.operations.workflow_eval_run_evidence import (
    parse_aware_time,
    verify_run_identity,
)
from windops_backend.operations.workflow_eval_send_declaration import (
    SEND_DECLARATION_FILENAME,
    VerifiedSendDeclaration,
    load_send_declaration,
)


def _money(value: Any) -> Decimal | None:
    try:
        result = Decimal(value) if isinstance(value, str) else None
        return result if result is not None and result.is_finite() and result >= 0 else None
    except InvalidOperation:
        return None


def _cost_audit(budget: Any, mode: str, observed_calls: int) -> dict[str, Any]:
    if mode == "software":
        return {"complete": budget is None, "status": "not_applicable_software", "total_cost": None}
    if not isinstance(budget, dict):
        return {"complete": False, "status": "unknown", "total_cost": None}
    receipts = _objects(budget.get("receipts"))
    complete = (
        budget.get("schema_version") == "openvigil.workflow-eval-budget.v1"
        and budget.get("cost_status") == "rate_card_estimate"
        and budget.get("billing_guarantee") is False
        and budget.get("cost_complete") is True
        and budget.get("unknown_requests") == 0
        and budget.get("pending_requests") == 0
        and budget.get("requests") == len(receipts)
        and bool(receipts)
        and sum(row.get("kind") == "completion" for row in receipts) == observed_calls
    )
    prompt_total = output_total = 0
    known_cost = Decimal(0)
    for index, row in enumerate(receipts):
        usage = settled_usage(row)
        cost = _money(row.get("cost"))
        if (
            usage is None
            or cost is None
            or row.get("request_index") != index
            or row.get("status") != "settled"
        ):
            complete = False
            continue
        prompt_total += usage[0]
        output_total += usage[1]
        known_cost += cost
    complete = complete and (
        prompt_total == budget.get("known_prompt_tokens")
        and output_total == budget.get("known_output_tokens")
        and known_cost == _money(budget.get("known_cost_subtotal"))
        and known_cost == _money(budget.get("total_cost"))
        and known_cost == _money(budget.get("cost_exposure"))
        and _money(budget.get("reserved_cost")) == 0
    )
    return {
        "complete": complete,
        "status": "rate_card_estimate" if complete else "unknown_or_inconsistent",
        "total_cost": str(known_cost) if complete else None,
        "currency": budget.get("currency"),
        "budget_gate_passed": budget.get("halted") is False
        and budget.get("budget_breach") is False,
        "billing_guarantee": False,
    }


def _latency_distribution(samples: list[float]) -> dict[str, int | float | None]:
    ordered = sorted(samples)
    return {
        "samples": len(ordered),
        "p50_ms": ordered[math.ceil(len(ordered) * 0.5) - 1] if ordered else None,
        "p95_ms": ordered[math.ceil(len(ordered) * 0.95) - 1] if ordered else None,
    }


def _quality_summary(
    results: list[dict[str, Any]],
    labels: dict[str, WorkflowCaseLabel],
    rows: list[dict[str, Any]],
) -> dict[str, Any]:
    expected_refusals = [result for result in results if labels[result["case_id"]].abstain]
    expected_diagnoses = [result for result in results if not labels[result["case_id"]].abstain]
    required = {identity: set(label.required_source_refs) for identity, label in labels.items()}
    executed = [result for result in results if result["run_status"] != "not_executed"]
    executed_rows = [row for row in rows if row.get("status") != "not_executed"]
    return {
        "classification": {
            "matching": sum(result["checks"]["classification"] for result in results),
            "expected": len(results),
        },
        "correct_refusals": {
            "matching": sum(result["correct"] for result in expected_refusals),
            "expected": len(expected_refusals),
        },
        "unexpected_refusals": {
            "observed": sum(result["explicit_abstention"] for result in expected_diagnoses),
            "expected_diagnoses": len(expected_diagnoses),
        },
        "required_sources": {
            "matched": sum(
                len(required[result["case_id"]].intersection(result["cited_source_refs"]))
                for result in results
            ),
            "expected": sum(len(sources) for sources in required.values()),
        },
        "not_executed": len(results) - len(executed),
        "case_latency": _latency_distribution(
            [result["latency_ms"] for result in executed if result["latency_ms"] is not None]
        ),
        "node_latency": {
            node: _latency_distribution(
                [
                    observation["latency_ms"]
                    for row in executed_rows
                    for observation in _objects(row.get("executions"))
                    if observation.get("node") == node and _finite(observation.get("latency_ms"))
                ]
            )
            for node in PRE_REVIEW_NODES
        },
    }


def read_report_send_declaration(
    inputs: WorkflowInputBundle, report: dict[str, Any], run_path: Path
) -> VerifiedSendDeclaration | None:
    if "send_declaration_sha256" not in report:
        return None
    digest = report["send_declaration_sha256"]
    if not isinstance(digest, str):
        raise ValueError("invalid workflow send declaration digest")
    return load_send_declaration(
        run_path.parent / SEND_DECLARATION_FILENAME, inputs, expected_sha256=digest
    )


def score_run(
    inputs: WorkflowInputBundle,
    labels: WorkflowLabelBundle,
    report: dict[str, Any],
    *,
    send_declaration: VerifiedSendDeclaration | None = None,
    allow_unverified_send_declaration: bool = False,
) -> dict[str, Any]:
    """Score every source case; incompatible identities are errors, never warnings."""
    labels.verify_inputs(inputs)
    by_id = verify_run_identity(inputs, report)
    send_digest = report.get("send_declaration_sha256")
    if (send_declaration is not None and send_declaration.sha256 != send_digest) or (
        send_digest is not None
        and send_declaration is None
        and not allow_unverified_send_declaration
    ):
        raise ValueError("scoring requires the report's verified send declaration")
    send_verified = send_declaration is not None if send_digest is not None else None
    rows = list(by_id.values())
    by_label = {label.case_id: label for label in labels.cases}
    results = []
    for case in inputs.cases:
        documents: frozenset[str] | None = frozenset() if send_verified is False else None
        if send_declaration is not None:
            documents = send_declaration.document_ids_by_case[case.case_id]
        results.append(
            _case_score(
                case,
                by_label[case.case_id],
                by_id[case.case_id],
                report["mode"],
                send_document_ids=documents,
                send_declaration_verified=send_verified,
            )
        )
    started = parse_aware_time(report.get("started_at"))
    completed = parse_aware_time(report.get("completed_at"))
    timing = started is not None and completed is not None and completed >= started
    budget = report.get("budget")
    with localcontext(prec=LEDGER_PRECISION):
        cost = _cost_audit(
            budget,
            report["mode"],
            sum(len(_objects(row.get("provider_calls"))) for row in rows),
        )
    attribution, case_costs = audit_case_costs(
        budget, report["mode"], [by_id[case.case_id] for case in inputs.cases]
    )
    cost["case_attribution"] = attribution
    if attribution == "invalid_receipt_attribution":
        cost.update(complete=False, status=attribution, total_cost=None)
    for result in results:
        result["cost"] = case_costs.get(result["case_id"])
    execution_complete = not report.get("run_error_code") and not report.get("setup_error_code")
    passed = (
        all(row["correct"] for row in results)
        and execution_complete
        and timing
        and cost["complete"]
        and cost.get("budget_gate_passed", True)
    )
    return {
        "schema_version": "openvigil.workflow-eval-score.v1",
        "passed": passed,
        "input_bundle_sha256": inputs.input_bundle_sha256,
        "labels_sha256": canonical_sha256(labels),
        "mode": report["mode"],
        **(
            {
                "send_declaration": {
                    "sha256": send_digest,
                    "status": "verified" if send_verified else "unverified",
                }
            }
            if send_digest is not None
            else {}
        ),
        "cases": results,
        "summary": {
            "passed": passed,
            "cases": len(results),
            "correct": sum(row["correct"] for row in results),
            "accuracy": sum(row["correct"] for row in results) / len(results),
            "execution_complete": execution_complete,
            "timing_complete": timing and all(row["checks"]["latency_complete"] for row in results),
            "cost": cost,
            "quality": _quality_summary(results, by_label, rows),
        },
        "validation_status": (
            "SOFTWARE_VERIFIED" if report["mode"] == "software" else "DECLARED_LABEL_CHECKS_PASSED"
        )
        if passed
        else "FAILED_OR_UNVERIFIED",
        "boundary": {
            "expert_acceptance": "UNVERIFIED",
            "field_acceptance": "UNVERIFIED",
            "semantic_entailment": "UNVERIFIED",
            "source_authenticity": "UNVERIFIED",
            "knowledge_scope": "frozen_source_identity_and_exact_marker_checks",
            "prohibited_suggestions": "production_guards_and_declared_lexical_labels_only",
            "billing_guarantee": False,
        },
    }

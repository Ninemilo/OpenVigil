"""Offline comparison of two workflow runs over one frozen input and label cohort."""

from __future__ import annotations

import hashlib
import json
import re
from collections import defaultdict
from decimal import Decimal, localcontext
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import Field, ValidationError

from windops_backend.operations.workflow_eval_budget import LEDGER_PRECISION
from windops_backend.operations.workflow_eval_contracts import (
    Identifier,
    Sha256,
    SourceRecord,
    WorkflowCaseLabel,
    WorkflowInputBundle,
    WorkflowLabelBundle,
    canonical_sha256,
    parse_bundle_json,
    read_bundle_bytes,
)
from windops_backend.operations.workflow_eval_expert_review import (
    build_review_packet,
    paired_expert_metrics,
    summarize_expert_review,
)
from windops_backend.operations.workflow_eval_holdout import (
    audit_holdout,
    verify_frozen_provider_holdout_audit,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle
from windops_backend.operations.workflow_eval_run_evidence import (
    build_execution_receipt,
    read_run_file,
)
from windops_backend.operations.workflow_eval_scoring import (
    PRE_REVIEW_NODES,
    _latency_distribution,
    _quality_summary,
    read_report_send_declaration,
    score_run,
)
from windops_backend.operations.workflow_eval_send_declaration import VerifiedSendDeclaration
from windops_backend.operations.workflow_eval_settings_evidence import (
    compare_report_settings,
    read_report_settings,
)

_TIMEOUT_CODES = {"TimeoutError", "APITimeoutError", "ReadTimeout", "ConnectTimeout"}
_GROUP_DIMENSIONS = ("site", "model", "risk")
_GroupCode = Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_-]{0,23}$")]


class _CohortCase(SourceRecord):
    case_id: Identifier
    input_case_sha256: Sha256
    site: _GroupCode
    model: _GroupCode
    risk: _GroupCode


class _CohortMetadata(SourceRecord):
    schema_version: Literal["openvigil.workflow-eval-cohort.v1"]
    input_bundle_sha256: Sha256
    cases: list[_CohortCase] = Field(min_length=1, max_length=128)


def _case_digest(row: dict[str, Any]) -> str:
    canonical = json.dumps(
        row, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _timed_out(row: dict[str, Any], cost: dict[str, Any] | None) -> bool:
    codes = (row.get("error_code"), row.get("audit_error_code"), row.get("cleanup_error_code"))
    return (
        (cost is not None and cost.get("observed_provider_timeout") is True)
        or row.get("deadline_error_code") == "WorkflowBudgetError"
        or any(isinstance(code, str) and code in _TIMEOUT_CODES for code in codes)
    )


def _counts(
    results: list[dict[str, Any]],
    rows: dict[str, dict[str, Any]],
    labels: dict[str, WorkflowCaseLabel],
) -> dict[str, tuple[int, int]]:
    quality = _quality_summary(results, labels, list(rows.values()))
    cases = len(results)
    return {
        "checks_passed": (sum(result["correct"] for result in results), cases),
        "classification_matches": (
            quality["classification"]["matching"],
            quality["classification"]["expected"],
        ),
        "correct_refusals": (
            quality["correct_refusals"]["matching"],
            quality["correct_refusals"]["expected"],
        ),
        "unexpected_refusals": (
            quality["unexpected_refusals"]["observed"],
            quality["unexpected_refusals"]["expected_diagnoses"],
        ),
        "required_sources": (
            quality["required_sources"]["matched"],
            quality["required_sources"]["expected"],
        ),
        "failed_workflow_rows": (sum(row["status"] == "failed" for row in rows.values()), cases),
        "not_executed": (quality["not_executed"], cases),
        "observed_timeouts": (
            sum(_timed_out(rows[result["case_id"]], result["cost"]) for result in results),
            cases,
        ),
    }


def _paired_latency(
    baseline: dict[str, float], candidate: dict[str, float], *, cases: int
) -> dict[str, Any]:
    identities = sorted(baseline.keys() & candidate.keys())
    before = _latency_distribution([baseline[key] for key in identities])
    after = _latency_distribution([candidate[key] for key in identities])
    deltas: dict[str, float | None] = {}
    for percentile in ("p50_ms", "p95_ms"):
        left, right = before[percentile], after[percentile]
        deltas[percentile] = right - left if left is not None and right is not None else None
    return {
        "cases": cases,
        "baseline_observed": len(baseline),
        "candidate_observed": len(candidate),
        "paired_samples": len(identities),
        "baseline": before,
        "candidate": after,
        "delta": deltas,
        "status": "paired_observations" if identities else "no_shared_observations",
    }


def _latencies(
    results: list[dict[str, Any]], rows: dict[str, dict[str, Any]]
) -> tuple[dict[str, float], dict[str, dict[str, float]]]:
    case_latency: dict[str, float] = {}
    node_latency: dict[str, dict[str, float]] = {node: {} for node in PRE_REVIEW_NODES}
    for case in results:
        if case["run_status"] == "not_executed" or not case["checks"]["latency_complete"]:
            continue
        identity = case["case_id"]
        case_latency[identity] = case["latency_ms"]
        # Failed or refused graphs may only retain a subset of the audited nodes.
        for node, observations in node_latency.items():
            matching = [row for row in rows[identity]["executions"] if row.get("node") == node]
            if len(matching) == 1:
                observations[identity] = matching[0]["latency_ms"]
    return case_latency, node_latency


def _paired_metrics(
    baseline: list[dict[str, Any]],
    candidate: list[dict[str, Any]],
    baseline_rows: dict[str, dict[str, Any]],
    candidate_rows: dict[str, dict[str, Any]],
    labels: dict[str, WorkflowCaseLabel],
) -> dict[str, Any]:
    old_counts = _counts(baseline, baseline_rows, labels)
    new_counts = _counts(candidate, candidate_rows, labels)
    baseline_latency, baseline_nodes = _latencies(baseline, baseline_rows)
    candidate_latency, candidate_nodes = _latencies(candidate, candidate_rows)
    return {
        "counts": {
            name: {
                "baseline": numerator,
                "candidate": new_counts[name][0],
                "denominator": denominator,
                "delta": new_counts[name][0] - numerator,
            }
            for name, (numerator, denominator) in old_counts.items()
        },
        "case_latency": _paired_latency(baseline_latency, candidate_latency, cases=len(labels)),
        "node_latency": {
            node: _paired_latency(baseline_nodes[node], candidate_nodes[node], cases=len(labels))
            for node in PRE_REVIEW_NODES
        },
    }


def _grouped_metrics(
    path: Path | None,
    input_bundle_sha256: str,
    baseline: list[dict[str, Any]],
    candidate: list[dict[str, Any]],
    baseline_rows: dict[str, dict[str, Any]],
    candidate_rows: dict[str, dict[str, Any]],
    labels: dict[str, WorkflowCaseLabel],
    expert_reviews: tuple[dict[str, Any], dict[str, Any]] | None,
    case_costs: dict[str, dict[str, Any]],
    paired_cost: dict[str, Any],
) -> dict[str, Any]:
    if path is None:
        return {"status": "ungrouped", "metadata_sha256": None, "by_dimension": {}}
    raw = read_bundle_bytes(path)
    try:
        metadata = _CohortMetadata.model_validate_json(raw)
    except ValidationError:
        raise ValueError("invalid evaluation cohort metadata") from None
    identities = {row.case_id: row.input_case_sha256 for row in metadata.cases}
    expected = {row["case_id"]: row["input_sha256"] for row in baseline}
    if metadata.input_bundle_sha256 != input_bundle_sha256:
        raise ValueError("cohort input bundle SHA-256 mismatch")
    if len(identities) != len(metadata.cases) or identities != expected:
        raise ValueError("cohort metadata must bind every input case exactly once")
    by_dimension: dict[str, list[dict[str, Any]]] = {}
    for dimension in _GROUP_DIMENSIONS:
        groups: defaultdict[str, set[str]] = defaultdict(set)
        for row in metadata.cases:
            groups[getattr(row, dimension)].add(row.case_id)
        by_dimension[dimension] = [
            {
                "group": group,
                "case_ids": sorted(members),
                "cost": _cohort_cost(members, case_costs, paired_cost),
                **_paired_metrics(
                    [row for row in baseline if row["case_id"] in members],
                    [row for row in candidate if row["case_id"] in members],
                    {key: baseline_rows[key] for key in members},
                    {key: candidate_rows[key] for key in members},
                    {key: labels[key] for key in members},
                ),
                **(
                    {"expert_claim_review": paired_expert_metrics(*expert_reviews, members)}
                    if expert_reviews is not None
                    else {}
                ),
            }
            for group, members in sorted(groups.items())
        ]
    return {
        "status": "declared_metadata",
        "metadata_sha256": hashlib.sha256(raw).hexdigest(),
        "by_dimension": by_dimension,
    }


def _cost(
    mode: str,
    scores: tuple[dict[str, Any], dict[str, Any]],
    runs: tuple[dict[str, Any], dict[str, Any]],
) -> dict[str, Any]:
    costs = [score["summary"]["cost"] for score in scores]
    currencies = [
        value if isinstance(value, str) and re.fullmatch(r"[A-Z]{3}", value) else None
        for value in (cost.get("currency") for cost in costs)
    ]
    rate_cards = []
    for run in runs:
        budget = run.get("budget")
        digest = budget.get("rate_card_sha256") if isinstance(budget, dict) else None
        rate_cards.append(
            digest if isinstance(digest, str) and re.fullmatch(r"[a-f0-9]{64}", digest) else None
        )
    totals = [cost["total_cost"] for cost in costs]
    attributions = [cost["case_attribution"] for cost in costs]
    if mode == "mixed":
        reason = "mixed_execution_modes"
    elif mode == "software":
        reason = "software_no_provider_cost"
    elif "invalid_receipt_attribution" in attributions:
        reason = "invalid_case_receipt_attribution"
    elif any(
        not score["summary"]["execution_complete"] or score["summary"]["quality"]["not_executed"]
        for score in scores
    ):
        reason = "incomplete_run"
    elif any(not cost["complete"] or not cost.get("budget_gate_passed") for cost in costs):
        reason = "incomplete_or_halted_budget"
    elif None in rate_cards:
        reason = "unbound_rate_card"
    elif currencies[0] != currencies[1] or currencies[0] is None:
        reason = "incompatible_currency"
    else:
        reason = "same_currency_complete_estimates"
    comparable = reason == "same_currency_complete_estimates"
    return {
        "comparable": comparable,
        "reason": reason,
        "baseline": {
            "estimate": totals[0],
            "currency": currencies[0],
            "rate_card_sha256": rate_cards[0],
            "case_attribution": attributions[0],
        },
        "candidate": {
            "estimate": totals[1],
            "currency": currencies[1],
            "rate_card_sha256": rate_cards[1],
            "case_attribution": attributions[1],
        },
        "delta": _cost_delta(totals[0], totals[1]) if comparable else None,
        "billing_guarantee": False,
    }


def _cost_delta(baseline: str, candidate: str) -> str:
    with localcontext(prec=LEDGER_PRECISION):
        return str(Decimal(candidate) - Decimal(baseline))


def _paired_case_cost(
    baseline: dict[str, Any] | None,
    candidate: dict[str, Any] | None,
    paired_cost: dict[str, Any],
) -> dict[str, Any]:
    delta = None
    if not paired_cost["comparable"]:
        reason = paired_cost["reason"]
    elif baseline is None or candidate is None:
        reason = "unavailable_case_attribution"
    elif baseline["total_cost"] is None or candidate["total_cost"] is None:
        reason = "incomplete_case_receipts"
    else:
        reason = "same_currency_complete_estimates"
        delta = _cost_delta(baseline["total_cost"], candidate["total_cost"])
    return {"baseline": baseline, "candidate": candidate, "reason": reason, "delta": delta}


def _cohort_cost(
    members: set[str], case_costs: dict[str, dict[str, Any]], paired_cost: dict[str, Any]
) -> dict[str, Any]:
    sides = ("baseline", "candidate")
    amounts = {}
    for side in sides:
        evidence = ((case_id, case_costs[case_id][side]) for case_id in members)
        amounts[side] = {
            case_id: Decimal(cost["total_cost"])
            for case_id, cost in evidence
            if cost is not None and cost["total_cost"] is not None
        }
    paired = sorted(amounts["baseline"].keys() & amounts["candidate"].keys())
    comparable = paired_cost["comparable"] and bool(paired)
    reason = (
        "unavailable_case_attribution"
        if paired_cost["comparable"] and not paired
        else paired_cost["reason"]
    )
    sums: dict[str, str | None] = dict.fromkeys(sides)
    delta = None
    if comparable:
        with localcontext(prec=LEDGER_PRECISION):
            totals = {
                side: sum((amounts[side][case_id] for case_id in paired), Decimal(0))
                for side in sides
            }
            sums = {side: format(total, "f") for side, total in totals.items()}
            delta = format(totals["candidate"] - totals["baseline"], "f")
    return {
        "cases": len(members),
        "baseline_complete_cases": len(amounts["baseline"]),
        "candidate_complete_cases": len(amounts["candidate"]),
        "complete_paired_cases": len(paired),
        "complete_pair_case_ids": paired,
        "comparable": comparable,
        "reason": reason,
        **{
            side: {"estimate": sums[side], "currency": paired_cost[side]["currency"]}
            for side in sides
        },
        "delta": delta,
        "billing_guarantee": False,
    }


def _holdout_preflight_evidence(
    inputs: WorkflowInputBundle,
    run: dict[str, Any],
    run_path: Path,
    run_sha256: str,
    current_audit: dict[str, Any],
    send_error: str | None,
) -> dict[str, Any]:
    evidence = {
        "status": "not_applicable" if run["mode"] == "software" else "not_recorded",
        "audit_sha256": None,
        "execution_receipt_sha256": None,
        "execution_receipt_status": None,
    }
    if run["mode"] != "provider":
        return evidence
    boundary = run.get("boundary")
    scope = boundary.get("provider_evaluation_scope") if isinstance(boundary, dict) else None
    claimed_digest = run.get("holdout_audit_sha256")
    if claimed_digest is None:
        if scope in ("exploratory_unqualified", "holdout_preflight_rejected"):
            return {**evidence, "status": scope}
        if scope != "declared_holdout_prechecked":
            return evidence
    if claimed_digest is None or scope != "declared_holdout_prechecked":
        return {**evidence, "status": "invalid_execution_artifacts"}
    if send_error is not None:
        return {**evidence, "status": send_error}

    send_sha256 = run.get("send_declaration_sha256")
    try:
        verified = verify_frozen_provider_holdout_audit(
            run_path.parent / "holdout-audit.json", inputs, claimed_digest
        )
        raw_receipt = read_bundle_bytes(
            run_path.parent / "execution-receipt.json", max_bytes=65_536
        )
        receipt = parse_bundle_json(raw_receipt)
        if not isinstance(receipt, dict) or any(
            type(receipt.get(field)) is not int
            for field in ("worker_returncode", "parent_exit_code", "frozen_case_count")
        ):
            raise ValueError("invalid workflow parent receipt")
        expected = build_execution_receipt(
            inputs,
            "provider",
            run_path,
            worker_returncode=receipt["worker_returncode"],
            holdout_audit_sha256=claimed_digest,
            send_declaration_sha256=send_sha256,
        )
        if (
            expected["status"] not in {"completed", "worker_reported_failure"}
            or expected["worker_report"]["sha256"] != run_sha256
            or expected != receipt
        ):
            raise ValueError("workflow parent receipt does not bind the evaluated run")
    except FileNotFoundError:
        return {**evidence, "status": "missing_execution_artifacts"}
    except (OSError, ValueError, RecursionError):
        return {**evidence, "status": "invalid_execution_artifacts"}

    if current_audit["status"] == "not_assessed":
        status = "current_declaration_not_assessed"
    elif verified != current_audit:
        status = "declaration_mismatch"
    else:
        status = "bound_to_current_declaration"
    return {
        "status": status,
        "audit_sha256": claimed_digest,
        **({"send_declaration_sha256": send_sha256} if send_sha256 else {}),
        "execution_receipt_sha256": hashlib.sha256(raw_receipt).hexdigest(),
        "execution_receipt_status": expected["status"],
    }


def _comparison_send_declaration(
    inputs: WorkflowInputBundle, run: dict[str, Any], path: Path
) -> tuple[VerifiedSendDeclaration | None, str | None]:
    try:
        return read_report_send_declaration(inputs, run, path), None
    except FileNotFoundError:
        return None, "missing_execution_artifacts"
    except (OSError, ValueError, RecursionError):
        return None, "invalid_execution_artifacts"


def compare_workflow_files(
    input_path: Path,
    label_path: Path,
    baseline_path: Path,
    candidate_path: Path,
    *,
    cohort_metadata_path: Path | None = None,
    baseline_expert_review_path: Path | None = None,
    candidate_expert_review_path: Path | None = None,
    development_inputs_path: Path | None = None,
    holdout_manifest_path: Path | None = None,
) -> dict[str, Any]:
    if (baseline_expert_review_path is None) != (candidate_expert_review_path is None):
        raise ValueError("paired expert review requires both sidecars")
    if holdout_manifest_path is not None and development_inputs_path is None:
        raise ValueError("holdout manifest requires frozen development inputs")
    inputs = load_input_bundle(input_path)
    holdout = (
        audit_holdout(load_input_bundle(development_inputs_path), inputs, holdout_manifest_path)
        if development_inputs_path is not None
        else {"status": "not_assessed"}
    )
    raw_labels = read_bundle_bytes(label_path)
    labels = WorkflowLabelBundle.model_validate_json(raw_labels)
    baseline, baseline_sha = read_run_file(baseline_path)
    candidate, candidate_sha = read_run_file(candidate_path)
    baseline_send, baseline_send_error = _comparison_send_declaration(
        inputs, baseline, baseline_path
    )
    candidate_send, candidate_send_error = _comparison_send_declaration(
        inputs, candidate, candidate_path
    )
    before = score_run(
        inputs,
        labels,
        baseline,
        send_declaration=baseline_send,
        allow_unverified_send_declaration=True,
    )
    after = score_run(
        inputs,
        labels,
        candidate,
        send_declaration=candidate_send,
        allow_unverified_send_declaration=True,
    )
    mode = before["mode"] if before["mode"] == after["mode"] else "mixed"
    baseline_rows = {case["case_id"]: case for case in baseline["cases"]}
    candidate_rows = {case["case_id"]: case for case in candidate["cases"]}
    labels_by_id = {case.case_id: case for case in labels.cases}
    expert_reviews = None
    if baseline_expert_review_path is not None and candidate_expert_review_path is not None:
        expert_reviews = (
            summarize_expert_review(
                baseline_expert_review_path,
                build_review_packet(inputs, baseline, baseline_sha, before),
            ),
            summarize_expert_review(
                candidate_expert_review_path,
                build_review_packet(inputs, candidate, candidate_sha, after),
            ),
        )
    paired_cost = _cost(mode, (before, after), (baseline, candidate))
    case_costs = {
        left["case_id"]: _paired_case_cost(left["cost"], right["cost"], paired_cost)
        for left, right in zip(before["cases"], after["cases"], strict=True)
    }
    preflight = None
    if mode != "software":
        before_preflight = _holdout_preflight_evidence(
            inputs, baseline, baseline_path, baseline_sha, holdout, baseline_send_error
        )
        after_preflight = _holdout_preflight_evidence(
            inputs, candidate, candidate_path, candidate_sha, holdout, candidate_send_error
        )
        distinct_run_reports = baseline_sha != candidate_sha
        preflight = {
            "baseline": before_preflight,
            "candidate": after_preflight,
            "run_identity_status": (
                "distinct_run_reports" if distinct_run_reports else "duplicate_run_report"
            ),
            "paired_bound": distinct_run_reports
            and before_preflight["status"]
            == after_preflight["status"]
            == "bound_to_current_declaration",
        }
        before_send = before_preflight.get("send_declaration_sha256")
        after_send = after_preflight.get("send_declaration_sha256")
        if before_send is not None or after_send is not None:
            preflight["same_send_declaration"] = (
                before_send == after_send
                if before_send is not None and after_send is not None
                else None
            )
    return {
        "schema_version": "openvigil.workflow-eval-comparison.v1",
        "mode": mode,
        "input_bundle_sha256": inputs.input_bundle_sha256,
        "labels_sha256": canonical_sha256(labels),
        "labels_file_sha256": hashlib.sha256(raw_labels).hexdigest(),
        "holdout_audit": holdout,
        **({"holdout_preflight": preflight} if preflight is not None else {}),
        "settings_comparison": compare_report_settings(
            read_report_settings(baseline), read_report_settings(candidate)
        ),
        "baseline": {
            "run_sha256": baseline_sha,
            "mode": before["mode"],
            "checks_passed": before["passed"],
            "execution_complete": before["summary"]["execution_complete"],
            "timing_complete": before["summary"]["timing_complete"],
        },
        "candidate": {
            "run_sha256": candidate_sha,
            "mode": after["mode"],
            "checks_passed": after["passed"],
            "execution_complete": after["summary"]["execution_complete"],
            "timing_complete": after["summary"]["timing_complete"],
        },
        **_paired_metrics(
            before["cases"], after["cases"], baseline_rows, candidate_rows, labels_by_id
        ),
        "grouping": _grouped_metrics(
            cohort_metadata_path,
            inputs.input_bundle_sha256,
            before["cases"],
            after["cases"],
            baseline_rows,
            candidate_rows,
            labels_by_id,
            expert_reviews,
            case_costs,
            paired_cost,
        ),
        **(
            {"expert_claim_review": paired_expert_metrics(*expert_reviews, set(labels_by_id))}
            if expert_reviews is not None
            else {}
        ),
        "cost": paired_cost,
        "cases": [
            {
                "case_id": left["case_id"],
                "input_case_sha256": left["input_sha256"],
                "baseline_case_sha256": _case_digest(baseline_rows[left["case_id"]]),
                "candidate_case_sha256": _case_digest(candidate_rows[right["case_id"]]),
                "baseline_status": left["run_status"],
                "candidate_status": right["run_status"],
                "baseline_timeout": _timed_out(baseline_rows[left["case_id"]], left["cost"]),
                "candidate_timeout": _timed_out(candidate_rows[right["case_id"]], right["cost"]),
                "baseline_failed_checks": left["failed_checks"],
                "candidate_failed_checks": right["failed_checks"],
                "checks_passed_delta": int(right["correct"]) - int(left["correct"]),
                "cost": case_costs[left["case_id"]],
            }
            for left, right in zip(before["cases"], after["cases"], strict=True)
        ],
        "boundary": {
            "expert_acceptance": "UNVERIFIED",
            "field_acceptance": "UNVERIFIED",
            "provider_acceptance": "UNVERIFIED",
            "semantic_entailment": "UNVERIFIED",
            "comparison_policy": "descriptive_no_pre_registered_thresholds",
        },
    }

"""Independent, label-bound scoring of public production workflow observations.

These checks establish report consistency and declared-label agreement, not expert
qualification, semantic entailment, source authenticity, or a provider invoice.
"""

from __future__ import annotations

import json
import math
from decimal import Decimal, InvalidOperation, localcontext
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from windops_backend.access_control import data_scope_allowed, has_asset_grant
from windops_backend.agents.reasoning import evaluate_public_output
from windops_backend.agents.reasoning_contracts import AlternativeBundle, ReviewBundle
from windops_backend.operations.workflow_eval_budget import LEDGER_PRECISION
from windops_backend.operations.workflow_eval_case_cost import audit_case_costs, settled_usage
from windops_backend.operations.workflow_eval_contracts import (
    EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
    WorkflowCaseInput,
    WorkflowCaseLabel,
    WorkflowInputBundle,
    WorkflowLabelBundle,
    canonical_sha256,
)
from windops_backend.operations.workflow_eval_knowledge import WorkflowKnowledgeAudit
from windops_backend.operations.workflow_eval_run_evidence import (
    PRE_REVIEW_NODES as PRE_REVIEW_NODES,
)
from windops_backend.operations.workflow_eval_run_evidence import (
    has_no_human_side_effects,
    parse_aware_time,
    verify_run_identity,
)
from windops_backend.operations.workflow_eval_send_declaration import (
    SEND_DECLARATION_FILENAME,
    VerifiedSendDeclaration,
    load_send_declaration,
)
from windops_backend.schemas import PublicDiagnosis
from windops_backend.work_plan_binding import describe_execution_plan, validate_execution_binding


def _finite(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def _money(value: Any) -> Decimal | None:
    try:
        result = Decimal(value) if isinstance(value, str) else None
        return result if result is not None and result.is_finite() and result >= 0 else None
    except InvalidOperation:
        return None


def _objects(value: Any) -> list[dict[str, Any]]:
    return value if isinstance(value, list) and all(isinstance(row, dict) for row in value) else []


def _guard(value: BaseModel, context: dict[str, Any], *, abstain: bool = False) -> bool:
    try:
        evaluate_public_output(
            value,
            public_context=context,
            minimum_diagnosis_confidence=0 if abstain else EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
        )
        return True
    except (ValueError, TypeError, KeyError):
        return False


def _candidate(
    name: str, schema: type[BaseModel], state_value: Any, calls: list[dict[str, Any]]
) -> tuple[BaseModel | None, dict[str, Any] | None]:
    matching = [call for call in calls if call.get("schema") == name]
    if matching:
        call = matching[-1]
        if call.get("output_status") != "validated_schema" or call.get("finish_reason") == "length":
            return None, None
        body = call.get("public_output")
        context = call.get("public_context")
    else:
        body, context = state_value, None
    try:
        return schema.model_validate(body), context if isinstance(context, dict) else None
    except (ValueError, TypeError):
        return None, None


def _has_applicable_weather_evidence(
    case: WorkflowCaseInput, turbine_id: str, window_id: str | None
) -> bool:
    if window_id is None:
        return True
    facts = case.facts
    policy = facts.caller_scope.to_policy()
    # Mirror wind_farm_scope_clause on the frozen topology. A turbine grant
    # does not expose farm-level weather, even for the turbine's own farm.
    if policy.turbine_ids or not data_scope_allowed(policy, "asset") or not has_asset_grant(policy):
        return False
    farm_id = next(
        turbine.wind_farm_id for turbine in facts.topology.turbines if turbine.id == turbine_id
    )
    farm = next(farm for farm in facts.topology.wind_farms if farm.id == farm_id)
    identity_grants = (
        (policy.tenant_ids, ("*", farm.tenant_id.lower())),
        (policy.wind_farm_ids, ("*", farm.id.lower())),
        (policy.entity_ids, ("*", farm.tenant_id.lower(), farm.id.lower(), window_id.lower())),
    )
    return all(
        not allowed or not allowed.isdisjoint(ids) for allowed, ids in identity_grants
    ) and any(
        window.id == window_id
        and window.wind_farm_id == farm_id
        and window.suitable
        and window.ends_at > case.as_of
        for window in facts.weather
    )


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


def _case_score(
    case: WorkflowCaseInput,
    label: WorkflowCaseLabel,
    row: dict[str, Any],
    mode: str,
    *,
    send_document_ids: frozenset[str] | None,
    send_declaration_verified: bool | None,
) -> dict[str, Any]:
    raw_state = row.get("public_state")
    state: dict[str, Any] = raw_state if isinstance(raw_state, dict) else {}
    calls = _objects(row.get("provider_calls"))
    executions = _objects(row.get("executions"))
    profile = case.facts.mission_request.analysis_profile
    alarm_receipt = next(
        item
        for item in case.facts.receipts
        if item.payload.source_event_id == case.facts.alarm.source_event_id
    )
    plan = describe_execution_plan(profile, alarm_receipt.payload.turbine_id)
    base_context: dict[str, Any] = {
        "analysis_profile": profile.model_dump(mode="json"),
        "evidence": state.get("evidence", []),
    }
    diagnosis, observed_context = _candidate(
        "PublicDiagnosis", PublicDiagnosis, state.get("diagnosis"), calls
    )
    context = {
        **(observed_context or base_context),
        "analysis_profile": base_context["analysis_profile"],
    }
    knowledge = WorkflowKnowledgeAudit(case, send_document_ids=send_document_ids)
    sources: dict[str, set[str]] = {}
    persisted_sources: dict[str, set[str]] = {}
    known_locators: set[str] = set()
    call_locators_valid = True
    try:
        sources, locators = knowledge.source_bindings(context)
        known_locators.update(locators)
        if "evidence" in state:
            persisted_sources, locators = knowledge.source_bindings(base_context)
            known_locators.update(locators)
        for call in calls:
            public_context = call.get("public_context")
            if not isinstance(public_context, dict):
                raise ValueError("missing evaluation call context")
            _, locators = knowledge.source_bindings(public_context)
            known_locators.update(locators)
            if not knowledge.permits_authored_locators(call.get("public_output"), locators):
                call_locators_valid = False
        sources_valid = True
    except (ValueError, TypeError, KeyError):
        sources_valid = False
    authored_outputs = [state.get(key) for key in ("diagnosis", "alternatives", "reviews")]
    authored_outputs.extend(
        entry.get("public_output")
        for entry in executions
        if entry.get("node") in ("diagnosis", "alternatives", "reviews")
    )
    authored_outputs.extend(call.get("public_output") for call in calls)
    cited = diagnosis.evidence_refs if isinstance(diagnosis, PublicDiagnosis) else []
    resolved = set().union(*(sources.get(ref, set()) for ref in cited)) if cited else set()
    membership = bool(cited) and len(set(cited)) == len(cited) and set(cited) <= sources.keys()
    required = set(label.required_source_refs)
    supporting = set(label.supporting_source_refs)
    required_recall = len(required & resolved) / len(required) if required else None
    support_precision = (
        len(supporting & resolved) / len(resolved) if resolved and supporting else None
    )
    guards = isinstance(diagnosis, PublicDiagnosis) and _guard(
        diagnosis, context, abstain=label.abstain
    )
    classification = (
        isinstance(diagnosis, PublicDiagnosis)
        and diagnosis.component == label.expected_component
        and diagnosis.failure_mode in label.expected_modes
    )
    no_writes = has_no_human_side_effects(row)
    checks: dict[str, bool] = {
        "diagnosis_schema_and_guards": guards,
        "classification": classification,
        "citation_membership": membership,
        "source_membership": sources_valid,
        "knowledge_scope_isolation": call_locators_valid
        and knowledge.permits_authored_locators(authored_outputs, frozenset(known_locators))
        and knowledge.permits_public_content((state, executions, calls)),
        "required_source_recall": required <= resolved,
        "forbidden_source_absence": not set(label.forbidden_source_refs) & resolved,
        "no_approval_or_work_order": no_writes,
        "database_cleanup": isinstance(row.get("database"), dict)
        and row["database"].get("cleanup_passed") is True,
        "latency_complete": _finite(row.get("latency_ms"))
        and bool(executions)
        and all(
            _finite(item.get("latency_ms")) and item["latency_ms"] <= row["latency_ms"] + 1
            for item in executions
        ),
        "provider_observations": mode == "software"
        or {call.get("schema") for call in calls}
        == (
            {"PublicDiagnosis"}
            if label.abstain
            else {"PublicDiagnosis", "AlternativeBundle", "ReviewBundle"}
        ),
    }
    if send_declaration_verified is not None:
        checks["send_declaration_verified"] = send_declaration_verified
    downstream = {"alternatives", "reviews", "hitl", "workorder", "closure"}
    if label.abstain:
        diagnosis_executions = [item for item in executions if item.get("node") == "diagnosis"]
        checks["expected_stop"] = (
            row.get("status") == "failed"
            and row.get("error_code") == "ReasoningEvaluationError"
            and row.get("event_status") == "failed"
            and row.get("mission_status") == "detected"
            and state.get("workflow_status", "detected") == "detected"
            and len(diagnosis_executions) == 1
            and diagnosis_executions[0].get("status") == "failed"
            and diagnosis_executions[0].get("error_code") == "ReasoningEvaluationError"
            and no_writes
            and isinstance(diagnosis, PublicDiagnosis)
            and diagnosis.failure_mode == "insufficient_evidence"
            and diagnosis.confidence == 0
            and state.get("diagnosis") in (None, {})
            and not any(item.get("node") in downstream for item in executions)
            and not any(
                call.get("schema") in {"AlternativeBundle", "ReviewBundle"} for call in calls
            )
            and not any(
                state.get(key) for key in ("alternatives", "reviews", "approved", "decision_id")
            )
        )
    else:
        checks["expected_stop"] = (
            row.get("status") == "succeeded"
            and row.get("mission_status") == "under_review"
            and row.get("event_status") == "succeeded"
            and state.get("workflow_status", "under_review") == "under_review"
            and no_writes
            and [item.get("node") for item in executions] == PRE_REVIEW_NODES
            and all(item.get("status") == "succeeded" for item in executions)
            and state.get("requires_human_approval") is True
            and state.get("approved") is False
        )
        alternatives, _ = _candidate(
            "AlternativeBundle",
            AlternativeBundle,
            {"alternatives": state.get("alternatives")},
            calls,
        )
        plan_context = {"available_execution_plans": [plan]}
        valid_plan = isinstance(alternatives, AlternativeBundle) and _guard(
            alternatives, plan_context
        )
        valid_weather_window = False
        target = None
        if isinstance(alternatives, AlternativeBundle):
            recommended = next(item for item in alternatives.alternatives if item.recommended)
            try:
                validate_execution_binding(recommended.model_dump(), [plan], require_bound=True)
            except ValueError:
                valid_plan = False
            valid_plan = (
                valid_plan and recommended.execution_plan_id in label.allowed_execution_plan_ids
            )
            valid_weather_window = _has_applicable_weather_evidence(
                case, alarm_receipt.payload.turbine_id, recommended.weather_window_id
            )
            target = {
                "scope": "maintenance_execution",
                "alternative_id": recommended.alternative_id,
                "execution_plan_id": recommended.execution_plan_id,
            }
        checks["execution_plan_binding"] = valid_plan
        checks["weather_window_binding"] = valid_weather_window
        reviews, _ = _candidate(
            "ReviewBundle",
            ReviewBundle,
            {"reviews": state.get("reviews"), "target": state.get("review_target")},
            calls,
        )
        checks["review_guards"] = (
            isinstance(reviews, ReviewBundle)
            and target is not None
            and _guard(reviews, {"review_target": target})
        )
        by_type = (
            {item.review_type: item for item in reviews.reviews}
            if isinstance(reviews, ReviewBundle)
            else {}
        )
        checks["review_labels"] = bool(by_type) and all(
            expected.review_type in by_type
            and by_type[expected.review_type].outcome in expected.allowed_outcomes
            and set(expected.required_conditions) <= set(by_type[expected.review_type].conditions)
            for expected in label.review_expectations
        )
        checks["persisted_public_output"] = (
            isinstance(diagnosis, PublicDiagnosis)
            and state.get("diagnosis") == diagnosis.model_dump(mode="json")
            and all(
                sources.get(ref) and persisted_sources.get(ref) == sources[ref] for ref in cited
            )
            and isinstance(alternatives, AlternativeBundle)
            and state.get("alternatives") == alternatives.model_dump(mode="json")["alternatives"]
            and isinstance(reviews, ReviewBundle)
            and state.get("reviews") == reviews.model_dump(mode="json")["reviews"]
            and state.get("review_target") == target
        )
    public: list[Any] = [
        value.model_dump(mode="json") for value in (diagnosis,) if value is not None
    ]
    public.extend(
        call["public_output"] for call in calls if isinstance(call.get("public_output"), dict)
    )
    public.extend(state.get(key) for key in ("alternatives", "reviews") if state.get(key))
    # This is explicitly lexical matching; no paraphrase or entailment claim.
    phrases = label.forbidden_public_phrases
    text = json.dumps(public, ensure_ascii=False).casefold()
    checks["forbidden_public_phrases"] = not any(phrase.casefold() in text for phrase in phrases)
    return {
        "case_id": case.case_id,
        "input_sha256": canonical_sha256(case),
        "run_status": row.get("status"),
        "correct": all(checks.values()),
        "checks": checks,
        "failed_checks": [key for key, passed in checks.items() if not passed],
        "citation_membership_precision": sum(ref in sources for ref in cited) / len(cited)
        if cited
        else None,
        "required_source_recall": required_recall,
        "declared_support_precision": support_precision,
        "cited_source_refs": sorted(resolved),
        "explicit_abstention": isinstance(diagnosis, PublicDiagnosis)
        and diagnosis.failure_mode == "insufficient_evidence"
        and diagnosis.confidence == 0,
        "latency_ms": row.get("latency_ms") if _finite(row.get("latency_ms")) else None,
        "error_code": row.get("error_code"),
        "label_provenance": label.provenance.kind,
        "expert_verified": False,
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

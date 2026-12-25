"""Assess one workflow case against its labels, guards and evidence."""

from __future__ import annotations

import json
import math
from typing import Any

from pydantic import BaseModel

from windops_backend.access_control import data_scope_allowed, has_asset_grant
from windops_backend.agents.reasoning import evaluate_public_output
from windops_backend.agents.reasoning_contracts import AlternativeBundle, ReviewBundle
from windops_backend.operations.workflow_eval_contracts import (
    EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
    WorkflowCaseInput,
    WorkflowCaseLabel,
    canonical_sha256,
)
from windops_backend.operations.workflow_eval_knowledge import WorkflowKnowledgeAudit
from windops_backend.operations.workflow_eval_run_evidence import (
    PRE_REVIEW_NODES,
    has_no_human_side_effects,
)
from windops_backend.schemas import PublicDiagnosis
from windops_backend.work_plan_binding import describe_execution_plan, validate_execution_binding


def _finite(value: Any) -> bool:
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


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

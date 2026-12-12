"""Synthetic acceptance matrix through the actual workflow and local transport."""

from __future__ import annotations

import argparse
import hashlib
import json
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session
from tests.test_workflow_eval_scoring import sample

from windops_backend.agents.embeddings import DeterministicTestEmbeddingProvider
from windops_backend.agents.knowledge_context import (
    knowledge_context_metrics,
    knowledge_prompt_context,
)
from windops_backend.agents.reasoning import LiteLLMReasoningProvider
from windops_backend.models import KnowledgeDocument
from windops_backend.operations import workflow_eval
from windops_backend.operations.workflow_eval_contracts import (
    WorkflowCaseInput,
    canonical_sha256,
    load_label_bundle,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle
from windops_backend.operations.workflow_eval_knowledge import WorkflowKnowledgeAudit
from windops_backend.operations.workflow_eval_observer import (
    EvaluationKnowledgeScopeError,
    PublicCallObserver,
)
from windops_backend.operations.workflow_eval_scoring import score_run

FIXTURES = Path(__file__).parent / "fixtures" / "workflow-eval"
INPUTS = FIXTURES / "matrix-inputs.json"
LABELS = FIXTURES / "matrix-labels.json"
COMPONENT_CONDITION_TYPES = {"vibration_rms", "condition_signal"}


def _case_with_two_readable_documents() -> WorkflowCaseInput:
    case = load_input_bundle(INPUTS).cases[3]
    allowed, other = case.facts.knowledge_documents
    facts = case.facts.model_copy(
        update={
            "knowledge_documents": [
                allowed,
                other.model_copy(
                    update={
                        "tenant_id": allowed.tenant_id,
                        "wind_farm_id": allowed.wind_farm_id,
                        "turbine_id": allowed.turbine_id,
                    }
                ),
            ],
        }
    )
    return WorkflowCaseInput.model_validate(
        {
            **case.model_dump(),
            "facts": facts,
            "source": case.source.model_copy(
                update={"source_snapshot_sha256": canonical_sha256(facts)}
            ),
        }
    )


def _public_reply(name: str, context: dict[str, Any]) -> dict[str, Any]:
    if name == "PublicDiagnosis":
        evidence = context["evidence"]
        observed_signal = any(
            entry["evidence_type"] in COMPONENT_CONDITION_TYPES and entry["source_refs"]
            for entry in evidence
        )
        return {
            "component": context["analysis_profile"]["component"],
            "failure_mode": (
                "early_main_bearing_degradation" if observed_signal else "insufficient_evidence"
            ),
            "confidence": 0.7 if observed_signal else 0,
            "conclusion": (
                "The observed signal requires independent inspection."
                if observed_signal
                else "The observations do not establish a physical failure."
            ),
            "evidence_refs": [
                entry["evidence_id"]
                for entry in evidence
                if entry["source_refs"]
                and (observed_signal or entry["evidence_type"] != "knowledge_citation")
            ],
        }
    if name == "AlternativeBundle":
        plan = context["available_execution_plans"][0]
        return {
            "alternatives": [
                {
                    "alternative_id": "INSPECT",
                    "title": "Inspect under the governed plan",
                    "action": plan["action"],
                    "execution_plan_id": plan["execution_plan_id"],
                    "safety_risk": "medium",
                    "rationale": "Field work requires independent human review.",
                    "recommended": True,
                },
                {
                    "alternative_id": "REVISE",
                    "title": "Request measurements",
                    "action": "Request independent measurements and a revised plan.",
                    "safety_risk": "medium",
                    "rationale": "Waiting for a governed plan.",
                },
                {
                    "alternative_id": "EXPERT",
                    "title": "Request specialist assessment",
                    "action": "Seek specialist assessment before proposing execution.",
                    "safety_risk": "medium",
                    "rationale": "Waiting for independent assessment.",
                },
            ]
        }
    assert name == "ReviewBundle"
    extra_conditions = {
        "resource": []
        if context["resources"]
        else ["Confirm qualified resources before field work."],
        "safety": (
            []
            if any(row["suitable"] for row in context["weather"])
            else ["Verify suitable weather before field work."]
        ),
    }
    return {
        "target": context["review_target"],
        "reviews": [
            {
                "review_type": kind,
                "reviewer_agent": "review_committee",
                "outcome": "conditional_pass",
                "public_summary": "Independent review required.",
                "conditions": [
                    "Verify permits before field work.",
                    *extra_conditions.get(kind, []),
                ],
                "operating_constraints": [],
            }
            for kind in ("engineering", "safety", "economic", "resource", "compliance")
        ],
    }


async def test_frozen_matrix_through_production_workflow(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("WINDOPS_WORKFLOW_EVAL_CHILD", "1")
    monkeypatch.setenv("LITELLM_MODE", "PRODUCTION")
    monkeypatch.setenv("LITELLM_LOCAL_MODEL_COST_MAP", "True")
    import litellm

    import windops_backend.services.workflow as workflow

    async def transport(**kwargs: Any) -> Any:
        request = json.loads(kwargs["messages"][1]["content"])
        assert not {"expected_modes", "review_expectations"} & request["public_context"].keys()
        reply = _public_reply(request["schema"]["title"], request["public_context"])
        return SimpleNamespace(
            model="fixture/offline",
            usage={"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150},
            choices=[
                SimpleNamespace(
                    finish_reason="stop",
                    message=SimpleNamespace(content=json.dumps(reply)),
                )
            ],
        )

    # Let the real evaluator scope and observe the local transport. The test
    # model cannot see the labels, which are loaded only after execution.
    observer = PublicCallObserver()
    monkeypatch.setattr(workflow_eval, "PublicCallObserver", lambda: observer)
    monkeypatch.setattr(litellm, "acompletion", observer.wrap(transport))
    deterministic_embed = DeterministicTestEmbeddingProvider.embed
    embedding_inputs: list[str] = []

    async def audited_embed(
        provider: DeterministicTestEmbeddingProvider, texts: list[str]
    ) -> list[list[float]]:
        async def embed(**kwargs: Any) -> Any:
            embedding_inputs.extend(kwargs["input"])
            return await deterministic_embed(provider, kwargs["input"])

        result: list[list[float]] = await observer.wrap_embedding(embed)(input=texts)
        return result

    monkeypatch.setattr(DeterministicTestEmbeddingProvider, "embed", audited_embed)
    monkeypatch.setattr(
        workflow,
        "build_reasoning_provider",
        lambda settings: LiteLLMReasoningProvider(
            "fixture/offline",
            timeout_seconds=10,
            max_retries=0,
            minimum_diagnosis_confidence=settings.litellm_minimum_diagnosis_confidence,
            max_output_tokens=1000,
        ),
    )
    report = await workflow_eval.run_cases(
        argparse.Namespace(
            inputs=INPUTS,
            output=tmp_path,
            artifact_root=FIXTURES,
            mode="software",
            allow_paid_provider=False,
        )
    )
    inputs = load_input_bundle(INPUTS)
    labels = load_label_bundle(LABELS, inputs)
    score = score_run(inputs, labels, report)
    workflow_eval.write_new_json(tmp_path / "score.json", score)
    assert score["passed"], score
    assert [case["status"] for case in report["cases"]] == [
        "succeeded",
        "failed",
        "failed",
        "succeeded",
        "succeeded",
    ]
    assert score["summary"]["correct"] == 5
    quality = score["summary"]["quality"]
    assert quality["correct_refusals"] == {"matching": 2, "expected": 2}
    assert quality["unexpected_refusals"] == {"observed": 0, "expected_diagnoses": 3}
    assert quality["required_sources"] == {"matched": 3, "expected": 3}
    assert quality["case_latency"]["samples"] == 5
    assert quality["node_latency"]["reviews"]["samples"] == 3
    assert score["boundary"]["field_acceptance"] == "UNVERIFIED"
    assert all(row["approval_count"] == row["work_order_count"] == 0 for row in report["cases"])
    assert all((tmp_path / f"case-{index:03d}.json").is_file() for index in range(5))
    assert "EVAL-DENIED-KNOWLEDGE" not in json.dumps(report)
    assert any("Synthetic bearing inspection guidance\n" in text for text in embedding_inputs)
    assert not any("Amber scope sentinel" in text for text in embedding_inputs)
    assert "EVAL-RETIRED-OEM-MANUAL" in json.dumps(report["cases"][2]["provider_calls"])
    engine = create_engine(f"sqlite:///{tmp_path / 'case-003' / 'workflow.sqlite'}")
    try:
        with Session(engine) as session:
            denied = session.scalar(
                select(KnowledgeDocument).where(KnowledgeDocument.id == "EVAL-DENIED-KNOWLEDGE")
            )
            assert denied is not None and not denied.vectorized
    finally:
        engine.dispose()

    # The authorized review-only scenario still fails if a non-diagnosis
    # prompt or downstream persisted observation includes denied knowledge.
    denied = inputs.cases[3].facts.knowledge_documents[1]
    unauthorized_prompt = deepcopy(report)
    unauthorized_prompt["cases"][3]["provider_calls"][2]["public_context"] = _retrieval_context(
        denied
    )
    altered = score_run(inputs, labels, unauthorized_prompt)
    assert not altered["cases"][3]["checks"]["source_membership"]
    assert not altered["passed"]
    unauthorized_persistence = deepcopy(report)
    unauthorized_persistence["cases"][3]["executions"][-1]["public_output"] = {
        "notes": [denied.title]
    }
    altered = score_run(inputs, labels, unauthorized_persistence)
    assert not altered["cases"][3]["checks"]["knowledge_scope_isolation"]
    assert not altered["passed"]


def _retrieval_context(document: Any, *, version: str | None = None) -> dict[str, Any]:
    ref = "windops://knowledge/passages/matrix-fixture-passage"
    metrics = knowledge_context_metrics(
        [
            {
                "match_type": "knowledge_document",
                "document_id": document.id,
                "document_version": version or document.document_version,
                "passage_id": "matrix-fixture-passage",
                "excerpt": document.body,
                "citation_href": ref,
            }
        ]
    )
    return knowledge_prompt_context(
        [
            {
                "evidence_id": "fixture-reference",
                "evidence_type": "knowledge_citation",
                "summary": "Frozen fixture document.",
                "source_refs": [ref],
                "metrics": metrics,
            }
        ]
    )


@pytest.mark.parametrize("send_restricted", [False, True])
async def test_completion_and_embedding_scope_checks_precede_transport(
    send_restricted: bool,
) -> None:
    case = (
        _case_with_two_readable_documents()
        if send_restricted
        else load_input_bundle(INPUTS).cases[3]
    )
    allowed, denied = case.facts.knowledge_documents
    caller_audit = WorkflowKnowledgeAudit(case)
    send_document_ids = frozenset({allowed.id}) if send_restricted else None
    assert (denied.id in caller_audit.documents) is send_restricted
    permitted = WorkflowKnowledgeAudit(
        case, send_document_ids=send_document_ids
    ).permitted_embedding_inputs
    denied_embeddings = caller_audit.permitted_embedding_inputs - permitted
    calls = []

    async def transport(**kwargs: Any) -> Any:
        calls.append(kwargs)
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    finish_reason="stop",
                    message=SimpleNamespace(
                        content=json.dumps(
                            {
                                "component": "main_bearing",
                                "failure_mode": "fixture",
                                "confidence": 0.7,
                                "conclusion": f"Unapproved source reference: {denied.id}",
                                "evidence_refs": ["fixture-reference"],
                            }
                        )
                    ),
                )
            ]
        )

    observer = PublicCallObserver()
    complete = observer.wrap(transport)
    embed = observer.wrap_embedding(transport)
    with observer.for_case(case, send_document_ids=send_document_ids):
        for context in (
            _retrieval_context(denied),
            _retrieval_context(allowed, version="stale-version"),
        ):
            request = {"schema": {"title": "PublicDiagnosis"}, "public_context": context}
            with pytest.raises(EvaluationKnowledgeScopeError, match="reasoning evidence"):
                await complete(messages=[{}, {"content": json.dumps(request)}])
        with pytest.raises(EvaluationKnowledgeScopeError, match="embedding source"):
            await embed(input=sorted(denied_embeddings) if send_restricted else [denied.body])
        assert calls == []
        assert not observer.calls

        await embed(input=sorted(permitted))
        request = {
            "schema": {"title": "PublicDiagnosis"},
            "public_context": _retrieval_context(allowed),
        }
        with pytest.raises(EvaluationKnowledgeScopeError, match="model output"):
            await complete(messages=[{}, {"content": json.dumps(request)}])
    assert len(calls) == 2
    assert observer.calls[0]["output_status"] == "denied_knowledge_scope"
    assert observer.calls[0]["public_output"] is None
    assert denied.id not in json.dumps(observer.calls)


@pytest.mark.parametrize("authorized", [False, True])
async def test_observer_keeps_frozen_excerpt_but_discards_unknown_public_document_link(
    authorized: bool,
) -> None:
    inputs, _, report = sample()
    case = inputs.cases[0]
    document = case.facts.knowledge_documents[0]
    unknown_link = "windops://knowledge/documents/EVAL-UNDECLARED-REFERENCE"
    body = f"{document.body}\n\nLiteral example from the source: {unknown_link}"
    document = document.model_copy(
        update={"body": body, "body_sha256": hashlib.sha256(body.encode()).hexdigest()}
    )
    facts = case.facts.model_copy(update={"knowledge_documents": [document]})
    case = WorkflowCaseInput.model_validate(
        {
            **case.model_dump(),
            "facts": facts.model_dump(),
            "source": {
                **case.source.model_dump(),
                "source_snapshot_sha256": canonical_sha256(facts),
            },
        }
    )
    link = f"windops://knowledge/documents/{document.id}" if authorized else unknown_link
    diagnosis = {
        **report["cases"][0]["public_state"]["diagnosis"],
        "conclusion": f"Consult {link} before the review.",
        "evidence_refs": ["fixture-reference"],
    }

    async def transport(**_kwargs: Any) -> Any:
        return SimpleNamespace(
            choices=[
                SimpleNamespace(
                    finish_reason="stop", message=SimpleNamespace(content=json.dumps(diagnosis))
                )
            ]
        )

    observer = PublicCallObserver()
    complete = observer.wrap(transport)
    request = {
        "schema": {"title": "PublicDiagnosis"},
        "public_context": _retrieval_context(document),
    }
    messages = [{}, {"content": json.dumps(request)}]
    with observer.for_case(case, send_document_ids=frozenset({document.id})):
        if authorized:
            await complete(messages=messages)
        else:
            with pytest.raises(EvaluationKnowledgeScopeError, match="model output"):
                await complete(messages=messages)

    assert len(observer.calls) == 1
    call = observer.calls[0]
    assert unknown_link in json.dumps(call["public_context"])
    assert call["output_status"] == ("validated_schema" if authorized else "denied_knowledge_scope")
    assert call["public_output"] == (diagnosis if authorized else None)

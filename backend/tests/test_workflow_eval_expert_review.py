"""Semantic review artifacts live outside execution and do not grant qualification."""

from __future__ import annotations

import hashlib
import json
from copy import deepcopy
from pathlib import Path
from typing import Any

import pytest
from tests.test_workflow_eval_scoring import FIXTURES, sample

from windops_backend.operations.workflow_eval import main
from windops_backend.operations.workflow_eval_compare import compare_workflow_files
from windops_backend.operations.workflow_eval_expert_review import (
    prepare_expert_packet,
    summarize_expert_review,
)

INPUT = FIXTURES / "inputs.json"
LABELS = FIXTURES / "labels.json"


def write(path: Path, value: dict[str, Any]) -> Path:
    path.write_text(json.dumps(value), encoding="utf-8")
    return path


def review_for(packet: dict[str, Any]) -> dict[str, Any]:
    return {
        "schema_version": "openvigil.workflow-eval-expert-review.v1",
        "packet_sha256": packet["packet_sha256"],
        "provenance": {
            "kind": "synthetic_fixture",
            "source_summary": "Synthetic review for scoring contract validation",
        },
        "judgments": [
            {
                "case_id": case["case_id"],
                "claim_sha256": claim["claim_sha256"],
                "verdict": "supported",
                "source_refs": claim["available_source_refs"],
                "source_version": "confirmed",
                "time_window": "confirmed",
                "turbine_model": "confirmed",
                "rationale": "Synthetic support declaration",
            }
            for case in packet["cases"]
            for claim in case["claims"]
        ],
    }


def test_review_packet_binds_public_claim_and_trusted_source_versions(tmp_path: Path) -> None:
    inputs, _, run = sample()
    run_path = write(tmp_path / "run.json", run)
    output = tmp_path / "packet.json"
    args = [
        "review-packet",
        "--inputs",
        str(INPUT),
        "--labels",
        str(LABELS),
        "--run",
        str(run_path),
        "--output",
        str(output),
    ]
    assert main(args) == 0
    packet = json.loads(output.read_bytes())
    assert packet == prepare_expert_packet(INPUT, LABELS, run_path)
    assert packet["run_sha256"] == hashlib.sha256(run_path.read_bytes()).hexdigest()
    assert packet["input_bundle_sha256"] == inputs.input_bundle_sha256
    valid, refused = packet["cases"]
    assert valid["status"] == "reviewable"
    assert refused["status"] == "abstained" and refused["claims"] == []
    assert [claim["kind"] for claim in valid["claims"]] == ["diagnosis", "recommended_action"]
    document = inputs.cases[0].facts.knowledge_documents[0]
    assert {
        "kind": "knowledge",
        "source_ref": document.id,
        "version": document.document_version,
        "body_sha256": document.body_sha256,
    } in valid["sources"]
    assert document.body not in output.read_text(encoding="utf-8")
    assert main(args) == 2


def test_review_packet_requires_refusal_to_stop_without_persisted_diagnosis(
    tmp_path: Path,
) -> None:
    _, _, run = sample()
    refused = run["cases"][1]
    refused["public_state"]["diagnosis"] = refused["provider_calls"][0]["public_output"] | {
        "failure_mode": "bearing_seizure_confirmed",
        "confidence": 0.95,
    }
    path = write(tmp_path / "run.json", run)

    case = prepare_expert_packet(INPUT, LABELS, path)["cases"][1]

    assert case["status"] == "unavailable"
    assert case["claims"] == []


def test_same_case_comparison_reports_declared_support_by_group(tmp_path: Path) -> None:
    _, _, old = sample()
    new = deepcopy(old)
    new["cases"][0]["public_state"]["diagnosis"]["conclusion"] = (
        "Changed synthetic diagnostic claim."
    )
    left = write(tmp_path / "baseline.json", old)
    right = write(tmp_path / "candidate.json", new)
    old_packet = prepare_expert_packet(INPUT, LABELS, left)
    new_packet = prepare_expert_packet(INPUT, LABELS, right)
    baseline = review_for(old_packet)
    candidate = review_for(new_packet)
    candidate["judgments"][0]["verdict"] = "unsupported"
    baseline_path = write(tmp_path / "baseline-review.json", baseline)
    candidate_path = write(tmp_path / "candidate-review.json", candidate)
    grouping = write(
        tmp_path / "grouping.json",
        {
            "schema_version": "openvigil.workflow-eval-cohort.v1",
            "input_bundle_sha256": old["input_bundle_sha256"],
            "cases": [
                {
                    "case_id": row["case_id"],
                    "input_case_sha256": row["input_sha256"],
                    "site": f"SITE_{i}",
                    "model": "MODEL_1",
                    "risk": "RISK_1",
                }
                for i, row in enumerate(old["cases"], start=1)
            ],
        },
    )
    result = compare_workflow_files(
        INPUT,
        LABELS,
        left,
        right,
        cohort_metadata_path=grouping,
        baseline_expert_review_path=baseline_path,
        candidate_expert_review_path=candidate_path,
    )
    review = result["expert_claim_review"]
    assert review["baseline"]["support_rate"] == 1
    assert (
        review["baseline"]["review_sha256"]
        == hashlib.sha256(baseline_path.read_bytes()).hexdigest()
    )
    assert review["candidate"]["support_rate"] == 0.5
    assert review["support_rate_delta"] == -0.5
    assert review["candidate"]["cases"] == 2
    assert review["candidate"]["abstained_cases"] == 1
    assert (
        result["grouping"]["by_dimension"]["site"][0]["expert_claim_review"]["baseline"]["claims"]
        == 2
    )
    assert (
        result["grouping"]["by_dimension"]["site"][1]["expert_claim_review"]["candidate"][
            "support_rate"
        ]
        is None
    )
    assert result["boundary"]["expert_acceptance"] == "UNVERIFIED"
    assert result["boundary"]["semantic_entailment"] == "UNVERIFIED"


def test_partial_review_retains_denominator_and_suppresses_delta(tmp_path: Path) -> None:
    _, _, run = sample()
    path = write(tmp_path / "run.json", run)
    packet = prepare_expert_packet(INPUT, LABELS, path)
    review = review_for(packet)
    baseline = write(tmp_path / "all.json", review)
    review["judgments"].pop()
    candidate = write(tmp_path / "partial.json", review)
    result = compare_workflow_files(
        INPUT,
        LABELS,
        path,
        path,
        baseline_expert_review_path=baseline,
        candidate_expert_review_path=candidate,
    )
    evidence = result["expert_claim_review"]
    assert evidence["candidate"]["claims"] == 2
    assert evidence["candidate"]["unreviewed"] == 1
    assert evidence["candidate"]["reviewed_support_rate"] == 1
    assert evidence["candidate"]["support_rate"] is None
    assert evidence["support_rate_delta"] is None
    with pytest.raises(ValueError, match="both sidecars"):
        compare_workflow_files(INPUT, LABELS, path, path, baseline_expert_review_path=baseline)


def test_review_packet_keeps_wrong_classification_and_numeric_claim(tmp_path: Path) -> None:
    _, _, run = sample()
    state = run["cases"][0]["public_state"]
    state["diagnosis"]["failure_mode"] = "different_public_diagnosis"
    state["alternatives"][0]["estimated_cost_cny"] = 640
    path = write(tmp_path / "run.json", run)
    case = prepare_expert_packet(INPUT, LABELS, path)["cases"][0]
    assert case["status"] == "reviewable"
    assert case["claims"][0]["statement"]["failure_mode"] == "different_public_diagnosis"
    assert case["claims"][2]["kind"] == "estimated_cost_cny"
    assert case["claims"][2]["statement"] == {"value": 640}


@pytest.mark.parametrize("change", ["mismatched_target", "missing_reviews"])
def test_review_packet_requires_persisted_review_of_the_same_recommendation(
    tmp_path: Path, change: str
) -> None:
    _, _, run = sample()
    state = run["cases"][0]["public_state"]
    if change == "mismatched_target":
        state["review_target"]["alternative_id"] = "reassess"
    else:
        state.pop("reviews")

    path = write(tmp_path / "run.json", run)
    case = prepare_expert_packet(INPUT, LABELS, path)["cases"][0]
    assert case["status"] == "unavailable"
    assert case["claims"] == []


def test_unavailable_case_does_not_appear_as_reviewed(tmp_path: Path) -> None:
    _, _, run = sample()
    baseline = write(tmp_path / "baseline.json", run)
    run["cases"][0]["status"] = "not_executed"
    candidate = write(tmp_path / "candidate.json", run)
    a = write(
        tmp_path / "baseline-review.json",
        review_for(prepare_expert_packet(INPUT, LABELS, baseline)),
    )
    b = write(
        tmp_path / "candidate-review.json",
        review_for(prepare_expert_packet(INPUT, LABELS, candidate)),
    )
    review = compare_workflow_files(
        INPUT,
        LABELS,
        baseline,
        candidate,
        baseline_expert_review_path=a,
        candidate_expert_review_path=b,
    )["expert_claim_review"]
    assert review["candidate"]["cases"] == 2
    assert review["candidate"]["unavailable_cases"] == 1
    assert review["candidate"]["reviewed"] == 0
    assert review["support_rate_delta"] is None


@pytest.mark.parametrize(
    "problem", ["other_run", "missing_claim", "duplicate", "source", "version", "early"]
)
def test_rejects_unbound_or_unqualified_review_data(tmp_path: Path, problem: str) -> None:
    _, _, run = sample()
    path = write(tmp_path / "run.json", run)
    packet = prepare_expert_packet(INPUT, LABELS, path)
    review = review_for(packet)
    if problem == "other_run":
        path.write_text(json.dumps(run, indent=2), encoding="utf-8")
        packet = prepare_expert_packet(INPUT, LABELS, path)
    elif problem == "missing_claim":
        review["judgments"][0]["claim_sha256"] = "a" * 64
    elif problem == "duplicate":
        review["judgments"].append(deepcopy(review["judgments"][0]))
    elif problem == "source":
        review["judgments"][0]["source_refs"] = ["unbound-source"]
    elif problem == "version":
        review["judgments"][0]["source_version"] = "not_applicable"
    else:
        review["provenance"]["reviewed_at"] = "2020-01-01T00:00:00Z"
    with pytest.raises(ValueError):
        summarize_expert_review(write(tmp_path / "review.json", review), packet)

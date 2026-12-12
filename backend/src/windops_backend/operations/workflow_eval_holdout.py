"""Offline separation checks for frozen development and holdout workflow inputs."""

from __future__ import annotations

import hashlib
from collections import defaultdict
from collections.abc import Callable, Collection, Mapping
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, Field, ValidationError

from windops_backend.operations.workflow_eval_contracts import (
    Identifier,
    Sha256,
    SourceRecord,
    WorkflowCaseInput,
    WorkflowInputBundle,
    canonical_sha256,
    parse_bundle_json,
    read_bundle_bytes,
)
from windops_backend.operations.workflow_eval_inputs import load_input_bundle

Partition = Literal["development", "holdout"]
OpaqueCode = Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_-]{0,47}$")]
PASS_STATUSES = frozenset({"declared_checks_passed", "synthetic_checks_passed"})


class _HoldoutCase(SourceRecord):
    partition: Partition
    case_id: Identifier
    input_case_sha256: Sha256
    event_lineage: OpaqueCode


class StewardApproval(SourceRecord):
    steward_code: OpaqueCode
    approved_at: AwareDatetime
    approval_artifact_sha256: Sha256


class _HoldoutManifest(SourceRecord):
    schema_version: Literal["openvigil.workflow-eval-holdout-manifest.v1"]
    development_input_bundle_sha256: Sha256
    holdout_input_bundle_sha256: Sha256
    cases: list[_HoldoutCase] = Field(min_length=2, max_length=256)
    approval: StewardApproval | None = None


def _load_manifest(
    path: Path, development_sha: str, holdout_sha: str, cases: dict[tuple[str, str], str]
) -> tuple[_HoldoutManifest, str]:
    raw = read_bundle_bytes(path)
    try:
        manifest = _HoldoutManifest.model_validate_json(raw)
    except ValidationError:
        raise ValueError("invalid holdout manifest") from None
    if (
        manifest.development_input_bundle_sha256 != development_sha
        or manifest.holdout_input_bundle_sha256 != holdout_sha
    ):
        raise ValueError("holdout manifest bundle SHA-256 mismatch")
    bindings = {(row.partition, row.case_id): row.input_case_sha256 for row in manifest.cases}
    if len(bindings) != len(manifest.cases) or bindings != cases:
        raise ValueError("holdout manifest must bind each case in its partition exactly once")
    return manifest, hashlib.sha256(raw).hexdigest()


def _index_cases(
    bundle: WorkflowInputBundle,
    digests: dict[str, str],
    key: Callable[[WorkflowCaseInput], str],
) -> dict[str, list[str]]:
    rows: defaultdict[str, list[str]] = defaultdict(list)
    for case in bundle.cases:
        rows[key(case)].append(digests[case.case_id])
    return dict(rows)


def _overlap(
    left: Mapping[str, Collection[str]], right: Mapping[str, Collection[str]]
) -> dict[str, Any]:
    matches = [
        {"development_case_sha256": sorted(left[key]), "holdout_case_sha256": sorted(right[key])}
        for key in left.keys() & right.keys()
    ]
    matches.sort(key=lambda row: (row["development_case_sha256"], row["holdout_case_sha256"]))
    return {"groups": len(matches), "matches": matches}


def _event_keys(bundle: WorkflowInputBundle) -> set[str]:
    return {
        row.payload.source_event_id.casefold()
        for case in bundle.cases
        for row in case.facts.receipts
    }


def _sample_index(bundle: WorkflowInputBundle, digests: dict[str, str]) -> dict[str, set[str]]:
    rows: defaultdict[str, set[str]] = defaultdict(set)
    for case in bundle.cases:
        for sample in case.facts.samples:
            rows[sample.source_event_id.casefold()].add(digests[case.case_id])
    return dict(rows)


def audit_holdout(
    development: WorkflowInputBundle, holdout: WorkflowInputBundle, manifest_path: Path | None
) -> dict[str, Any]:
    """Check exact facts, alarm-event anchors, and any registered event lineage."""
    left = {case.case_id: canonical_sha256(case) for case in development.cases}
    right = {case.case_id: canonical_sha256(case) for case in holdout.cases}
    development_sha = development.input_bundle_sha256
    holdout_sha = holdout.input_bundle_sha256
    manifest_sha = None
    manifest = None
    if manifest_path is not None:
        manifest, manifest_sha = _load_manifest(
            manifest_path,
            development_sha,
            holdout_sha,
            {
                **{("development", key): value for key, value in left.items()},
                **{("holdout", key): value for key, value in right.items()},
            },
        )

    left_anchors = _index_cases(
        development, left, lambda case: case.facts.alarm.source_event_id.casefold()
    )
    right_anchors = _index_cases(
        holdout, right, lambda case: case.facts.alarm.source_event_id.casefold()
    )
    development_exposure: defaultdict[str, set[str]] = defaultdict(set)
    holdout_exposure: defaultdict[str, set[str]] = defaultdict(set)
    for left_index, right_index in (
        (left_anchors, _sample_index(holdout, right)),
        (_sample_index(development, left), right_anchors),
    ):
        for event in left_index.keys() & right_index.keys():
            development_exposure[event].update(left_index[event])
            holdout_exposure[event].update(right_index[event])
    overlap = {
        "identical_facts": _overlap(
            _index_cases(development, left, lambda case: case.source.source_snapshot_sha256),
            _index_cases(holdout, right, lambda case: case.source.source_snapshot_sha256),
        ),
        "shared_alarm_event": _overlap(left_anchors, right_anchors),
        "target_event_in_opposite_samples": _overlap(development_exposure, holdout_exposure),
    }
    if manifest is not None:
        lineage: dict[Partition, defaultdict[str, list[str]]] = {
            "development": defaultdict(list),
            "holdout": defaultdict(list),
        }
        for row in manifest.cases:
            lineage[row.partition][row.event_lineage].append(row.input_case_sha256)
        overlap["declared_event_lineage"] = _overlap(lineage["development"], lineage["holdout"])

    synthetic_count = sum(
        case.source.kind == "synthetic_fixture" for case in (*development.cases, *holdout.cases)
    )
    approval = manifest.approval if manifest is not None else None
    if manifest is None:
        status = "manifest_missing"
    elif approval is None:
        status = "approval_incomplete"
    elif synthetic_count:
        status = "synthetic_checks_passed"
    else:
        status = "declared_checks_passed"
    if any(item["groups"] for item in overlap.values()):
        status = "overlap_found"

    shared_background = (
        (_event_keys(development) & _event_keys(holdout))
        - (left_anchors.keys() & right_anchors.keys())
        - development_exposure.keys()
    )
    return {
        "schema_version": "openvigil.workflow-eval-holdout-audit.v1",
        "status": status,
        "development": {"input_bundle_sha256": development_sha, "cases": len(left)},
        "holdout": {"input_bundle_sha256": holdout_sha, "cases": len(right)},
        "manifest_sha256": manifest_sha,
        "approval": {
            "status": "declared" if approval is not None else "missing",
            "artifact_sha256": approval.approval_artifact_sha256 if approval is not None else None,
        },
        "overlap": overlap,
        "shared_background_event_count": len(shared_background),
        "synthetic_case_count": synthetic_count,
        "boundary": {
            "approval_authenticity": "UNVERIFIED",
            "external_holdout_independence": "UNVERIFIED",
            "lineage_truth": "UNVERIFIED",
        },
    }


def audit_holdout_files(
    development_path: Path, holdout_path: Path, manifest_path: Path | None
) -> dict[str, Any]:
    return audit_holdout(
        load_input_bundle(development_path), load_input_bundle(holdout_path), manifest_path
    )


def require_provider_holdout_audit(
    development_path: Path, holdout: WorkflowInputBundle, manifest_path: Path
) -> dict[str, Any]:
    """Require complete, non-synthetic declarations before a holdout provider run."""
    audit = audit_holdout(load_input_bundle(development_path), holdout, manifest_path)
    if audit["status"] != "declared_checks_passed":
        raise ValueError(
            "provider holdout preflight requires a complete, disjoint field declaration"
        )
    return audit


def verify_frozen_provider_holdout_audit(
    path: Path,
    holdout: WorkflowInputBundle,
    expected_sha256: str,
    *,
    require_target_sample_check: bool = False,
) -> dict[str, Any]:
    """Bind the parent's approved audit bytes to the worker's exact inputs."""
    raw = read_bundle_bytes(path)
    if hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ValueError("frozen provider holdout audit SHA-256 mismatch")
    audit = parse_bundle_json(raw)
    if (
        not isinstance(audit, dict)
        or audit.get("schema_version") != "openvigil.workflow-eval-holdout-audit.v1"
        or audit.get("status") != "declared_checks_passed"
        or audit.get("holdout")
        != {"input_bundle_sha256": holdout.input_bundle_sha256, "cases": len(holdout.cases)}
    ):
        raise ValueError("frozen provider holdout audit does not bind the current inputs")
    if require_target_sample_check:
        overlap = audit.get("overlap")
        if not isinstance(overlap, dict) or overlap.get("target_event_in_opposite_samples") != {
            "groups": 0,
            "matches": [],
        }:
            raise ValueError("frozen provider holdout audit lacks a passing target sample check")
    return audit

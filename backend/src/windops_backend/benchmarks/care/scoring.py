from __future__ import annotations

import argparse
import json
import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import windops_backend.benchmarks.care.scoring_event as _event
import windops_backend.benchmarks.care.scoring_metrics as _metrics
import windops_backend.benchmarks.care.scoring_prediction as _scoring_prediction

# Preserve the existing module API and object identities.
CareEventTruth = _event.CareEventTruth
FinalCareEvaluator = _event.FinalCareEvaluator
PredictionTruthVault = _event.PredictionTruthVault
_FinalEvaluationCapability = _event._FinalEvaluationCapability
_reference_earliness_weights = _event._reference_earliness_weights

_aggregate_results = _metrics._aggregate_results
_average_precision = _metrics._average_precision
_f_beta = _metrics._f_beta
_quantile = _metrics._quantile
aggregate_evaluation_results = _metrics.aggregate_evaluation_results

SCORE_PROTOCOL_VERSION = _scoring_prediction.SCORE_PROTOCOL_VERSION
SCORE_PROTOCOL_SCHEMA_VERSION = _scoring_prediction.SCORE_PROTOCOL_SCHEMA_VERSION
PREDICTION_ARTIFACT_SCHEMA_VERSION = _scoring_prediction.PREDICTION_ARTIFACT_SCHEMA_VERSION
EVALUATION_ARTIFACT_SCHEMA_VERSION = _scoring_prediction.EVALUATION_ARTIFACT_SCHEMA_VERSION
THRESHOLD_POLICY_SCHEMA_VERSION = _scoring_prediction.THRESHOLD_POLICY_SCHEMA_VERSION
POINT_BETA = _scoring_prediction.POINT_BETA
EVENT_BETA = _scoring_prediction.EVENT_BETA
CRITICALITY_THRESHOLD = _scoring_prediction.CRITICALITY_THRESHOLD
EARLINESS_START_NUMERATOR = _scoring_prediction.EARLINESS_START_NUMERATOR
EARLINESS_START_DENOMINATOR = _scoring_prediction.EARLINESS_START_DENOMINATOR
COMPONENT_WEIGHTS = _scoring_prediction.COMPONENT_WEIGHTS
RUN_PURPOSES = _scoring_prediction.RUN_PURPOSES
CALIBRATION_SPLITS = _scoring_prediction.CALIBRATION_SPLITS
MODEL_SELECTION_SPLITS = _scoring_prediction.MODEL_SELECTION_SPLITS
GENERALIZATION_PROTOCOLS = _scoring_prediction.GENERALIZATION_PROTOCOLS
DISABLED_GENERALIZATION_PROTOCOL = _scoring_prediction.DISABLED_GENERALIZATION_PROTOCOL
PAPER_URL = _scoring_prediction.PAPER_URL
REFERENCE_RELEASE_URL = _scoring_prediction.REFERENCE_RELEASE_URL
REFERENCE_COMMIT = _scoring_prediction.REFERENCE_COMMIT
REFERENCE_SCORE_SOURCE_URL = _scoring_prediction.REFERENCE_SCORE_SOURCE_URL
REFERENCE_CRITICALITY_SOURCE_URL = _scoring_prediction.REFERENCE_CRITICALITY_SOURCE_URL
REFERENCE_SCORE_SOURCE_SHA256 = _scoring_prediction.REFERENCE_SCORE_SOURCE_SHA256
REFERENCE_CRITICALITY_SOURCE_SHA256 = _scoring_prediction.REFERENCE_CRITICALITY_SOURCE_SHA256
PAPER_PDF_SHA256 = _scoring_prediction.PAPER_PDF_SHA256
CareScoreError = _scoring_prediction.CareScoreError
_canonical_json_bytes = _scoring_prediction._canonical_json_bytes
_canonical_hash = _scoring_prediction._canonical_hash
_require_nonempty = _scoring_prediction._require_nonempty
_require_finite = _scoring_prediction._require_finite
build_score_protocol = _scoring_prediction.build_score_protocol
verify_score_protocol = _scoring_prediction.verify_score_protocol
CalibrationInput = _scoring_prediction.CalibrationInput
ThresholdPolicy = _scoring_prediction.ThresholdPolicy
fixed_threshold_policy = _scoring_prediction.fixed_threshold_policy
ModelSelectionProvenance = _scoring_prediction.ModelSelectionProvenance
PredictionPoint = _scoring_prediction.PredictionPoint
PredictionBatch = _scoring_prediction.PredictionBatch
_verify_threshold_policy = _scoring_prediction._verify_threshold_policy
build_prediction_artifact = _scoring_prediction.build_prediction_artifact
verify_prediction_artifact = _scoring_prediction.verify_prediction_artifact


@dataclass(frozen=True, slots=True)
class EvaluationRunSpec:
    run_id: str
    purpose: str
    generalization_protocol: str
    event_ids: tuple[int, ...]
    model_id: str
    model_version: str
    created_at: str
    farm: str | None = None
    held_out_asset_id: str | None = None

    def __post_init__(self) -> None:
        for field_name, value in (
            ("run_id", self.run_id),
            ("model_id", self.model_id),
            ("model_version", self.model_version),
            ("created_at", self.created_at),
        ):
            _require_nonempty(value, field=field_name)
        if self.purpose not in RUN_PURPOSES:
            raise CareScoreError(f"unknown evaluation run purpose: {self.purpose}")
        if self.generalization_protocol not in GENERALIZATION_PROTOCOLS:
            raise CareScoreError(f"unknown generalization protocol: {self.generalization_protocol}")
        if self.generalization_protocol == DISABLED_GENERALIZATION_PROTOCOL:
            raise CareScoreError(
                "cross-farm evaluation is disabled until the canonical ontology is complete"
            )
        if not self.event_ids or len(self.event_ids) != len(set(self.event_ids)):
            raise CareScoreError("evaluation run event IDs must be non-empty and unique")
        if self.generalization_protocol == "care-event-train-prediction-v6":
            if len(self.event_ids) != 1:
                raise CareScoreError("single-event protocol requires exactly one event")
            if self.held_out_asset_id is not None:
                raise CareScoreError("single-event protocol cannot declare a held-out asset")
        if self.generalization_protocol == "within-farm-leave-one-turbine-out-v1":
            if self.farm not in {"A", "B", "C"} or not self.held_out_asset_id:
                raise CareScoreError(
                    "within-farm leave-one-turbine-out requires one farm and held-out asset"
                )

    def to_dict(self) -> dict[str, Any]:
        return {
            "run_id": self.run_id,
            "purpose": self.purpose,
            "generalization_protocol": self.generalization_protocol,
            "event_ids": list(self.event_ids),
            "model_id": self.model_id,
            "model_version": self.model_version,
            "created_at": self.created_at,
            "farm": self.farm,
            "held_out_asset_id": self.held_out_asset_id,
            "prediction_truth_available_to_training_or_calibration": False,
        }


@dataclass(frozen=True, slots=True)
class EvaluationFailure:
    event_id: int
    category: str
    reason: str

    def __post_init__(self) -> None:
        if self.event_id < 0:
            raise CareScoreError("failed evaluation event_id must be non-negative")
        if self.category not in {"data", "model"}:
            raise CareScoreError("evaluation failure category must be data or model")
        _require_nonempty(self.reason, field="evaluation failure reason")

    def to_result(self) -> dict[str, Any]:
        payload = {
            "event_id": self.event_id,
            "status": f"{self.category}-failure",
            "failure_reason": self.reason,
        }
        return {**payload, "event_result_sha256": _canonical_hash(payload)}


def build_evaluation_artifact(
    run: EvaluationRunSpec,
    evaluator: FinalCareEvaluator,
    predictions: Sequence[Mapping[str, Any]],
    *,
    protocol: Mapping[str, Any] | None = None,
    failures: Sequence[EvaluationFailure] = (),
    approval_lineage: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    protocol_value = dict(protocol or build_score_protocol())
    verify_score_protocol(protocol_value)
    if len(predictions) + len(failures) != len(run.event_ids):
        raise CareScoreError("evaluation run outcomes do not match event IDs")
    by_event: dict[int, Mapping[str, Any]] = {}
    for prediction in predictions:
        verify_prediction_artifact(prediction)
        event_id = int(prediction["event_id"])
        if event_id in by_event:
            raise CareScoreError("evaluation run contains duplicate prediction events")
        by_event[event_id] = prediction
        if (
            prediction["model_id"] != run.model_id
            or prediction["model_version"] != run.model_version
        ):
            raise CareScoreError("evaluation run model identity does not match prediction artifact")
        if run.generalization_protocol == "within-farm-leave-one-turbine-out-v1":
            if prediction["farm"] != run.farm:
                raise CareScoreError("within-farm run contains a cross-farm prediction")
            if prediction["source_asset_id"] != run.held_out_asset_id:
                raise CareScoreError("within-farm run contains a non-held-out asset prediction")
    failures_by_event = {failure.event_id: failure for failure in failures}
    if len(failures_by_event) != len(failures) or set(by_event).intersection(failures_by_event):
        raise CareScoreError("evaluation run contains duplicate event outcomes")
    if set(by_event).union(failures_by_event) != set(run.event_ids):
        raise CareScoreError("evaluation run event IDs do not match event outcomes")

    ordered_predictions = [by_event[event_id] for event_id in run.event_ids if event_id in by_event]
    results = [
        (
            evaluator.evaluate_event(by_event[event_id])
            if event_id in by_event
            else failures_by_event[event_id].to_result()
        )
        for event_id in run.event_ids
    ]
    truth_records = [
        {
            "event_id": result["event_id"],
            "farm": result["farm"],
            "source_asset_id": result["source_asset_id"],
            "event_label": result["event_label"],
            "event_start_source_row_id": result.get("event_start_source_row_id"),
            "event_end_source_row_id": result.get("event_end_source_row_id"),
            "failure_type": result.get("failure_type"),
        }
        for result in results
        if result["status"] in {"scored", "unscorable"}
    ]
    payload: dict[str, Any] = {
        "schema_version": EVALUATION_ARTIFACT_SCHEMA_VERSION,
        "score_protocol": protocol_value,
        "run": run.to_dict(),
        "predictions": ordered_predictions,
        "failures": [
            {
                "event_id": failure.event_id,
                "category": failure.category,
                "reason": failure.reason,
            }
            for failure in failures
        ],
        "truth_domain": {
            "accessed_by": "FinalCareEvaluator",
            "available_to_training_or_calibration": False,
            "records": truth_records,
        },
        "event_results": results,
        "summary": _aggregate_results(results, ordered_predictions),
    }
    if approval_lineage is not None:
        payload["care_approval"] = dict(approval_lineage)
    return {**payload, "evaluation_artifact_sha256": _canonical_hash(payload)}


def _verify_evaluation_artifact_envelope(artifact: Mapping[str, Any]) -> None:
    actual = artifact.get("evaluation_artifact_sha256")
    if not isinstance(actual, str):
        raise CareScoreError("evaluation artifact is missing evaluation_artifact_sha256")
    unsigned = {
        key: value for key, value in artifact.items() if key != "evaluation_artifact_sha256"
    }
    if _canonical_hash(unsigned) != actual:
        raise CareScoreError("evaluation artifact hash mismatch")
    if artifact.get("schema_version") != EVALUATION_ARTIFACT_SCHEMA_VERSION:
        raise CareScoreError("unsupported evaluation artifact schema")
    protocol = artifact.get("score_protocol")
    if not isinstance(protocol, Mapping):
        raise CareScoreError("evaluation artifact protocol is malformed")
    verify_score_protocol(protocol)
    predictions = artifact.get("predictions")
    if not isinstance(predictions, list):
        raise CareScoreError("evaluation artifact predictions are malformed")
    for prediction in predictions:
        if not isinstance(prediction, Mapping):
            raise CareScoreError("evaluation artifact prediction is malformed")
        verify_prediction_artifact(prediction)


def verify_evaluation_artifact(artifact: Mapping[str, Any]) -> None:
    """Verify both the immutable envelope and complete score recomputation."""

    _verify_evaluation_artifact_envelope(artifact)
    recompute_evaluation_artifact(artifact)


def recompute_evaluation_artifact(artifact: Mapping[str, Any]) -> dict[str, Any]:
    """Recompute every event and aggregate from the immutable saved artifact."""

    _verify_evaluation_artifact_envelope(artifact)
    truth_domain = artifact.get("truth_domain")
    run_raw = artifact.get("run")
    predictions = artifact.get("predictions")
    protocol = artifact.get("score_protocol")
    if (
        not isinstance(truth_domain, Mapping)
        or not isinstance(run_raw, Mapping)
        or not isinstance(predictions, list)
        or not isinstance(protocol, Mapping)
    ):
        raise CareScoreError("evaluation artifact recomputation inputs are malformed")
    if (
        truth_domain.get("accessed_by") != "FinalCareEvaluator"
        or truth_domain.get("available_to_training_or_calibration") is not False
    ):
        raise CareScoreError("evaluation artifact truth-domain boundary is invalid")
    records = truth_domain.get("records")
    if not isinstance(records, list):
        raise CareScoreError("evaluation artifact truth records are malformed")
    truths = [
        CareEventTruth(
            event_id=int(record["event_id"]),
            farm=str(record["farm"]),
            source_asset_id=str(record["source_asset_id"]),
            event_label=str(record["event_label"]),
            event_start_source_row_id=int(record["event_start_source_row_id"]),
            event_end_source_row_id=int(record["event_end_source_row_id"]),
            failure_type=(
                str(record["failure_type"]) if record.get("failure_type") is not None else None
            ),
        )
        for record in records
        if isinstance(record, Mapping)
    ]
    if len(truths) != len(records):
        raise CareScoreError("evaluation artifact contains a malformed truth record")
    run = EvaluationRunSpec(
        run_id=str(run_raw["run_id"]),
        purpose=str(run_raw["purpose"]),
        generalization_protocol=str(run_raw["generalization_protocol"]),
        event_ids=tuple(int(event_id) for event_id in run_raw["event_ids"]),
        model_id=str(run_raw["model_id"]),
        model_version=str(run_raw["model_version"]),
        created_at=str(run_raw["created_at"]),
        farm=str(run_raw["farm"]) if run_raw.get("farm") is not None else None,
        held_out_asset_id=(
            str(run_raw["held_out_asset_id"])
            if run_raw.get("held_out_asset_id") is not None
            else None
        ),
    )
    failures_raw = artifact.get("failures")
    if not isinstance(failures_raw, list):
        raise CareScoreError("evaluation artifact failures are malformed")
    failures = [
        EvaluationFailure(
            event_id=int(failure["event_id"]),
            category=str(failure["category"]),
            reason=str(failure["reason"]),
        )
        for failure in failures_raw
        if isinstance(failure, Mapping)
    ]
    if len(failures) != len(failures_raw):
        raise CareScoreError("evaluation artifact contains a malformed failure")
    rebuilt = build_evaluation_artifact(
        run,
        FinalCareEvaluator(PredictionTruthVault(truths)),
        predictions,
        protocol=protocol,
        failures=failures,
        approval_lineage=(
            artifact.get("care_approval")
            if isinstance(artifact.get("care_approval"), Mapping)
            else None
        ),
    )
    if _canonical_json_bytes(rebuilt) != _canonical_json_bytes(artifact):
        raise CareScoreError("evaluation artifact cannot be reproduced from its saved inputs")
    return rebuilt


def write_score_protocol(path: Path, protocol: Mapping[str, Any] | None = None) -> None:
    value = dict(protocol or build_score_protocol())
    verify_score_protocol(value)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(
        json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8") + b"\n"
    )


def write_evaluation_artifact(path: Path, artifact: Mapping[str, Any]) -> None:
    verify_evaluation_artifact(artifact)
    run = artifact.get("run")
    if not isinstance(run, Mapping):
        raise CareScoreError("evaluation artifact run is malformed")
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = (
        json.dumps(artifact, ensure_ascii=False, indent=2, sort_keys=True).encode("utf-8") + b"\n"
    )
    if run.get("purpose") == "final-holdout":
        try:
            descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o640)
        except FileExistsError as exc:
            raise CareScoreError(
                "final-holdout evaluation artifacts cannot be overwritten"
            ) from exc
        with os.fdopen(descriptor, "wb") as handle:
            handle.write(payload)
        return
    path.write_bytes(payload)


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Write the immutable care-score-v6 protocol")
    parser.add_argument("--output", required=True, type=Path)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = _build_parser().parse_args(argv)
    write_score_protocol(args.output)
    print(json.dumps({"output": str(args.output), **build_score_protocol()["authority"]}, indent=2))
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())

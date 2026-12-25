"""Grant the final evaluator access to event truth after prediction verification."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

from windops_backend.benchmarks.care.scoring_metrics import _f_beta
from windops_backend.benchmarks.care.scoring_prediction import (
    CRITICALITY_THRESHOLD,
    EARLINESS_START_DENOMINATOR,
    EARLINESS_START_NUMERATOR,
    POINT_BETA,
    CareScoreError,
    _canonical_hash,
    _require_nonempty,
    verify_prediction_artifact,
)


@dataclass(frozen=True, slots=True)
class CareEventTruth:
    event_id: int
    farm: str
    source_asset_id: str
    event_label: str
    event_start_source_row_id: int
    event_end_source_row_id: int
    failure_type: str | None = None

    def __post_init__(self) -> None:
        if self.event_id < 0:
            raise CareScoreError("truth event_id must be non-negative")
        if self.farm not in {"A", "B", "C"}:
            raise CareScoreError("truth farm must be A, B, or C")
        if self.event_label not in {"anomaly", "normal"}:
            raise CareScoreError("event truth label must be anomaly or normal")
        if self.event_start_source_row_id > self.event_end_source_row_id:
            raise CareScoreError("event truth interval is reversed")
        _require_nonempty(self.source_asset_id, field="truth source asset ID")

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "farm": self.farm,
            "source_asset_id": self.source_asset_id,
            "event_label": self.event_label,
            "event_start_source_row_id": self.event_start_source_row_id,
            "event_end_source_row_id": self.event_end_source_row_id,
            "failure_type": self.failure_type,
        }


@dataclass(frozen=True, slots=True)
class _FinalEvaluationCapability:
    vault_nonce: object


class PredictionTruthVault:
    """Prediction truth domain; it intentionally exposes no public read API."""

    __slots__ = ("__nonce", "__records")

    def __init__(self, records: Sequence[CareEventTruth]) -> None:
        if not records:
            raise CareScoreError("prediction truth vault must contain at least one event")
        by_id = {record.event_id: record for record in records}
        if len(by_id) != len(records):
            raise CareScoreError("prediction truth vault contains duplicate event IDs")
        self.__records = by_id
        self.__nonce = object()

    def _issue_final_evaluator_capability(self) -> _FinalEvaluationCapability:
        return _FinalEvaluationCapability(self.__nonce)

    def _read_for_final_evaluator(
        self,
        event_id: int,
        capability: _FinalEvaluationCapability,
    ) -> CareEventTruth:
        if capability.vault_nonce is not self.__nonce:
            raise CareScoreError("prediction truth access denied")
        try:
            return self.__records[event_id]
        except KeyError as exc:
            raise CareScoreError(f"prediction truth missing for event {event_id}") from exc


def _reference_earliness_weights(event_length: int) -> list[float]:
    if event_length <= 0:
        raise CareScoreError("earliness requires a non-empty event window")
    scale = EARLINESS_START_DENOMINATOR
    start_of_descend = EARLINESS_START_NUMERATOR / EARLINESS_START_DENOMINATOR
    scaled_event_length = event_length * scale
    change_point = int(scaled_event_length * start_of_descend)
    slope = 1 / (1 - start_of_descend)
    offset = scale / (1 - start_of_descend)
    denominator = scaled_event_length - 1
    weights: list[float] = []
    for index in range(event_length):
        scaled_index = index * scale
        if scaled_index < change_point:
            raw_weight = float(scale)
        else:
            x_value = 0.0 if denominator == 0 else scale * scaled_index / denominator
            raw_weight = offset - slope * x_value
        weights.append(raw_weight / scale)
    return weights


class FinalCareEvaluator:
    """The only component granted access to prediction truth."""

    __slots__ = ("_capability", "_truth_vault")

    def __init__(self, truth_vault: PredictionTruthVault) -> None:
        self._truth_vault = truth_vault
        self._capability = truth_vault._issue_final_evaluator_capability()

    def evaluate_event(self, prediction_artifact: Mapping[str, Any]) -> dict[str, Any]:
        verify_prediction_artifact(prediction_artifact)
        event_id = int(prediction_artifact["event_id"])
        truth = self._truth_vault._read_for_final_evaluator(event_id, self._capability)
        if (
            truth.farm != prediction_artifact["farm"]
            or truth.source_asset_id != prediction_artifact["source_asset_id"]
        ):
            raise CareScoreError("prediction artifact identity does not match event truth")

        common_result: dict[str, Any] = {
            "event_id": event_id,
            "farm": truth.farm,
            "source_asset_id": truth.source_asset_id,
            "event_label": truth.event_label,
            "failure_type": truth.failure_type,
            "event_start_source_row_id": truth.event_start_source_row_id,
            "event_end_source_row_id": truth.event_end_source_row_id,
            "prediction_artifact_sha256": prediction_artifact["prediction_artifact_sha256"],
        }

        points = prediction_artifact["points"]
        row_positions = {int(point["source_row_id"]): index for index, point in enumerate(points)}
        if (
            truth.event_start_source_row_id not in row_positions
            or truth.event_end_source_row_id not in row_positions
        ):
            return {
                **common_result,
                "status": "unscorable",
                "unscorable_reason": "truth-interval-boundary-not-in-prediction",
            }

        valid_points = [point for point in points if bool(point["valid_point_mask"])]
        if not valid_points:
            return {
                **common_result,
                "status": "unscorable",
                "unscorable_reason": "no-valid-prediction-points",
            }

        tp = fp = tn = fn = 0
        scored_points: list[dict[str, Any]] = []
        for point in valid_points:
            row_id = int(point["source_row_id"])
            is_true_anomaly = truth.event_label == "anomaly" and (
                truth.event_start_source_row_id <= row_id <= truth.event_end_source_row_id
            )
            predicted = bool(point["binary_prediction"])
            if is_true_anomaly and predicted:
                tp += 1
            elif is_true_anomaly:
                fn += 1
            elif predicted:
                fp += 1
            else:
                tn += 1
            scored_points.append(
                {
                    "source_row_id": row_id,
                    "ground_truth": is_true_anomaly,
                    "binary_prediction": predicted,
                    "anomaly_score": point["anomaly_score"],
                }
            )

        event_end_position = row_positions[truth.event_end_source_row_id]
        criticality_points = points[: event_end_position + 1]
        max_criticality = max(int(point["criticality"]) for point in criticality_points)
        event_detected = max_criticality >= CRITICALITY_THRESHOLD
        first_detected = next(
            (
                point
                for point in criticality_points
                if int(point["criticality"]) >= CRITICALITY_THRESHOLD
            ),
            None,
        )
        first_detected_row_id = (
            int(first_detected["source_row_id"]) if first_detected is not None else None
        )
        early_detection_seconds = (
            (event_end_position - row_positions[first_detected_row_id])
            * int(prediction_artifact["sample_period_seconds"])
            if first_detected_row_id is not None
            else None
        )

        earliness: float | None = None
        earliness_intermediate: list[dict[str, Any]] = []
        coverage: float | None = None
        if truth.event_label == "anomaly":
            start_position = row_positions[truth.event_start_source_row_id]
            event_points = points[start_position : event_end_position + 1]
            weights = _reference_earliness_weights(len(event_points))
            total_weight = sum(weights)
            contribution = 0.0
            for point, weight in zip(event_points, weights, strict=True):
                weighted_prediction = weight * int(bool(point["binary_prediction"]))
                contribution += weighted_prediction
                earliness_intermediate.append(
                    {
                        "source_row_id": point["source_row_id"],
                        "weight": weight,
                        "binary_prediction": point["binary_prediction"],
                        "weighted_prediction": weighted_prediction,
                    }
                )
            earliness = contribution / total_weight
            coverage = _f_beta(tp=tp, fp=fp, fn=fn, beta=POINT_BETA)

        accuracy = (tp + tn) / (tp + fp + tn + fn)
        result: dict[str, Any] = {
            **common_result,
            "status": "scored",
            "unscorable_reason": None,
            "valid_point_count": len(valid_points),
            "filtered_point_count": len(points) - len(valid_points),
            "tp": tp,
            "fp": fp,
            "tn": tn,
            "fn": fn,
            "coverage_f0_5": coverage,
            "point_accuracy": accuracy,
            "earliness": earliness,
            "earliness_intermediate": earliness_intermediate,
            "max_criticality": max_criticality,
            "criticality_threshold": CRITICALITY_THRESHOLD,
            "criticality_comparison": "greater-than-or-equal",
            "event_detected": event_detected,
            "first_detected_source_row_id": first_detected_row_id,
            "early_detection_seconds": early_detection_seconds,
            "sample_period_seconds": prediction_artifact["sample_period_seconds"],
            "scored_points": scored_points,
        }
        result["event_result_sha256"] = _canonical_hash(result)
        return result

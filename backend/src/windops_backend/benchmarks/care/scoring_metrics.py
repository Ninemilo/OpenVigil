"""Compute the frozen CARE metrics from evaluated events and predictions."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

from windops_backend.benchmarks.care.scoring_prediction import (
    COMPONENT_WEIGHTS,
    EVENT_BETA,
    POINT_BETA,
)


def _f_beta(*, tp: int, fp: int, fn: int, beta: float) -> float:
    beta_squared = beta * beta
    denominator = (1 + beta_squared) * tp + beta_squared * fn + fp
    if denominator == 0:
        return 0.0
    return ((1 + beta_squared) * tp) / denominator


def _average_precision(pairs: Sequence[tuple[float, bool]]) -> float | None:
    positive_count = sum(label for _, label in pairs)
    if positive_count == 0:
        return None
    ordered = sorted(pairs, key=lambda pair: pair[0], reverse=True)
    true_positives = 0
    false_positives = 0
    previous_recall = 0.0
    average_precision = 0.0
    cursor = 0
    while cursor < len(ordered):
        score = ordered[cursor][0]
        group_true = 0
        group_false = 0
        while cursor < len(ordered) and ordered[cursor][0] == score:
            if ordered[cursor][1]:
                group_true += 1
            else:
                group_false += 1
            cursor += 1
        true_positives += group_true
        false_positives += group_false
        recall = true_positives / positive_count
        precision = true_positives / (true_positives + false_positives)
        average_precision += (recall - previous_recall) * precision
        previous_recall = recall
    return average_precision


def _quantile(values: Sequence[float], probability: float) -> float | None:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    position = (len(ordered) - 1) * probability
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered[lower]
    fraction = position - lower
    return ordered[lower] + (ordered[upper] - ordered[lower]) * fraction


def _aggregate_results(
    results: Sequence[Mapping[str, Any]],
    predictions: Sequence[Mapping[str, Any]],
) -> dict[str, Any]:
    scored = [result for result in results if result["status"] == "scored"]
    unscorable = [result for result in results if result["status"] == "unscorable"]
    data_failures = [result for result in results if result["status"] == "data-failure"]
    model_failures = [result for result in results if result["status"] == "model-failure"]
    anomaly_results = [result for result in scored if result["event_label"] == "anomaly"]
    normal_results = [result for result in scored if result["event_label"] == "normal"]
    base: dict[str, Any] = {
        "requested_event_count": len(results),
        "scored_event_count": len(scored),
        "unscorable_event_count": len(unscorable),
        "data_failure_event_count": len(data_failures),
        "model_failure_event_count": len(model_failures),
        "unscorable_events": [
            {"event_id": item["event_id"], "reason": item["unscorable_reason"]}
            for item in unscorable
        ],
        "failed_events": [
            {
                "event_id": item["event_id"],
                "category": str(item["status"]).removesuffix("-failure"),
                "reason": item["failure_reason"],
            }
            for item in [*data_failures, *model_failures]
        ],
    }
    if not anomaly_results or not normal_results:
        return {
            **base,
            "status": "unscorable",
            "unscorable_reason": "requires-at-least-one-scoreable-anomaly-and-normal-event",
            "care_score": None,
        }

    average_coverage = sum(float(item["coverage_f0_5"]) for item in anomaly_results) / len(
        anomaly_results
    )
    average_accuracy = sum(float(item["point_accuracy"]) for item in normal_results) / len(
        normal_results
    )
    average_earliness = sum(float(item["earliness"]) for item in anomaly_results) / len(
        anomaly_results
    )
    event_tp = sum(bool(item["event_detected"]) for item in anomaly_results)
    event_fn = len(anomaly_results) - event_tp
    event_fp = sum(bool(item["event_detected"]) for item in normal_results)
    reliability = _f_beta(tp=event_tp, fp=event_fp, fn=event_fn, beta=EVENT_BETA)
    any_event_detected = any(bool(item["event_detected"]) for item in scored)
    if not any_event_detected:
        special_branch = "no-event-detected"
        care_score = 0.0
    elif average_accuracy <= 0.5:
        special_branch = "normal-accuracy-at-or-below-0.5"
        care_score = average_accuracy
    else:
        special_branch = "weighted-components"
        care_score = (
            average_coverage * COMPONENT_WEIGHTS["coverage"]
            + average_accuracy * COMPONENT_WEIGHTS["accuracy"]
            + reliability * COMPONENT_WEIGHTS["reliability"]
            + average_earliness * COMPONENT_WEIGHTS["earliness"]
        ) / sum(COMPONENT_WEIGHTS.values())

    valid_normal_hours = sum(
        int(item["valid_point_count"]) * int(item["sample_period_seconds"]) / 3600
        for item in normal_results
    )
    predictions_by_event = {int(item["event_id"]): item for item in predictions}
    prediction_event_days = sum(
        int(predictions_by_event[int(item["event_id"])]["point_count"])
        * int(item["sample_period_seconds"])
        / 86400
        for item in normal_results
    )
    false_alarm_events = event_fp
    point_tp = sum(int(item["tp"]) for item in scored)
    point_fp = sum(int(item["fp"]) for item in scored)
    point_fn = sum(int(item["fn"]) for item in scored)
    point_precision = point_tp / (point_tp + point_fp) if point_tp + point_fp else 0.0
    point_recall = point_tp / (point_tp + point_fn) if point_tp + point_fn else 0.0
    score_truth_pairs = [
        (float(point["anomaly_score"]), bool(point["ground_truth"]))
        for item in scored
        for point in item["scored_points"]
    ]
    early_detection_values = [
        float(item["early_detection_seconds"])
        for item in anomaly_results
        if item["early_detection_seconds"] is not None
    ]
    return {
        **base,
        "status": "scored",
        "unscorable_reason": None,
        "care_score": care_score,
        "special_branch": special_branch,
        "components": {
            "average_coverage_f0_5": average_coverage,
            "average_normal_accuracy": average_accuracy,
            "reliability_event_f0_5": reliability,
            "average_earliness": average_earliness,
            "weights": dict(COMPONENT_WEIGHTS),
        },
        "event_metrics": {
            "anomaly_event_count": len(anomaly_results),
            "normal_event_count": len(normal_results),
            "detected_anomaly_event_count": event_tp,
            "false_alarm_normal_event_count": false_alarm_events,
            "event_detection_rate": event_tp / len(anomaly_results),
            "normal_event_false_positive_rate": false_alarm_events / len(normal_results),
            "valid_normal_hours": valid_normal_hours,
            "false_alarms_per_1000_valid_normal_hours": (
                false_alarm_events / valid_normal_hours * 1000 if valid_normal_hours else None
            ),
            "normal_prediction_event_days": prediction_event_days,
            "false_alarms_per_prediction_event_day": (
                false_alarm_events / prediction_event_days if prediction_event_days else None
            ),
            "false_alarms_per_turbine_year": None,
            "turbine_year_metric_status": "disabled-no-deduplicated-exposure-proof",
        },
        "point_metrics": {
            "precision": point_precision,
            "recall": point_recall,
            "f0_5": _f_beta(tp=point_tp, fp=point_fp, fn=point_fn, beta=POINT_BETA),
            "pr_auc_average_precision": _average_precision(score_truth_pairs),
        },
        "early_detection_seconds": {
            "median": _quantile(early_detection_values, 0.5),
            "p25": _quantile(early_detection_values, 0.25),
            "p75": _quantile(early_detection_values, 0.75),
        },
        "rounding": "none",
    }


def aggregate_evaluation_results(
    results: Sequence[Mapping[str, Any]],
    predictions: Sequence[Mapping[str, Any]],
) -> dict[str, Any]:
    """Aggregate already evaluated events using the frozen CARE v6 formula."""

    return _aggregate_results(results, predictions)

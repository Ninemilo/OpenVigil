"""Offline model package validation and single-point scoring shared with online replay."""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any

import numpy as np

from windops_backend.benchmarks.care.contract import (
    DATASET_ID,
    DATASET_VERSION,
)
from windops_backend.benchmarks.care.evaluation_artifact import (
    CareOfflineEvaluationError,
    _canonical_hash,
)

MODEL_PACKAGE_SCHEMA_VERSION = "care-v6-offline-anomaly-model-v1"


SIMPLE_ALGORITHM = "care-zscore-max-v1"
TARGET_ALGORITHM = "care-random-projection-ensemble-v1"


def verify_offline_model_package(package: Mapping[str, Any]) -> None:
    """Validate the safe JSON model package before any online score is computed."""

    actual = package.get("model_package_sha256")
    unsigned = {key: value for key, value in package.items() if key != "model_package_sha256"}
    if (
        not isinstance(actual, str)
        or _canonical_hash(unsigned) != actual
        or package.get("schema_version") != MODEL_PACKAGE_SCHEMA_VERSION
        or package.get("dataset_id") != DATASET_ID
        or package.get("dataset_version") != DATASET_VERSION
        or package.get("model_kind") != "anomaly"
        or package.get("prediction_truth_used") is not False
        or package.get("training_split") != "train"
    ):
        raise CareOfflineEvaluationError("offline model package identity is invalid")
    algorithm = package.get("algorithm")
    if algorithm not in {SIMPLE_ALGORITHM, TARGET_ALGORITHM}:
        raise CareOfflineEvaluationError("offline model package algorithm is unsupported")
    feature_columns = package.get("feature_columns")
    profiles = package.get("event_profiles")
    if (
        not isinstance(feature_columns, list)
        or not feature_columns
        or not all(isinstance(item, str) and item for item in feature_columns)
        or len(feature_columns) != len(set(feature_columns))
        or not isinstance(profiles, list)
        or not profiles
    ):
        raise CareOfflineEvaluationError(
            "offline model package feature/profile structure is invalid"
        )
    threshold = package.get("threshold_policy")
    if not isinstance(threshold, Mapping):
        raise CareOfflineEvaluationError("offline model package threshold policy is missing")
    threshold_actual = threshold.get("threshold_policy_sha256")
    threshold_unsigned = {
        key: value for key, value in threshold.items() if key != "threshold_policy_sha256"
    }
    if (
        not isinstance(threshold_actual, str)
        or _canonical_hash(threshold_unsigned) != threshold_actual
        or threshold.get("prediction_truth_used") is not False
        or threshold.get("calibration_split") not in {"train", "train-validation"}
        or threshold.get("comparison") != "strict-greater-than"
        or isinstance(threshold.get("value"), bool)
        or not isinstance(threshold.get("value"), int | float)
        or not math.isfinite(float(threshold["value"]))
        or float(threshold["value"]) <= 0
    ):
        raise CareOfflineEvaluationError("offline model package threshold policy is invalid")

    expected_length = len(feature_columns)
    profile_ids: set[int] = set()
    for raw_profile in profiles:
        if not isinstance(raw_profile, Mapping):
            raise CareOfflineEvaluationError("offline model package contains a malformed profile")
        event_id = raw_profile.get("event_id")
        if isinstance(event_id, bool) or not isinstance(event_id, int) or event_id in profile_ids:
            raise CareOfflineEvaluationError("offline model package profile identity is invalid")
        profile_ids.add(event_id)
        required_vectors = ("medians", "means", "standard_deviations")
        for name in required_vectors:
            values = raw_profile.get(name)
            if (
                not isinstance(values, list)
                or len(values) != expected_length
                or any(
                    isinstance(value, bool)
                    or not isinstance(value, int | float)
                    or not math.isfinite(float(value))
                    for value in values
                )
            ):
                raise CareOfflineEvaluationError(
                    f"offline model package profile {event_id} has an invalid {name}"
                )
        if any(float(value) <= 0 for value in raw_profile["standard_deviations"]):
            raise CareOfflineEvaluationError("offline model package standard deviation is invalid")
        if algorithm == TARGET_ALGORITHM:
            projection_means = raw_profile.get("projection_means")
            projection_std = raw_profile.get("projection_standard_deviations")
            if (
                not isinstance(projection_means, list)
                or not isinstance(projection_std, list)
                or len(projection_means) != len(projection_std)
                or not projection_means
                or any(
                    isinstance(value, bool)
                    or not isinstance(value, int | float)
                    or not math.isfinite(float(value))
                    for value in [*projection_means, *projection_std]
                )
                or any(float(value) <= 0 for value in projection_std)
            ):
                raise CareOfflineEvaluationError(
                    "offline target model package projection profile is invalid"
                )

    projection_matrix = package.get("projection_matrix")
    if algorithm == SIMPLE_ALGORITHM:
        if projection_matrix is not None:
            raise CareOfflineEvaluationError("simple model package must not carry projections")
        return
    if (
        not isinstance(projection_matrix, list)
        or len(projection_matrix) != expected_length
        or not all(isinstance(row, list) for row in projection_matrix)
    ):
        raise CareOfflineEvaluationError("offline target model projection matrix is invalid")
    projection_count = len(profiles[0]["projection_means"])
    if any(
        len(row) != projection_count
        or any(
            isinstance(value, bool)
            or not isinstance(value, int | float)
            or not math.isfinite(float(value))
            for value in row
        )
        for row in projection_matrix
    ):
        raise CareOfflineEvaluationError("offline target model projection matrix shape is invalid")


def score_offline_model_package(
    package: Mapping[str, Any],
    *,
    event_id: int,
    feature_values: Mapping[str, float],
) -> float:
    """Execute one deterministic point through the verified, non-executable JSON package."""

    verify_offline_model_package(package)
    feature_columns = [str(value) for value in package["feature_columns"]]
    if set(feature_values) != set(feature_columns):
        raise CareOfflineEvaluationError(
            "online feature values must exactly match the offline model feature set"
        )
    raw_values = [feature_values[column] for column in feature_columns]
    if any(
        isinstance(value, bool) or not isinstance(value, int | float) or not math.isfinite(value)
        for value in raw_values
    ):
        raise CareOfflineEvaluationError("online feature values must be finite numbers")
    profile = next(
        (
            value
            for value in package["event_profiles"]
            if isinstance(value, Mapping) and value.get("event_id") == event_id
        ),
        None,
    )
    if profile is None:
        raise CareOfflineEvaluationError("offline model package has no profile for this event")
    values = np.asarray(raw_values, dtype=np.float64)
    means = np.asarray(profile["means"], dtype=np.float64)
    standard_deviations = np.asarray(profile["standard_deviations"], dtype=np.float64)
    standardized = (values - means) / standard_deviations
    if package["algorithm"] == SIMPLE_ALGORITHM:
        score = float(np.max(np.abs(standardized)))
    else:
        projections = standardized @ np.asarray(package["projection_matrix"], dtype=np.float64)
        projection_means = np.asarray(profile["projection_means"], dtype=np.float64)
        projection_std = np.asarray(profile["projection_standard_deviations"], dtype=np.float64)
        score = float(np.max(np.abs((projections - projection_means) / projection_std)))
    if not math.isfinite(score) or score < 0:
        raise CareOfflineEvaluationError("offline model package emitted an invalid score")
    return score

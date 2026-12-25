"""Load standardised events and fit the offline model without reading prediction truth."""

from __future__ import annotations

import hashlib
import importlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any

import numpy as np

from windops_backend.benchmarks.care.evaluation_artifact import CareOfflineEvaluationError
from windops_backend.benchmarks.care.evaluation_model import SIMPLE_ALGORITHM, TARGET_ALGORITHM
from windops_backend.benchmarks.care.quality_status import (
    StatusPointEvidence,
    StatusSequenceState,
    evaluate_status_point,
)

parquet: Any = importlib.import_module("pyarrow.parquet")


TRAIN_TRUSTED_STATUS_IDS = ("0",)


def _file_hash(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def _normalise_status(value: Any) -> str:
    if isinstance(value, int | np.integer):
        return str(int(value))
    if isinstance(value, float | np.floating) and float(value).is_integer():
        return str(int(value))
    return str(value)


def _timestamp_text(value: Any) -> str:
    if hasattr(value, "isoformat"):
        return str(value.isoformat())
    text = str(value)
    if not text:
        raise CareOfflineEvaluationError("prediction timestamp must not be empty")
    return text


@dataclass(frozen=True, slots=True)
class _LoadedEvent:
    event_id: int
    source_asset_id: str
    parquet_sha256: str
    source_row_ids: np.ndarray[Any, Any]
    source_timestamps: tuple[str, ...]
    split: np.ndarray[Any, Any]
    status_ids: tuple[str, ...]
    status_evidence: tuple[StatusPointEvidence, ...]
    values: np.ndarray[Any, Any]


@dataclass(frozen=True, slots=True)
class _EventModelOutput:
    profile: dict[str, Any]
    train_scores: np.ndarray[Any, Any]
    prediction_scores: np.ndarray[Any, Any]


def _load_event(
    import_root: Path,
    event: Mapping[str, Any],
    feature_columns: Sequence[str],
) -> _LoadedEvent:
    parquet_data = event.get("parquet", {}).get("data", {})
    relative = parquet_data.get("local_relative_path")
    if not isinstance(relative, str):
        raise CareOfflineEvaluationError("minimal import has no local Parquet reference")
    relative_path = PurePosixPath(relative)
    if relative_path.is_absolute() or ".." in relative_path.parts:
        raise CareOfflineEvaluationError("minimal import Parquet path is unsafe")
    path = import_root.joinpath(*relative_path.parts).resolve(strict=True)
    expected_hash = str(parquet_data.get("file_sha256", ""))
    if _file_hash(path) != expected_hash:
        raise CareOfflineEvaluationError("minimal import Parquet content hash mismatch")
    columns = ["time_stamp", "id", "train_test", "status_type_id", *feature_columns]
    table = parquet.read_table(path, columns=columns)
    if table.column_names != columns:
        raise CareOfflineEvaluationError("offline evaluation Parquet projection drifted")
    split = np.asarray(table["train_test"].to_pylist(), dtype=object)
    source_row_ids = np.asarray(table["id"].to_numpy(zero_copy_only=False), dtype=np.int64)
    if len(source_row_ids) < 1 or not np.all(source_row_ids[1:] > source_row_ids[:-1]):
        raise CareOfflineEvaluationError("offline evaluation source rows are not increasing")
    values = np.column_stack(
        [
            np.asarray(table[column].to_numpy(zero_copy_only=False), dtype=np.float64)
            for column in feature_columns
        ]
    )
    status_ids = tuple(_normalise_status(value) for value in table["status_type_id"].to_pylist())
    status_state = StatusSequenceState("A", TRAIN_TRUSTED_STATUS_IDS)
    status_evidence = tuple(
        status_state.observe(
            source_row_id=int(source_row_id),
            split=str(split_value),
            status_id=status_id,
            corroboration_signal_values=(),
        )
        for source_row_id, split_value, status_id in zip(
            source_row_ids,
            split,
            status_ids,
            strict=True,
        )
    )
    return _LoadedEvent(
        event_id=int(event["event_id"]),
        source_asset_id=str(event["source_asset_id"]),
        parquet_sha256=expected_hash,
        source_row_ids=source_row_ids,
        source_timestamps=tuple(
            _timestamp_text(value) for value in table["time_stamp"].to_pylist()
        ),
        split=split,
        status_ids=status_ids,
        status_evidence=status_evidence,
        values=values,
    )


def _finite_imputation(
    train_values: np.ndarray[Any, Any],
    prediction_values: np.ndarray[Any, Any],
) -> tuple[np.ndarray[Any, Any], np.ndarray[Any, Any], np.ndarray[Any, Any], int, int]:
    finite_train = np.where(np.isfinite(train_values), train_values, np.nan)
    medians = np.nanmedian(finite_train, axis=0)
    if not np.isfinite(medians).all():
        raise CareOfflineEvaluationError("a model input feature has no finite train values")
    train_bad = ~np.isfinite(train_values)
    prediction_bad = ~np.isfinite(prediction_values)
    train = np.where(train_bad, medians, train_values)
    prediction = np.where(prediction_bad, medians, prediction_values)
    return train, prediction, medians, int(train_bad.sum()), int(prediction_bad.sum())


def _fit_event_model(
    event: _LoadedEvent,
    *,
    algorithm: str,
    projection_matrix: np.ndarray[Any, Any] | None,
) -> _EventModelOutput:
    train_mask = np.asarray(
        [
            str(split) == "train"
            and evaluate_status_point(
                farm="A",
                split=str(split),
                status_id=status_id,
                trusted_status_ids=TRAIN_TRUSTED_STATUS_IDS,
                disagreement_run_length=evidence.disagreement_run_length,
                corroborated_by_signal=evidence.corroborated_by_signal,
            ).model_usable
            for split, status_id, evidence in zip(
                event.split,
                event.status_ids,
                event.status_evidence,
                strict=True,
            )
        ],
        dtype=bool,
    )
    prediction_mask = event.split == "prediction"
    if not train_mask.any() or not prediction_mask.any():
        raise CareOfflineEvaluationError("event has no trusted train or prediction rows")
    train, prediction, medians, train_bad, prediction_bad = _finite_imputation(
        event.values[train_mask], event.values[prediction_mask]
    )
    means = train.mean(axis=0)
    standard_deviations = train.std(axis=0)
    standard_deviations = np.where(standard_deviations > 1e-12, standard_deviations, 1.0)
    train_z = (train - means) / standard_deviations
    prediction_z = (prediction - means) / standard_deviations
    profile: dict[str, Any] = {
        "event_id": event.event_id,
        "trusted_train_status_ids": list(TRAIN_TRUSTED_STATUS_IDS),
        "trusted_train_row_count": int(train.shape[0]),
        "prediction_row_count": int(prediction.shape[0]),
        "train_imputed_value_count": train_bad,
        "prediction_imputed_value_count": prediction_bad,
        "imputation": "per-feature-trusted-train-median-v1",
        "medians": medians.tolist(),
        "means": means.tolist(),
        "standard_deviations": standard_deviations.tolist(),
    }
    if algorithm == SIMPLE_ALGORITHM:
        train_scores = np.max(np.abs(train_z), axis=1)
        prediction_scores = np.max(np.abs(prediction_z), axis=1)
        profile["score"] = "maximum-absolute-standard-score"
    elif algorithm == TARGET_ALGORITHM:
        if projection_matrix is None:
            raise CareOfflineEvaluationError("target model projection matrix is missing")
        train_projection = train_z @ projection_matrix
        prediction_projection = prediction_z @ projection_matrix
        projection_means = train_projection.mean(axis=0)
        projection_std = train_projection.std(axis=0)
        projection_std = np.where(projection_std > 1e-12, projection_std, 1.0)
        train_scores = np.max(
            np.abs((train_projection - projection_means) / projection_std), axis=1
        )
        prediction_scores = np.max(
            np.abs((prediction_projection - projection_means) / projection_std), axis=1
        )
        profile.update(
            {
                "score": "maximum-absolute-standardized-random-projection",
                "projection_means": projection_means.tolist(),
                "projection_standard_deviations": projection_std.tolist(),
            }
        )
    else:  # pragma: no cover - internal algorithm table is frozen
        raise CareOfflineEvaluationError(f"unsupported offline algorithm: {algorithm}")
    if not np.isfinite(train_scores).all() or not np.isfinite(prediction_scores).all():
        raise CareOfflineEvaluationError("offline anomaly model emitted a non-finite score")
    return _EventModelOutput(profile, train_scores, prediction_scores)

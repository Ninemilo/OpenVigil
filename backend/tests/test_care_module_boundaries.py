from windops_backend.benchmarks.care import (
    anomaly,
    anomaly_runtime,
    evaluation,
    evaluation_model,
    fullscale,
    fullscale_evaluation,
    fullscale_import,
    import_artifacts,
    importer,
    minimal_import_contract,
    minimal_import_registration,
    online,
    pipeline,
    pipeline_checkpoint,
    pipeline_probes,
    pipeline_runtime,
    replay,
    replay_run,
    replay_samples,
    scoring,
    scoring_prediction,
)
from windops_backend.benchmarks.care.evaluation import verify_evaluation_suite_artifact
from windops_backend.benchmarks.care.evaluation_artifact import (
    verify_evaluation_suite_artifact as owned_evaluation_verifier,
)


def test_legacy_care_modules_reexport_the_owned_contract_objects() -> None:
    assert anomaly.AnomalyFeatureWindow is anomaly_runtime.AnomalyFeatureWindow
    assert anomaly.build_governed_anomaly_output is anomaly_runtime.build_governed_anomaly_output
    assert pipeline.ParquetArtifact is pipeline_checkpoint.ParquetArtifact
    assert pipeline.ParquetCheckpoint is pipeline_checkpoint.ParquetCheckpoint
    assert pipeline.probe_care_csv_bounded is pipeline_probes.probe_care_csv_bounded
    assert (
        pipeline.verify_parquet_column_projection
        is pipeline_probes.verify_parquet_column_projection
    )
    assert pipeline.CareObjectStorageLayout is pipeline_runtime.CareObjectStorageLayout
    assert pipeline.FileBenchmarkJobControl is pipeline_runtime.FileBenchmarkJobControl
    assert scoring.ThresholdPolicy is scoring_prediction.ThresholdPolicy
    assert scoring.build_prediction_artifact is scoring_prediction.build_prediction_artifact
    assert fullscale.build_full_scale_import is fullscale_import.build_full_scale_import
    assert (
        fullscale.verify_full_scale_import_manifest
        is fullscale_import.verify_full_scale_import_manifest
    )
    assert fullscale.build_full_scale_evaluation is fullscale_evaluation.build_full_scale_evaluation
    assert (
        fullscale.verify_full_scale_evaluation_manifest
        is fullscale_evaluation.verify_full_scale_evaluation_manifest
    )
    assert verify_evaluation_suite_artifact is owned_evaluation_verifier


def test_online_and_offline_scoring_use_the_same_model_package_contract() -> None:
    assert evaluation.verify_offline_model_package is evaluation_model.verify_offline_model_package
    assert evaluation.score_offline_model_package is evaluation_model.score_offline_model_package
    assert online.score_offline_model_package is evaluation_model.score_offline_model_package
    assert online.CareOfflineEvaluationError is evaluation.CareOfflineEvaluationError


def test_import_and_replay_entrypoints_share_their_implementations() -> None:
    assert importer.CareMinimalImportError is import_artifacts.CareMinimalImportError
    assert (
        importer.register_a_minimal_import is minimal_import_registration.register_a_minimal_import
    )
    verify = minimal_import_contract.verify_minimal_import_manifest
    assert importer.verify_minimal_import_manifest is verify
    assert online.verify_minimal_import_manifest is verify
    assert evaluation.verify_minimal_import_manifest is verify
    assert replay.BenchmarkReplayRun is replay_run.BenchmarkReplayRun
    assert replay.advance_checkpoint is replay_samples.advance_checkpoint

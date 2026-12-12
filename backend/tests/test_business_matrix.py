import hashlib
import json
from pathlib import Path

import pytest
import yaml
from scripts.business_candidate import candidate_fingerprint, tree_sha256
from scripts.business_pilot_evidence import (
    WT023_CASE,
    WT023_EVAL_DIRECTORY,
    WT023_SOURCE_FILE,
    verify_field_competition_receipt,
)
from scripts.run_business_e2e import summarize_browser_evidence
from scripts.verify_business_matrix import MATRIX_RECEIPT_SCHEMA, SCENARIOS, verify_business_matrix

COMMIT = "a" * 40
CANDIDATE = {
    "backend_source_sha256": {"backend/src/windops_backend/__init__.py": "a" * 64},
    "build_artifacts_sha256": {"dist/server/index.js": "b" * 64},
}
PERSISTED_COUNTS = {
    "maintenance": {"field_task_evidence": 5, "work_orders": 1},
    "structural": {"structural_analysis_runs": 2, "work_orders": 1},
    "structural-modal": {"structural_analysis_runs": 32, "health_baselines": 1},
    "structural-scope": {"engineering_claim_reviews": 1, "work_orders": 0},
    "document": {"scenario_passages": 15, "scenario_index_jobs": 1},
}


def _joint_fixture(folder, database):
    def write(path, obj):
        raw = json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()
        path.write_bytes(raw)
        return hashlib.sha256(raw).hexdigest()

    observed = "2026-11-24T08:00:00Z"
    samples = [
        {"source_event_id": f"fixture-event-{index}", "observed_at": observed, "value": index + 3}
        for index in range(6)
    ]
    packet = {
        "normal": {"source_id": "business-e2e", "samples": samples[:3]},
        "anomaly": {"source_id": "business-e2e", "samples": samples[3:]},
    }
    source = folder / WT023_SOURCE_FILE
    source_sha = write(source, packet)
    facts = {
        "receipts": [
            {
                "source_id": "business-e2e",
                "payload": {
                    "source_sequence": None,
                    "quality_code": None,
                    "attributes": {},
                    **sample,
                },
            }
            for sample in samples
        ],
        "alarm": {"id": "live-alarm", "source_event_id": samples[3]["source_event_id"]},
        "mission_request": {"alarm_id": "live-alarm"},
    }
    facts_sha = hashlib.sha256(
        json.dumps(facts, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    case = {
        "case_id": WT023_CASE,
        "as_of": observed,
        "source": {
            "kind": "synthetic_fixture",
            "source_snapshot_sha256": facts_sha,
            "source_artifacts": [
                {
                    "path": WT023_SOURCE_FILE,
                    "sha256": source_sha,
                    "size_bytes": source.stat().st_size,
                }
            ],
        },
        "facts": facts,
    }
    case_sha = hashlib.sha256(
        json.dumps(case, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    output = folder / WT023_EVAL_DIRECTORY
    output.mkdir()
    input_sha = write(
        output / "inputs.json",
        {
            "schema_version": "openvigil.workflow-eval-input.v1",
            "cases": [case],
        },
    )
    database["wt023_joint_source"] = {
        "source_sha256": source_sha,
        "input_sha256": input_sha,
        "case_sha256": case_sha,
        "facts_sha256": facts_sha,
        "verified_receipts": 6,
        "primary_alarm_id": "live-alarm",
        "primary_source_event_id": samples[3]["source_event_id"],
        "maintenance_mission_id": "live-mission",
        "maintenance_work_order_id": "live-order",
        "analysis_dispatch_id": "live-outbox",
    }
    run_sha = write(
        output / "run.json",
        {
            "schema_version": "openvigil.workflow-eval-run.v1",
            "mode": "software",
            "input_bundle_sha256": input_sha,
            "budget": None,
            "cases": [
                {
                    "case_id": WT023_CASE,
                    "as_of": observed,
                    "input_sha256": case_sha,
                    "source_snapshot_sha256": facts_sha,
                    "status": "succeeded",
                    "event_status": "succeeded",
                    "mission_status": "under_review",
                    "mission_id": "isolated-mission",
                    "public_state": {"requires_human_approval": True, "approved": False},
                    "database": {
                        "backend": "sqlite",
                        "fresh_database": True,
                        "cleanup_passed": True,
                    },
                    "provider_calls": [],
                    "approval_count": 0,
                    "work_order_count": 0,
                }
            ],
        },
    )
    receipt_sha = write(
        output / "execution-receipt.json",
        {
            "schema_version": "openvigil.workflow-eval-execution-receipt.v1",
            "recorded_by": "workflow_eval_parent",
            "status": "completed",
            "mode": "software",
            "input_bundle_sha256": input_sha,
            "frozen_case_count": 1,
            "worker_returncode": 0,
            "parent_exit_code": 0,
            "qualification": "UNVERIFIED",
            "worker_report": {
                "sha256": run_sha,
                "artifact_status": "identity_and_structure_verified",
                "execution_outcome": "all_cases_succeeded",
            },
        },
    )
    return {"run_sha256": run_sha, "execution_receipt_sha256": receipt_sha}


def _reports(root):
    for scenario in SCENARIOS:
        folder = root / scenario
        folder.mkdir(parents=True)
        report = {
            "schema": "openvigil.business-e2e.v1",
            "scenario": scenario,
            "commit": COMMIT,
            "ci_run_id": "123",
            "ci_run_attempt": "1",
            "passed": True,
            "cleanup_passed": True,
            "protected_env_unchanged": True,
            "git_index_unchanged": True,
            "worktree_dirty": False,
            "process_cleanup_errors": [],
            **CANDIDATE,
            "browser_tests": {
                "tests": 1,
                "passed": 1,
                "failures": 0,
                "errors": 0,
                "skipped": 0,
                "junit_sha256": "b" * 64,
            },
            "verified_minio_objects": 1,
            "database": {
                "counts": PERSISTED_COUNTS[scenario],
                "artifacts": [{"uri": "s3://fixture/source", "sha256": "c" * 64}],
            },
        }
        if scenario == "maintenance":
            proof = {
                "schema": "openvigil.field-competition-e2e.v1",
                "task_id": "synthetic-competing-task",
                "winning_sha256": "c" * 64,
                "retained_local_sha256": "d" * 64,
            }
            raw = json.dumps(proof).encode()
            (folder / "field-competition-browser.json").write_bytes(raw)
            report["field_competition"] = {
                "receipt_sha256": hashlib.sha256(raw).hexdigest(),
                "retained_local_sha256": proof["retained_local_sha256"],
            }
            report["database"].update(
                alarm_grouping={
                    "groups": 1,
                    "raw_alarms": 3,
                    "members": 3,
                    "closure_reason": "primary_resolved",
                    "read_only_pilot_snapshot_sha256": "e" * 64,
                },
                weak_network={
                    "effective_receipts": 5,
                    "already_completed_receipts": 1,
                    "replayed_effective_receipts": 3,
                    "completion_events": 5,
                    "competing_task": proof["task_id"],
                    "winning_artifact_sha256": proof["winning_sha256"],
                },
            )
            report["database"]["artifacts"] = [
                {"uri": f"minio://fixture/source-{index}", "sha256": character * 64}
                for index, character in enumerate("cabef")
            ]
            report["verified_minio_objects"] = 5
            report["wt023_joint_eval"] = _joint_fixture(folder, report["database"])
        (folder / "report.json").write_text(json.dumps(report))


def _verify(root, result="success", *, receipt=None):
    return verify_business_matrix(
        root,
        commit_sha=COMMIT,
        run_id="123",
        run_attempt="1",
        matrix_result=result,
        candidate_sha256=candidate_fingerprint(CANDIDATE),
        receipt=receipt,
    )


def test_complete_current_attempt_verdicts_pass_aggregation_only(tmp_path):
    _reports(tmp_path)
    assert _verify(tmp_path) == sorted(SCENARIOS)


def test_matrix_receipt_binds_the_original_verdicts_after_all_checks(tmp_path):
    _reports(tmp_path)
    receipt = tmp_path / "business-matrix-receipt.json"
    with pytest.raises(ValueError, match="not every scenario"):
        _verify(tmp_path, "failure", receipt=receipt)
    assert not receipt.exists()

    assert _verify(tmp_path, receipt=receipt) == sorted(SCENARIOS)
    assert json.loads(receipt.read_bytes()) == {
        "schema": MATRIX_RECEIPT_SCHEMA,
        "commit_sha": COMMIT,
        "run_id": "123",
        "run_attempt": "1",
        "candidate_sha256": candidate_fingerprint(CANDIDATE),
        "scenario_report_sha256": {
            path.parent.name: hashlib.sha256(path.read_bytes()).hexdigest()
            for path in tmp_path.rglob("report.json")
        },
    }


def test_candidate_fingerprint_includes_hidden_build_files_and_ignores_map_order(tmp_path):
    (tmp_path / "dist/server").mkdir(parents=True)
    (tmp_path / "dist/server/index.js").write_bytes(b"browser build")
    (tmp_path / "dist/.openai").mkdir()
    hosting = tmp_path / "dist/.openai/hosting.json"
    hosting.write_bytes(b"original metadata")
    build = tree_sha256(tmp_path / "dist", root=tmp_path)
    assert set(build) == {"dist/server/index.js", "dist/.openai/hosting.json"}
    candidate = candidate_fingerprint({**CANDIDATE, "build_artifacts_sha256": build})
    reordered = dict(reversed(list(build.items())))
    assert candidate_fingerprint({**CANDIDATE, "build_artifacts_sha256": reordered}) == candidate
    hosting.write_bytes(b"changed metadata")
    changed = tree_sha256(tmp_path / "dist", root=tmp_path)
    assert candidate_fingerprint({**CANDIDATE, "build_artifacts_sha256": changed}) != candidate


@pytest.mark.parametrize("field", ["backend_source_sha256", "build_artifacts_sha256"])
@pytest.mark.parametrize("defect", ["missing", "empty", "malformed", "divergent", "all-divergent"])
def test_matrix_requires_the_published_candidate(tmp_path, field, defect):
    _reports(tmp_path)
    paths = (
        list(tmp_path.glob("*/report.json"))
        if defect == "all-divergent"
        else [tmp_path / "document/report.json"]
    )
    for path in paths:
        report = json.loads(path.read_bytes())
        if defect == "missing":
            del report[field]
        elif defect == "empty":
            report[field] = {}
        else:
            entry = next(iter(report[field]))
            report[field][entry] = "not-a-hash" if defect == "malformed" else "c" * 64
        path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="candidate"):
        _verify(tmp_path)


def test_maintenance_requires_independent_evaluation_of_the_same_source(tmp_path):
    _reports(tmp_path)
    verdict = tmp_path / "maintenance/report.json"
    report = json.loads(verdict.read_bytes())
    report.pop("wt023_joint_eval", None)
    verdict.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="WT-023 joint evidence"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "defect", ["source-bytes", "different-live-alarm", "missing-run", "evaluation-wrote-approval"]
)
def test_maintenance_rejects_detached_or_mutating_joint_evidence(tmp_path, defect):
    _reports(tmp_path)
    folder = tmp_path / "maintenance"
    output = folder / WT023_EVAL_DIRECTORY
    report_file = folder / "report.json"
    report = json.loads(report_file.read_bytes())
    if defect == "source-bytes":
        file = folder / WT023_SOURCE_FILE
        file.write_bytes(file.read_bytes() + b"\n")
    elif defect == "different-live-alarm":
        report["database"]["wt023_joint_source"]["primary_alarm_id"] = "other-alarm"
    elif defect == "missing-run":
        (output / "run.json").unlink()
    else:
        file = output / "run.json"
        run = json.loads(file.read_bytes())
        run["cases"][0]["approval_count"] = 1
        file.write_text(json.dumps(run))
        run_sha = hashlib.sha256(file.read_bytes()).hexdigest()
        receipt_file = output / "execution-receipt.json"
        receipt = json.loads(receipt_file.read_bytes())
        receipt["worker_report"]["sha256"] = run_sha
        receipt_file.write_text(json.dumps(receipt))
        report["wt023_joint_eval"] = {
            "run_sha256": run_sha,
            "execution_receipt_sha256": hashlib.sha256(receipt_file.read_bytes()).hexdigest(),
        }
    report_file.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="WT-023 joint evidence"):
        _verify(tmp_path)


@pytest.mark.parametrize("defect", ["missing", "different-bytes", "other-task", "same-original"])
def test_maintenance_requires_browser_receipt_bound_to_database(tmp_path, defect):
    _reports(tmp_path)
    folder = tmp_path / "maintenance"
    verdict = folder / "report.json"
    path = folder / "field-competition-browser.json"
    if defect == "missing":
        path.unlink()
    elif defect == "different-bytes":
        path.write_bytes(path.read_bytes() + b"\n")
    else:
        receipt = json.loads(path.read_bytes())
        if defect == "other-task":
            receipt["task_id"] = "another-task"
        else:
            receipt["retained_local_sha256"] = receipt["winning_sha256"]
        raw = json.dumps(receipt).encode()
        path.write_bytes(raw)
        report = json.loads(verdict.read_bytes())
        report["field_competition"] = {
            "receipt_sha256": hashlib.sha256(raw).hexdigest(),
            "retained_local_sha256": receipt["retained_local_sha256"],
        }
        verdict.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="[Ff]ield competition"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "section,field,value",
    [
        ("alarm_grouping", "members", 1),
        ("alarm_grouping", "read_only_pilot_snapshot_sha256", None),
        ("weak_network", "replayed_effective_receipts", 2),
        ("weak_network", "already_completed_receipts", True),
        ("weak_network", "completion_events", 4),
        ("weak_network", "winning_artifact_sha256", "9" * 64),
    ],
)
def test_maintenance_rejects_weakened_alarm_or_recovery_evidence(tmp_path, section, field, value):
    _reports(tmp_path)
    path = tmp_path / "maintenance/report.json"
    report = json.loads(path.read_bytes())
    report["database"][section][field] = value
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="maintenance"):
        _verify(tmp_path)


@pytest.mark.parametrize("result", ["failure", "cancelled", "skipped", "", "in_progress"])
def test_matrix_job_failure_is_not_hidden_by_successful_verdicts(tmp_path, result):
    _reports(tmp_path)
    with pytest.raises(ValueError, match="every scenario"):
        _verify(tmp_path, result)


@pytest.mark.parametrize("scenario", sorted(SCENARIOS))
def test_each_scenario_is_independently_required(tmp_path, scenario):
    _reports(tmp_path)
    (tmp_path / scenario / "report.json").unlink()
    with pytest.raises(ValueError, match="exactly five"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "field,value",
    [
        ("passed", False),
        ("passed", 1),
        ("cleanup_passed", False),
        ("protected_env_unchanged", False),
        ("git_index_unchanged", False),
        ("commit", "c" * 40),
        ("ci_run_id", "122"),
        ("ci_run_attempt", "0"),
        ("worktree_dirty", True),
        ("worktree_dirty", None),
        ("error", "RuntimeError"),
        ("cleanup_error", "TimeoutExpired"),
        ("process_cleanup_errors", ["failed"]),
        ("verified_minio_objects", 0),
        ("verified_minio_objects", True),
        ("database", {}),
        ("browser_tests", None),
        ("scenario", "maintenance"),
    ],
)
def test_incomplete_stale_dirty_or_failed_verdict_is_rejected(tmp_path, field, value):
    _reports(tmp_path)
    path = tmp_path / "document/report.json"
    report = json.loads(path.read_bytes())
    report[field] = value
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError):
        _verify(tmp_path)


@pytest.mark.parametrize("scenario", sorted(SCENARIOS))
def test_persisted_counts_must_match_the_scenario(tmp_path, scenario):
    _reports(tmp_path)
    path = tmp_path / scenario / "report.json"
    report = json.loads(path.read_bytes())
    report["database"]["counts"] = {"unrelated_count": 1}
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="persisted business evidence"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "field,value",
    [
        ("counts", {"scenario_passages": 15, "scenario_index_jobs": True}),
        ("counts", {"scenario_passages": 15, "scenario_index_jobs": 1, "extra": -1}),
        ("artifacts", None),
        ("artifacts", []),
        ("artifacts", [{"uri": "s3://fixture/source", "sha256": "unknown"}]),
        ("artifacts", [{"sha256": "c" * 64}]),
        ("artifacts", [{"uri": "s3://fixture/source", "sha256": "c" * 64}] * 2),
    ],
)
def test_report_rejects_invalid_counts_or_unverified_object_details(tmp_path, field, value):
    _reports(tmp_path)
    path = tmp_path / "document/report.json"
    report = json.loads(path.read_bytes())
    report["database"][field] = value
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="persisted business evidence|object roundtrip"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "field,value",
    [
        ("tests", 0),
        ("tests", 2),
        ("passed", 0),
        ("passed", True),
        ("failures", 1),
        ("errors", 1),
        ("skipped", 1),
        ("junit_sha256", "unknown"),
    ],
)
def test_browser_summary_cannot_hide_missing_or_skipped_execution(tmp_path, field, value):
    _reports(tmp_path)
    path = tmp_path / "structural/report.json"
    report = json.loads(path.read_bytes())
    report["browser_tests"][field] = value
    path.write_text(json.dumps(report))
    with pytest.raises(ValueError, match="browser evidence"):
        _verify(tmp_path)


@pytest.mark.parametrize(
    "data",
    [
        "<testsuite/>",
        "<testsuite><testcase/></testsuite>",
        '<testsuite><testcase name="x"><skipped/></testcase></testsuite>',
        '<testsuite><testcase name="x"><failure/></testcase></testsuite>',
        '<testsuite><testcase name="x"><error/></testcase></testsuite>',
        '<testsuite failures="1"><testcase name="x"/></testsuite>',
        '<testsuite><testcase name="x"/><testcase name="y"/></testsuite>',
        '<!DOCTYPE x><testsuite><testcase name="x"/></testsuite>',
    ],
)
def test_browser_summary_rejects_invalid_raw_junit(tmp_path, data):
    path = tmp_path / "browser.xml"
    path.write_text(data)
    with pytest.raises(ValueError):
        summarize_browser_evidence(path)


def test_browser_summary_hashes_actual_non_skipped_case_bytes(tmp_path):
    raw = b'<testsuites><testsuite><testcase name="unit scenario"/></testsuite></testsuites>'
    path = tmp_path / "browser.xml"
    path.write_bytes(raw)
    assert summarize_browser_evidence(path) == {
        "tests": 1,
        "passed": 1,
        "failures": 0,
        "errors": 0,
        "skipped": 0,
        "junit_sha256": hashlib.sha256(raw).hexdigest(),
    }


@pytest.mark.parametrize("encoding", ["utf-16", "utf-16-le", "utf-16-be"])
def test_browser_summary_cannot_bypass_entity_rejection_with_multibyte_xml(tmp_path, encoding):
    path = tmp_path / "browser.xml"
    path.write_bytes(
        '<!DOCTYPE testsuite [<!ENTITY hidden "expanded">]>'
        '<testsuite><testcase name="&hidden;"/></testsuite>'.encode(encoding)
    )
    with pytest.raises(ValueError):
        summarize_browser_evidence(path)


@pytest.mark.parametrize("encoding", ["utf-8", "utf-8-sig"])
def test_browser_summary_preserves_unicode_and_hashes_original_bytes(tmp_path, encoding):
    path = tmp_path / "browser.xml"
    raw = '<testsuite><testcase name="真实场景"/></testsuite>'.encode(encoding)
    path.write_bytes(raw)
    result = summarize_browser_evidence(path)
    assert result["passed"] == 1 and result["junit_sha256"] == hashlib.sha256(raw).hexdigest()


def test_field_competition_requires_a_distinct_local_original_bound_to_the_database(tmp_path):
    receipt = {
        "schema": "openvigil.field-competition-e2e.v1",
        "task_id": "field-task-2",
        "winning_sha256": "a" * 64,
        "retained_local_sha256": "b" * 64,
    }
    path = tmp_path / "field-competition-browser.json"
    raw = json.dumps(receipt).encode()
    path.write_bytes(raw)
    assert verify_field_competition_receipt(
        path, task_id="field-task-2", winning_sha256="a" * 64
    ) == {
        "receipt_sha256": hashlib.sha256(raw).hexdigest(),
        "retained_local_sha256": "b" * 64,
    }
    with pytest.raises(ValueError, match="does not match PostgreSQL"):
        verify_field_competition_receipt(path, task_id="field-task-3", winning_sha256="a" * 64)
    with pytest.raises(ValueError, match="does not match PostgreSQL"):
        verify_field_competition_receipt(path, task_id="field-task-2", winning_sha256="c" * 64)
    path.write_text(json.dumps({**receipt, "retained_local_sha256": "a" * 64}), encoding="utf-8")
    with pytest.raises(ValueError, match="distinct originals"):
        verify_field_competition_receipt(path, task_id="field-task-2", winning_sha256="a" * 64)


def test_ci_covers_all_scenarios_and_always_runs_the_required_aggregate():
    workflow = yaml.safe_load((Path(__file__).parents[2] / ".github/workflows/ci.yml").read_text())
    jobs = workflow["jobs"]
    matrix = jobs["business-scenarios"]
    assert matrix["strategy"]["matrix"]["scenario"] == [
        "maintenance",
        "structural",
        "structural-modal",
        "structural-scope",
        "document",
    ]
    assert matrix["strategy"]["fail-fast"] is False
    assert matrix["timeout-minutes"] >= 40
    assert not matrix.get("continue-on-error") and not matrix.get("if")
    build = jobs["business-candidate"]
    assert build["outputs"]["sha256"] == "${{ steps.fingerprint.outputs.sha256 }}"
    assert any("pnpm build" in step.get("run", "") for step in build["steps"])
    published = next(
        step["with"]
        for step in build["steps"]
        if "actions/upload-artifact@" in step.get("uses", "")
    )
    assert published["name"] == "business-candidate-${{ github.run_id }}-${{ github.run_attempt }}"
    assert published["path"] == "dist/" and published["include-hidden-files"] is True
    assert published["if-no-files-found"] == "error"
    assert matrix["needs"] == "business-candidate"
    assert (
        matrix["env"]["BUSINESS_CANDIDATE_SHA256"]
        == "${{ needs.business-candidate.outputs.sha256 }}"
    )
    steps = matrix["steps"]
    restore = next(
        step["with"] for step in steps if "actions/download-artifact@" in step.get("uses", "")
    )
    assert restore == {"name": published["name"], "path": published["path"]}
    commands = "\n".join(step.get("run", "") for step in steps)
    assert 'uv sync --project backend --frozen "${extras[@]}"' in commands
    assert "structural*) extras+=(--extra structural)" in commands
    assert "python -m venv --copies --without-pip .artifacts/business-ci/document-parser" in commands
    assert "--require-hashes --torch-backend cpu" in commands
    assert "prepare_business_document_fixture.py" in commands
    assert 'args=(--scenario "${WINDOPS_E2E_SCENARIO}"' in commands
    assert '--candidate-sha256 "${BUSINESS_CANDIDATE_SHA256}"' in commands
    assert 'node scripts/run-business-e2e.mjs "${args[@]}"' in commands
    assert "pnpm test:e2e:business" not in commands and "pnpm build" not in commands
    upload = next(step for step in steps if "actions/upload-artifact@" in step.get("uses", ""))
    assert upload["if"] == "always()"
    assert set(upload["with"]["path"].splitlines()) == {
        ".artifacts/business-e2e/*/report.json",
        ".artifacts/business-e2e/*/field-competition-browser.json",
        ".artifacts/business-e2e/*/wt023-source.json",
        ".artifacts/business-e2e/*/wt023-eval/inputs.json",
        ".artifacts/business-e2e/*/wt023-eval/run.json",
        ".artifacts/business-e2e/*/wt023-eval/execution-receipt.json",
    }
    assert "${{ matrix.scenario }}" in upload["with"]["name"]
    aggregate = jobs["business-cross-layer-e2e"]
    assert aggregate["name"] == "business-cross-layer-e2e"
    assert aggregate["needs"] == ["business-candidate", "business-scenarios"]
    assert aggregate["if"] == "always()"
    verify, publish = aggregate["steps"][-2:]
    assert verify["if"] == "always()"
    assert verify["env"]["BUSINESS_MATRIX_RESULT"] == "${{ needs.business-scenarios.result }}"
    assert verify["env"]["BUSINESS_CANDIDATE_SHA256"] == matrix["env"]["BUSINESS_CANDIDATE_SHA256"]
    assert '--matrix-result "${BUSINESS_MATRIX_RESULT}"' in verify["run"]
    assert '--run-attempt "${GITHUB_RUN_ATTEMPT}"' in verify["run"]
    assert '--candidate-sha256 "${BUSINESS_CANDIDATE_SHA256}"' in verify["run"]
    assert "--receipt .artifacts/business-matrix-receipt.json" in verify["run"]
    assert "actions/upload-artifact@" in publish["uses"] and "if" not in publish
    assert publish["with"] == {
        "name": "business-validation-${{ github.run_id }}-${{ github.run_attempt }}",
        "path": ".artifacts/business-matrix-receipt.json",
        "include-hidden-files": True,
        "if-no-files-found": "error",
    }

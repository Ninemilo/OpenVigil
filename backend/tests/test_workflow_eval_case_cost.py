"""Verify case-bound ledger evidence with local in-memory provider responses."""

import asyncio
import hashlib
import json
from copy import deepcopy
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from tests.test_workflow_eval_compare import _files, _group_manifest, _provider_reports
from tests.test_workflow_eval_runner import budget
from tests.test_workflow_eval_scoring import sample

from windops_backend.operations.workflow_eval import write_new_json
from windops_backend.operations.workflow_eval_budget import WorkflowBudgetError, WorkflowEvalBudget
from windops_backend.operations.workflow_eval_case_cost import audit_case_costs
from windops_backend.operations.workflow_eval_compare import compare_workflow_files
from windops_backend.operations.workflow_eval_run_evidence import read_run_file
from windops_backend.operations.workflow_eval_scoring import score_run


async def _completion(transport: Any) -> Any:
    return await transport(
        model="test/model",
        messages=[{"role": "user", "content": "fixture"}],
        max_tokens=20,
        response_format={"type": "json_object"},
    )


async def _bound_report(
    *, prompt_scale: int = 1, terminal: str = "settled", compact: bool = False
) -> dict[str, Any]:
    report, _ = await _provider_reports()
    ledger = budget(require_case_scope=True)

    async def receive(**options: Any) -> SimpleNamespace:
        prompt = 3 * prompt_scale
        output = 0 if "input" in options else 2
        return SimpleNamespace(
            model="test/model",
            usage={
                "prompt_tokens": prompt,
                "completion_tokens": output,
                "total_tokens": prompt + output,
            },
        )

    for index, case in enumerate(report["cases"]):
        if index == 1 and terminal == "skipped":
            case.update(status="not_executed", executions=[], provider_calls=[], latency_ms=0)
            continue
        with ledger.for_case(case["case_id"], case["input_sha256"]):
            if index == 0:
                await ledger.wrap_embedding(receive)(model="test/model", input=["fixture"])
            if index == 1 and terminal == "unknown":

                async def missing_usage(**_options: Any) -> SimpleNamespace:
                    return SimpleNamespace(model="test/model", usage=None)

                with pytest.raises(WorkflowBudgetError, match="usage_unknown"):
                    await _completion(ledger.wrap_completion(missing_usage))
            elif index == 1 and terminal == "timeout":

                async def timed_out(**_options: Any) -> None:
                    raise TimeoutError

                with pytest.raises(WorkflowBudgetError, match="request_timeout"):
                    await _completion(ledger.wrap_completion(timed_out))
                case["error_code"] = "RuntimeError"
            elif index == 1 and terminal == "pending":
                started = asyncio.Event()

                async def pending_response(
                    *, _started: asyncio.Event = started, **_options: Any
                ) -> None:
                    _started.set()
                    await asyncio.Future()

                task = asyncio.create_task(_completion(ledger.wrap_completion(pending_response)))
                await started.wait()
                report["budget"] = ledger.snapshot()
                case["budget_after_case"] = ledger.snapshot(include_receipts=not compact)
                task.cancel()
                with pytest.raises(asyncio.CancelledError):
                    await task
                return report
            elif index == 1 and terminal == "breached":

                async def usage_breach(**_options: Any) -> SimpleNamespace:
                    return SimpleNamespace(
                        model="test/model",
                        usage={
                            "prompt_tokens": 10001,
                            "completion_tokens": 0,
                            "total_tokens": 10001,
                        },
                    )

                with pytest.raises(WorkflowBudgetError, match="budget_breach"):
                    await _completion(ledger.wrap_completion(usage_breach))
            else:
                for _ in case["provider_calls"]:
                    await _completion(ledger.wrap_completion(receive))
        case["budget_after_case"] = ledger.snapshot(include_receipts=not compact)
    report["budget"] = ledger.snapshot()
    return report


@pytest.mark.parametrize("late", [False, True])
async def test_cost_guard_rejects_unbound_or_escaped_case_before_transport(late: bool) -> None:
    ledger = budget(require_case_scope=True)
    release = asyncio.Event()

    async def unexpected(**_options: Any) -> None:
        pytest.fail("unbound provider transport was reached")

    async def use_inherited_context() -> Any:
        await release.wait()
        return await _completion(ledger.wrap_completion(unexpected))

    if late:
        with ledger.for_case("OLD", "a" * 64):
            task = asyncio.create_task(use_inherited_context())
        with ledger.for_case("NEXT", "b" * 64):
            release.set()
            with pytest.raises(WorkflowBudgetError, match="unbound_budget_case"):
                await task
    else:
        with pytest.raises(WorkflowBudgetError, match="unbound_budget_case"):
            await _completion(ledger.wrap_completion(unexpected))
    assert ledger.snapshot()["requests"] == 0
    assert ledger.snapshot()["halted"] is True


async def test_settled_costs_follow_cases_and_sum_to_preexisting_run_estimate(
    tmp_path: Path,
) -> None:
    baseline = await _bound_report()
    candidate = await _bound_report(prompt_scale=2, compact=True)
    candidate["cases"].reverse()
    inputs, labels, _ = sample()
    scored = score_run(inputs, labels, candidate)
    assert scored["passed"]
    assert scored["summary"]["cost"]["case_attribution"] == "verified_receipt_attribution"
    assert [row["cost"]["requests"] for row in scored["cases"]] == [4, 1]
    assert sum(Decimal(row["cost"]["total_cost"]) for row in scored["cases"]) == Decimal(
        candidate["budget"]["total_cost"]
    )
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    assert compared["cost"]["comparable"]
    assert [Decimal(row["cost"]["delta"]) for row in compared["cases"]] == [
        Decimal("0.000012"),
        Decimal("0.000003"),
    ]
    assert [row["candidate_status"] for row in compared["cases"]] == ["succeeded", "failed"]


@pytest.mark.parametrize("terminal", ["unknown", "pending"])
async def test_uncertain_receipt_preserves_exact_case_and_run_exposure(terminal: str) -> None:
    report = await _bound_report(terminal=terminal, compact=True)
    inputs, labels, _ = sample()
    scored = score_run(inputs, labels, report)
    assert not scored["passed"]
    assert scored["summary"]["cost"]["case_attribution"] == "verified_receipt_attribution"
    settled, uncertain = [row["cost"] for row in scored["cases"]]
    assert Decimal(settled["total_cost"]) > 0
    assert uncertain[f"{terminal}_requests"] == 1
    assert uncertain["status"] == "incomplete_receipts"
    assert uncertain["total_cost"] is None
    assert Decimal(uncertain["reserved_cost"]) > 0
    assert sum(Decimal(row["cost_exposure"]) for row in (settled, uncertain)) == Decimal(
        report["budget"]["cost_exposure"]
    )


@pytest.mark.parametrize("both_formats", [False, True])
async def test_compact_checkpoint_must_unambiguously_bind_ledger_prefix(both_formats: bool) -> None:
    report = await _bound_report(compact=True)
    checkpoint = report["cases"][0]["budget_after_case"]
    if both_formats:
        checkpoint["receipts"] = report["budget"]["receipts"][: checkpoint["requests"]]
    else:
        checkpoint["receipt_prefix_sha256"] = "0" * 64
    inputs, labels, _ = sample()
    scored = score_run(inputs, labels, report)
    assert scored["summary"]["cost"]["case_attribution"] == "invalid_receipt_attribution"
    assert all(case["cost"] is None for case in scored["cases"])


async def test_full_case_cohort_remains_readable_with_compact_checkpoints(tmp_path: Path) -> None:
    case_count, calls_per_case = 128, 16
    request_count = case_count * calls_per_case
    seed = budget(require_case_scope=True)
    ledger = WorkflowEvalBudget(
        seed.rate_card,
        seed.limits.model_copy(update={"max_requests": request_count}),
        clock=lambda: 0.0,
        require_case_scope=True,
    )

    async def receive(**_kwargs: Any) -> SimpleNamespace:
        return SimpleNamespace(model="test/model", usage={"prompt_tokens": 3, "total_tokens": 3})

    embed = ledger.wrap_embedding(receive)
    cases = []
    for index in range(case_count):
        identity = f"SYNTHETIC-{index:03d}"
        digest = hashlib.sha256(identity.encode()).hexdigest()
        with ledger.for_case(identity, digest):
            for _ in range(calls_per_case):
                await embed(model="test/model", input=["synthetic local passage"])
        checkpoint = ledger.snapshot(include_receipts=False)
        assert "receipts" not in checkpoint
        cases.append(
            {
                "case_id": identity,
                "input_sha256": digest,
                "status": "succeeded",
                "provider_calls": [],
                "budget_after_case": checkpoint,
            }
        )
    output = tmp_path / "run.json"
    write_new_json(
        output,
        {
            "schema_version": "openvigil.workflow-eval-run.v1",
            "mode": "provider",
            "cases": cases,
            "budget": ledger.snapshot(),
        },
    )
    report, _ = read_run_file(output)
    assert len(report["cases"]) == case_count
    assert len(report["budget"]["receipts"]) == request_count
    status, costs = audit_case_costs(report["budget"], report["mode"], report["cases"])
    assert status == "verified_receipt_attribution"
    assert len(costs) == case_count
    assert all(cost["requests"] == calls_per_case for cost in costs.values())


@pytest.mark.parametrize("terminal", ["breached", "skipped"])
async def test_breached_and_skipped_cases_have_no_complete_estimate(terminal: str) -> None:
    report = await _bound_report(terminal=terminal)
    inputs, labels, _ = sample()
    scored = score_run(inputs, labels, report)
    assert not scored["passed"]
    assert scored["summary"]["cost"]["case_attribution"] == "verified_receipt_attribution"
    last = scored["cases"][1]["cost"]
    assert last["total_cost"] is None
    if terminal == "breached":
        assert last["status"] == "budget_breach"
        assert Decimal(last["known_cost_subtotal"]) == Decimal("0.010001")
    else:
        assert last["status"] == "not_executed"
        assert last["requests"] == 0


@pytest.mark.parametrize(
    "change", ["owner", "hash", "index", "checkpoint", "total", "marker", "skipped"]
)
async def test_unreconciled_attribution_cannot_publish_amounts(tmp_path: Path, change: str) -> None:
    baseline = await _bound_report()
    candidate = deepcopy(baseline)
    case = candidate["cases"][0]
    ledger = candidate["budget"]
    if change in {"owner", "hash", "index"}:
        field, bad = {
            "owner": ("case_id", candidate["cases"][1]["case_id"]),
            "hash": ("input_case_sha256", "0" * 64),
            "index": ("request_index", 1),
        }[change]
        case["budget_after_case"]["receipts"][0][field] = ledger["receipts"][0][field] = bad
    elif change == "checkpoint":
        case["budget_after_case"]["receipts"][0]["cost"] = "0"
    elif change == "total":
        ledger["cost_exposure"] = "0"
    elif change == "marker":
        ledger.pop("case_attribution_schema_version")
    else:
        case["status"] = "not_executed"
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    assert compared["cost"]["reason"] == "invalid_case_receipt_attribution"
    assert compared["cost"]["candidate"]["estimate"] is None
    assert compared["cost"]["delta"] is None
    assert all(case["cost"]["candidate"] is None for case in compared["cases"])


async def test_legacy_cost_totals_still_compare_without_case_attribution(tmp_path: Path) -> None:
    baseline, candidate = await _provider_reports()
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    assert compared["cost"]["comparable"]
    assert compared["cost"]["baseline"]["case_attribution"] == "unavailable_legacy_receipts"
    assert all(case["cost"]["delta"] is None for case in compared["cases"])


def _compare_cohort_costs(
    folder: Path, baseline: dict[str, Any], candidate: dict[str, Any]
) -> dict[str, Any]:
    manifest = _group_manifest(baseline)
    manifest["cases"].reverse()
    metadata = folder / "cohort.json"
    metadata.write_text(json.dumps(manifest), encoding="utf-8")
    return compare_workflow_files(
        *_files(folder, baseline, candidate), cohort_metadata_path=metadata
    )


async def test_cohort_costs_reconcile_exact_paired_members_across_all_dimensions(
    tmp_path: Path,
) -> None:
    baseline = await _bound_report()
    candidate = await _bound_report(prompt_scale=2)
    candidate["cases"].reverse()
    report = _compare_cohort_costs(tmp_path, baseline, candidate)
    original = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    assert report["cost"] == original["cost"]
    assert report["cases"] == original["cases"]
    costs = {row["case_id"]: row["cost"] for row in report["cases"]}
    groups = report["grouping"]["by_dimension"]
    assert [len(groups[dimension]) for dimension in ("site", "model", "risk")] == [2, 1, 2]
    for rows in groups.values():
        assert sum(Decimal(row["cost"]["delta"]) for row in rows) == Decimal("0.000015")
        for row in rows:
            members = row["case_ids"]
            assert members == sorted(set(members))
            cost = row["cost"]
            assert cost["complete_pair_case_ids"] == members
            for key in (
                "cases",
                "baseline_complete_cases",
                "candidate_complete_cases",
                "complete_paired_cases",
            ):
                assert cost[key] == len(members)
            for side in ("baseline", "candidate"):
                assert Decimal(cost[side]["estimate"]) == sum(
                    Decimal(costs[identity][side]["total_cost"]) for identity in members
                )
                assert cost[side]["currency"] == "USD"
    model = groups["model"][0]["cost"]
    assert model["comparable"] is True
    assert model["billing_guarantee"] is False
    assert Decimal(model["delta"]) == Decimal(report["cost"]["delta"])


@pytest.mark.parametrize("change", ["unsettled", "different_currency", "unreconciled", "legacy"])
async def test_cohort_accounting_preserves_denominators_when_group_amounts_are_unavailable(
    tmp_path: Path, change: str
) -> None:
    baseline = await _bound_report()
    candidate = deepcopy(baseline)
    if change == "unsettled":
        candidate = await _bound_report(terminal="unknown")
        expected = (2, 1, 1, "incomplete_or_halted_budget")
    elif change == "different_currency":
        candidate["budget"]["currency"] = "EUR"
        expected = (2, 2, 2, "incompatible_currency")
    elif change == "unreconciled":
        candidate["budget"]["receipts"][0]["case_id"] = candidate["cases"][1]["case_id"]
        expected = (2, 0, 0, "invalid_case_receipt_attribution")
    else:
        baseline, candidate = await _provider_reports()
        expected = (0, 0, 0, "unavailable_case_attribution")
    report = _compare_cohort_costs(tmp_path, baseline, candidate)
    group = report["grouping"]["by_dimension"]["model"][0]
    cost = group["cost"]
    assert group["case_ids"] == sorted(case["case_id"] for case in report["cases"])
    assert cost["cases"] == 2
    assert (
        cost["baseline_complete_cases"],
        cost["candidate_complete_cases"],
        cost["complete_paired_cases"],
        cost["reason"],
    ) == expected
    assert len(cost["complete_pair_case_ids"]) == expected[2]
    assert cost["comparable"] is False
    assert cost["baseline"]["estimate"] is None and cost["candidate"]["estimate"] is None
    assert cost["delta"] is None
    if change == "legacy":
        assert report["cost"]["comparable"] is True


@pytest.mark.parametrize("valid_attribution", [True, False])
async def test_comparison_counts_only_reconciled_provider_timeouts(
    tmp_path: Path, valid_attribution: bool
) -> None:
    baseline = await _bound_report()
    candidate = await _bound_report(terminal="timeout")
    if not valid_attribution:
        candidate["budget"]["receipts"][-1]["input_case_sha256"] = "f" * 64
    compared = compare_workflow_files(*_files(tmp_path, baseline, candidate))
    assert compared["counts"]["observed_timeouts"] == {
        "baseline": 0,
        "candidate": int(valid_attribution),
        "denominator": 2,
        "delta": int(valid_attribution),
    }
    assert compared["cases"][1]["candidate_timeout"] is valid_attribution

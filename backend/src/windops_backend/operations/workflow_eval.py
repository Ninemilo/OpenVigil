"""Source-only production workflow execution and a separate post-run scoring CLI."""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import importlib.metadata
import json
import os
import subprocess  # nosec B404
import sys
from contextlib import ExitStack, nullcontext
from contextvars import ContextVar
from datetime import UTC, datetime
from pathlib import Path
from time import perf_counter
from typing import Any, Literal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from windops_backend.access_control import attach_access_policy
from windops_backend.agents.reasoning_deterministic import deterministic_weather_as_of
from windops_backend.config import Settings
from windops_backend.enums import Environment
from windops_backend.models import AgentExecution, Approval, Mission, WorkOrder
from windops_backend.operations.workflow_eval_budget import (
    FrozenRateCard,
    WorkflowBudgetLimits,
    WorkflowEvalBudget,
)
from windops_backend.operations.workflow_eval_contracts import (
    EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
    WorkflowCaseInput,
    WorkflowInputBundle,
    canonical_sha256,
    parse_bundle_json,
    read_artifact_bytes,
    read_bundle_bytes,
)
from windops_backend.operations.workflow_eval_database import OwnedEvaluationDatabase
from windops_backend.operations.workflow_eval_holdout import (
    require_provider_holdout_audit,
    verify_frozen_provider_holdout_audit,
)
from windops_backend.operations.workflow_eval_inputs import import_case, load_input_bundle
from windops_backend.operations.workflow_eval_observer import PublicCallObserver
from windops_backend.operations.workflow_eval_run_evidence import (
    PRE_REVIEW_NODES as PRE_REVIEW_NODES,
)
from windops_backend.operations.workflow_eval_run_evidence import (
    build_execution_receipt,
    has_successful_public_review,
    read_run_file,
)
from windops_backend.operations.workflow_eval_send_declaration import (
    SEND_DECLARATION_FILENAME,
    VerifiedSendDeclaration,
    load_send_declaration,
)
from windops_backend.operations.workflow_eval_settings_evidence import freeze_workflow_settings
from windops_backend.operations.workflow_eval_transport import isolated_workflow_transport
from windops_backend.outbox import process_outbox_event
from windops_backend.services.workflow import advance_mission_to_review
from windops_backend.storage import OutboxEvent

Mode = Literal["software", "provider"]
MAX_CASE_SECONDS = 240  # Remain inside the production outbox's five-minute claim lease.
AUDIT_SECONDS = 10
CLEANUP_SECONDS = 30
_ACTIVE_PROVIDER_BUDGET: ContextVar[WorkflowEvalBudget | None] = ContextVar(
    "workflow_eval_provider_budget", default=None
)


class EvaluationWorkflowFailure(RuntimeError):
    """Preserve production audit metadata without persisting raw exception inputs."""

    def __init__(self, original: Exception) -> None:
        self.source_error_code = type(original).__name__
        super().__init__(f"workflow_node_failed:{self.source_error_code}")
        context = getattr(original, "windops_public_context", None)
        if isinstance(context, dict):
            # This is the graph's explicitly public, structured failure envelope;
            # the exception message and traceback never enter the outbox ledger.
            self.__dict__["windops_public_context"] = context


def _read_cost_file(path: Path, *, expected_sha256: str | None = None) -> tuple[bytes, object]:
    raw = read_artifact_bytes(path, max_bytes=32 * 1024 * 1024)
    if expected_sha256 is not None and hashlib.sha256(raw).hexdigest() != expected_sha256:
        raise ValueError("frozen pricing or budget file differs from parent preflight")
    return raw, parse_bundle_json(raw, preserve_decimal=True)


def write_new_json(path: Path, value: Any) -> str:
    encoded = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    with path.open("x", encoding="utf-8", newline="\n") as stream:
        stream.write(encoded)
    return encoded


def not_executed(case: WorkflowCaseInput, error_code: str) -> dict[str, Any]:
    return {
        "case_id": case.case_id,
        "input_sha256": canonical_sha256(case),
        "source_snapshot_sha256": case.source.source_snapshot_sha256,
        "as_of": case.as_of.isoformat(),
        "status": "not_executed",
        "error_code": error_code,
        "latency_ms": 0,
        "public_state": {},
        "executions": [],
        "provider_calls": [],
        "approval_count": None,
        "work_order_count": None,
        "database": None,
    }


def source_identity() -> dict[str, Any]:
    root = Path(__file__).resolve().parents[1]
    files = {
        str(path.relative_to(root)).replace("\\", "/"): hashlib.sha256(
            path.read_bytes()
        ).hexdigest()
        for path in sorted(root.rglob("*.py"))
    }
    versions = {
        name: importlib.metadata.version(name)
        for name in ("sqlalchemy", "pydantic", "langgraph", "litellm")
    }
    return {"source_sha256": files, "python": sys.version, "packages": versions}


def evaluation_settings(
    database_url: str, mode: Mode, budget: WorkflowEvalBudget | None
) -> Settings:
    options: dict[str, Any] = {
        "_env_file": None,
        "database_url": database_url,
        "environment": Environment.TEST if mode == "software" else Environment.DEVELOPMENT,
        "schema_bootstrap": False,
        "demo_seed": False,
        "agent_mode": "deterministic" if mode == "software" else "litellm",
        "document_parser_enabled": False,
        "otel_enabled": False,
        "litellm_max_retries": 0,
        "litellm_minimum_diagnosis_confidence": EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
        "knowledge_graph_backend": "neo4j",
    }
    if budget is not None:
        options["litellm_max_output_tokens"] = min(
            32768, budget.limits.max_output_tokens_per_request
        )
    settings = Settings(**options)
    if mode == "provider":
        if budget is None:
            raise ValueError("provider execution requires a finite budget")
        requested = {
            ("completion", settings.reasoning_connection()[0]),
            ("embedding", settings.embedding_model),
        }
        if not requested <= {(rate.kind, rate.model) for rate in budget.rate_card.rates}:
            raise ValueError("the frozen rate card does not cover configured production models")
    return settings


async def _database_result(
    factory: async_sessionmaker[AsyncSession], mission_id: str, event_id: str
) -> dict[str, Any]:
    # This reads only the database created and owned by the evaluator. Production
    # workflow execution itself runs with the case's explicit caller scope.
    async with factory() as session:
        mission = await session.get(Mission, mission_id)
        event = await session.get(OutboxEvent, event_id)
        rows = (
            await session.scalars(
                select(AgentExecution)
                .where(AgentExecution.mission_id == mission_id)
                .order_by(AgentExecution.started_at, AgentExecution.id)
            )
        ).all()
        executions = [
            {
                field: getattr(row, field)
                for field in (
                    "node",
                    "status",
                    "input_refs",
                    "public_output",
                    "tool_calls",
                    "latency_ms",
                    "provider",
                    "model",
                    "token_usage",
                    "evaluation_result",
                    "degradation_policy",
                    "error_code",
                )
            }
            for row in rows
        ]
        return {
            "mission_status": mission.status if mission else None,
            "event_status": event.status if event else None,
            "public_state": mission.public_state if mission else {},
            "executions": executions,
            "approval_count": await session.scalar(select(func.count()).select_from(Approval)),
            "work_order_count": await session.scalar(select(func.count()).select_from(WorkOrder)),
        }


async def execute_case(
    case: WorkflowCaseInput,
    folder: Path,
    artifact_root: Path,
    *,
    mode: Mode,
    admin_url: str | None,
    budget: WorkflowEvalBudget | None,
    observer: PublicCallObserver,
    settings_template: Settings | None = None,
    send_document_ids: frozenset[str] | None = None,
) -> dict[str, Any]:
    if (mode == "provider" and (admin_url is None or budget is None)) or (
        mode == "software" and admin_url is not None
    ):
        raise ValueError("evaluation mode and database/budget must agree")
    if mode == "provider" and (
        os.environ.get("WINDOPS_WORKFLOW_EVAL_CHILD") != "1"
        or _ACTIVE_PROVIDER_BUDGET.get() is not budget
    ):
        raise RuntimeError("provider execution requires the active child transport budget")
    started = perf_counter()
    call_offset = len(observer.calls)
    input_sha256 = canonical_sha256(case)
    result: dict[str, Any] = {
        "case_id": case.case_id,
        "input_sha256": input_sha256,
        "source_snapshot_sha256": case.source.source_snapshot_sha256,
        "as_of": case.as_of.isoformat(),
        "started_at": datetime.now(UTC).isoformat(),
        "status": "failed",
        "mission_id": None,
        "mission_status": None,
        "event_status": None,
        "public_state": {},
        "executions": [],
        "approval_count": None,
        "work_order_count": None,
        "error_code": None,
    }
    database = OwnedEvaluationDatabase(folder, admin_url=admin_url)
    write_new_json(folder / "database-intent.json", database.evidence())
    imported = None
    factory = None
    try:
        preparation_seconds = min(120, budget.remaining_seconds()) if budget else 120
        async with asyncio.timeout(preparation_seconds):
            engine = await database.open()
        write_new_json(folder / "database-opened.json", database.evidence())
        settings = (
            settings_template.model_copy(update={"database_url": database.url})
            if settings_template is not None
            else evaluation_settings(database.url, mode, budget)
        )
        factory = async_sessionmaker(engine, expire_on_commit=False)
        seconds = min(MAX_CASE_SECONDS, budget.remaining_seconds()) if budget else MAX_CASE_SECONDS
        async with asyncio.timeout(seconds):
            async with factory() as session, session.begin():
                imported = await import_case(
                    session, case, artifact_root, send_document_ids=send_document_ids
                )
            result["mission_id"] = imported.mission_id
            policy = imported.caller_scope

            async def scoped_handler(
                session: AsyncSession, config: Settings, mission_id: str
            ) -> None:
                attach_access_policy(session, policy)
                try:
                    await advance_mission_to_review(session, config, mission_id)
                except Exception as exc:
                    # ValidationError can include the raw provider input. The
                    # production outbox persists str(error), so sanitize at this
                    # boundary while retaining the graph's paid usage/failure audit.
                    raise EvaluationWorkflowFailure(exc) from None

            budget_scope = budget.for_case(case.case_id, input_sha256) if budget else nullcontext()
            weather_scope = (
                deterministic_weather_as_of(case.as_of) if mode == "software" else nullcontext()
            )
            with (
                observer.for_case(case, send_document_ids=send_document_ids),
                budget_scope,
                weather_scope,
            ):
                succeeded = await process_outbox_event(
                    factory, settings, imported.analysis_event_id, scoped_handler
                )
            if not succeeded:
                raise RuntimeError("production workflow claim did not complete")
        async with asyncio.timeout(AUDIT_SECONDS):
            result.update(
                await _database_result(factory, imported.mission_id, imported.analysis_event_id)
            )
        if not has_successful_public_review(result):
            raise RuntimeError("production workflow boundary verification failed")
        result["status"] = "succeeded"
    except (Exception, BaseExceptionGroup) as exc:
        result["error_code"] = (
            exc.source_error_code
            if isinstance(exc, EvaluationWorkflowFailure)
            else type(exc).__name__
        )
        if factory is not None and imported is not None:
            try:
                async with asyncio.timeout(AUDIT_SECONDS):
                    result.update(
                        await _database_result(
                            factory, imported.mission_id, imported.analysis_event_id
                        )
                    )
            except Exception as audit_error:
                result["audit_error_code"] = type(audit_error).__name__
    finally:
        result["work_latency_ms"] = round((perf_counter() - started) * 1000)
        if budget is not None:
            try:
                budget.check_deadline()
            except Exception as deadline_error:
                result["status"] = "failed"
                result["deadline_error_code"] = type(deadline_error).__name__
        try:
            async with asyncio.timeout(CLEANUP_SECONDS):
                await database.close()
        except (Exception, BaseExceptionGroup) as cleanup_error:
            result["status"] = "failed"
            result["cleanup_error_code"] = type(cleanup_error).__name__
        result["database"] = database.evidence()
        result["provider_calls"] = observer.calls[call_offset:]
        result["latency_ms"] = round((perf_counter() - started) * 1000)
        result["completed_at"] = datetime.now(UTC).isoformat()
        result["budget_after_case"] = budget.snapshot(include_receipts=False) if budget else None
    return result


def _provider_boundary(mode: Mode, holdout_audit_sha256: str | None) -> dict[str, str]:
    if mode != "provider":
        return {}
    return {
        "provider_evaluation_scope": (
            "declared_holdout_prechecked" if holdout_audit_sha256 else "exploratory_unqualified"
        ),
    }


async def run_cases(
    args: argparse.Namespace,
    *,
    inputs: WorkflowInputBundle | None = None,
    holdout_audit_sha256: str | None = None,
    send_declaration: VerifiedSendDeclaration | None = None,
) -> dict[str, Any]:
    if os.environ.get("WINDOPS_WORKFLOW_EVAL_CHILD") != "1":
        raise RuntimeError("workflow transport instrumentation requires a dedicated child process")
    if inputs is None:
        inputs = load_input_bundle(args.inputs)
    if (holdout_audit_sha256 is None) != (send_declaration is None) or (
        send_declaration is not None and args.mode != "provider"
    ):
        raise ValueError("provider holdout execution requires a verified send declaration")
    budget = None
    admin_url = None
    if args.mode == "provider":
        if not args.allow_paid_provider or args.rate_card is None or args.budget is None:
            raise ValueError(
                "provider execution requires explicit consent, prices and finite limits"
            )
        if args.rate_card_file_sha256 is None or args.budget_file_sha256 is None:
            raise ValueError("provider worker requires frozen price and budget digests")
        _, rate_card = _read_cost_file(args.rate_card, expected_sha256=args.rate_card_file_sha256)
        _, budget_limits = _read_cost_file(args.budget, expected_sha256=args.budget_file_sha256)
        admin_url = os.environ.get("WINDOPS_EVAL_ADMIN_DATABASE_URL")
        if not admin_url:
            raise ValueError("provider execution requires an explicit local admin database URL")
        budget = WorkflowEvalBudget(
            FrozenRateCard.model_validate(rate_card),
            WorkflowBudgetLimits.model_validate(budget_limits),
            require_case_scope=True,
        )
    # Resolve effective settings once before any case creates its temporary database.
    settings_template = evaluation_settings(
        admin_url or "sqlite+aiosqlite:///:memory:", args.mode, budget
    )
    report: dict[str, Any] = {
        "schema_version": "openvigil.workflow-eval-run.v1",
        "mode": args.mode,
        "input_bundle_sha256": inputs.input_bundle_sha256,
        **({"holdout_audit_sha256": holdout_audit_sha256} if holdout_audit_sha256 else {}),
        **({"send_declaration_sha256": send_declaration.sha256} if send_declaration else {}),
        "started_at": datetime.now(UTC).isoformat(),
        "runtime": source_identity(),
        "settings_evidence": freeze_workflow_settings(
            settings_template,
            args.mode,
            os.getenv("WINDOPS_LITELLM_MINIMUM_DIAGNOSIS_CONFIDENCE"),
        ),
        "boundary": {
            "expert_acceptance": "UNVERIFIED",
            "field_acceptance": "UNVERIFIED",
            "temporal_policy": "source_snapshot_no_clock_rewrite",
            "execution_approval_validity": "not_assessed",
            "software_mode": "deterministic_reasoning_and_embedding_only",
            "labels_available_to_execution": False,
            "knowledge_scope": "frozen_case_pretransport_source_checks",
            "time_budget_scope": "preparation_and_work_through_public_audit",
            "cleanup_grace_seconds_per_case": CLEANUP_SECONDS,
            **_provider_boundary(args.mode, holdout_audit_sha256),
            **({"send_approval_authenticity": "UNVERIFIED"} if send_declaration else {}),
        },
        "cases": [],
        "budget": None,
    }
    observer = PublicCallObserver()
    original_completion = original_embedding = None
    budget_token = None
    transport_stack = ExitStack()
    try:
        if budget is not None:
            transport = transport_stack.enter_context(
                isolated_workflow_transport(settings_template)
            )
            import litellm

            original_completion, original_embedding = litellm.acompletion, litellm.aembedding
            litellm.acompletion = observer.wrap(budget.wrap_completion(transport.completion))
            litellm.aembedding = observer.wrap_embedding(budget.wrap_embedding(transport.embedding))
            report["transport"] = transport.evidence()
            budget_token = _ACTIVE_PROVIDER_BUDGET.set(budget)
        for index, case in enumerate(inputs.cases):
            if budget is not None and (
                budget.snapshot()["halted"] or budget.remaining_seconds() <= 0
            ):
                result = not_executed(case, "budget_halted")
            else:
                folder = args.output / f"case-{index:03d}"
                folder.mkdir()
                result = await execute_case(
                    case,
                    folder,
                    args.artifact_root,
                    mode=args.mode,
                    admin_url=admin_url,
                    budget=budget,
                    observer=observer,
                    settings_template=settings_template,
                    send_document_ids=(
                        send_declaration.document_ids_by_case[case.case_id]
                        if send_declaration is not None
                        else None
                    ),
                )
            report["cases"].append(result)
            write_new_json(args.output / f"case-{index:03d}.json", result)
    except Exception as run_error:
        report["run_error_code"] = type(run_error).__name__
        for case in inputs.cases[len(report["cases"]) :]:
            report["cases"].append(not_executed(case, type(run_error).__name__))
    finally:
        if budget_token is not None:
            _ACTIVE_PROVIDER_BUDGET.reset(budget_token)
        if original_completion is not None:
            litellm.acompletion = original_completion
            litellm.aembedding = original_embedding
        transport_stack.close()
        report["budget"] = budget.snapshot() if budget else None
        report["completed_at"] = datetime.now(UTC).isoformat()
        write_new_json(args.output / "run.json", report)
    return report


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name in ("run", "_worker"):
        run = commands.add_parser(name)
        run.add_argument("--inputs", type=Path, required=True)
        run.add_argument("--output", type=Path, required=True)
        run.add_argument("--artifact-root", type=Path, required=True)
        run.add_argument("--mode", choices=("software", "provider"), default="software")
        run.add_argument("--allow-paid-provider", action="store_true")
        run.add_argument("--rate-card", type=Path)
        run.add_argument("--budget", type=Path)
        if name == "run":
            run.add_argument("--development-inputs", type=Path)
            run.add_argument("--holdout-manifest", type=Path)
            run.add_argument("--send-declaration", type=Path)
        else:
            run.add_argument("--holdout-audit-sha256", help=argparse.SUPPRESS)
            run.add_argument("--send-declaration-sha256", help=argparse.SUPPRESS)
            run.add_argument("--rate-card-file-sha256", help=argparse.SUPPRESS)
            run.add_argument("--budget-file-sha256", help=argparse.SUPPRESS)
    score = commands.add_parser("score")
    score.add_argument("--inputs", type=Path, required=True)
    score.add_argument("--labels", type=Path, required=True)
    score.add_argument("--run", type=Path, required=True)
    score.add_argument("--output", type=Path, required=True)
    compare = commands.add_parser("compare")
    compare.add_argument("--inputs", type=Path, required=True)
    compare.add_argument("--labels", type=Path, required=True)
    compare.add_argument("--baseline-run", type=Path, required=True)
    compare.add_argument("--candidate-run", type=Path, required=True)
    compare.add_argument("--cohort-metadata", type=Path)
    compare.add_argument("--development-inputs", type=Path)
    compare.add_argument("--holdout-manifest", type=Path)
    compare.add_argument("--baseline-expert-review", type=Path)
    compare.add_argument("--candidate-expert-review", type=Path)
    compare.add_argument("--output", type=Path, required=True)
    review_packet = commands.add_parser("review-packet")
    review_packet.add_argument("--inputs", type=Path, required=True)
    review_packet.add_argument("--labels", type=Path, required=True)
    review_packet.add_argument("--run", type=Path, required=True)
    review_packet.add_argument("--output", type=Path, required=True)
    holdout = commands.add_parser("verify-holdout")
    holdout.add_argument("--development-inputs", type=Path, required=True)
    holdout.add_argument("--holdout-inputs", type=Path, required=True)
    holdout.add_argument("--holdout-manifest", type=Path)
    holdout.add_argument("--output", type=Path, required=True)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    worker_inputs = None
    holdout_audit_sha256 = None
    send_declaration = None
    try:
        if args.command == "score":
            # Import and read labels only in the separate, post-execution command.
            from windops_backend.operations.workflow_eval_contracts import load_label_bundle
            from windops_backend.operations.workflow_eval_scoring import (
                read_report_send_declaration,
                score_run,
            )

            inputs = load_input_bundle(args.inputs)
            labels = load_label_bundle(args.labels, inputs)
            report, _ = read_run_file(args.run)
            declaration = read_report_send_declaration(inputs, report, args.run)
            scored = score_run(inputs, labels, report, send_declaration=declaration)
            write_new_json(args.output, scored)
            print(f"Workflow evaluation score saved: {args.output}")
            return 0 if scored.get("passed") is True else 1
        if args.command == "compare":
            from windops_backend.operations.workflow_eval_compare import compare_workflow_files

            comparison = compare_workflow_files(
                args.inputs,
                args.labels,
                args.baseline_run,
                args.candidate_run,
                cohort_metadata_path=args.cohort_metadata,
                baseline_expert_review_path=args.baseline_expert_review,
                candidate_expert_review_path=args.candidate_expert_review,
                development_inputs_path=args.development_inputs,
                holdout_manifest_path=args.holdout_manifest,
            )
            write_new_json(args.output, comparison)
            print(f"Workflow evaluation comparison saved: {args.output}")
            return 0
        if args.command == "verify-holdout":
            from windops_backend.operations.workflow_eval_holdout import (
                PASS_STATUSES,
                audit_holdout_files,
            )

            audit = audit_holdout_files(
                args.development_inputs, args.holdout_inputs, args.holdout_manifest
            )
            write_new_json(args.output, audit)
            print(f"Workflow evaluation holdout audit saved: {args.output}")
            return 0 if audit["status"] in PASS_STATUSES else 1
        if args.command == "review-packet":
            from windops_backend.operations.workflow_eval_expert_review import prepare_expert_packet

            packet = prepare_expert_packet(args.inputs, args.labels, args.run)
            write_new_json(args.output, packet)
            print(f"Workflow evaluation expert packet saved: {args.output}")
            return 0
        if args.command == "_worker":
            worker_inputs = load_input_bundle(args.inputs)
            if args.holdout_audit_sha256 is not None or args.send_declaration_sha256 is not None:
                if (
                    args.mode != "provider"
                    or args.holdout_audit_sha256 is None
                    or args.send_declaration_sha256 is None
                ):
                    raise ValueError("provider holdout worker requires both frozen declarations")
                verify_frozen_provider_holdout_audit(
                    args.output / "holdout-audit.json",
                    worker_inputs,
                    args.holdout_audit_sha256,
                    require_target_sample_check=True,
                )
                send_declaration = load_send_declaration(
                    args.output / SEND_DECLARATION_FILENAME,
                    worker_inputs,
                    expected_sha256=args.send_declaration_sha256,
                )
                holdout_audit_sha256 = args.holdout_audit_sha256
            report = asyncio.run(
                run_cases(
                    args,
                    inputs=worker_inputs,
                    holdout_audit_sha256=holdout_audit_sha256,
                    send_declaration=send_declaration,
                )
            )
            return (
                0
                if not report.get("run_error_code")
                and all(row["status"] == "succeeded" for row in report["cases"])
                else 1
            )
        # Validate source-only inputs before creating the new evidence directory.
        source = load_input_bundle(args.inputs)
        if args.mode == "provider" and (
            not args.allow_paid_provider or args.rate_card is None or args.budget is None
        ):
            raise ValueError(
                "provider execution requires explicit consent, prices and finite limits"
            )
        holdout_audit = None
        if any(
            path is not None
            for path in (args.development_inputs, args.holdout_manifest, args.send_declaration)
        ):
            if (
                args.mode != "provider"
                or args.development_inputs is None
                or args.holdout_manifest is None
                or args.send_declaration is None
            ):
                raise ValueError(
                    "provider holdout runs require development, holdout and send declarations"
                )
            holdout_audit = require_provider_holdout_audit(
                args.development_inputs, source, args.holdout_manifest
            )
            send_declaration = load_send_declaration(args.send_declaration, source)
        cost_files = {
            name: _read_cost_file(path)
            for name, path in (("rate_card", args.rate_card), ("budget", args.budget))
            if path is not None
        }
        if args.mode == "provider":
            FrozenRateCard.model_validate(cost_files["rate_card"][1])
            limits = WorkflowBudgetLimits.model_validate(cost_files["budget"][1])
            parent_seconds = limits.max_total_seconds + CLEANUP_SECONDS * len(source.cases) + 150
        else:
            parent_seconds = (
                len(source.cases) * (MAX_CASE_SECONDS + 120 + AUDIT_SECONDS * 2 + CLEANUP_SECONDS)
                + 60
            )
        raw_input = read_bundle_bytes(args.inputs)
        if hashlib.sha256(raw_input).hexdigest() != source.input_bundle_sha256:
            raise ValueError("input changed while freezing the evaluation")
        args.output = args.output.resolve()
        args.output.mkdir(parents=True, exist_ok=False)
        frozen_input = args.output / "inputs.json"
        with frozen_input.open("xb") as stream:
            stream.write(raw_input)
        command = [
            sys.executable,
            "-m",
            "windops_backend.operations.workflow_eval",
            "_worker",
            "--inputs",
            str(frozen_input),
            "--output",
            str(args.output),
            "--artifact-root",
            str(args.artifact_root.resolve()),
            "--mode",
            args.mode,
        ]
        for option, (raw, _) in cost_files.items():
            frozen = args.output / f"{option}.json"
            with frozen.open("xb") as stream:
                stream.write(raw)
            flag = "--" + option.replace("_", "-")
            command.extend([flag, str(frozen)])
            if args.mode == "provider":
                command.extend([f"{flag}-file-sha256", hashlib.sha256(raw).hexdigest()])
        if args.allow_paid_provider:
            command.append("--allow-paid-provider")
        if holdout_audit is not None:
            audit_path = args.output / "holdout-audit.json"
            audit_text = write_new_json(audit_path, holdout_audit)
            holdout_audit_sha256 = hashlib.sha256(audit_text.encode("utf-8")).hexdigest()
            command.extend(["--holdout-audit-sha256", holdout_audit_sha256])
        if send_declaration is not None:
            with (args.output / SEND_DECLARATION_FILENAME).open("xb") as stream:
                stream.write(send_declaration.raw)
            command.extend(["--send-declaration-sha256", send_declaration.sha256])
        env = {**os.environ, "WINDOPS_WORKFLOW_EVAL_CHILD": "1"}
        # Provider SDK diagnostics may contain endpoints/headers. Do not persist
        # its raw stdout/stderr; the child writes bounded public evidence instead.
        worker_returncode = None
        parent_error = None
        try:
            # The current interpreter and worker module are fixed. Paths and
            # parsed flags are passed as separate arguments without a shell.
            completed = subprocess.run(  # nosec B603
                command,
                env=env,
                shell=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
                timeout=parent_seconds,
            )
        except subprocess.TimeoutExpired:
            parent_error = "child_deadline_exhausted"
            write_new_json(
                args.output / "parent-timeout.json",
                {
                    "status": "failed",
                    "error_code": parent_error,
                    "cleanup_status": "UNVERIFIED",
                    "qualification": "UNVERIFIED",
                },
            )
        except OSError:
            parent_error = "worker_launch_failed"
        else:
            worker_returncode = completed.returncode
        receipt = build_execution_receipt(
            source,
            args.mode,
            args.output / "run.json",
            worker_returncode=worker_returncode,
            parent_error=parent_error,
            holdout_audit_sha256=holdout_audit_sha256,
            send_declaration_sha256=send_declaration.sha256 if send_declaration else None,
        )
        if receipt["status"] == "worker_report_missing":
            if not (args.output / "failure.json").exists():
                write_new_json(
                    args.output / "failure.json",
                    {
                        "status": "failed",
                        "error_code": "worker_did_not_write_report",
                        "exit_code": worker_returncode,
                    },
                )
        write_new_json(args.output / "execution-receipt.json", receipt)
        print(f"Workflow evaluation evidence saved: {args.output}")
        return int(receipt["parent_exit_code"])
    except Exception as exc:
        if args.command == "_worker" and args.output.is_dir():
            if worker_inputs is not None and not (args.output / "run.json").exists():
                # Source-valid setup failures still retain the entire denominator.
                now = datetime.now(UTC).isoformat()
                provider_boundary = _provider_boundary(args.mode, holdout_audit_sha256)
                if (
                    args.mode == "provider"
                    and (
                        args.holdout_audit_sha256 is not None
                        or args.send_declaration_sha256 is not None
                    )
                    and not holdout_audit_sha256
                ):
                    provider_boundary["provider_evaluation_scope"] = "holdout_preflight_rejected"
                write_new_json(
                    args.output / "run.json",
                    {
                        "schema_version": "openvigil.workflow-eval-run.v1",
                        "mode": args.mode,
                        "input_bundle_sha256": worker_inputs.input_bundle_sha256,
                        **(
                            {"holdout_audit_sha256": holdout_audit_sha256}
                            if holdout_audit_sha256
                            else {}
                        ),
                        **(
                            {"send_declaration_sha256": send_declaration.sha256}
                            if send_declaration
                            else {}
                        ),
                        "started_at": now,
                        "completed_at": now,
                        "cases": [
                            not_executed(case, type(exc).__name__) for case in worker_inputs.cases
                        ],
                        "budget": None,
                        "setup_error_code": type(exc).__name__,
                        "boundary": {
                            "expert_acceptance": "UNVERIFIED",
                            "field_acceptance": "UNVERIFIED",
                            **provider_boundary,
                            **(
                                {"send_approval_authenticity": "UNVERIFIED"}
                                if send_declaration
                                else {}
                            ),
                        },
                    },
                )
            write_new_json(
                args.output / "failure.json",
                {
                    "status": "failed",
                    "error_code": type(exc).__name__,
                    "qualification": "UNVERIFIED",
                },
            )
        # Pydantic and provider errors can embed inputs or URLs; expose class only.
        print(
            f"Workflow evaluation failed ({type(exc).__name__}); no qualification granted.",
            file=sys.stderr,
        )
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

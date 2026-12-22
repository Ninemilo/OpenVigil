"""Post-run accounting for receipt-bound case costs and unresolved exposure."""

from __future__ import annotations

import math
import re
from dataclasses import dataclass
from decimal import Decimal, localcontext
from typing import Any

from windops_backend.operations.workflow_eval_budget import (
    CASE_ATTRIBUTION_SCHEMA,
    LEDGER_PRECISION,
    receipt_prefix_sha256,
)

_SAVED_MONEY = re.compile(r"[0-9]{1,40}(?:\.[0-9]{1,14})?")
_SHA256 = re.compile(r"[a-f0-9]{64}")


def _amount(value: Any) -> Decimal | None:
    return Decimal(value) if isinstance(value, str) and _SAVED_MONEY.fullmatch(value) else None


def settled_usage(receipt: dict[str, Any]) -> tuple[int, int] | None:
    usage = receipt.get("token_usage")
    kind = receipt.get("kind")
    latency: Any = receipt.get("latency_seconds")
    if (
        not isinstance(usage, dict)
        or kind not in {"completion", "embedding"}
        or not isinstance(receipt.get("response_model"), str)
        or not receipt["response_model"]
        or type(latency) not in (int, float)
        or not math.isfinite(latency)
        or latency < 0
    ):
        return None
    prompt = usage.get("prompt_tokens")
    output = usage.get("completion_tokens")
    total = usage.get("total_tokens")
    if (
        type(prompt) is int
        and type(output) is int
        and type(total) is int
        and 0 < prompt <= 2**63 - 1
        and 0 <= output <= 2**63 - 1
        and total == prompt + output <= 2**63 - 1
        and (kind != "embedding" or output == 0)
        and usage.get("source") == "provider_reported"
    ):
        return prompt, output
    return None


@dataclass
class _LedgerTotals:
    settled_requests: int = 0
    unknown_requests: int = 0
    pending_requests: int = 0
    breached_requests: int = 0
    prompt_tokens: int = 0
    output_tokens: int = 0
    reserved_output_tokens: int = 0
    known: Decimal = Decimal(0)
    reserved: Decimal = Decimal(0)
    observed_provider_timeout: bool = False

    def add(self, row: dict[str, Any]) -> None:
        reservation = _amount(row.get("reserved_cost"))
        output_limit = row.get("max_output_tokens")
        if (
            reservation is None
            or type(output_limit) is not int
            or output_limit < 0
            or not {"cost", "token_usage"} <= row.keys()
        ):
            raise ValueError("invalid receipt reservation")
        status = row.get("status")
        self.observed_provider_timeout |= (
            status == "unknown" and row.get("error_code") == "request_timeout"
        ) or (status in {"unknown", "budget_breach"} and row.get("timeout_expired") is True)
        if status in {"unknown", "reserved"}:
            if row.get("cost") is not None or row.get("token_usage") is not None:
                raise ValueError("unsettled receipt has a reported charge")
            self.unknown_requests += status == "unknown"
            self.pending_requests += status == "reserved"
            self.reserved += reservation
            self.reserved_output_tokens += output_limit
            return
        cost = _amount(row.get("cost"))
        usage = settled_usage(row)
        if status not in {"settled", "budget_breach"} or cost is None or usage is None:
            raise ValueError("invalid settled receipt")
        self.settled_requests += status == "settled"
        self.breached_requests += status == "budget_breach"
        self.prompt_tokens += usage[0]
        self.output_tokens += usage[1]
        self.known += cost

    def verify_snapshot(self, budget: dict[str, Any]) -> None:
        counters = {
            "unknown_requests": self.unknown_requests,
            "pending_requests": self.pending_requests,
            "known_prompt_tokens": self.prompt_tokens,
            "known_output_tokens": self.output_tokens,
            "reserved_output_tokens": self.reserved_output_tokens,
        }
        if any(
            type(budget.get(key)) is not int or budget[key] != total
            for key, total in counters.items()
        ):
            raise ValueError("receipt token or request counts do not reconcile")
        amounts = {
            "known_cost_subtotal": self.known,
            "reserved_cost": self.reserved,
            "cost_exposure": self.known + self.reserved,
        }
        if any(_amount(budget.get(key)) != total for key, total in amounts.items()):
            raise ValueError("receipt money does not reconcile")
        complete = self.unknown_requests == self.pending_requests == 0
        if (
            budget.get("cost_complete") is not complete
            or (complete and _amount(budget.get("total_cost")) != self.known)
            or (not complete and budget.get("total_cost") is not None)
            or budget.get("budget_breach") is not bool(self.breached_requests)
            or (
                (self.unknown_requests or self.breached_requests)
                and budget.get("halted") is not True
            )
        ):
            raise ValueError("receipt settlement status does not reconcile")

    def public_case(self, *, requests: int, executed: bool) -> dict[str, Any]:
        if not executed:
            status = "not_executed"
        elif not requests:
            status = "no_provider_requests"
        elif self.breached_requests:
            status = "budget_breach"
        elif self.unknown_requests or self.pending_requests:
            status = "incomplete_receipts"
        else:
            status = "settled_estimate"
        return {
            "status": status,
            "requests": requests,
            "settled_requests": self.settled_requests,
            "unknown_requests": self.unknown_requests,
            "pending_requests": self.pending_requests,
            "breached_requests": self.breached_requests,
            "observed_provider_timeout": self.observed_provider_timeout,
            "known_cost_subtotal": format(self.known, "f"),
            "reserved_cost": format(self.reserved, "f"),
            "cost_exposure": format(self.known + self.reserved, "f"),
            "total_cost": format(self.known, "f")
            if status in {"settled_estimate", "no_provider_requests"}
            else None,
        }


def _verified_case_costs(
    budget: dict[str, Any], cases: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    receipts = budget.get("receipts")
    rate_digest = budget.get("rate_card_sha256")
    if (
        budget.get("schema_version") != "openvigil.workflow-eval-budget.v1"
        or budget.get("cost_status") != "rate_card_estimate"
        or budget.get("billing_guarantee") is not False
        or not isinstance(rate_digest, str)
        or not _SHA256.fullmatch(rate_digest)
        or type(budget.get("halted")) is not bool
        or not isinstance(receipts, list)
        or type(budget.get("requests")) is not int
        or budget["requests"] != len(receipts)
        or len(receipts) > 10_000
    ):
        raise ValueError("invalid case receipt ledger")
    output = {}
    run_totals = _LedgerTotals()
    offset = 0
    for case in cases:
        executed = case["status"] != "not_executed"
        end = offset
        checkpoint = None
        if executed:
            checkpoint = case.get("budget_after_case")
            if not isinstance(checkpoint, dict):
                raise ValueError("missing case receipt checkpoint")
            checkpoint_end: Any = checkpoint.get("requests")
            if (
                checkpoint.get("case_attribution_schema_version") != CASE_ATTRIBUTION_SCHEMA
                or checkpoint.get("rate_card_sha256") != rate_digest
                or type(checkpoint_end) is not int
                or not offset <= checkpoint_end <= len(receipts)
            ):
                raise ValueError("case receipt checkpoint does not match final ledger")
            prefix = receipts[:checkpoint_end]
            if "receipt_prefix_sha256" in checkpoint:
                expected = checkpoint["receipt_prefix_sha256"]
                matches = "receipts" not in checkpoint and expected == receipt_prefix_sha256(prefix)
            else:
                matches = checkpoint.get("receipts") == prefix
            if not matches:
                raise ValueError("case receipt checkpoint does not match final ledger")
            end = checkpoint_end
        case_totals = _LedgerTotals()
        completion_requests = 0
        for index in range(offset, end):
            receipt = receipts[index]
            if (
                not isinstance(receipt, dict)
                or type(receipt.get("request_index")) is not int
                or receipt["request_index"] != index
                or receipt.get("case_id") != case["case_id"]
                or receipt.get("input_case_sha256") != case["input_sha256"]
                or receipt.get("kind") not in {"completion", "embedding"}
            ):
                raise ValueError("receipt is not bound to its frozen case")
            case_totals.add(receipt)
            run_totals.add(receipt)
            completion_requests += receipt["kind"] == "completion"
        if checkpoint is not None:
            run_totals.verify_snapshot(checkpoint)
            public_calls = case.get("provider_calls")
            if (
                not isinstance(public_calls, list)
                or completion_requests > len(public_calls)
                or (budget["halted"] is False and completion_requests != len(public_calls))
            ):
                raise ValueError("case completion receipts disagree with observations")
        output[case["case_id"]] = case_totals.public_case(requests=end - offset, executed=executed)
        offset = end
    if offset != len(receipts):
        raise ValueError("unattributed receipts in final ledger")
    run_totals.verify_snapshot(budget)
    return output


def audit_case_costs(
    budget: Any, mode: str, cases: list[dict[str, Any]]
) -> tuple[str, dict[str, dict[str, Any]]]:
    if mode == "software":
        return "not_applicable_software", {}
    if not isinstance(budget, dict):
        return "unavailable_budget", {}
    if "case_attribution_schema_version" not in budget:
        receipts = budget.get("receipts")
        if any(
            isinstance(checkpoint, dict) and "case_attribution_schema_version" in checkpoint
            for checkpoint in (case.get("budget_after_case") for case in cases)
        ) or (
            isinstance(receipts, list)
            and any(
                isinstance(row, dict) and ("case_id" in row or "input_case_sha256" in row)
                for row in receipts
            )
        ):
            return "invalid_receipt_attribution", {}
        return "unavailable_legacy_receipts", {}
    if budget["case_attribution_schema_version"] != CASE_ATTRIBUTION_SCHEMA:
        return "invalid_receipt_attribution", {}
    try:
        with localcontext(prec=LEDGER_PRECISION):
            return "verified_receipt_attribution", _verified_case_costs(budget, cases)
    except (ValueError, TypeError, OverflowError):
        return "invalid_receipt_attribution", {}

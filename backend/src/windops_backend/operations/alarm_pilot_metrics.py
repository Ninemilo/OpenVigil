"""Compute mission, expert agreement and shift-level metrics from immutable pilot snapshots."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from windops_backend.operations.alarm_pilot_contracts import (
    MissionOrder,
    PilotSnapshot,
    ReceiptEvidence,
    Shift,
)
from windops_backend.operations.load_contracts import nearest_rank


def _handling_item(event_id: str, receipt: ReceiptEvidence, *, grouped: bool) -> bool:
    if receipt.alarm_id is None:
        return False
    if not grouped:
        return True
    if receipt.group_primary_event_id is not None:
        return receipt.group_primary_event_id == event_id
    return receipt.group_reason != "late_unassigned"


def _confirmation_summary(receipts: Iterable[ReceiptEvidence]) -> dict[str, Any]:
    outcomes: Counter[str] = Counter()
    durations: list[float] = []
    for receipt in receipts:
        outcomes[receipt.acknowledgement] += 1
        if receipt.first_acknowledged_at is not None:
            durations.append((receipt.first_acknowledged_at - receipt.observed_at).total_seconds())
    return {
        "observations": outcomes.total(),
        "confirmed": outcomes["confirmed"],
        "after_cutoff": outcomes["after_cutoff"],
        "missing": outcomes["missing"],
        "invalid": outcomes["invalid"],
        "p50_seconds": nearest_rank(durations, 0.5) if durations else None,
        "p95_seconds": nearest_rank(durations, 0.95) if durations else None,
    }


def _same_episode_pairs[K](counts: Counter[K]) -> int:
    return sum(count * (count - 1) // 2 for count in counts.values())


def _expert_pair_agreement(snapshot: PilotSnapshot, *, grouped: bool) -> dict[str, int] | None:
    if not snapshot.cohort.expert_episodes:
        return None
    candidate: Counter[str] = Counter()
    expert: Counter[str] = Counter()
    overlap: Counter[tuple[str, str]] = Counter()
    eligible = 0
    for event_id, receipt in snapshot.receipts.items():
        if receipt.alarm_id is None:
            continue
        eligible += 1
        if (label := snapshot.cohort.expert_episodes.get(event_id)) is None:
            continue
        predicted = (receipt.group_primary_event_id if grouped else None) or event_id
        candidate[predicted] += 1
        expert[label] += 1
        overlap[(predicted, label)] += 1
    correct_merges = _same_episode_pairs(overlap)
    return {
        "eligible_alarm_members": eligible,
        "expert_labeled_alarm_members": expert.total(),
        "expert_labeled_without_alarm": len(snapshot.cohort.expert_episodes) - expert.total(),
        "candidate_merged_pairs": _same_episode_pairs(candidate),
        "expert_same_episode_pairs": _same_episode_pairs(expert),
        "false_merge_pairs": _same_episode_pairs(candidate) - correct_merges,
        "missed_merge_pairs": _same_episode_pairs(expert) - correct_merges,
    }


def _ordered_mission_events(
    snapshot: PilotSnapshot, event_ids: Iterable[str]
) -> tuple[list[str], MissionOrder]:
    selected = tuple(event_ids)
    have_created_times = all(
        snapshot.receipts[event_id].mission_created_at is not None for event_id in selected
    )
    order: MissionOrder = "mission_created_at" if have_created_times else "source_observed_at"

    def first_mission_key(event_id: str) -> tuple[datetime, str]:
        receipt = snapshot.receipts[event_id]
        stamp = receipt.mission_created_at if have_created_times else None
        return stamp or receipt.observed_at, event_id

    return sorted(selected, key=first_mission_key), order


def _duplicate_events(
    snapshot: PilotSnapshot, candidate: PilotSnapshot
) -> tuple[set[str], MissionOrder]:
    primary_by_event = {
        event_id: primary
        for event_id, receipt in snapshot.receipts.items()
        if receipt.mission_id is not None
        and (primary := candidate.receipts[event_id].group_primary_event_id) is not None
    }
    ordered, order = _ordered_mission_events(snapshot, primary_by_event)
    seen: set[str] = set()
    duplicates: set[str] = set()
    for event_id in ordered:
        primary = primary_by_event[event_id]
        if primary in seen:
            duplicates.add(event_id)
        seen.add(primary)
    return duplicates, order


@dataclass(frozen=True, slots=True)
class ExpertMissions:
    labeled: frozenset[str]
    duplicates: frozenset[str]
    order: MissionOrder

    def summarize(self, events: set[str], missions: int) -> dict[str, Any]:
        labeled = len(events & self.labeled)
        duplicates = len(events & self.duplicates)
        return {
            "observed_missions": missions,
            "expert_labeled_missions": labeled,
            "unlabeled_missions": missions - labeled,
            "duplicate_missions": duplicates,
            "duplicate_mission_rate": duplicates / labeled if labeled else None,
            "first_mission_order": self.order,
        }


def _expert_missions(snapshot: PilotSnapshot) -> ExpertMissions | None:
    labels = snapshot.cohort.expert_episodes
    if not labels:
        return None
    labeled = frozenset(
        event_id
        for event_id, receipt in snapshot.receipts.items()
        if receipt.mission_id is not None and event_id in labels
    )
    ordered, order = _ordered_mission_events(snapshot, labeled)
    seen: set[str] = set()
    duplicates: set[str] = set()
    for event_id in ordered:
        episode = labels[event_id]
        if episode in seen:
            duplicates.add(event_id)
        seen.add(episode)
    return ExpertMissions(labeled, frozenset(duplicates), order)


def _shift_report(
    snapshot: PilotSnapshot,
    duplicates: tuple[set[str], MissionOrder],
    expert: ExpertMissions | None,
    shift: Shift,
) -> dict[str, Any]:
    duplicate_events, duplicate_order = duplicates
    selected = {
        event_id: receipt
        for event_id, receipt in snapshot.receipts.items()
        if shift.start <= receipt.observed_at < shift.end
    }
    observed = [
        receipt
        for event_id, receipt in selected.items()
        if _handling_item(event_id, receipt, grouped=snapshot.mode == "grouped")
    ]
    missions = sum(receipt.mission_id is not None for receipt in selected.values())
    duplicate_count = len(selected.keys() & duplicate_events)
    new_groups = sum(
        receipt.group_primary_event_id == event_id for event_id, receipt in selected.items()
    )
    shadow_items = (
        sum(
            _handling_item(event_id, receipt, grouped=True)
            for event_id, receipt in selected.items()
        )
        if snapshot.mode == "shadow"
        else None
    )
    return {
        "source_receipts": len(selected),
        "quarantined_source_receipts": sum(
            receipt.disposition == "quarantined" for receipt in selected.values()
        ),
        "raw_alarms": sum(receipt.alarm_id is not None for receipt in selected.values()),
        "unassigned_late_alarms": sum(
            receipt.group_reason == "late_unassigned" for receipt in selected.values()
        ),
        "observed_new_handling_items": len(observed),
        "observed_new_groups": new_groups if snapshot.mode == "grouped" else 0,
        "shadow_projected_new_groups": new_groups if snapshot.mode == "shadow" else None,
        "shadow_projected_new_handling_items": shadow_items,
        "observed_missions": missions,
        "shadow_projected_new_missions": shadow_items,
        "candidate_rule_duplicate_missions": duplicate_count,
        "candidate_rule_duplicate_mission_rate": duplicate_count / missions if missions else None,
        "candidate_rule_first_mission_order": duplicate_order,
        "expert_mission_duplicates": expert.summarize(set(selected), missions) if expert else None,
        "observed_first_confirmation": _confirmation_summary(observed),
    }

"""Strict cohort, archive, receipt and review contracts for alarm pilot evidence."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

Mode = Literal["off", "shadow", "grouped"]
MissionOrder = Literal["mission_created_at", "source_observed_at"]
AckState = Literal["confirmed", "after_cutoff", "missing", "invalid"]
GroupReason = Literal[
    "new_group",
    "within_window",
    "late_within_window",
    "closed_group_evidence",
    "late_unassigned",
    "unit_mismatch",
]
Token = Annotated[str, Field(min_length=1, max_length=128)]
Hash = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
MAX_COHORT = 10_000


class PilotDocument(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


def _parse_pilot_document[T: PilotDocument](document_type: type[T], raw: bytes) -> T:
    def unique_fields(pairs: list[tuple[str, object]]) -> dict[str, object]:
        fields: dict[str, object] = {}
        for name, value in pairs:
            if name in fields:
                raise ValueError("duplicate alarm pilot JSON field")
            fields[name] = value
        return fields

    # Preserve Pydantic's JSON validation for the original bytes after checking key uniqueness.
    try:
        json.loads(raw, object_pairs_hook=unique_fields)
    except RecursionError as exc:
        raise ValueError("alarm pilot JSON is too deeply nested") from exc
    return document_type.model_validate_json(raw)


class Shift(PilotDocument):
    name: Token
    start: AwareDatetime
    end: AwareDatetime


class Cohort(PilotDocument):
    schema_version: Literal[1]
    turbine_id: Token
    source_event_ids: tuple[Token, ...] = Field(min_length=1, max_length=MAX_COHORT)
    as_of: AwareDatetime
    shifts: tuple[Shift, ...] = Field(min_length=1, max_length=100)
    expert_episodes: dict[Token, Token] = Field(default_factory=dict, max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_cohort(self) -> Cohort:
        source_ids = set(self.source_event_ids)
        if len(source_ids) != len(self.source_event_ids):
            raise ValueError("source event IDs must be unique")
        if not self.expert_episodes.keys() <= source_ids:
            raise ValueError("expert labels must refer to source events in the cohort")
        if len({shift.name for shift in self.shifts}) != len(self.shifts):
            raise ValueError("shift names must be unique")
        previous_end: datetime | None = None
        for shift in self.shifts:
            if shift.start >= shift.end or shift.end > self.as_of:
                raise ValueError("shifts must have positive duration and end by the cutoff")
            if previous_end is not None and shift.start < previous_end:
                raise ValueError("shifts must be ordered and must not overlap")
            previous_end = shift.end
        return self


class FrozenRuleIdentity(PilotDocument):
    version: Token
    unit: Token
    sha256: Hash


class ReceiptEvidence(PilotDocument):
    payload_sha256: Hash
    observed_at: AwareDatetime
    received_at: AwareDatetime | None = None
    disposition: Literal["accepted", "quarantined"]
    alarm_id: Token | None = None
    mission_id: Token | None = None
    mission_created_at: AwareDatetime | None = None
    group_primary_event_id: Token | None = None
    group_reason: GroupReason | None = None
    frozen_rule: FrozenRuleIdentity | None = None
    acknowledgement: AckState = "missing"
    first_acknowledged_at: AwareDatetime | None = None
    acknowledgement_recorded_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_evidence(self) -> ReceiptEvidence:
        if (self.acknowledgement == "confirmed") != (self.first_acknowledged_at is not None):
            raise ValueError("only confirmed evidence has an acknowledgement timestamp")
        if self.acknowledgement_recorded_at is not None and self.acknowledgement != "confirmed":
            raise ValueError("only confirmed evidence includes the audit recording timestamp")
        if self.mission_created_at is not None and self.mission_id is None:
            raise ValueError("a Mission creation timestamp requires a Mission")
        if self.alarm_id is None and (
            self.mission_id is not None
            or self.group_reason is not None
            or self.group_primary_event_id is not None
            or self.acknowledgement != "missing"
        ):
            raise ValueError("handling evidence requires an original alarm")
        if self.disposition == "quarantined" and self.alarm_id is not None:
            raise ValueError("quarantined receipts cannot have an alarm")
        belongs = self.group_reason in {
            "new_group",
            "within_window",
            "late_within_window",
            "closed_group_evidence",
        }
        if belongs != (self.group_primary_event_id is not None):
            raise ValueError("group membership and decision must agree")
        if self.frozen_rule is not None and self.group_reason is None:
            raise ValueError("frozen rule evidence requires a persisted grouping decision")
        return self


class PilotSnapshot(PilotDocument):
    cohort: Cohort
    mode: Mode
    receipts: dict[Token, ReceiptEvidence] = Field(max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_snapshot(self) -> PilotSnapshot:
        if self.receipts.keys() != set(self.cohort.source_event_ids):
            raise ValueError("archive must contain the complete source cohort")
        missions = [receipt.mission_id for receipt in self.receipts.values() if receipt.mission_id]
        if len(set(missions)) != len(missions):
            raise ValueError("a Mission must have only one original alarm")
        for event_id, receipt in self.receipts.items():
            if receipt.received_at is not None and receipt.received_at > self.cohort.as_of:
                raise ValueError("source receipt timestamp follows the snapshot cutoff")
            if (
                receipt.mission_created_at is not None
                and receipt.mission_created_at > self.cohort.as_of
            ):
                raise ValueError("Mission creation timestamp follows the snapshot cutoff")
            if (acknowledged := receipt.first_acknowledged_at) is not None and not (
                max(receipt.observed_at, receipt.received_at or receipt.observed_at)
                <= acknowledged
                <= (receipt.acknowledgement_recorded_at or self.cohort.as_of)
                <= self.cohort.as_of
            ):
                raise ValueError("confirmation timestamp is outside the valid interval")
            if self.mode == "off" and receipt.group_reason is not None:
                raise ValueError("an off snapshot cannot contain grouping decisions")
            if self.mode != "off" and receipt.alarm_id is not None and receipt.group_reason is None:
                raise ValueError("an enabled snapshot must record each alarm grouping decision")
            if (primary_id := receipt.group_primary_event_id) is not None:
                primary = self.receipts.get(primary_id)
                if primary is None or primary.group_primary_event_id != primary_id:
                    raise ValueError(f"group primary for {event_id} must be present in the cohort")
                if primary.frozen_rule != receipt.frozen_rule:
                    raise ValueError(
                        "group members must share their primary's frozen rule identity"
                    )
        return self


class PendingState(PilotDocument):
    mode: Mode
    archive_sha256: Hash
    standalone_alarm_ids: tuple[Token, ...] = Field(max_length=MAX_COHORT)
    group_ids: tuple[Token, ...] = Field(max_length=MAX_COHORT)
    shadow_group_ids: tuple[Token, ...] | None = Field(default=None, max_length=MAX_COHORT)

    @model_validator(mode="after")
    def validate_state(self) -> PendingState:
        if self.mode != "grouped" and self.group_ids:
            raise ValueError("only grouped mode has actual pending groups")
        if (self.mode == "shadow") != (self.shadow_group_ids is not None):
            raise ValueError("only shadow mode must disclose projected pending groups")
        for identifiers in (self.standalone_alarm_ids, self.group_ids, self.shadow_group_ids or ()):
            if len(identifiers) != len(set(identifiers)):
                raise ValueError("pending item IDs must be unique")
        return self

    def counts(self) -> dict[str, int | str | None]:
        return {
            "archive_sha256": self.archive_sha256,
            "observed_pending_standalone_alarms": len(self.standalone_alarm_ids),
            "observed_pending_groups": len(self.group_ids),
            "shadow_projected_pending_groups": (
                len(self.shadow_group_ids) if self.shadow_group_ids is not None else None
            ),
        }


class ShiftEndCapture(PilotDocument):
    name: Token
    archive_as_of: AwareDatetime
    baseline: PendingState
    candidate: PendingState


class ReviewedWorkload(PilotDocument):
    schema_version: Literal[2]
    turbine_id: Token
    source_cohort_sha256: Hash
    snapshot_sha256: dict[Mode, Hash] = Field(min_length=2, max_length=2)
    shifts: tuple[ShiftEndCapture, ...] = Field(min_length=1, max_length=100)

    @model_validator(mode="before")
    @classmethod
    def reject_unbound_capture(cls, data: Any) -> Any:
        if isinstance(data, dict) and data.get("schema_version") == 1:
            raise ValueError("reviewed shift workload v1 is unbound to paired snapshots")
        return data

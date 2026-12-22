from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

MAIN_BEARING_VARIABLE = "main_bearing_vibration_rms"
MAIN_BEARING_COMPONENT = "main_bearing"
MAIN_BEARING_FAULT = "vibration_rms_high"


class AlarmGroupingRule(BaseModel):
    """Server-owned, versioned opt-in for one main-bearing telemetry stream family."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    wind_farm_id: str = Field(min_length=1, max_length=36)
    mode: Literal["shadow", "grouped"]
    version: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")
    unit: str = Field(min_length=1, max_length=24)
    adjacent_gap_seconds: int = Field(ge=1, le=86_400)
    maximum_span_seconds: int = Field(ge=1, le=86_400)
    critical_at: float | None = Field(default=None, ge=4.5, allow_inf_nan=False)
    recovery_below: float | None = Field(default=None, le=4.5, allow_inf_nan=False)
    recovery_sources: tuple[str, ...] = Field(default=(), max_length=100)

    @model_validator(mode="after")
    def validate_windows_and_recovery(self) -> "AlarmGroupingRule":
        if self.maximum_span_seconds < self.adjacent_gap_seconds:
            raise ValueError("alarm grouping maximum span must cover the adjacent gap")
        if (self.recovery_below is not None) != bool(self.recovery_sources):
            raise ValueError("alarm recovery needs a threshold and explicit trusted sources")
        if any(not item.strip() or len(item) > 96 for item in self.recovery_sources):
            raise ValueError("alarm recovery source IDs must be non-empty known ingest IDs")
        if len(set(self.recovery_sources)) != len(self.recovery_sources):
            raise ValueError("alarm recovery source IDs must be distinct")
        return self

"""Safe, versioned evidence for the settings used by a workflow evaluation."""

from __future__ import annotations

import hashlib
import json
import math
from typing import Annotated, Any, Literal, Self

from pydantic import Field, ValidationError, model_validator

from windops_backend.agents.embeddings import (
    EMBEDDING_DIMENSIONS,
    DeterministicTestEmbeddingProvider,
)
from windops_backend.agents.reasoning_contracts import AlternativeBundle, ReviewBundle
from windops_backend.agents.reasoning_schema import PUBLIC_REASONING_SYSTEM_PROMPT
from windops_backend.config import Settings
from windops_backend.operations.workflow_eval_contracts import (
    EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
    Sha256,
    SourceRecord,
    canonical_sha256,
)
from windops_backend.schemas import PublicDiagnosis

Mode = Literal["software", "provider"]
_Confidence = Annotated[float, Field(strict=True, ge=0, le=1)]
_Timeout = Annotated[int, Field(strict=True, ge=1, le=120)]
_Retries = Annotated[int, Field(strict=True, ge=0, le=5)]


class _PublicContracts(SourceRecord):
    system_prompt_sha256: Sha256
    diagnosis_base_schema_sha256: Sha256
    alternatives_base_schema_sha256: Sha256
    review_base_schema_sha256: Sha256


class _ProviderReasoning(SourceRecord):
    model_sha256: Sha256
    diagnosis_minimum_confidence: _Confidence
    max_output_tokens: int = Field(strict=True, ge=1, le=32_768)
    timeout_seconds: _Timeout
    review_timeout_seconds: _Timeout | None
    max_retries: Literal[0]
    enable_thinking: bool | None
    contracts: _PublicContracts


class _EmbeddingSettings(SourceRecord):
    configured_dimensions: Literal[1536] | None
    batch_size: int = Field(strict=True, ge=1, le=128)
    timeout_seconds: _Timeout
    application_max_retries: _Retries
    sdk_max_retries: Literal[0] | None


class _EffectiveSettings(SourceRecord):
    mode: Mode
    reasoning_adapter: Literal["deterministic", "litellm"]
    embedding_adapter: Literal["deterministic_test", "litellm"]
    embedding_model_sha256: Sha256
    expected_embedding_dimensions: Literal[1536]
    scoring_diagnosis_minimum_confidence: _Confidence
    provider_reasoning: _ProviderReasoning | None
    embedding_request_options: _EmbeddingSettings

    @model_validator(mode="after")
    def verify_mode(self) -> Self:
        provider = self.mode == "provider"
        if (
            provider != (self.reasoning_adapter == "litellm")
            or provider != (self.embedding_adapter == "litellm")
            or provider != (self.provider_reasoning is not None)
            or provider != (self.embedding_request_options.sdk_max_retries is not None)
            or (not provider and self.embedding_request_options.configured_dimensions is not None)
        ):
            raise ValueError("settings adapters do not match execution mode")
        return self


class _ConfiguredReference(SourceRecord):
    status: Literal["explicit_process_value", "missing", "invalid"]
    minimum_diagnosis_confidence: _Confidence | None

    @model_validator(mode="after")
    def verify_availability(self) -> Self:
        if (self.status == "explicit_process_value") != (
            self.minimum_diagnosis_confidence is not None
        ):
            raise ValueError("configured reference value does not match its status")
        return self


class _SettingsEvidence(SourceRecord):
    schema_version: Literal["openvigil.workflow-eval-settings.v1"]
    effective: _EffectiveSettings
    effective_sha256: Sha256
    configured_reference: _ConfiguredReference
    reference_relation: Literal[
        "equal", "evaluator_below_reference", "evaluator_above_reference", "unavailable"
    ]
    measured_production_equivalence: Literal["UNVERIFIED"]

    @model_validator(mode="after")
    def verify_digest_and_relation(self) -> Self:
        if self.effective_sha256 != canonical_sha256(
            self.effective
        ) or self.reference_relation != _relation(
            self.effective.scoring_diagnosis_minimum_confidence,
            self.configured_reference.minimum_diagnosis_confidence,
        ):
            raise ValueError("settings digest or configured threshold relation mismatch")
        return self


def _relation(
    evaluator: float, reference: float | None
) -> Literal["equal", "evaluator_below_reference", "evaluator_above_reference", "unavailable"]:
    if reference is None:
        return "unavailable"
    if evaluator == reference:
        return "equal"
    return "evaluator_below_reference" if evaluator < reference else "evaluator_above_reference"


def _reference(value: str | None) -> _ConfiguredReference:
    if value is None:
        return _ConfiguredReference(status="missing", minimum_diagnosis_confidence=None)
    try:
        parsed = float(value)
    except ValueError:
        parsed = math.nan
    if not math.isfinite(parsed) or not 0 <= parsed <= 1:
        return _ConfiguredReference(status="invalid", minimum_diagnosis_confidence=None)
    return _ConfiguredReference(
        status="explicit_process_value", minimum_diagnosis_confidence=parsed
    )


def _text_sha256(data: str) -> str:
    return hashlib.sha256(data.encode("utf-8")).hexdigest()


def _schema_sha256(data: dict[str, Any]) -> str:
    return _text_sha256(json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


def freeze_workflow_settings(
    settings: Settings, mode: Mode, configured_reference: str | None
) -> dict[str, Any]:
    reference = _reference(configured_reference)
    provider_reasoning = None
    embedding_model = DeterministicTestEmbeddingProvider.model_name
    if mode == "provider":
        model, _endpoint, _credential = settings.reasoning_connection()
        if settings.litellm_max_output_tokens is None or settings.litellm_max_retries != 0:
            raise ValueError("evaluation provider settings require bounded tokens and zero retries")
        provider_reasoning = _ProviderReasoning(
            model_sha256=_text_sha256(model),
            diagnosis_minimum_confidence=settings.litellm_minimum_diagnosis_confidence,
            max_output_tokens=settings.litellm_max_output_tokens,
            timeout_seconds=settings.litellm_timeout_seconds,
            review_timeout_seconds=settings.litellm_review_timeout_seconds,
            max_retries=0,
            enable_thinking=settings.siliconflow_enable_thinking
            if settings.llm_provider == "siliconflow"
            else None,
            contracts=_PublicContracts(
                system_prompt_sha256=_text_sha256(PUBLIC_REASONING_SYSTEM_PROMPT),
                diagnosis_base_schema_sha256=_schema_sha256(PublicDiagnosis.model_json_schema()),
                alternatives_base_schema_sha256=_schema_sha256(
                    AlternativeBundle.model_json_schema()
                ),
                review_base_schema_sha256=_schema_sha256(ReviewBundle.model_json_schema()),
            ),
        )
        embedding_model = settings.embedding_model
    effective = _EffectiveSettings.model_validate(
        {
            "mode": mode,
            "reasoning_adapter": settings.agent_mode,
            "embedding_adapter": "litellm" if mode == "provider" else "deterministic_test",
            "embedding_model_sha256": _text_sha256(embedding_model),
            "expected_embedding_dimensions": EMBEDDING_DIMENSIONS,
            "scoring_diagnosis_minimum_confidence": EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE,
            "provider_reasoning": provider_reasoning,
            "embedding_request_options": {
                "configured_dimensions": settings.embedding_dimensions
                if mode == "provider"
                else None,
                "batch_size": settings.embedding_batch_size,
                "timeout_seconds": settings.embedding_timeout_seconds,
                "application_max_retries": settings.embedding_max_retries,
                "sdk_max_retries": 0 if mode == "provider" else None,
            },
        }
    )
    return _SettingsEvidence(
        schema_version="openvigil.workflow-eval-settings.v1",
        effective=effective,
        effective_sha256=canonical_sha256(effective),
        configured_reference=reference,
        reference_relation=_relation(
            EVALUATION_DIAGNOSIS_MINIMUM_CONFIDENCE, reference.minimum_diagnosis_confidence
        ),
        measured_production_equivalence="UNVERIFIED",
    ).model_dump(mode="json")


def read_report_settings(report: dict[str, Any]) -> dict[str, Any] | None:
    if "settings_evidence" not in report:
        return None
    try:
        evidence = _SettingsEvidence.model_validate(report["settings_evidence"], strict=True)
    except ValidationError:
        raise ValueError("invalid workflow settings evidence") from None
    if evidence.effective.mode != report.get("mode"):
        raise ValueError("workflow settings evidence mode mismatch")
    return evidence.model_dump(mode="json")


def compare_report_settings(
    baseline: dict[str, Any] | None, candidate: dict[str, Any] | None
) -> dict[str, Any]:
    changed = None
    reference_differs = None
    status = "settings_evidence_missing"
    if baseline is not None and candidate is not None:
        effective_baseline, effective_candidate = baseline["effective"], candidate["effective"]
        changed = [
            name for name, value in effective_baseline.items() if value != effective_candidate[name]
        ]
        status = "effective_settings_differ" if changed else "same_effective_settings"
        reference_differs = baseline["configured_reference"] != candidate["configured_reference"]
    return {
        "status": status,
        "baseline": baseline,
        "candidate": candidate,
        "changed_effective_fields": changed,
        "configured_reference_differs": reference_differs,
    }

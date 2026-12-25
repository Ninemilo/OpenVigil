"""Document batch contracts and validation of private inputs, upload grants and parse results."""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal, Self
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from pydantic import BaseModel, ConfigDict, Field, model_validator

MIB = 1024 * 1024
_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}\Z")
_SHA = re.compile(r"[a-f0-9]{64}\Z")
_RUN = re.compile(r"[a-f0-9]{32}\Z")
StageName = Literal["source", "presign", "upload", "ingest", "poll"]
STAGES: tuple[StageName, ...] = ("source", "presign", "upload", "ingest", "poll")
StageOutcome = Literal["not_run", "success", "failure", "timeout", "cancelled", "unknown"]
DocumentOutcome = Literal["not_run", "indexed", "failed", "cancelled", "submission_unknown"]


def new_document_id(run_id: str) -> str:
    if not _RUN.fullmatch(run_id):
        raise ValueError("invalid document run identity")
    return f"load-{run_id[:12]}-{uuid4().hex[:16]}"


@dataclass(frozen=True)
class DocumentInput:
    document_id: str
    user_id: str
    path: Path = field(repr=False)
    artifact_sha256: str
    size_bytes: int
    tenant_id: str = field(repr=False)
    wind_farm_id: str = field(repr=False)
    turbine_id: str = field(repr=False)
    parser: Literal["native", "docling"] = "docling"
    document_version: str = "1"
    data_scope: Literal["knowledge"] = "knowledge"

    def __post_init__(self) -> None:
        for value, maximum in (
            (self.document_id, 64),
            (self.user_id, 64),
            (self.tenant_id, 64),
            (self.wind_farm_id, 36),
            (self.turbine_id, 32),
            (self.document_version, 32),
        ):
            if not isinstance(value, str) or len(value) > maximum or not _ID.fullmatch(value):
                raise ValueError("invalid document identity")
        if not isinstance(self.path, Path) or not self.path.is_absolute():
            raise ValueError("an absolute workspace PDF path is required")
        if not _SHA.fullmatch(self.artifact_sha256):
            raise ValueError("invalid PDF SHA256")
        if type(self.size_bytes) is not int or not 0 < self.size_bytes <= 50 * MIB:
            raise ValueError("invalid PDF byte size")
        if self.parser not in {"native", "docling"} or self.data_scope != "knowledge":
            raise ValueError("unsupported document parser or scope")


class DocumentBatchLimits(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True, allow_inf_nan=False)
    concurrency: int = Field(default=2, ge=1, le=8)
    maximum_documents: int = Field(default=32, ge=1, le=32)
    maximum_http_requests: int = Field(default=2000, ge=1, le=20_000)
    maximum_total_seconds: float = Field(default=900.0, gt=0, le=900)
    request_timeout_seconds: float = Field(default=30.0, gt=0, le=30)
    poll_interval_seconds: float = Field(default=1.0, ge=0.01, le=30)
    maximum_polls_per_document: int = Field(default=120, ge=1, le=1000)
    maximum_document_bytes: int = Field(default=50 * MIB, ge=1, le=50 * MIB)
    maximum_total_upload_bytes: int = Field(default=100 * MIB, ge=1, le=1600 * MIB)
    maximum_response_bytes: int = Field(default=MIB, ge=1, le=24 * MIB)
    maximum_total_response_bytes: int = Field(default=64 * MIB, ge=1, le=256 * MIB)

    @model_validator(mode="after")
    def consistent(self) -> Self:
        if self.request_timeout_seconds > self.maximum_total_seconds:
            raise ValueError("request timeout exceeds batch deadline")
        return self


@dataclass
class DocumentStageSample:
    stage: StageName
    outcome: StageOutcome = "not_run"
    started_monotonic: float | None = None
    finished_monotonic: float | None = None
    error_code: str | None = None


@dataclass
class DocumentHttpSample:
    sequence: int
    document_id: str
    user_id: str
    stage: StageName
    outcome: StageOutcome = "not_run"
    started_monotonic: float | None = None
    finished_monotonic: float | None = None
    http_status: int | None = None
    request_bytes: int | None = None
    response_bytes: int | None = None
    error_code: str | None = None


@dataclass
class DocumentResult:
    document_id: str
    user_id: str
    parser: str
    artifact_sha256: str
    size_bytes: int
    stages: tuple[DocumentStageSample, ...]
    outcome: DocumentOutcome = "not_run"
    accepted: bool | None = False
    ingestion_status: str | None = None
    error_code: str | None = None


@dataclass(frozen=True)
class DocumentBatchResult:
    run_id: str
    documents: tuple[DocumentResult, ...]
    http_samples: tuple[DocumentHttpSample, ...]
    elapsed_seconds: float
    completed: bool
    cleanup_passed: bool
    stop_reason: str | None
    total_upload_bytes: int
    total_response_bytes: int
    max_observed_inflight: int


class _Failure(Exception):
    def __init__(self, code: str, outcome: StageOutcome = "failure") -> None:
        self.code, self.outcome = code, outcome
        super().__init__(code)


def _workspace_file(path: Path, root: Path) -> None:
    if not root.is_absolute() or not path.is_relative_to(root):
        raise _Failure("source_outside_workspace")
    for candidate in (root, *path.relative_to(root).parents):
        resolved = candidate if candidate.is_absolute() else root / candidate
        if resolved.is_symlink() or resolved.is_junction():
            raise _Failure("source_link_forbidden")
    if path.is_symlink() or path.is_junction() or not path.is_file():
        raise _Failure("source_invalid")
    if not path.resolve().is_relative_to(root.resolve()):
        raise _Failure("source_outside_workspace")


def _verify_source(item: DocumentInput, root: Path) -> None:
    _workspace_file(item.path, root)
    digest, count = hashlib.sha256(), 0
    with item.path.open("rb") as stream:
        first = stream.read(5)
        if first != b"%PDF-":
            raise _Failure("source_not_pdf")
        digest.update(first)
        count += len(first)
        while block := stream.read(64 * 1024):
            count += len(block)
            if count > item.size_bytes:
                raise _Failure("source_size_mismatch")
            digest.update(block)
    if count != item.size_bytes:
        raise _Failure("source_size_mismatch")
    if digest.hexdigest() != item.artifact_sha256:
        raise _Failure("source_sha_mismatch")


def _timestamp(value: object) -> datetime:
    if not isinstance(value, str) or len(value) > 64:
        raise _Failure("invalid_timestamp")
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise _Failure("invalid_timestamp") from None
    if result.utcoffset() is None:
        raise _Failure("invalid_timestamp")
    return result.astimezone(UTC)


def _grant(value: object, item: DocumentInput, origin: str, bucket: str) -> tuple[str, str]:
    try:
        if not isinstance(value, dict) or value.get("document_id") != item.document_id:
            raise ValueError
        upload, artifact = value.get("upload_url"), value.get("artifact_uri")
        if not isinstance(upload, str) or not isinstance(artifact, str) or len(upload) > 8192:
            raise ValueError
        url, uri = urlsplit(upload), urlsplit(artifact)
        base = urlsplit(origin)
        path = f"/documents/{item.document_id}/"
        if (
            (url.scheme, url.netloc) != (base.scheme, base.netloc)
            or url.username is not None
            or url.password is not None
            or url.fragment
            or "%" in url.path
            or "\\" in upload
            or any(char.isspace() for char in upload)
            or uri.scheme != "minio"
            or uri.netloc != bucket
            or uri.query
            or uri.fragment
            or not uri.path.startswith(path)
            or not re.fullmatch(r"[a-f0-9-]{36}-source\.pdf", uri.path[len(path) :])
            or url.path != f"/{bucket}{uri.path}"
            or value.get("required_headers") != {"content-type": "application/pdf"}
        ):
            raise ValueError
        query = parse_qs(url.query, keep_blank_values=True, strict_parsing=True)
        required = {
            "X-Amz-Algorithm",
            "X-Amz-Credential",
            "X-Amz-Date",
            "X-Amz-Expires",
            "X-Amz-SignedHeaders",
            "X-Amz-Signature",
        }
        if set(query) != required or any(len(values) != 1 for values in query.values()):
            raise ValueError
        if (
            query["X-Amz-Algorithm"] != ["AWS4-HMAC-SHA256"]
            or query["X-Amz-SignedHeaders"] != ["host"]
            or _SHA.fullmatch(query["X-Amz-Signature"][0]) is None
        ):
            raise ValueError
        signed = datetime.strptime(query["X-Amz-Date"][0], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
        lifetime = int(query["X-Amz-Expires"][0])
        credential = query["X-Amz-Credential"][0].split("/")
        if (
            not 1 <= lifetime <= 900
            or len(credential) != 5
            or not credential[0]
            or credential[1] != signed.strftime("%Y%m%d")
            or not credential[2]
            or credential[3:] != ["s3", "aws4_request"]
        ):
            raise ValueError
        expires, now = _timestamp(value.get("expires_at")), datetime.now(UTC)
        if (
            not now < expires <= now + timedelta(seconds=905)
            or signed > now + timedelta(seconds=5)
            or abs((expires - signed - timedelta(seconds=lifetime)).total_seconds()) > 5
        ):
            raise ValueError
        return upload, artifact
    except (ValueError, KeyError, TypeError, _Failure):
        raise _Failure("invalid_upload_grant") from None


def _document_state(value: object, item: DocumentInput, artifact: str) -> str:
    expected = {
        "document_id": item.document_id,
        "tenant_id": item.tenant_id,
        "wind_farm_id": item.wind_farm_id,
        "turbine_id": item.turbine_id,
        "data_scope": item.data_scope,
        "document_version": item.document_version,
        "artifact_uri": artifact,
        "artifact_sha256": item.artifact_sha256,
        "content_type": "application/pdf",
        "content_size_bytes": item.size_bytes,
    }
    if not isinstance(value, dict) or any(
        value.get(key) != expected_value for key, expected_value in expected.items()
    ):
        raise _Failure("server_identity_mismatch")
    if (
        type(value.get("content_size_bytes")) is not int
        or type(value.get("vectorized")) is not bool
    ):
        raise _Failure("server_identity_mismatch")
    state = value.get("ingestion_status")
    if not isinstance(state, str) or state not in {
        "pending_parse",
        "parsing",
        "pending",
        "indexed",
        "parse_failed",
        "failed",
    }:
        raise _Failure("invalid_document_state")
    parse = value.get("parse_state")
    if item.parser == "docling":
        if not isinstance(parse, dict) or not isinstance(parse.get("identity"), dict):
            raise _Failure("server_parser_mismatch")
        identity = parse["identity"]
        if (
            identity.get("method") != "docling_pdf_v1"
            or identity.get("source_sha256") != item.artifact_sha256
            or identity.get("document_version") != item.document_version
        ):
            raise _Failure("server_parser_mismatch")
    elif parse is not None:
        raise _Failure("server_parser_mismatch")
    if state == "indexed":
        _timestamp(value.get("indexed_at"))
        if (
            value.get("vectorized") is not True
            or not isinstance(value.get("embedding_provider"), str)
            or not value["embedding_provider"]
            or not isinstance(value.get("embedding_model"), str)
            or not value["embedding_model"]
            or (
                item.parser == "docling"
                and (not isinstance(parse, dict) or parse.get("status") != "parsed")
            )
        ):
            raise _Failure("invalid_indexed_state")
    elif value["vectorized"] is not False:
        raise _Failure("invalid_document_state")
    return str(state)

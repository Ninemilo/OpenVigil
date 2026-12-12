"""Freeze declared provider disclosure permissions against exact evaluation inputs."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from pydantic import Field, ValidationError

from windops_backend.operations.workflow_eval_contracts import (
    Identifier,
    Sha256,
    SourceRecord,
    WorkflowInputBundle,
    canonical_sha256,
    parse_bundle_json,
    read_bundle_bytes,
)
from windops_backend.operations.workflow_eval_holdout import StewardApproval
from windops_backend.operations.workflow_eval_knowledge import WorkflowKnowledgeAudit

SEND_DECLARATION_FILENAME = "send-declaration.json"


class _SendDocument(SourceRecord):
    document_id: Identifier
    document_version: str = Field(min_length=1, max_length=32)
    body_sha256: Sha256


class _SendCase(SourceRecord):
    case_id: Identifier
    input_case_sha256: Sha256
    documents: list[_SendDocument] = Field(max_length=128)


class _SendDeclaration(SourceRecord):
    schema_version: Literal["openvigil.workflow-eval-send-declaration.v1"]
    input_bundle_sha256: Sha256
    cases: list[_SendCase] = Field(min_length=1, max_length=128)
    approval: StewardApproval


@dataclass(frozen=True, slots=True)
class VerifiedSendDeclaration:
    raw: bytes
    sha256: str
    document_ids_by_case: dict[str, frozenset[str]]


def load_send_declaration(
    path: Path, inputs: WorkflowInputBundle, *, expected_sha256: str | None = None
) -> VerifiedSendDeclaration:
    raw = read_bundle_bytes(path)
    digest = hashlib.sha256(raw).hexdigest()
    if expected_sha256 is not None and digest != expected_sha256:
        raise ValueError("frozen send declaration SHA-256 mismatch")
    try:
        declaration = _SendDeclaration.model_validate(parse_bundle_json(raw))
    except ValidationError:
        raise ValueError("invalid provider send declaration") from None
    bindings = {entry.case_id: entry for entry in declaration.cases}
    if (
        declaration.input_bundle_sha256 != inputs.input_bundle_sha256
        or len(bindings) != len(declaration.cases)
        or bindings.keys() != {case.case_id for case in inputs.cases}
    ):
        raise ValueError("send declaration must bind each frozen input case exactly once")

    document_ids_by_case = {}
    for case in inputs.cases:
        entry = bindings[case.case_id]
        if entry.input_case_sha256 != canonical_sha256(case):
            raise ValueError("send declaration case SHA-256 mismatch")
        approved = frozenset(document.document_id for document in entry.documents)
        if len(approved) != len(entry.documents):
            raise ValueError("send declaration contains duplicate documents")
        readable = WorkflowKnowledgeAudit(case).documents
        for document in entry.documents:
            source = readable.get(document.document_id)
            if (
                source is None
                or source.document_version != document.document_version
                or source.body_sha256 != document.body_sha256
            ):
                raise ValueError(
                    "send declaration document does not match a readable frozen source"
                )
        document_ids_by_case[case.case_id] = approved
    return VerifiedSendDeclaration(
        raw=raw, sha256=digest, document_ids_by_case=document_ids_by_case
    )

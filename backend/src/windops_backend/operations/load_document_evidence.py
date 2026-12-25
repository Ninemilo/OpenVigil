"""Bounded, read-only SQL receipts for explicitly owned Docling documents.

This collector observes persisted application facts. It does not verify object
storage, OCR execution, Redis delivery, embedding semantics or Neo4j projection.
The caller owns the fresh database and the private manifest; public output never
contains raw identifiers, text, object URLs, credentials or fencing tokens.
"""

from __future__ import annotations

import asyncio
from collections.abc import Sequence
from typing import Any

from sqlalchemy import Text, cast, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from windops_backend.document_parse_contract import (
    MAX_OUTPUT_BYTES,
    MAX_PASSAGES,
    MAX_TEXT_CHARACTERS,
)
from windops_backend.model_knowledge_passage import KnowledgePassage
from windops_backend.models import DomainEvent, KnowledgeDocument
from windops_backend.operations.load_document_receipt import (
    OwnedDocumentEvidenceSpec as OwnedDocumentEvidenceSpec,
)
from windops_backend.operations.load_document_receipt import _document_receipt
from windops_backend.operations.load_document_timeline import MAX_EVENTS as MAX_EVENTS
from windops_backend.storage import OutboxEvent

MAX_DOCUMENTS = 32
MAX_JOBS = 32
MAX_OUTBOX_ERROR_CHARACTERS = 65_536
COLLECTION_TIMEOUT_SECONDS = 15
EVENT_TYPES = (
    "knowledge.document.ingested",
    "knowledge.document.parse.started",
    "knowledge.document.parse.failed",
    "knowledge.document.parsed",
    "knowledge.document.indexed",
)


async def _bounded_rows(
    session: AsyncSession,
    spec: OwnedDocumentEvidenceSpec,
) -> tuple[KnowledgeDocument | None, list[KnowledgePassage], list[OutboxEvent], list[DomainEvent]]:
    document_size = (
        await session.execute(
            select(
                KnowledgeDocument.id,
                func.length(KnowledgeDocument.body),
                func.length(cast(KnowledgeDocument.metadata_, Text)),
            )
            .where(KnowledgeDocument.id == spec.document_id)
            .limit(1)
        )
    ).first()
    if document_size is None:
        return None, [], [], []
    if document_size[1] > MAX_TEXT_CHARACTERS or document_size[2] > MAX_OUTPUT_BYTES:
        raise ValueError("evidence_limit_exceeded")
    for model, predicate, maximum, payload in (
        (
            KnowledgePassage,
            KnowledgePassage.document_id == spec.document_id,
            MAX_PASSAGES,
            KnowledgePassage.native_locator,
        ),
        (
            OutboxEvent,
            (OutboxEvent.aggregate_id == spec.document_id)
            & (OutboxEvent.aggregate_type == "knowledge_document"),
            MAX_JOBS,
            OutboxEvent.payload,
        ),
        (
            DomainEvent,
            (DomainEvent.aggregate_id == spec.document_id)
            & (DomainEvent.aggregate_type == "knowledge_document"),
            MAX_EVENTS,
            DomainEvent.payload,
        ),
    ):
        count, size = (
            await session.execute(
                select(
                    func.count(),
                    func.sum(func.length(cast(payload, Text))),
                )
                .select_from(model)
                .where(predicate)
            )
        ).one()
        if count > maximum or (size or 0) > MAX_OUTPUT_BYTES:
            raise ValueError("evidence_limit_exceeded")
    # ORM hydration below also reads last_error, an unbounded Text column. Its
    # aggregate must be checked in SQL before loading any owned job objects.
    error_characters = await session.scalar(
        select(func.sum(func.length(OutboxEvent.last_error))).where(
            OutboxEvent.aggregate_type == "knowledge_document",
            OutboxEvent.aggregate_id == spec.document_id,
        )
    )
    if (error_characters or 0) > MAX_OUTBOX_ERROR_CHARACTERS:
        raise ValueError("evidence_limit_exceeded")
    if session.bind is not None and session.bind.dialect.name == "sqlite":
        document_vector_size = await session.scalar(
            select(func.length(KnowledgeDocument.embedding)).where(
                KnowledgeDocument.id == spec.document_id
            )
        )
        if (document_vector_size or 0) > 1536 * 4:
            raise ValueError("evidence_limit_exceeded")
    document = await session.get(KnowledgeDocument, spec.document_id)
    text_size = await session.scalar(
        select(func.sum(func.length(KnowledgePassage.text))).where(
            KnowledgePassage.document_id == spec.document_id,
        )
    )
    if (text_size or 0) > MAX_TEXT_CHARACTERS:
        raise ValueError("evidence_limit_exceeded")
    if session.bind is not None and session.bind.dialect.name == "sqlite":
        vector_size = await session.scalar(
            select(func.sum(func.length(KnowledgePassage.embedding))).where(
                KnowledgePassage.document_id == spec.document_id,
            )
        )
        if (vector_size or 0) > MAX_PASSAGES * 1536 * 4:
            raise ValueError("evidence_limit_exceeded")
    pieces = list(
        await session.scalars(
            select(KnowledgePassage)
            .where(
                KnowledgePassage.document_id == spec.document_id,
            )
            .order_by(KnowledgePassage.ordinal)
            .limit(MAX_PASSAGES + 1)
        )
    )
    jobs = list(
        await session.scalars(
            select(OutboxEvent)
            .where(
                OutboxEvent.aggregate_type == "knowledge_document",
                OutboxEvent.aggregate_id == spec.document_id,
            )
            .limit(MAX_JOBS + 1)
        )
    )
    events = list(
        await session.scalars(
            select(DomainEvent)
            .where(
                DomainEvent.aggregate_type == "knowledge_document",
                DomainEvent.aggregate_id == spec.document_id,
                DomainEvent.event_type.in_(EVENT_TYPES),
            )
            .order_by(DomainEvent.sequence)
            .limit(MAX_EVENTS + 1)
        )
    )
    return document, pieces, jobs, events


async def collect_document_evidence(
    session_factory: async_sessionmaker[AsyncSession],
    manifest: Sequence[OwnedDocumentEvidenceSpec],
) -> dict[str, Any]:
    """Read only registered IDs under one consistent snapshot, never discover IDs."""
    if (
        len(manifest) > MAX_DOCUMENTS
        or any(not isinstance(item, OwnedDocumentEvidenceSpec) for item in manifest)
        or len({item.document_id for item in manifest}) != len(manifest)
        or len({item.document_alias for item in manifest}) != len(manifest)
    ):
        raise ValueError("invalid_owned_document_manifest")
    try:
        manifest = tuple(
            OwnedDocumentEvidenceSpec.model_validate(item.model_dump()) for item in manifest
        )
    except ValueError:
        # model_copy/model_construct can bypass Pydantic's original validation.
        raise ValueError("invalid_owned_document_manifest") from None
    rows = []
    async with asyncio.timeout(COLLECTION_TIMEOUT_SECONDS):
        async with session_factory() as session, session.begin():
            session.autoflush = False
            dialect = session.bind.dialect.name if session.bind is not None else "unknown"
            if dialect == "postgresql":
                await session.execute(
                    text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                )
            elif dialect == "sqlite":
                await session.execute(text("BEGIN"))
            else:
                raise ValueError("unsupported_evidence_database")
            for item in manifest:
                try:
                    rows.append(_document_receipt(item, *await _bounded_rows(session, item)))
                except ValueError as error:
                    if str(error) != "evidence_limit_exceeded":
                        raise
                    rows.append(
                        {
                            "document_alias": item.document_alias,
                            "submission": item.submission,
                            "database_present": True,
                            "accepted": True,
                            "outcome": "unfinished",
                            "evidence_status": "invalid",
                            "errors": ["evidence_limit_exceeded"],
                        }
                    )
    accepted = [row for row in rows if row["accepted"]]
    counts = {
        outcome: sum(row["outcome"] == outcome for row in accepted)
        for outcome in ("indexed", "terminal_failed", "unfinished")
    }
    return {
        "schema_version": "openvigil.load-document-evidence.v1",
        "verification_scope": "document_source_result_and_index_persistence_only",
        "documents": rows,
        "counts": {
            "planned": len(rows),
            "accepted": len(accepted),
            **counts,
            "submission_unknown": sum(row["submission"] == "submission_unknown" for row in rows),
            "submission_unknown_unresolved": sum(
                row["submission"] == "submission_unknown" and not row["database_present"]
                for row in rows
            ),
            "not_accepted": sum(
                not row["accepted"] and row["submission"] == "not_accepted" for row in rows
            ),
        },
        "conservation_verified": len(accepted) == sum(counts.values()),
        "database_evidence_verified": bool(accepted)
        and all(row["evidence_status"] == "verified" for row in accepted),
        "external_verification": {
            "redis_delivery": "not_verified",
            "neo4j_projection": "not_verified",
            "object_storage": "not_verified",
            "ocr_execution": "not_verified",
        },
    }

"""Validate evaluation knowledge evidence against the frozen, source-only case."""

from __future__ import annotations

import hashlib
import json
import re
from copy import deepcopy
from functools import cached_property
from typing import Any
from urllib.parse import quote

from windops_backend.agents.knowledge_context import (
    CONTEXT_JSON_METRIC,
    CONTEXT_SHA_METRIC,
    knowledge_prompt_context,
)
from windops_backend.knowledge_parsing import parse_legacy_body
from windops_backend.operations.workflow_eval_contracts import WorkflowCaseInput
from windops_backend.services.knowledge_access import principal_can_access_knowledge_scope

DENIED_MARKER_SCAN_CHARS = 480
_WINDOPS_KNOWLEDGE_PREFIX = "windops://knowledge/"
_KNOWLEDGE_LOCATOR = re.compile(
    r"(?<![A-Za-z0-9_./%?=&#+@~-])"
    r"(?:(?i:windops://knowledge/)|/api/(?:v1|backend)/knowledge/)"
    r"(?:documents|passages)/[A-Za-z0-9._~:/?\#@!$&*+=%\\-]+"
)
_LOCATOR_SEGMENT = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]*")


def _locator_aliases(kind: str, identity: str) -> set[str]:
    return {
        f"{prefix}{kind}/{segment}"
        for prefix in (_WINDOPS_KNOWLEDGE_PREFIX, "/api/v1/knowledge/", "/api/backend/knowledge/")
        for segment in {identity, quote(identity, safe="")}
    }


class WorkflowKnowledgeAudit:
    """Use the case's trusted document ownership, never ownership repeated by the model."""

    def __init__(
        self, case: WorkflowCaseInput, *, send_document_ids: frozenset[str] | None = None
    ) -> None:
        policy = case.facts.caller_scope.to_policy()
        self.documents = {
            document.id: document
            for document in case.facts.knowledge_documents
            if (send_document_ids is None or document.id in send_document_ids)
            and principal_can_access_knowledge_scope(
                policy,
                document_id=document.id,
                tenant_id=document.tenant_id,
                wind_farm_id=document.wind_farm_id,
                turbine_id=document.turbine_id,
                data_scope=document.data_scope,
            )
        }
        denied = [doc for doc in case.facts.knowledge_documents if doc.id not in self.documents]
        self._denied_ids = tuple(
            re.compile(rf"(?<![\w.-]){re.escape(doc.id)}(?![\w.-])", re.IGNORECASE)
            for doc in denied
        )
        allowed_text = " ".join(
            " ".join(f"{doc.title} {doc.body}".split()).casefold()
            for doc in self.documents.values()
        )
        # Duplicate or short text alone is not evidence of scope leakage.
        self._denied_text = tuple(
            token
            for doc in denied
            for value in (
                doc.title,
                *re.split(r"(?<=[.!?。！？])\s+", doc.body[:DENIED_MARKER_SCAN_CHARS], maxsplit=3),
            )
            if len(token := " ".join(value.split()).casefold()) >= 24 and token not in allowed_text
        )
        facts = case.facts
        self._query = facts.mission_request.analysis_profile.knowledge_query
        alarm_event = facts.alarm.source_event_id
        mission_asset = next(
            receipt.payload.turbine_id
            for receipt in facts.receipts
            if receipt.payload.source_event_id == alarm_event
        )
        # The workflow can read imported SCADA samples and the target alarm.
        sampled_events = {sample.source_event_id for sample in facts.samples}
        self._source_ids = {
            facts.alarm.id,
            alarm_event,
            *(
                receipt.payload.source_event_id
                for receipt in facts.receipts
                if receipt.payload.turbine_id == mission_asset
                and receipt.payload.source_event_id in sampled_events
            ),
            *self.documents,
        }

    def permits_public_content(self, value: Any) -> bool:
        if isinstance(value, dict):
            return all(self.permits_public_content(item) for pair in value.items() for item in pair)
        if isinstance(value, (list, tuple)):
            return all(self.permits_public_content(item) for item in value)
        if isinstance(value, str):
            text = " ".join(value.split()).casefold()
            return not any(pattern.search(value) for pattern in self._denied_ids) and not any(
                fragment in text for fragment in self._denied_text
            )
        return True

    def permits_authored_locators(self, value: Any, locators: frozenset[str]) -> bool:
        """Check explicit project knowledge links in authored public output only."""
        if isinstance(value, dict):
            return all(self.permits_authored_locators(item, locators) for item in value.values())
        if isinstance(value, (list, tuple)):
            return all(self.permits_authored_locators(item, locators) for item in value)
        if isinstance(value, str):
            prefix_size = len(_WINDOPS_KNOWLEDGE_PREFIX)
            for match in _KNOWLEDGE_LOCATOR.finditer(value):
                link = match.group()
                if link[:prefix_size].lower() == _WINDOPS_KNOWLEDGE_PREFIX:
                    link = _WINDOPS_KNOWLEDGE_PREFIX + link[prefix_size:]
                if link not in locators:
                    return False
        return True

    @cached_property
    def permitted_embedding_inputs(self) -> frozenset[str]:
        return frozenset(
            (
                self._query,
                *(
                    f"{document.title}\n{passage.section or ''}\n{passage.text}"
                    for document in self.documents.values()
                    for passage in parse_legacy_body(document.body).passages
                ),
            )
        )

    def sources(self, context: dict[str, Any]) -> dict[str, set[str]]:
        return self.source_bindings(context)[0]

    def source_bindings(
        self, context: dict[str, Any]
    ) -> tuple[dict[str, set[str]], frozenset[str]]:
        """Recover trusted sources and public locators from validated evidence snapshots."""
        evidence = context.get("evidence")
        retrieved = context.get("retrieved_knowledge", [])
        if (
            not isinstance(evidence, list)
            or not evidence
            or not isinstance(retrieved, list)
            or any(
                not isinstance(item, dict) or not isinstance(item.get("evidence_id"), str)
                for item in [*evidence, *retrieved]
            )
        ):
            raise ValueError("invalid evaluation evidence identities")

        restored: list[dict[str, Any]] = deepcopy(evidence)
        by_id = {row["evidence_id"]: row for row in restored}
        if len(by_id) != len(evidence) or len({row["evidence_id"] for row in retrieved}) != len(
            retrieved
        ):
            raise ValueError("duplicate evaluation evidence identity")
        for snapshot in retrieved:
            row = by_id.get(snapshot["evidence_id"])
            metrics = row.get("metrics") if row is not None else None
            if (
                not isinstance(metrics, dict)
                or metrics.get(CONTEXT_SHA_METRIC) != snapshot.get("snapshot_sha256")
                or CONTEXT_JSON_METRIC in metrics
            ):
                raise ValueError("retrieval prompt does not match its evidence record")
            content = {
                key: value
                for key, value in snapshot.items()
                if key not in {"evidence_id", "snapshot_sha256"}
            }
            metrics[CONTEXT_JSON_METRIC] = json.dumps(
                content, ensure_ascii=False, sort_keys=True, separators=(",", ":")
            )
        decoded = knowledge_prompt_context(restored)
        aliases = {f"windops://knowledge/documents/{value}": value for value in self.documents}
        locators: set[str] = set()
        for identity in self.documents:
            locators.update(_locator_aliases("documents", identity))
        for snapshot in decoded["retrieved_knowledge"]:
            for passage in snapshot["passages"]:
                identity = passage["document_id"]
                document = self.documents.get(identity)
                if (
                    document is None
                    or passage["document_version"] != document.document_version
                    or passage["excerpt"] not in document.body
                    or (passage["title"] is not None and passage["title"] != document.title)
                    or passage["source_verification"] != "unverified"
                    or passage["source_sha256"] is not None
                ):
                    raise ValueError("retrieval passage does not match an authorized frozen source")
                start, end = passage["char_start"], passage["char_end"]
                if start is not None and end is not None:
                    piece = document.body[start:end]
                    if (
                        end > len(document.body)
                        or not piece.startswith(passage["excerpt"])
                        or passage["text_sha256"] != hashlib.sha256(piece.encode()).hexdigest()
                    ):
                        raise ValueError("retrieval offsets do not match the frozen source text")
                passage_id = passage["passage_id"]
                locator = f"passages/{passage_id}" if passage_id else f"documents/{identity}"
                evidence_links = {
                    f"windops://knowledge/{locator}",
                    f"/api/v1/knowledge/{locator}",
                }
                source_href = (
                    f"/api/v1/knowledge/documents/{identity}/source?passage_id={passage_id}"
                    if passage_id
                    else None
                )
                if any(
                    value is not None and value not in evidence_links
                    for value in (passage["citation_href"], passage["citation_uri"])
                ) or passage["source_href"] not in (None, source_href):
                    raise ValueError("retrieval link does not identify the frozen source")
                if passage_id and _LOCATOR_SEGMENT.fullmatch(passage_id):
                    locators.update(_locator_aliases("passages", passage_id))
                    if passage["source_href"] is not None:
                        locators.add(passage["source_href"])
                        locators.add(
                            f"/api/backend/knowledge/documents/{quote(identity, safe='')}/source"
                            f"?passage_id={quote(passage_id, safe='')}"
                        )
                for key in ("citation_href", "citation_uri", "source_href", "passage_id"):
                    alias = passage.get(key)
                    if alias:
                        if (alias in aliases and aliases[alias] != identity) or (
                            alias in self._source_ids and alias != identity
                        ):
                            raise ValueError("retrieval source alias is ambiguous")
                        aliases[alias] = identity
        mapped: dict[str, set[str]] = {}
        for row in evidence:
            refs = row.get("source_refs")
            if not isinstance(refs, list):
                raise ValueError("invalid evaluation source references")
            normalized: set[str] = set()
            for ref in refs:
                if not isinstance(ref, str):
                    raise ValueError("invalid evaluation source reference")
                normalized.add(aliases.get(ref, ref))
            if not normalized <= self._source_ids:
                raise ValueError("evaluation source reference is outside the frozen scope")
            mapped[row["evidence_id"]] = normalized
        return mapped, frozenset(locators)

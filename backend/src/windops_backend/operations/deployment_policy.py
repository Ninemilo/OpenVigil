from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import yaml  # type: ignore[import-untyped]

from windops_backend.operations import deployment_resources as _resources
from windops_backend.operations.deployment_network import (
    _selector_matches,
    _validate_network_policy,
)
from windops_backend.operations.deployment_resources import (
    _mapping,
    _named,
    _pod_template,
    _sequence,
)
from windops_backend.operations.deployment_workloads import (
    _validate_availability,
    _validate_care_workload,
    _validate_structural_workload,
    _validate_workload,
)
from windops_backend.operations.document_deployment import validate_document_workload
from windops_backend.operations.document_identity import (
    DOCUMENT_WORKLOAD,
    document_bundle_id,
    document_models_claim,
)
from windops_backend.operations.hybrid_identity import (
    STRUCTURAL_WORKLOAD,
    hybrid_bundle_id,
)
from windops_backend.operations.report_io import sha256_file as _sha256
from windops_backend.operations.report_io import write_atomic_json

# Preserve existing imports while sharing a single set of definitions.
CARE_CONFIGURATION_RESOURCE = _resources.CARE_CONFIGURATION_RESOURCE
CARE_SERVICE_ACCOUNT = _resources.CARE_SERVICE_ACCOUNT
CARE_WORKLOAD = _resources.CARE_WORKLOAD
EXPECTED_NAMESPACE = _resources.EXPECTED_NAMESPACE
PLACEHOLDER_DIGEST = _resources.PLACEHOLDER_DIGEST
RELEASE_ANNOTATIONS = _resources.RELEASE_ANNOTATIONS
RELEASE_ENV = _resources.RELEASE_ENV
REQUIRED_RESOURCE_KEYS = _resources.REQUIRED_RESOURCE_KEYS
RUNTIME_CONFIGURATION_RESOURCE = _resources.RUNTIME_CONFIGURATION_RESOURCE
RUNTIME_SERVICE_ACCOUNT = _resources.RUNTIME_SERVICE_ACCOUNT
DeploymentPolicyError = _resources.DeploymentPolicyError

REQUIRED_RESOURCE_IDENTITIES = frozenset(
    {
        ("Namespace", "windops"),
        ("ServiceAccount", "windops-runtime"),
        ("ServiceAccount", "windops-care-worker"),
        ("Service", "windops-api"),
        ("Deployment", "windops-api"),
        ("Deployment", "windops-worker"),
        ("Deployment", "windops-outbox-relay"),
        ("Deployment", "windops-read-audit-worker"),
        ("Job", "windops-migrate-release"),
        ("CronJob", "windops-backup"),
        ("CronJob", "windops-read-audit-maintenance"),
        ("CronJob", "windops-care-full-scale"),
        ("PersistentVolumeClaim", "windops-backups"),
        ("PersistentVolumeClaim", "windops-care-source"),
        ("PersistentVolumeClaim", "windops-care-workspace"),
        ("PodDisruptionBudget", "windops-api"),
        ("HorizontalPodAutoscaler", "windops-api"),
        ("NetworkPolicy", "windops-default-deny"),
        ("NetworkPolicy", "windops-api-ingress"),
        ("NetworkPolicy", "windops-runtime-egress"),
        ("NetworkPolicy", "windops-care-egress"),
    }
)
WORKLOAD_KINDS = frozenset({"Deployment", "Job", "CronJob"})
CLUSTER_SCOPED_KINDS = frozenset({"Namespace"})


def _manifest_paths(manifests: Path) -> list[Path]:
    root = manifests.resolve()
    if manifests.is_symlink():
        raise DeploymentPolicyError("manifest input cannot be a symbolic link")
    if root.is_file():
        paths = [root]
    elif root.is_dir():
        paths = sorted((*root.glob("*.yaml"), *root.glob("*.yml")))
    else:
        raise DeploymentPolicyError("manifest input does not exist")
    if not paths:
        raise DeploymentPolicyError("manifest input contains no YAML files")
    for path in paths:
        if path.is_symlink() or not path.is_file():
            raise DeploymentPolicyError("manifest files must be regular files, not symlinks")
    return paths


def _documents(manifests: Path) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    documents: list[dict[str, Any]] = []
    files: list[dict[str, str]] = []
    identities: set[tuple[str, str]] = set()
    for path in _manifest_paths(manifests):
        files.append({"name": path.name, "sha256": _sha256(path)})
        try:
            loaded_documents = list(yaml.safe_load_all(path.read_text(encoding="utf-8")))
        except yaml.YAMLError as exc:
            raise DeploymentPolicyError(f"invalid YAML in {path.name}") from exc
        for index, loaded in enumerate(loaded_documents, start=1):
            if loaded is None:
                continue
            document = _mapping(loaded, f"{path.name} document {index}")
            if document.get("kind") == "List":
                candidates = _sequence(document.get("items"), f"{path.name} List.items")
            else:
                candidates = [document]
            for candidate_index, candidate in enumerate(candidates, start=1):
                resource = _mapping(candidate, f"{path.name} resource {candidate_index}")
                kind = resource.get("kind")
                api_version = resource.get("apiVersion")
                metadata = _mapping(resource.get("metadata"), f"{path.name} metadata")
                name = metadata.get("name")
                if not isinstance(kind, str) or not isinstance(api_version, str):
                    raise DeploymentPolicyError("every resource requires kind and apiVersion")
                if not isinstance(name, str) or not name:
                    raise DeploymentPolicyError("every resource requires metadata.name")
                identity = (kind, name)
                if identity in identities:
                    raise DeploymentPolicyError(f"duplicate rendered resource: {kind}/{name}")
                identities.add(identity)
                if (
                    kind not in CLUSTER_SCOPED_KINDS
                    and metadata.get("namespace") != EXPECTED_NAMESPACE
                ):
                    raise DeploymentPolicyError(
                        f"{kind}/{name} must be rendered into namespace {EXPECTED_NAMESPACE}"
                    )
                documents.append(resource)
    return documents, files


def verify_deployment_policy(
    manifests: Path,
    *,
    expected_image_digest: str,
    expected_release_id: str,
    expected_commit_sha: str,
    approved_backup_storage_class: str,
    expected_structural_image_digest: str | None = None,
    expected_document_image_digest: str | None = None,
    expected_model_manifest_sha256: str | None = None,
) -> dict[str, Any]:
    if (
        re.fullmatch(r"sha256:[0-9a-f]{64}", expected_image_digest) is None
        or expected_image_digest == PLACEHOLDER_DIGEST
    ):
        raise DeploymentPolicyError(
            "expected image digest must be a non-placeholder SHA-256 digest"
        )
    if (
        re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{2,127}", expected_release_id) is None
        or expected_release_id.lower() in {"development", "unknown", "unreleased"}
        or "replace" in expected_release_id.lower()
    ):
        raise DeploymentPolicyError("expected release ID must be immutable and non-placeholder")
    if re.fullmatch(r"(?:[0-9a-f]{40}|[0-9a-f]{64})", expected_commit_sha) is None:
        raise DeploymentPolicyError("expected commit SHA must be a full lowercase Git SHA")
    if re.fullmatch(
        r"[a-z0-9](?:[-a-z0-9.]{0,251}[a-z0-9])?",
        approved_backup_storage_class,
    ) is None or approved_backup_storage_class.lower() in {
        "default",
        "local-path",
        "standard",
    }:
        raise DeploymentPolicyError(
            "an explicitly approved encrypted backup storage class is required"
        )

    documents, files = _documents(manifests)
    hybrid = expected_structural_image_digest is not None
    document_parser = expected_document_image_digest is not None
    if document_parser and (not hybrid or expected_model_manifest_sha256 is None):
        raise DeploymentPolicyError("document release requires three images and a model manifest")
    if expected_model_manifest_sha256 is not None and not document_parser:
        raise DeploymentPolicyError("model manifest requires an explicit document image")
    if not document_parser and any(
        item.get("kind") in WORKLOAD_KINDS and item["metadata"]["name"] == DOCUMENT_WORKLOAD
        for item in documents
    ):
        raise DeploymentPolicyError("document workload requires explicit release identity")
    if not hybrid and any(
        resource.get("kind") in WORKLOAD_KINDS
        and resource["metadata"]["name"] == STRUCTURAL_WORKLOAD
        for resource in documents
    ):
        raise DeploymentPolicyError(
            "structural workload requires explicit two-image release identity"
        )
    observed_identities = {
        (cast(str, resource["kind"]), cast(str, _mapping(resource["metadata"], "metadata")["name"]))
        for resource in documents
    }
    required = REQUIRED_RESOURCE_IDENTITIES | (
        {
            ("Deployment", STRUCTURAL_WORKLOAD),
            ("ServiceAccount", STRUCTURAL_WORKLOAD),
            ("NetworkPolicy", "windops-structural-egress"),
        }
        if hybrid
        else set()
    )
    if document_parser and expected_model_manifest_sha256 is not None:
        required |= {
            ("Deployment", DOCUMENT_WORKLOAD),
            ("ServiceAccount", DOCUMENT_WORKLOAD),
            ("NetworkPolicy", "windops-document-egress"),
            ("PersistentVolumeClaim", document_models_claim(expected_model_manifest_sha256)),
        }
    missing = required - observed_identities
    if missing:
        formatted = ", ".join(f"{kind}/{name}" for kind, name in sorted(missing))
        raise DeploymentPolicyError(f"required rendered resources are missing: {formatted}")
    if any(resource.get("kind") == "Secret" for resource in documents):
        raise DeploymentPolicyError("rendered manifests cannot contain Secret resources")

    namespace = _mapping(
        _named(documents, "Namespace", EXPECTED_NAMESPACE).get("metadata"),
        "Namespace/windops.metadata",
    )
    namespace_labels = _mapping(namespace.get("labels"), "Namespace/windops.labels")
    for mode in ("enforce", "audit", "warn"):
        if namespace_labels.get(f"pod-security.kubernetes.io/{mode}") != "restricted":
            raise DeploymentPolicyError(f"windops namespace Pod Security {mode} must be restricted")

    for account_name in (
        RUNTIME_SERVICE_ACCOUNT,
        CARE_SERVICE_ACCOUNT,
        *([STRUCTURAL_WORKLOAD] if hybrid else []),
        *([DOCUMENT_WORKLOAD] if document_parser else []),
    ):
        service_account = _named(documents, "ServiceAccount", account_name)
        if service_account.get("automountServiceAccountToken") is not False:
            raise DeploymentPolicyError(
                f"{account_name} ServiceAccount must disable token automount"
            )

    pvc = _mapping(
        _named(documents, "PersistentVolumeClaim", "windops-backups").get("spec"),
        "PersistentVolumeClaim/windops-backups.spec",
    )
    if pvc.get("storageClassName") != approved_backup_storage_class:
        raise DeploymentPolicyError("backup PVC does not use the approved encrypted storage class")

    release = {
        "release_id": expected_release_id,
        "commit_sha": expected_commit_sha,
        "image_digest": expected_image_digest,
    }
    if expected_structural_image_digest is not None:
        release.update(
            {
                "api_image_digest": expected_image_digest,
                "structural_image_digest": expected_structural_image_digest,
                "bundle_id": hybrid_bundle_id(
                    expected_release_id,
                    expected_commit_sha,
                    expected_image_digest,
                    expected_structural_image_digest,
                ),
            }
        )
    if expected_document_image_digest is not None:
        release.update(
            {
                "document_image_digest": expected_document_image_digest,
                "model_manifest_sha256": cast(str, expected_model_manifest_sha256),
                "document_bundle_id": document_bundle_id(
                    expected_release_id,
                    expected_commit_sha,
                    expected_image_digest,
                    cast(str, expected_structural_image_digest),
                    expected_document_image_digest,
                    cast(str, expected_model_manifest_sha256),
                ),
            }
        )
    workloads = []
    for resource in documents:
        if resource.get("kind") not in WORKLOAD_KINDS:
            continue
        digest = (
            expected_structural_image_digest
            if resource["metadata"]["name"] == STRUCTURAL_WORKLOAD
            else expected_image_digest
        )
        if resource["metadata"]["name"] == DOCUMENT_WORKLOAD:
            digest = expected_document_image_digest
        if digest is None:
            raise DeploymentPolicyError("structural workload requires its explicit approved digest")
        workloads.append(_validate_workload(resource, digest, {**release, "image_digest": digest}))
    _validate_availability(documents)
    _validate_care_workload(documents)
    _validate_network_policy(documents, hybrid=hybrid, document_parser=document_parser)
    if hybrid:
        _validate_structural_workload(documents)
    if expected_model_manifest_sha256 is not None:
        worker = _named(documents, "Deployment", DOCUMENT_WORKLOAD)
        labels = _pod_template(worker)["metadata"]["labels"]
        policies = [
            item
            for item in documents
            if item.get("kind") == "NetworkPolicy"
            and _selector_matches(item["spec"].get("podSelector", {}), labels)
        ]
        claim = _named(
            documents,
            "PersistentVolumeClaim",
            document_models_claim(expected_model_manifest_sha256),
        )
        try:
            validate_document_workload(worker, claim, policies, expected_model_manifest_sha256)
        except ValueError as exc:
            raise DeploymentPolicyError(str(exc)) from exc
    return {
        "format_version": 1,
        "gate": "deployment_policy",
        "status": "passed",
        "checked_at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "expected_image_digest": expected_image_digest,
        "expected_release_id": expected_release_id,
        "expected_commit_sha": expected_commit_sha,
        **(
            {
                "expected_structural_image_digest": expected_structural_image_digest,
                "bundle_id": release["bundle_id"],
            }
            if hybrid
            else {}
        ),
        "approved_backup_storage_class": approved_backup_storage_class,
        **(
            {
                "expected_document_image_digest": expected_document_image_digest,
                "expected_model_manifest_sha256": expected_model_manifest_sha256,
                "document_bundle_id": release["document_bundle_id"],
            }
            if document_parser
            else {}
        ),
        "manifest_files": files,
        "resource_count": len(documents),
        "workloads": workloads,
        "checks": [
            "rendered_namespace",
            "required_resources",
            "immutable_images",
            "restricted_pod_security",
            "external_secret_reference",
            "resource_boundaries",
            "availability_and_probes",
            "destination_scoped_network_policy",
            "encrypted_backup_storage",
            "isolated_care_execution_plane",
            "care_checkpoint_retry_idempotency",
            "care_scoped_storage_credentials",
        ]
        + (
            ["isolated_document_execution_plane", "versioned_read_only_document_models"]
            if document_parser
            else []
        ),
    }


def _write_report(path: Path, report: dict[str, Any]) -> None:
    write_atomic_json(
        path,
        report,
        symlink_error=DeploymentPolicyError(
            "deployment-policy report cannot overwrite a symbolic link"
        ),
        temporary_suffix=".tmp",
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Verify rendered OpenVigil Kubernetes manifests and emit release evidence"
    )
    parser.add_argument("--manifests", type=Path, required=True)
    parser.add_argument("--expected-image-digest", required=True)
    parser.add_argument("--expected-structural-image-digest")
    parser.add_argument("--expected-document-image-digest")
    parser.add_argument("--expected-model-manifest-sha256")
    parser.add_argument("--expected-release-id", required=True)
    parser.add_argument("--expected-commit-sha", required=True)
    parser.add_argument("--approved-backup-storage-class", required=True)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    try:
        report = verify_deployment_policy(
            args.manifests,
            expected_image_digest=args.expected_image_digest,
            expected_structural_image_digest=args.expected_structural_image_digest,
            expected_document_image_digest=args.expected_document_image_digest,
            expected_model_manifest_sha256=args.expected_model_manifest_sha256,
            expected_release_id=args.expected_release_id,
            expected_commit_sha=args.expected_commit_sha,
            approved_backup_storage_class=args.approved_backup_storage_class,
        )
        if args.report:
            _write_report(args.report, report)
    except (DeploymentPolicyError, OSError) as exc:
        print(
            json.dumps(
                {"gate": "deployment_policy", "status": "failed", "error": str(exc)},
                sort_keys=True,
            ),
            file=sys.stderr,
        )
        raise SystemExit(2) from exc
    print(json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()

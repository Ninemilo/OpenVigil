"""Shared resource identities and checked access to Kubernetes manifests."""

from __future__ import annotations

from typing import Any, cast

PLACEHOLDER_DIGEST = "sha256:" + "0" * 64
EXPECTED_NAMESPACE = "windops"
RUNTIME_CONFIGURATION_RESOURCE = "windops-runtime"
RUNTIME_SERVICE_ACCOUNT = "windops-runtime"
CARE_CONFIGURATION_RESOURCE = "windops-care-runtime"
CARE_SERVICE_ACCOUNT = "windops-care-worker"
CARE_WORKLOAD = "windops-care-full-scale"


REQUIRED_RESOURCE_KEYS = frozenset({"cpu", "memory", "ephemeral-storage"})
RELEASE_ANNOTATIONS = {
    "release_id": "windops.openai.com/release-id",
    "commit_sha": "windops.openai.com/commit-sha",
    "image_digest": "windops.openai.com/image-digest",
}
RELEASE_ENV = {
    "release_id": "WINDOPS_RELEASE_ID",
    "commit_sha": "WINDOPS_RELEASE_COMMIT_SHA",
    "image_digest": "WINDOPS_RELEASE_IMAGE_DIGEST",
}


class DeploymentPolicyError(ValueError):
    """Raised when rendered deployment manifests violate the OpenVigil policy."""


def _mapping(value: object, field: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise DeploymentPolicyError(f"{field} must be a mapping")
    return cast(dict[str, Any], value)


def _sequence(value: object, field: str) -> list[Any]:
    if not isinstance(value, list):
        raise DeploymentPolicyError(f"{field} must be a list")
    return value


def _named(documents: list[dict[str, Any]], kind: str, name: str) -> dict[str, Any]:
    try:
        return next(
            resource
            for resource in documents
            if resource.get("kind") == kind
            and _mapping(resource.get("metadata"), f"{kind}/{name}.metadata").get("name") == name
        )
    except StopIteration as exc:
        raise DeploymentPolicyError(f"required resource is missing: {kind}/{name}") from exc


def _pod_template(workload: dict[str, Any]) -> dict[str, Any]:
    kind = cast(str, workload["kind"])
    name = cast(str, _mapping(workload["metadata"], "metadata")["name"])
    spec = _mapping(workload.get("spec"), f"{kind}/{name}.spec")
    if kind == "CronJob":
        job_template = _mapping(spec.get("jobTemplate"), f"{kind}/{name}.jobTemplate")
        job_spec = _mapping(job_template.get("spec"), f"{kind}/{name}.jobTemplate.spec")
        return _mapping(job_spec.get("template"), f"{kind}/{name}.template")
    return _mapping(spec.get("template"), f"{kind}/{name}.template")

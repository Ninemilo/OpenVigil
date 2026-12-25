"""Container, availability and workload checks for rendered manifests."""

from __future__ import annotations

from typing import Any, cast

from windops_backend.operations.deployment_network import _selector_matches
from windops_backend.operations.deployment_resources import (
    CARE_CONFIGURATION_RESOURCE,
    CARE_SERVICE_ACCOUNT,
    CARE_WORKLOAD,
    PLACEHOLDER_DIGEST,
    RELEASE_ANNOTATIONS,
    RELEASE_ENV,
    REQUIRED_RESOURCE_KEYS,
    RUNTIME_CONFIGURATION_RESOURCE,
    RUNTIME_SERVICE_ACCOUNT,
    DeploymentPolicyError,
    _mapping,
    _named,
    _pod_template,
    _sequence,
)
from windops_backend.operations.document_identity import (
    DOCUMENT_ANNOTATIONS,
    DOCUMENT_CONFIGURATION_RESOURCE,
    DOCUMENT_ENV,
    DOCUMENT_RUNTIME_CONFIG,
    DOCUMENT_WORKLOAD,
)
from windops_backend.operations.hybrid_identity import (
    HYBRID_ANNOTATIONS,
    HYBRID_ENV,
    STRUCTURAL_CONFIGURATION_RESOURCE,
    STRUCTURAL_WORKLOAD,
)
from windops_backend.operations.structural_artifact import STRUCTURAL_COMMAND


def _validate_container(
    container: dict[str, Any],
    *,
    workload_name: str,
    expected_image_digest: str,
    release: dict[str, str],
    configuration_resource: str,
) -> str:
    name = container.get("name")
    image = container.get("image")
    if not isinstance(name, str) or not name:
        raise DeploymentPolicyError(f"{workload_name} has an unnamed container")
    if not isinstance(image, str) or not image.endswith(f"@{expected_image_digest}"):
        raise DeploymentPolicyError(
            f"{workload_name}/{name} must use the approved digest {expected_image_digest}"
        )
    if image.endswith(f"@{PLACEHOLDER_DIGEST}") or ":latest" in image:
        raise DeploymentPolicyError(
            f"{workload_name}/{name} uses a non-deployable image placeholder"
        )

    security = _mapping(container.get("securityContext"), f"{workload_name}/{name}.securityContext")
    if security.get("privileged") is True:
        raise DeploymentPolicyError(f"{workload_name}/{name} cannot be privileged")
    if security.get("allowPrivilegeEscalation") is not False:
        raise DeploymentPolicyError(f"{workload_name}/{name} allows privilege escalation")
    if security.get("readOnlyRootFilesystem") is not True:
        raise DeploymentPolicyError(f"{workload_name}/{name} requires a read-only root filesystem")
    container_uid = security.get("runAsUser")
    container_gid = security.get("runAsGroup")
    if (
        security.get("runAsNonRoot") is False
        or container_uid is not None
        and (
            not isinstance(container_uid, int)
            or isinstance(container_uid, bool)
            or container_uid <= 0
        )
        or container_gid is not None
        and (
            not isinstance(container_gid, int)
            or isinstance(container_gid, bool)
            or container_gid <= 0
        )
    ):
        raise DeploymentPolicyError(f"{workload_name}/{name} cannot override non-root execution")
    container_seccomp = security.get("seccompProfile")
    if (
        container_seccomp is not None
        and _mapping(container_seccomp, f"{workload_name}/{name}.seccompProfile").get("type")
        != "RuntimeDefault"
    ):
        raise DeploymentPolicyError(
            f"{workload_name}/{name} cannot override RuntimeDefault seccomp"
        )
    capabilities = _mapping(security.get("capabilities"), f"{workload_name}/{name}.capabilities")
    if set(_sequence(capabilities.get("drop"), f"{workload_name}/{name}.capabilities.drop")) != {
        "ALL"
    }:
        raise DeploymentPolicyError(f"{workload_name}/{name} must drop all Linux capabilities")

    resources = _mapping(container.get("resources"), f"{workload_name}/{name}.resources")
    for boundary in ("requests", "limits"):
        values = _mapping(resources.get(boundary), f"{workload_name}/{name}.resources.{boundary}")
        if not REQUIRED_RESOURCE_KEYS.issubset(values) or any(
            not str(values[key]).strip() for key in REQUIRED_RESOURCE_KEYS
        ):
            raise DeploymentPolicyError(
                f"{workload_name}/{name} requires cpu, memory and ephemeral-storage {boundary}"
            )

    env_from = _sequence(container.get("envFrom"), f"{workload_name}/{name}.envFrom")
    secret_names = {
        _mapping(_mapping(item, "envFrom item").get("secretRef"), "secretRef").get("name")
        for item in env_from
        if isinstance(item, dict) and "secretRef" in item
    }
    if secret_names != {configuration_resource}:
        raise DeploymentPolicyError(
            f"{workload_name}/{name} must load only the external {configuration_resource} Secret"
        )
    environment = _sequence(container.get("env"), f"{workload_name}/{name}.env")
    observed_environment: dict[str, object] = {}
    for item_value in environment:
        item = _mapping(item_value, f"{workload_name}/{name}.env item")
        variable = item.get("name")
        if not isinstance(variable, str) or variable in observed_environment:
            raise DeploymentPolicyError(
                f"{workload_name}/{name} contains an unnamed or duplicate environment variable"
            )
        observed_environment[variable] = item.get("value")
    release_variables = {**RELEASE_ENV, **HYBRID_ENV} if "bundle_id" in release else RELEASE_ENV
    if "document_bundle_id" in release:
        release_variables = {**release_variables, **DOCUMENT_ENV}
        if any(
            observed_environment.get(key) != value for key, value in DOCUMENT_RUNTIME_CONFIG.items()
        ):
            raise DeploymentPolicyError(
                f"{workload_name}/{name} must configure the qualified parser"
            )
    for field, variable in release_variables.items():
        if observed_environment.get(variable) != release[field]:
            raise DeploymentPolicyError(
                f"{workload_name}/{name} must bind {variable} to the approved release"
            )
    return image


def _validate_release_annotations(
    metadata: dict[str, Any],
    *,
    field: str,
    release: dict[str, str],
) -> None:
    annotations = _mapping(metadata.get("annotations"), f"{field}.annotations")
    release_annotations = (
        {**RELEASE_ANNOTATIONS, **HYBRID_ANNOTATIONS}
        if "bundle_id" in release
        else RELEASE_ANNOTATIONS
    )
    if "document_bundle_id" in release:
        release_annotations = {**release_annotations, **DOCUMENT_ANNOTATIONS}
    for release_field, annotation in release_annotations.items():
        if annotations.get(annotation) != release[release_field]:
            raise DeploymentPolicyError(f"{field} must bind {annotation} to the approved release")


def _validate_workload(
    workload: dict[str, Any],
    expected_image_digest: str,
    release: dict[str, str],
) -> dict[str, Any]:
    kind = cast(str, workload["kind"])
    metadata = _mapping(workload["metadata"], f"{kind}.metadata")
    name = cast(str, metadata["name"])
    template = _pod_template(workload)
    _validate_release_annotations(
        metadata,
        field=f"{kind}/{name}.metadata",
        release=release,
    )
    _validate_release_annotations(
        _mapping(template.get("metadata"), f"{kind}/{name}.template.metadata"),
        field=f"{kind}/{name}.template.metadata",
        release=release,
    )
    pod_spec = _mapping(template.get("spec"), f"{kind}/{name}.podSpec")
    service_account = CARE_SERVICE_ACCOUNT if name == CARE_WORKLOAD else RUNTIME_SERVICE_ACCOUNT
    configuration_resource = (
        CARE_CONFIGURATION_RESOURCE if name == CARE_WORKLOAD else RUNTIME_CONFIGURATION_RESOURCE
    )
    if name == STRUCTURAL_WORKLOAD:
        service_account = STRUCTURAL_WORKLOAD
        configuration_resource = STRUCTURAL_CONFIGURATION_RESOURCE
    elif name == DOCUMENT_WORKLOAD:
        service_account = DOCUMENT_WORKLOAD
        configuration_resource = DOCUMENT_CONFIGURATION_RESOURCE
    if pod_spec.get("serviceAccountName") != service_account:
        raise DeploymentPolicyError(f"{kind}/{name} must use {service_account}")
    if pod_spec.get("automountServiceAccountToken") is not False:
        raise DeploymentPolicyError(f"{kind}/{name} must disable service-account token mounting")
    for forbidden in ("hostNetwork", "hostPID", "hostIPC"):
        if pod_spec.get(forbidden) is True:
            raise DeploymentPolicyError(f"{kind}/{name} cannot enable {forbidden}")

    pod_security = _mapping(pod_spec.get("securityContext"), f"{kind}/{name}.securityContext")
    if pod_security.get("runAsNonRoot") is not True:
        raise DeploymentPolicyError(f"{kind}/{name} must run as non-root")
    for field in ("runAsUser", "runAsGroup"):
        value = pod_security.get(field)
        if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
            raise DeploymentPolicyError(f"{kind}/{name}.{field} must be a positive numeric ID")
    seccomp = _mapping(pod_security.get("seccompProfile"), f"{kind}/{name}.seccompProfile")
    if seccomp.get("type") != "RuntimeDefault":
        raise DeploymentPolicyError(f"{kind}/{name} must use RuntimeDefault seccomp")

    volumes = _sequence(pod_spec.get("volumes", []), f"{kind}/{name}.volumes")
    if any("hostPath" in _mapping(volume, f"{kind}/{name}.volume") for volume in volumes):
        raise DeploymentPolicyError(f"{kind}/{name} cannot mount hostPath volumes")
    containers = _sequence(pod_spec.get("containers"), f"{kind}/{name}.containers")
    if not containers:
        raise DeploymentPolicyError(f"{kind}/{name} must contain at least one container")
    images = [
        _validate_container(
            _mapping(container, f"{kind}/{name}.container"),
            workload_name=f"{kind}/{name}",
            expected_image_digest=expected_image_digest,
            release=release,
            configuration_resource=configuration_resource,
        )
        for container in containers
    ]
    if pod_spec.get("initContainers"):
        for container in _sequence(pod_spec["initContainers"], f"{kind}/{name}.initContainers"):
            images.append(
                _validate_container(
                    _mapping(container, f"{kind}/{name}.initContainer"),
                    workload_name=f"{kind}/{name}",
                    expected_image_digest=expected_image_digest,
                    release=release,
                    configuration_resource=configuration_resource,
                )
            )
    return {"kind": kind, "name": name, "images": images}


def _validate_availability(documents: list[dict[str, Any]]) -> None:
    api = _named(documents, "Deployment", "windops-api")
    api_spec = _mapping(api.get("spec"), "Deployment/windops-api.spec")
    if not isinstance(api_spec.get("replicas"), int) or api_spec["replicas"] < 3:
        raise DeploymentPolicyError("windops-api requires at least three replicas")
    strategy = _mapping(api_spec.get("strategy"), "Deployment/windops-api.strategy")
    rolling = _mapping(strategy.get("rollingUpdate"), "Deployment/windops-api.rollingUpdate")
    if strategy.get("type") != "RollingUpdate" or rolling.get("maxUnavailable") != 0:
        raise DeploymentPolicyError("windops-api rollout must preserve full availability")

    api_container = _mapping(
        _sequence(
            _mapping(_pod_template(api).get("spec"), "windops-api.podSpec").get("containers"),
            "windops-api.containers",
        )[0],
        "windops-api.container",
    )
    expected_probes = {
        "startupProbe": "/api/v1/healthz",
        "livenessProbe": "/api/v1/healthz",
        "readinessProbe": "/api/v1/readyz",
    }
    for probe_name, path in expected_probes.items():
        probe = _mapping(api_container.get(probe_name), f"windops-api.{probe_name}")
        http_get = _mapping(probe.get("httpGet"), f"windops-api.{probe_name}.httpGet")
        if http_get.get("path") != path:
            raise DeploymentPolicyError(f"windops-api.{probe_name} must probe {path}")

    pdb = _mapping(
        _named(documents, "PodDisruptionBudget", "windops-api").get("spec"),
        "PodDisruptionBudget/windops-api.spec",
    )
    if not isinstance(pdb.get("minAvailable"), int) or pdb["minAvailable"] < 2:
        raise DeploymentPolicyError("windops-api PDB requires at least two available replicas")
    hpa = _mapping(
        _named(documents, "HorizontalPodAutoscaler", "windops-api").get("spec"),
        "HorizontalPodAutoscaler/windops-api.spec",
    )
    min_replicas = hpa.get("minReplicas")
    max_replicas = hpa.get("maxReplicas")
    if (
        not isinstance(min_replicas, int)
        or isinstance(min_replicas, bool)
        or min_replicas < 3
        or not isinstance(max_replicas, int)
        or isinstance(max_replicas, bool)
        or max_replicas < 6
    ):
        raise DeploymentPolicyError("windops-api HPA bounds are below the production minimum")


def _validate_care_workload(documents: list[dict[str, Any]]) -> None:
    workload = _named(documents, "CronJob", CARE_WORKLOAD)
    spec = _mapping(workload.get("spec"), f"CronJob/{CARE_WORKLOAD}.spec")
    if (
        spec.get("suspend") is not True
        or spec.get("concurrencyPolicy") != "Forbid"
        or spec.get("timeZone") != "Etc/UTC"
    ):
        raise DeploymentPolicyError("CARE workload must be suspended, serialized and UTC-bound")
    job_spec = _mapping(
        _mapping(spec.get("jobTemplate"), "CARE jobTemplate").get("spec"),
        "CARE job spec",
    )
    expected_job_limits = {
        "parallelism": 1,
        "completions": 1,
        "backoffLimit": 2,
        "activeDeadlineSeconds": 72000,
    }
    if any(job_spec.get(field) != value for field, value in expected_job_limits.items()):
        raise DeploymentPolicyError("CARE workload retry, concurrency or timeout limits drifted")
    pod_spec = _mapping(_pod_template(workload).get("spec"), "CARE pod spec")
    if pod_spec.get("restartPolicy") != "Never":
        raise DeploymentPolicyError("CARE workload must use job-level bounded retries")
    container = _mapping(
        _sequence(pod_spec.get("containers"), "CARE containers")[0],
        "CARE container",
    )
    environment = {
        item["name"]: item.get("value")
        for item in _sequence(container.get("env"), "CARE environment")
        if isinstance(item, dict) and isinstance(item.get("name"), str)
    }
    required_environment = {
        "WINDOPS_CARE_QUEUE": "care-v6-offline",
        "WINDOPS_CARE_MAX_CONCURRENCY": "1",
        "WINDOPS_CARE_MAX_ATTEMPTS": "3",
    }
    if any(environment.get(name) != value for name, value in required_environment.items()):
        raise DeploymentPolicyError("CARE queue, concurrency or attempt contract drifted")
    script = "\n".join(str(value) for value in container.get("args", []))
    required_tokens = {
        "windops-care-dependency-closure",
        "windops-care-full-scale import",
        "windops-care-full-scale evaluate",
        "windops-care-full-scale register",
        "--use-care-worker-runtime",
        "--state-path /care/work/state/import.json",
        "--state-path /care/work/state/evaluate.json",
    }
    if container.get("command") != ["/bin/sh", "-ec"] or any(
        token not in script for token in required_tokens
    ):
        raise DeploymentPolicyError("CARE workload does not execute the governed full-scale flow")
    mounts = {
        mount.get("name"): mount
        for mount in _sequence(container.get("volumeMounts"), "CARE volume mounts")
        if isinstance(mount, dict)
    }
    if mounts.get("care-source", {}).get("readOnly") is not True:
        raise DeploymentPolicyError("CARE source volume must be mounted read-only")
    volumes = {
        volume.get("name"): volume
        for volume in _sequence(pod_spec.get("volumes"), "CARE volumes")
        if isinstance(volume, dict)
    }
    source_claim = _mapping(
        volumes.get("care-source", {}).get("persistentVolumeClaim"),
        "CARE source claim",
    )
    if source_claim != {"claimName": "windops-care-source", "readOnly": True}:
        raise DeploymentPolicyError("CARE source PVC binding must be read-only")
    workspace_claim = _mapping(
        volumes.get("care-workspace", {}).get("persistentVolumeClaim"),
        "CARE workspace claim",
    )
    if workspace_claim != {"claimName": "windops-care-workspace"}:
        raise DeploymentPolicyError("CARE workspace must use its isolated PVC")
    expected_storage = {
        "windops-care-source": "windops-encrypted-care-source",
        "windops-care-workspace": "windops-encrypted-care-workspace",
    }
    for claim_name, storage_class in expected_storage.items():
        claim = _mapping(
            _named(documents, "PersistentVolumeClaim", claim_name).get("spec"),
            f"PersistentVolumeClaim/{claim_name}.spec",
        )
        if claim.get("storageClassName") != storage_class:
            raise DeploymentPolicyError(f"{claim_name} must use approved encrypted storage")


def _validate_structural_workload(documents: list[dict[str, Any]]) -> None:
    workload = _named(documents, "Deployment", STRUCTURAL_WORKLOAD)
    spec = workload["spec"]
    pod = _pod_template(workload)["spec"]
    if spec.get("replicas") != 1 or spec.get("strategy") != {"type": "Recreate"}:
        raise DeploymentPolicyError("structural worker must use one replica and Recreate")
    containers = pod["containers"]
    if any(
        pod["securityContext"].get(key) != 10001 for key in ("runAsUser", "runAsGroup", "fsGroup")
    ):
        raise DeploymentPolicyError("structural worker must run as UID/GID 10001")
    if len(containers) != 1 or pod.get("initContainers"):
        raise DeploymentPolicyError("structural worker cannot add sidecars or init containers")
    container = containers[0]
    if container.get("command", []) + container.get("args", []) != STRUCTURAL_COMMAND:
        raise DeploymentPolicyError(
            "structural worker must consume only its bounded dedicated queue"
        )
    environment = {item["name"]: item.get("value") for item in container["env"]}
    expected = {
        "OPENBLAS_NUM_THREADS": "1",
        "OMP_NUM_THREADS": "1",
        "MKL_NUM_THREADS": "1",
        "MPLBACKEND": "Agg",
    }
    if any(environment.get(name) != value for name, value in expected.items()):
        raise DeploymentPolicyError("structural worker must bound numeric thread concurrency")
    if container["resources"] != {
        "requests": {"cpu": "1", "memory": "1Gi", "ephemeral-storage": "128Mi"},
        "limits": {"cpu": "2", "memory": "2Gi", "ephemeral-storage": "256Mi"},
    }:
        raise DeploymentPolicyError(
            "structural worker resource budget differs from the approved budget"
        )
    if (
        pod.get("terminationGracePeriodSeconds") != 180
        or pod.get("volumes") != [{"name": "tmp", "emptyDir": {"sizeLimit": "128Mi"}}]
        # Bounded Kubernetes emptyDir mount; this does not access host temporary files.
        or container.get("volumeMounts") != [{"name": "tmp", "mountPath": "/tmp"}]  # nosec B108
    ):
        raise DeploymentPolicyError("structural worker storage and shutdown must remain bounded")
    labels = _pod_template(workload)["metadata"]["labels"]
    if labels.get("app.kubernetes.io/component") != "structural-worker":
        raise DeploymentPolicyError("structural worker requires its isolated component label")
    structural_policy = _named(documents, "NetworkPolicy", "windops-structural-egress")["spec"]
    if structural_policy.get("podSelector") != {
        "matchLabels": {"app.kubernetes.io/component": "structural-worker"}
    } or structural_policy.get("policyTypes") != ["Egress"]:
        raise DeploymentPolicyError("structural egress must select only structural workers")
    expected_egress = [
        {
            "to": [
                {
                    "namespaceSelector": {
                        "matchLabels": {"kubernetes.io/metadata.name": "kube-system"}
                    },
                    "podSelector": {"matchLabels": {"k8s-app": "kube-dns"}},
                }
            ],
            "ports": [{"protocol": "UDP", "port": 53}, {"protocol": "TCP", "port": 53}],
        },
        {
            "to": [
                {
                    "namespaceSelector": {
                        "matchLabels": {"windops.openai.com/structural-dependency-access": "true"}
                    },
                    "podSelector": {
                        "matchLabels": {"windops.openai.com/structural-dependency-access": "true"}
                    },
                }
            ],
            "ports": [{"protocol": "TCP", "port": port} for port in (5432, 6379, 9000)],
        },
    ]
    if structural_policy.get("egress") != expected_egress:
        raise DeploymentPolicyError(
            "structural egress may use only scoped DNS, PostgreSQL, Redis and MinIO"
        )
    # NetworkPolicy allows are additive: an extra matching policy would bypass this isolation.
    for document in documents:
        if document.get("kind") != "NetworkPolicy":
            continue
        name, policy = document["metadata"]["name"], document["spec"]
        if _selector_matches(policy.get("podSelector", {}), labels):
            if policy.get("ingress"):
                raise DeploymentPolicyError("structural worker cannot receive network ingress")
            if name != "windops-structural-egress" and policy.get("egress"):
                raise DeploymentPolicyError(
                    "additional policy grants structural worker network egress"
                )

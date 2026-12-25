"""Network policy, peer and selector checks for rendered manifests."""

from __future__ import annotations

import ipaddress
from typing import Any

from windops_backend.operations.deployment_resources import (
    DeploymentPolicyError,
    _mapping,
    _named,
    _sequence,
)


def _validate_network_peer(value: object, field: str) -> None:
    peer = _mapping(value, field)
    selectors = [key for key in ("namespaceSelector", "podSelector") if key in peer]
    if "ipBlock" not in peer and not selectors:
        raise DeploymentPolicyError(f"{field} must constrain a namespace, pod or CIDR")
    for selector_name in selectors:
        selector = _mapping(peer[selector_name], f"{field}.{selector_name}")
        match_labels = selector.get("matchLabels")
        if not isinstance(match_labels, dict) or not match_labels:
            raise DeploymentPolicyError(f"{field}.{selector_name} cannot select every target")
    if "ipBlock" in peer:
        block = _mapping(peer["ipBlock"], f"{field}.ipBlock")
        cidr = block.get("cidr")
        if not isinstance(cidr, str):
            raise DeploymentPolicyError(f"{field}.ipBlock.cidr must be a valid CIDR")
        try:
            network = ipaddress.ip_network(cidr, strict=True)
        except ValueError as exc:
            raise DeploymentPolicyError(f"{field}.ipBlock.cidr must be a valid CIDR") from exc
        minimum_prefix = 8 if network.version == 4 else 32
        if network.prefixlen < minimum_prefix:
            raise DeploymentPolicyError(f"{field}.ipBlock is too broad for production egress")


def _validate_network_rules(value: object, field: str, peer_key: str) -> None:
    rules = _sequence(value, field)
    if not rules:
        raise DeploymentPolicyError(f"{field} requires at least one rule")
    for rule_index, rule_value in enumerate(rules):
        rule = _mapping(rule_value, f"{field}[{rule_index}]")
        peer_values = rule.get(peer_key)
        if peer_values is None:
            raise DeploymentPolicyError(f"{field} requires explicit destinations or sources")
        peers = _sequence(peer_values, f"{field}[{rule_index}].{peer_key}")
        if not peers:
            raise DeploymentPolicyError(f"{field} requires explicit destinations or sources")
        for peer_index, peer in enumerate(peers):
            _validate_network_peer(peer, f"{field}[{rule_index}].{peer_key}[{peer_index}]")
        ports = _sequence(rule.get("ports"), f"{field}[{rule_index}].ports")
        if not ports:
            raise DeploymentPolicyError(f"{field} requires explicit ports")
        for port_index, port_value in enumerate(ports):
            port = _mapping(port_value, f"{field}[{rule_index}].ports[{port_index}]")
            protocol = port.get("protocol", "TCP")
            number = port.get("port")
            if protocol not in {"TCP", "UDP", "SCTP"}:
                raise DeploymentPolicyError(f"{field} contains an unsupported protocol")
            if "endPort" in port:
                raise DeploymentPolicyError(f"{field} cannot use port ranges")
            if not isinstance(number, int) or isinstance(number, bool) or not 1 <= number <= 65535:
                raise DeploymentPolicyError(f"{field} requires numeric ports from 1 to 65535")


def _validate_network_policy(
    documents: list[dict[str, Any]], *, hybrid: bool = False, document_parser: bool = False
) -> None:
    default_deny = _mapping(
        _named(documents, "NetworkPolicy", "windops-default-deny").get("spec"),
        "NetworkPolicy/windops-default-deny.spec",
    )
    if (
        default_deny.get("podSelector") != {}
        or set(default_deny.get("policyTypes", [])) != {"Ingress", "Egress"}
        or default_deny.get("ingress") not in (None, [])
        or default_deny.get("egress") not in (None, [])
    ):
        raise DeploymentPolicyError("windops-default-deny must deny all ingress and egress")

    ingress = _mapping(
        _named(documents, "NetworkPolicy", "windops-api-ingress").get("spec"),
        "NetworkPolicy/windops-api-ingress.spec",
    )
    if ingress.get("podSelector") != {
        "matchLabels": {"app.kubernetes.io/name": "windops-api"}
    } or ingress.get("policyTypes") != ["Ingress"]:
        raise DeploymentPolicyError("windops-api-ingress must select only API pods")
    _validate_network_rules(ingress.get("ingress"), "windops-api-ingress.ingress", "from")

    egress = _mapping(
        _named(documents, "NetworkPolicy", "windops-runtime-egress").get("spec"),
        "NetworkPolicy/windops-runtime-egress.spec",
    )
    if egress.get("podSelector") != {
        "matchExpressions": [
            {
                "key": "app.kubernetes.io/component",
                "operator": "NotIn",
                "values": ["care-worker"]
                + (["structural-worker"] if hybrid else [])
                + (["document-worker"] if document_parser else []),
            }
        ]
    } or egress.get("policyTypes") != ["Egress"]:
        raise DeploymentPolicyError(
            "windops-runtime-egress must exclude isolated worker pods"
            if hybrid
            else "windops-runtime-egress must exclude CARE worker pods"
        )
    _validate_network_rules(egress.get("egress"), "windops-runtime-egress.egress", "to")

    care_egress = _mapping(
        _named(documents, "NetworkPolicy", "windops-care-egress").get("spec"),
        "NetworkPolicy/windops-care-egress.spec",
    )
    if care_egress.get("podSelector") != {
        "matchLabels": {"app.kubernetes.io/component": "care-worker"}
    } or care_egress.get("policyTypes") != ["Egress"]:
        raise DeploymentPolicyError("windops-care-egress must select only CARE worker pods")
    _validate_network_rules(care_egress.get("egress"), "windops-care-egress.egress", "to")
    care_ports = {
        port["port"]
        for rule in _sequence(care_egress.get("egress"), "windops-care-egress.egress")
        for port in _sequence(_mapping(rule, "care egress rule").get("ports"), "care ports")
    }
    if care_ports != {53, 5432, 9000}:
        raise DeploymentPolicyError("windops-care-egress may use only DNS, PostgreSQL and MinIO")


def _selector_matches(selector: dict[str, Any], labels: dict[str, Any]) -> bool:
    if any(labels.get(key) != value for key, value in selector.get("matchLabels", {}).items()):
        return False
    for expression in selector.get("matchExpressions", []):
        key, operator = expression["key"], expression["operator"]
        present, value = key in labels, labels.get(key)
        values = expression.get("values", [])
        if operator == "In" and (not present or value not in values):
            return False
        if operator == "NotIn" and present and value in values:
            return False
        if operator == "Exists" and not present:
            return False
        if operator == "DoesNotExist" and present:
            return False
        if operator not in {"In", "NotIn", "Exists", "DoesNotExist"}:
            raise DeploymentPolicyError("unsupported network-policy selector operator")
    return True

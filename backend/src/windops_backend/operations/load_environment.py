"""Host and installed package evidence for both load measurement modes."""

from __future__ import annotations

import importlib.metadata
import os
import platform
from typing import Any

from windops_backend.operations.load_dataset import canonical_hash


def host_environment() -> dict[str, Any]:
    return {
        "os": platform.system(),
        "release": platform.release(),
        "machine": platform.machine(),
        "logical_cpus": os.cpu_count(),
        "python": platform.python_version(),
        "host_sha256": canonical_hash(platform.node()),
        "processor": platform.processor(),
    }


def installed_package_versions() -> dict[str, str]:
    packages = {}
    for distribution in importlib.metadata.distributions():
        # Distribution.version would read the same metadata a second time.
        metadata = distribution.metadata
        packages[metadata["Name"]] = metadata["Version"]
    return packages

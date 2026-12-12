"""Request models scoped to field work-order evidence commands."""

from pydantic import Field

from windops_backend.schema_operations import ArtifactUploadRequest, TaskCompletionRequest


class FieldTaskCompletionRequest(TaskCompletionRequest):
    expected_schema_version: str | None = Field(default=None, min_length=1, max_length=64)


class FieldArtifactUploadRequest(ArtifactUploadRequest):
    expected_schema_version: str | None = Field(default=None, min_length=1, max_length=64)

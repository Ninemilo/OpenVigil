import { asText } from "../utils.ts";
import {
  ProductionRuntimeError,
  requireProductionBackend,
  type ProductionBackendConfig,
  type ProductionBackendRelease,
} from "./config.ts";

export function observedReleaseFromHeaders(headers: Headers): ProductionBackendRelease | null {
  const releaseId = headers.get("x-windops-release-id")?.trim() ?? "";
  const commitSha = headers.get("x-windops-commit-sha")?.trim() ?? "";
  const imageDigest = headers.get("x-windops-image-digest")?.trim() ?? "";
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(releaseId) ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commitSha) ||
    !/^sha256:[0-9a-f]{64}$/.test(imageDigest) ||
    imageDigest === `sha256:${"0".repeat(64)}`
  ) {
    return null;
  }
  return { releaseId, commitSha, imageDigest };
}

export function releaseMismatch(
  observed: ProductionBackendRelease,
  config: ProductionBackendConfig,
): boolean {
  return (
    observed.releaseId !== config.expectedReleaseId ||
    observed.commitSha !== config.expectedCommitSha ||
    observed.imageDigest !== config.expectedImageDigest
  );
}

export async function probeProductionBackend(): Promise<{
  readonly configured: boolean;
  readonly reachable: boolean;
  readonly status: number | null;
  readonly latencyMs: number | null;
  readonly errorCode: string | null;
  readonly release: ProductionBackendRelease | null;
}> {
  let config: ReturnType<typeof requireProductionBackend>;
  try {
    config = requireProductionBackend();
  } catch (error) {
    return {
      configured: false,
      reachable: false,
      status: null,
      latencyMs: null,
      errorCode: error instanceof ProductionRuntimeError ? error.code : "BACKEND_NOT_CONFIGURED",
      release: null,
    };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await fetch(`${config.baseUrl}/api/v1/readyz`, {
      headers: { accept: "application/json" },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!response.ok) {
      return {
        configured: true,
        reachable: false,
        status: response.status,
        latencyMs: Date.now() - startedAt,
        errorCode: "BACKEND_NOT_READY",
        release: null,
      };
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = null;
    }
    const releaseValue =
      body && typeof body === "object" && "release" in body
        ? (body as { release?: unknown }).release
        : null;
    const releaseRecord =
      releaseValue && typeof releaseValue === "object"
        ? (releaseValue as Record<string, unknown>)
        : null;
    const release = releaseRecord
      ? observedReleaseFromHeaders(
          new Headers({
            "x-windops-release-id": asText(releaseRecord.release_id),
            "x-windops-commit-sha": asText(releaseRecord.commit_sha),
            "x-windops-image-digest": asText(releaseRecord.image_digest),
          }),
        )
      : null;
    if (!release) {
      return {
        configured: true,
        reachable: false,
        status: response.status,
        latencyMs: Date.now() - startedAt,
        errorCode: "BACKEND_RELEASE_IDENTITY_MISSING",
        release: null,
      };
    }
    if (releaseMismatch(release, config)) {
      return {
        configured: true,
        reachable: false,
        status: response.status,
        latencyMs: Date.now() - startedAt,
        errorCode: "BACKEND_RELEASE_MISMATCH",
        release,
      };
    }
    return {
      configured: true,
      reachable: true,
      status: response.status,
      latencyMs: Date.now() - startedAt,
      errorCode: null,
      release,
    };
  } catch (error) {
    return {
      configured: true,
      reachable: false,
      status: null,
      latencyMs: Date.now() - startedAt,
      errorCode:
        error instanceof DOMException && error.name === "AbortError"
          ? "BACKEND_TIMEOUT"
          : "BACKEND_UNAVAILABLE",
      release: null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

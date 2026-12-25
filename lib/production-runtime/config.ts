import { getWorkerEnv } from "../worker-env.ts";

export const OPENVIGIL_RUNTIME_MODES = ["demo", "production"] as const;
export type OpenVigilRuntimeMode = (typeof OPENVIGIL_RUNTIME_MODES)[number];
export const OPENVIGIL_BACKEND_AUTH_MODES = ["sites_delegation", "service_token"] as const;
export type OpenVigilBackendAuthMode = (typeof OPENVIGIL_BACKEND_AUTH_MODES)[number];

const DEFAULT_BACKEND_TIMEOUT_MS = 8_000;
const MIN_BACKEND_TIMEOUT_MS = 1_000;
const MAX_BACKEND_TIMEOUT_MS = 30_000;

export class ProductionRuntimeError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 503) {
    super(message);
    this.name = "ProductionRuntimeError";
    this.code = code;
    this.status = status;
  }
}

export interface ProductionBackendConfig {
  readonly mode: OpenVigilRuntimeMode;
  readonly authMode: OpenVigilBackendAuthMode;
  readonly baseUrl: string | null;
  readonly apiToken: string | null;
  readonly delegationSecret: string | null;
  readonly timeoutMs: number;
  readonly expectedReleaseId: string | null;
  readonly expectedCommitSha: string | null;
  readonly expectedImageDigest: string | null;
}

export interface ProductionBackendRelease {
  readonly releaseId: string;
  readonly commitSha: string;
  readonly imageDigest: string;
}

function processValue(name: string): string | undefined {
  if (typeof process === "undefined") return undefined;
  return process.env[name];
}

function configuredValue(name: keyof ReturnType<typeof getWorkerEnv>): string | undefined {
  const workerValue = getWorkerEnv()[name];
  return typeof workerValue === "string" ? workerValue : processValue(String(name));
}

function runtimeMode(value: string | undefined): OpenVigilRuntimeMode {
  const normalized = value?.trim().toLowerCase() || "demo";
  if (!OPENVIGIL_RUNTIME_MODES.includes(normalized as OpenVigilRuntimeMode)) {
    throw new ProductionRuntimeError(
      "INVALID_RUNTIME_MODE",
      `WINDOPS_RUNTIME_MODE must be one of ${OPENVIGIL_RUNTIME_MODES.join(", ")}.`,
      500,
    );
  }
  return normalized as OpenVigilRuntimeMode;
}

function backendAuthMode(
  value: string | undefined,
  runtime: OpenVigilRuntimeMode,
): OpenVigilBackendAuthMode {
  const normalized = value?.trim().toLowerCase() || "sites_delegation";
  if (!OPENVIGIL_BACKEND_AUTH_MODES.includes(normalized as OpenVigilBackendAuthMode)) {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_AUTH_MODE",
      `WINDOPS_BACKEND_AUTH_MODE must be one of ${OPENVIGIL_BACKEND_AUTH_MODES.join(", ")}.`,
      500,
    );
  }
  if (runtime === "production" && normalized !== "sites_delegation") {
    throw new ProductionRuntimeError(
      "INSECURE_BACKEND_AUTH_MODE",
      "Production mode requires per-user Sites delegation.",
      500,
    );
  }
  return normalized as OpenVigilBackendAuthMode;
}

function backendTimeout(value: string | undefined): number {
  if (!value) return DEFAULT_BACKEND_TIMEOUT_MS;
  if (!/^\d+$/.test(value)) {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_TIMEOUT",
      "WINDOPS_BACKEND_REQUEST_TIMEOUT_MS must be an integer number of milliseconds.",
      500,
    );
  }
  const parsed = Number(value);
  if (parsed < MIN_BACKEND_TIMEOUT_MS || parsed > MAX_BACKEND_TIMEOUT_MS) {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_TIMEOUT",
      `WINDOPS_BACKEND_REQUEST_TIMEOUT_MS must be between ${MIN_BACKEND_TIMEOUT_MS} and ${MAX_BACKEND_TIMEOUT_MS}.`,
      500,
    );
  }
  return parsed;
}

function normalizedBackendUrl(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
): string | null {
  const candidate = value?.trim();
  if (!candidate) return null;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_URL",
      "WINDOPS_BACKEND_BASE_URL must be an absolute HTTP(S) URL.",
      500,
    );
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_URL",
      "WINDOPS_BACKEND_BASE_URL must not contain credentials, a query, or a fragment.",
      500,
    );
  }
  if (mode === "production" && url.protocol !== "https:") {
    throw new ProductionRuntimeError(
      "INSECURE_BACKEND_URL",
      "Production mode requires an HTTPS WINDOPS_BACKEND_BASE_URL.",
      500,
    );
  }
  return url.toString().replace(/\/$/, "");
}

function normalizedToken(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
  authMode: OpenVigilBackendAuthMode,
): string | null {
  const token = value?.trim() || null;
  if (
    mode === "production" &&
    authMode === "service_token" &&
    (!token || token.length < 32 || /replace|change-me|development|example/i.test(token))
  ) {
    throw new ProductionRuntimeError(
      "INVALID_BACKEND_TOKEN",
      "Production mode requires a non-example backend service token of at least 32 characters.",
      500,
    );
  }
  return token;
}

function normalizedDelegationSecret(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
  authMode: OpenVigilBackendAuthMode,
): string | null {
  const secret = value?.trim() || null;
  if (
    mode === "production" &&
    authMode === "sites_delegation" &&
    (!secret || secret.length < 48 || /replace|change-me|development|example/i.test(secret))
  ) {
    throw new ProductionRuntimeError(
      "INVALID_DELEGATION_SECRET",
      "Production mode requires a non-example gateway delegation secret of at least 48 characters.",
      500,
    );
  }
  return secret;
}

function normalizedExpectedReleaseId(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
): string | null {
  const releaseId = value?.trim() || null;
  if (
    mode === "production" &&
    (!releaseId ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(releaseId) ||
      /replace|change-me|development|unknown|unreleased|example/i.test(releaseId))
  ) {
    throw new ProductionRuntimeError(
      "INVALID_EXPECTED_RELEASE_ID",
      "Production mode requires the immutable backend release ID.",
      500,
    );
  }
  return releaseId;
}

function normalizedExpectedImageDigest(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
): string | null {
  const digest = value?.trim() || null;
  if (
    mode === "production" &&
    (!digest || !/^sha256:[0-9a-f]{64}$/.test(digest) || digest === `sha256:${"0".repeat(64)}`)
  ) {
    throw new ProductionRuntimeError(
      "INVALID_EXPECTED_IMAGE_DIGEST",
      "Production mode requires the approved non-placeholder backend image digest.",
      500,
    );
  }
  return digest;
}

function normalizedExpectedCommitSha(
  value: string | undefined,
  mode: OpenVigilRuntimeMode,
): string | null {
  const commitSha = value?.trim() || null;
  if (
    mode === "production" &&
    (!commitSha ||
      !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(commitSha) ||
      /^(?:0{40}|0{64})$/.test(commitSha))
  ) {
    throw new ProductionRuntimeError(
      "INVALID_EXPECTED_COMMIT_SHA",
      "Production mode requires the approved full backend commit SHA.",
      500,
    );
  }
  return commitSha;
}

export function getProductionBackendConfig(): ProductionBackendConfig {
  const mode = runtimeMode(configuredValue("WINDOPS_RUNTIME_MODE"));
  const authMode = backendAuthMode(configuredValue("WINDOPS_BACKEND_AUTH_MODE"), mode);
  const baseUrl = normalizedBackendUrl(configuredValue("WINDOPS_BACKEND_BASE_URL"), mode);
  const apiToken = normalizedToken(configuredValue("WINDOPS_BACKEND_API_TOKEN"), mode, authMode);
  const delegationSecret = normalizedDelegationSecret(
    configuredValue("WINDOPS_BACKEND_DELEGATION_SECRET"),
    mode,
    authMode,
  );
  const timeoutMs = backendTimeout(configuredValue("WINDOPS_BACKEND_REQUEST_TIMEOUT_MS"));
  const expectedReleaseId = normalizedExpectedReleaseId(
    configuredValue("WINDOPS_BACKEND_EXPECTED_RELEASE_ID"),
    mode,
  );
  const expectedCommitSha = normalizedExpectedCommitSha(
    configuredValue("WINDOPS_BACKEND_EXPECTED_COMMIT_SHA"),
    mode,
  );
  const expectedImageDigest = normalizedExpectedImageDigest(
    configuredValue("WINDOPS_BACKEND_EXPECTED_IMAGE_DIGEST"),
    mode,
  );
  if (mode === "production" && !baseUrl) {
    throw new ProductionRuntimeError(
      "BACKEND_NOT_CONFIGURED",
      "Production mode requires WINDOPS_BACKEND_BASE_URL.",
      500,
    );
  }
  return {
    mode,
    authMode,
    baseUrl,
    apiToken,
    delegationSecret,
    timeoutMs,
    expectedReleaseId,
    expectedCommitSha,
    expectedImageDigest,
  };
}

export function requireProductionBackend(): ProductionBackendConfig & {
  readonly baseUrl: string;
} {
  const config = getProductionBackendConfig();
  if (!config.baseUrl) {
    throw new ProductionRuntimeError(
      "BACKEND_NOT_CONFIGURED",
      "The production backend URL is not configured.",
    );
  }
  return { ...config, baseUrl: config.baseUrl };
}

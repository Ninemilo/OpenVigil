import {
  getProductionBackendConfig,
  ProductionRuntimeError,
  requireProductionBackend,
  type ProductionBackendConfig,
} from "./production-runtime/config.ts";
import { forwardedHeaders } from "./production-runtime/delegation.ts";
import { observedReleaseFromHeaders, releaseMismatch } from "./production-runtime/release.ts";

export {
  getProductionBackendConfig,
  OPENVIGIL_BACKEND_AUTH_MODES,
  OPENVIGIL_RUNTIME_MODES,
  ProductionRuntimeError,
  requireProductionBackend,
  type OpenVigilBackendAuthMode,
  type OpenVigilRuntimeMode,
  type ProductionBackendConfig,
  type ProductionBackendRelease,
} from "./production-runtime/config.ts";
export { probeProductionBackend } from "./production-runtime/release.ts";

const MAX_GATEWAY_BODY_BYTES = 2 * 1024 * 1024;
const FIELD_EVIDENCE_COMMAND =
  /^\/api\/v1\/work-orders\/[^/]+\/tasks\/[^/]+\/(?:complete|artifacts\/presign)$/;
export const PREDICTIVE_ASSESSMENT_RUN_TIMEOUT_MS = 30_000;
// The API bounds fresh claim/source validation at ten seconds. Leave time for
// the graph read and response without truncating that governed verification.
export const KNOWLEDGE_GRAPH_READ_TIMEOUT_MS = 15_000;

const pathTimeoutsMs = new Map<string, number>([
  ["/api/v1/events/stream", 30_000],
  ["/api/v1/predictive-assessments/run", PREDICTIVE_ASSESSMENT_RUN_TIMEOUT_MS],
]);

const allowedGatewayPaths = [
  /^\/api\/v1\/(?:healthz|readyz)$/,
  /^\/api\/v1\/session$/,
  /^\/api\/v1\/(?:tools|catalog)$/,
  /^\/api\/v1\/dashboard$/,
  /^\/api\/v1\/(?:tower-components|tendon-assemblies|sensor-channels|prestress-observations)$/,
  /^\/api\/v1\/structural-records(?:\/uploads\/presign)?$/,
  /^\/api\/v1\/structural-analyses(?:\/[A-Za-z0-9-]{36})?$/,
  /^\/api\/v1\/health-baselines(?:\/[A-Za-z0-9-]{36})?$/,
  /^\/api\/v1\/engineering-claims(?:\/[A-Za-z0-9-]{36}(?:\/review)?)?$/,
  /^\/api\/v1\/structural-missions(?:\/[A-Za-z0-9._:-]{3,40})?$/,
  /^\/api\/v1\/structural-work-orders\/[A-Za-z0-9._:-]{3,40}(?:\/health-review|\/retests(?:\/uploads\/presign)?)?$/,
  /^\/api\/v1\/structural-cases(?:\/[A-Za-z0-9._:-]{3,40}\/review)?$/,
  /^\/api\/v1\/turbines\/[A-Za-z0-9._:-]+\/(?:tower-components|structural-health)$/,
  /^\/api\/v1\/turbines(?:\/[^/]+(?:\/(?:scada|health|twin-profile(?:\/artifacts\/(?:presign|view))?))?)?$/,
  /^\/api\/v1\/alarms(?:\/[^/]+)?$/,
  /^\/api\/v1\/missions(?:\/batch|\/[^/]+(?:\/(?:approvals|comments))?)?$/,
  /^\/api\/v1\/decisions$/,
  /^\/api\/v1\/agent-executions$/,
  /^\/api\/v1\/observability\/agent-executions\/24h$/,
  /^\/api\/v1\/events(?:\/stream)?$/,
  /^\/api\/v1\/ingest\/sources$/,
  /^\/api\/v1\/health\/assessments$/,
  /^\/api\/v1\/work-orders(?:\/[^/]+(?:\/schedule|\/tasks\/[^/]+\/(?:complete|artifacts\/presign))?)?$/,
  /^\/api\/v1\/resources(?:\/reassignments|\/[^/]+\/stock-adjustments)?$/,
  /^\/api\/v1\/platform\/(?:configurations|configuration-status|data-sources|data-contracts)$/,
  /^\/api\/v1\/platform\/(?:configuration-security-audits|data-source-security-audits)\/[^/]+\/rotation-confirmation$/,
  /^\/api\/v1\/knowledge\/(?:documents(?:\/uploads\/presign|\/[^/]+)?|cases)$/,
  /^\/api\/v1\/knowledge\/documents\/[A-Za-z0-9._-]+\/(?:passages|source)$/,
  /^\/api\/v1\/knowledge\/passages\/[A-Za-z0-9-]{36}$/,
  /^\/api\/v1\/knowledge\/passages\/[A-Za-z0-9-]{36}\/numeric-review(?:\/decision)?$/,
  /^\/api\/v1\/knowledge\/parser-capabilities$/,
  /^\/api\/v1\/models(?:\/uploads\/presign|\/deployments\/[^/]+\/activate|\/[^/]+(?:\/deployments|\/rollback)?)?$/,
  /^\/api\/v1\/models\/deployments\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/anomaly-predictions\/run$/,
  /^\/api\/v1\/model-predictions\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/alert-evaluation$/,
  /^\/api\/v1\/predictive-assessments(?:\/run)?$/,
  /^\/api\/v1\/agents(?:\/[^/]+\/(?:commands|releases))?$/,
  /^\/api\/v1\/agent-tools$/,
  /^\/api\/v1\/(?:diagnoses|maintenance-plans|digital-twin|reports(?:\/[^/]+)?|data-catalog)$/,
  /^\/api\/v1\/scada\/(?:history|ingest|measurements|sample-count)$/,
  /^\/api\/v1\/knowledge-graph(?:\/.*)?$/,
  /^\/api\/v1\/benchmarks\/(?:datasets(?:\/[^/]+\/events)?|evaluations(?:\/[^/]+\/(?:results|exports))?|diagnoses|replay-runs\/[^/]+\/curve)$/,
] as const;

const migratedProductionApiPrefixes = [
  "/api/backend/",
  "/api/knowledge-graph",
  "/api/alarms",
  "/api/missions",
  "/api/decisions",
  "/api/work-orders",
  "/api/resources",
  "/api/reports",
] as const;

const migratedProductionApiExactPaths = [
  "/api/runtime",
  "/api/weather",
  "/api/agent-events",
  "/api/scada-history",
  "/api/scada-measurements",
  "/api/health-assessments",
  "/api/turbines",
  "/api/knowledge-documents",
  "/api/knowledge-assistant",
  "/api/model-registry",
  "/api/predictive-assessments",
  "/api/agents",
  "/api/agent-tools",
  "/api/diagnoses",
  "/api/maintenance-plans",
  "/api/digital-twin",
  "/api/data-catalog",
] as const;

export function productionBackendRequestTimeoutMs(
  backendPath: string,
  configuredTimeoutMs: number,
  method = "GET",
): number {
  if (
    method === "GET" &&
    (backendPath === "/api/v1/knowledge-graph" ||
      backendPath.startsWith("/api/v1/knowledge-graph/"))
  ) {
    return Math.max(configuredTimeoutMs, KNOWLEDGE_GRAPH_READ_TIMEOUT_MS);
  }
  return pathTimeoutsMs.get(backendPath) ?? configuredTimeoutMs;
}

export function isAllowedProductionGatewayPath(path: string): boolean {
  return allowedGatewayPaths.some((pattern) => pattern.test(path));
}

export function isAllowedProductionGatewayRequest(method: string, path: string): boolean {
  if (!isAllowedProductionGatewayPath(path)) return false;
  const numericReview = path.match(
    /^\/api\/v1\/knowledge\/passages\/[A-Za-z0-9-]{36}\/numeric-review(\/decision)?$/,
  );
  if (numericReview) {
    return numericReview[1]
      ? method.toUpperCase() === "POST"
      : ["GET", "POST"].includes(method.toUpperCase());
  }
  const structuralMethods: readonly [RegExp, readonly string[]][] = [
    [/^\/api\/v1\/engineering-claims$/, ["POST"]],
    [/^\/api\/v1\/structural-missions$/, ["POST"]],
    [/^\/api\/v1\/structural-missions\/[A-Za-z0-9._:-]{3,40}$/, ["GET"]],
    [/^\/api\/v1\/structural-work-orders\/[A-Za-z0-9._:-]{3,40}$/, ["GET"]],
    [
      /^\/api\/v1\/structural-work-orders\/[A-Za-z0-9._:-]{3,40}\/(?:health-review|retests(?:\/uploads\/presign)?)$/,
      ["POST"],
    ],
    [/^\/api\/v1\/structural-cases$/, ["GET"]],
    [/^\/api\/v1\/structural-cases\/[A-Za-z0-9._:-]{3,40}\/review$/, ["POST"]],
    [/^\/api\/v1\/engineering-claims\/[A-Za-z0-9-]{36}$/, ["GET"]],
    [/^\/api\/v1\/engineering-claims\/[A-Za-z0-9-]{36}\/review$/, ["POST"]],
    [
      /^\/api\/v1\/(?:tower-components|tendon-assemblies|sensor-channels|prestress-observations|health-baselines|structural-analyses)$/,
      ["POST"],
    ],
    [/^\/api\/v1\/structural-records$/, ["GET", "POST"]],
    [/^\/api\/v1\/structural-records\/uploads\/presign$/, ["POST"]],
    [/^\/api\/v1\/(?:structural-analyses|health-baselines)\/[A-Za-z0-9-]{36}$/, ["GET"]],
    [/^\/api\/v1\/turbines\/[A-Za-z0-9._:-]+\/(?:tower-components|structural-health)$/, ["GET"]],
  ];
  const structuralRule = structuralMethods.find(([pattern]) => pattern.test(path));
  if (structuralRule) return structuralRule[1].includes(method.toUpperCase());
  if (
    /^\/api\/v1\/knowledge\/(?:parser-capabilities|documents\/[A-Za-z0-9._-]+\/(?:passages|source)|passages\/[A-Za-z0-9-]{36})$/.test(
      path,
    )
  )
    return method.toUpperCase() === "GET";
  if (
    /^\/api\/v1\/(?:models\/deployments\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/anomaly-predictions\/run|model-predictions\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/alert-evaluation)$/.test(
      path,
    )
  ) {
    return method.toUpperCase() === "POST";
  }
  if (/^\/api\/v1\/benchmarks\/evaluations\/[^/]+\/exports$/.test(path)) {
    return method.toUpperCase() === "POST";
  }
  if (path.startsWith("/api/v1/benchmarks/")) {
    return method.toUpperCase() === "GET";
  }
  if (
    /^\/api\/v1\/platform\/(?:configuration-security-audits|data-source-security-audits)\/[^/]+\/rotation-confirmation$/.test(
      path,
    )
  ) {
    return method.toUpperCase() === "POST";
  }
  return true;
}

function errorResponse(error: ProductionRuntimeError): Response {
  return Response.json(
    {
      data: null,
      error: { code: error.code, message: error.message },
      meta: { runtimeMode: "production", fixtureFallback: false },
    },
    { status: error.status, headers: { "cache-control": "no-store" } },
  );
}

/**
 * Fail closed in production until a route has been migrated to the Python
 * backend. This prevents deterministic fixtures from masquerading as live
 * operational data when WINDOPS_RUNTIME_MODE=production.
 */
export function enforceProductionRequestBoundary(request: Request): Response | null {
  let config: ProductionBackendConfig;
  try {
    config = getProductionBackendConfig();
  } catch (error) {
    return errorResponse(
      error instanceof ProductionRuntimeError
        ? error
        : new ProductionRuntimeError(
            "INVALID_PRODUCTION_CONFIGURATION",
            "Production configuration is invalid.",
            500,
          ),
    );
  }
  if (config.mode !== "production") return null;

  const pathname = new URL(request.url).pathname;
  if (pathname.startsWith("/ws/")) {
    return errorResponse(
      new ProductionRuntimeError(
        "PRODUCTION_REALTIME_NOT_MIGRATED",
        "The deterministic WebSocket stream is disabled in production mode.",
      ),
    );
  }
  if (
    pathname.startsWith("/api/") &&
    !migratedProductionApiExactPaths.includes(
      pathname as (typeof migratedProductionApiExactPaths)[number],
    ) &&
    !migratedProductionApiPrefixes.some(
      (prefix) =>
        pathname === prefix || pathname.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`),
    )
  ) {
    return errorResponse(
      new ProductionRuntimeError(
        "PRODUCTION_ROUTE_NOT_MIGRATED",
        `The ${pathname} API has not yet been migrated to the production backend; fixture fallback is disabled.`,
      ),
    );
  }
  return null;
}

function responseHeaders(upstream: Response): Headers {
  const headers = new Headers();
  for (const name of [
    "content-type",
    "cache-control",
    "etag",
    "last-modified",
    "retry-after",
    "idempotency-replayed",
    "x-accel-buffering",
    "x-windops-release-id",
    "x-windops-commit-sha",
    "x-windops-image-digest",
  ]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set("x-windops-backend", "python-fastapi");
  headers.set("x-content-type-options", "nosniff");
  return headers;
}

export async function proxyProductionBackendRequest(
  request: Request,
  backendPath: string,
): Promise<Response> {
  if (!isAllowedProductionGatewayRequest(request.method, backendPath)) {
    return errorResponse(
      new ProductionRuntimeError(
        "BACKEND_PATH_NOT_ALLOWED",
        "The requested backend path is not exposed by the production gateway.",
        404,
      ),
    );
  }

  if (
    /^\/api\/v1\/(?:models\/deployments\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/anomaly-predictions\/run|model-predictions\/[A-Za-z0-9][A-Za-z0-9._-]{2,63}\/alert-evaluation)$/.test(
      backendPath,
    )
  ) {
    const idempotencyKey = request.headers.get("idempotency-key")?.trim() ?? "";
    if (
      backendPath.endsWith("/anomaly-predictions/run") &&
      request.headers.get("content-type")?.split(";", 1)[0]?.trim() !== "application/json"
    ) {
      return errorResponse(
        new ProductionRuntimeError(
          "INVALID_ANOMALY_COMMAND_CONTENT_TYPE",
          "Governed anomaly commands require an application/json request body.",
          415,
        ),
      );
    }
    if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return errorResponse(
        new ProductionRuntimeError(
          "INVALID_ANOMALY_COMMAND_IDEMPOTENCY_KEY",
          "Governed anomaly commands require an Idempotency-Key of 8 to 128 characters.",
          400,
        ),
      );
    }
  }

  const expectedSubject = request.headers.get("x-windops-expected-subject");
  if (
    expectedSubject !== null &&
    request.method === "POST" &&
    FIELD_EVIDENCE_COMMAND.test(backendPath)
  ) {
    const subject = request.headers.get("oai-authenticated-user-id")?.trim();
    if (!subject) {
      return errorResponse(
        new ProductionRuntimeError(
          "UNAUTHENTICATED",
          "A Sites authenticated user is required.",
          401,
        ),
      );
    }
    if (expectedSubject !== subject) {
      return errorResponse(
        new ProductionRuntimeError(
          "FIELD_DRAFT_SUBJECT_CHANGED",
          "This evidence was saved under a different account.",
          409,
        ),
      );
    }
  }

  let config: ReturnType<typeof requireProductionBackend>;
  try {
    config = requireProductionBackend();
  } catch (error) {
    return errorResponse(
      error instanceof ProductionRuntimeError
        ? error
        : new ProductionRuntimeError(
            "BACKEND_NOT_CONFIGURED",
            "The production backend is not configured.",
          ),
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_GATEWAY_BODY_BYTES) {
    return errorResponse(
      new ProductionRuntimeError(
        "BACKEND_REQUEST_TOO_LARGE",
        `Gateway request bodies are limited to ${MAX_GATEWAY_BODY_BYTES} bytes.`,
        413,
      ),
    );
  }

  const method = request.method.toUpperCase();
  const body = method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();
  if (body && body.byteLength > MAX_GATEWAY_BODY_BYTES) {
    return errorResponse(
      new ProductionRuntimeError(
        "BACKEND_REQUEST_TOO_LARGE",
        `Gateway request bodies are limited to ${MAX_GATEWAY_BODY_BYTES} bytes.`,
        413,
      ),
    );
  }

  const sourceUrl = new URL(request.url);
  const requestTarget = `${backendPath}${sourceUrl.search}`;
  const upstreamUrl = `${config.baseUrl}${requestTarget}`;
  let headers: Headers;
  try {
    headers = await forwardedHeaders(request, config, requestTarget, body);
  } catch (error) {
    return errorResponse(
      error instanceof ProductionRuntimeError
        ? error
        : new ProductionRuntimeError("UNAUTHENTICATED", "Authentication is required.", 401),
    );
  }
  const controller = new AbortController();
  const requestTimeoutMs = productionBackendRequestTimeoutMs(backendPath, config.timeoutMs, method);
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs);
  try {
    const upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      redirect: "manual",
      signal: controller.signal,
    });
    const observedRelease = observedReleaseFromHeaders(upstream.headers);
    if (!observedRelease) {
      return errorResponse(
        new ProductionRuntimeError(
          "BACKEND_RELEASE_IDENTITY_MISSING",
          "The production backend did not provide a valid immutable release identity.",
        ),
      );
    }
    if (releaseMismatch(observedRelease, config)) {
      return errorResponse(
        new ProductionRuntimeError(
          "BACKEND_RELEASE_MISMATCH",
          "The production backend release does not match the approved Sites configuration.",
        ),
      );
    }
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders(upstream),
    });
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === "AbortError";
    return errorResponse(
      new ProductionRuntimeError(
        timedOut ? "BACKEND_TIMEOUT" : "BACKEND_UNAVAILABLE",
        timedOut
          ? "The production backend did not respond before the configured deadline."
          : "The production backend is unavailable.",
        503,
      ),
    );
  } finally {
    clearTimeout(timeout);
  }
}

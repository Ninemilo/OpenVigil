import { ProductionRuntimeError, type ProductionBackendConfig } from "./config.ts";

function correlationId(request: Request): string {
  return (
    request.headers.get("x-correlation-id") ??
    request.headers.get("x-request-id") ??
    crypto.randomUUID()
  );
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const value of bytes) binary += String.fromCharCode(value);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function encodedJson(value: unknown): string {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function sha256Hex(value: ArrayBuffer | undefined): Promise<string> {
  const bytes = value ? new Uint8Array(value) : new Uint8Array();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

async function sitesDelegationToken(
  request: Request,
  config: ProductionBackendConfig,
  requestTarget: string,
  body: ArrayBuffer | undefined,
): Promise<string> {
  const subject = request.headers.get("oai-authenticated-user-id")?.trim();
  if (!subject || !config.delegationSecret) {
    throw new ProductionRuntimeError(
      "UNAUTHENTICATED",
      subject
        ? "The Sites delegation secret is not configured."
        : "A Sites authenticated user is required.",
      401,
    );
  }
  const now = Math.floor(Date.now() / 1000);
  const email = request.headers.get("oai-authenticated-user-email")?.trim() || undefined;
  const header = encodedJson({ alg: "HS256", typ: "JWT" });
  const payload = encodedJson({
    iss: "windops-sites-gateway",
    aud: "windops-python-backend",
    sub: subject,
    email,
    iat: now,
    exp: now + 60,
    jti: crypto.randomUUID(),
    method: request.method.toUpperCase(),
    target: requestTarget,
    body_sha256: await sha256Hex(body),
  });
  const unsigned = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(config.delegationSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

export async function forwardedHeaders(
  request: Request,
  config: ProductionBackendConfig,
  requestTarget: string,
  body: ArrayBuffer | undefined,
): Promise<Headers> {
  const bearer =
    config.authMode === "sites_delegation"
      ? await sitesDelegationToken(request, config, requestTarget, body)
      : config.apiToken;
  if (!bearer) {
    throw new ProductionRuntimeError(
      "UNAUTHENTICATED",
      "The backend service token is not configured.",
      401,
    );
  }
  const headers = new Headers({
    accept: request.headers.get("accept") ?? "application/json",
    authorization: `Bearer ${bearer}`,
    "x-correlation-id": correlationId(request),
    "x-windops-runtime-mode": "production",
  });
  for (const name of [
    "content-type",
    "idempotency-key",
    "if-match",
    "last-event-id",
    "traceparent",
    "tracestate",
  ]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const userId = request.headers.get("oai-authenticated-user-id");
  const userEmail = request.headers.get("oai-authenticated-user-email");
  if (userId) headers.set("x-windops-user-id", userId);
  if (userEmail) headers.set("x-windops-user-email", userEmail);
  return headers;
}

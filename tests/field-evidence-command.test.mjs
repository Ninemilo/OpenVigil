import assert from "node:assert/strict";
import test from "node:test";
import {
  fieldCompletionReceipt,
  readFieldWorkOrder,
  sendFieldEvidence,
} from "../lib/field-evidence-command.ts";

const uri = "minio://test/work-orders/WO-field/tasks/task-field/evidence.json";
const digest = "6".repeat(64);
const entry = {
  key: ["field-actor", "WO-field", "task-field"],
  schemaVersion: "schema-v1",
  input: { digest },
  command: { artifactUri: uri },
};
const response = {
  work_order_id: "WO-field",
  task_id: "task-field",
  task_status: "completed",
  schema_version: "schema-v1",
  already_completed: false,
  evidence: { artifact_uri: uri, artifact_sha256: digest, verified_by: "field-actor" },
};

test("receipt must match the order, task, measurement version, original object and subject", () => {
  assert.deepEqual(fieldCompletionReceipt(response, entry), { digest });
  for (const field of ["work_order_id", "task_id", "task_status", "schema_version"]) {
    assert.throws(() => fieldCompletionReceipt({ ...response, [field]: "different" }, entry), {
      code: "FIELD_COMMAND_RESULT_UNKNOWN",
    });
  }
  for (const field of ["artifact_uri", "artifact_sha256", "verified_by"]) {
    const evidence = { ...response.evidence, [field]: "different" };
    assert.throws(() => fieldCompletionReceipt({ ...response, evidence }, entry), {
      code: "FIELD_COMMAND_RESULT_UNKNOWN",
    });
  }
});

test("an already-completed task is a conflict rather than a receipt for the pending upload", () => {
  assert.deepEqual(
    fieldCompletionReceipt({ ...response, evidence: undefined, already_completed: true }, entry),
    { conflict: true },
  );
});

const [subject, orderId, taskId] = entry.key;
const orderPath = `/api/backend/work-orders/${orderId}`;
const taskPath = `${orderPath}/tasks/${taskId}`;
const uploadUrl = "https://objects.example.test/field-evidence";
const session = { subject, capabilities: ["work_order.task.complete"] };
const task = { task_id: taskId, status: "pending", schema_version: entry.schemaVersion };
const order = { work_order_id: orderId, status: "scheduled", tasks: [task] };
const grant = {
  work_order_id: orderId,
  task_id: taskId,
  schema_version: entry.schemaVersion,
  upload_url: uploadUrl,
  artifact_uri: uri,
  expires_at: "2099-01-01T00:00:00Z",
  required_headers: { "content-type": "application/json" },
};
const evidenceBytes = '{"source":"field-test","temperature_c":43.5}';
const measurement = { temperature_c: 43.5 };
const result = "轴承复测完成";
const uploadKey = "field-upload-test-key";
const completeKey = "field-completion-test-key";

function draft(initialCommand = { uploadKey, completeKey, artifactUri: null }) {
  let stored = {
    ...entry,
    revision: 4,
    command: initialCommand,
    input: {
      ...entry.input,
      file: new Blob([evidenceBytes], { type: "application/json" }),
      fileName: "evidence.json",
      contentType: "application/json",
      result,
      measurement,
    },
  };
  const change = async (key, operation) => {
    assert.deepEqual(key, entry.key);
    const next = operation(structuredClone(stored));
    if (next !== undefined) stored = structuredClone(next);
    return next;
  };
  return {
    send: (onUploaded, signal = new AbortController().signal) =>
      sendFieldEvidence(entry.key, signal, onUploaded, change),
    read: () => structuredClone(stored),
    takeOver: () => {
      assert.ok(stored.lease.expiresAt <= Date.now());
      stored = { ...stored, lease: { owner: "another-tab", expiresAt: Date.now() + 20_000 } };
    },
  };
}

function fieldRoutes(t, overrides = {}) {
  const calls = [];
  const routes = {
    "/api/backend/session": () => Response.json(session),
    [orderPath]: () => Response.json(order),
    [`${taskPath}/artifacts/presign`]: () => Response.json(grant),
    [uploadUrl]: () => new Response(null, { status: 200 }),
    [`${taskPath}/complete`]: () => Response.json(response),
    ...overrides,
  };
  t.mock.method(globalThis, "fetch", async (path, init) => {
    const call = { path: String(path), ...init, headers: new Headers(init?.headers) };
    calls.push(call);
    assert.ok(routes[call.path], `Unexpected request to ${call.path}`);
    return routes[call.path](call);
  });
  return calls;
}

test("sends the original Blob and records its verified completion under the authorized subject", async (t) => {
  const calls = fieldRoutes(t);
  const queue = draft();
  let uploaded;
  const completed = await queue.send((saved) => {
    uploaded = saved;
  });
  assert.deepEqual(
    calls.map((call) => call.path),
    [
      "/api/backend/session",
      orderPath,
      `${taskPath}/artifacts/presign`,
      "/api/backend/session",
      orderPath,
      uploadUrl,
      `${taskPath}/complete`,
    ],
  );
  const [, , presign, , , put, complete] = calls;
  assert.deepEqual(JSON.parse(presign.body), {
    file_name: "evidence.json",
    content_type: "application/json",
    artifact_sha256: digest,
    expected_schema_version: entry.schemaVersion,
  });
  assert.equal(presign.headers.get("idempotency-key"), uploadKey);
  assert.equal(presign.headers.get("x-windops-expected-subject"), subject);
  assert.equal(put.method, "PUT");
  assert.equal(put.credentials, "omit");
  assert.equal(put.redirect, "error");
  assert.equal(put.headers.get("content-type"), "application/json");
  assert.equal(put.headers.has("x-windops-expected-subject"), false);
  assert.equal(await put.body.text(), evidenceBytes);
  assert.equal(uploaded.command.artifactUri, uri);
  assert.equal(complete.headers.get("idempotency-key"), completeKey);
  assert.equal(complete.headers.get("x-windops-expected-subject"), subject);
  assert.deepEqual(JSON.parse(complete.body), {
    artifact_uri: uri,
    artifact_sha256: digest,
    result,
    measurement,
    expected_schema_version: entry.schemaVersion,
  });
  assert.deepEqual(completed, {
    key: entry.key,
    schemaVersion: entry.schemaVersion,
    revision: 5,
    receipt: { digest },
  });
  assert.deepEqual(queue.read(), completed);
});

test("a suspended tab stops before starting a write if another tab takes its lease", async (t) => {
  for (const [step, scopeRead, nextWrite] of [
    ["presign", 1, `${taskPath}/artifacts/presign`],
    ["upload", 2, uploadUrl],
    ["complete", null, `${taskPath}/complete`],
  ]) {
    await t.test(step, async (t) => {
      const queue = draft();
      let now = Date.now();
      let reads = 0;
      t.mock.method(Date, "now", () => now);
      const resumeAfterTakeover = () => {
        now += 21_000;
        queue.takeOver();
      };
      const calls = fieldRoutes(t, {
        [orderPath]: () => {
          if (++reads === scopeRead) resumeAfterTakeover();
          return Response.json(order);
        },
      });

      const result = await queue
        .send(scopeRead === null ? resumeAfterTakeover : undefined)
        .catch((error) => error);

      assert.equal(
        calls.some((call) => call.path === nextWrite),
        false,
      );
      assert.equal(result, undefined);
      assert.equal(queue.read().lease.owner, "another-tab");
      assert.equal(queue.read().receipt, undefined);
      assert.equal(queue.read().command.completeKey, completeKey);
      assert.equal(queue.read().command.artifactUri, step === "complete" ? uri : null);
    });
  }
});

test("a suspended tab does not retry a failed POST after another tab takes its lease", async (t) => {
  for (const [step, path, key, artifactUri] of [
    ["presign", `${taskPath}/artifacts/presign`, uploadKey, null],
    ["complete", `${taskPath}/complete`, completeKey, uri],
  ]) {
    await t.test(step, async (scope) => {
      scope.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
      let now = Date.now();
      scope.mock.method(Date, "now", () => now);
      const command = { artifactUri, uploadKey, completeKey };
      const queue = draft(command);
      const started = Promise.withResolvers();
      const firstResponse = Promise.withResolvers();
      let attempts = 0;
      const calls = fieldRoutes(scope, {
        [path]: (call) => {
          if (++attempts > 1) return Response.json(step === "presign" ? grant : response);
          started.resolve(call);
          return firstResponse.promise;
        },
      });

      const pending = queue.send().catch((error) => error);
      const first = await started.promise;
      now = queue.read().lease.expiresAt + 1;
      queue.takeOver();
      const replacement = queue.read();
      firstResponse.reject(new TypeError("Connection interrupted"));
      const result = await pending;

      assert.equal(first.headers.get("idempotency-key"), key);
      assert.equal(calls.filter((call) => call.path === path && call.method === "POST").length, 1);
      assert.equal(
        calls.some((call) => call.method === "PUT"),
        false,
      );
      assert.equal(result, undefined);
      const retained = queue.read();
      assert.deepEqual(retained.lease, replacement.lease);
      assert.equal(retained.lease.owner, "another-tab");
      assert.deepEqual(retained.command, command);
      assert.equal(retained.receipt, undefined);
      assert.equal(await retained.input.file.text(), evidenceBytes);
    });
  }
});

test("replays the frozen command after a 503 even when the order already shows completion", async (t) => {
  let committed = false;
  const calls = fieldRoutes(t, {
    [orderPath]: () =>
      Response.json(
        committed
          ? { ...order, status: "completed", tasks: [{ ...task, status: "completed" }] }
          : order,
      ),
    [`${taskPath}/complete`]: () => {
      if (committed) return Response.json(response);
      committed = true;
      return Response.json(
        { error: { code: "BACKEND_TIMEOUT", message: "结果待确认" } },
        { status: 503 },
      );
    },
  });
  const queue = draft();
  await queue.send();
  const waiting = queue.read();
  assert.deepEqual(waiting.issue, { message: "结果待确认", blocked: false });
  assert.equal(waiting.command.artifactUri, uri);
  assert.equal(waiting.command.completeKey, completeKey);
  assert.equal(waiting.lease, undefined);
  assert.equal(await waiting.input.file.text(), evidenceBytes);

  const received = await queue.send();
  assert.deepEqual(received.receipt, { digest });
  const completed = calls.filter((call) => call.path.endsWith("/complete"));
  assert.equal(completed.length, 2);
  assert.equal(completed[0].body, completed[1].body);
  assert.deepEqual(
    completed.map((call) => call.headers.get("idempotency-key")),
    [completeKey, completeKey],
  );
  assert.equal(calls.filter((call) => call.path.endsWith("/presign")).length, 1);
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
});

test("blocks presign after account, target, or schema changes and preserves the local draft", async (t) => {
  for (const [name, overrides, expectedPaths, error] of [
    [
      "account switched",
      { "/api/backend/session": () => Response.json({ ...session, subject: "another-actor" }) },
      ["/api/backend/session"],
      /无权同步/,
    ],
    [
      "session expired",
      { "/api/backend/session": () => Response.json({}, { status: 401 }) },
      ["/api/backend/session"],
      /重新登录/,
    ],
    [
      "task scope revoked",
      { [orderPath]: () => Response.json({ ...order, tasks: [] }) },
      ["/api/backend/session", orderPath],
      /无权同步/,
    ],
    [
      "schema changed",
      {
        [orderPath]: () =>
          Response.json({ ...order, tasks: [{ ...task, schema_version: "schema-v2" }] }),
      },
      ["/api/backend/session", orderPath],
      /测量版本已变更/,
    ],
  ]) {
    await t.test(name, async (scope) => {
      const calls = fieldRoutes(scope, overrides);
      const queue = draft();
      await queue.send();
      const blocked = queue.read();
      assert.equal(blocked.issue.blocked, true);
      assert.match(blocked.issue.message, error);
      assert.equal(blocked.command.completeKey, completeKey);
      assert.equal(blocked.command.artifactUri, null);
      assert.equal(blocked.lease, undefined);
      assert.equal(await blocked.input.file.text(), evidenceBytes);
      assert.deepEqual(
        calls.map((call) => call.path),
        expectedPaths,
      );
    });
  }
});

test("a transient audit admission failure recovers the checked scope without repeating writes", async (t) => {
  for (const [blockedRead, code] of [
    [1, "READ_AUDIT_UNAVAILABLE"],
    [2, "READ_AUDIT_BACKPRESSURE"],
  ]) {
    await t.test(code, async (scope) => {
      let orderReads = 0;
      const calls = fieldRoutes(scope, {
        [orderPath]: () =>
          ++orderReads === blockedRead
            ? Response.json({ error: { code, message: "audit unavailable" } }, { status: 503 })
            : Response.json(order),
      });
      const completed = await draft().send();

      assert.deepEqual(completed.receipt, { digest });
      assert.deepEqual(
        calls.map((call) => call.path),
        [
          "/api/backend/session",
          orderPath,
          ...(blockedRead === 1 ? ["/api/backend/session", orderPath] : []),
          `${taskPath}/artifacts/presign`,
          "/api/backend/session",
          orderPath,
          ...(blockedRead === 2 ? ["/api/backend/session", orderPath] : []),
          uploadUrl,
          `${taskPath}/complete`,
        ],
      );
      assert.equal(
        calls.find((call) => call.path.endsWith("/presign")).headers.get("idempotency-key"),
        uploadKey,
      );
      assert.equal(calls.at(-1).headers.get("idempotency-key"), completeKey);
    });
  }
});

test("the scope retry stops after one audit failure retry and leaves other 503 responses alone", async (t) => {
  for (const [code, expectedReads] of [
    ["READ_AUDIT_UNAVAILABLE", 2],
    ["BACKEND_TIMEOUT", 1],
  ]) {
    await t.test(code, async (scope) => {
      const calls = fieldRoutes(scope, {
        [orderPath]: () =>
          Response.json({ error: { code, message: "unavailable" } }, { status: 503 }),
      });
      const queue = draft();
      await queue.send();

      assert.equal(calls.filter((call) => call.path === orderPath).length, expectedReads);
      assert.ok(calls.every((call) => !call.method));
      const waiting = queue.read();
      assert.equal(waiting.issue.blocked, false);
      assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
      assert.equal(waiting.receipt, undefined);
    });
  }
});

test("the post-grant retry checks the current session before it can send the original", async (t) => {
  let orderReads = 0;
  let sessionReads = 0;
  const calls = fieldRoutes(t, {
    "/api/backend/session": () =>
      Response.json(++sessionReads === 3 ? { ...session, capabilities: [] } : session),
    [orderPath]: () =>
      ++orderReads === 2
        ? Response.json({ error: { code: "READ_AUDIT_UNAVAILABLE" } }, { status: 503 })
        : Response.json(order),
  });
  const queue = draft();
  await queue.send();

  assert.equal(sessionReads, 3);
  assert.ok(calls.every((call) => call.method !== "PUT" && !call.path.endsWith("/complete")));
  const waiting = queue.read();
  assert.equal(waiting.issue.blocked, true);
  assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
  assert.equal(await waiting.input.file.text(), evidenceBytes);
});

test("an aborted audit delay does not issue another scoped request", async (t) => {
  const unavailable = Promise.withResolvers();
  const calls = fieldRoutes(t, {
    [orderPath]: () => {
      unavailable.resolve();
      return Response.json({ error: { code: "READ_AUDIT_UNAVAILABLE" } }, { status: 503 });
    },
  });
  const controller = new AbortController();
  const reason = new DOMException("Scope changed", "AbortError");
  const read = readFieldWorkOrder(subject, orderId, controller.signal);
  const aborted = assert.rejects(read, reason);
  await unavailable.promise;
  await new Promise(setImmediate);
  controller.abort(reason);

  await aborted;
  assert.deepEqual(
    calls.map((call) => call.path),
    ["/api/backend/session", orderPath],
  );
});

test("a stalled scope read releases the draft without starting a write", async (t) => {
  for (const [path, stage] of [
    ["/api/backend/session", "headers"],
    [orderPath, "body"],
  ]) {
    await t.test(stage, async (scope) => {
      scope.mock.timers.enable({ apis: ["setTimeout"] });
      const started = Promise.withResolvers();
      const sendRead = () => Response.json(stage === "headers" ? session : order);
      let reads = 0;
      const calls = fieldRoutes(scope, {
        [path]: ({ signal }) => {
          if (++reads !== 1) return sendRead();
          if (stage === "headers") {
            return new Promise((_resolve, reject) => {
              signal.addEventListener("abort", () => reject(signal.reason), { once: true });
              started.resolve(signal);
            });
          }
          return new Response(
            new ReadableStream(
              {
                start(stream) {
                  stream.enqueue(new TextEncoder().encode('{"work_order_id":'));
                  signal.addEventListener("abort", () => stream.error(signal.reason), {
                    once: true,
                  });
                },
                pull() {
                  started.resolve(signal);
                  return new Promise(() => {});
                },
              },
              { highWaterMark: 0 },
            ),
          );
        },
      });
      const controller = new AbortController();
      const queue = draft();
      const pending = queue.send(undefined, controller.signal);
      try {
        const signal = await started.promise;
        scope.mock.timers.tick(34_999);
        assert.equal(signal.aborted, false);
        scope.mock.timers.tick(1);
        assert.equal(signal.aborted, true);
        await pending;

        const waiting = queue.read();
        assert.equal(waiting.lease, undefined);
        assert.equal(waiting.issue.blocked, false);
        assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
        assert.equal(await waiting.input.file.text(), evidenceBytes);
        assert.equal(
          calls.some((call) => call.method === "POST" || call.method === "PUT"),
          false,
        );

        const recovered = await queue.send();
        assert.deepEqual(recovered.receipt, { digest });
        const uploads = calls.filter((call) => call.method === "PUT");
        assert.equal(uploads.length, 1);
        assert.equal(await uploads[0].body.text(), evidenceBytes);
        assert.equal(
          calls.find((call) => call.path.endsWith("/presign")).headers.get("idempotency-key"),
          uploadKey,
        );
        assert.equal(
          calls.find((call) => call.path.endsWith("/complete")).headers.get("idempotency-key"),
          completeKey,
        );
      } finally {
        controller.abort();
        await pending;
      }
    });
  }
});

test("rechecks permissions after a delayed grant and before any original bytes leave", async (t) => {
  for (const revokedAccess of ["entity scope", "field role"]) {
    await t.test(revokedAccess, async (scope) => {
      let revoked = false;
      const requested = Promise.withResolvers();
      const release = Promise.withResolvers();
      const presignPath = `${taskPath}/artifacts/presign`;
      const calls = fieldRoutes(scope, {
        "/api/backend/session": () =>
          Response.json(
            revoked && revokedAccess === "field role" ? { ...session, capabilities: [] } : session,
          ),
        [orderPath]: () =>
          revoked && revokedAccess === "entity scope"
            ? Response.json({ error: { code: "NOT_FOUND" } }, { status: 404 })
            : Response.json(order),
        [presignPath]: async () => {
          requested.resolve();
          await release.promise;
          return Response.json(grant);
        },
      });
      const queue = draft();
      const sending = queue.send();
      await requested.promise;
      revoked = true;
      release.resolve();
      await sending;

      assert.deepEqual(
        calls.map((call) => call.path),
        [
          "/api/backend/session",
          orderPath,
          presignPath,
          "/api/backend/session",
          ...(revokedAccess === "entity scope" ? [orderPath] : []),
        ],
      );
      const waiting = queue.read();
      assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
      assert.equal(waiting.receipt, undefined);
      assert.equal(waiting.lease, undefined);
      assert.equal(waiting.issue.blocked, true);
      assert.match(waiting.issue.message, /无权同步/);
      assert.equal(await waiting.input.file.text(), evidenceBytes);
      assert.deepEqual(waiting.input.measurement, measurement);
    });
  }
});

test("an upload grant that expires during the final access check is renewed on the next attempt", async (t) => {
  let now = Date.parse("2026-11-25T00:00:00Z");
  const expiration = now + 100;
  t.mock.method(Date, "now", () => now);
  let granted = false;
  const presignPath = `${taskPath}/artifacts/presign`;
  const calls = fieldRoutes(t, {
    [orderPath]: () => {
      if (granted) now = expiration;
      return Response.json(order);
    },
    [presignPath]: (call) => {
      granted = true;
      return Response.json(
        call.headers.get("idempotency-key") === uploadKey
          ? { ...grant, expires_at: new Date(expiration).toISOString() }
          : grant,
      );
    },
  });
  const queue = draft();
  await queue.send();
  const waiting = queue.read();
  assert.ok(calls.every((call) => call.method !== "PUT" && !call.path.endsWith("/complete")));
  assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
  assert.equal(waiting.issue.blocked, false);
  assert.match(waiting.issue.message, /已过期/);
  assert.equal(await waiting.input.file.text(), evidenceBytes);

  const received = await queue.send();
  assert.deepEqual(received.receipt, { digest });
  const presigns = calls.filter((call) => call.path === presignPath);
  assert.equal(presigns.length, 3);
  assert.equal(presigns[1].headers.get("idempotency-key"), uploadKey);
  assert.notEqual(presigns[2].headers.get("idempotency-key"), uploadKey);
  assert.ok(presigns.every((call) => call.body === presigns[0].body));
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
  assert.equal(calls.at(-1).headers.get("idempotency-key"), completeKey);
});

test("the signed PUT stops at grant expiry and releases the draft for a fresh attempt", async (t) => {
  for (const stage of ["response headers", "response body"]) {
    await t.test(stage, async (scope) => {
      let now = Date.parse("2026-11-25T00:00:00Z");
      const remaining = 1_000;
      const expiration = now + remaining;
      scope.mock.method(Date, "now", () => now);
      const originalSetTimeout = globalThis.setTimeout;
      const originalClearTimeout = globalThis.clearTimeout;
      const deadlines = new Map();
      scope.mock.method(globalThis, "setTimeout", (expire, delay) => {
        const timer = originalSetTimeout(expire, 60_000);
        deadlines.set(timer, { expire, delay });
        return timer;
      });
      scope.mock.method(globalThis, "clearTimeout", (timer) => {
        deadlines.delete(timer);
        originalClearTimeout(timer);
      });

      const started = Promise.withResolvers();
      let uploads = 0;
      const presignPath = `${taskPath}/artifacts/presign`;
      const calls = fieldRoutes(scope, {
        [presignPath]: (call) =>
          Response.json({
            ...grant,
            expires_at: new Date(
              call.headers.get("idempotency-key") === uploadKey ? expiration : now + remaining,
            ).toISOString(),
          }),
        [uploadUrl]: (call) => {
          const uploaded = new Response(null, { status: 200 });
          if (++uploads > 1) return uploaded;
          const stall = () =>
            new Promise((_, reject) => {
              call.signal.addEventListener(
                "abort",
                () => reject(new DOMException("Upload interrupted", "AbortError")),
                { once: true },
              );
              started.resolve(call.signal);
            });
          return stage === "response headers"
            ? stall()
            : Object.assign(uploaded, { arrayBuffer: stall });
        },
      });
      const controller = new AbortController();
      const queue = draft();
      const sending = queue.send(undefined, controller.signal);
      try {
        const uploadSignal = await started.promise;
        assert.equal(uploadSignal.aborted, false);
        assert.equal(await queue.send(), undefined);
        assert.equal(deadlines.size, 1);
        const [deadline] = deadlines.values();
        assert.equal(deadline.delay, remaining);
        now = expiration;
        deadline.expire();
        const waiting = await sending;

        assert.equal(uploadSignal.aborted, true);
        assert.equal(controller.signal.aborted, false);
        assert.equal(waiting.issue.blocked, false);
        assert.match(waiting.issue.message, /上传.*到期/);
        assert.equal(waiting.receipt, undefined);
        assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
        assert.equal(await waiting.input.file.text(), evidenceBytes);
        assert.equal(queue.read().lease, undefined);
        assert.equal(deadlines.size, 0);
        assert.ok(calls.every((call) => !call.path.endsWith("/complete")));

        const received = await queue.send();
        assert.deepEqual(received.receipt, { digest });
        const presigns = calls.filter((call) => call.path === presignPath);
        assert.equal(presigns.length, 3);
        assert.equal(presigns[1].headers.get("idempotency-key"), uploadKey);
        assert.notEqual(presigns[2].headers.get("idempotency-key"), uploadKey);
        assert.ok(presigns.every((call) => call.body === presigns[0].body));
        const attemptBytes = await Promise.all(
          calls.filter((call) => call.method === "PUT").map((call) => call.body.text()),
        );
        assert.deepEqual(attemptBytes, [evidenceBytes, evidenceBytes]);
        assert.equal(calls.at(-1).headers.get("idempotency-key"), completeKey);
        assert.equal(deadlines.size, 0);
      } finally {
        controller.abort();
        await sending;
      }
    });
  }
});

test("renews an expired presign and retains terminal conflict evidence without sending again", async (t) => {
  let presigns = 0;
  const calls = fieldRoutes(t, {
    [`${taskPath}/artifacts/presign`]: () =>
      Response.json(++presigns === 1 ? { ...grant, expires_at: "2000-01-01T00:00:00Z" } : grant),
    [`${taskPath}/complete`]: () =>
      Response.json({ ...response, evidence: undefined, already_completed: true }),
  });
  const queue = draft();
  const completed = await queue.send();
  assert.deepEqual(completed.receipt, { conflict: true });
  const retained = queue.read();
  assert.equal(await retained.input.file.text(), evidenceBytes);
  assert.equal(retained.input.fileName, "evidence.json");
  assert.equal(retained.input.digest, digest);
  assert.deepEqual(retained.input.measurement, measurement);
  assert.equal(retained.input.result, result);
  assert.equal(retained.lease, undefined);
  const [expired, renewed] = calls.filter((call) => call.path.endsWith("/presign"));
  assert.equal(expired.headers.get("idempotency-key"), uploadKey);
  assert.match(renewed.headers.get("idempotency-key"), /^field-upload-/);
  assert.notEqual(renewed.headers.get("idempotency-key"), uploadKey);
  assert.equal(expired.body, renewed.body);
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
  assert.equal(calls.at(-1).headers.get("idempotency-key"), completeKey);
  assert.deepEqual(retained.command, {
    uploadKey: renewed.headers.get("idempotency-key"),
    completeKey,
    artifactUri: uri,
  });
  const callsAtTerminalReceipt = calls.length;
  assert.equal(await queue.send(), undefined);
  assert.equal(calls.length, callsAtTerminalReceipt);
  assert.deepEqual(queue.read(), retained);
});

test("a first completion rejection keeps the uploaded object and the exact command for reconciliation", async (t) => {
  for (const code of ["INVALID_TRANSITION", "INVALID_REQUEST"]) {
    await t.test(code, async (stage) => {
      const calls = fieldRoutes(stage, {
        [`${taskPath}/complete`]: () =>
          Response.json({ error: { code, message: "现场证据需核对" } }, { status: 422 }),
      });
      const queue = draft();
      await queue.send();
      const blocked = queue.read();
      assert.deepEqual(blocked.issue, { message: "现场证据需核对", blocked: true });
      assert.deepEqual(blocked.command, { artifactUri: uri, uploadKey, completeKey });
      assert.equal(await blocked.input.file.text(), evidenceBytes);

      await queue.send();
      const completed = calls.filter((call) => call.path.endsWith("/complete"));
      assert.equal(completed.length, 2);
      assert.equal(completed[0].body, completed[1].body);
      assert.ok(completed.every((call) => call.headers.get("idempotency-key") === completeKey));
      assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
      assert.deepEqual(queue.read().command, blocked.command);
    });
  }
});

test("a rejected presign can be edited before an object is uploaded or completion attempted", async (t) => {
  const calls = fieldRoutes(t, {
    [`${taskPath}/artifacts/presign`]: () =>
      Response.json(
        { error: { code: "INVALID_REQUEST", message: "文件名不符合要求" } },
        { status: 422 },
      ),
  });
  const queue = draft();
  await queue.send();
  assert.equal(queue.read().command, undefined);
  assert.equal(await queue.read().input.file.text(), evidenceBytes);
  assert.deepEqual(queue.read().issue, { message: "文件名不符合要求", blocked: true });
  assert.deepEqual(
    calls.map((call) => call.path),
    ["/api/backend/session", orderPath, `${taskPath}/artifacts/presign`],
  );
});

test("an interrupted presign body releases the lease and preserves the exact upload command", async (t) => {
  for (const interruption of ["connection closed", "deadline"]) {
    await t.test(interruption, async (scope) => {
      scope.mock.timers.enable({ apis: ["setTimeout"] });
      const started = Promise.withResolvers();
      const presignPath = `${taskPath}/artifacts/presign`;
      let presigns = 0;
      const calls = fieldRoutes(scope, {
        [presignPath]: (call) => {
          if (++presigns > 1) return Response.json(grant);
          return new Response(
            new ReadableStream(
              {
                start(stream) {
                  stream.enqueue(new TextEncoder().encode('{"work_order_id":'));
                  call.signal.addEventListener("abort", () => stream.error(call.signal.reason), {
                    once: true,
                  });
                },
                pull(stream) {
                  started.resolve({
                    signal: call.signal,
                    disconnect: () => stream.error(new TypeError("Connection closed")),
                  });
                  return new Promise(() => {});
                },
              },
              { highWaterMark: 0 },
            ),
            { headers: { "content-type": "application/json" } },
          );
        },
      });
      const controller = new AbortController();
      const queue = draft();
      const pending = queue.send(undefined, controller.signal);
      try {
        const { signal, disconnect } = await started.promise;
        if (interruption === "deadline") {
          scope.mock.timers.tick(34_999);
          assert.equal(signal.aborted, false);
          scope.mock.timers.tick(1);
          assert.equal(signal.aborted, true);
        } else {
          disconnect();
        }
        await pending;

        const waiting = queue.read();
        assert.equal(waiting.lease, undefined);
        assert.equal(waiting.receipt, undefined);
        assert.equal(waiting.issue.blocked, false);
        assert.deepEqual(waiting.command, { artifactUri: null, uploadKey, completeKey });
        assert.equal(await waiting.input.file.text(), evidenceBytes);
        assert.deepEqual(waiting.input.measurement, measurement);
        assert.equal(waiting.input.result, result);
        assert.deepEqual(
          calls
            .filter((call) => call.method === "POST" || call.method === "PUT")
            .map((call) => call.path),
          [presignPath],
        );

        const recovered = await queue.send();
        assert.deepEqual(recovered.receipt, { digest });
        const [original, retry] = calls.filter((call) => call.path === presignPath);
        assert.equal(presigns, 2);
        assert.equal(original.headers.get("idempotency-key"), uploadKey);
        assert.equal(retry.headers.get("idempotency-key"), uploadKey);
        assert.equal(retry.body, original.body);
        const uploads = calls.filter((call) => call.method === "PUT");
        assert.equal(uploads.length, 1);
        assert.equal(await uploads[0].body.text(), evidenceBytes);
        const completions = calls.filter((call) => call.path.endsWith("/complete"));
        assert.equal(completions.length, 1);
        const [completed] = completions;
        assert.equal(completed.headers.get("idempotency-key"), completeKey);
        assert.deepEqual(JSON.parse(completed.body), {
          artifact_uri: uri,
          artifact_sha256: digest,
          result,
          measurement,
          expected_schema_version: entry.schemaVersion,
        });
      } finally {
        controller.abort();
        await pending;
      }
    });
  }
});

test("a stalled completion times out and can replay the exact command without another upload", async (t) => {
  for (const stage of ["response headers", "partial response body"]) {
    await t.test(stage, async (scope) => {
      scope.mock.timers.enable({ apis: ["setTimeout"] });
      const started = Promise.withResolvers();
      const interrupted = new DOMException("Completion interrupted", "AbortError");
      let completions = 0;
      const calls = fieldRoutes(scope, {
        [orderPath]: () =>
          Response.json(
            completions ? { ...order, tasks: [{ ...task, status: "completed" }] } : order,
          ),
        [`${taskPath}/complete`]: (call) => {
          if (++completions > 1) return Response.json(response);
          if (stage === "response headers") {
            return new Promise((_, reject) => {
              call.signal.addEventListener("abort", () => reject(interrupted), { once: true });
              started.resolve(call.signal);
            });
          }
          return new Response(
            new ReadableStream(
              {
                start(stream) {
                  stream.enqueue(new TextEncoder().encode('{"work_order_id":'));
                  call.signal.addEventListener("abort", () => stream.error(interrupted), {
                    once: true,
                  });
                },
                pull() {
                  started.resolve(call.signal);
                  return new Promise(() => {});
                },
              },
              { highWaterMark: 0 },
            ),
            { headers: { "content-type": "application/json" } },
          );
        },
      });
      const controller = new AbortController();
      const queue = draft();
      const pending = queue.send(undefined, controller.signal);
      try {
        const attemptSignal = await started.promise;
        scope.mock.timers.tick(34_999);
        assert.equal(attemptSignal.aborted, false);
        scope.mock.timers.tick(1);
        assert.equal(attemptSignal.aborted, true);
        await pending;

        const waiting = queue.read();
        assert.equal(waiting.lease, undefined);
        assert.equal(waiting.receipt, undefined);
        assert.equal(waiting.issue.blocked, false);
        assert.match(waiting.issue.message, /未收到完成回执/);
        assert.deepEqual(waiting.command, { artifactUri: uri, uploadKey, completeKey });
        assert.equal(await waiting.input.file.text(), evidenceBytes);
        assert.equal(completions, 1);

        const received = await queue.send();
        assert.deepEqual(received.receipt, { digest });
        const [original, replay] = calls.filter((call) => call.path.endsWith("/complete"));
        assert.equal(completions, 2);
        assert.equal(original.headers.get("idempotency-key"), completeKey);
        assert.equal(replay.headers.get("idempotency-key"), completeKey);
        assert.equal(replay.headers.get("x-windops-expected-subject"), subject);
        assert.equal(replay.body, original.body);
        assert.equal(calls.filter((call) => call.path.endsWith("/presign")).length, 1);
        assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
      } finally {
        controller.abort();
        await pending;
      }
    });
  }
});

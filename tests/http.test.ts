import test from "node:test";
import assert from "node:assert/strict";
import { createHandlers } from "../lib/http.ts";

const origin = "https://library.example";
const request = (body: unknown, suppliedOrigin = origin) =>
  new Request(origin + "/api/library", {
    method: "POST",
    headers: { Origin: suppliedOrigin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
test("rejects anonymous access before touching persistence", async () => {
  const handlers = createHandlers({
    getOwner: async () => null,
    getDatabase: () => {
      throw new Error("must not touch database");
    },
    getApiKey: () => undefined,
  });
  assert.equal(
    (await handlers.GET(new Request(origin + "/api/library"))).status,
    401,
  );
  assert.equal(
    (await handlers.POST(request({ type: "group.create", name: "a" }))).status,
    401,
  );
});
test("rejects cross-origin mutations and unrecognized content before database access", async () => {
  const handlers = createHandlers({
    getOwner: async () => "owner",
    getDatabase: () => {
      throw new Error("must not touch database");
    },
    getApiKey: () => undefined,
  });
  assert.equal(
    (
      await handlers.POST(
        request({ type: "group.create", name: "a" }, "https://evil.test"),
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await handlers.POST(
        new Request(origin + "/api/library", {
          method: "POST",
          headers: { Origin: origin, "Content-Type": "text/plain" },
          body: "{}",
        }),
      )
    ).status,
    415,
  );
  assert.equal((await handlers.POST(request({ type: "unknown" }))).status, 400);
});

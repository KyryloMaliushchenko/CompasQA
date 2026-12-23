import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { observeJsonResponses, requestJson } from "./http.js";
import { collectShapes, safePath, shapeOf, type ShapeEntry } from "./testManagement/check.js";

// A local server answering what a tool might: the check must see the answer and keep only its shape.
async function withServer(body: unknown, run: (base: string) => Promise<void>): Promise<void> {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("an observed answer reaches the check as a shape, and nothing is observed once it stops", async () => {
  const seen: ShapeEntry[] = [];
  await withServer({ data: [{ key: "PROJ-TC-7", summary: "Pay by card" }], total: 1 }, async (base) => {
    observeJsonResponses((method, url, body) => seen.push({ method, path: safePath(url), shape: shapeOf(body) }));
    try {
      const answer = await requestJson<{ total: number }>(`${base}/rest/api/latest/testcases/1234?jql=key%3DPROJ-1`, {}, { label: "Test" });
      assert.equal(answer.total, 1, "the caller still gets the whole answer");
    } finally {
      observeJsonResponses(null);
    }
    await requestJson(`${base}/rest/api/latest/other`, {}, { label: "Test" });
  });
  assert.deepEqual(collectShapes(seen), [
    { method: "GET", path: "/rest/api/latest/testcases/{id}", shape: { data: [{ key: "string", summary: "string" }], total: "number" } },
  ]);
  const text = JSON.stringify(seen);
  for (const value of ["PROJ-TC-7", "Pay by card", "127.0.0.1", "PROJ-1"]) assert.ok(!text.includes(value), value);
});

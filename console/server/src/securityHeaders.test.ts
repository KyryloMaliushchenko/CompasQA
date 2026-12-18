import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { PAGE_POLICY, REPORT_POLICY, securityHeaders } from "./securityHeaders.ts";

async function headersFor(paths: string[]): Promise<Map<string, Headers>> {
  const app = express();
  app.use(securityHeaders);
  app.use((_req, res) => {
    res.send("ok");
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const result = new Map<string, Headers>();
    for (const path of paths) result.set(path, (await fetch(`http://127.0.0.1:${port}${path}`)).headers);
    return result;
  } finally {
    server.close();
  }
}

test("a saved report runs no script, in a sandbox of its own; the page runs only its own", async () => {
  const headers = await headersFor(["/", "/api/issue/PROJ-1", "/api/reports/PROJ-1.html", "/api/reports", "/api/reportsX", "/API/Reports/PROJ-1.html"]);
  assert.equal(headers.get("/")!.get("content-security-policy"), PAGE_POLICY);
  assert.equal(headers.get("/api/issue/PROJ-1")!.get("content-security-policy"), PAGE_POLICY);
  assert.equal(headers.get("/api/reports/PROJ-1.html")!.get("content-security-policy"), REPORT_POLICY);
  assert.equal(headers.get("/api/reports")!.get("content-security-policy"), REPORT_POLICY);
  assert.equal(headers.get("/API/Reports/PROJ-1.html")!.get("content-security-policy"), REPORT_POLICY);
  // A path that only starts with the same letters is not a report.
  assert.equal(headers.get("/api/reportsX")!.get("content-security-policy"), PAGE_POLICY);

  assert.match(REPORT_POLICY, /^sandbox;/);
  assert.doesNotMatch(REPORT_POLICY, /script-src|allow-scripts|allow-same-origin/);
  assert.match(PAGE_POLICY, /script-src 'self'(;|$)/);
  assert.doesNotMatch(PAGE_POLICY, /unsafe-eval|script-src[^;]*unsafe-inline/);
  for (const value of headers.values()) {
    assert.equal(value.get("x-content-type-options"), "nosniff");
    assert.equal(value.get("referrer-policy"), "no-referrer");
  }
});

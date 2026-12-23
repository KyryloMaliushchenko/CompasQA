import test from "node:test";
import assert from "node:assert/strict";
import { recordFailure, recordSuccess, servicesHealth } from "./health.ts";

// One process, one record: the steps run in order and each reads what the one before left.
test("a test management read lands on the tool it asked, and a failure on the service it names", () => {
  assert.deepEqual(servicesHealth(), { jira: null, qmetry: null, xray: null });

  // cases:* and runs:* name their tool in their JSON.
  recordSuccess("cases:story", JSON.stringify({ key: "SHOP-1", tool: "xray", testCases: [] }));
  assert.equal(servicesHealth().xray?.state, "ok");
  assert.equal(servicesHealth().qmetry, null);

  // A project with no tool asks nothing, and its answer says nothing about any service.
  recordSuccess("runs:story", "not json");
  recordSuccess("cases:story", JSON.stringify({ tool: "none" }));
  assert.equal(servicesHealth().qmetry, null);

  // The failed request names its service, whichever command it was part of.
  recordFailure("runs:story", 401, "Xray API (test runs) returned 401: Unauthorized");
  assert.equal(servicesHealth().xray?.state, "refused");
  recordFailure("qmetry:by-tickets", 429, "Jira API (search) returned 429: Too Many Requests");
  assert.equal(servicesHealth().jira?.state, "limited");
  assert.equal(servicesHealth().qmetry, null);

  // A namespace still decides when the message names nobody.
  recordFailure("qmetry:folders", 503, "Service Unavailable");
  assert.equal(servicesHealth().qmetry?.state, "failing");

  // A timeout names no service: it goes to the tool cases:* and runs:* last answered from.
  recordFailure("runs:story", null, "runs:story did not finish within 120 s");
  assert.equal(servicesHealth().xray?.state, "failing");

  // A refusal with no HTTP status is about the request, not the service.
  recordFailure("cases:story", null, "Xray support in QA Compass is experimental: run qa-compass tool:check SHOP");
  assert.equal(servicesHealth().xray?.state, "failing");
});

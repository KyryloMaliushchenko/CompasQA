import assert from "node:assert/strict";
import test from "node:test";
import { classifyFailure } from "./classify.js";
import { canBeBaseline, computeDelta } from "./compare.js";
import type { RunRecord, RunStatus, TestRecord } from "./types.js";

const testCase = (id: string, status: RunStatus): TestRecord => ({
  id,
  suite: "smoke",
  title: id,
  status,
  durationMs: 100,
  attachments: [],
});

const run = (startedAt: string, tests: TestRecord[]): RunRecord => ({
  startedAt,
  durationMs: 1000,
  baseUrl: "https://test.example.com",
  commit: "abc1234",
  counts: {
    total: tests.length,
    passed: tests.filter((entry) => entry.status === "passed").length,
    failed: tests.filter((entry) => entry.status === "failed").length,
    flaky: tests.filter((entry) => entry.status === "flaky").length,
    skipped: tests.filter((entry) => entry.status === "skipped").length,
  },
  tests,
});

test("a connection-level error is the environment, not the application", () => {
  assert.equal(classifyFailure("page.goto: net::ERR_CONNECTION_CLOSED at https://..."), "environment");
  assert.equal(classifyFailure("Error: socket hang up"), "environment");
  assert.equal(classifyFailure("503 Service Unavailable"), "environment");
  assert.equal(
    classifyFailure("Error: The environment did not serve the app: 404 Not Found from https://sit/login — nothing was tested."),
    "environment",
  );
});

test("a missing element is never classified automatically", () => {
  // The crux of the whole classification: "waiting for locator" reads identically whether the
  // application regressed or the selector rotted. Calling it either one would be a guess that is
  // wrong about half the time, and a confident wrong verdict costs more than no verdict.
  assert.equal(classifyFailure('Timed out waiting for locator("main") to be visible'), "triage");
  assert.equal(classifyFailure("expect(received).toEqual(expected)"), "triage");
});

test("the first run has nothing to compare against", () => {
  const delta = computeDelta(run("2026-11-04-030000", [testCase("a", "passed")]), null);
  assert.equal(delta.previous, null);
  assert.deepEqual(delta.newFailures, []);
});

test("the delta separates a first-time failure from one that was already failing", () => {
  const previous = run("2026-11-03-030000", [testCase("a", "passed"), testCase("b", "failed")]);
  const current = run("2026-11-04-030000", [testCase("a", "failed"), testCase("b", "failed")]);

  const delta = computeDelta(current, previous);
  assert.deepEqual(
    delta.newFailures.map((entry) => entry.id),
    ["a"],
  );
});

test("a fixed test, a newly flaky one and a new test are reported apart", () => {
  const previous = run("2026-11-03-030000", [
    testCase("fixed", "failed"),
    testCase("shaky", "passed"),
  ]);
  const current = run("2026-11-04-030000", [
    testCase("fixed", "passed"),
    testCase("shaky", "flaky"),
    testCase("brand-new", "passed"),
  ]);

  const delta = computeDelta(current, previous);
  assert.deepEqual(delta.fixed.map((entry) => entry.id), ["fixed"]);
  assert.deepEqual(delta.newlyFlaky.map((entry) => entry.id), ["shaky"]);
  assert.deepEqual(delta.added.map((entry) => entry.id), ["brand-new"]);
});

test("a test that disappeared is not reported as fixed", () => {
  // It was deleted or renamed. Calling that an improvement would report removed coverage as
  // progress — the one thing a regression report must never do.
  const previous = run("2026-11-03-030000", [testCase("gone", "failed")]);
  const current = run("2026-11-04-030000", []);

  const delta = computeDelta(current, previous);
  assert.deepEqual(delta.fixed, []);
});

test("a filtered run is not the baseline for a full one, but a full one is for anything", () => {
  const whole = run("2026-11-17-090000", [testCase("a", "passed")]);
  const partial: RunRecord = { ...run("2026-11-17-100000", [testCase("a", "passed")]), filtered: true };

  // The case this exists for: `qa-compass ui --grep "one test"` while writing it, then a full run.
  assert.equal(canBeBaseline(partial, false), false);
  assert.equal(canBeBaseline(whole, false), true);
  // Comparing one filtered run with another is how a test being worked on is watched.
  assert.equal(canBeBaseline(partial, true), true);
  assert.equal(canBeBaseline(whole, true), true);
});

test("the whole suite after a filtered run reports no test as new", () => {
  const partial: RunRecord = { ...run("2026-11-17-100000", [testCase("a", "passed")]), filtered: true };
  const whole = run("2026-11-17-110000", [testCase("a", "passed"), testCase("b", "passed")]);

  // The baseline is chosen first — that is the point — and the delta then has nothing to report.
  const baseline = canBeBaseline(partial, false) ? partial : null;
  assert.deepEqual(computeDelta(whole, baseline).added, []);
});

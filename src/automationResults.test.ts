import { strict as assert } from "node:assert";
import test from "node:test";
import type { RunRecord } from "../automation/reporting/types.js";
import { compactRun, latestByCase, mergePublished, type PublishedRun } from "./automationResults.js";

const run = (startedAt: string, tests: PublishedRun["tests"], baseUrl = "https://test.example.com"): PublishedRun => ({
  startedAt,
  durationMs: 1000,
  baseUrl,
  commit: "abc",
  counts: { total: tests.length, passed: 0, failed: 0, flaky: 0, skipped: 0 },
  tests,
});
const t = (title: string, status: PublishedRun["tests"][number]["status"], cases: string[], error?: string) => ({
  id: `e2e/x.spec.ts › ${title}`,
  suite: "x",
  title,
  status,
  durationMs: 10,
  cases,
  ...(error ? { error } : {}),
});

test("a published run keeps statuses, cases and errors, and drops the attachments", () => {
  const record: RunRecord = {
    startedAt: "2026-12-07-061203",
    durationMs: 5,
    baseUrl: "https://sit",
    commit: "abc",
    counts: { total: 1, passed: 0, failed: 1, flaky: 0, skipped: 0 },
    tests: [{ id: "e2e/a.spec.ts › T", suite: "s", title: "T", status: "failed", durationMs: 1, error: "x".repeat(3000), cause: "triage", attachments: ["trace.zip"], cases: ["PROJ-TC-1"] }],
  };
  const compact = compactRun(record);
  assert.equal(compact.tests[0]!.error!.length, 1500);
  assert.deepEqual(compact.tests[0]!.cases, ["PROJ-TC-1"]);
  assert.equal("attachments" in compact.tests[0]!, false);
});

test("merging keeps the newest seven, newest first, and replaces a run published twice", () => {
  let runs: PublishedRun[] = [];
  for (let day = 1; day <= 9; day++) runs = mergePublished(runs, run(`2026-12-0${day}-060000`, []));
  assert.equal(runs.length, 7);
  assert.equal(runs[0]!.startedAt, "2026-12-09-060000");
  assert.equal(runs.at(-1)!.startedAt, "2026-12-03-060000");
  runs = mergePublished(runs, { ...run("2026-12-09-060000", []), commit: "def" });
  assert.equal(runs.length, 7);
  assert.equal(runs[0]!.commit, "def");
});

test("a case takes its result from the newest run that covered it", () => {
  const byCase = latestByCase([
    run("2026-12-06-060000", [t("old", "failed", ["PROJ-TC-1", "PROJ-TC-2"], "boom")]),
    run("2026-12-07-060000", [t("new", "passed", ["PROJ-TC-1"])]),
  ]);
  assert.equal(byCase["PROJ-TC-1"]!.status, "passed");
  assert.equal(byCase["PROJ-TC-1"]!.startedAt, "2026-12-07-060000");
  // No finishedAt in the fixture, so no absolute time is claimed.
  assert.equal(byCase["PROJ-TC-1"]!.ranAt, undefined);
  // Not in the newest run, so the older one still says how it went.
  assert.equal(byCase["PROJ-TC-2"]!.status, "failed");
  assert.equal(byCase["PROJ-TC-2"]!.error, "boom");
});

test("a skip does not hide the last result of a run that tried the case", () => {
  const byCase = latestByCase([
    run("2026-12-06-060000", [t("old", "failed", ["PROJ-TC-1"], "boom")]),
    run("2026-12-07-060000", [t("old", "skipped", ["PROJ-TC-1", "PROJ-TC-9"])]),
  ]);
  assert.equal(byCase["PROJ-TC-1"]!.status, "failed");
  assert.equal(byCase["PROJ-TC-1"]!.startedAt, "2026-12-06-060000");
  // Never tried anywhere: the skip is all there is to say.
  assert.equal(byCase["PROJ-TC-9"]!.status, "skipped");
});

test("a run whose login failed is published as blocked, counting only the checks", () => {
  const record: RunRecord = {
    startedAt: "2026-12-07-060000",
    durationMs: 5,
    baseUrl: "https://sit",
    commit: "abc",
    counts: { total: 3, passed: 0, failed: 1, flaky: 0, skipped: 2 },
    tests: [
      { id: "setup/auth.setup.ts › log in", suite: "setup", title: "log in", status: "failed", durationMs: 1, error: "The environment did not serve the app: 404", cause: "environment", attachments: [] },
      { id: "e2e/smoke/a.spec.ts › a", suite: "smoke", title: "a", status: "skipped", durationMs: 0, attachments: [] },
      { id: "e2e/smoke/b.spec.ts › b", suite: "smoke", title: "b", status: "skipped", durationMs: 0, attachments: [] },
    ],
  };
  const compact = compactRun(record);
  assert.deepEqual(compact.counts, { total: 2, passed: 0, failed: 0, flaky: 0, skipped: 2 });
  assert.equal(compact.tests.length, 2);
  assert.equal(compact.blockedBy?.title, "log in");
  assert.equal(compact.blockedBy?.cause, "environment");
  // A login that worked is not a result anyone reads, and blocks nothing.
  const { error: _error, cause: _cause, ...login } = record.tests[0]!;
  const fine = compactRun({ ...record, tests: [{ ...login, status: "passed" }, ...record.tests.slice(1)] });
  assert.equal(fine.blockedBy, undefined);
  assert.equal(fine.counts.total, 2);
});

test("a case covered by two tests in one run takes the worse result", () => {
  const byCase = latestByCase([run("2026-12-07-060000", [t("a", "passed", ["PROJ-TC-1"]), t("b", "failed", ["PROJ-TC-1"], "no")])]);
  assert.equal(byCase["PROJ-TC-1"]!.status, "failed");
  assert.equal(byCase["PROJ-TC-1"]!.test, "b");
});

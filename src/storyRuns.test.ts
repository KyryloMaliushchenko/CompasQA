import test from "node:test";
import assert from "node:assert/strict";
import { retestQueue as retestQueueIn, summariseStoryRuns as summariseIn, type CaseCycle } from "./storyRuns.js";
import { QMETRY_RESULTS, resultVocabulary } from "./testManagement/results.js";

// The cases below are written in QMetry's words; the last tests use another tool's.
const summariseStoryRuns = (caseCycles: Parameters<typeof summariseIn>[0]) => summariseIn(caseCycles, QMETRY_RESULTS);
const retestQueue = (caseCycles: Parameters<typeof retestQueueIn>[0], bugs: Parameters<typeof retestQueueIn>[1]) =>
  retestQueueIn(caseCycles, bugs, QMETRY_RESULTS);

const cycle = (key: string, executionResult: string | null): CaseCycle => ({
  id: `id-${key}`,
  key,
  summary: `Cycle ${key}`,
  status: "In Progress",
  executionResult,
});

test("counts each cycle's cases and results for the story's cases only", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Pass")] },
    { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-1", "Fail")] },
    { testCaseKey: "PROJ-TC-3", cycles: [cycle("PROJ-TR-1", "Pass")] },
  ]);
  assert.equal(runs.cycles.length, 1);
  assert.equal(runs.cycles[0]!.cases, 3);
  assert.deepEqual(runs.cycles[0]!.byResult, [
    { name: "Pass", count: 2 },
    { name: "Fail", count: 1 },
  ]);
});

test("a case never executed in a cycle is Not Executed, never a pass", () => {
  const runs = summariseStoryRuns([{ testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", null)] }]);
  assert.deepEqual(runs.cycles[0]!.byResult, [{ name: "Not Executed", count: 1 }]);
});

test("a case that is in no cycle is listed as never run", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Pass")] },
    { testCaseKey: "PROJ-TC-2", cycles: [] },
  ]);
  assert.deepEqual(runs.neverRun, ["PROJ-TC-2"]);
});

test("the cycle holding the most of the story's cases comes first", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Pass"), cycle("PROJ-TR-2", "Pass")] },
    { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-2", "Pass")] },
  ]);
  assert.deepEqual(
    runs.cycles.map((run) => [run.key, run.cases]),
    [
      ["PROJ-TR-2", 2],
      ["PROJ-TR-1", 1],
    ],
  );
});

test("a case in one cycle twice counts once, by the result it has", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", null), cycle("PROJ-TR-1", "Pass")] },
  ]);
  assert.equal(runs.cycles[0]!.cases, 1);
  assert.deepEqual(runs.cycles[0]!.byResult, [{ name: "Pass", count: 1 }]);
});

test("a case run in two cycles counts once towards the cases executed", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Pass"), cycle("PROJ-TR-2", "Blocked")] },
    { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-1", null), cycle("PROJ-TR-2", "Not Executed")] },
    { testCaseKey: "PROJ-TC-3", cycles: [] },
  ]);
  assert.equal(runs.casesExecuted, 1);
});

const bug = (key: string, statusCategory: string | null, links: { cycle: string; testCaseKey: string }[]) => ({
  key,
  status: statusCategory === "done" ? "Closed" : "Open",
  statusCategory,
  links,
});

test("a closed bug whose case still fails where it was found is queued for a retest", () => {
  const queue = retestQueue(
    [
      { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Fail"), cycle("PROJ-TR-2", "Pass")] },
      { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-1", "Blocked")] },
    ],
    [bug("PROJ-90", "done", [{ cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-1" }, { cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-2" }])],
  );
  assert.equal(queue.length, 2);
  assert.deepEqual(queue[0], {
    bug: "PROJ-90",
    bugStatus: "Closed",
    testCaseKey: "PROJ-TC-1",
    cycle: "PROJ-TR-1",
    result: "Fail",
    // Listed, not used to drop the entry: without dates it may predate the bug.
    elsewhere: [{ cycle: "PROJ-TR-2", result: "Pass" }],
  });
  assert.equal(queue[1]!.result, "Blocked");
});

test("an open bug, or a case that passes where the bug was found, is not queued", () => {
  const queue = retestQueue(
    [
      { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Fail")] },
      { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-1", "Pass")] },
    ],
    [
      bug("PROJ-91", "indeterminate", [{ cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-1" }]),
      bug("PROJ-92", "done", [{ cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-2" }]),
      bug("PROJ-93", null, [{ cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-1" }]),
    ],
  );
  assert.deepEqual(queue, []);
});

test("a case re-run in the same cycle counts by the result it has, not the empty duplicate", () => {
  const queue = retestQueue(
    [{ testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Fail"), cycle("PROJ-TR-1", null)] }],
    [bug("PROJ-94", "done", [{ cycle: "PROJ-TR-1", testCaseKey: "PROJ-TC-1" }])],
  );
  assert.equal(queue.length, 1);
  assert.deepEqual(queue[0]!.elsewhere, []);
});

test("every result name the report shows comes with its outcome", () => {
  const runs = summariseStoryRuns([
    { testCaseKey: "PROJ-TC-1", cycles: [cycle("PROJ-TR-1", "Pass"), cycle("PROJ-TR-2", "Work In Progress")] },
    { testCaseKey: "PROJ-TC-2", cycles: [cycle("PROJ-TR-1", null), cycle("PROJ-TR-2", "Blocked")] },
  ]);
  assert.deepEqual(runs.outcomes, {
    Pass: "pass",
    "Work In Progress": "other",
    "Not Executed": "not-run",
    Blocked: "blocked",
  });
});

// Another tool's words, invented here: the code must not know any tool's names.
const OTHER_TOOL = resultVocabulary("TODO", { PASSED: "pass", FAILED: "fail", ABORTED: "blocked" });

test("another tool's names are kept as they are and judged by their outcome", () => {
  const caseCycles = [
    { testCaseKey: "PROJ-T-1", cycles: [cycle("PROJ-E-1", "FAILED"), cycle("PROJ-E-2", "PASSED")] },
    { testCaseKey: "PROJ-T-2", cycles: [cycle("PROJ-E-1", null)] },
    { testCaseKey: "PROJ-T-3", cycles: [cycle("PROJ-E-1", "RETEST NEEDED")] },
  ];
  const runs = summariseIn(caseCycles, OTHER_TOOL);
  assert.deepEqual(runs.cycles[0]!.byResult, [
    { name: "FAILED", count: 1 },
    { name: "RETEST NEEDED", count: 1 },
    { name: "TODO", count: 1 },
  ]);
  // A result nobody configured here still means somebody ran the case, so it counts as run.
  assert.equal(runs.casesExecuted, 2);
  assert.equal(runs.outcomes["RETEST NEEDED"], "other");
  assert.equal(runs.outcomes["TODO"], "not-run");

  const queue = retestQueueIn(
    caseCycles,
    [
      bug("PROJ-95", "done", [
        { cycle: "PROJ-E-1", testCaseKey: "PROJ-T-1" },
        { cycle: "PROJ-E-1", testCaseKey: "PROJ-T-3" },
      ]),
    ],
    OTHER_TOOL,
  );
  // FAILED is red; a name the vocabulary does not know is not taken for a failure either.
  assert.deepEqual(
    queue.map((entry) => [entry.testCaseKey, entry.result, entry.elsewhere]),
    [["PROJ-T-1", "FAILED", [{ cycle: "PROJ-E-2", result: "PASSED" }]]],
  );
});

test("Pass in QMetry's words means nothing to another tool's vocabulary", () => {
  assert.equal(OTHER_TOOL.outcome("Pass"), "other");
  assert.equal(QMETRY_RESULTS.outcome("PASSED"), "other");
  assert.equal(QMETRY_RESULTS.outcome("Not Executed"), "not-run");
});

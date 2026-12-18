import test from "node:test";
import assert from "node:assert/strict";
import { retestQueue, summariseStoryRuns } from "./storyRuns.js";
import type { QMetryTestCaseCycle } from "./skills/qmetry.js";

const cycle = (key: string, executionResult: string | null): QMetryTestCaseCycle => ({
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

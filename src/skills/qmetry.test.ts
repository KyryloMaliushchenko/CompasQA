import test from "node:test";
import assert from "node:assert/strict";
import {
  findQMetryFolderByPath,
  findQMetryFolderPathById,
  parseQMetryFolderUrl,
  summariseCycleRun,
  toQMetryDate,
  type QMetryFolder,
} from "./qmetry.js";

test("a folder URL yields folderId and projectId, also when its query is percent-encoded", () => {
  const plain = "https://example.atlassian.net/jira/apps/x/y/TestCase?projectId=10000&folderId=12346";
  assert.deepEqual(parseQMetryFolderUrl(plain), { folderId: 12346, projectId: 10000 });
  assert.deepEqual(parseQMetryFolderUrl(plain.replace("?", "%3F").replace(/=/g, "%3D").replace("&", "%26")), {
    folderId: 12346,
    projectId: 10000,
  });
  assert.throws(() => parseQMetryFolderUrl("https://example.atlassian.net/jira/apps/x"), /folderId/);
});

const tree: QMetryFolder[] = [
  { id: 1, name: "QA", children: [{ id: 2, name: "History", children: [{ id: 3, name: "Delete" }] }, { id: 4, name: "Delete" }] },
];

test("paths resolve segment by segment, so duplicated names are not confused", () => {
  assert.equal(findQMetryFolderByPath(tree, "QA / History / delete")?.id, 3);
  assert.equal(findQMetryFolderByPath(tree, "QA/Delete")?.id, 4);
  assert.equal(findQMetryFolderByPath(tree, "QA / Histroy / Delete"), null);
  assert.equal(findQMetryFolderPathById(tree, 3), "QA / History / Delete");
});

test("cycle dates are converted to the only format the API accepts", () => {
  assert.equal(toQMetryDate("2026-10-05"), "05/Oct/2026 00:00");
  assert.equal(toQMetryDate("2026-12-31T17:30"), "31/Dec/2026 17:30");
  assert.throws(() => toQMetryDate("05.10.2026"));
});

const ANA = "712020:aaaa";
const BORYS = "712020:bbbb";

const executions = [
  { key: "PROJ-TC-1", summary: "a", result: "Pass", mapId: 1, executedById: ANA, executedOn: "02/Oct/2026 09:15" },
  { key: "PROJ-TC-2", summary: "b", result: "Fail", mapId: 2, executedById: ANA, executedOn: "05/Oct/2026 14:46" },
  { key: "PROJ-TC-3", summary: "c", result: "Fail", mapId: 3, executedById: ANA, executedOn: "03/Oct/2026 11:00" },
  { key: "PROJ-TC-4", summary: "d", result: "Blocked", mapId: 4, executedById: BORYS, executedOn: "04/Oct/2026 08:30" },
  { key: "PROJ-TC-5", summary: "e", result: "Not Executed", mapId: 5, executedById: null, executedOn: null },
];

const defects = [
  { key: "PROJ-99", summary: "bug", status: "In Progress", priority: "High", testCaseKey: "PROJ-TC-2", executedOn: null },
  // The same bug comes back once per step execution — it must not be counted twice.
  { key: "PROJ-99", summary: "bug", status: "In Progress", priority: "High", testCaseKey: "PROJ-TC-4", executedOn: null },
];

test("a run is summarised by what the executions say, never by the cycle's status", () => {
  const summary = summariseCycleRun(executions, defects);

  assert.equal(summary.total, 5);
  assert.equal(summary.passed, 1);
  assert.equal(summary.failed, 2);
  assert.equal(summary.notExecuted, 1);
  assert.equal(summary.other, 1); // Blocked
  assert.deepEqual(
    summary.byResult.map((entry) => `${entry.count} ${entry.name}`),
    ["2 Fail", "1 Blocked", "1 Not Executed", "1 Pass"],
  );
});

test("a cycle with unexecuted cases is never complete — 'everything passed' cannot be inferred", () => {
  assert.equal(summariseCycleRun(executions, defects).complete, false);
  assert.equal(summariseCycleRun(executions.filter((e) => e.result !== "Not Executed"), defects).complete, true);
  // An empty cycle is not a complete run either.
  assert.equal(summariseCycleRun([], []).complete, false);
});

test("who executed the run is counted per person, and the dates are ordered as dates, not as text", () => {
  const summary = summariseCycleRun(executions, defects);

  assert.deepEqual(summary.executedBy, [
    { accountId: ANA, count: 3 },
    { accountId: BORYS, count: 1 },
  ]);
  // "02/Oct" < "05/Oct" as text too, but "11/Oct" would not be — the range is parsed.
  assert.deepEqual(summary.executedOn, { first: "02/Oct/2026 09:15", last: "05/Oct/2026 14:46" });
  assert.deepEqual(summariseCycleRun([executions[4]!], []).executedBy, []);
  assert.equal(summariseCycleRun([executions[4]!], []).executedOn, null);
});

test("a failed case with no bug linked to it is reported, and a bug is listed once with all its cases", () => {
  const summary = summariseCycleRun(executions, defects);

  assert.deepEqual(summary.failedWithoutDefect, ["PROJ-TC-3"]);
  assert.equal(summary.defects.length, 1);
  assert.deepEqual(summary.defects[0]?.testCaseKeys, ["PROJ-TC-2", "PROJ-TC-4"]);
});

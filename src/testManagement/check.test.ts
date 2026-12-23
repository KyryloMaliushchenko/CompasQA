import test from "node:test";
import assert from "node:assert/strict";
import { collectShapes, gatedAdapter, infoAfterCheck, mergeShapes, parseToolCheck, safeFieldName, safePath, shapeOf, type ToolCheck } from "./check.js";
import { QMETRY_INFO } from "./info.js";
import { problemsWithCases, problemsWithRuns, runToolCheck } from "./runCheck.js";
import { NotCheckedError, NotSupportedError, type StoryCase, type StoryRunsReport, type TestManagementAdapter, type TestManagementInfo } from "./types.js";

// An invented tool, built from its documentation: it declares reads and a write.
const NEW_TOOL: TestManagementInfo = {
  kind: "qmetry", // the kinds are a closed list; the maturity is what matters here
  label: "NewTool",
  maturity: "experimental",
  can: { readCases: true, createCases: true, readRuns: true, createCycles: false, reportRuns: false, automationFlow: false },
};

const checkOf = (outcomes: Partial<Record<"readCases" | "readRuns", "passed" | "failed" | "skipped">>, tool = NEW_TOOL.kind): ToolCheck => ({
  version: 1,
  project: "PROJ",
  tool,
  checkedAt: "2026-12-23T10:00:00.000Z",
  story: "PROJ-1",
  capabilities: Object.entries(outcomes).map(([capability, outcome]) => ({ capability: capability as "readCases", outcome: outcome!, detail: "" })),
});

test("a verified tool is used as it declares, whatever a check said", () => {
  assert.equal(infoAfterCheck(QMETRY_INFO, null), QMETRY_INFO);
  assert.equal(infoAfterCheck(QMETRY_INFO, checkOf({ readCases: "failed" })), QMETRY_INFO);
});

test("an experimental tool reads nothing until a check has passed it", () => {
  const info = infoAfterCheck(NEW_TOOL, null);
  assert.equal(info.can.readCases, false);
  assert.equal(info.can.readRuns, false);
  assert.deepEqual(info.awaitingCheck, ["readCases", "readRuns"]);
});

test("an experimental tool reads what passed, and never writes", () => {
  const info = infoAfterCheck(NEW_TOOL, checkOf({ readCases: "passed", readRuns: "skipped" }));
  assert.equal(info.can.readCases, true);
  assert.equal(info.can.readRuns, false);
  assert.equal(info.can.createCases, false, "a write cannot be proven by reading");
  assert.deepEqual(info.awaitingCheck, ["readRuns"]);
});

test("a check of another tool proves nothing about this one", () => {
  const info = infoAfterCheck(NEW_TOOL, checkOf({ readCases: "passed" }, "none"));
  assert.equal(info.can.readCases, false);
});

test("a stored check is trusted only when it is whole", () => {
  assert.ok(parseToolCheck(checkOf({ readCases: "passed" })));
  assert.equal(parseToolCheck({ ...checkOf({}), version: 2 }), null);
  assert.equal(parseToolCheck({ ...checkOf({}), checkedAt: "yesterday" }), null);
  assert.equal(parseToolCheck({ ...checkOf({}), capabilities: [{ capability: "readCases", outcome: "maybe", detail: "" }] }), null);
  assert.equal(parseToolCheck("not a check"), null);
});

test("a shape carries field names and types, never a value", () => {
  const answer = {
    data: [
      { key: "PROJ-TC-1", summary: "Pay by card at checkout", priority: { name: "High" }, folder: null, steps: 3 },
      { key: "PROJ-TC-2", summary: "Refund", priority: null, folder: { path: "/Shop/Checkout" }, steps: 1, archived: false },
    ],
    total: 2,
  };
  const shape = shapeOf(answer);
  const text = JSON.stringify(shape);
  for (const value of ["PROJ-TC-1", "Pay by card", "High", "/Shop/Checkout", "Refund"]) assert.ok(!text.includes(value), value);
  assert.deepEqual(shape, {
    data: [
      {
        archived: "boolean",
        folder: { "<one of>": ["null", { path: "string" }] },
        key: "string",
        priority: { "<one of>": ["null", { name: "string" }] },
        steps: "number",
        summary: "string",
      },
    ],
    total: "number",
  });
});

test("a field name that is data, or an id of the site, is hidden", () => {
  assert.equal(safeFieldName("summary"), "summary");
  assert.equal(safeFieldName("customfield_10020"), "customfield_<n>");
  assert.equal(safeFieldName("ana@example.com"), "<key>");
  assert.equal(safeFieldName("PROJ-12"), "<key>");
  assert.equal(safeFieldName("Work In Progress"), "<key>");
  // A map keyed by ids or names collapses into one entry, whatever its size.
  assert.deepEqual(shapeOf({ "PROJ-1": { count: 1 }, "PROJ-2": { count: 4 } }), { "<key>": { count: "number" } });
});

test("shapes of one request merge, and a mixed array says what it may hold", () => {
  assert.deepEqual(mergeShapes(["string", "string"]), "string");
  assert.deepEqual(shapeOf([1, "a", null]), [{ "<one of>": ["null", "number", "string"] }]);
  assert.deepEqual(shapeOf([]), []);
  assert.deepEqual(
    collectShapes([
      { method: "GET", path: "/rest/api/latest/testcases/{id}", shape: { a: "string" } },
      { method: "GET", path: "/rest/api/latest/testcases/{id}", shape: { b: "number" } },
    ]),
    [{ method: "GET", path: "/rest/api/latest/testcases/{id}", shape: { a: "string", b: "number" } }],
  );
});

test("a path keeps the words of the API and nothing of the site", () => {
  assert.equal(
    safePath("https://shop-team.atlassian.net/rest/api/3/issue/PROJ-12/changelog?jql=key%3DPROJ-12"),
    "/rest/api/{id}/issue/{id}/changelog",
  );
  assert.equal(safePath("https://api.example.com/api/v2/testcases/1234/versions/1/teststeps"), "/api/v2/testcases/{id}/versions/{id}/teststeps");
  assert.equal(safePath("/projects/10001/testcase-folders"), "/projects/{id}/testcase-folders");
});

// ---- Running a check against a fake adapter ----

const testCase = (key: string): StoryCase => ({ key, summary: `Case ${key}`, status: "Done", priority: "High", folder: null, url: null });

function runsOf(cases: number, cycles: StoryRunsReport["cycles"]): StoryRunsReport {
  return { testCases: cases, cycles, neverRun: [], casesExecuted: Math.min(cases, 1), bugs: [], retest: [], outcomes: { Pass: "pass" } };
}

function fakeAdapter(
  info: TestManagementInfo,
  answers: { cases: Record<string, StoryCase[] | Error>; runs?: StoryRunsReport | Error },
): TestManagementAdapter {
  return {
    info,
    storyCases: async (key) => {
      const answer = answers.cases[key] ?? [];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    storyRuns: async () => {
      if (!answers.runs) throw new Error("no runs");
      if (answers.runs instanceof Error) throw answers.runs;
      return answers.runs;
    },
  };
}

const NOW = () => new Date("2026-12-23T10:00:00.000Z");
const outcome = (check: ToolCheck, capability: string) => check.capabilities.find((entry) => entry.capability === capability)?.outcome;

test("the first story with cases is read for cases and runs, and both pass when they add up", async () => {
  const adapter = fakeAdapter(NEW_TOOL, {
    cases: { "PROJ-3": [], "PROJ-2": [testCase("PROJ-TC-1"), testCase("PROJ-TC-2")] },
    runs: runsOf(2, [{ key: "PROJ-TR-1", summary: "Run 1", status: null, cases: 2, byResult: [{ name: "Pass", count: 2 }], url: null }]),
  });
  const check = await runToolCheck({ adapter, project: "PROJ", stories: ["PROJ-3", "PROJ-2", "PROJ-1"], explain: String, now: NOW });
  assert.equal(check.story, "PROJ-2");
  assert.equal(outcome(check, "readCases"), "passed");
  assert.equal(outcome(check, "readRuns"), "passed");
  assert.equal(outcome(check, "createCases"), "skipped");
  assert.equal(check.checkedAt, "2026-12-23T10:00:00.000Z");
});

test("stories without cases prove nothing: the check is skipped, not passed", async () => {
  const adapter = fakeAdapter(NEW_TOOL, { cases: {} });
  const check = await runToolCheck({ adapter, project: "PROJ", stories: ["PROJ-1", "PROJ-2"], explain: String, now: NOW });
  assert.equal(outcome(check, "readCases"), "skipped");
  assert.equal(outcome(check, "readRuns"), "skipped");
  assert.equal(check.story, null);
});

test("an answer that does not map to cases fails the read", async () => {
  const broken = { ...testCase("PROJ-TC-1"), summary: "" };
  const adapter = fakeAdapter(NEW_TOOL, { cases: { "PROJ-1": [broken] } });
  const check = await runToolCheck({ adapter, project: "PROJ", stories: ["PROJ-1"], explain: String, now: NOW });
  assert.equal(outcome(check, "readCases"), "failed");
  assert.match(check.capabilities[0]!.detail, /case 1 has no summary/);
  assert.equal(outcome(check, "readRuns"), "skipped");
});

test("a refused read is explained, and runs whose counts do not add up fail", async () => {
  const refused = fakeAdapter(NEW_TOOL, { cases: { "PROJ-1": new Error("NewTool API returned 401") } });
  const check = await runToolCheck({ adapter: refused, project: "PROJ", stories: ["PROJ-1"], explain: () => "Check the key.", now: NOW });
  assert.equal(outcome(check, "readCases"), "failed");
  assert.equal(check.capabilities[0]!.detail, "Check the key.");

  const miscounted = fakeAdapter(NEW_TOOL, {
    cases: { "PROJ-1": [testCase("PROJ-TC-1")] },
    runs: runsOf(1, [{ key: "PROJ-TR-1", summary: "Run 1", status: null, cases: 1, byResult: [{ name: "PASSED", count: 2 }], url: null }]),
  });
  const second = await runToolCheck({ adapter: miscounted, project: "PROJ", stories: ["PROJ-1"], explain: String, now: NOW });
  assert.equal(outcome(second, "readRuns"), "failed");
  assert.match(second.capabilities[1]!.detail, /holds 1 cases but has 2 results/);
  assert.match(second.capabilities[1]!.detail, /"PASSED" has no outcome/);
});

test("cases with no cycle prove the runs read answered, not that results map: skipped", async () => {
  const adapter = fakeAdapter(NEW_TOOL, { cases: { "PROJ-1": [testCase("PROJ-TC-1")] }, runs: runsOf(1, []) });
  const check = await runToolCheck({ adapter, project: "PROJ", stories: ["PROJ-1"], explain: String, now: NOW });
  assert.equal(outcome(check, "readRuns"), "skipped");
});

test("a tool that does not read says so, and a verified tool's writes stay offered", async () => {
  const notReading = fakeAdapter({ ...NEW_TOOL, can: { ...NEW_TOOL.can, readCases: false, readRuns: false } }, { cases: {} });
  const check = await runToolCheck({ adapter: notReading, project: "PROJ", stories: ["PROJ-1"], explain: String, now: NOW });
  assert.equal(outcome(check, "readCases"), "skipped");

  const verified = fakeAdapter(QMETRY_INFO, { cases: { "PROJ-1": new NotSupportedError(QMETRY_INFO, "x") } });
  const second = await runToolCheck({ adapter: verified, project: "PROJ", stories: ["PROJ-1"], explain: String, now: NOW });
  assert.match(second.capabilities.find((entry) => entry.capability === "createCases")!.detail, /read back each time/);
});

test("problems are named, and a sound answer has none", () => {
  assert.deepEqual(problemsWithCases([testCase("PROJ-TC-1")]), []);
  assert.deepEqual(problemsWithCases([testCase("PROJ-TC-1"), testCase("PROJ-TC-1")]), ["the same case is listed twice"]);
  assert.deepEqual(problemsWithRuns(runsOf(3, []), 2), ["it counted 3 test cases where 2 were read"]);
});

test("an experimental tool refuses an unchecked read with the command that checks it", async () => {
  const adapter = fakeAdapter(NEW_TOOL, { cases: { "PROJ-1": [testCase("PROJ-TC-1")] }, runs: runsOf(1, []) });
  const unchecked = gatedAdapter(adapter, null, "PROJ");
  await assert.rejects(unchecked.storyCases("PROJ-1"), (error: Error) => {
    assert.ok(error instanceof NotCheckedError);
    assert.match(error.message, /NewTool support in QA Compass is experimental/);
    assert.match(error.message, /qa-compass tool:check PROJ$/);
    return true;
  });

  const halfChecked = gatedAdapter(adapter, checkOf({ readCases: "passed", readRuns: "failed" }), "PROJ");
  assert.equal((await halfChecked.storyCases("PROJ-1")).length, 1);
  await assert.rejects(halfChecked.storyRuns("PROJ-1"), NotCheckedError);

  // A verified tool is handed back as it is.
  const verified = fakeAdapter(QMETRY_INFO, { cases: {} });
  assert.equal(gatedAdapter(verified, null, "PROJ"), verified);
});

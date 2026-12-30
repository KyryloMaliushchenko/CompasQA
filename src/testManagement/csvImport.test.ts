import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCsv } from "../csv.js";
import { validateProjectProfile, type ProjectProfile } from "../projects.js";
import { NOT_A_JIRA_KEY, UNREADABLE_BUG } from "./bugs.js";
import { csvAdapter } from "./csv.js";
import {
  CASE_FIELDS,
  CsvImportError,
  csvResults,
  defectReferences,
  parseCsvImport,
  planCsvImport,
  readCases,
  resolveColumns,
  safeUrl,
  type CsvImportInput,
} from "./csvImport.js";
import { saveCsvImport } from "./importStore.js";
import { csvInfo, infoAfterImport, testManagementInfo } from "./info.js";

const SHOP = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "testdata", "DEMO.json"), "utf8")) as ProjectProfile;
Object.assign(SHOP, { key: "SHOP", name: "Online shop", qmetry: null, automation: null });

// An online shop's exports, in the shape a TestRail-like tool writes them. Invented.
const CASES = [
  "ID,Title,Section Hierarchy,Priority,References,Steps",
  'C101,Checkout with a saved card,Checkout > Payment,High,"SHOP-12, SHOP-15",1. Open the cart',
  ",,,,,2. Pay with the saved card",
  'C102,"Checkout with a new card, then save it",Checkout > Payment,Medium,SHOP-12,',
  "C103,Coupon applies once,Checkout > Coupons,Low,https://your-team.atlassian.net/browse/SHOP-20,",
  "C104,Wishlist survives logout,Account,Low,,",
].join("\n");

const RESULTS = [
  "ID,Case ID,Status,Run,Defects",
  "T1,C101,Passed,Sprint 12 regression,",
  "T2,C102,Failed,Sprint 12 regression,SHOP-31",
  'T3,C102,Retest,Sprint 13 regression,"SHOP-31, 4471"',
  "T4,C103,,Sprint 13 regression,",
  "T5,C999,Passed,Sprint 13 regression,",
].join("\n");

const file = (name: string, text: string) => ({ name, parsed: parseCsv(text, name) });

function input(overrides: Partial<CsvImportInput> = {}): CsvImportInput {
  return {
    projectKey: "SHOP",
    cases: file("cases.csv", CASES),
    runs: [file("results.csv", RESULTS)],
    named: {},
    saved: null,
    results: {},
    now: new Date("2026-12-28T10:00:00Z"),
    ...overrides,
  };
}

test("columns are guessed from common names, and a results export's own ID does not pass for the case", () => {
  const plan = planCsvImport(input());
  const header = (columns: Record<string, { header: string } | null>) =>
    Object.fromEntries(Object.entries(columns).map(([field, use]) => [field, use?.header ?? null]));
  assert.deepEqual(header(plan.report.cases.columns), {
    key: "ID",
    summary: "Title",
    stories: "References",
    folder: "Section Hierarchy",
    priority: "Priority",
    status: null,
    url: null,
  });
  assert.deepEqual(header(plan.report.runs[0]!.columns), { case: "Case ID", result: "Status", run: "Run", defects: "Defects" });
  assert.ok(Object.values(plan.report.cases.columns).every((use) => use === null || use.how === "guessed"));
});

test("a case on several rows is one case; a row without an id is a step; stories are the keys in the cell", () => {
  const plan = planCsvImport(input());
  assert.equal(plan.report.cases.count, 4);
  assert.equal(plan.report.cases.rowsWithoutKey, 1);
  assert.equal(plan.report.cases.withoutStory, 1);
  assert.equal(plan.report.cases.stories, 3);
  assert.deepEqual(
    plan.data.testCases.map((testCase) => [testCase.key, testCase.stories]),
    [
      ["C101", ["SHOP-12", "SHOP-15"]],
      ["C102", ["SHOP-12"]],
      ["C103", ["SHOP-20"]],
      ["C104", []],
    ],
  );
  assert.equal(plan.data.testCases[1]!.summary, "Checkout with a new card, then save it");

  const merged = readCases(
    parseCsv("ID,Title,References,Priority\nC1,Pay,SHOP-1,\nc1,,SHOP-2,High\n", "c.csv"),
    resolveColumns(parseCsv("ID,Title,References,Priority\n", "c.csv"), CASE_FIELDS, {}, {}, "c.csv", "SHOP"),
  );
  assert.deepEqual(merged.testCases, [
    { key: "C1", summary: "Pay", status: null, priority: "High", folder: null, url: null, stories: ["SHOP-1", "SHOP-2"] },
  ]);
});

test("results keep the run they are in; an empty result is not run; a case the export lacks is reported, not kept", () => {
  const plan = planCsvImport(input());
  assert.deepEqual(
    plan.data.results!.map((result) => [result.case, result.run, result.result, result.defects]),
    [
      ["C101", "Sprint 12 regression", "Passed", []],
      ["C102", "Sprint 12 regression", "Failed", ["SHOP-31"]],
      ["C102", "Sprint 13 regression", "Retest", ["SHOP-31", "4471"]],
      ["C103", "Sprint 13 regression", null, []],
    ],
  );
  assert.deepEqual(plan.report.runs[0]!.unknownCases, ["C999"]);
  assert.deepEqual(plan.report.results, [
    { name: "Failed", count: 1, outcome: "fail" },
    { name: "Not run", count: 1, outcome: "not-run" },
    { name: "Passed", count: 1, outcome: "pass" },
    { name: "Retest", count: 1, outcome: "other" },
  ]);
});

test("a results file without a run column is one run, named after the file", () => {
  const plan = planCsvImport(input({ runs: [file("Sprint 14 smoke.csv", "Case ID,Result\nC101,Pass\nC103,Blocked\n")] }));
  assert.equal(plan.report.runs[0]!.wholeFileRun, "Sprint 14 smoke");
  assert.deepEqual(new Set(plan.data.results!.map((result) => result.run)), new Set(["Sprint 14 smoke"]));
});

test("a column named on the command line wins; one the file lacks is refused, never replaced by a guess", () => {
  const named = planCsvImport(input({ named: { folder: "Section Hierarchy", summary: "Steps" } }));
  assert.deepEqual(named.report.cases.columns.summary, { header: "Steps", how: "named" });
  // "Title" stays unused rather than being guessed into another field.
  assert.equal(named.report.cases.columns.folder!.how, "named");

  assert.throws(
    () => planCsvImport(input({ named: { stories: "Requirements" } })),
    /The column chosen for stories, "Requirements", is not in cases\.csv\. Its columns: "ID", "Title"/,
  );
  assert.throws(
    () => planCsvImport(input({ saved: { tool: null, columns: { key: "Case Key" } } })),
    /The SHOP profile's column for key, "Case Key", is not in cases\.csv/,
  );
});

test("an optional field can be left out; a required one cannot", () => {
  const plan = planCsvImport(input({ named: { folder: "" } }));
  assert.equal(plan.report.cases.columns.folder, null);
  assert.equal(plan.reading.columns.folder, null, "kept out the next time too");
  assert.throws(() => planCsvImport(input({ named: { key: "" } })), /needs a column for key/);
});

test("a required field with no column is refused with the file's columns", () => {
  assert.throws(
    () => planCsvImport(input({ cases: file("cases.csv", "Name,Coverage\nPay,SHOP-1\n") })),
    /cases\.csv has no column QA Compass knows for key \(the test case's id\)\. Its columns: "Name", "Coverage"\. Name the column with --column key="<column>"/,
  );
});

test("cases that cover no story of the project are refused, showing what the column holds", () => {
  assert.throws(
    () => planCsvImport(input({ projectKey: "CART" })),
    /None of the 4 test cases in cases\.csv names a story of CART in "References"\. Its first values: "SHOP-12, SHOP-15"/,
  );
});

test("results that name none of the cases are refused, with how the cases are named", () => {
  assert.throws(
    () => planCsvImport(input({ runs: [file("results.csv", "Case ID,Status\nT1,Passed\nT2,Failed\n")] })),
    /None of the results in results\.csv names a test case of cases\.csv in "Case ID"\. Its first values: "T1", "T2"\. The cases are named like "C101"/,
  );
});

test("a refusal names the field to change, in words that hold without the command line", () => {
  const refusal = (() => {
    try {
      planCsvImport(input({ projectKey: "CART" }));
    } catch (error) {
      return error;
    }
    return null;
  })();
  assert.ok(refusal instanceof CsvImportError);
  assert.equal(refusal.field, "stories");
  assert.doesNotMatch(refusal.fact, /--/, "the setup page shows the fact; the flags are the terminal's");
  assert.match(refusal.message, /--column stories="<column>"/);
  assert.ok(refusal.message.startsWith(refusal.fact));
});

test("a results column needs a results file", () => {
  assert.throws(() => planCsvImport(input({ runs: [], named: { result: "Status" } })), /--column result is a column of a results export/);
  assert.throws(() => planCsvImport(input({ named: { colour: "Red" } as never })), /--column colour: QA Compass reads key, summary/);
});

test("the profile keeps the columns used, so a re-import and a teammate read the same", () => {
  const first = planCsvImport(input({ tool: "TestRail", results: { Retest: "fail" } }));
  assert.deepEqual(first.reading, {
    tool: "TestRail",
    columns: {
      key: "ID",
      summary: "Title",
      stories: "References",
      folder: "Section Hierarchy",
      priority: "Priority",
      case: "Case ID",
      result: "Status",
      run: "Run",
      defects: "Defects",
    },
    results: { Retest: "fail" },
  });
  assert.equal(first.report.results.find((result) => result.name === "Retest")!.outcome, "fail");
  assert.deepEqual(validateProjectProfile({ ...SHOP, csv: first.reading }), []);

  // Read again from the profile: every column is "saved", and a cases-only import keeps the run columns.
  const again = planCsvImport(input({ saved: first.reading, runs: [] }));
  assert.equal(again.report.cases.columns.key!.how, "saved");
  assert.equal(again.reading.columns.result, "Status");
  assert.equal(again.reading.tool, "TestRail");
  assert.equal(again.data.results, null, "no results file: nothing is said about runs");
});

test("result words: common ones by outcome, without case; the team's own win; anything else is other", () => {
  const vocabulary = csvResults({ retest: "fail" });
  const outcomes = ["Passed", "PASS", "ok", "Failed", "Blocked", "Untested", "Not Executed", "To do", "Not run", "Retest", "In Progress", "Skipped"].map(
    (name) => vocabulary.outcome(name),
  );
  assert.deepEqual(outcomes, ["pass", "pass", "pass", "fail", "blocked", "not-run", "not-run", "not-run", "not-run", "fail", "other", "other"]);
});

test("a link must be http or https; bugs are Jira keys where there are any, other text as written", () => {
  assert.equal(safeUrl("https://example.com/cases/C1"), "https://example.com/cases/C1");
  assert.equal(safeUrl("javascript:alert(1)"), null);
  assert.equal(safeUrl("ftp://example.com/x"), null);
  assert.deepEqual(defectReferences("SHOP-31, https://your-team.atlassian.net/browse/shop-32; 4471"), ["SHOP-31", "SHOP-32", "4471"]);
});

test("a kept import is read back only when it is one, of this project", () => {
  const plan = planCsvImport(input());
  const kept = JSON.parse(JSON.stringify(plan.data));
  assert.ok(parseCsvImport(kept, "shop"));
  assert.equal(parseCsvImport(kept, "CART"), null);
  assert.equal(parseCsvImport({ ...kept, version: 2 }, "SHOP"), null);
  assert.equal(parseCsvImport("not an import", "SHOP"), null);
});

test("the profile's csv block is validated, and excludes the other tools", () => {
  assert.deepEqual(validateProjectProfile({ ...SHOP, csv: { tool: null, columns: {} } }), []);
  const problems = validateProjectProfile({
    ...SHOP,
    qmetry: { projectId: 1 },
    csv: { tool: "", columns: { colour: "Red", key: 5 }, results: { Retest: "maybe" }, extra: true },
  });
  for (const expected of [
    /csv\.extra is not a known setting/,
    /csv\.tool must be the tool's name/,
    /csv\.columns\.colour is not a field/,
    /csv\.columns\.key must be a column name/,
    /csv\.results\.Retest must be one of pass, fail, blocked, not-run, other/,
    /a project keeps its test cases in one tool: remove the csv block, or set qmetry to null/,
  ]) {
    assert.ok(problems.some((problem) => expected.test(problem)), `${expected} in:\n${problems.join("\n")}`);
  }
});

test("the tool's info: named after the tool, runs only where the profile reads them and this computer has them", () => {
  const reading = planCsvImport(input({ tool: "TestRail" })).reading;
  const declared = testManagementInfo({ qmetry: null, csv: reading });
  assert.equal(declared.kind, "csv");
  assert.equal(declared.label, "TestRail (imported from CSV)");
  assert.equal(declared.maturity, "verified");
  assert.deepEqual(declared.can, { readCases: true, createCases: false, readRuns: true, createCycles: false, reportRuns: false, automationFlow: false });
  assert.equal(csvInfo({ tool: null, columns: { key: "ID" } }).can.readRuns, false);
  assert.equal(csvInfo({ tool: null, columns: {} }).label, "imported CSV files");

  assert.equal(infoAfterImport(declared, null).imported, null);
  const casesOnly = infoAfterImport(declared, { importedAt: "2026-12-28T10:00:00.000Z", files: { cases: "cases.csv", runs: [] }, results: null });
  assert.equal(casesOnly.can.readRuns, false);
  assert.deepEqual(casesOnly.imported, { at: "2026-12-28T10:00:00.000Z", files: ["cases.csv"], runs: false });
});

test("the adapter answers a story's cases and runs from the import, and asks Jira only about Jira keys", async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "qa-compass-csv-"));
  const variables = {
    QA_COMPASS_HOME: home,
    JIRA_BASE_URL: "https://example.atlassian.net",
    JIRA_EMAIL: "tester@example.com",
    JIRA_API_TOKEN: "jira-token-for-tests",
  };
  const before = Object.fromEntries(Object.keys(variables).map((name) => [name, process.env[name]]));
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  Object.assign(process.env, variables);
  const asked: string[] = [];
  globalThis.fetch = (async (request: string | URL | Request) => {
    const url = new URL(String(request));
    asked.push(url.pathname);
    if (url.pathname === "/rest/api/3/issue/SHOP-31") {
      return new Response(JSON.stringify({ key: "SHOP-31", fields: { summary: "Saved card is charged twice", status: { name: "Done", statusCategory: { key: "done" } } } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`asked for ${url.href}`);
  }) as typeof fetch;

  const plan = planCsvImport(input({ results: { Retest: "fail" } }));
  const profile: ProjectProfile = { ...SHOP, csv: plan.reading };
  // Nothing imported here yet: the reads say what to run, rather than answering "no coverage".
  await assert.rejects(csvAdapter({ ...profile, key: "CART" }).storyCases("CART-1"), /Nothing of CART has been imported on this computer yet/);

  saveCsvImport(plan.data);
  const adapter = csvAdapter(profile);
  assert.deepEqual(adapter.info.imported, { at: "2026-12-28T10:00:00.000Z", files: ["cases.csv", "results.csv"], runs: true });
  assert.deepEqual(
    (await adapter.storyCases("shop-12")).map((testCase) => [testCase.key, testCase.folder, testCase.url]),
    [
      ["C101", "Checkout > Payment", null],
      ["C102", "Checkout > Payment", null],
    ],
  );
  assert.deepEqual(await adapter.storyCases("SHOP-99"), []);

  const runs = await adapter.storyRuns("SHOP-12");
  assert.equal(runs.testCases, 2);
  assert.deepEqual(
    runs.cycles.map((cycle) => [cycle.key, cycle.byResult, cycle.url]),
    [
      ["Sprint 12 regression", [{ name: "Failed", count: 1 }, { name: "Passed", count: 1 }], null],
      ["Sprint 13 regression", [{ name: "Retest", count: 1 }], null],
    ],
  );
  assert.deepEqual(runs.outcomes, { Passed: "pass", Failed: "fail", Retest: "fail" });
  assert.deepEqual(
    runs.bugs.map((bug) => [bug.key, bug.summary, bug.statusCategory]),
    [
      ["4471", NOT_A_JIRA_KEY, null],
      ["SHOP-31", "Saved card is charged twice", "done"],
    ],
  );
  assert.notEqual(NOT_A_JIRA_KEY, UNREADABLE_BUG);
  assert.deepEqual(asked, ["/rest/api/3/issue/SHOP-31"], "4471 is another tracker's number: Jira is not asked about it");
  // The bug is done while C102 still fails in both runs: both are to be retested.
  assert.deepEqual(
    runs.retest.map((entry) => [entry.bug, entry.testCaseKey, entry.cycle, entry.result]),
    [
      ["SHOP-31", "C102", "Sprint 12 regression", "Failed"],
      ["SHOP-31", "C102", "Sprint 13 regression", "Retest"],
    ],
  );

  const neverRun = await adapter.storyRuns("SHOP-15");
  assert.deepEqual(neverRun.cycles.map((cycle) => cycle.key), ["Sprint 12 regression"]);

  // A cases-only import says nothing about runs, rather than "never run".
  saveCsvImport(planCsvImport(input({ runs: [] })).data);
  const casesOnly = csvAdapter(profile);
  assert.equal(casesOnly.info.can.readRuns, false);
  await assert.rejects(casesOnly.storyRuns("SHOP-12"), /had no results export, so nothing is known here about its runs/);
});

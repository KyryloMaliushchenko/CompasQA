import test from "node:test";
import assert from "node:assert/strict";
import { compareWithQMetryCounts, renderRunReport, type RunResults } from "./runReport.js";

const results: RunResults = {
  project: "PROJ",
  readAt: "2026-10-07T08:00:00.000Z",
  cycle: {
    key: "PROJ-TR-501",
    summary: "SHOP_RUN_01_<Access> & history",
    folder: "Checkout",
    status: "In Progress",
    url: "https://qtmcloud.example/cycle/1",
  },
  requirements: ["PROJ-5003"],
  summary: {
    total: 4,
    byResult: [
      { name: "Pass", count: 2 },
      { name: "Fail", count: 1 },
      { name: "Not Executed", count: 1 },
    ],
    executed: 3,
    notExecuted: 1,
    passed: 2,
    failed: 1,
    other: 0,
    complete: false,
    failedWithoutDefect: ["PROJ-TC-3"],
    executedBy: [{ accountId: "acc-1", count: 3 }],
    executedOn: { first: "05/Oct/2026 14:46", last: "05/Oct/2026 15:00" },
    defects: [{ key: "PROJ-100", summary: "Counter is wrong", status: "To Do", testCaseKeys: ["PROJ-TC-2"] }],
  },
  executedBy: [{ name: "Ana Tester", count: 3 }],
  qmetrySummary: [
    { result: "Pass", count: 2 },
    { result: "Fail", count: 1 },
    { result: "Not Executed", count: 1 },
  ],
  executions: [
    { key: "PROJ-TC-1", summary: "Happy path", result: "Pass" } as RunResults["executions"][number],
    { key: "PROJ-TC-2", summary: "Counter <b>bold</b>", result: "Fail" } as RunResults["executions"][number],
    { key: "PROJ-TC-3", summary: "Empty page", result: "Fail" } as RunResults["executions"][number],
    { key: "PROJ-TC-4", summary: "Numbering", result: "Not Executed" } as RunResults["executions"][number],
  ],
};

test("the report states the counts, the incomplete run and the bugs", () => {
  const html = renderRunReport(results);

  assert.match(html, /<b>4<\/b>test cases/);
  assert.match(html, /<div class="count pass"><b>2<\/b>Pass<\/div>/);
  assert.match(html, /Not a complete run/);
  assert.match(html, /1 of 4 test case\(s\) were never executed/);
  assert.match(html, /PROJ-100 \[To Do\]/);
  assert.match(html, /Failed with no bug linked:<\/b> PROJ-TC-3/);
  assert.match(html, /Executed by Ana Tester \(3\) between 05\/Oct\/2026 14:46 and 05\/Oct\/2026 15:00/);
  // The cycle's own status is reported as what it is: set by hand, not the source of the numbers.
  assert.match(html, /status there is "In Progress"/);
});

test("ticket text is escaped, never rendered", () => {
  const html = renderRunReport(results);

  assert.ok(!html.includes("<b>bold</b>"), "a summary with markup must not reach the page as markup");
  assert.match(html, /Counter &lt;b&gt;bold&lt;\/b&gt;/);
  assert.match(html, /SHOP_RUN_01_&lt;Access&gt; &amp; history/);
});

test("a disagreement with QMetry's own summary is stated, not reconciled", () => {
  assert.deepEqual(compareWithQMetryCounts(results), []);

  const diverged: RunResults = {
    ...results,
    qmetrySummary: [
      { result: "Pass", count: 3 },
      { result: "Fail", count: 1 },
    ],
  };
  assert.deepEqual(compareWithQMetryCounts(diverged), [
    "Pass: 2 from the executions, 3 in QMetry's own summary",
    "Not Executed: 1 from the executions, 0 in QMetry's own summary",
  ]);
  assert.match(renderRunReport(diverged), /QMetry's own summary differs from the executions/);
  assert.match(renderRunReport(diverged), /Pass: 2 from the executions, 3 in QMetry&#39;s own summary/);
});

test("a file written before the summary was read reports no disagreement", () => {
  const { qmetrySummary: _dropped, ...older } = results;
  assert.deepEqual(compareWithQMetryCounts(older as RunResults), []);
});

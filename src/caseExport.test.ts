import test from "node:test";
import assert from "node:assert/strict";
import { analysisToCsv, csvCell, CSV_COLUMNS } from "./caseExport.js";
import type { AnalysisFile } from "./testcases.js";

const FILE: AnalysisFile = {
  version: 1,
  ticket: "PROJ-12",
  kind: "short",
  testCases: [
    {
      id: 1,
      title: "Saving a draft keeps it",
      type: "Positive",
      priority: "High",
      preconditions: "Signed in as an editor",
      steps: [
        { action: "Open a new draft", expected: "The editor opens" },
        { action: "Type \"Hello, world\" and save", testData: "Hello, world", expected: "Saved\nwith a toast" },
      ],
      tracesTo: "AC1",
      regression: true,
      automation: "To be automated",
    },
    {
      id: 2,
      title: "=HYPERLINK(\"https://example.com\")",
      type: "Negative",
      priority: "Low",
      preconditions: "",
      steps: [{ action: "-1+2", expected: "- nothing happens" }],
      tracesTo: "AC2",
      regression: false,
      automation: "No automation",
    },
  ],
};

/** A small RFC 4180 reader, to read back what was written. */
function parse(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < csv.length; i += 1) {
    const char = csv[i]!;
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') (cell += '"'), (i += 1);
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") row.push(cell), (cell = "");
    else if (char === "\r" && csv[i + 1] === "\n") row.push(cell), rows.push(row), (row = []), (cell = ""), (i += 1);
    else cell += char;
  }
  return rows;
}

test("one row per step, the case's id on each and its own fields on its first row only", () => {
  const rows = parse(analysisToCsv(FILE));
  assert.deepEqual(rows[0], [...CSV_COLUMNS]);
  assert.equal(rows.length, 1 + 3);
  assert.deepEqual(rows[1], [
    "PROJ-12-TC1", "Saving a draft keeps it", "Positive", "High", "Signed in as an editor", "1",
    "Open a new draft", "", "The editor opens", "AC1", "Yes", "To be automated", "PROJ-12",
  ]);
  assert.deepEqual(rows[2]!.slice(0, 2), ["PROJ-12-TC1", ""]);
  assert.equal(rows[2]![6], 'Type "Hello, world" and save');
  assert.equal(rows[2]![8], "Saved\nwith a toast");
});

test("only the numbered cases are exported, and a number the analysis lacks is refused", () => {
  const rows = parse(analysisToCsv(FILE, [2]));
  assert.deepEqual(rows.slice(1).map((row) => row[0]), ["PROJ-12-TC2"]);
  assert.throws(() => analysisToCsv(FILE, [2, 9]), /no test case 9/);
});

test("a cell a spreadsheet would run as a formula is defused, and ordinary text is not touched", () => {
  const row = parse(analysisToCsv(FILE, [2]))[1]!;
  assert.equal(row[1], "'=HYPERLINK(\"https://example.com\")");
  assert.equal(row[6], "'-1+2");
  assert.equal(row[8], "- nothing happens");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell(" padded "), '" padded "');
});

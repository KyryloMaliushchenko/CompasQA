import fs from "node:fs";
import { savedAnalysisFile } from "./analysisFiles.js";
import { validateAnalysisFile, type AnalysisFile } from "./testcases.js";

/**
 * The test cases an analysis suggests, as CSV — for a team whose tool QA Compass cannot write to
 * (or that keeps its cases in none), and for anyone who wants them in a spreadsheet.
 *
 * One row per step, which is the shape the CSV importers of Xray, Zephyr Scale and TestRail all
 * take. `Case ID` is on every row and the case's own fields only on its first row, so a case is
 * recognised whichever way an importer groups rows: by a column whose value changes (Case ID), or
 * by a column that is filled only where a case starts (Summary). The column names are plain words,
 * to be mapped in the importer's own screen.
 */

export const CSV_COLUMNS = [
  "Case ID",
  "Summary",
  "Type",
  "Priority",
  "Preconditions",
  "Step",
  "Action",
  "Test Data",
  "Expected Result",
  "Traces To",
  "Regression",
  "Automation",
  "Linked Issue",
] as const;

/**
 * A cell as RFC 4180 writes it, and defused for a spreadsheet: ticket text reaches these cells, and
 * a cell that starts with = + @ (or a tab) is run as a formula when the file is opened in Excel or
 * Sheets. Such a cell gets a leading apostrophe — which those programs hide — rather than being
 * changed in any other way. A leading "-" is left alone unless a digit, "(" or "=" follows, because
 * "- the user …" is common in steps and harmless.
 */
export function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+@\t\r]/.test(text) || /^-[\d(=]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) || text !== text.trim() ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The analysis as CSV text, every case or only the numbered ones. */
export function analysisToCsv(file: AnalysisFile, only?: readonly number[]): string {
  const wanted = only ? new Set(only) : null;
  const missing = only?.filter((id) => !file.testCases.some((testCase) => testCase.id === id)) ?? [];
  if (missing.length) throw new Error(`The analysis of ${file.ticket} has no test case ${missing.join(", ")}.`);

  const rows: (string | number)[][] = [[...CSV_COLUMNS]];
  for (const testCase of file.testCases) {
    if (wanted && !wanted.has(testCase.id)) continue;
    testCase.steps.forEach((step, index) => {
      const first = index === 0;
      rows.push([
        `${file.ticket}-TC${testCase.id}`,
        first ? testCase.title : "",
        first ? testCase.type : "",
        first ? testCase.priority : "",
        first ? testCase.preconditions : "",
        index + 1,
        step.action,
        step.testData ?? "",
        step.expected,
        first ? testCase.tracesTo : "",
        first ? (testCase.regression ? "Yes" : "No") : "",
        first ? testCase.automation : "",
        first ? file.ticket : "",
      ]);
    });
  }
  // CRLF, as RFC 4180 has it: every importer reads it, and so does a spreadsheet on any system.
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** The saved analysis of a story, read and checked. */
export function readSavedAnalysis(key: string): AnalysisFile {
  const file = savedAnalysisFile(key, "testcases.json");
  if (!fs.existsSync(file)) throw new Error(`There is no saved analysis of ${key} with test cases (${file}).`);
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  const problems = validateAnalysisFile(parsed);
  if (problems.length) throw new Error(`${file} is not a valid analysis:\n  - ${problems.join("\n  - ")}`);
  return parsed as AnalysisFile;
}

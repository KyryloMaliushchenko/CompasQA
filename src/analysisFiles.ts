import fs from "node:fs/promises";
import path from "node:path";
import { compassPaths } from "./home.js";
import { readOpenQuestions, summariseAnalysis, type AnalysisSummary, type OpenQuestion } from "./analysisStatus.js";
import { validateAnalysisFile, type AnalysisFile, type AnalysisTestCase } from "./testcases.js";

/**
 * Reads a ticket's saved analysis from the user's analyses folder (`analyses/` in their QA Compass
 * folder) and hands the text to summariseAnalysis. Read-only.
 */
const DIR = compassPaths().analyses;

/** The files one saved analysis consists of. */
export type AnalysisFileKind = "md" | "testcases.json" | "testcases.csv" | "html";

/** Where a ticket's saved analysis file is, whether or not it exists yet. */
export function savedAnalysisFile(key: string, kind: AnalysisFileKind): string {
  return path.join(DIR, `${key.toUpperCase()}.${kind}`);
}

const ISSUE_KEY = /^[A-Za-z][A-Za-z0-9]+-\d+$/;

/**
 * A command's `--from`: a ticket key means that ticket's saved test cases, anything else is a path.
 * The key form is what a person and the console type — the folder is the user's, and typing its
 * absolute path into every command is how the wrong file gets created in QMetry.
 */
export function testCasesFileFrom(value: string): string {
  return ISSUE_KEY.test(value) ? savedAnalysisFile(value, "testcases.json") : value;
}

export type SavedAnalysisStatus =
  | { key: string; saved: false }
  | ({ key: string; saved: true; savedAt: string; report: string | null } & AnalysisSummary);

/**
 * The status plus what the counts are counts *of*. `analysis:detail` serves it to the QA pipeline
 * UI, which ticks the questions and the suggested cases and sends the ticked ids on to
 * `jira:report-questions` and `qmetry:create --only`.
 */
export type SavedAnalysisDetail =
  | { key: string; saved: false }
  | ({
      key: string;
      saved: true;
      savedAt: string;
      report: string | null;
      /** Null when the report has no open questions section — not the same as an empty one. */
      questions: OpenQuestion[] | null;
      /**
       * The rows of testcases.json, or null when it is missing or does not validate. A file that
       * does not validate is reported as absent rather than half-read: `qmetry:create` would
       * refuse it anyway, and offering rows that cannot be created is worse than offering none.
       */
      testCases: AnalysisTestCase[] | null;
    } & AnalysisSummary);

async function readOrNull(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Everything both readers need off the disk, read once. */
async function readSaved(key: string) {
  const markdownPath = path.join(DIR, `${key}.md`);
  const markdown = await readOrNull(markdownPath);
  if (markdown === null) return null;

  // A testcases.json that does not parse is reported as unknown, like one that is missing.
  const testCasesText = await readOrNull(path.join(DIR, `${key}.testcases.json`));
  let testCasesFile: unknown = null;
  try {
    testCasesFile = testCasesText === null ? null : JSON.parse(testCasesText);
  } catch {
    testCasesFile = null;
  }

  const hasReport = (await readOrNull(path.join(DIR, `${key}.html`))) !== null;
  return {
    markdown,
    testCasesFile,
    savedAt: (await fs.stat(markdownPath)).mtime.toISOString(),
    report: hasReport ? `${key}.html` : null,
  };
}

export async function readAnalysisStatus(key: string): Promise<SavedAnalysisStatus> {
  const saved = await readSaved(key);
  if (saved === null) return { key, saved: false };
  return {
    key,
    saved: true,
    savedAt: saved.savedAt,
    report: saved.report,
    ...summariseAnalysis(saved.markdown, saved.testCasesFile),
  };
}

export async function readAnalysisDetail(key: string): Promise<SavedAnalysisDetail> {
  const saved = await readSaved(key);
  if (saved === null) return { key, saved: false };
  const valid = saved.testCasesFile !== null && validateAnalysisFile(saved.testCasesFile).length === 0;
  return {
    key,
    saved: true,
    savedAt: saved.savedAt,
    report: saved.report,
    questions: readOpenQuestions(saved.markdown),
    testCases: valid ? (saved.testCasesFile as AnalysisFile).testCases : null,
    ...summariseAnalysis(saved.markdown, saved.testCasesFile),
  };
}

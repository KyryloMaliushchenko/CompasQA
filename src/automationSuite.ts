import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PLAYWRIGHT_CLI, REPO } from "./automationRunner.js";

/**
 * The UI suite as its code says it is: which tests exist, and which QMetry cases each one says it
 * automates. Shared by `automation:case`, `automation:try`, `automation:set mark-automated` and
 * `automation:queue`.
 *
 * Read with `playwright test --list`, which loads every spec and runs nothing — so the answer is
 * the one the next run will act on, including a spec that no longer loads. The only link between a
 * test and a case is the test's own annotation, `{ type: "case", description: "PROJ-TC-…" }`;
 * nothing here matches a test to a case by its title.
 */
export const SUITE_CONFIG = "automation/playwright.config.ts";
const CASE_KEY = /^[A-Z][A-Z0-9]+-TC-[0-9]+$/;

export interface SuiteTest {
  /** From the repository root, with forward slashes: automation/e2e/templates/list.spec.ts. */
  file: string;
  line: number;
  /** The describe blocks and the test, joined with " › ". */
  title: string;
  /** The cases the test is annotated with; empty for a test nobody has linked to a case yet. */
  cases: string[];
}

interface ListedNote {
  type: string;
  description?: string;
}
interface ListedSpec {
  title: string;
  file: string;
  line: number;
  tests?: { annotations?: ListedNote[] }[];
}
interface ListedSuite {
  title?: string;
  specs?: ListedSpec[];
  suites?: ListedSuite[];
}
/** The part of Playwright's JSON report a listing fills in. */
export interface SuiteListing {
  suites?: ListedSuite[];
  errors?: { message?: string }[];
}

function caseKeysOf(notes: ListedNote[]): string[] {
  return [
    ...new Set(
      notes
        .filter((note) => note.type === "case" && typeof note.description === "string")
        .map((note) => note.description!.trim().toUpperCase())
        .filter((key) => CASE_KEY.test(key)),
    ),
  ];
}

/**
 * One entry per check — the specs under e2e/, not the login setup — from a listing. A run with
 * --repeat-each lists every test once per repeat; those collapse into one.
 */
export function suiteTests(listing: SuiteListing): SuiteTest[] {
  const tests = new Map<string, SuiteTest>();
  const walk = (suite: ListedSuite, titles: string[]): void => {
    for (const spec of suite.specs ?? []) {
      if (!spec.file.startsWith("e2e/")) continue;
      const file = `automation/${spec.file}`;
      const title = [...titles, spec.title].join(" › ");
      const id = `${file}:${spec.line} ${title}`;
      const cases = caseKeysOf((spec.tests ?? []).flatMap((test) => test.annotations ?? []));
      const known = tests.get(id);
      tests.set(id, { file, line: spec.line, title, cases: known ? [...new Set([...known.cases, ...cases])] : cases });
    }
    for (const child of suite.suites ?? []) walk(child, child.title ? [...titles, child.title] : titles);
  };
  // The top level is one suite per file, titled with the file's path: not a describe block.
  for (const fileSuite of listing.suites ?? []) walk(fileSuite, []);
  return [...tests.values()];
}

/** Playwright's JSON report, from the first "{" — dotenv prints a line of its own before it. */
export function parseReport<T>(output: string): T {
  const start = output.indexOf("{");
  if (start < 0) throw new Error("Playwright printed no report.");
  return JSON.parse(output.slice(start)) as T;
}

function firstLine(text: string): string {
  // Playwright colours its errors; the escape sequences are noise in a one-line message.
  const plain = text.replace(new RegExp(String.fromCharCode(27) + "[[][0-9;]*m", "g"), "");
  return plain.split("\n").find((line) => line.trim())?.trim() ?? plain.trim();
}

/** Reads the suite from its code. A spec that does not load is an error, in Playwright's words. */
export function listSuite(): SuiteTest[] {
  let output: string;
  try {
    output = execFileSync(process.execPath, [PLAYWRIGHT_CLI, "test", "--config", SUITE_CONFIG, "--list", "--reporter=json"], {
      cwd: REPO,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    // A load error exits non-zero and still prints the report, with the error in it.
    output = String((error as { stdout?: unknown }).stdout ?? "");
    if (!output.includes("{")) throw new Error(`The suite could not be listed: ${firstLine(String((error as Error).message))}`);
  }
  const listing = parseReport<SuiteListing>(output);
  const problem = listing.errors?.find((error) => error.message)?.message;
  if (problem) throw new Error(`The suite does not load: ${firstLine(problem)}`);
  return suiteTests(listing);
}

export function testsForCase(tests: SuiteTest[], key: string): SuiteTest[] {
  const wanted = key.toUpperCase();
  return tests.filter((test) => test.cases.includes(wanted));
}

const QUOTE = `[${String.fromCharCode(34, 39, 96)}]`;

/** Whether a file's text names the key as a string literal — "PROJ-TC-1", never inside "PROJ-TC-12". */
export function namesCase(text: string, key: string): boolean {
  return new RegExp(`${QUOTE}${key.toUpperCase()}${QUOTE}`).test(text);
}

/**
 * Whether the committed version of a file (HEAD) carries the key. "Automated" in QMetry claims a
 * test exists; a test only in somebody's working tree can vanish with a `git checkout`, so the
 * claim waits for the commit.
 */
export function committedWithCase(file: string, key: string): boolean {
  try {
    const text = execFileSync("git", ["show", `HEAD:${file}`], {
      cwd: REPO,
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return namesCase(text, key);
  } catch {
    return false;
  }
}

/**
 * Why a path cannot be tried as a spec, or null when it can: it must be a spec of the suite under
 * automation/e2e, not the copy-me template, and it must exist.
 */
export function specProblem(given: string, exists: (file: string) => boolean = fs.existsSync): string | null {
  const relative = given.split(path.sep).join("/").replace(/^[.][/]/, "");
  if (!relative.startsWith("automation/e2e/") || relative.split("/").includes("..")) {
    return `${given} is not under automation/e2e/ — name the spec from the repository root, e.g. automation/e2e/templates/list.spec.ts`;
  }
  if (!relative.endsWith(".spec.ts")) return `${given} is not a spec file (*.spec.ts)`;
  if (path.posix.basename(relative).startsWith("_")) return `${given} is ignored by the suite (a file starting with "_" is a template, not a check)`;
  if (!exists(path.join(REPO, relative))) return `${given} does not exist`;
  return null;
}

// ---- What a try run showed ------------------------------------------------------------------

interface ReportResult {
  status: string;
  error?: { message?: string };
}
interface ReportSpec extends ListedSpec {
  tests?: { annotations?: ListedNote[]; results?: ReportResult[] }[];
}
interface ReportSuite {
  title?: string;
  specs?: ReportSpec[];
  suites?: ReportSuite[];
}
export interface TryReport {
  suites?: ReportSuite[];
  errors?: { message?: string }[];
}

export interface TriedTest {
  title: string;
  file: string;
  line: number;
  cases: string[];
  passed: number;
  failed: number;
  skipped: number;
  /** Repeats that never started — a setup they depend on failed. Not a skip: there is no result. */
  notRun: number;
  /** The first failure's first line — Playwright's own summary of it. */
  firstError?: string;
}

export interface TryOutcome {
  tests: TriedTest[];
  /** The login setup failed, so nothing was checked. */
  setupError?: string;
  verdict: "stable" | "unstable" | "unproven";
}

/**
 * Each test's runs, counted, and one verdict: stable when every test passed every time; unstable
 * when any run failed; unproven when nothing failed but something never ran — a skip on this
 * environment, or a repeat that never started because the login failed, proves nothing about the
 * test. Retries are off in a try, so a pass is a first pass.
 */
export function tryOutcome(report: TryReport): TryOutcome {
  const tests = new Map<string, TriedTest>();
  let setupError: string | undefined;
  const walk = (suite: ReportSuite, titles: string[]): void => {
    for (const spec of suite.specs ?? []) {
      const results = (spec.tests ?? []).flatMap((test) => test.results ?? []);
      const notRun = (spec.tests ?? []).filter((test) => (test.results ?? []).length === 0).length;
      if (!spec.file.startsWith("e2e/")) {
        const failure = results.find((result) => result.status !== "passed" && result.status !== "skipped");
        if (failure && !setupError) setupError = firstLine(failure.error?.message ?? "the login setup failed");
        continue;
      }
      const title = [...titles, spec.title].join(" › ");
      const file = `automation/${spec.file}`;
      const id = `${file}:${spec.line} ${title}`;
      const entry = tests.get(id) ?? {
        title,
        file,
        line: spec.line,
        cases: caseKeysOf((spec.tests ?? []).flatMap((test) => test.annotations ?? [])),
        passed: 0,
        failed: 0,
        skipped: 0,
        notRun: 0,
      };
      entry.notRun += notRun;
      for (const result of results) {
        if (result.status === "passed") entry.passed += 1;
        else if (result.status === "skipped") entry.skipped += 1;
        else {
          entry.failed += 1;
          entry.firstError ??= firstLine(result.error?.message ?? result.status);
        }
      }
      tests.set(id, entry);
    }
    for (const child of suite.suites ?? []) walk(child, child.title ? [...titles, child.title] : titles);
  };
  for (const fileSuite of report.suites ?? []) walk(fileSuite, []);
  const all = [...tests.values()];
  const verdict = all.some((test) => test.failed > 0)
    ? "unstable"
    : all.length === 0 || setupError || all.some((test) => test.skipped > 0 || test.notRun > 0)
      ? "unproven"
      : "stable";
  return { tests: all, ...(setupError ? { setupError } : {}), verdict };
}

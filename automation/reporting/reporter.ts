import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from "@playwright/test/reporter";
import { classifyFailure } from "./classify.js";
import { canBeBaseline, computeDelta } from "./compare.js";
import { FLAKY, formatDuration, plural, renderRunReport, SKIPS, TESTS } from "./render.js";
import type { LiveRun, RunCounts, RunDelta, RunRecord, RunStatus, TestRecord } from "./types.js";

const AUTOMATION_DIR = fileURLToPath(new URL("../", import.meta.url));
const RUNS_DIR = path.join(AUTOMATION_DIR, "runs");
const ARTIFACTS_DIR = path.join(RUNS_DIR, "_artifacts");
const LIVE_FILE = path.join(RUNS_DIR, "live.json");
const STAMP_PATTERN = /^\d{4}-\d{2}-\d{2}-\d{6}$/;

/** Older runs are pruned: traces and video are large, and last month's run is never read. */
const KEEP_RUNS = 20;

const stripAnsi = (text: string): string => text.replace(/\u001B\[[0-9;]*m/g, "");

function stamp(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-` +
    `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

function currentCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    // Not a failure: the report simply cannot say which version of the suite ran.
    return "unknown";
  }
}

function statusOf(test: TestCase): RunStatus {
  switch (test.outcome()) {
    case "skipped":
      return "skipped";
    case "flaky":
      return "flaky";
    case "unexpected":
      return "failed";
    default:
      return "passed";
  }
}

/** Whether `--grep` narrowed this run. Playwright's unfiltered default is a match-all regex. */
function isFiltered(config: FullConfig): boolean {
  const patterns = Array.isArray(config.grep) ? config.grep : [config.grep];
  const everything = patterns.every((pattern) => pattern?.source === ".*");
  const inverted = config.grepInvert !== undefined && config.grepInvert !== null;
  return !everything || inverted;
}

/**
 * Whether the run left out a spec file the suite has — `qa-compass ui list` narrows by file, and
 * Playwright tells a reporter nothing about that filter. Without this, a run of one file was
 * recorded, compared and publishable as the whole suite. A filter by line inside a file is still
 * not seen; every file the suite has is, which is what a whole run means.
 */
function leavesOutSpecFiles(suite: Suite): boolean {
  const loaded = new Set(suite.allTests().map((test) => path.relative(AUTOMATION_DIR, test.location.file).split(path.sep).join("/")));
  const e2e = path.join(AUTOMATION_DIR, "e2e");
  if (!fs.existsSync(e2e)) return false;
  return fs
    .readdirSync(e2e, { recursive: true, encoding: "utf8" })
    .map((file) => `e2e/${file.split(path.sep).join("/")}`)
    .filter((file) => file.endsWith(".spec.ts") && !path.posix.basename(file).startsWith("_"))
    .some((file) => !loaded.has(file));
}

const CASE_KEY = /^[A-Z][A-Z0-9]+-TC-\d+$/;

/** The QMetry cases a test is annotated with; anything that is not a test case key is ignored. */
function casesOf(test: TestCase): string[] {
  return [
    ...new Set(
      test.annotations
        .filter((note) => note.type === "case" && typeof note.description === "string")
        .map((note) => note.description!.trim().toUpperCase())
        .filter((key) => CASE_KEY.test(key)),
    ),
  ];
}

// Written after every test while a run is going, so the console can show it as it happens, and
// removed when the run ends — its absence is what "nothing is running" means. Renamed into place
// so a reader never sees half a file.
function writeLive(live: LiveRun): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const temporary = `${LIVE_FILE}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(live), "utf8");
  fs.renameSync(temporary, LIVE_FILE);
}

function suiteNameOf(relativeFile: string): string {
  const parts = relativeFile.split("/");
  const first = parts[0] ?? "?";
  return first === "e2e" ? (parts[1] ?? "e2e") : first;
}

function previousRun(exclude: string, filtered: boolean): RunRecord | null {
  if (!fs.existsSync(RUNS_DIR)) return null;
  const candidates = fs
    .readdirSync(RUNS_DIR)
    .filter((name) => STAMP_PATTERN.test(name) && name !== exclude)
    .sort()
    .reverse();

  for (const name of candidates) {
    const file = path.join(RUNS_DIR, name, "run.json");
    if (!fs.existsSync(file)) continue;
    try {
      const record = JSON.parse(fs.readFileSync(file, "utf8")) as RunRecord;
      if (!canBeBaseline(record, filtered)) continue;
      return record;
    } catch {
      // A half-written run.json from an interrupted run is skipped rather than failing the report.
      continue;
    }
  }
  return null;
}

function prune(): void {
  const runs = fs
    .readdirSync(RUNS_DIR)
    .filter((name) => STAMP_PATTERN.test(name))
    .sort()
    .reverse();
  for (const name of runs.slice(KEEP_RUNS)) {
    fs.rmSync(path.join(RUNS_DIR, name), { recursive: true, force: true });
  }
}

/**
 * Writes a per-run archive and a short summary of what changed.
 *
 * Playwright's own HTML report is kept alongside for digging into traces; this one answers the
 * question a tester actually has after a scheduled run — what is different from last time, and
 * what did not get checked at all.
 */
export default class AutomationReporter implements Reporter {
  private root: Suite | undefined;
  private startedAt = new Date();
  private baseUrl = "";
  private filtered = false;
  private live: LiveRun | null = null;

  onBegin(config: FullConfig, suite: Suite): void {
    this.root = suite;
    this.startedAt = new Date();
    const project = config.projects.find((candidate) => candidate.name === "chromium") ?? config.projects[0];
    this.baseUrl = String(project?.use?.baseURL ?? "unknown environment");
    this.filtered = isFiltered(config) || leavesOutSpecFiles(suite);
    this.live = {
      startedAt: this.startedAt.toISOString(),
      pid: process.pid,
      baseUrl: this.baseUrl,
      filtered: this.filtered,
      // The login setup is a test to Playwright, not a check anyone reads a result of.
      total: suite.allTests().filter((test) => this.isCheck(test)).length,
      tests: [],
    };
    writeLive(this.live);
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    if (!this.live || !this.isCheck(test)) return;
    const relativeFile = path.relative(AUTOMATION_DIR, test.location.file).replace(/\\/g, "/");
    const id = `${relativeFile} › ${test.titlePath().slice(3).join(" › ") || test.title}`;
    const status = result.status === "passed" ? "passed" : result.status === "skipped" ? "skipped" : "failed";
    const entry = { id, suite: suiteNameOf(relativeFile), title: test.title, cases: casesOf(test), status, retry: result.retry } as const;
    // A retry replaces the attempt before it: the live list shows where each test stands now.
    this.live.tests = [...this.live.tests.filter((known) => known.id !== id), entry];
    writeLive(this.live);
  }

  private isCheck(test: TestCase): boolean {
    return path.relative(AUTOMATION_DIR, test.location.file).replace(/\\/g, "/").startsWith("e2e/");
  }

  async onEnd(_result: FullResult): Promise<void> {
    fs.rmSync(LIVE_FILE, { force: true });
    const tests: TestRecord[] = [];

    for (const test of this.root?.allTests() ?? []) {
      const relativeFile = path.relative(AUTOMATION_DIR, test.location.file).replace(/\\/g, "/");
      const titles = test.titlePath().slice(3);
      const status = statusOf(test);
      // For a flaky test the last result is the retry that passed, so taking the error from it
      // loses the reason exactly when it is most wanted: "flaky" with no explanation is a line
      // nobody can act on. The attempt that failed is the one worth reporting, along with its
      // trace and screenshot.
      const failed = test.results.find((result) => result.error) ?? test.results.at(-1);
      const error = failed?.error?.message ? stripAnsi(failed.error.message).slice(0, 4000) : undefined;

      const record: TestRecord = {
        id: `${relativeFile} › ${titles.join(" › ") || test.title}`,
        suite: suiteNameOf(relativeFile),
        title: titles.at(-1) ?? test.title,
        status,
        durationMs: test.results.reduce((total, result) => total + result.duration, 0),
        attachments: (failed?.attachments ?? [])
          .map((attachment) => attachment.path)
          .filter((value): value is string => typeof value === "string")
          .map((value) => path.relative(RUNS_DIR, value).replace(/\\/g, "/")),
      };

      const cases = casesOf(test);
      if (cases.length > 0) record.cases = cases;

      const skipReason = test.annotations.find((note) => note.type === "skip" || note.type === "fixme")?.description;
      if (status === "skipped" && skipReason) record.skipReason = skipReason;
      if (error && (status === "failed" || status === "flaky")) {
        record.error = error;
        record.cause = classifyFailure(error);
      }

      tests.push(record);
    }

    // A check that a failed login kept from running is skipped with no annotation of its own. Say
    // so, or eight "no reason given" read as eight separate mysteries on a night the environment was down.
    const setupFailed = tests.find((test) => !test.id.startsWith("e2e/") && test.status === "failed");
    if (setupFailed) {
      for (const test of tests) {
        if (test.status === "skipped" && !test.skipReason && test.id.startsWith("e2e/")) {
          test.skipReason = `did not run — the setup "${setupFailed.title}" failed`;
        }
      }
    }

    const counts: RunCounts = {
      total: tests.length,
      passed: tests.filter((test) => test.status === "passed").length,
      failed: tests.filter((test) => test.status === "failed").length,
      flaky: tests.filter((test) => test.status === "flaky").length,
      skipped: tests.filter((test) => test.status === "skipped").length,
    };

    const name = stamp(this.startedAt);
    const directory = path.join(RUNS_DIR, name);
    fs.mkdirSync(directory, { recursive: true });

    // Playwright has finished writing traces and video by now, so the whole folder becomes this
    // run's archive instead of being overwritten by the next one.
    if (fs.existsSync(ARTIFACTS_DIR) && fs.readdirSync(ARTIFACTS_DIR).length > 0) {
      fs.renameSync(ARTIFACTS_DIR, path.join(directory, "artifacts"));
    }

    const run: RunRecord = {
      startedAt: name,
      finishedAt: new Date().toISOString(),
      durationMs: Date.now() - this.startedAt.getTime(),
      baseUrl: this.baseUrl,
      commit: currentCommit(),
      ...(this.filtered ? { filtered: true } : {}),
      counts,
      tests,
    };

    const delta = computeDelta(run, previousRun(name, this.filtered));
    const reportFile = path.join(directory, "index.html");
    fs.writeFileSync(path.join(directory, "run.json"), `${JSON.stringify(run, null, 2)}\n`, "utf8");
    fs.writeFileSync(reportFile, renderRunReport(run, delta), "utf8");
    prune();

    this.printSummary(run, delta, reportFile);

    // Opened only on failure: a green run that steals focus is a green run people stop running.
    if (counts.failed > 0 && process.platform === "win32" && !process.env["AUTOMATION_NO_OPEN"]) {
      spawn("cmd", ["/c", "start", "", reportFile], { detached: true, stdio: "ignore" }).unref();
    }
  }

  private printSummary(run: RunRecord, delta: RunDelta, reportFile: string): void {
    const { counts } = run;
    const lines: string[] = [
      "",
      `UI regression · ${run.baseUrl} · ${run.startedAt} · ${formatDuration(run.durationMs)}`,
      "",
      `  ${counts.total} ${plural(counts.total, TESTS)}    ${counts.passed} ✓    ${counts.failed} ✗    ` +
        `${counts.flaky} ${plural(counts.flaky, FLAKY)}    ${counts.skipped} ${plural(counts.skipped, SKIPS)}`,
      "",
    ];

    // Said out loud, because a count that is a fifth of the usual one otherwise reads as a suite
    // that lost most of its tests overnight.
    if (run.filtered === true) lines.push("  Partial run (--grep or chosen files) — this is not the whole suite.", "");

    if (delta.previous) {
      const changes = [
        ...delta.newFailures.map((test) => `    ✗  ${test.suite} · ${test.title}   failed for the first time`),
        ...delta.newlyFlaky.map((test) => `    ~  ${test.suite} · ${test.title}   became flaky`),
        ...delta.fixed.map((test) => `    ✓  ${test.suite} · ${test.title}   fixed`),
        ...delta.added.map((test) => `    +  ${test.suite} · ${test.title}   new test`),
      ];
      lines.push(
        changes.length ? `  New since ${delta.previous}:` : `  No change since ${delta.previous}.`,
        ...changes,
        "",
      );
    }

    const triage = run.tests.filter((test) => test.cause === "triage").length;
    const environment = run.tests.filter((test) => test.cause === "environment").length;
    if (triage + environment > 0) {
      lines.push(
        "  Failures by cause:",
        `    to triage          ${triage}`,
        `    environment        ${environment}`,
        "",
      );
    }

    const skipped = run.tests.filter((test) => test.status === "skipped");
    if (skipped.length > 0) {
      lines.push("  Skipped:");
      for (const test of skipped) {
        lines.push(`    ${test.suite} · ${test.title} — ${test.skipReason ?? "no reason given"}`);
      }
      lines.push("");
    }

    lines.push(`  Report: ${path.relative(process.cwd(), reportFile).replace(/\\/g, "/")}`, "");
    console.log(lines.join("\n"));
  }
}

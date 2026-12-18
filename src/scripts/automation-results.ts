import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { LiveRun, RunRecord } from "../../automation/reporting/types.js";
import { compactRun, latestByCase, RESULTS_BRANCH, RESULTS_FILE, type PublishedRun } from "../automationResults.js";
import { isAlive, runInProgress } from "../automationRunner.js";

/**
 * The automation suite's recent results, as JSON — for QA Compass's console. Read-only towards
 * everything shared: it fetches the `automation-results` branch (which updates this clone's
 * remote-tracking ref, nothing else) and reads it.
 *
 * On the machine that runs the suite it adds two things nobody else has: the run going on right
 * now (`runs/live.json`, written after every test) and a finished run not published yet. Both
 * are marked as local, so the console never presents them as what everyone sees.
 *
 * A failed fetch is not an error: the last fetched results are shown, with `fetchError` saying
 * they may be behind.
 */
const REPO = fileURLToPath(new URL("../../", import.meta.url));
const RUNS_DIR = path.join(REPO, "automation", "runs");
const LIVE_FILE = path.join(RUNS_DIR, "live.json");
// A live file this old is from a run that died without cleaning up, not one still going.
const LIVE_STALE_MS = 3 * 60 * 60_000;

function git(args: string[]): string {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function main() {
  let fetchError: string | null = null;
  try {
    git(["fetch", "--quiet", "origin", RESULTS_BRANCH]);
  } catch (error) {
    // A branch that does not exist yet is the normal state before the first publication, not a
    // failure to warn about; anything else (offline, no access) is.
    const stderr = String((error as { stderr?: unknown }).stderr ?? "");
    if (!/couldn't find remote ref/i.test(stderr)) fetchError = stderr.trim().split("\n")[0] || "git fetch failed";
  }

  let runs: PublishedRun[] = [];
  try {
    runs = (JSON.parse(git(["show", `origin/${RESULTS_BRANCH}:${RESULTS_FILE}`])) as { runs: PublishedRun[] }).runs ?? [];
  } catch {
    // Nothing published yet: an empty list, said as such by the console.
  }

  // This machine's latest finished run, if it is newer than anything published.
  let unpublished: (PublishedRun & { local: true }) | null = null;
  if (fs.existsSync(RUNS_DIR)) {
    const newest = fs.readdirSync(RUNS_DIR).filter((name) => /^\d{4}-\d{2}-\d{2}-\d{6}$/.test(name)).sort().at(-1);
    const file = newest ? path.join(RUNS_DIR, newest, "run.json") : null;
    if (file && fs.existsSync(file) && !runs.some((run) => run.startedAt === newest)) {
      unpublished = { ...compactRun(JSON.parse(fs.readFileSync(file, "utf8")) as RunRecord), local: true };
    }
  }

  let live: LiveRun | null = null;
  if (fs.existsSync(LIVE_FILE)) {
    try {
      const candidate = JSON.parse(fs.readFileSync(LIVE_FILE, "utf8")) as LiveRun;
      // Too old, or its process is gone: a run that died without cleaning up, not one still going.
      const going = candidate.pid === undefined || isAlive(candidate.pid);
      if (Date.now() - Date.parse(candidate.startedAt) < LIVE_STALE_MS && going) live = candidate;
    } catch {
      // Caught mid-write; the next read gets it.
    }
  }

  console.log(
    JSON.stringify(
      {
        runs,
        unpublished,
        live,
        // A run going on this machine — also before its first test and while it publishes, when
        // there is no live file to say so.
        running: runInProgress(),
        byCase: latestByCase(unpublished ? [unpublished, ...runs] : runs),
        fetchError,
      },
      null,
      2,
    ),
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  process.exit(1);
}

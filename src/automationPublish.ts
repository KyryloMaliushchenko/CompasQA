import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { RunRecord } from "../automation/reporting/types.js";
import { compactRun, mergePublished, RESULTS_BRANCH, RESULTS_FILE, type PublishedRun } from "./automationResults.js";

/**
 * Putting a run onto the `automation-results` branch — shared by `automation:publish` (by hand)
 * and `automation:run` (after the suite it started). WRITES: it pushes.
 *
 * The commit is built with git's plumbing (hash-object, mktree, commit-tree) and pushed by id, so
 * the working tree, the index and the checked-out branch are never touched: it can run at six in
 * the morning on a machine with half-finished work in it.
 */
const REPO = fileURLToPath(new URL("../", import.meta.url));
const RUNS_DIR = path.join(REPO, "automation", "runs");

function git(args: string[], input?: string): string {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8", ...(input !== undefined ? { input } : {}) }).trim();
}

/** The newest finished run on this machine. */
export function latestRun(): { name: string; run: RunRecord } | null {
  if (!fs.existsSync(RUNS_DIR)) return null;
  for (const name of fs.readdirSync(RUNS_DIR).filter((entry) => /^\d{4}-\d{2}-\d{2}-\d{6}$/.test(entry)).sort().reverse()) {
    const file = path.join(RUNS_DIR, name, "run.json");
    if (fs.existsSync(file)) return { name, run: JSON.parse(fs.readFileSync(file, "utf8")) as RunRecord };
  }
  return null;
}

/** Publishes one run and says so in one line: "Automation run … on …: N passed, M failed — published". */
export function publishRun(name: string, run: RunRecord): string {
  // The branch as the remote has it now; a first publication starts it.
  let parent: string | null = null;
  let published: PublishedRun[] = [];
  try {
    git(["fetch", "--quiet", "origin", RESULTS_BRANCH]);
    parent = git(["rev-parse", "--verify", `origin/${RESULTS_BRANCH}`]);
    published = (JSON.parse(git(["show", `${parent}:${RESULTS_FILE}`])) as { runs: PublishedRun[] }).runs ?? [];
  } catch {
    // No branch yet: this publication starts it.
  }

  const compact = compactRun(run);
  const runs = mergePublished(published, compact);
  const blob = git(["hash-object", "-w", "--stdin"], `${JSON.stringify({ runs }, null, 2)}\n`);
  const tree = git(["mktree"], `100644 blob ${blob}\t${RESULTS_FILE}\n`);
  const outcome = compact.blockedBy
    ? `did not run (${compact.blockedBy.title} failed)`
    : `${compact.counts.passed} passed, ${compact.counts.failed} failed`;
  const message = `Automation run ${name} on ${new URL(run.baseUrl).host}: ${outcome}`;
  const commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message]);
  git(["push", "--quiet", "origin", `${commit}:refs/heads/${RESULTS_BRANCH}`]);
  return `${message} — published (${runs.length} runs kept on ${RESULTS_BRANCH}).`;
}

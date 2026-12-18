/**
 * The automation suite's results as they are shared: the last few runs, compact, on a git branch
 * of this repository — so every tester's console shows them, not only the machine that ran them,
 * and nothing about them goes into QMetry. Pure: the commands do the git.
 *
 * A published run keeps what a reader needs — every test's status, the QMetry cases it covers, the
 * error and its cause — and drops the traces and video, which are large and only open on the
 * machine that ran the suite anyway.
 */
import type { FailureCause, RunCounts, RunRecord, RunStatus } from "../automation/reporting/types.js";

export const RESULTS_BRANCH = "automation-results";
export const RESULTS_FILE = "results.json";
/** How many runs the branch keeps: a week of mornings. */
export const KEEP_PUBLISHED = 7;
const ERROR_LENGTH = 1500;

export interface PublishedTest {
  id: string;
  suite: string;
  title: string;
  status: RunStatus;
  durationMs: number;
  cases: string[];
  error?: string;
  cause?: FailureCause;
  skipReason?: string;
}

export interface PublishedRun {
  /** The run's folder name, local time of the machine that ran it: 2026-12-07-061203. */
  startedAt: string;
  finishedAt?: string;
  durationMs: number;
  baseUrl: string;
  commit: string;
  filtered?: boolean;
  /** The checks only: the login setup is a test to Playwright, not a result anyone reads. */
  counts: RunCounts;
  /**
   * Set when the run never reached its checks — the login setup failed, so every check was skipped.
   * Such a run is published all the same: "last night's run did not happen, SIT was down" is what a
   * tester needs to see in the morning, and "0 failed" is what they would see otherwise.
   */
  blockedBy?: { title: string; error?: string; cause?: FailureCause };
  tests: PublishedTest[];
}

/** A check is a test under e2e/; anything else (the login setup) is how a run gets to them. */
const isCheck = (test: { id: string }): boolean => test.id.startsWith("e2e/");

export function compactRun(run: RunRecord): PublishedRun {
  const checks = run.tests.filter(isCheck);
  const blocker = run.tests.find((test) => !isCheck(test) && test.status === "failed");
  return {
    startedAt: run.startedAt,
    ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
    durationMs: run.durationMs,
    baseUrl: run.baseUrl,
    commit: run.commit,
    ...(run.filtered ? { filtered: true } : {}),
    counts: {
      total: checks.length,
      passed: checks.filter((test) => test.status === "passed").length,
      failed: checks.filter((test) => test.status === "failed").length,
      flaky: checks.filter((test) => test.status === "flaky").length,
      skipped: checks.filter((test) => test.status === "skipped").length,
    },
    ...(blocker
      ? {
          blockedBy: {
            title: blocker.title,
            ...(blocker.error ? { error: blocker.error.slice(0, ERROR_LENGTH) } : {}),
            ...(blocker.cause ? { cause: blocker.cause } : {}),
          },
        }
      : {}),
    tests: checks.map((test) => ({
      id: test.id,
      suite: test.suite,
      title: test.title,
      status: test.status,
      durationMs: test.durationMs,
      cases: test.cases ?? [],
      ...(test.error ? { error: test.error.slice(0, ERROR_LENGTH) } : {}),
      ...(test.cause ? { cause: test.cause } : {}),
      ...(test.skipReason ? { skipReason: test.skipReason } : {}),
    })),
  };
}

/** The published list with one more run: newest first, the same run never twice, the last few kept. */
export function mergePublished(existing: PublishedRun[], run: PublishedRun, keep = KEEP_PUBLISHED): PublishedRun[] {
  const same = (a: PublishedRun) => a.startedAt === run.startedAt && a.baseUrl === run.baseUrl;
  return [run, ...existing.filter((known) => !same(known))]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, keep);
}

export interface CaseResult {
  status: RunStatus;
  startedAt: string;
  /** When that run started as an absolute time; `startedAt` is the runner's local clock with no zone. */
  ranAt?: string;
  baseUrl: string;
  test: string;
  error?: string;
}

/**
 * Each case's result in the newest run that tried it. A case two tests cover takes the worse of
 * the two from that run — one passing test does not make a case pass while the other fails on it.
 *
 * A skip says nothing about the case, so it does not decide: a night the login failed skips every
 * check, and letting that hide the case's last real result would turn a known Fail into a grey
 * "skipped". The newest skip is kept only for a case no run ever tried.
 */
export function latestByCase(runs: PublishedRun[]): Record<string, CaseResult> {
  const rank: Record<RunStatus, number> = { failed: 3, flaky: 2, passed: 1, skipped: 0 };
  const byCase: Record<string, CaseResult> = {};
  const decided = new Set<string>();
  for (const run of [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt))) {
    const seenHere = new Set<string>();
    for (const test of run.tests) {
      for (const key of test.cases) {
        if (decided.has(key)) continue;
        if (test.status !== "skipped") seenHere.add(key);
        const known = byCase[key];
        if (!known || rank[test.status] > rank[known.status]) {
          byCase[key] = {
            status: test.status,
            startedAt: run.startedAt,
            ...(run.finishedAt ? { ranAt: new Date(Date.parse(run.finishedAt) - run.durationMs).toISOString() } : {}),
            baseUrl: run.baseUrl,
            test: test.title,
            ...(test.error ? { error: test.error } : {}),
          };
        }
      }
    }
    for (const key of seenHere) decided.add(key);
  }
  return byCase;
}

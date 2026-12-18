export type RunStatus = "passed" | "failed" | "flaky" | "skipped";

/** What can honestly be concluded about a failure without a human looking at it. */
export type FailureCause = "environment" | "triage";

export interface TestRecord {
  /** Stable across runs, so one run can be compared with the last: file plus full title. */
  id: string;
  suite: string;
  title: string;
  status: RunStatus;
  durationMs: number;
  skipReason?: string;
  error?: string;
  cause?: FailureCause;
  attachments: string[];
  /**
   * The QMetry test cases this test automates, from its `annotation: { type: "case", description:
   * "PROJ-TC-…" }`. Empty for a test nobody has linked to a case yet — the console lists those apart,
   * rather than guessing a case from the title.
   */
  cases?: string[];
}

/** One test as the live file records it while the run is still going. */
export interface LiveTest {
  id: string;
  suite: string;
  title: string;
  cases: string[];
  /** The latest attempt: a failed one may still turn into a flaky pass on its retry. */
  status: "passed" | "failed" | "skipped";
  retry: number;
}

/** What `runs/live.json` holds during a run; the file is removed when the run ends. */
export interface LiveRun {
  startedAt: string;
  /** The process writing it, so a reader can tell a run going from one that crashed mid-way. */
  pid?: number;
  baseUrl: string;
  filtered: boolean;
  /** Tests the run is going to execute. */
  total: number;
  tests: LiveTest[];
}

export interface RunCounts {
  total: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
}

export interface RunRecord {
  /** The run's folder name, local time: 2026-12-07-061203. */
  startedAt: string;
  /** When it ended, as an ISO time — absent in runs recorded before 2026-12-07. */
  finishedAt?: string;
  durationMs: number;
  baseUrl: string;
  commit: string;
  /**
   * Whether the run was narrowed — `--grep`, or only some spec files — so it is not the whole suite.
   *
   * Recorded because a partial run must not become the baseline a full run is compared with:
   * every test the filter left out would then be reported as newly added the next morning.
   */
  filtered?: boolean;
  counts: RunCounts;
  tests: TestRecord[];
}

export interface RunDelta {
  /** The run this was compared against, or null when this is the first one. */
  previous: string | null;
  newFailures: TestRecord[];
  fixed: TestRecord[];
  newlyFlaky: TestRecord[];
  added: TestRecord[];
}

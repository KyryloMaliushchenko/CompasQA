// The part of the agent's runs:story output this page reads.

export interface RunCycle {
  key: string
  summary: string
  status: string | null
  cases: number
  byResult: { name: string; count: number }[]
  url: string | null
}

export interface RunBug {
  key: string
  summary: string
  status: string | null
  /** Jira's category of that status — what says "finished" whatever the workflow calls it. */
  statusCategory: string | null
  cycles: string[]
  testCaseKeys: string[]
}

/** A bug Jira calls done whose case still fails where it was found — the agent's retestQueue. */
export interface RetestEntry {
  bug: string
  bugStatus: string | null
  testCaseKey: string
  cycle: string
  result: string
  /** The case's results in its other cycles: a Pass there may be the retest, or may predate the bug. */
  elsewhere: { cycle: string; result: string }[]
}

export interface TestRuns {
  key: string
  testCases: number
  cycles: RunCycle[]
  neverRun: string[]
  /** The story's cases with a result in at least one cycle, each counted once. */
  casesExecuted: number
  bugs: RunBug[]
  retest: RetestEntry[]
}

/**
 * Every case has run somewhere, nothing failed or was blocked anywhere, and no bug is still open —
 * the one moment the page celebrates. It is stricter than the pipeline's "done" on purpose: a
 * party over a story with an open bug would be the page flattering the run.
 */
export function allGreen(runs: TestRuns): boolean {
  return (
    runs.testCases > 0 &&
    runs.casesExecuted === runs.testCases &&
    runs.retest.length === 0 &&
    runs.bugs.every((bug) => bug.statusCategory === 'done') &&
    runs.cycles.every((cycle) => cycle.byResult.every((result) => result.name !== 'Fail' && result.name !== 'Blocked'))
  )
}

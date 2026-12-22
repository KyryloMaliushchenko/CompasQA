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
  /** What each result name above means. The names are the tool's own; judge and colour by these. */
  outcomes: Record<string, Outcome>
}

/** The agent's src/testManagement/results.ts ResultOutcome. */
export type Outcome = 'pass' | 'fail' | 'blocked' | 'not-run' | 'other'

/** A name the agent gave no outcome is treated like one it does not know: never a pass. */
export function outcomeOf(runs: Pick<TestRuns, 'outcomes'>, name: string): Outcome {
  return runs.outcomes[name] ?? 'other'
}

/** Each outcome has its own colour: a blocked run must not look like one nobody started. */
export const OUTCOME_CLASS: Record<Outcome, string> = {
  pass: 'done',
  fail: 'failed',
  blocked: 'missing',
  'not-run': 'todo',
  other: '',
}

const SEVERITY: Record<Outcome, number> = { fail: 0, blocked: 1, other: 2, 'not-run': 3, pass: 4 }

/**
 * The results in a cycle that keep a story from looking done: anything but a pass and "not run
 * yet", failures first. A result the tool's vocabulary does not know is here too.
 */
export function unsettledResults(runs: Pick<TestRuns, 'outcomes'>, cycle: Pick<RunCycle, 'byResult'>): string[] {
  const names = new Set(cycle.byResult.map((result) => result.name))
  return [...names]
    .filter((name) => outcomeOf(runs, name) !== 'pass' && outcomeOf(runs, name) !== 'not-run')
    .sort((a, b) => SEVERITY[outcomeOf(runs, a)] - SEVERITY[outcomeOf(runs, b)] || a.localeCompare(b))
}

/**
 * Every case has run somewhere, every result is a pass (or "not run" in a cycle where the case ran
 * elsewhere), and no bug is still open — the one moment the page celebrates. A result the tool's
 * vocabulary does not know, such as one still in progress, is not a pass. It is stricter than the pipeline's "done" on purpose: a
 * party over a story with an open bug would be the page flattering the run.
 */
export function allGreen(runs: TestRuns): boolean {
  return (
    runs.testCases > 0 &&
    runs.casesExecuted === runs.testCases &&
    runs.retest.length === 0 &&
    runs.bugs.every((bug) => bug.statusCategory === 'done') &&
    runs.cycles.every((cycle) => unsettledResults(runs, cycle).length === 0)
  )
}

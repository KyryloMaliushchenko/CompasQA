// The part of the agent's qmetry:cycle-results output this page reads.

/**
 * QMetry's execution results are a fixed vocabulary, unlike status names, so they can carry colour
 * — one map for every place that shows them. Each result has its own: Blocked used to share Not
 * Executed's grey, so a blocked run looked like one nobody had started, and Fail shared the amber
 * of "not found".
 */
export const RESULT_CLASS: Record<string, string> = {
  Pass: 'done',
  Fail: 'failed',
  Blocked: 'missing',
  'Not Executed': 'todo',
}

export interface RunExecution {
  key: string
  summary: string
  /** "Pass", "Fail", "Blocked", "Not Executed" — or whatever else the project configured. */
  result: string
  executedOn: string | null
}

export interface RunDefect {
  key: string
  summary: string
  status: string | null
  testCaseKeys: string[]
}

export interface RunResults {
  cycle: { key: string; summary: string; folder: string | null; status: string | null; url: string | null }
  /** The Jira issues the cycle covers. A release cycle covers a hundred; a story's cycle, one. */
  requirements: string[]
  summary: {
    total: number
    byResult: { name: string; count: number }[]
    executed: number
    notExecuted: number
    passed: number
    failed: number
    other: number
    /** True only when every test case of the cycle has a result. */
    complete: boolean
    /** Failed cases with no defect linked in this run — an unfiled bug, or a result nobody wrote down. */
    failedWithoutDefect: string[]
    defects: RunDefect[]
  }
  executions: RunExecution[]
}

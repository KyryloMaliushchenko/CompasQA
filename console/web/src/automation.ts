// The agent's automation:story and automation:queue output, and the one write behind both.
import { postWrite } from './write.ts'

/** Where a case stands: proposed by someone, approved by the owner, or a test exists. */
export type AutomationState = 'proposed' | 'approved' | 'automated'

export type StoryAutomation =
  | { key: string; enabled: false }
  | {
      key: string
      enabled: true
      /** Whether the person whose token the agent uses is the suite's owner. */
      isOwner: boolean
      ownerName: string
      /** Only the cases in the flow; a case missing here is not proposed. */
      cases: Record<string, AutomationState>
    }

export interface QueueCase {
  key: string
  summary: string
  priority: string | null
  folder: string | null
  url: string | null
  approvedAt?: string
  /**
   * On an approved case: the suite's tests that name it in their `case` annotation, read from the
   * code by the agent. A committed one is what marking it automated needs. Absent when the suite
   * could not be listed (see `suiteError`) or the agent is older than this field.
   */
  tests?: { file: string; line: number; title: string; committed: boolean }[]
}

export interface AutomationQueue {
  /** False for everyone but the suite's owner, who are shown nothing. */
  owner: boolean
  projects: { key: string; ownerName: string; proposed: QueueCase[]; approved: QueueCase[] }[]
  /** The suite's code did not load, so which approved case has a test is not known. */
  suiteError?: string
}

export type AutomationAction = 'propose' | 'withdraw' | 'approve' | 'decline' | 'mark-automated'

/** The agent's own lines, and its first error line when some case was refused or unconfirmed. */
export interface AutomationResult {
  output: string
  problem: string | null
}

export function setAutomation(action: AutomationAction, keys: string[]): Promise<AutomationResult> {
  return postWrite<AutomationResult>('/api/automation', { action, keys })
}

// ---- The suite's results: the agent's automation:results output ----------------------------

/** Playwright's outcome of one test: a pass on its retry is "flaky", never "passed". */
export type CheckStatus = 'passed' | 'failed' | 'flaky' | 'skipped'

/** What a failure can honestly be put down to without a person: a dropped connection, or nothing. */
export type FailureCause = 'environment' | 'triage'

export interface RunCheck {
  id: string
  suite: string
  title: string
  status: CheckStatus
  durationMs: number
  /** The QMetry cases the test says it automates; empty for a test nobody has linked yet. */
  cases: string[]
  error?: string
  cause?: FailureCause
  skipReason?: string
}

export interface SuiteRun {
  /** The run's folder name, in the local time of the machine that ran it: 2026-12-07-061203. */
  startedAt: string
  /** An absolute time — what this page converts into the viewer's own clock. */
  finishedAt?: string
  durationMs: number
  baseUrl: string
  commit: string
  filtered?: boolean
  /** The checks only; the login setup is not one. */
  counts: { total: number; passed: number; failed: number; flaky: number; skipped: number }
  /** The run never reached its checks: the login setup failed, so every check was skipped. */
  blockedBy?: { title: string; error?: string; cause?: FailureCause }
  tests: RunCheck[]
  /** On this machine only — finished and not published, so nobody else sees it. */
  local?: true
}

export interface LiveSuiteRun {
  startedAt: string
  baseUrl: string
  filtered: boolean
  total: number
  tests: { id: string; suite: string; title: string; cases: string[]; status: 'passed' | 'failed' | 'skipped'; retry: number }[]
}

export interface CaseResult {
  status: CheckStatus
  startedAt: string
  /** The same moment as an absolute time; absent for runs recorded before it existed. */
  ranAt?: string
  baseUrl: string
  test: string
  error?: string
}

export interface AutomationResults {
  /** Newest first, as published; at most seven. */
  runs: SuiteRun[]
  unpublished: SuiteRun | null
  live: LiveSuiteRun | null
  /** Each case's result in the newest run that tried it — the agent's reading, not this page's. */
  byCase: Record<string, CaseResult>
  /** The fetch failed, so `runs` is what this clone last fetched and may be behind. */
  fetchError: string | null
  /**
   * A run going on this machine — also before its first test and while it publishes, when there
   * is no live file yet or any more. Absent in agents older than the run controls.
   */
  running?: RunInProgress | null
}

/** One colour per outcome, like QMetry's results: a fixed vocabulary can carry one. */
export const CHECK_CLASS: Record<CheckStatus, string> = {
  passed: 'done',
  failed: 'failed',
  flaky: 'missing',
  skipped: 'todo',
}

/**
 * When a run started, as a time. `finishedAt` is absolute, so start = finish − duration lands in
 * the viewer's own clock; the folder name is the runner's local time with no zone, and is only
 * the fallback for runs recorded before it existed.
 */
export function runStart(run: { startedAt: string; finishedAt?: string; durationMs: number }): Date {
  if (run.finishedAt) return new Date(Date.parse(run.finishedAt) - run.durationMs)
  const match = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(run.startedAt)
  if (!match) return new Date(Number.NaN)
  const [, y, mo, d, h, mi, s] = match.map(Number) as number[]
  return new Date(y!, mo! - 1, d!, h!, mi!, s!)
}

/** "7 Dec, 06:00" — short enough for a strip of seven. */
export function shortWhen(date: Date): string {
  if (Number.isNaN(date.getTime())) return 'unknown time'
  return `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

/** The first line of an error, which is Playwright's own summary of it. */
export function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n').find((line) => line.trim())?.trim() ?? ''
}

// ---- Starting the suite: the agent's automation:runner, and the three writes behind it ---------

/**
 * Who started a run: the console, the nightly task, `automation:try` repeating one new spec (from
 * `/automate-case`), or somebody's `qa-compass ui` in a terminal.
 */
export interface RunInProgress {
  baseUrl: string
  startedAt: string
  trigger: 'now' | 'nightly' | 'try' | 'terminal'
}

export interface NightlyTask {
  /** Task Scheduler's own word (Ready, Running, Disabled); for cron, Ready or Running. */
  state: string
  nextRun: string | null
  lastRun: string | null
  lastResult: number | null
  /** The agent's reading of the result code Task Scheduler or the cron log recorded. */
  outcome: 'ok' | 'failed' | 'never' | 'running'
}

export type SuiteRunner =
  | { isOwner: false; ownerName: string | null }
  | {
      isOwner: true
      ownerName: string
      running: RunInProgress | null
      /** False where the machine has no scheduler this can use — no cron on macOS or Linux. */
      canSchedule: boolean
      /** Task Scheduler on Windows, the user's crontab on macOS and Linux. */
      scheduler: 'task-scheduler' | 'cron' | null
      /** The machine's own zone — the clock the nightly time is on. */
      timeZone: string
      /** Null when no nightly run is set up; `task` null when it is saved but the scheduler has no such entry. */
      nightly: { baseUrl: string; at: string; task: NightlyTask | null } | null
    }

export function startSuite(environment: string): Promise<{ output: string }> {
  return postWrite<{ output: string }>('/api/automation/run', { environment })
}

export function stopSuite(): Promise<{ output: string }> {
  return postWrite<{ output: string }>('/api/automation/stop', {})
}

export function scheduleNightly(environment: string, at: string): Promise<{ output: string }> {
  return postWrite<{ output: string }>('/api/automation/nightly', { environment, at })
}

export function turnOffNightly(): Promise<{ output: string }> {
  return postWrite<{ output: string }>('/api/automation/nightly', { off: true })
}

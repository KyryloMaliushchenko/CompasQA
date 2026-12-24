import type { TestManagement } from './issue.ts'
import { postWrite } from './write.ts'

/** One read the check tried — the agent's src/testManagement/check.ts CapabilityCheck. */
export interface CapabilityCheck {
  capability: keyof TestManagement['can']
  outcome: 'passed' | 'failed' | 'skipped'
  /** What was done and what came back, in the agent's words. */
  detail: string
}

/** What `qa-compass tool:check` answers. A failed check is an answer too, not an error. */
export interface ToolCheckResult {
  project: string
  tool: TestManagement['kind']
  label?: string
  maturity?: TestManagement['maturity']
  /** The story the reads were tried on; null when none with test cases was found. */
  story?: string | null
  capabilities?: CapabilityCheck[]
  /** The tool as this computer may use it now — what a page shows in place of the one it had. */
  testManagement?: TestManagement
  /** Set when nothing could be checked at all: no tool, or Jira could not list the stories. */
  problem?: string
  note?: string
}

/**
 * Runs the check on this computer: reads one story's cases and runs, and keeps the outcome. With a
 * story it tries that one; without, the project's most recently updated stories.
 */
export function runToolCheck(project: string, story?: string) {
  return postWrite<ToolCheckResult>('/api/tool-check', { project, ...(story ? { story } : {}) })
}

export const CAPABILITY_WORD: Record<keyof TestManagement['can'], string> = {
  readCases: 'Reading test cases',
  readRuns: 'Reading test runs',
  createCases: 'Creating test cases',
  createCycles: 'Creating cycles',
  reportRuns: 'Reporting runs',
  automationFlow: 'The automation flow',
}

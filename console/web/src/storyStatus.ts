import type { Issue } from './issue.ts'
import type { PipelineStep, StepState } from './pipeline.ts'
import { storyUrl } from './lookup.ts'
import type { TestRuns } from './testRuns.ts'

// Slack and Teams turn these into their own emoji; elsewhere they are still a readable mark.
const MARK: Record<StepState, string> = { done: '✅', partial: '🟡', todo: '⚪', unknown: '⏳', none: '➖' }

/**
 * Where a story stands, as a few lines to paste into a stand-up thread or a Slack question —
 * the strip's four facts in words, the bugs that need someone, and links back to Jira and to this
 * page. Built only from what the card already shows, so it never says more than the page does:
 * a step still loading is pasted as loading.
 */
export function statusText(issue: Issue, steps: PipelineStep[], runs: TestRuns | null): string {
  const lines = [`*${issue.key}* · ${issue.summary} — ${issue.status}`]
  for (const step of steps) lines.push(`${MARK[step.state]} ${step.label}: ${step.fact}`)
  if (runs) {
    const open = runs.bugs.filter((bug) => bug.statusCategory !== 'done')
    if (open.length) lines.push(`🐞 Open ${open.length === 1 ? 'bug' : 'bugs'}: ${open.map((bug) => bug.key).join(', ')}`)
    // Counted by case: one case can have two closed bugs, and "5 still failing" over four keys
    // reads as a miscount.
    const failing = [...new Set(runs.retest.map((entry) => entry.testCaseKey))]
    if (failing.length) {
      lines.push(`🔁 ${failing.length} ${failing.length === 1 ? 'case' : 'cases'} still failing after the bug closed: ${failing.join(', ')}`)
    }
  }
  lines.push(`Jira: ${issue.project.site}/browse/${issue.key}`)
  lines.push(`QA console: ${storyUrl(issue.key)}`)
  return lines.join('\n')
}

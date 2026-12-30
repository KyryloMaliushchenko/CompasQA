import type { AnalysisDetail } from './analysis.ts'
import { awaitsCheck, awaitsImport, qaSubtaskLevel, type Issue, type QaRole } from './issue.ts'
import { FIELD_LABEL, wordChanges, type RequirementChanges } from './requirementChanges.ts'
import type { StoryTestCases } from './testCases.ts'
import { unsettledResults, type TestRuns } from './testRuns.ts'
import type { AgentData } from './useAgentData.ts'

/**
 * Where a story stands, as four steps.
 *
 * This is the page's whole premise — analysis, sub-tasks, test cases, runs — and until now it was
 * something you worked out by reading four sections of prose. Every state below is read off data
 * the card already has; nothing here is a guess about what a team ought to do next.
 *
 * `unknown` is a real state and is never dressed up as anything else: the QMetry stages load for
 * seconds after the Jira card, and a step that showed "none yet" while it was still asking would
 * be wrong exactly when the viewer is looking hardest.
 */
export type StepState = 'done' | 'partial' | 'todo' | 'unknown' | 'none'

export interface PipelineStep {
  /** The id of the stage this step scrolls to. */
  id: string
  label: string
  state: StepState
  /** The one fact worth seeing without opening the stage. */
  fact: string
}

const QA_ROLES: QaRole[] = ['design', 'execute']

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function shortDate(value: string): string {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

export function pipelineSteps({
  issue,
  analysis,
  changes,
  cases,
  runs,
}: {
  issue: Issue
  analysis: AgentData<AnalysisDetail>
  changes: AgentData<RequirementChanges> | null
  cases: AgentData<StoryTestCases>
  runs: AgentData<TestRuns>
}): PipelineStep[] {
  return [
    analysisStep(analysis, changes),
    subtasksStep(issue),
    casesStep(issue, cases),
    runsStep(issue, runs),
  ]
}

function analysisStep(
  analysis: AgentData<AnalysisDetail>,
  changes: AgentData<RequirementChanges> | null,
): PipelineStep {
  const step = { id: 'stage-analysis', label: 'Analysis' }
  if (analysis.kind === 'loading') return { ...step, state: 'unknown', fact: 'reading…' }
  if (analysis.kind === 'error') return { ...step, state: 'unknown', fact: 'could not be read' }
  if (!analysis.data.saved) return { ...step, state: 'todo', fact: 'not analysed yet' }

  const saved = analysis.data.savedAt ? `saved ${shortDate(analysis.data.savedAt)}` : 'saved'
  // An analysis written against text that has since been reworded is not done any more — it is a
  // review of a ticket that no longer exists. Formatting-only edits do not count (the agent says
  // which are which), or every recolour would untick the step.
  const changed = wordChanges(changes?.kind === 'loaded' ? changes.data : null)
  if (changed.length > 0) {
    const what = changed.length === 1 ? FIELD_LABEL[changed[0]!.field].toLowerCase() : 'requirements'
    return { ...step, state: 'partial', fact: `${saved} · ${what} changed since` }
  }
  const questions = analysis.data.openQuestions
  // The analysis is done either way: an open question is something to chase on the ticket, not an
  // unfinished review. It is said here because it is the one thing people forget it left behind.
  return { ...step, state: 'done', fact: questions ? `${saved} · ${plural(questions, 'open question')}` : saved }
}

function subtasksStep(issue: Issue): PipelineStep {
  const step = { id: 'stage-subtasks', label: 'QA sub-tasks' }
  if (!issue.project.qaSubtaskConvention) {
    return { ...step, state: 'none', fact: `${issue.project.key} keeps none` }
  }
  const level = qaSubtaskLevel(issue)
  if (level === 'below') return { ...step, state: 'none', fact: 'this is a sub-task' }
  if (level === 'above') return { ...step, state: 'none', fact: 'on the stories under it' }
  const missing = QA_ROLES.filter((role) => !issue.subtasks.some((subtask) => subtask.qaRole === role))
  if (missing.length === QA_ROLES.length) return { ...step, state: 'todo', fact: 'neither created' }
  if (missing.length) return { ...step, state: 'partial', fact: `${missing[0]} missing` }
  return { ...step, state: 'done', fact: 'design and execute' }
}

function casesStep(issue: Issue, cases: AgentData<StoryTestCases>): PipelineStep {
  const step = { id: 'stage-cases', label: 'Test cases' }
  const tool = issue.project.testManagement
  if (awaitsCheck(tool, 'readCases')) return { ...step, state: 'unknown', fact: 'waits for tool:check' }
  // `todo`, not `unknown`: nothing is being asked, and the next move is the viewer's.
  if (awaitsImport(tool)) return { ...step, state: 'todo', fact: 'waits for a CSV import' }
  if (!tool.can.readCases) return { ...step, state: 'none', fact: 'no test management' }
  if (cases.kind === 'loading') return { ...step, state: 'unknown', fact: `asking ${tool.label}…` }
  if (cases.kind === 'error') return { ...step, state: 'unknown', fact: 'could not be read' }
  const count = cases.data.testCases.length
  return count === 0
    ? { ...step, state: 'todo', fact: 'none linked' }
    : { ...step, state: 'done', fact: plural(count, 'case') + ' linked' }
}

function runsStep(issue: Issue, runs: AgentData<TestRuns>): PipelineStep {
  const step = { id: 'stage-runs', label: 'Test runs' }
  const tool = issue.project.testManagement
  if (awaitsCheck(tool, 'readRuns')) return { ...step, state: 'unknown', fact: 'waits for tool:check' }
  if (awaitsImport(tool)) return { ...step, state: 'todo', fact: 'waits for a CSV import' }
  if (tool.kind === 'csv' && !tool.can.readRuns) return { ...step, state: 'none', fact: 'no results imported' }
  if (!tool.can.readRuns) return { ...step, state: 'none', fact: 'no test management' }
  if (runs.kind === 'loading') return { ...step, state: 'unknown', fact: `asking ${tool.label}…` }
  if (runs.kind === 'error') return { ...step, state: 'unknown', fact: 'could not be read' }
  if (runs.data.testCases === 0) return { ...step, state: 'none', fact: 'nothing to run' }
  if (runs.data.cycles.length === 0) return { ...step, state: 'todo', fact: 'not in any cycle' }

  // "Not Executed is not a pass" is the whole reason the run report makes the viewer look before
  // it lets them comment. A cycle that exists and has executed nothing is the same trap one step
  // earlier, so the rail says it rather than ticking the step because a cycle exists — and so is a
  // step ticked because *something* ran: a story once read "6 cycles · 40 executed", green, with
  // 25 of its 120 cases ever run. The count is the agent's, each case once; adding up the cycles
  // counts a case run in two of them twice.
  const { testCases: total, casesExecuted: executed } = runs.data
  const cycles = plural(runs.data.cycles.length, 'cycle')
  if (executed === 0) return { ...step, state: 'partial', fact: `${cycles}, nothing executed` }
  if (executed < total) return { ...step, state: 'partial', fact: `${executed} of ${total} cases run · ${cycles}` }

  // Every case ran somewhere. The results carry no dates, so a fail in an old cycle cannot be told
  // from a current one: the step says it and stays unticked rather than guessing which result is
  // latest. The results are named as the tool names them, failures first.
  const troubled = runs.data.cycles.filter((cycle) => unsettledResults(runs.data, cycle).length > 0).length
  const names = unsettledResults(runs.data, { byResult: runs.data.cycles.flatMap((cycle) => cycle.byResult) })
  return troubled
    ? { ...step, state: 'partial', fact: `all ${total} run · ${names.join('/')} in ${plural(troubled, 'cycle')}` }
    : { ...step, state: 'done', fact: `all ${total} cases run · ${cycles}` }
}

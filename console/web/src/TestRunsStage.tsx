import { KeyPreview } from './KeyPreview.tsx'
import { awaitsCheck, awaitsImport, importedLine, type TestManagement } from './issue.ts'
import { ReportRun } from './ReportRun.tsx'
import { RetestQueue } from './RetestQueue.tsx'
import { StatusBadge } from './StatusBadge.tsx'
import { RUN_SKILLS } from './skills.ts'
import { SkillCommands } from './SkillCommands.tsx'
import { Stage } from './Stage.tsx'
import { ToolCheckNote } from './ToolCheckNote.tsx'
import type { ToolCheckResult } from './toolCheck.ts'
import { allGreen, OUTCOME_CLASS, outcomeOf, type TestRuns } from './testRuns.ts'
import type { AgentData } from './useAgentData.ts'
import './TestRunsStage.css'

// The runs are read above, in IssueCard, because the cycle form needs the same answer — QMetry is
// asked once per test case, so a story with a hundred cases takes about ten seconds and asking
// twice would double it.
export function TestRunsStage({
  issueKey,
  site,
  testManagement,
  projectKey,
  executionSubtask,
  runs: state,
  toolCheck,
  onToolChecked,
}: {
  issueKey: string
  site: string
  testManagement: TestManagement
  projectKey: string
  /** The story's "[QA] Execute Test cases for …" sub-task, where the run was tracked. */
  executionSubtask: string | null
  runs: AgentData<TestRuns>
  /** The last tool:check run from this card, which both stages show their line of. */
  toolCheck: ToolCheckResult | null
  onToolChecked: (result: ToolCheckResult) => void
}) {
  if (awaitsCheck(testManagement, 'readRuns')) {
    return (
      <Stage id="stage-runs" title="Test runs">
        <ToolCheckNote
          tool={testManagement}
          projectKey={projectKey}
          storyKey={issueKey}
          capability="readRuns"
          what="the runs of a story's test cases"
          result={toolCheck}
          onChecked={onToolChecked}
        />
      </Stage>
    )
  }
  if (awaitsImport(testManagement)) {
    return (
      <Stage id="stage-runs" title="Test runs">
        <p className="meta">
          Nothing of {projectKey} has been imported on this computer yet. Import its test cases on the Setup page, with
          the results exports of its runs beside them.
        </p>
      </Stage>
    )
  }
  if (testManagement.kind === 'csv' && !testManagement.can.readRuns) {
    return (
      <Stage id="stage-runs" title="Test runs">
        <p className="meta">
          The last import of {projectKey} had no results export, so nothing is known here about its runs — which is not
          the same as never run. Import the results with the test cases on the Setup page.
        </p>
      </Stage>
    )
  }
  if (!testManagement.can.readRuns) {
    return (
      <Stage id="stage-runs" title="Test runs">
        <p className="meta">
          {projectKey} keeps its test cases in {testManagement.label}, so there are no recorded runs to show.
        </p>
      </Stage>
    )
  }
  return (
    <Stage id="stage-runs" title="Test runs" chips={<RunChips state={state} label={testManagement.label} />}>
      {importedLine(testManagement, 'runs') && <p className="meta">{importedLine(testManagement, 'runs')}</p>}
      {state.kind === 'loading' && <p className="meta">Collecting runs from {testManagement.label}…</p>}
      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.status === 401 && <strong>Check the {testManagement.label} key on the Setup page. </strong>}
          {state.message}
        </p>
      )}
      {state.kind === 'loaded' && (
        <RunList
          runs={state.data}
          site={site}
          issueKey={issueKey}
          executionSubtask={executionSubtask}
          testManagement={testManagement}
        />
      )}
    </Stage>
  )
}

/**
 * How many cycles ran it and what came out — in the heading, where "14 of 14 cases · Not Executed
 * 14" used to be a line you had to find and parse before you knew nothing had run.
 */
function RunChips({ state, label }: { state: AgentData<TestRuns>; label: string }) {
  if (state.kind === 'loading') return <span className="chip">asking {label}…</span>
  if (state.kind === 'error') return <span className="badge missing">could not be read</span>
  const runs = state.data
  if (runs.testCases === 0) return <span className="chip">no cases to run</span>
  if (runs.cycles.length === 0) return <span className="badge missing">not run in any cycle</span>
  // "Not Executed is not a pass" — a cycle that exists and has run nothing used to look, at a
  // glance, exactly like a story that had been tested. The count is of cases, each once (the
  // agent's casesExecuted): adding up the cycles counts a case run in two of them twice.
  const openBugs = runs.bugs.filter((bug) => bug.statusCategory !== 'done').length
  return (
    <>
      <span className="chip">
        {runs.cycles.length} {runs.cycles.length === 1 ? 'cycle' : 'cycles'}
      </span>
      {runs.casesExecuted === 0 ? (
        <span className="badge missing">nothing executed</span>
      ) : (
        <span className="chip">
          {runs.casesExecuted} of {runs.testCases} cases run
        </span>
      )}
      {/* Open and closed apart: an amber "2 bugs" beside "all green" read as a contradiction when
          both were long closed. Which is which is Jira's status category. */}
      {openBugs > 0 && (
        <span className="badge missing">
          {openBugs} open {openBugs === 1 ? 'bug' : 'bugs'}
        </span>
      )}
      {runs.bugs.length > openBugs && (
        <span className="chip">
          {runs.bugs.length - openBugs} {runs.bugs.length - openBugs === 1 ? 'bug' : 'bugs'} closed
        </span>
      )}
      {allGreen(runs) && <span className="badge done">all green</span>}
      {runs.retest.length > 0 && (
        <span className="badge failed">{runs.retest.length} still failing after the bug closed</span>
      )}
    </>
  )
}

function RunList({
  runs,
  site,
  issueKey,
  executionSubtask,
  testManagement,
}: {
  runs: TestRuns
  site: string
  issueKey: string
  executionSubtask: string | null
  testManagement: TestManagement
}) {
  if (runs.testCases === 0) return <p className="meta">No test cases are linked, so nothing has run.</p>
  return (
    <>
      <RetestQueue entries={runs.retest} cycles={runs.cycles} outcomes={runs.outcomes} site={site} />
      {runs.cycles.length === 0 ? (
        <p className="meta">
          The linked test cases are in no cycle yet.
          {testManagement.can.createCycles && ' Build one from the Test cases stage above.'}
        </p>
      ) : (
        <ul className="runs">
          {runs.cycles.map((cycle) => (
            <li key={cycle.key}>
              {cycle.url ? (
                <a href={cycle.url} target="_blank" rel="noreferrer">
                  {cycle.key}
                </a>
              ) : (
                cycle.key
              )}
              <div>
                <span className="cycle-name">{cycle.summary}</span>{' '}
                {cycle.status && <span className="badge">{cycle.status}</span>}
                <div className="results">
                  <span className="meta">
                    {cycle.cases} of {runs.testCases} cases
                  </span>
                  {cycle.byResult.map((result) => (
                    <span key={result.name} className={`badge ${OUTCOME_CLASS[outcomeOf(runs, result.name)]}`.trim()}>
                      {result.name} {result.count}
                    </span>
                  ))}
                </div>
                {testManagement.can.reportRuns && (
                  <ReportRun issueKey={issueKey} cycleKey={cycle.key} executionSubtask={executionSubtask} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {runs.neverRun.length > 0 && (
        <p className="meta" title={runs.neverRun.join(', ')}>
          <span className="badge missing">
            {runs.neverRun.length} of {runs.testCases} cases in no cycle
          </span>
        </p>
      )}
      {runs.bugs.length > 0 && (
        <div className="bugs">
          <span className="meta">Bugs found ({runs.bugs.length}):</span>
          {runs.bugs.map((bug) => (
            <span key={bug.key}>
              <KeyPreview issueKey={bug.key}>
                <a href={`${site}/browse/${bug.key}`} target="_blank" rel="noreferrer">
                  {bug.key}
                </a>
              </KeyPreview>
              {bug.status && (
                <>
                  {' '}
                  <StatusBadge status={bug.status} category={bug.statusCategory ?? null} />
                </>
              )}
            </span>
          ))}
        </div>
      )}
      <SkillCommands issueKey={issueKey} skills={RUN_SKILLS} />
    </>
  )
}

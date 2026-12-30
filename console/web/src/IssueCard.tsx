import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { AnalysisDetail } from './analysis.ts'
import { awaitsImport, type Issue } from './issue.ts'
import { AnalysisStage } from './AnalysisStage.tsx'
import type { AutomationResults, StoryAutomation } from './automation.ts'
import { AskLauncher } from './AskPanel.tsx'
import { celebrateOnce } from './celebrate.ts'
import './IssueCard.css'
import { Pipeline } from './Pipeline.tsx'
import { pipelineSteps } from './pipeline.ts'
import { QaSubtasks } from './QaSubtasks.tsx'
import type { RequirementChanges } from './requirementChanges.ts'
import { StatusBadge } from './StatusBadge.tsx'
import { StoryBar } from './StoryBar.tsx'
import { statusText } from './storyStatus.ts'
import { useCopy } from './copy.ts'
import { lastVisit, newSince, type StoryHistory } from './storyHistory.ts'
import { StoryHistoryStage } from './StoryHistoryStage.tsx'
import { setStoryRetest } from './tabStatus.ts'
import type { StoryTestCases } from './testCases.ts'
import { TestCasesStage } from './TestCasesStage.tsx'
import { TestRunsStage } from './TestRunsStage.tsx'
import type { ToolCheckResult } from './toolCheck.ts'
import { allGreen, type TestRuns } from './testRuns.ts'
import { useAgentData, type AgentData } from './useAgentData.ts'

const REUSE_MS = 10 * 60_000

/**
 * One story, as four stages with a strip across the top saying where it stands.
 *
 * Every read the stages need is made here, which is what lets the strip exist at all: it reports
 * on all four, and a child cannot tell its parent what it found. The two QMetry calls are the
 * expensive ones — `runs:story` asks once per test case, about ten seconds for a hundred —
 * so they are made once and handed down, and the Jira card never waits for either.
 *
 * `version` is how a write on this page makes a read happen again. The stages are also given a
 * key that includes it, so their pickers start clean rather than holding a selection made against
 * rows that no longer exist.
 */
export function IssueCard({ issue }: { issue: Issue }) {
  const site = issue.project.site
  const [analysisVersion, setAnalysisVersion] = useState(0)
  const analysed = useCallback(() => setAnalysisVersion((version) => version + 1), [])
  // Creating test cases in QMetry makes the Test cases stage read it again, so they show up there.
  const [casesVersion, setCasesVersion] = useState(0)
  const casesCreated = useCallback(() => setCasesVersion((version) => version + 1), [])
  const [runsVersion, setRunsVersion] = useState(0)
  const cycleCreated = useCallback(() => setRunsVersion((version) => version + 1), [])

  const key = encodeURIComponent(issue.key)
  // A tool:check run from this card switches an experimental tool's reads on without reopening the
  // story: its answer carries the tool as this computer may now use it.
  const [toolCheck, setToolCheck] = useState<ToolCheckResult | null>(null)
  const checkedTool = toolCheck?.testManagement ?? null
  const card = useMemo(
    () => (checkedTool ? { ...issue, project: { ...issue.project, testManagement: checkedTool } } : issue),
    [issue, checkedTool],
  )
  // Null where there is nothing to ask: the stage and the strip both say so themselves, and the
  // call would be an agent run that can only fail.
  const tool = card.project.testManagement
  const analysis = useAgentData<AnalysisDetail>(`/api/issue/${key}/analysis/detail`, analysisVersion)
  // The two QMetry reads are reused for ten minutes: they cost a request per test case, and
  // flipping between stories ran into QMetry's rate limit. The card says how old they are.
  // A tool read from CSV exports answers from this computer's import: with none here there is nothing
  // to read, and with one a read costs nothing and must show a new import at once, so it is never reused.
  const readable = !awaitsImport(tool)
  const reuse = tool.kind === 'csv' ? 0 : REUSE_MS
  const cases = useAgentData<StoryTestCases>(readable && tool.can.readCases ? `/api/issue/${key}/test-cases` : null, casesVersion, reuse)
  const runs = useAgentData<TestRuns>(readable && tool.can.readRuns ? `/api/issue/${key}/test-runs` : null, runsVersion, reuse)
  // Where the cases stand in the automation flow: two filtered QMetry searches, read again after a save.
  const [automationVersion, setAutomationVersion] = useState(0)
  const automation = useAgentData<StoryAutomation>(tool.can.automationFlow ? `/api/issue/${key}/automation` : null, automationVersion)
  const automationChanged = useCallback(() => setAutomationVersion((version) => version + 1), [])
  // The suite's results per case, only where the project has a suite at all. They change once a
  // night, so flipping between stories reuses the answer rather than fetching the branch again.
  const suiteResults = useAgentData<AutomationResults>(
    automation.kind === 'loaded' && automation.data.enabled ? '/api/automation/results' : null,
    0,
    REUSE_MS,
  )
  // Asked only once there is a saved analysis to compare with: the question is whether the
  // requirements moved on after it was written.
  const savedAt = analysis.kind === 'loaded' && analysis.data.saved ? (analysis.data.savedAt ?? null) : null
  const requirementChanges = useAgentData<RequirementChanges>(
    savedAt ? `/api/issue/${key}/requirement-changes?since=${encodeURIComponent(savedAt)}` : null,
  )
  const changes = savedAt ? requirementChanges : null
  const history = useAgentData<StoryHistory>(`/api/issue/${key}/history`)
  // When this browser last had the story open, read before this visit is recorded.
  const since = useMemo(() => lastVisit(issue.key), [issue.key])
  const fresh = newSince(history.kind === 'loaded' ? history.data : null, since)

  // A story with bugs closed on cases that still fail puts a red dot on the tab, so it is seen
  // from Jira too; leaving the story takes it off.
  const retest = runs.kind === 'loaded' ? runs.data.retest.length : 0
  useEffect(() => {
    setStoryRetest(retest)
    return () => setStoryRetest(0)
  }, [retest])

  // Every case run, nothing red, no bug open: a burst from the Test runs tile, once per story.
  const green = runs.kind === 'loaded' && allGreen(runs.data)
  useEffect(() => {
    if (green) celebrateOnce(issue.key, document.querySelector('.pipeline .step:last-child'))
  }, [green, issue.key])

  const steps = pipelineSteps({ issue: card, analysis, changes, cases, runs })
  const header = useRef<HTMLElement>(null)
  const status = useCopy(statusText(card, steps, runs.kind === 'loaded' ? runs.data : null))
  const refresh = useCallback(() => {
    setCasesVersion((version) => version + 1)
    setRunsVersion((version) => version + 1)
  }, [])

  // Which sub-task is the QA execution one comes from the agent qaRole, never from the title.
  const executionSubtask = issue.subtasks.find((subtask) => subtask.qaRole === 'execute')?.key ?? null

  return (
    <article className="issue-card">
      <StoryBar storyKey={issue.key} summary={issue.summary} steps={steps} header={header} />
      <header ref={header}>
        <p className="story-line">
          <a className="story-key" href={`${site}/browse/${issue.key}`} target="_blank" rel="noreferrer">
            {issue.key}
          </a>
          <span className="meta">{issue.issueType}</span>
          <StatusBadge status={issue.status} category={issue.statusCategory} />
          {/* Copies, writes nothing: dashed, like every other hand-over on the page. */}
          <button type="button" className="action ghost copy-status" onClick={status.copy} title="Where this story stands, as a few lines for Slack or a stand-up">
            {status.copied === true ? 'Copied!' : status.copied === false ? 'Copy failed' : 'Copy status'}
          </button>
          {/* Opens the panel and spends nothing: outlined, not filled. What is asked there does
              spend, and the button that does it says so. */}
          <AskLauncher />
          {fresh > 0 && (
            <a
              className="badge progress"
              href="#stage-history"
              // The hash opens the timeline on arrival; a second click finds the hash already set
              // and changes nothing, so it opens the fold itself.
              onClick={() => document.querySelector('#stage-history details')?.setAttribute('open', '')}
            >
              {fresh} new since your last visit
            </a>
          )}
        </p>
        <h2>{issue.summary}</h2>
      </header>

      <Pipeline steps={steps} />
      {/* Imported exports are as old as their import, which the stages say; reading them again changes nothing. */}
      {tool.kind !== 'csv' && (tool.can.readCases || tool.can.readRuns) && <Freshness reads={[cases, runs]} label={tool.label} onRefresh={refresh} />}

      <AnalysisStage
        key={`analysis:${issue.key}:${analysisVersion}`}
        issueKey={issue.key}
        analysis={analysis}
        changes={changes}
        comments={issue.comments}
        isEpic={issue.issueType.toLowerCase() === 'epic'}
        projectKey={issue.project.key}
        testManagement={tool}
        onAnalysed={analysed}
        onCasesCreated={casesCreated}
      />

      {/* Owns its own list, because creating the missing sub-tasks changes it. */}
      <QaSubtasks key={`subtasks:${issue.key}`} issue={issue} />

      <TestCasesStage
        key={`cases:${issue.key}:${casesVersion}`}
        issueKey={issue.key}
        storySummary={issue.summary}
        projectKey={issue.project.key}
        testManagement={tool}
        cases={cases}
        executionSubtask={executionSubtask}
        jiraPriority={issue.priority}
        runs={runs}
        // A new cycle makes the Test runs stage read QMetry again, so the cycle shows up there.
        onCycleCreated={cycleCreated}
        automation={tool.can.automationFlow ? automation : null}
        onAutomationChanged={automationChanged}
        suiteResults={suiteResults.kind === 'loaded' ? suiteResults.data.byCase : null}
        toolCheck={toolCheck}
        onToolChecked={setToolCheck}
      />

      <TestRunsStage
        issueKey={issue.key}
        site={site}
        testManagement={tool}
        projectKey={issue.project.key}
        executionSubtask={executionSubtask}
        runs={runs}
        toolCheck={toolCheck}
        onToolChecked={setToolCheck}
      />

      <StoryHistoryStage key={`history:${issue.key}`} state={history} since={since} />
    </article>
  )
}

/**
 * How old the QMetry stages are, when they came from this page's earlier read of the story, and a
 * way to read them again. Silent while the answer is under a minute old: a line that says "just now"
 * on every load is a line people learn to skip, and then skip when it says "9 min ago".
 */
function Freshness({ reads, label, onRefresh }: { reads: AgentData<unknown>[]; label: string; onRefresh: () => void }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  const times = reads.flatMap((read) => (read.kind === 'loaded' ? [read.at] : []))
  if (times.length === 0) return null
  const age = now - Math.min(...times)
  if (age < 60_000) return null
  return (
    <p className="freshness meta">
      Test cases and runs as {label} gave them {Math.round(age / 60_000)} min ago.{' '}
      <button type="button" className="action" onClick={onRefresh}>
        Read them again
      </button>
    </p>
  )
}

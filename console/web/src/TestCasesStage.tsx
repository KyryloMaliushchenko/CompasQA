import { useState } from 'react'
import { awaitsCheck, awaitsImport, importedLine, type TestManagement } from './issue.ts'
import {
  CHECK_CLASS,
  firstLine,
  runStart,
  setAutomation,
  shortWhen,
  type AutomationState,
  type CaseResult,
  type StoryAutomation,
} from './automation.ts'
import { environmentName } from './environments.ts'
import { useCopy } from './copy.ts'
import { CreateCycle } from './CreateCycle.tsx'
import { Stage } from './Stage.tsx'
import { ToolCheckNote } from './ToolCheckNote.tsx'
import type { ToolCheckResult } from './toolCheck.ts'
import { groupBy, type StoryTestCases, type TestCase } from './testCases.ts'
import type { TestRuns } from './testRuns.ts'
import type { AgentData } from './useAgentData.ts'
import type { WriteState } from './write.ts'
import './TestCasesStage.css'

// Rendered with key={issueKey}, so another story gets a fresh component that starts out loading.
export function TestCasesStage({
  issueKey,
  storySummary,
  projectKey,
  testManagement,
  cases: state,
  executionSubtask,
  jiraPriority,
  runs,
  onCycleCreated,
  automation,
  onAutomationChanged,
  suiteResults,
  toolCheck,
  onToolChecked,
}: {
  issueKey: string
  /** The cycle form names the plan after the story, which is the agent's rule, not this page's. */
  storySummary: string
  /** Folder ids and the run prefix are remembered per project: QMetry's trees do not overlap. */
  projectKey: string
  /** The project's tool: where it cannot read cases, nothing was asked for. */
  testManagement: TestManagement
  /** Read in IssueCard, because the pipeline strip reports on it too. */
  cases: AgentData<StoryTestCases>
  executionSubtask: string | null
  jiraPriority: string | null
  /** The story's existing cycles, which say which run a new one would be. Read once in IssueCard. */
  runs: AgentData<TestRuns>
  onCycleCreated: () => void
  /** Where the cases stand in the automation flow; null where QMetry is not asked at all. */
  automation: AgentData<StoryAutomation> | null
  onAutomationChanged: () => void
  /** Each case's result in the UI suite's newest run that tried it; null until read, or with no suite. */
  suiteResults: Record<string, CaseResult> | null
  /** The last tool:check run from this card, which both stages show their line of. */
  toolCheck: ToolCheckResult | null
  onToolChecked: (result: ToolCheckResult) => void
}) {
  if (awaitsCheck(testManagement, 'readCases')) {
    return (
      <Stage id="stage-cases" title="Test cases">
        <ToolCheckNote
          tool={testManagement}
          projectKey={projectKey}
          storyKey={issueKey}
          capability="readCases"
          what="the test cases linked to a story"
          result={toolCheck}
          onChecked={onToolChecked}
        />
      </Stage>
    )
  }
  if (awaitsImport(testManagement)) {
    return (
      <Stage id="stage-cases" title="Test cases">
        <p className="meta">
          Nothing of {projectKey} has been imported on this computer yet. Export its test cases as CSV from the tool that
          keeps them and import the file on the Setup page; this stage then shows the ones that name {issueKey}.
        </p>
      </Stage>
    )
  }
  if (!testManagement.can.readCases) {
    return (
      <Stage id="stage-cases" title="Test cases">
        <p className="meta">
          {projectKey} keeps its test cases in {testManagement.label}, so there are no linked ones to show. The cases an
          analysis suggests are under Analysis, ready to export as CSV.
        </p>
      </Stage>
    )
  }
  const testCases = state.kind === 'loaded' ? state.data.testCases : []
  const imported = importedLine(testManagement, 'cases')
  return (
    <Stage id="stage-cases" title="Test cases" chips={<CaseChips state={state} label={testManagement.label} />}>
      {imported && <p className="meta">{imported}</p>}
      {state.kind === 'loading' && <p className="meta">Asking {testManagement.label}…</p>}
      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.status === 401 && <strong>Check the {testManagement.label} key on the Setup page. </strong>}
          {state.message}
        </p>
      )}
      {state.kind === 'loaded' && (
        <>
          <TestCaseList
            testCases={testCases}
            testManagement={testManagement}
            automation={automation?.kind === 'loaded' ? automation.data : null}
            onAutomationChanged={onAutomationChanged}
            suiteResults={suiteResults}
          />
          {testCases.length > 0 && testManagement.can.createCycles && (
            <CreateCycle
              issueKey={issueKey}
              storySummary={storySummary}
              projectKey={projectKey}
              testCases={testCases}
              executionSubtask={executionSubtask}
              jiraPriority={jiraPriority}
              runs={runs}
              onCreated={onCycleCreated}
            />
          )}
        </>
      )}
    </Stage>
  )
}

/** How many are linked, and how they stand — the two facts the folder list below spells out. */
function CaseChips({ state, label }: { state: AgentData<StoryTestCases>; label: string }) {
  if (state.kind === 'loading') return <span className="chip">asking {label}…</span>
  if (state.kind === 'error') return <span className="badge missing">could not be read</span>
  const testCases = state.data.testCases
  if (testCases.length === 0) return <span className="badge missing">none linked</span>
  return (
    <>
      <span className="chip">{testCases.length} linked</span>
      {groupBy(testCases, (testCase) => testCase.status ?? 'no status').map(([status, items]) => (
        <span key={status} className="chip">
          {status} {items.length}
        </span>
      ))}
    </>
  )
}

// Below this a list is short enough to read; above it, finding one case means opening folders.
const FILTER_FROM = 8

/**
 * The linked cases by folder, with a filter once there are enough to need one: a story can have
 * over a hundred in several folders, and finding "the payments one" meant opening each. Every word typed must appear in
 * the key, title, status or folder; the folders holding a match open, and the keys that match can
 * be copied as one line — for a Slack thread or QMetry's own search.
 */
function TestCaseList({
  testCases,
  testManagement,
  automation,
  onAutomationChanged,
  suiteResults,
}: {
  testCases: TestCase[]
  testManagement: TestManagement
  automation: StoryAutomation | null
  onAutomationChanged: () => void
  suiteResults: Record<string, CaseResult> | null
}) {
  const [filter, setFilter] = useState('')
  // The viewer's unsaved ticks: key → wanted. Saved together, like every other picker here.
  const [wanted, setWanted] = useState<Record<string, boolean>>({})
  const suite = automation?.enabled ? automation : null
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length
    ? testCases.filter((testCase) =>
        words.every((word) =>
          `${testCase.key} ${testCase.summary} ${testCase.status ?? ''} ${testCase.folder ?? ''}`.toLowerCase().includes(word),
        ),
      )
    : testCases
  const keys = shown.map((testCase) => testCase.key).join(' ')
  const { copy, copied } = useCopy(keys)

  if (testCases.length === 0) {
    return (
      <p className="meta">
        Nothing in {testManagement.label} points at this story yet —{' '}
        {testManagement.can.createCases
          ? 'create them from the analysis above.'
          : 'the cases an analysis suggests are under Analysis, ready to export as CSV.'}
      </p>
    )
  }
  const byFolder = groupBy(shown, (testCase) => testCase.folder ?? '(no folder)')
  return (
    <>
      {testCases.length > FILTER_FROM && (
        <div className="cases-filter">
          <label className="folder">
            Find a case{' '}
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="key or words — e.g. saved card"
              size={28}
            />
          </label>
          {words.length > 0 && (
            <span className="meta" role="status">
              {shown.length} of {testCases.length} match
            </span>
          )}
          {shown.length > 0 && (
            <button type="button" className="action ghost" onClick={copy}>
              {copied === true ? 'Copied!' : copied === false ? 'Copy failed' : `Copy ${shown.length === testCases.length ? 'all' : shown.length} keys`}
            </button>
          )}
        </div>
      )}
      {words.length > 0 && shown.length === 0 && <p className="meta">No linked case has all of those words.</p>}
      {byFolder.map(([folder, items]) => (
        // Open while filtering, so a match is never hidden inside a closed folder.
        <details key={folder} className="cases-folder" open={words.length > 0 || undefined}>
          <summary>
            {folder} <span className="meta">({items.length})</span>
          </summary>
          <ul className="cases">
            {items.map((testCase) => (
              <li key={testCase.key}>
                {testCase.url ? (
                  <a href={testCase.url} target="_blank" rel="noreferrer">
                    {testCase.key}
                  </a>
                ) : (
                  testCase.key
                )}
                <span className="summary">
                  {testCase.summary}
                  {suiteResults?.[testCase.key] && <SuiteResult result={suiteResults[testCase.key]!} />}
                </span>
                {testCase.status && <span className="badge">{testCase.status}</span>}
                {suite && (
                  <AutomateBox
                    state={suite.cases[testCase.key] ?? null}
                    wanted={wanted[testCase.key]}
                    isOwner={suite.isOwner}
                    ownerName={suite.ownerName}
                    onChange={(checked) =>
                      setWanted((current) => {
                        const next = { ...current }
                        // Back to where it started is no change at all.
                        if (checked === (suite.cases[testCase.key] !== undefined)) delete next[testCase.key]
                        else next[testCase.key] = checked
                        return next
                      })
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
      {suite && (
        <AutomationChanges
          suite={suite}
          wanted={wanted}
          onSaved={() => {
            setWanted({})
            onAutomationChanged()
          }}
        />
      )}
    </>
  )
}

/**
 * How the UI suite last did on this case: the newest run that tried it, where and when, and the
 * first line of the error when it failed. A link down to the run, because the whole error and the
 * rest of that night are there. Under the title rather than in a column of its own: most cases
 * have no automated test, and a column that is empty on every row but three is a column of noise.
 */
function SuiteResult({ result }: { result: CaseResult }) {
  const error = result.status === 'failed' || result.status === 'flaky' ? firstLine(result.error) : ''
  return (
    <span className="suite-result">
      <span className={`badge ${CHECK_CLASS[result.status]}`}>auto: {result.status}</span>{' '}
      <a href="#automation-runs" className="meta">
        {environmentName(result.baseUrl)} ·{' '}
        {shortWhen(result.ranAt ? new Date(result.ranAt) : runStart({ startedAt: result.startedAt, durationMs: 0 }))}
      </a>
      {error && <span className="meta error"> — {error}</span>}
    </span>
  )
}

/**
 * The "Automate" tick beside a case, in any project whose profile names a suite owner.
 *
 * Ticking proposes the case; the owner decides. So the box says where the case stands in words —
 * "waiting for the owner", "approved", "automated" — and stops being a box where the viewer can no
 * longer change it: an automated case is the suite's, and an approved one is the owner's to take
 * back. Everything is QMetry's "Automated" field underneath, read and written by the agent.
 */
function AutomateBox({
  state,
  wanted,
  isOwner,
  ownerName,
  onChange,
}: {
  state: AutomationState | null
  wanted: boolean | undefined
  isOwner: boolean
  ownerName: string
  onChange: (checked: boolean) => void
}) {
  const checked = wanted ?? state !== null
  const locked = state === 'automated' || (state === 'approved' && !isOwner)
  const said =
    state === 'automated'
      ? 'automated'
      : state === 'approved'
        ? 'approved'
        : state === 'proposed'
          ? isOwner
            ? 'waiting for your review'
            : `waiting for ${ownerName.split(' ')[0]}`
          : null
  return (
    <label className={`automate${wanted !== undefined ? ' changed' : ''}`}>
      <input type="checkbox" checked={checked} disabled={locked} onChange={(event) => onChange(event.target.checked)} />
      Automate
      {said && wanted === undefined && <span className={`automate-state ${state}`}>{said}</span>}
      {wanted !== undefined && <span className="automate-state">{wanted ? 'to propose' : 'to withdraw'}</span>}
    </label>
  )
}

/**
 * Saves the ticks: proposals and withdrawals, each one agent run, after the viewer has read what
 * they are about to change. It writes QMetry's "Automated" field — "In progress" for a proposal,
 * "No automation" for a withdrawal — so it is a primary button and it asks first.
 */
function AutomationChanges({
  suite,
  wanted,
  onSaved,
}: {
  suite: Extract<StoryAutomation, { enabled: true }>
  wanted: Record<string, boolean>
  onSaved: () => void
}) {
  const [state, setState] = useState<WriteState<string>>({ kind: 'idle' })
  const propose = Object.keys(wanted).filter((key) => wanted[key])
  const withdraw = Object.keys(wanted).filter((key) => !wanted[key])
  if (propose.length === 0 && withdraw.length === 0) {
    return state.kind === 'done' || state.kind === 'error' ? <AutomationOutcome state={state} /> : null
  }

  async function save() {
    const lines = [
      propose.length ? `Propose for automation (${suite.ownerName} decides): ${propose.join(', ')}` : '',
      withdraw.length ? `Withdraw from automation: ${withdraw.join(', ')}` : '',
    ].filter(Boolean)
    if (!window.confirm(`${lines.join('\n')}\n\nThis sets QMetry's "Automated" field on those cases.`)) return
    setState({ kind: 'working' })
    const said: string[] = []
    try {
      for (const [action, keys] of [
        ['propose', propose],
        ['withdraw', withdraw],
      ] as const) {
        if (keys.length === 0) continue
        const result = await setAutomation(action, keys)
        said.push(result.output.trim())
        if (result.problem) said.push(result.problem)
      }
      setState({ kind: 'done', result: said.filter(Boolean).join('\n') })
    } catch (error) {
      setState({ kind: 'error', message: [...said, (error as Error).message].join('\n') })
    }
    onSaved()
  }

  return (
    <div className="automation-changes">
      <button type="button" className="action primary" onClick={save} disabled={state.kind === 'working'}>
        {state.kind === 'working'
          ? 'Saving…'
          : [propose.length && `Propose ${propose.length}`, withdraw.length && `withdraw ${withdraw.length}`]
              .filter(Boolean)
              .join(', ') + ' for automation'}
      </button>
      <span className="meta">{suite.isOwner ? 'You decide which are automated.' : `${suite.ownerName} decides which are automated.`}</span>
    </div>
  )
}

function AutomationOutcome({ state }: { state: WriteState<string> }) {
  if (state.kind === 'done') return <pre className="preview automation-outcome">{state.result}</pre>
  if (state.kind === 'error')
    return (
      <p className="meta" role="alert">
        {state.message}
      </p>
    )
  return null
}

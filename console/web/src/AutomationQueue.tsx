import { useState } from 'react'
import { setAutomation, type AutomationAction, type AutomationQueue as Queue, type QueueCase } from './automation.ts'
import { CopyCommand } from './CopyCommand.tsx'
import { useAgentData } from './useAgentData.ts'
import { WhereToRun } from './WhereToRun.tsx'
import type { WriteState } from './write.ts'
import './AutomationQueue.css'

/**
 * The automation suite owner's queue, in the rail: every case somebody proposed and nobody has
 * decided on, and every case approved and still waiting for its test.
 *
 * Drawn for the owner only. Who that is, is the agent's to say — its project profile names the
 * owner, and it compares that with the token it runs with — so for anyone else the agent answers
 * `{ owner: false }` without asking QMetry anything, and this renders nothing. Approving is
 * recorded in the agent's `automation/approved.json`; until that file is committed and pushed,
 * other consoles still show the case as waiting, which the block says after an approval.
 */
export function AutomationQueue() {
  const [version, setVersion] = useState(0)
  const state = useAgentData<Queue>('/api/automation/queue', version)
  if (state.kind !== 'loaded' || !state.data.owner) return null
  const proposed = state.data.projects.flatMap((project) => project.proposed)
  const approved = state.data.projects.flatMap((project) => project.approved)

  return (
    <section className="automation-queue" aria-labelledby="automation-queue-title">
      <div className="automation-queue-head">
        <h3 id="automation-queue-title">
          Automation queue <span className="count">({proposed.length} to decide)</span>
        </h3>
        <button type="button" className="refresh" onClick={() => setVersion((value) => value + 1)}>
          Refresh
        </button>
      </div>
      <p className="hint">Only you see this. Cases proposed for automation wait here for your yes or no.</p>
      {proposed.length === 0 ? (
        <p className="hint">Nothing is waiting for a decision.</p>
      ) : (
        <Decide key={version} cases={proposed} onDecided={() => setVersion((value) => value + 1)} />
      )}
      {approved.length > 0 && (
        <Approved
          key={version}
          cases={approved}
          suiteError={state.data.suiteError ?? null}
          onMarked={() => setVersion((value) => value + 1)}
        />
      )}
    </section>
  )
}

/** A committed test of the suite names this case: what marking it automated needs. */
function committedTests(testCase: QueueCase) {
  return (testCase.tests ?? []).filter((test) => test.committed)
}

/**
 * The cases the owner approved and the suite does not cover yet. Each one either has a committed
 * test that names it — then it can be marked automated, here — or is handed over as
 * `/automate-case <KEY>`, which writes or links its test in Claude Code: writing a test is code to
 * read and run three times, not a button.
 */
function Approved({
  cases,
  suiteError,
  onMarked,
}: {
  cases: QueueCase[]
  suiteError: string | null
  onMarked: () => void
}) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [state, setState] = useState<WriteState<string>>({ kind: 'idle' })
  const ready = cases.filter((testCase) => committedTests(testCase).length > 0)
  const keys = [...picked]
  const working = state.kind === 'working'

  async function mark() {
    const question =
      `Mark ${keys.length} automated in QMetry?\n\n${keys.join(', ')}\n\n` +
      'QMetry\'s "Automated" field becomes "Automated" — a claim, to the whole team, that the committed test covers each case. ' +
      'The agent refuses a case no committed test names.'
    if (!window.confirm(question)) return
    setState({ kind: 'working' })
    try {
      const result = await setAutomation('mark-automated', keys)
      setState({ kind: 'done', result: [result.output.trim(), result.problem].filter(Boolean).join('\n') })
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
    setPicked(new Set())
    onMarked()
  }

  return (
    <details className="automation-approved" open={ready.length > 0 || undefined}>
      <summary>
        Approved, waiting for a test ({cases.length}){ready.length > 0 && ` · ${ready.length} with a committed test`}
      </summary>
      <p className="hint">
        Copy a case's command and run it in Claude Code: it writes the test, or links one that already checks the case,
        and tries it three times. Once the test is committed, mark the case automated here.
      </p>
      {suiteError && (
        <p className="hint" role="alert">
          The suite's code did not load, so which case already has a test is not known: {suiteError}
        </p>
      )}
      <ul>
        {cases.map((testCase) => {
          const committed = committedTests(testCase)
          const pending = (testCase.tests ?? []).filter((test) => !test.committed)
          return (
            <li key={testCase.key}>
              {committed.length > 0 ? (
                <label>
                  <input
                    type="checkbox"
                    checked={picked.has(testCase.key)}
                    disabled={working}
                    onChange={() =>
                      setPicked((current) => {
                        const next = new Set(current)
                        if (!next.delete(testCase.key)) next.add(testCase.key)
                        return next
                      })
                    }
                  />
                  <span className="automation-case">
                    <CaseLine testCase={testCase} />
                    <TestLines tests={committed} note="committed" />
                  </span>
                </label>
              ) : (
                <div className="automation-handoff">
                  <CaseLine testCase={testCase} />
                  {pending.length > 0 && <TestLines tests={pending} note="not committed yet" />}
                  <CopyCommand command={`/automate-case ${testCase.key}`} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {ready.length > 0 && (
        <div className="automation-queue-actions">
          <button type="button" className="action primary" disabled={working || keys.length === 0} onClick={mark}>
            Mark{keys.length ? ` ${keys.length}` : ''} automated
          </button>
        </div>
      )}
      {state.kind === 'done' && <pre className="preview">{state.result}</pre>}
      {state.kind === 'error' && (
        <p className="hint" role="alert">
          {state.message}
        </p>
      )}
      {/* Last, not first: in a rail this narrow it is taller than the cases, and they are what is read. */}
      {cases.length > ready.length && <WhereToRun />}
    </details>
  )
}

/** Where a case's test is, as the agent read it from the code — file and line, and its title. */
function TestLines({ tests, note }: { tests: NonNullable<QueueCase['tests']>; note: string }) {
  return (
    <>
      {tests.map((test) => (
        <span key={`${test.file}:${test.line}`} className="hint automation-test">
          Test <code>{test.file.replace(/^automation[/]/, '')}:{test.line}</code> — {test.title} ({note})
        </span>
      ))}
    </>
  )
}

function Decide({ cases, onDecided }: { cases: QueueCase[]; onDecided: () => void }) {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [state, setState] = useState<WriteState<string>>({ kind: 'idle' })
  const keys = [...picked]

  async function decide(action: Extract<AutomationAction, 'approve' | 'decline'>) {
    const question =
      action === 'approve'
        ? `Approve ${keys.length} for automation?\n\n${keys.join(', ')}\n\nRecorded in the agent's automation/approved.json — commit and push it so other consoles show them as approved.`
        : `Decline ${keys.length}?\n\n${keys.join(', ')}\n\nThis sets QMetry's "Automated" field to "No automation" on them.`
    if (!window.confirm(question)) return
    setState({ kind: 'working' })
    try {
      const result = await setAutomation(action, keys)
      setState({ kind: 'done', result: [result.output.trim(), result.problem].filter(Boolean).join('\n') })
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
    setPicked(new Set())
    onDecided()
  }

  const working = state.kind === 'working'
  return (
    <>
      <ul>
        {cases.map((testCase) => (
          <li key={testCase.key}>
            <label>
              <input
                type="checkbox"
                checked={picked.has(testCase.key)}
                disabled={working}
                onChange={() =>
                  setPicked((current) => {
                    const next = new Set(current)
                    if (!next.delete(testCase.key)) next.add(testCase.key)
                    return next
                  })
                }
              />
              <CaseLine testCase={testCase} />
            </label>
          </li>
        ))}
      </ul>
      <div className="automation-queue-actions">
        <button type="button" className="action primary" disabled={working || keys.length === 0} onClick={() => decide('approve')}>
          Approve{keys.length ? ` ${keys.length}` : ''}
        </button>
        <button type="button" className="action primary" disabled={working || keys.length === 0} onClick={() => decide('decline')}>
          Decline{keys.length ? ` ${keys.length}` : ''}
        </button>
      </div>
      {state.kind === 'done' && <pre className="preview">{state.result}</pre>}
      {state.kind === 'error' && (
        <p className="hint" role="alert">
          {state.message}
        </p>
      )}
    </>
  )
}

function CaseLine({ testCase }: { testCase: QueueCase }) {
  return (
    <span className="automation-case">
      {testCase.url ? (
        <a href={testCase.url} target="_blank" rel="noreferrer" className="automation-key">
          {testCase.key}
        </a>
      ) : (
        <span className="automation-key">{testCase.key}</span>
      )}
      <span className="automation-summary">{testCase.summary}</span>
      {testCase.folder && <span className="hint">{testCase.folder}</span>}
    </span>
  )
}

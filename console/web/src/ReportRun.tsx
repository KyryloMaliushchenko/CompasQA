import { useState } from 'react'
import { useAsk } from './ask.ts'
import { DraftBug } from './DraftBug.tsx'
import { RESULT_CLASS, type RunResults } from './runResults.ts'
import { useAgentData } from './useAgentData.ts'
import { postWrite, type WriteState } from './write.ts'

/**
 * Commenting one executed cycle's result on the story.
 *
 * The skill this replaces says the judgement is the tester's, not the script's: a run with cases
 * nobody executed is a partial run, a failure with no bug linked is how a defect gets lost, and a
 * cycle that covers a hundred issues says little about this one story. None of that is decided
 * here — the panel puts those facts in front of the viewer, and an incomplete run needs saying so
 * out loud before the button works. The page states; the person judges.
 */
export function ReportRun({
  issueKey,
  cycleKey,
  executionSubtask,
}: {
  issueKey: string
  cycleKey: string
  executionSubtask: string | null
}) {
  // The results cost a QMetry round-trip, so nothing is read until the panel is actually opened.
  const [open, setOpen] = useState(false)
  return (
    <details className="picker" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Report this run on {issueKey}</summary>
      {open && <ReportRunBody issueKey={issueKey} cycleKey={cycleKey} executionSubtask={executionSubtask} />}
    </details>
  )
}

function ReportRunBody({
  issueKey,
  cycleKey,
  executionSubtask,
}: {
  issueKey: string
  cycleKey: string
  executionSubtask: string | null
}) {
  const state = useAgentData<RunResults>(`/api/cycle/${encodeURIComponent(cycleKey)}/results`)
  const [withReport, setWithReport] = useState(true)
  const [acknowledged, setAcknowledged] = useState(false)
  const [posted, setPosted] = useState<WriteState<{ output: string }>>({ kind: 'idle' })
  // Which failure has its bug draft open — one at a time, since each holds its own run.
  const [drafting, setDrafting] = useState<string | null>(null)
  const ask = useAsk()

  if (state.kind === 'loading') return <p className="meta">Reading the run from QMetry…</p>
  if (state.kind === 'error')
    return (
      <p className="meta" role="alert">
        {state.message}
      </p>
    )

  const { summary, requirements, cycle } = state.data
  const executions = new Map(state.data.executions.map((execution) => [execution.key, execution.summary]))
  const working = posted.kind === 'working'
  const needsAcknowledgement = !summary.complete
  const canPost = !working && (!needsAcknowledgement || acknowledged)

  async function post() {
    const where = executionSubtask ? `${issueKey} and ${executionSubtask}` : issueKey
    const question =
      `Comment the result of ${cycleKey} on ${where}?\n\n` +
      `${summary.total} cases: ${summary.byResult.map((r) => `${r.count} ${r.name}`).join(', ')}\n` +
      (summary.complete ? '' : `\nThis is a PARTIAL run — ${summary.notExecuted} cases were never executed.\n`) +
      '\nEveryone watching the ticket will see it.'
    if (!window.confirm(question)) return
    setPosted({ kind: 'working' })
    try {
      setPosted({
        kind: 'done',
        result: await postWrite<{ output: string }>(`/api/issue/${encodeURIComponent(issueKey)}/run-report`, {
          cycleKey,
          executionSubtask,
          withReport,
        }),
      })
    } catch (error) {
      setPosted({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <div className="run-report">
      <p className="meta">
        {summary.byResult.map((result) => (
          <span key={result.name} className={`badge ${RESULT_CLASS[result.name] ?? ''}`.trim()}>
            {result.name} {result.count}
          </span>
        ))}{' '}
        of {summary.total} · {cycle.folder ?? 'no folder'}
      </p>

      {needsAcknowledgement && (
        <p className="notice" role="alert">
          <strong>This is not a complete run.</strong> {summary.notExecuted} of {summary.total} cases were never
          executed. Not Executed is not a pass — a partial run reported as a result reads as one.
        </p>
      )}

      {requirements.length > 1 && (
        <p className="notice">
          This cycle covers <strong>{requirements.length} issues</strong>, not just {issueKey}. The comment reports
          the whole cycle — all {summary.total} cases — because that is the run that happened.
        </p>
      )}

      {summary.failedWithoutDefect.length > 0 && (
        <div className="notice" role="alert">
          <p>
            <strong>
              {summary.failedWithoutDefect.length} failed{' '}
              {summary.failedWithoutDefect.length === 1 ? 'case has' : 'cases have'} no bug linked.
            </strong>{' '}
            A failure that leaves no trace in Jira is how a defect gets lost — link the bug in QMetry, or draft one
            here, before reporting.
          </p>
          <ul className="no-bug">
            {summary.failedWithoutDefect.map((caseKey) => (
              <li key={caseKey}>
                <span className="no-bug-case">{caseKey}</span>{' '}
                <span className="meta">{executions.get(caseKey) ?? ''}</span>{' '}
                {/* The step before the draft: whether this is a defect at all is a judgement,
                    and it is one the page states the facts for and refuses to make. Outlined —
                    it opens the panel and writes the question in; asking is the button there. */}
                {ask && (
                  <button
                    type="button"
                    className="action"
                    onClick={() =>
                      ask.show(
                        `${caseKey} failed in ${cycleKey} on ${issueKey} and has no bug linked. ` +
                          'What should I check before deciding whether to file one?',
                      )
                    }
                  >
                    What to do with this
                  </button>
                )}{' '}
                <button
                  type="button"
                  className="action ghost"
                  aria-expanded={drafting === caseKey}
                  onClick={() => setDrafting(drafting === caseKey ? null : caseKey)}
                >
                  {drafting === caseKey ? 'Close the draft' : 'Draft a bug'}
                </button>
                {drafting === caseKey && (
                  <DraftBug
                    caseKey={caseKey}
                    caseSummary={executions.get(caseKey) ?? ''}
                    cycleKey={cycleKey}
                    issueKey={issueKey}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {summary.defects.length > 0 && (
        <p className="meta">
          Bugs linked during the run:{' '}
          {summary.defects.map((defect) => (
            <span key={defect.key} title={defect.summary}>
              {defect.key}
              {defect.status && <span className="badge">{defect.status}</span>}{' '}
            </span>
          ))}
          <br />A bug already Closed was linked in an earlier run of the same case — it is not a finding of this one.
        </p>
      )}

      <div className="actions">
        {needsAcknowledgement && (
          <label className="pick-all">
            <input
              type="checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
              disabled={working}
            />
            Report it as a partial run
          </label>
        )}
        <label className="pick-all">
          <input
            type="checkbox"
            checked={withReport}
            onChange={(event) => setWithReport(event.target.checked)}
            disabled={working}
          />
          Attach the HTML report
        </label>
        <button type="button" className="action primary" onClick={post} disabled={!canPost}>
          {working ? 'Commenting…' : `Comment the result on ${issueKey}`}
        </button>
      </div>
      <p className="meta">
        {executionSubtask
          ? `It is commented on ${issueKey} and on ${executionSubtask}, where the run was tracked.`
          : `This story has no QA execution sub-task, so the result goes on ${issueKey} alone.`}
      </p>

      {posted.kind === 'error' && (
        <p className="meta" role="alert">
          {posted.message}
        </p>
      )}
      {posted.kind === 'done' && (
        <p className="meta" role="status">
          <span className="badge done">commented</span> {posted.result.output.trim().split('\n').slice(-2).join(' ')}
        </p>
      )}
    </div>
  )
}

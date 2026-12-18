import { useEffect, useRef, useState } from 'react'
import { fetchRun, POLL_MS, type ClaudeRun } from './claudeRun.ts'
import { CopyCommand } from './CopyCommand.tsx'
import { RunCockpit } from './RunCockpit.tsx'
import { useSetup } from './setup.ts'
import { askToNotify } from './tabStatus.ts'

type ReviewKind = 'standard' | 'questions' | 'deep'

/**
 * The reviews the page can start. Three reviews, not three skills: "questions only" is
 * /jira-analyze's questions-only mode. The server holds the prompts — this is only what the
 * viewer picks between, and what the confirmation tells them it costs.
 */
const REVIEWS: { kind: ReviewKind; label: string; what: string }[] = [
  { kind: 'standard', label: 'Standard', what: 'gaps, the test case table and the run checklist · about 3 minutes' },
  { kind: 'questions', label: 'Questions only', what: 'the gaps alone, no test cases — a quick pass before test design' },
  { kind: 'deep', label: 'Deep', what: 'adds the understanding pass; worth it for a feature nobody has read yet · slowest' },
]

/** The same prompt the server would run, for pasting into Claude Code when the button cannot. */
function commandFor(review: ReviewKind, issueKey: string): string {
  if (review === 'deep') return `/jira-analyze-deep ${issueKey}`
  return `/jira-analyze ${issueKey}${review === 'questions' ? ' questions' : ''}`
}

// Starts /jira-analyze for the story and follows it. The server runs one analysis at a time and
// remembers it, so a reloaded page picks a running analysis up again.
export function RunAnalysis({ issueKey, onFinished }: { issueKey: string; onFinished: () => void }) {
  const [run, setRun] = useState<ClaudeRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [review, setReview] = useState<ReviewKind>('standard')
  const setup = useSetup()
  const running = run?.state === 'running'
  const wasRunning = useRef(false)

  // Once when the stage appears (an analysis may already be going on), then every 2 s while it runs.
  useEffect(() => {
    fetchRun().then(setRun, () => setError('The server is not reachable.'))
  }, [])
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      fetchRun().then(setRun, () => setError('The server is not reachable.'))
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [running])

  // A review of *this* story that just succeeded means there is a new analysis to show. A skill
  // that happened to finish does not, which is why the id is checked as well as the subject.
  const isMyReview = (value: ClaudeRun | null) => value?.subject === issueKey && value.id.startsWith('review:')

  useEffect(() => {
    if (wasRunning.current && run?.state === 'succeeded' && isMyReview(run)) onFinished()
    wasRunning.current = running
    // isMyReview is derived from issueKey, which is already a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, running, issueKey, onFinished])

  async function start() {
    const chosen = REVIEWS.find((option) => option.kind === review)!
    const question =
      `Run the ${chosen.label.toLowerCase()} review of ${issueKey} with Claude Code?\n\n` +
      `${chosen.what}\n\n` +
      'It counts toward your Claude usage limits, and a new analysis replaces the saved one.'
    if (!window.confirm(question)) return
    askToNotify()
    setError(null)
    try {
      const response = await fetch(`/api/issue/${encodeURIComponent(issueKey)}/analysis/run`, {
        method: 'POST',
        headers: { 'X-QA-Pipeline': 'run', 'Content-Type': 'application/json' },
        body: JSON.stringify({ review }),
      })
      const body = await response.json()
      if (response.ok) {
        setRun(body as ClaudeRun)
      } else {
        setError(body.error)
        if (body.run) setRun(body.run as ClaudeRun)
      }
    } catch {
      setError('The server is not reachable.')
    }
  }

  const mine = isMyReview(run)
  // Known before the click: a button that asks about usage limits and then fails with "spawn
  // claude ENOENT" is a button that should not have been offered.
  const unavailable = setup?.claudeProblem ?? null
  // The command to paste into Claude Code is offered only when the button cannot do the job: no
  // CLI, a failed run, or the server busy with something else.
  const offerCommand =
    Boolean(error) || Boolean(unavailable) || (run?.state === 'failed' && mine) || (running && !mine)
  const chosen = REVIEWS.find((option) => option.kind === review)!
  return (
    // Its own row: the control, the button, what the run is doing and — when the button cannot do
    // the job — the command to paste instead all belong on one line of the stage.
    <div className="actions run-analysis">
      <label className="review">
        Review{' '}
        <select value={review} onChange={(event) => setReview(event.target.value as ReviewKind)} disabled={running}>
          {REVIEWS.map((option) => (
            <option key={option.kind} value={option.kind}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="action primary"
        onClick={start}
        disabled={running || Boolean(unavailable)}
        title={unavailable ?? chosen.what}
      >
        {running ? (mine ? `Analysing (${review})…` : `Busy: ${run.label}`) : 'Run analysis'}
      </button>
      {unavailable && !running && <span className="meta">{unavailable}</span>}
      {/* Its steps, its thinking, its tokens and its Stop, while it runs; how long it took after. */}
      {mine && run && <RunCockpit run={run} />}
      {run?.state === 'failed' && mine && (
        <span className="meta" role="alert">
          {run.error}
        </span>
      )}
      {error && (
        <span className="meta" role="alert">
          {error}
        </span>
      )}
      {offerCommand && (
        <>
          <span className="meta">Run it in Claude Code instead:</span>
          <CopyCommand command={commandFor(review, issueKey)} />
        </>
      )}
      {/* What the chosen review is, in words — a title attribute is invisible to anyone not
          hovering a mouse, and this is the line that decides how long the run takes. */}
      {!running && <p className="meta review-what">{chosen.what}</p>}
    </div>
  )
}

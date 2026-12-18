import { useEffect, useState } from 'react'
import { fetchRun, POLL_MS, type ClaudeRun } from './claudeRun.ts'
import { RunCockpit } from './RunCockpit.tsx'
import type { RunnableSkill } from './runnableSkills.ts'
import { useSetup } from './setup.ts'
import { askToNotify } from './tabStatus.ts'
import './RunSkill.css'

/**
 * Runs one agent skill through Claude Code, beside the command that would run it by hand.
 *
 * Only skills whose writing tool has been taken away reach here — see `server/src/skillRun.ts`
 * for which and why. So the answer is a draft, a reading or a proposal: acceptance criteria to
 * look over before anyone appends them, a bug report before anyone files it. Acting on it is a
 * separate, deliberate step, which is the honest shape for work nobody has read yet.
 *
 * The run is the same one the Analysis stage follows — one at a time, because both spend the
 * same Claude limits, and a second would only halve them.
 *
 * The argument comes from the row, which owns the one field the Copy button reads too: a run and
 * a copied command that disagreed about what was typed would be the same question asked twice.
 */
export function RunSkill({ skill, argument }: { skill: RunnableSkill; argument: string }) {
  const [run, setRun] = useState<ClaudeRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Which run this row started: the server has one at a time, and a row must not claim another's.
  // State rather than a ref, because the answer below is rendered from it.
  const [startedAt, setStartedAt] = useState<string | null>(null)

  const running = run?.state === 'running'
  const mine = run !== null && startedAt === run.startedAt
  const unavailable = useSetup()?.claudeProblem ?? null

  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => fetchRun().then(setRun, () => undefined), POLL_MS)
    return () => clearInterval(timer)
  }, [running])

  async function start() {
    const question =
      `Run ${skill.label} with Claude Code?\n\n` +
      `${skill.what}\n\n` +
      `About ${skill.minutes}, and it counts toward your Claude usage limits.`
    if (!window.confirm(question)) return
    askToNotify()
    setError(null)
    try {
      const response = await fetch(`/api/skills/${encodeURIComponent(skill.id)}/run`, {
        method: 'POST',
        headers: { 'X-QA-Pipeline': 'run', 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: argument }),
      })
      const body = await response.json()
      if (response.ok) {
        setStartedAt((body as ClaudeRun).startedAt)
        setRun(body as ClaudeRun)
      } else {
        setError(body.error)
      }
    } catch {
      setError('The server is not reachable.')
    }
  }

  return (
    <div className="run-skill">
      <button
        type="button"
        className="action primary"
        onClick={start}
        disabled={running || Boolean(unavailable) || (skill.input.kind !== 'none' && argument === '')}
        // The block above the rows says why once; the tooltip repeats it where the pointer is.
        title={unavailable ?? `About ${skill.minutes} of your Claude limits`}
      >
        {running && mine ? 'Running…' : running ? 'Busy' : 'Run here'}
      </button>

      {mine && run && <RunCockpit run={run} />}
      {error && (
        <span className="meta" role="alert">
          {error}
        </span>
      )}
      {run?.state === 'failed' && mine && (
        <span className="meta" role="alert">
          {run.error}
        </span>
      )}
      {run?.state === 'succeeded' && mine && <Answer run={run} />}
    </div>
  )
}

function Answer({ run }: { run: ClaudeRun }) {
  if (!run.output) {
    // The epic review saves its report instead of answering; the card re-reads it.
    return (
      <p className="meta" role="status">
        <span className="badge done">finished</span> It saved its report — open a story of the epic to read it.
      </p>
    )
  }
  return (
    <div className="answered" role="status">
      <p className="meta">
        <span className="badge done">finished</span> Nothing was written to Jira or QMetry — this is a draft to read.
      </p>
      <pre className="answer">{run.output.trim()}</pre>
    </div>
  )
}

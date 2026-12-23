import { useEffect, useState } from 'react'
import type { ClaudeRun } from './claudeRun.ts'
import { useSetup } from './setup.ts'
import { subscribeRun } from './tabStatus.ts'
import './HeaderStatus.css'

interface Outcome {
  state: 'ok' | 'limited' | 'refused' | 'failing'
  at: string
  status: number | null
  message: string | null
}

interface Health {
  ok: boolean
  services: { jira: Outcome | null; qmetry: Outcome | null; xray?: Outcome | null }
}

const WORD: Record<Outcome['state'], string> = { ok: 'ok', limited: 'rate-limited', refused: 'no access', failing: 'failing' }
const POLL_MS = 10_000

function ago(at: string, now: number): string {
  const minutes = Math.round((now - Date.parse(at)) / 60_000)
  return minutes < 1 ? 'just now' : `${minutes} min ago`
}

function clock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

/**
 * The three things the page depends on, in the top bar: how Jira and QMetry last answered, and
 * whether Claude Code can run — or what it is running now.
 *
 * "Why is nothing loading" kept having an answer the page did not show: QMetry turning requests
 * away with a 429 for minutes, the CLI not found, a token the agent's .env no longer has. Jira and
 * QMetry are not asked anything for this — the server keeps how the last real command for each
 * went (`server/src/health.ts`), and a 404 counts as an answer. A service nothing has asked yet
 * says so, rather than claiming to be fine. Every state is in words as well as a colour.
 */
export function HeaderStatus({ onOpenStory }: { onOpenStory: (key: string) => void }) {
  const [health, setHealth] = useState<Health | null>(null)
  const [run, setRun] = useState<ClaudeRun | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const setup = useSetup()

  useEffect(() => subscribeRun(setRun), [])
  useEffect(() => {
    let live = true
    const read = () => {
      fetch('/api/health')
        .then((response) => response.json() as Promise<Health>)
        .then((value) => live && setHealth(value), () => live && setHealth(null))
      setNow(Date.now())
    }
    const first = setTimeout(read, 0)
    const timer = setInterval(read, POLL_MS)
    return () => {
      live = false
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [])
  // The running clock ticks every second only while something runs.
  const running = run?.state === 'running'
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  return (
    <div className="header-status" role="group" aria-label="Jira, the test management tool and Claude Code">
      <Service name="Jira" outcome={health?.services?.jira ?? null} now={now} />
      {/* Only once it has been asked: a team that keeps no test cases in QMetry never asks it, and a
          grey "not asked yet" pill would sit there for good. */}
      {health?.services?.qmetry && <Service name="QMetry" outcome={health.services.qmetry} now={now} />}
      {health?.services?.xray && <Service name="Xray" outcome={health.services.xray} now={now} />}
      {running && run ? (
        <button
          type="button"
          className="status-pill running"
          onClick={() => /^[A-Z][A-Z0-9]+-\d+$/.test(run.subject) && onOpenStory(run.subject)}
          title={`${run.label} on ${run.subject}: ${run.step}. Open the story.`}
        >
          <span className="status-spin" aria-hidden="true">
            ⟳
          </span>
          <span className="status-name">{run.label}</span>
          <span className="status-word">
            {run.subject} · {clock(now - Date.parse(run.startedAt))}
          </span>
        </button>
      ) : (
        <span
          className={`status-pill ${setup === null ? 'unknown' : setup.claudeProblem ? 'unknown' : 'ok'}`}
          title={setup?.claudeProblem ?? 'Claude Code can be started from this page.'}
        >
          <span className="status-dot" aria-hidden="true" />
          <span className="status-name">Claude Code</span>
          <span className="status-word">{setup === null ? '…' : setup.claudeProblem ? 'not found' : 'ready'}</span>
        </span>
      )}
    </div>
  )
}

function Service({ name, outcome, now }: { name: string; outcome: Outcome | null; now: number }) {
  const title = !outcome
    ? `${name} has not been asked anything since the server started.`
    : outcome.state === 'ok'
      ? `${name} answered ${ago(outcome.at, now)}.`
      : `${name}, ${ago(outcome.at, now)}: ${outcome.message ?? WORD[outcome.state]}`
  return (
    <span className={`status-pill ${outcome?.state ?? 'unknown'}`} title={title}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-name">{name}</span>
      <span className="status-word">{outcome ? WORD[outcome.state] : 'not asked yet'}</span>
    </span>
  )
}

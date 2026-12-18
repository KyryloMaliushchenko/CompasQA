import { useEffect, useState } from 'react'
import type { ClaudeRun } from './claudeRun.ts'
import { pastDurations, rememberDuration } from './runDurations.ts'
import './RunCockpit.css'

function clock(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

function tokens(usage: ClaudeRun['usage']): string {
  return `${compact.format(usage.input)} read · ${compact.format(usage.output)} written`
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

/**
 * What a Claude Code run is doing, while it does it.
 *
 * Minutes of a model are a long time to look at one changing line. This shows the steps it has
 * been through with how long each took, the last thing it wrote between them — so a third minute
 * reads as thinking and not as a hang — the tokens it has read and written, and a way to stop it.
 *
 * The estimate is the viewer's own: the durations of this browser's earlier runs of the same kind
 * (`runDurations.ts`). With none there is no estimate and the bar says it is waiting, not how far
 * along it is — a progress bar made up from nothing would be the page guessing. Past the slowest
 * earlier run it says so in words instead of sitting at 99 %.
 */
export function RunCockpit({ run }: { run: ClaudeRun }) {
  const running = run.state === 'running'
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])

  // A run that succeeded joins the history the next estimate is made from.
  useEffect(() => {
    if (run.state !== 'succeeded') return
    const ms = run.durationMs ?? (run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null)
    if (ms) rememberDuration(run.id, run.startedAt, ms)
  }, [run])

  const [stopping, setStopping] = useState<string | null>(null)
  async function stop() {
    if (!window.confirm(`Stop ${run.label}?\n\nWhat it has done so far is lost; a saved analysis stays as it was.`)) return
    setStopping('Stopping…')
    try {
      const response = await fetch('/api/run/stop', { method: 'POST', headers: { 'X-QA-Pipeline': 'run' } })
      if (!response.ok) setStopping(((await response.json()) as { error?: string }).error ?? 'Could not stop it.')
    } catch {
      setStopping('The server is not reachable.')
    }
  }

  const steps = run.steps ?? []
  const usage = run.usage ?? { input: 0, output: 0 }

  if (!running) {
    if (run.state === 'failed') return null
    const took = run.durationMs ?? (run.finishedAt ? Date.parse(run.finishedAt) - Date.parse(run.startedAt) : null)
    return (
      <p className="run-cockpit-done meta">
        Finished{took ? ` in ${clock(took)}` : ''} · {tokens(usage)}
      </p>
    )
  }

  const elapsed = now - Date.parse(run.startedAt)
  const past = pastDurations(run.id)
  const typical = past.length ? median(past) : null
  const slowest = past.length ? Math.max(...past) : null
  const over = slowest !== null && elapsed > slowest
  const fraction = typical ? Math.min(elapsed / typical, 0.95) : null

  return (
    <section className="run-cockpit" aria-label={`${run.label} in progress`}>
      <div className="run-cockpit-head">
        <strong>{run.label}</strong>
        <span className="meta">{run.subject}</span>
        <span className="run-cockpit-clock">{clock(elapsed)}</span>
        <span className="meta">
          {estimate(past, run.startedAt, over)}
        </span>
      </div>

      <div
        className={`run-cockpit-bar${fraction === null || over ? ' waiting' : ''}`}
        role="progressbar"
        aria-label="Time so far against your earlier runs of this kind"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={fraction === null || over ? undefined : Math.round(fraction * 100)}
      >
        <span style={{ width: fraction === null || over ? '100%' : `${fraction * 100}%` }} />
      </div>

      <ol className="run-cockpit-steps">
        {steps.map((step, index) => {
          const next = steps[index + 1]
          const current = !next
          const took = (next ? Date.parse(next.at) : now) - Date.parse(step.at)
          return (
            <li key={`${step.at}:${step.label}`} className={current ? 'current' : 'done'}>
              <span className="mark" aria-hidden="true">
                {current ? '⟳' : '✓'}
              </span>
              {/* Only the step that is happening now is announced, and only when it changes. */}
              <span role={current ? 'status' : undefined}>{step.label}</span>
              <span className="meta">{clock(took)}</span>
            </li>
          )
        })}
      </ol>

      {run.thought && (
        <p className="run-cockpit-thought" title={run.thought}>
          <span aria-hidden="true">💭 </span>
          {run.thought}
        </p>
      )}

      <div className="run-cockpit-foot">
        <span className="meta" title="As Claude Code reports them: what it read (prompt and cache) and what it wrote">
          {tokens(usage)} so far
        </span>
        <button type="button" className="action" onClick={stop} disabled={stopping === 'Stopping…'}>
          Stop
        </button>
        {stopping && stopping !== 'Stopping…' && (
          <span className="meta" role="alert">
            {stopping}
          </span>
        )}
      </div>
    </section>
  )
}

function estimate(past: number[], startedAt: string, over: boolean): string {
  if (past.length === 0) return 'no estimate yet — your first run of this kind sets one'
  const lowest = Math.min(...past)
  const highest = Math.max(...past)
  if (over) return `longer than any of your last ${past.length}`
  const done = new Date(Date.parse(startedAt) + median(past)).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const range = past.length === 1 ? `your last one took ${clock(lowest)}` : `your last ${past.length}: ${clock(lowest)}–${clock(highest)}`
  return `${range} · around ${done}`
}

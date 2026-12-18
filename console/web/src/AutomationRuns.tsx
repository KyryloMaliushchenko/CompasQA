import { useEffect, useState } from 'react'
import {
  CHECK_CLASS,
  runStart,
  shortWhen,
  type AutomationResults,
  type FailureCause,
  type LiveSuiteRun,
  type RunCheck,
  type SuiteRun,
} from './automation.ts'
import { environmentName } from './environments.ts'
import { SuiteRunner } from './SuiteRunner.tsx'
import { useAgentData } from './useAgentData.ts'
import './AutomationRuns.css'

// While a run is going on this machine the block reads again this often. Every read is a `git
// fetch`, so it is not every second; nobody needs the eighth test's result the moment it lands.
const LIVE_POLL_MS = 15_000
// Just after "Run now" nothing is live yet, and the first answer is the one the owner is waiting
// for: the next read comes sooner, then settles to the usual pace.
const STARTING_POLL_MS = 5_000

/**
 * The UI suite's last runs, for everyone: when each ran, where, and what failed on which QMetry
 * case. Read from the agent's `automation-results` branch, so a tester sees the run that happened
 * at six this morning on the owner's machine without that machine being on.
 *
 * It states what the run recorded and judges nothing. A failure's cause is the agent's — a dropped
 * connection is "environment", everything else is "to triage", because a missing element reads the
 * same whether the product regressed or the selector rotted. A night the login failed is said to
 * be a night nothing was checked, never "0 failed".
 */
export function AutomationRuns() {
  const [version, setVersion] = useState(0)
  const state = useAgentData<AutomationResults>('/api/automation/results', version)
  // The last answer stays on screen while the next is read, so polling a live run does not blank
  // the block every fifteen seconds.
  const [shown, setShown] = useState<AutomationResults | null>(null)
  if (state.kind === 'loaded' && state.data !== shown) setShown(state.data)

  const live = shown?.live ?? null
  const running = shown?.running ?? null
  // Read again while anything goes on this machine — a run with live results, or one that has not
  // reported its first check yet or is publishing — and once more after it ends, which is the read
  // that brings the finished run into the strip.
  useEffect(() => {
    if (!live && !running) return
    const timer = setTimeout(() => setVersion((current) => current + 1), live ? LIVE_POLL_MS : STARTING_POLL_MS)
    return () => clearTimeout(timer)
  }, [live, running])

  const runs = shown ? [...(shown.unpublished ? [shown.unpublished] : []), ...shown.runs] : []
  const [picked, setPicked] = useState<string | null>(null)
  const selected = runs.find((run) => run.startedAt === picked) ?? runs[0] ?? null

  return (
    <section className="automation-runs" id="automation-runs" aria-labelledby="automation-runs-title">
      <div className="head">
        <h3 id="automation-runs-title">UI automation</h3>
        <span className="spacer" />
        {runs.length > 0 && <span className="chip">last {runs.length === 1 ? 'run' : `${runs.length} runs`}</span>}
        <button type="button" className="action" onClick={() => setVersion((current) => current + 1)} disabled={state.kind === 'loading'}>
          {state.kind === 'loading' && shown ? 'Reading…' : 'Read again'}
        </button>
      </div>

      {!shown && state.kind === 'loading' && <p className="meta">Reading the suite's last runs…</p>}
      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {shown?.fetchError && (
        <p className="notice calm">
          Could not fetch the latest results ({shown.fetchError}), so these are the ones this machine fetched last —
          a newer run may exist.
        </p>
      )}

      {shown && (
        <SuiteRunner
          running={shown.running}
          hasLive={live !== null}
          runs={runs}
          onChanged={() => setVersion((current) => current + 1)}
        />
      )}

      {live && <LiveRun live={live} />}

      {shown && runs.length === 0 && !live && (
        <p className="meta">
          No run has been published yet. A run appears here once the suite publishes it (
          <code>qa-compass automation:publish</code> in the agent).
        </p>
      )}

      {runs.length > 0 && (
        <>
          <ul className="run-strip" aria-label="Runs, newest first">
            {runs.map((run) => (
              <li key={`${run.startedAt} ${run.baseUrl}`}>
                <RunTile run={run} selected={run === selected} onSelect={() => setPicked(run.startedAt)} />
              </li>
            ))}
          </ul>
          {selected && <RunDetail run={selected} />}
        </>
      )}
    </section>
  )
}

/** How a run went, as one word with its colour — the tile's mark and the detail's heading agree. */
function verdictOf(run: SuiteRun): { word: string; tone: string } {
  if (run.blockedBy) return { word: 'did not run', tone: 'todo' }
  if (run.counts.failed > 0) return { word: `${run.counts.failed} failed`, tone: 'failed' }
  if (run.counts.flaky > 0) return { word: `${run.counts.flaky} flaky`, tone: 'missing' }
  if (run.counts.passed === 0) return { word: 'nothing passed', tone: 'todo' }
  return { word: 'all passed', tone: 'done' }
}

function RunTile({ run, selected, onSelect }: { run: SuiteRun; selected: boolean; onSelect: () => void }) {
  const verdict = verdictOf(run)
  return (
    <button type="button" className={`run-tile ${verdict.tone}`} aria-pressed={selected} onClick={onSelect}>
      <span className="when">{shortWhen(runStart(run))}</span>
      <span className="run-env">{environmentName(run.baseUrl)}</span>
      <span className={`badge ${verdict.tone}`}>{verdict.word}</span>
      {!run.blockedBy && (
        <span className="meta">
          {run.counts.passed} of {run.counts.total} passed
        </span>
      )}
      {run.local && <span className="meta">this machine only</span>}
      {run.filtered && <span className="meta">partial</span>}
    </button>
  )
}

function CauseBadge({ cause }: { cause: FailureCause | undefined }) {
  if (cause === 'environment') return <span className="badge missing">environment</span>
  return <span className="badge">to triage</span>
}

function minutes(ms: number): string {
  const total = Math.round(ms / 1000)
  return total < 60 ? `${total} s` : `${Math.round(total / 60)} min`
}

/** The first few lines of an error, verbatim — Playwright's own words, which say the most. */
function errorExcerpt(error: string | undefined): string {
  return (error ?? '').split('\n').filter((line) => line.trim()).slice(0, 4).join('\n')
}

function RunDetail({ run }: { run: SuiteRun }) {
  const failures = run.tests.filter((test) => test.status === 'failed' || test.status === 'flaky')
  const skipped = run.blockedBy ? [] : run.tests.filter((test) => test.status === 'skipped')
  const unlinked = run.tests.filter((test) => test.cases.length === 0).length
  return (
    <div className="run-detail">
      <p className="meta">
        <a href={run.baseUrl} target="_blank" rel="noreferrer" title={run.baseUrl}>
          {environmentName(run.baseUrl)}
        </a>{' '}
        · started {runStart(run).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{' '}
        · took {minutes(run.durationMs)} · suite at <code>{run.commit}</code>
        {run.local && (
          <>
            {' '}
            · <span className="badge">not published</span> only this machine has it
          </>
        )}
        {run.filtered && (
          <>
            {' '}
            · <span className="badge">partial run</span> narrowed to some of its tests, so not the whole suite
          </>
        )}
      </p>

      {run.blockedBy ? (
        // Calm rather than amber: an amber box would swallow the amber "environment" badge inside it,
        // and the words already say that nothing was checked.
        <div className="notice calm blocked" role="status">
          <p>
            <CauseBadge cause={run.blockedBy.cause} /> <strong>Nothing was checked.</strong> “{run.blockedBy.title}” failed,
            so all {run.counts.total} checks were skipped.
          </p>
          {run.blockedBy.error && <pre className="preview">{errorExcerpt(run.blockedBy.error)}</pre>}
        </div>
      ) : (
        <div className="chips counts">
          <span className="chip">{run.counts.total} checks</span>
          <span className="chip">{run.counts.passed} passed</span>
          {run.counts.failed > 0 && <span className="chip">{run.counts.failed} failed</span>}
          {run.counts.flaky > 0 && <span className="chip">{run.counts.flaky} flaky</span>}
          {run.counts.skipped > 0 && <span className="chip">{run.counts.skipped} skipped</span>}
        </div>
      )}

      {failures.length > 0 && (
        <ul className="run-failures">
          {failures.map((test) => (
            <Failure key={test.id} test={test} />
          ))}
        </ul>
      )}

      {skipped.length > 0 && (
        <details className="run-skipped">
          <summary>
            {skipped.length} skipped <span className="meta">— a skip says nothing about the case</span>
          </summary>
          <ul>
            {skipped.map((test) => (
              <li key={test.id}>
                {test.suite} · {test.title}
                <span className="meta"> — {test.skipReason ?? 'no reason given'}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {unlinked > 0 && (
        <p className="meta">
          {unlinked} of {run.tests.length} checks name no QMetry case yet, so no case shows their result.
        </p>
      )}
    </div>
  )
}

function Failure({ test }: { test: RunCheck }) {
  return (
    <li>
      <div className="failure-head">
        <span className={`badge ${CHECK_CLASS[test.status]}`}>{test.status}</span>
        <strong>
          {test.suite} · {test.title}
        </strong>
        {test.cases.map((key) => (
          <code key={key}>{key}</code>
        ))}
        {test.status === 'failed' && <CauseBadge cause={test.cause} />}
      </div>
      {test.status === 'flaky' && <p className="meta">Failed, then passed on its retry — the first attempt's error:</p>}
      {test.error && <pre className="preview">{errorExcerpt(test.error)}</pre>}
    </li>
  )
}

/** A run going on now, on this machine — the only place the live file exists. */
function LiveRun({ live }: { live: LiveSuiteRun }) {
  const done = live.tests.length
  const failing = live.tests.filter((test) => test.status === 'failed')
  return (
    <div className="live-run" role="status">
      <p>
        <span className="badge progress">running</span> on{' '}
        <a href={live.baseUrl} target="_blank" rel="noreferrer" title={live.baseUrl}>
          {environmentName(live.baseUrl)}
        </a>{' '}
        since {shortWhen(new Date(live.startedAt))} — {done} of {live.total} done
        {failing.length > 0 && `, ${failing.length} failing so far`}
        {live.filtered && ' (partial run)'}
      </p>
      <progress max={Math.max(live.total, 1)} value={done} aria-label={`${done} of ${live.total} checks done`} />
      {failing.length > 0 && (
        <ul className="live-failing">
          {failing.map((test) => (
            <li key={test.id}>
              {test.suite} · {test.title}
              {test.cases.map((key) => (
                <code key={key}> {key}</code>
              ))}
              {test.retry === 0 && <span className="meta"> — a retry may still pass</span>}
            </li>
          ))}
        </ul>
      )}
      {failing.length === 0 && done > 0 && <p className="meta">Nothing has failed so far.</p>}
    </div>
  )
}

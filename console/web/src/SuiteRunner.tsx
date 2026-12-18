import { useState } from 'react'
import {
  runStart,
  scheduleNightly,
  shortWhen,
  startSuite,
  stopSuite,
  turnOffNightly,
  type RunInProgress,
  type SuiteRun,
  type SuiteRunner as Runner,
} from './automation.ts'
import { environmentName, PRODUCTS, type ProductEnvironment } from './environments.ts'
import { useAgentData } from './useAgentData.ts'
import './SuiteRunner.css'

const STORED_ENVIRONMENT = 'qa-pipeline:suite-environment'

/**
 * The environments a run may be started on: those of the products marked `suite` in
 * environments.ts, without the ones marked as production. The agent refuses production in code as well — this only keeps a choice
 * off the menu that could never work.
 */
function runnableEnvironments(): ProductEnvironment[] {
  return PRODUCTS.flatMap((product) => (product.suite ? product.environments : [])).filter(
    (environment) => !environment.production,
  )
}

function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return url
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/**
 * The environment this browser last started a run on, else the nightly one, else SIT — and only
 * ever one from the list: a stored value the list no longer has is dropped, not offered.
 */
function initialEnvironment(options: ProductEnvironment[], nightly: string | null): string {
  const known = new Set(options.map((option) => originOf(option.url)))
  try {
    const stored = localStorage.getItem(STORED_ENVIRONMENT)
    if (stored && known.has(stored)) return stored
  } catch {
    // Storage unavailable: fall through to the defaults.
  }
  if (nightly && known.has(originOf(nightly))) return originOf(nightly)
  const sit = options.find((option) => option.name === 'SIT')
  return originOf((sit ?? options[0])?.url ?? '')
}

const TRIGGER: Record<RunInProgress['trigger'], string> = {
  now: 'started from the console',
  nightly: 'started by the nightly schedule',
  try: 'trying one new spec from Claude Code',
  terminal: 'started from a terminal',
}

type Outcome =
  | { kind: 'idle' }
  | { kind: 'working'; what: string }
  | { kind: 'done'; text: string }
  | { kind: 'error'; text: string }

/**
 * Starting the UI suite — now, or every morning — for the suite's owner and nobody else: the agent
 * answers {isOwner: false} to anyone else, and this renders nothing for them.
 *
 * Each button is a write the agent guards. A run signs in the way the suite's setup does, its tests
 * create and delete their own data on the environment and publishes its result for everyone, so "Run now" and
 * scheduling are primary and ask first, with that in the question. The environment is a choice
 * from the page's own list, never a typed host; production is not on it, and the agent refuses it
 * anyway.
 */
export function SuiteRunner({
  running,
  hasLive,
  runs,
  onChanged,
}: {
  /** From the results block, which polls while a run goes; undefined from an agent too old to say. */
  running: RunInProgress | null | undefined
  /** The results block is already showing the run's progress, so this only adds who started it. */
  hasLive: boolean
  /** For "the last whole run there took …" in the question before a run. */
  runs: SuiteRun[]
  onChanged: () => void
}) {
  const [version, setVersion] = useState(0)
  const state = useAgentData<Runner>('/api/automation/runner', version)
  const runner = state.kind === 'loaded' && state.data.isOwner ? state.data : null
  const options = runnableEnvironments()
  const [chosen, setChosen] = useState<string | null>(null)
  const environment = chosen ?? initialEnvironment(options, runner?.nightly?.baseUrl ?? null)
  const [at, setAt] = useState<string | null>(null)
  const time = at ?? runner?.nightly?.at ?? '06:00'
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })

  if (!runner) return null
  // The results block reads more often than this one, so its answer wins when it has one.
  const now = running !== undefined ? running : runner.running
  const name = environmentName(environment)
  const working = outcome.kind === 'working'

  function choose(value: string) {
    setChosen(value)
    try {
      localStorage.setItem(STORED_ENVIRONMENT, value)
    } catch {
      // A convenience only.
    }
  }

  async function act(what: string, question: string, call: () => Promise<{ output: string }>) {
    if (!window.confirm(question)) return
    setOutcome({ kind: 'working', what })
    try {
      const { output } = await call()
      setOutcome({ kind: 'done', text: output.trim() })
    } catch (error) {
      setOutcome({ kind: 'error', text: error instanceof Error ? error.message : String(error) })
    }
    setVersion((current) => current + 1)
    onChanged()
  }

  // Only what this browser has been shown: the last whole run on the same host, if there was one.
  const last = runs.find((run) => originOf(run.baseUrl) === environment && !run.blockedBy && !run.filtered)
  const estimate = last
    ? ` The last whole run there (${shortWhen(runStart(last))}) took ${Math.max(1, Math.round(last.durationMs / 60_000))} min.`
    : ''

  return (
    <div className="suite-runner">
      {now ? (
        <div className="runner-row">
          <p className="meta">
            {hasLive ? (
              <>The run below was {TRIGGER[now.trigger]}.</>
            ) : (
              <>
                <span className="badge progress">running</span> on{' '}
                <a href={now.baseUrl} target="_blank" rel="noreferrer" title={now.baseUrl}>
                  {environmentName(now.baseUrl)}
                </a>{' '}
                since {shortWhen(new Date(now.startedAt))}, {TRIGGER[now.trigger]}
                {now.trigger === 'try'
                  ? ' — it publishes nothing, and its verdict is in that Claude Code session.'
                  : ' — no check has reported yet, or it is publishing its result.'}
              </>
            )}
            {now.trigger === 'terminal' && ' Stop it there, with Ctrl+C.'}
          </p>
          {now.trigger !== 'terminal' && (
            <button
              type="button"
              className="action"
              disabled={working}
              onClick={() =>
                act(
                  'Stopping…',
                  `Stop the run on ${environmentName(now.baseUrl)}?\n\n` +
                    'Nothing of it is published. Anything a test had created and not yet deleted stays on the environment.',
                  stopSuite,
                )
              }
            >
              Stop
            </button>
          )}
        </div>
      ) : options.length === 0 ? (
        // Said rather than drawn as an empty picker with a dead button: the list is this page's to
        // fill in, and nobody guesses that from a disabled control.
        <p className="meta">
          No environment to run on yet: list your product's environments in <code>web/src/environments.ts</code> and
          mark the product <code>suite: true</code>.
        </p>
      ) : (
        <div className="runner-row">
          <label className="folder">
            Environment
            <select value={environment} onChange={(event) => choose(event.target.value)} disabled={working}>
              {options.map((option) => (
                <option key={option.url} value={originOf(option.url)}>
                  {option.name} — {hostOf(option.url)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="action primary"
            disabled={working || !environment}
            onClick={() =>
              act(
                'Starting…',
                `Run the whole UI suite on ${name} (${hostOf(environment)}) now?\n\n` +
                  `It signs in the way the suite's setup does, and its tests create and delete their own data there.${estimate} ` +
                  'When it ends, its result is published for everyone.\n\n' +
                  'If the sign-in fails, the run reports that nothing was checked.',
                () => startSuite(environment),
              )
            }
          >
            Run now
          </button>
        </div>
      )}

      {runner.canSchedule && (
        <Nightly
          runner={runner}
          environment={environment}
          time={time}
          onTime={setAt}
          working={working}
          onSchedule={() =>
            act(
              'Scheduling…',
              `Run the whole suite on ${name} (${hostOf(environment)}) every day at ${time} (${runner.timeZone}), and publish each result?\n\n` +
                (runner.scheduler === 'cron'
                  ? 'cron on this computer starts it while the computer is awake; it does not wake it. '
                  : 'Task Scheduler on this computer starts it while you are logged on, and wakes the computer where the power plan allows. ') +
                'A morning the computer is off is skipped, not caught up later.',
              () => scheduleNightly(environment, time),
            )
          }
          onOff={() => act('Turning off…', 'Turn off the nightly run on this computer?', turnOffNightly)}
        />
      )}

      {outcome.kind === 'working' && (
        <p className="meta" role="status">
          {outcome.what}
        </p>
      )}
      {outcome.kind === 'done' && outcome.text && <pre className="preview">{outcome.text}</pre>}
      {outcome.kind === 'error' && (
        <p className="notice" role="alert">
          {outcome.text}
        </p>
      )}
      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
    </div>
  )
}

const TASK_OUTCOME: Record<'ok' | 'failed' | 'running', { word: string; tone: string }> = {
  ok: { word: 'finished', tone: 'done' },
  failed: { word: 'did not finish', tone: 'failed' },
  running: { word: 'running', tone: 'progress' },
}

function schedulerName(scheduler: 'task-scheduler' | 'cron' | null): string {
  return scheduler === 'cron' ? 'the crontab' : 'Task Scheduler'
}

/** The nightly run as the computer's scheduler itself reports it, and the one form that changes it. */
function Nightly({
  runner,
  environment,
  time,
  onTime,
  working,
  onSchedule,
  onOff,
}: {
  runner: Extract<Runner, { isOwner: true }>
  environment: string
  time: string
  onTime: (value: string) => void
  working: boolean
  onSchedule: () => void
  onOff: () => void
}) {
  const nightly = runner.nightly
  const task = nightly?.task ?? null
  const same = nightly !== null && task !== null && originOf(nightly.baseUrl) === environment && nightly.at === time
  return (
    <div className="nightly">
      {!nightly && <p className="meta">No nightly run is scheduled on this computer.</p>}
      {nightly && (
        <p className="meta">
          Nightly: every day at <strong>{nightly.at}</strong> ({runner.timeZone}) on{' '}
          <a href={nightly.baseUrl} target="_blank" rel="noreferrer" title={nightly.baseUrl}>
            {environmentName(nightly.baseUrl)}
          </a>
          {task?.nextRun && <> · next {shortWhen(new Date(task.nextRun))}</>}
          {task && task.outcome !== 'never' && task.lastRun && (
            <>
              {' '}
              · last {shortWhen(new Date(task.lastRun))}{' '}
              <span className={`badge ${TASK_OUTCOME[task.outcome].tone}`}>{TASK_OUTCOME[task.outcome].word}</span>
            </>
          )}
          {task?.outcome === 'never' && ' · has not run yet'}
          {task && task.state !== 'Ready' && task.state !== 'Running' && (
            <>
              {' '}
              · <span className="badge">{task.state}</span> in {schedulerName(runner.scheduler)}
            </>
          )}
        </p>
      )}
      {nightly && !task && (
        <p className="notice">
          The settings are saved, but {schedulerName(runner.scheduler)} has no such entry any more — it was removed outside this page.
          Schedule it again to bring it back.
        </p>
      )}
      <div className="runner-row">
        <label className="folder">
          At
          <input
            type="time"
            value={time}
            onChange={(event) => event.target.value && onTime(event.target.value)}
            disabled={working}
          />
        </label>
        <button type="button" className="action primary" disabled={working || same} onClick={onSchedule}>
          {nightly && task
            ? same
              ? 'Scheduled'
              : `Move it to ${environmentName(environment)} at ${time}`
            : `Schedule daily on ${environmentName(environment)} at ${time}`}
        </button>
        {nightly && (
          <button type="button" className="action" disabled={working} onClick={onOff}>
            Turn off
          </button>
        )}
      </div>
    </div>
  )
}

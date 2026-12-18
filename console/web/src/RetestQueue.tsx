import { KeyPreview } from './KeyPreview.tsx'
import { RESULT_CLASS } from './runResults.ts'
import type { RetestEntry, RunCycle } from './testRuns.ts'
import { StatusBadge } from './StatusBadge.tsx'
import './RetestQueue.css'

/**
 * Bugs Jira calls finished whose case is still red where the bug was found.
 *
 * Before this the only way to see it was to read Jira and QMetry side by side, which is how a
 * fixed bug sits unverified for a sprint, or a cancelled one leaves a failing case nobody owns.
 * The agent pairs them (`retestQueue`); this lists them and decides nothing: a Pass in another
 * cycle is shown beside the entry because it may be the retest — or may be older than the bug,
 * which QMetry gives no dates to rule out. Only "fails in every cycle it is in" is said in words,
 * because that one is a plain fact about the list beside it.
 */
export function RetestQueue({
  entries,
  cycles,
  site,
}: {
  entries: RetestEntry[]
  cycles: RunCycle[]
  site: string
}) {
  if (entries.length === 0) return null
  const cycleUrl = new Map(cycles.map((cycle) => [cycle.key, cycle.url]))
  // The ones with no Pass anywhere first: nothing in the data even suggests they were retested.
  const ordered = [...entries].sort(
    (a, b) => Number(passedElsewhere(a)) - Number(passedElsewhere(b)) || a.testCaseKey.localeCompare(b.testCaseKey),
  )

  return (
    <section className="retest" aria-labelledby="retest-title">
      <h3 id="retest-title">
        Bug closed, case still failing <span className="badge failed">{entries.length}</span>
      </h3>
      <p className="meta">
        Jira calls these bugs done, and the case still has the result it had when the bug was linked. A Pass in
        another cycle may be the retest, or may be from before the bug — QMetry gives no dates to tell.
      </p>
      <ul>
        {ordered.map((entry) => (
          <li key={`${entry.bug}:${entry.testCaseKey}:${entry.cycle}`}>
            <span className="retest-case">{entry.testCaseKey}</span>
            <span className="retest-where">
              <span className={`badge ${RESULT_CLASS[entry.result] ?? ''}`.trim()}>{entry.result}</span> in{' '}
              <CycleLink cycle={entry.cycle} url={cycleUrl.get(entry.cycle) ?? null} />
              {!passedElsewhere(entry) && entry.elsewhere.length > 0 && (
                <span className="meta"> · fails in every cycle it is in</span>
              )}
            </span>
            <span className="retest-bug">
              <KeyPreview issueKey={entry.bug}>
                <a href={`${site}/browse/${entry.bug}`} target="_blank" rel="noreferrer">
                  {entry.bug}
                </a>
              </KeyPreview>{' '}
              <StatusBadge status={entry.bugStatus ?? 'done'} category="done" />
            </span>
            {entry.elsewhere.length > 0 && (
              <span className="retest-elsewhere">
                <span className="meta">elsewhere:</span>
                {entry.elsewhere.map((other) => (
                  <span key={other.cycle} className={`badge ${RESULT_CLASS[other.result] ?? ''}`.trim()}>
                    {other.cycle} {other.result}
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function passedElsewhere(entry: RetestEntry): boolean {
  return entry.elsewhere.some((other) => other.result === 'Pass')
}

function CycleLink({ cycle, url }: { cycle: string; url: string | null }) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer">
      {cycle}
    </a>
  ) : (
    <>{cycle}</>
  )
}

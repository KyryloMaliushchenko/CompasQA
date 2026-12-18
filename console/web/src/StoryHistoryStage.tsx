import { Fragment, useEffect, useRef, useState } from 'react'
import { Stage } from './Stage.tsx'
import { newSince, type HistoryEvent, type StoryHistory } from './storyHistory.ts'
import type { AgentData } from './useAgentData.ts'
import './StoryHistoryStage.css'

const FIRST = 8
const FIELD = { summary: 'the summary', description: 'the description', acceptanceCriteria: 'the acceptance criteria' }
const PLANNED = { fixVersion: 'release', sprint: 'sprint' }
const GLYPH: Record<HistoryEvent['kind'], string> = {
  created: '+',
  status: '→',
  assignee: '@',
  edited: '✎',
  planned: '◷',
  comment: '❝',
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })

function ago(at: string): string {
  const minutes = Math.round((Date.parse(at) - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  const days = Math.round(hours / 24)
  if (Math.abs(days) < 45) return relative.format(days, 'day')
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function exact(at: string): string {
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/**
 * The story's life in Jira, newest first, with what happened since the viewer last had it open
 * marked — the answer to "what did I miss" that otherwise means reading Jira's History tab, which
 * lists every rank change and watcher.
 *
 * Only Jira: QMetry gives no execution dates per case, so runs are not on it, and the stage says
 * so rather than implying a story with no runs listed was never run. "New" is relative to this
 * browser's last visit (`lastVisit`); a first visit marks nothing, because nothing can be new to
 * someone who has not looked before.
 */
export function StoryHistoryStage({ state, since }: { state: AgentData<StoryHistory>; since: string | null }) {
  const [all, setAll] = useState(false)
  const history = state.kind === 'loaded' ? state.data : null
  const fresh = newSince(history, since)
  const details = useRef<HTMLDetailsElement>(null)

  // Arriving at #stage-history — the header's "new since your last visit" link, or a link to it —
  // means the timeline is what was asked for, so it opens. Left uncontrolled otherwise: a fold
  // the viewer opened stays open while the data under it changes.
  const loaded = history !== null
  useEffect(() => {
    if (!loaded) return
    const open = () => {
      if (window.location.hash === '#stage-history') details.current?.setAttribute('open', '')
    }
    open()
    window.addEventListener('hashchange', open)
    return () => window.removeEventListener('hashchange', open)
  }, [loaded])

  return (
    <Stage
      id="stage-history"
      title="History"
      chips={
        <>
          {state.kind === 'loading' && <span className="chip">reading Jira…</span>}
          {history && <span className="chip">{history.events.length} events in Jira</span>}
          {fresh > 0 && <span className="badge progress">{fresh} new since your last visit</span>}
        </>
      }
    >
      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {history && (
        // Folded like the stage's other blocks: the heading already says how much there is and how
        // much of it is new, and the timeline is long on a story that has lived a while. The
        // header's "new since your last visit" link opens it (`#stage-history`).
        <details ref={details} className="picker history-details">
          <summary>
            Timeline <span className="meta">newest first</span>
          </summary>
          <ol className="history">
            {visible(history.events, fresh, all).map((event, index, shown) => {
              const isNew = since !== null && Date.parse(event.at) > Date.parse(since)
              const divider = since !== null && !isNew && (index === 0 || Date.parse(shown[index - 1]!.at) > Date.parse(since))
              return (
                <Fragment key={`${event.at}:${event.kind}:${index}`}>
                  {divider && fresh > 0 && <li className="history-divider">Your last visit · {exact(since)}</li>}
                  <li className={`history-event ${event.kind}${isNew ? ' is-new' : ''}`}>
                    <span className="history-glyph" aria-hidden="true">
                      {GLYPH[event.kind]}
                    </span>
                    <span className="history-text">
                      {isNew && <span className="badge progress">new</span>} <Describe event={event} />
                    </span>
                    <time dateTime={event.at} title={exact(event.at)}>
                      {ago(event.at)}
                    </time>
                  </li>
                </Fragment>
              )
            })}
          </ol>
          {!all && history.events.length > Math.max(FIRST, fresh) && (
            <button type="button" className="action" onClick={() => setAll(true)}>
              Show all {history.events.length} events
            </button>
          )}
          <p className="meta">From Jira's history and comments. Test runs are not on it: QMetry gives no dates per case.</p>
        </details>
      )}
    </Stage>
  )
}

// Everything new, and at least the first few — a long absence should not hide what happened.
function visible(events: HistoryEvent[], fresh: number, all: boolean): HistoryEvent[] {
  return all ? events : events.slice(0, Math.max(FIRST, fresh + 2))
}

function Describe({ event }: { event: HistoryEvent }) {
  const who = <strong>{event.by ?? 'Someone'}</strong>
  switch (event.kind) {
    case 'created':
      return <>{who} created the story</>
    case 'status':
      return (
        <>
          {/* Neutral badges: the changelog gives the names, not Jira's category, and a colour
              guessed from a name is what the page never does. */}
          {who} moved it from <span className="badge">{event.from ?? 'nothing'}</span> to{' '}
          <span className="badge">{event.to ?? 'nothing'}</span>
        </>
      )
    case 'assignee':
      return event.to ? (
        <>
          {who} assigned it to <strong>{event.to}</strong>
        </>
      ) : (
        <>{who} unassigned it</>
      )
    case 'edited':
      return (
        <>
          {who} edited {FIELD[event.field]}
          {event.edits > 1 && <span className="meta"> ({event.edits} saves)</span>}
        </>
      )
    case 'planned':
      return (
        <>
          {who}
          {event.added.length > 0 && (
            <>
              {' '}
              put it in the {PLANNED[event.field]} <strong>{event.added.join(', ')}</strong>
            </>
          )}
          {event.added.length > 0 && event.removed.length > 0 && ' and'}
          {event.removed.length > 0 && (
            <>
              {' '}
              took it out of <strong>{event.removed.join(', ')}</strong>
            </>
          )}
        </>
      )
    case 'comment':
      return (
        <>
          {who} commented: <q>{event.text}</q>
        </>
      )
  }
}

import { useEffect, useEffectEvent, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { StatusBadge } from './StatusBadge.tsx'
import './KeyPreview.css'

// The part of jira:issue a preview shows.
interface PreviewIssue {
  key: string
  summary: string
  status: string
  statusCategory: string | null
  issueType: string
  priority: string | null
  parent: { key: string; summary: string } | null
}

// One read per key for as long as the page is open: hovering the same bug twice must not start the
// agent twice. A failed read is remembered too, as null — asking again would fail the same way.
const reads = new Map<string, Promise<PreviewIssue | null>>()

function read(key: string): Promise<PreviewIssue | null> {
  let pending = reads.get(key)
  if (!pending) {
    pending = fetch(`/api/issue/${encodeURIComponent(key)}`)
      .then((response) => (response.ok ? (response.json() as Promise<PreviewIssue>) : null))
      .catch(() => null)
    reads.set(key, pending)
  }
  return pending
}

// Long enough that moving the pointer across a list opens nothing; short enough to feel like an
// answer to resting on a key.
const DELAY_MS = 450
const WIDTH = 330

/**
 * What a Jira key is, without leaving the page: hover or focus a bug, a sub-task or a story in a
 * list of choices, and its type, status, summary and parent appear beside it.
 *
 * Keyboard first-class: focus shows it as hover does, Escape and scrolling hide it, and the key is
 * described by it (`aria-describedby`) while it is open. It reads Jira through the same route as
 * the card — nothing here can write — and the key keeps its own link, so a click still goes where
 * it went.
 */
export function KeyPreview({ issueKey, children }: { issueKey: string; children: ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null)
  const timer = useRef<number | undefined>(undefined)
  const [at, setAt] = useState<DOMRect | null>(null)
  const [issue, setIssue] = useState<PreviewIssue | null | undefined>(undefined)
  const id = useId()

  function show() {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (!anchor.current) return
      setAt(anchor.current.getBoundingClientRect())
      void read(issueKey).then(setIssue)
    }, DELAY_MS)
  }
  function hide() {
    window.clearTimeout(timer.current)
    setAt(null)
  }

  const onAway = useEffectEvent((event: Event) => {
    if (event instanceof KeyboardEvent && event.key !== 'Escape') return
    hide()
  })
  useEffect(() => {
    if (!at) return
    window.addEventListener('keydown', onAway)
    window.addEventListener('scroll', onAway, true)
    return () => {
      window.removeEventListener('keydown', onAway)
      window.removeEventListener('scroll', onAway, true)
    }
  }, [at])
  useEffect(() => () => window.clearTimeout(timer.current), [])

  return (
    <span
      ref={anchor}
      className="key-preview-anchor"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={at ? id : undefined}
    >
      {children}
      {at &&
        createPortal(
          <div id={id} role="tooltip" className="key-preview" style={placement(at)}>
            {issue === undefined && <p className="meta">Reading {issueKey} from Jira…</p>}
            {issue === null && <p className="meta">{issueKey} could not be read — missing, or Jira is not letting you see it.</p>}
            {issue && (
              <>
                <p className="key-preview-head">
                  <strong>{issue.key}</strong> <span className="meta">{issue.issueType}</span>{' '}
                  <StatusBadge status={issue.status} category={issue.statusCategory} />
                </p>
                <p className="key-preview-summary">{issue.summary}</p>
                {issue.parent && (
                  <p className="meta">
                    in {issue.parent.key} · {issue.parent.summary}
                  </p>
                )}
                {issue.priority && <p className="meta">Priority: {issue.priority}</p>}
              </>
            )}
          </div>,
          // Inside <main> rather than <body>: it is fixed to the viewport either way, and out
          // there it was content outside every landmark.
          document.querySelector('main') ?? document.body,
        )}
    </span>
  )
}

// Below the key when there is room, above it when there is not, and never past either edge.
function placement(rect: DOMRect): CSSProperties {
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8))
  const below = window.innerHeight - rect.bottom > 190
  return below
    ? { left, top: rect.bottom + 6, width: WIDTH }
    : { left, bottom: window.innerHeight - rect.top + 6, width: WIDTH }
}

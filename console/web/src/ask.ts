import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { fetchRun, POLL_MS, type ClaudeRun } from './claudeRun.ts'
import { askToNotify } from './tabStatus.ts'

/**
 * The state behind "Ask about this story" — one thread per story, held where the whole page can
 * reach it.
 *
 * It lives in App rather than in the card because three places open the same panel: the card's
 * header, the bar that replaces it once it scrolls away, and the command palette. A thread owned
 * by the card would be invisible to the last of those, and a second copy of it would be a second
 * answer to the same question.
 *
 * What is *kept* lives on the server (`server/src/askRun.ts`): the turns and the CLI session a
 * follow-up resumes. This holds only what a browser should — whether the panel is open, what is
 * half-typed in it, and whether an answer arrived while nobody was looking.
 */

export interface AskTurn {
  question: string
  /** What Claude answered. Null while the run is going, and on one that failed or was stopped. */
  answer: string | null
  error: string | null
  at: string
}

export interface AskThread {
  issueKey: string
  /** The CLI session a follow-up continues — and what the hand-off to the terminal carries. */
  sessionId: string | null
  turns: AskTurn[]
}

export interface Ask {
  storyKey: string
  open: boolean
  /** An answer finished while the panel was closed. Cleared by opening it, never by time. */
  unseen: boolean
  thread: AskThread | null
  /** This panel's run while it is this panel's — the server has one run at a time for everything. */
  run: ClaudeRun | null
  asking: boolean
  error: string | null
  draft: string
  setDraft: (text: string) => void
  /** Opens the panel, optionally with a question already written in it. */
  show: (question?: string) => void
  hide: () => void
  ask: (question: string) => Promise<void>
}

const AskContext = createContext<Ask | null>(null)

/** Null when no story is open — every caller is on the card, so that is "nothing to ask about". */
export function useAsk(): Ask | null {
  return useContext(AskContext)
}

export const AskProvider = AskContext.Provider

async function fetchThread(storyKey: string): Promise<AskThread> {
  const response = await fetch(`/api/issue/${encodeURIComponent(storyKey)}/ask`)
  return (await response.json()) as AskThread
}

/** One question, however it was pasted: the server collapses it the same way before it runs. */
export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

export function useAskState(storyKey: string): Ask {
  const [open, setOpen] = useState(false)
  const [unseen, setUnseen] = useState(false)
  const [thread, setThread] = useState<AskThread | null>(null)
  const [draft, setDraft] = useState('')
  const [run, setRun] = useState<ClaudeRun | null>(null)
  // Which run is this panel's: the server has one at a time, and another page may own it.
  const [startedAt, setStartedAt] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  // What was focused when the panel opened, so closing it puts the focus back where it was.
  const opener = useRef<HTMLElement | null>(null)
  // Read at the moment a run ends, which is not a moment this hook re-runs its effects for.
  const openNow = useRef(open)
  useEffect(() => {
    openNow.current = open
  }, [open])

  // A different story is a different thread, and nothing of the old one carries over. Done while
  // rendering rather than in an effect: an effect would paint the previous story's thread first.
  const [shownFor, setShownFor] = useState(storyKey)
  if (shownFor !== storyKey) {
    setShownFor(storyKey)
    setOpen(false)
    setUnseen(false)
    setThread(null)
    setDraft('')
    setRun(null)
    setStartedAt(null)
    setError(null)
  }

  useEffect(() => {
    if (!storyKey) return
    let live = true
    fetchThread(storyKey).then(
      (next) => {
        if (live) setThread(next)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [storyKey])

  const mine = run !== null && startedAt !== null && run.startedAt === startedAt
  const asking = mine && run.state === 'running'

  useEffect(() => {
    if (!asking) return
    const timer = setInterval(() => {
      fetchRun().then((next) => next && setRun(next), () => undefined)
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [asking])

  // The answer is recorded by the server as the run ends, so the thread is re-read rather than
  // patched from the run — the same rule the sub-tasks list follows after it creates one.
  useEffect(() => {
    if (!mine || asking || !storyKey) return
    let live = true
    fetchThread(storyKey).then(
      (next) => {
        if (live) setThread(next)
      },
      () => undefined,
    )
    if (!openNow.current) setUnseen(true)
    return () => {
      live = false
    }
  }, [mine, asking, storyKey])

  // Stable, because the command palette keeps its item list by identity and a new function on
  // every render would rebuild that list on every keystroke of the whole page.
  const show = useCallback((question?: string) => {
    if (!openNow.current) opener.current = document.activeElement as HTMLElement | null
    if (question !== undefined) setDraft(question)
    setUnseen(false)
    setOpen(true)
  }, [])

  const hide = useCallback(() => {
    setOpen(false)
    opener.current?.focus()
    opener.current = null
  }, [])

  async function ask(question: string) {
    const text = oneLine(question)
    if (!text || asking) return
    // From the click that starts a run — the one moment asking for notifications makes sense.
    askToNotify()
    setError(null)
    setDraft('')
    // Shown before the server has answered, so the thread does not sit empty while it starts.
    setThread((before) => ({
      issueKey: storyKey,
      sessionId: before?.sessionId ?? null,
      turns: [...(before?.turns ?? []), { question: text, answer: null, error: null, at: new Date().toISOString() }],
    }))
    try {
      const response = await fetch(`/api/issue/${encodeURIComponent(storyKey)}/ask`, {
        method: 'POST',
        headers: { 'X-QA-Pipeline': 'run', 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: text }),
      })
      const body = (await response.json()) as ClaudeRun & { error?: string }
      if (response.ok) {
        setStartedAt(body.startedAt)
        setRun(body)
        return
      }
      setError(body.error ?? 'It could not be asked.')
    } catch {
      setError('The server is not reachable.')
    }
    // Nothing was asked, so the question goes back where it was typed rather than hanging in the
    // thread as something nobody answered.
    setThread((before) => (before ? { ...before, turns: before.turns.slice(0, -1) } : before))
    setDraft(text)
  }

  return { storyKey, open, unseen, thread, run: mine ? run : null, asking, error, draft, setDraft, show, hide, ask }
}

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useAsk, type AskTurn } from './ask.ts'
import type { ClaudeRun } from './claudeRun.ts'
import { CopyCommand } from './CopyCommand.tsx'
import { RunCockpit } from './RunCockpit.tsx'
import { openClaudeCommand, useSetup } from './setup.ts'
import './AskPanel.css'

/**
 * Where a tester asks about the story in front of them, and reads the answer beside it.
 *
 * A drawer rather than a dialog, and deliberately **not** modal: the question is almost always
 * about a row that is still on the card, and a panel that greys out what you are asking about
 * answers the wrong need. So the card stays readable and clickable, and only Escape, the ✕ and
 * the launcher close it.
 *
 * What it shows is an answer from Claude, and it says so. It is never a chip and never a badge —
 * those are a fact the page counted and a status from Jira or QMetry. Reading it as either would
 * undo the thing this page is careful about everywhere else.
 */

/** Openings for an empty thread. They fill the box; nothing is spent until Ask is pressed. */
const EXAMPLES = [
  'Where do I start testing this story?',
  'What should I check before I report this run?',
  'Is anything here likely to be a regression rather than a new bug?',
]

export function AskPanel() {
  const ask = useAsk()
  const setup = useSetup()
  const field = useRef<HTMLTextAreaElement>(null)
  const turns = useRef<HTMLDivElement>(null)
  const open = ask?.open ?? false

  // Escape closes it, like every other layer on this page. On the panel itself it would miss the
  // card, which stays focusable precisely because this is not modal.
  useEffect(() => {
    if (!open || !ask) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') ask.hide()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [open, ask])

  useEffect(() => {
    if (open) field.current?.focus()
  }, [open])

  // A new question, or an answer under it, belongs in view without being scrolled to by hand.
  useEffect(() => {
    turns.current?.scrollTo({ top: turns.current.scrollHeight, behavior: 'smooth' })
  }, [ask?.thread?.turns.length, ask?.asking])

  if (!ask || !open) return null
  const unavailable = setup?.claudeProblem ?? null
  const list = ask.thread?.turns ?? []
  const handOff = ask.thread?.sessionId && setup ? `${openClaudeCommand(setup)} --resume ${ask.thread.sessionId}` : null

  return createPortal(
    <aside className="ask-panel" aria-label={`Ask about ${ask.storyKey}`}>
      <header className="ask-head">
        <p className="ask-title">
          Ask about <strong>{ask.storyKey}</strong>
        </p>
        <button type="button" className="ask-close" onClick={ask.hide} aria-label="Close this panel">
          ✕
        </button>
      </header>

      {/* Said once, at the top, because every answer below it is covered by it. */}
      <p className="meta ask-what">
        Claude reads the story, its test cases, its cycles and the saved analysis. It cannot write
        anything — what comes back is its reading of them, not a fact this page counted.
      </p>

      <div className="ask-turns" ref={turns}>
        {list.length === 0 && (
          <div className="ask-examples">
            <p className="meta">Nothing asked about this story yet. For example:</p>
            {EXAMPLES.map((example) => (
              <button key={example} type="button" className="action ghost" onClick={() => ask.setDraft(example)}>
                {example}
              </button>
            ))}
          </div>
        )}
        {list.map((turn, index) => (
          <Turn
            key={`${turn.at}-${index}`}
            turn={turn}
            // The cockpit belongs to the question being answered, which is always the last one.
            run={index === list.length - 1 ? ask.run : null}
          />
        ))}
      </div>

      <form
        className="ask-form"
        onSubmit={(event) => {
          event.preventDefault()
          void ask.ask(ask.draft)
        }}
      >
        <label className="folder ask-field">
          Your question
          <textarea
            ref={field}
            rows={2}
            value={ask.draft}
            onChange={(event) => ask.setDraft(event.target.value)}
            // Enter asks, because that is what a person presses after typing a question. The
            // server collapses whitespace anyway, so a newline would only look like one.
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                void ask.ask(ask.draft)
              }
            }}
            placeholder={`What do I do about the failures in ${ask.storyKey}?`}
          />
        </label>
        <div className="ask-actions">
          <button
            type="submit"
            className="action primary"
            disabled={ask.asking || ask.draft.trim() === '' || Boolean(unavailable)}
            title={unavailable ?? 'About a minute of your Claude limits'}
          >
            {ask.asking ? 'Asking…' : 'Ask'}
          </button>
          {/* Filled, because it spends the viewer's limits — the same level as Run analysis. The
              price is written beside it rather than behind a confirmation: a question takes about
              a minute and gets asked several times in a row, and a dialog on every one of them is
              a dialog people learn to click through. */}
          <span className="meta">
            {ask.asking ? 'One at a time, like every Claude Code run here.' : 'About a minute of your Claude limits.'}
          </span>
        </div>
        {ask.error && (
          <p className="meta" role="alert">
            {ask.error}
          </p>
        )}
        {unavailable && (
          <p className="meta" role="alert">
            {unavailable}
          </p>
        )}
      </form>

      {handOff && (
        <footer className="ask-handoff">
          <p className="meta">
            <strong>Needs something written?</strong> Carry this same conversation into Claude Code,
            where it can ask you before each write.
          </p>
          <CopyCommand command={handOff} />
        </footer>
      )}
    </aside>,
    document.body,
  )
}

function Turn({ turn, run }: { turn: AskTurn; run: ClaudeRun | null }) {
  return (
    <article className="ask-turn">
      <p className="ask-q">{turn.question}</p>
      {turn.answer && <Answer text={turn.answer} />}
      {run && <RunCockpit run={run} />}
      {turn.error && (
        <p className="meta ask-failed" role="alert">
          {turn.error}
        </p>
      )}
      {!turn.answer && !turn.error && !run && (
        <p className="meta">It was stopped before it answered.</p>
      )}
    </article>
  )
}

/**
 * Claude answers in Markdown, so rendering the text raw puts `**PROJ-5001**` on the screen with
 * its asterisks — which is how a careful answer comes to look broken.
 *
 * This is deliberately the smallest thing that fixes that, and not a Markdown parser: paragraphs,
 * bullet and numbered lists, a heading line, and **bold** and `code` inside a sentence. That is
 * what the prompt asks for and what the answers use. Anything beyond it — tables, links, nested
 * lists, fenced blocks — would be a parser, a dependency and a surface, for prose that is meant
 * to be read in a column and acted on. Nothing is set as HTML: these are elements built from
 * text, so there is nothing to inject.
 */
function Answer({ text }: { text: string }) {
  return (
    <div className="ask-a">
      {text
        .trim()
        .split(/\n{2,}/)
        .map((block, index) => (
          <Block key={index} text={block} />
        ))}
    </div>
  )
}

function Block({ text }: { text: string }) {
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  const bulleted = lines.length > 0 && lines.every((line) => /^\s*[-*]\s+/.test(line))
  const numbered = lines.length > 0 && lines.every((line) => /^\s*\d+[.)]\s+/.test(line))
  if (bulleted || numbered) {
    const items = lines.map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, ''))
    const list = items.map((item, index) => (
      <li key={index}>
        <Inline text={item} />
      </li>
    ))
    return numbered ? <ol>{list}</ol> : <ul>{list}</ul>
  }
  const heading = /^#{1,6}\s+(.*)$/.exec(text)
  if (heading) {
    return (
      <p className="ask-heading">
        <Inline text={heading[1] ?? ''} />
      </p>
    )
  }
  return (
    <p>
      <Inline text={text} />
    </p>
  )
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return <strong key={index}>{part.slice(2, -2)}</strong>
        }
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
          return <code key={index}>{part.slice(1, -1)}</code>
        }
        return part
      })}
    </>
  )
}

/**
 * The way in, in the card's header and again in the bar that replaces it once that has scrolled
 * away. Quiet: opening it spends nothing, so it is an outlined button like "Open report".
 *
 * It marks itself only when an answer finished while the panel was closed — the same rule the
 * tab title follows, and for the same reason. A button that glows on every load is a button
 * people stop seeing.
 */
export function AskLauncher({ compact = false }: { compact?: boolean }) {
  const ask = useAsk()
  if (!ask) return null
  return (
    <button
      type="button"
      className={`action ask-launch${ask.unseen ? ' unseen' : ''}`}
      aria-expanded={ask.open}
      onClick={() => (ask.open ? ask.hide() : ask.show())}
      title={ask.unseen ? 'An answer arrived while this was closed' : `Ask Claude about ${ask.storyKey}`}
    >
      {compact ? 'Ask' : 'Ask about this story'}
      {/* The dot is the colour; the words are what a screen reader gets. Neither alone. */}
      {ask.unseen && (
        <>
          <span className="ask-dot" aria-hidden="true" />
          <span className="read-out">an answer is waiting</span>
        </>
      )}
    </button>
  )
}

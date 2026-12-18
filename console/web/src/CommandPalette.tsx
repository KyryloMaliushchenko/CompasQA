import { useEffect, useEffectEvent, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useAsk } from './ask.ts'
import { PRODUCTS } from './environments.ts'
import { parseLookup, storyUrl } from './lookup.ts'
import type { RecentStory } from './recent.ts'
import './CommandPalette.css'

/**
 * Ctrl+K: everything this page can take you to, by typing.
 *
 * It holds the three cheapest levels of action and nothing else — open, jump, copy. A command
 * palette is built to be fast and to be used without reading, which is exactly the wrong place for
 * a button that writes to Jira or spends Claude limits: those stay on the card, where the
 * confirmation and the cost are in front of you. So nothing below creates, comments or runs.
 */
interface PaletteItem {
  id: string
  label: string
  detail?: string
  /** What happens, in a word — the same distinction the page's buttons make with their outline. */
  does: 'open' | 'jump' | 'copy' | 'new tab'
  run: () => void | Promise<void>
}

const STAGES = [
  { id: 'stage-analysis', label: 'Analysis' },
  { id: 'stage-subtasks', label: 'QA sub-tasks' },
  { id: 'stage-cases', label: 'Test cases' },
  { id: 'stage-runs', label: 'Test runs' },
]

const MAX_ITEMS = 12

export function CommandPalette({
  story,
  recent,
  mine,
  onLookup,
}: {
  /** The story on screen, with its Jira site — what the jump and copy items are about. */
  story: { key: string; summary: string; site: string } | null
  recent: RecentStory[]
  /** The viewer's open QA stories, as the rail last read them. */
  mine: RecentStory[]
  /** Opens whatever a typed or pasted text points at — the same path as the search box. */
  onLookup: (text: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [flash, setFlash] = useState<string | null>(null)
  const listId = useId()

  function show() {
    setQuery('')
    setActive(0)
    setFlash(null)
    setOpen(true)
  }

  // showModal rather than a styled div: it traps focus, puts everything behind it out of reach of
  // a screen reader and closes on Escape — three things a hand-made overlay forgets one of.
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) {
      element.showModal()
      input.current?.focus()
    } else if (!open && element.open) {
      element.close()
    }
  }, [open])

  const onKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      if (open) setOpen(false)
      else show()
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Opening the panel costs nothing, which is why it may be here at all; the question inside it
  // spends, and that button stays on the panel with its price beside it.
  const ask = useAsk()
  const onAsk = ask ? ask.show : null
  const items = useMemo(
    () => buildItems({ query, story, recent, mine, onLookup, onAsk }),
    [query, story, recent, mine, onLookup, onAsk],
  )
  const selected = Math.min(active, Math.max(items.length - 1, 0))

  async function choose(item: PaletteItem) {
    await item.run()
    if (item.does === 'copy') {
      // A copy changes nothing on screen, so it says so before the palette goes away.
      setFlash('Copied')
      setTimeout(() => setOpen(false), 600)
    } else {
      setOpen(false)
    }
  }

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActive((selected + 1) % Math.max(items.length, 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((selected - 1 + items.length) % Math.max(items.length, 1))
    } else if (event.key === 'Enter' && items[selected]) {
      event.preventDefault()
      void choose(items[selected])
    }
  }

  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  return (
    <>
      <button type="button" className="palette-open" onClick={show} aria-keyshortcuts="Control+K Meta+K">
        Jump to… <kbd>{mac ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <dialog
        ref={dialog}
        className="dialog palette"
        aria-label="Jump to"
        onClose={() => setOpen(false)}
        // A click on the backdrop lands on the dialog itself; a click inside lands on its content.
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}
      >
        {open && (
          <div className="palette-body">
            <input
              ref={input}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={items[selected] ? `${listId}-${items[selected].id}` : undefined}
              aria-label="Story key, link or command"
              placeholder="A key, a Jira or cycle link, or what you want to do…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setActive(0)
              }}
              onKeyDown={onInputKey}
              autoComplete="off"
              spellCheck={false}
            />
            <ul id={listId} role="listbox" aria-label="Results">
              {items.map((item, index) => (
                <li
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  role="option"
                  aria-selected={index === selected}
                  onMouseMove={() => setActive(index)}
                  onClick={() => void choose(item)}
                >
                  <span className="palette-label">{item.label}</span>
                  {item.detail && <span className="palette-detail">{item.detail}</span>}
                  <span className={`palette-does ${item.does === 'copy' ? 'ghost' : ''}`.trim()}>{item.does}</span>
                </li>
              ))}
              {items.length === 0 && <li className="palette-empty">Nothing matches. A story key or a Jira link opens it.</li>}
            </ul>
            <p className="palette-foot meta" role="status">
              {flash ?? (
                <>
                  <kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to go, <kbd>Esc</kbd> to close, <kbd>?</kbd> for every shortcut. Nothing here
                  writes to Jira or QMetry.
                </>
              )}
            </p>
          </div>
        )}
      </dialog>
    </>
  )
}

function buildItems({
  query,
  story,
  recent,
  mine,
  onLookup,
  onAsk,
}: {
  query: string
  story: { key: string; summary: string; site: string } | null
  recent: RecentStory[]
  mine: RecentStory[]
  onLookup: (text: string) => void
  /** Opens the question panel. Null when no story is open — there is nothing to ask about. */
  onAsk: (() => void) | null
}): PaletteItem[] {
  const items: PaletteItem[] = []

  // What the text itself names comes first: a pasted link is the most specific thing typed.
  const lookup = parseLookup(query)
  if (lookup.kind === 'story' && lookup.key !== story?.key) {
    items.push({ id: `lookup-${lookup.key}`, label: `Open ${lookup.key}`, does: 'open', run: () => onLookup(query) })
  } else if (lookup.kind === 'stories') {
    items.push({
      id: 'lookup-many',
      label: `Choose from ${lookup.keys.length} stories`,
      detail: lookup.keys.slice(0, 4).join(', ') + (lookup.keys.length > 4 ? '…' : ''),
      does: 'open',
      run: () => onLookup(query),
    })
  } else if (lookup.kind === 'cycle') {
    items.push({
      id: `lookup-${lookup.key}`,
      label: `Find the stories of ${lookup.key}`,
      detail: 'reads the cycle from QMetry',
      does: 'open',
      run: () => onLookup(query),
    })
  } else if (lookup.kind === 'unsupported') {
    // Not an action, but the answer to what was pasted — the pane says why it cannot be opened.
    items.push({ id: 'lookup-unsupported', label: lookup.reason, does: 'open', run: () => onLookup(query) })
  }

  if (story) {
    for (const stage of STAGES) {
      items.push({
        id: `jump-${stage.id}`,
        label: `Go to ${stage.label}`,
        detail: story.key,
        does: 'jump',
        run: () => {
          window.location.hash = stage.id
        },
      })
    }
    if (onAsk) {
      items.push({
        id: 'ask',
        label: `Ask about ${story.key}`,
        detail: 'opens the panel; nothing is spent until you ask',
        does: 'open',
        run: onAsk,
      })
    }
    items.push(
      {
        id: 'jira',
        label: `Open ${story.key} in Jira`,
        detail: story.summary,
        does: 'new tab',
        run: () => void window.open(`${story.site}/browse/${story.key}`, '_blank', 'noreferrer'),
      },
      {
        id: 'copy-link',
        label: 'Copy a link to this story',
        detail: 'opens it on this page',
        does: 'copy',
        run: () => navigator.clipboard.writeText(storyUrl(story.key)).catch(() => undefined),
      },
      {
        id: 'copy-key',
        label: `Copy ${story.key}`,
        does: 'copy',
        run: () => navigator.clipboard.writeText(story.key).catch(() => undefined),
      },
    )
  }

  // Your own work first, then what you looked at — one entry per story, whichever list has it.
  const seen = new Set<string>(story ? [story.key] : [])
  for (const [list, detail] of [
    [mine, 'my QA work'],
    [recent, 'recent'],
  ] as const) {
    for (const entry of list) {
      if (seen.has(entry.key)) continue
      seen.add(entry.key)
      items.push({
        id: `story-${entry.key}`,
        label: `${entry.key} ${entry.summary}`,
        detail,
        does: 'open',
        run: () => onLookup(entry.key),
      })
    }
  }

  for (const product of PRODUCTS) {
    for (const environment of product.environments) {
      items.push({
        id: `env-${product.name}-${environment.name}`,
        label: `${product.name} ${environment.name}`,
        // Said in the same words as the product menu, about the same host.
        detail: environment.production ? 'real users' : new URL(environment.url).host,
        does: 'new tab',
        run: () => void window.open(environment.url, '_blank', 'noreferrer'),
      })
    }
  }

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  // A text that names a key is answered by the lookup item; filtering the rest by a URL's words
  // would only empty the list beneath it.
  const filtered =
    words.length === 0 || lookup.kind !== 'nothing'
      ? items
      : items.filter((item) => words.every((word) => `${item.label} ${item.detail ?? ''}`.toLowerCase().includes(word)))
  return filtered.slice(0, MAX_ITEMS)
}

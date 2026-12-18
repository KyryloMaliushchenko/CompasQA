import { useState } from 'react'
import './NeedsAttention.css'

/**
 * What of the viewer's own QA work is unfinished — the reminder, in the rail, above the list it
 * is derived from.
 *
 * Every line is a fact the agent counted (`src/qaAttention.ts`), never advice: "Execution is in
 * progress and no test case is linked", not "you should write test cases". The page
 * does not tell a team how to work, and this is the one place where saying so would be easiest
 * and most wrong.
 *
 * It is a second list of stories the rail already shows, and that is deliberate: the list below
 * answers "what am I on", this one answers "what is waiting". The duplication is the point —
 * three lines you can read in a second instead of six rows of chips you have to compare.
 *
 * The order comes from the agent and is by what costs most to miss, requirements that moved
 * after the analysis first. Nothing here is coloured by severity: a list that shouts at its own
 * top row teaches people to read only that one.
 */

export interface AttentionItem {
  key: string
  summary: string
  status: string
  statusCategory: string | null
  kind: 'requirements-changed' | 'executing-without-cases' | 'not-analysed' | 'cases-not-created' | 'open-questions'
  fact: string
}

/** How many rows the rail shows before the rest go behind one click. */
const FIRST = 5

/** Where the answer to each finding lives on the card. */
const STAGE: Record<AttentionItem['kind'], string> = {
  'requirements-changed': 'stage-analysis',
  'executing-without-cases': 'stage-cases',
  'not-analysed': 'stage-analysis',
  // The suggested cases are ticked in the Analysis stage, which is where they have not left.
  'cases-not-created': 'stage-analysis',
  'open-questions': 'stage-analysis',
}

export function NeedsAttention({
  items,
  loading,
  onOpen,
}: {
  items: AttentionItem[]
  loading: boolean
  onOpen: (key: string, from: HTMLElement | null, stage: string) => void
}) {
  // A tester with twenty stories has a wall here, and a wall is not a reminder. The worst few
  // are shown and the rest are one click away — the count in the heading is always the whole
  // number, so nothing is hidden by being cut off.
  const [all, setAll] = useState(false)
  const shown = all ? items : items.slice(0, FIRST)
  return (
    <section className="attention">
      <h3>
        Needs attention
        {!loading && items.length > 0 && <span className="count"> ({items.length})</span>}
      </h3>
      {loading && <p className="hint">Looking through your stories…</p>}
      {/* One quiet line rather than nothing: an empty block and a block that has not loaded
          look the same, and the difference is the whole answer. */}
      {!loading && items.length === 0 && <p className="hint">Nothing is waiting on you.</p>}
      {items.length > 0 && (
        <ul>
          {shown.map((item) => (
            <li key={`${item.key}:${item.kind}`}>
              <button
                type="button"
                onClick={(event) =>
                  onOpen(item.key, event.currentTarget.querySelector<HTMLElement>('.attention-key'), STAGE[item.kind])
                }
                title={item.summary}
              >
                <span className="attention-key">{item.key}</span>
                <span className="attention-fact">{item.fact}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!all && items.length > FIRST && (
        <button type="button" className="attention-more" onClick={() => setAll(true)}>
          {items.length - FIRST} more
        </button>
      )}
    </section>
  )
}

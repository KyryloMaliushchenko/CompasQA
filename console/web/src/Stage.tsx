import type { ReactNode } from 'react'

/**
 * One step of the card, with its state in the heading.
 *
 * The heading row is the point. A stage used to announce itself with a 0.8125rem uppercase grey
 * label — quieter than any sentence underneath it — and its state was a sentence further down
 * ("short review · saved 28 Oct 2026 · 14 suggested test cases"), which is a thing you read, not
 * a thing you see. Title, then the facts as chips, then the action that matters.
 *
 * The id is what the pipeline strip at the top of the card links to.
 */
export function Stage({
  id,
  title,
  chips,
  action,
  children,
}: {
  id: string
  title: string
  /** Counts and dates the page worked out: short, factual, never a judgement. */
  chips?: ReactNode
  /** The one thing this stage is for, pushed to the end of the heading row. */
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="stage" id={id}>
      <div className="head">
        <h3>{title}</h3>
        {chips && <div className="chips">{chips}</div>}
        {action && (
          <>
            <span className="spacer" />
            {action}
          </>
        )}
      </div>
      {children}
    </section>
  )
}

import type { CSSProperties } from 'react'
import type { PipelineStep, StepState } from './pipeline.ts'
import './Pipeline.css'

/**
 * The marker and the word for each state.
 *
 * Both, always. The strip is read at a glance and colour carries it most of the time, but a
 * marker shape works without colour and the word works without either — and the word is also what
 * a screen reader gets, which a coloured bar alone never says at all.
 */
const MARK: Record<StepState, { glyph: string; word: string }> = {
  done: { glyph: '✓', word: 'done' },
  partial: { glyph: '◐', word: 'started' },
  todo: { glyph: '○', word: 'not yet' },
  unknown: { glyph: '…', word: 'loading' },
  none: { glyph: '–', word: 'not applicable' },
}

/**
 * Where the story stands, across the top of its card.
 *
 * Each step is a link to its stage rather than a label: on a story with an analysis and a run the
 * card is two screens tall, and "which bit do I scroll to" was the question the page answered
 * worst. Nothing here is interactive beyond that — the steps report, the stages act.
 */
export function Pipeline({ steps }: { steps: PipelineStep[] }) {
  return (
    <nav className="pipeline" aria-label="Where this story stands">
      {/* The line the four stations sit on. Its own element, of four equal segments, rather than
          joins drawn between the tiles: the tiles wrap, and joins are what break when they do.
          A segment fills with its step's state — whole when done or not applicable, half when
          started — and fills as the answer arrives, left to right. Decoration: the tiles below
          say all of it in words. */}
      <div className="line" aria-hidden="true">
        {steps.map((step, index) => (
          <span key={step.id} className={`segment ${step.state}`} style={{ '--i': index } as CSSProperties} />
        ))}
      </div>
      <ol>
        {steps.map((step, index) => (
          <li key={step.id} className={`step ${step.state}`} style={{ '--i': index } as CSSProperties}>
            <a href={`#${step.id}`}>
              {/* Keyed by the state, so a marker that changes is a new element and plays its
                  arrival once — the step that just got its answer is the one that moves. */}
              <span key={step.state} className="mark" aria-hidden="true">
                {MARK[step.state].glyph}
              </span>
              <span className="label">{step.label}</span>
              <span className="state">{MARK[step.state].word}</span>
              <span className="fact">{step.fact}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  )
}

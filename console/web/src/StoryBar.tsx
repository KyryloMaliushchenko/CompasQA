import { useEffect, useState, type RefObject } from 'react'
import { AskLauncher } from './AskPanel.tsx'
import type { PipelineStep, StepState } from './pipeline.ts'
import './StoryBar.css'

const GLYPH: Record<StepState, string> = { done: '✓', partial: '◐', todo: '○', unknown: '…', none: '–' }

/**
 * The story, kept in view once its header has scrolled away.
 *
 * A card with an analysis and a run is several screens tall, and halfway down it a tester has
 * lost which story they are in and how far it got — the header that says so is off the top. This
 * bar slides in under the top bar when that happens: the key (back to the top of the card), the
 * summary, and the four steps as links to their stages, each with its state in a mark and in words.
 * It is zero-height in the page's flow, so appearing never moves what is being read.
 */
export function StoryBar({
  storyKey,
  summary,
  steps,
  header,
}: {
  storyKey: string
  summary: string
  steps: PipelineStep[]
  /** The card's own header: the bar shows while it is out of sight. */
  header: RefObject<HTMLElement | null>
}) {
  const [top, setTop] = useState(0)
  const [away, setAway] = useState(false)

  // Under the sticky top bar, whatever height it wraps to.
  useEffect(() => {
    const topbar = document.querySelector('.topbar')
    if (!topbar) return
    const measure = new ResizeObserver(() => setTop(topbar.getBoundingClientRect().height))
    measure.observe(topbar)
    return () => measure.disconnect()
  }, [])

  useEffect(() => {
    const element = header.current
    if (!element) return
    const watch = new IntersectionObserver(([entry]) => setAway(!entry!.isIntersecting && entry!.boundingClientRect.top < top), {
      rootMargin: `-${top}px 0px 0px 0px`,
    })
    watch.observe(element)
    return () => watch.disconnect()
  }, [header, top])

  return (
    <div className="story-bar-holder" style={{ top }}>
      {away && (
        <nav className="story-bar" aria-label={`${storyKey}, while scrolled`}>
          <a
            className="story-bar-key"
            href="#"
            onClick={(event) => {
              event.preventDefault()
              header.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          >
            {storyKey}
          </a>
          <span className="story-bar-summary" title={summary}>
            {summary}
          </span>
          <ol>
            {steps.map((step) => (
              <li key={step.id} className={step.state}>
                <a href={`#${step.id}`} title={`${step.label}: ${step.fact}`}>
                  <span aria-hidden="true">{GLYPH[step.state]}</span>{' '}
                  <span className="story-bar-label">{step.label}</span>
                  <span className="story-bar-state">, {step.fact}</span>
                </a>
              </li>
            ))}
          </ol>
          {/* The card's header carries this too, and the header is what has scrolled away —
              which is the whole reason this bar exists. */}
          <AskLauncher compact />
        </nav>
      )}
    </div>
  )
}

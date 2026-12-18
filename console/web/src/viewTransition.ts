import { flushSync } from 'react-dom'

/**
 * Swaps what the pane shows with a view transition, where the browser has them.
 *
 * The story key is the thread: picked in the rail, it flies into the "Opening …" heading, and from
 * there into the card's own header once Jira answers — so switching stories reads as one object
 * moving, not as a page being replaced. Everything else crossfades.
 *
 * Only one element per state may carry a transition name, so the key being left behind is
 * unnamed for the old snapshot (`data-transition-from` on <html>, see index.css) while the key it
 * was clicked on carries the name instead. Under `prefers-reduced-motion`, in a background tab and
 * in a browser without the API, the update simply happens.
 */
export function withTransition(update: () => void, from?: HTMLElement | null): void {
  const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (!document.startViewTransition || !motion || document.hidden) {
    update()
    return
  }
  const root = document.documentElement
  if (from) {
    from.style.viewTransitionName = 'story-key'
    root.dataset.transitionFrom = 'list'
  }
  document.startViewTransition(() => {
    if (from) {
      from.style.viewTransitionName = ''
      delete root.dataset.transitionFrom
    }
    flushSync(update)
  })
}

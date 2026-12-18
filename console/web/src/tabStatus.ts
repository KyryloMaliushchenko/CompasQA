import { fetchRun, type ClaudeRun } from './claudeRun.ts'

/**
 * What the tab says when you are looking at another one.
 *
 * A review takes minutes, and nobody watches a tab for minutes: they go back to Jira. So the tab
 * itself carries the state — a dot on its icon and a mark in its title while Claude Code is
 * running, a tick or a cross once it has finished and until the tab is looked at again, and a red
 * dot while the open story has bugs closed on cases that still fail. A finished run seen from
 * another tab is also a system notification, if the viewer allowed them when they started it, and
 * a badge on the app's icon where the page is installed as one.
 *
 * Only states that exist are shown, and they clear themselves: "finished" stops being news the
 * moment the tab is seen.
 */

const STATUS = {
  running: { dot: '#f59e0b', title: '⏳ ' },
  succeeded: { dot: '#16a34a', title: '✓ ' },
  failed: { dot: '#dc2626', title: '✕ ' },
  retest: { dot: '#dc2626', title: '' },
} as const

type Status = keyof typeof STATUS

const state: { base: string; running: boolean; finished: 'succeeded' | 'failed' | null; retest: number } = {
  base: 'QA Compass',
  running: false,
  finished: null,
  retest: 0,
}

// The run as the last poll saw it, for the header — one poll for both, not two.
let last: ClaudeRun | null = null
const listeners = new Set<(run: ClaudeRun | null) => void>()

/** Calls back with the run on every poll (and once, soon, with the last one seen). */
export function subscribeRun(listener: (run: ClaudeRun | null) => void): () => void {
  listeners.add(listener)
  queueMicrotask(() => listener(last))
  return () => {
    listeners.delete(listener)
  }
}

/** The page's own title — the story on screen — under whatever mark the state adds. */
export function setTabTitle(base: string): void {
  state.base = base
  render()
}

/** How many entries the open story's retest queue has; zero when no story is open. */
export function setStoryRetest(count: number): void {
  state.retest = count
  render()
}

/**
 * Asks once for permission to notify, from the click that starts a run — browsers only ask in
 * answer to a gesture, and the moment somebody starts a three-minute wait is when it makes sense.
 */
export function askToNotify(): void {
  if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission()
}

/**
 * Follows the server's one Claude Code run, whichever page or tab started it. GET /api/run reads a
 * variable in the server's memory, so asking every few seconds costs nothing worth counting.
 */
export function watchRuns(): () => void {
  let previous: ClaudeRun | null | undefined
  const tick = async () => {
    let run: ClaudeRun | null
    try {
      run = await fetchRun()
    } catch {
      return
    }
    state.running = run?.state === 'running'
    const ended = previous?.state === 'running' && run && run.state !== 'running' && run.startedAt === previous.startedAt
    if (ended && run && !looking()) {
      state.finished = run.state === 'succeeded' ? 'succeeded' : 'failed'
      notify(run)
    }
    previous = run
    last = run
    for (const listener of listeners) listener(run)
    render()
  }
  void tick()
  const timer = setInterval(tick, 3000)
  const seen = () => {
    if (!looking()) return
    state.finished = null
    render()
  }
  document.addEventListener('visibilitychange', seen)
  window.addEventListener('focus', seen)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', seen)
    window.removeEventListener('focus', seen)
  }
}

function looking(): boolean {
  return !document.hidden && document.hasFocus()
}

function notify(run: ClaudeRun): void {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const notice = new Notification(run.state === 'succeeded' ? `${run.label} finished` : `${run.label} failed`, {
    body: run.state === 'succeeded' ? `${run.subject} — the result is on the page.` : (run.error ?? run.subject),
    icon: '/favicon.svg',
    tag: 'qa-console-run',
  })
  notice.onclick = () => {
    window.focus()
    notice.close()
  }
}

function current(): Status | null {
  if (state.running) return 'running'
  if (state.finished) return state.finished
  if (state.retest > 0) return 'retest'
  return null
}

function render(): void {
  const status = current()
  document.title = `${status ? STATUS[status].title : ''}${state.base}`
  setIcon(status ? STATUS[status].dot : null)
  // An installed app's icon gets a plain badge while there is something to look at; a browser
  // tab has no such thing, and the call is simply absent there.
  if ('setAppBadge' in navigator) {
    if (status && status !== 'retest') void navigator.setAppBadge().catch(() => undefined)
    else void navigator.clearAppBadge().catch(() => undefined)
  }
}

function setIcon(dot: string | null): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) return
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
    '<rect width="64" height="64" rx="14" fill="#0f766e"/>' +
    '<path d="M17 33l10 10 20-21" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    (dot ? `<circle cx="50" cy="14" r="12" fill="${dot}" stroke="#fff" stroke-width="4"/>` : '') +
    '</svg>'
  link.href = dot ? `data:image/svg+xml,${encodeURIComponent(svg)}` : '/favicon.svg'
}

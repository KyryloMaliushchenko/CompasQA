import { useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent } from 'react'
import './App.css'
import { AutomationQueue } from './AutomationQueue.tsx'
import { AskProvider, useAskState } from './ask.ts'
import { AskPanel } from './AskPanel.tsx'
import { CommandPalette } from './CommandPalette.tsx'
import { Environment } from './Environment.tsx'
import { Feedback } from './Feedback.tsx'
import { PRODUCTS } from './environments.ts'
import { HeaderStatus } from './HeaderStatus.tsx'
import { IssueCard } from './IssueCard.tsx'
import { KeyPreview } from './KeyPreview.tsx'
import type { Issue } from './issue.ts'
import { parseLookup, queryFromUrl, storyFromUrl, storyUrl, type Lookup } from './lookup.ts'
import { MyStories } from './MyStories.tsx'
import { readOnboarding, type Onboarding } from './onboarding.ts'
import { Setup } from './Setup.tsx'
import { ProductMenu } from './ProductMenu.tsx'
import { readRecent, rememberRecent, type RecentStory } from './recent.ts'
import { RecentStories } from './RecentStories.tsx'
import { ShortcutsHelp } from './ShortcutsHelp.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import { setTabTitle, watchRuns } from './tabStatus.ts'
import { withTransition } from './viewTransition.ts'

type Result =
  | { kind: 'idle' }
  | { kind: 'loading'; what: string; detail: string }
  | { kind: 'error'; title: string; message: string }
  | { kind: 'not-found'; key: string }
  | { kind: 'issue'; issue: Issue }
  /** Several stories at once — a pasted list, or a cycle that covers more than one. */
  | { kind: 'choose'; title: string; note: string; keys: string[] }

const NOT_REACHABLE = 'The server is not reachable. Is "qa-compass console" still running?'

function openingStory(key: string): Result {
  return { kind: 'loading', what: key, detail: 'Reading Jira. The QMetry stages follow once the card is up.' }
}

function openingCycle(key: string): Result {
  return { kind: 'loading', what: key, detail: 'Reading the cycle from QMetry to see which stories it covers.' }
}

/** The answer to a lookup that opens nothing by itself — a choice, or why not. */
function lookupAnswer(found: Lookup, text: string): Result | null {
  if (found.kind === 'stories') {
    return { kind: 'choose', title: `${found.keys.length} stories pasted`, note: 'Pick the one to open.', keys: found.keys }
  }
  if (found.kind === 'unsupported') {
    return { kind: 'error', title: 'That is not something this page can open', message: found.reason }
  }
  if (found.kind === 'nothing' && text.trim()) {
    return { kind: 'error', title: 'No story key in that', message: 'A key looks like PROJ-123; a Jira link to the story works too.' }
  }
  return null
}

/**
 * What the address asks for on arrival: ?story= opens a story, ?q= is whatever followed the
 * address bar's keyword, read like a paste. Pure, so the first render can already show it — the
 * welcome text for a moment before an effect replaced it looked like the page had not understood.
 */
function arrival(): { input: string; result: Result; then: { story: string } | { cycle: string } | null } {
  const story = storyFromUrl()
  if (story) return { input: story, result: openingStory(story), then: { story } }
  const typed = queryFromUrl()
  if (typed === null) return { input: '', result: { kind: 'idle' }, then: null }
  const found = parseLookup(typed)
  if (found.kind === 'story') return { input: found.key, result: openingStory(found.key), then: { story: found.key } }
  if (found.kind === 'cycle') return { input: found.key, result: openingCycle(found.key), then: { cycle: found.key } }
  return { input: typed, result: lookupAnswer(found, typed) ?? { kind: 'idle' }, then: null }
}

function App() {
  const [first] = useState(arrival)
  const [key, setKey] = useState(first.input)
  const [result, setResult] = useState<Result>(first.result)
  const [recent, setRecent] = useState<RecentStory[]>(readRecent)
  const [mine, setMine] = useState<RecentStory[]>([])
  const pending = useRef<AbortController | null>(null)
  // The stage to scroll to once the card is up — a cycle opens its story at the runs.
  const pendingStage = useRef<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  // What of QA Compass is set up. Null until the server has said — and if it never does, the page
  // goes on as before, where every stage says the server is not reachable.
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const showSetup = onboarding !== null && (!onboarding.ready || setupOpen)

  // Something was saved on the setup page — a project's tool, its CSV import — that the story open
  // behind it was read without. It is read again when the setup closes, once, not on every close.
  const changedInSetup = useRef(false)

  async function refreshOnboarding() {
    changedInSetup.current = true
    setOnboarding(await readOnboarding())
  }

  function leaveSetup() {
    withTransition(() => setSetupOpen(false))
    if (changedInSetup.current && result.kind === 'issue') void fetchStory(result.issue.key, startRequest())
    changedInSetup.current = false
  }

  useEffect(() => {
    readOnboarding().then(setOnboarding, () => {})
  }, [])

  // Every change of what the pane shows goes through here, so each one is a view transition.
  function present(next: Result, alongside?: () => void, from?: HTMLElement | null) {
    withTransition(() => {
      setResult(next)
      alongside?.()
    }, from)
  }

  // A new request cancels the one before it: a story picked from the rail while another is still
  // opening must not have the first answer land on top of it, which it did when Jira answered out
  // of order.
  function startRequest(): AbortSignal {
    pending.current?.abort()
    pending.current = new AbortController()
    return pending.current.signal
  }

  /**
   * Opens a story, and puts it in the address bar — so a link opens it, Back goes to the one before,
   * and a tab says which story it holds. `push: false` is for following the address bar rather
   * than leading it (a link opened, Back pressed), where pushing again would break Back.
   */
  function openStory(issueKey: string, options: { push?: boolean; stage?: string; from?: HTMLElement | null } = {}) {
    const wanted = issueKey.trim().toUpperCase()
    pendingStage.current = options.stage ?? null
    present(openingStory(wanted), () => setKey(wanted), options.from)
    if (options.push !== false && storyFromUrl() !== wanted) window.history.pushState(null, '', storyUrl(wanted))
    void fetchStory(wanted, startRequest())
  }

  // Only ever sets state once Jira has answered, so the first load can start from an effect.
  async function fetchStory(wanted: string, signal: AbortSignal) {
    try {
      const response = await fetch(`/api/issue/${encodeURIComponent(wanted)}`, { signal })
      const body = await response.json()
      if (signal.aborted) return
      if (response.ok) {
        present({ kind: 'issue', issue: body }, () => setRecent(rememberRecent({ key: body.key, summary: body.summary })))
      } else if (response.status === 404) {
        present({ kind: 'not-found', key: wanted })
      } else {
        present({ kind: 'error', title: 'That did not work', message: body.error })
      }
    } catch {
      if (signal.aborted) return
      present({ kind: 'error', title: 'That did not work', message: NOT_REACHABLE })
    }
  }

  /**
   * A cycle key answers "which story is this run about" from the cycle itself: QMetry lists the
   * issues it covers. One story opens at its runs; a release cycle covering a hundred is a choice,
   * not a guess at which of them was meant.
   */
  function openCycle(cycleKey: string) {
    present(openingCycle(cycleKey))
    void fetchCycle(cycleKey, startRequest())
  }

  async function fetchCycle(cycleKey: string, signal: AbortSignal) {
    try {
      const response = await fetch(`/api/cycle/${encodeURIComponent(cycleKey)}/results`, { signal })
      const body = await response.json()
      if (signal.aborted) return
      if (!response.ok) {
        showWithoutStory({ kind: 'error', title: 'That did not work', message: body.error })
        return
      }
      const stories: string[] = body.requirements ?? []
      if (stories.length === 1) {
        openStory(stories[0]!, { stage: 'stage-runs' })
      } else if (stories.length === 0) {
        showWithoutStory({
          kind: 'error',
          title: `${cycleKey} covers no story`,
          message: 'The cycle is linked to no Jira issue, so there is no story to open.',
        })
      } else {
        showWithoutStory({
          kind: 'choose',
          title: `${cycleKey} covers ${stories.length} stories`,
          note: body.cycle?.summary ?? '',
          keys: stories,
        })
      }
    } catch {
      if (signal.aborted) return
      showWithoutStory({ kind: 'error', title: 'That did not work', message: NOT_REACHABLE })
    }
  }

  // An answer that is not a story takes the story out of the address bar too — otherwise the URL
  // names a card that is no longer on screen. Back still returns to it.
  function showWithoutStory(next: Result) {
    present(next)
    if (storyFromUrl()) window.history.pushState(null, '', storyUrl(null))
  }

  // Whatever was typed or pasted — a key, a Jira link, a cycle key, a column of keys.
  function lookup(text: string) {
    const found = parseLookup(text)
    if (found.kind === 'story') openStory(found.key)
    else if (found.kind === 'cycle') openCycle(found.key)
    else {
      const answer = lookupAnswer(found, text)
      if (!answer) return
      startRequest()
      showWithoutStory(answer)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    lookup(key)
  }

  // A story picked from a list: take the viewer up to where its card appears, and its key with
  // them — the one in the list is what flies into the heading.
  function openFromList(storyKey: string, from?: HTMLElement | null, stage?: string) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
    openStory(storyKey, { from, stage })
  }

  // The address bar leads on load and on Back/Forward; a hash change (a jump to a stage) leaves
  // the story alone.
  const followAddress = useEffectEvent(() => {
    const wanted = storyFromUrl()
    const shown = result.kind === 'issue' ? result.issue.key : null
    if (wanted && wanted !== shown) openStory(wanted, { push: false })
    else if (!wanted && shown) {
      startRequest()
      present({ kind: 'idle' }, () => setKey(''))
    }
  })
  // The first render already shows what the address asked for; this fetches it, and turns a ?q=
  // into the address of what it found.
  const arrive = useEffectEvent(() => {
    const then = first.then
    if (queryFromUrl() !== null) window.history.replaceState(null, '', storyUrl(then && 'story' in then ? then.story : null))
    if (then && 'story' in then) void fetchStory(then.story, startRequest())
    else if (then && 'cycle' in then) void fetchCycle(then.cycle, startRequest())
  })
  useEffect(() => {
    arrive()
    window.addEventListener('popstate', followAddress)
    return () => window.removeEventListener('popstate', followAddress)
  }, [])

  // "/" puts the cursor in the search box, as it does on most sites with one — unless the viewer
  // is already typing somewhere, where a slash is just a slash.
  const onSlash = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    const typing = target?.closest('input, textarea, select, [contenteditable="true"]')
    if (event.key !== '/' || typing || event.ctrlKey || event.metaKey || event.altKey) return
    event.preventDefault()
    input.current?.focus()
    input.current?.select()
  })
  useEffect(() => {
    window.addEventListener('keydown', onSlash)
    return () => window.removeEventListener('keydown', onSlash)
  }, [])

  // The stage a cycle asked for, once the card holding it exists.
  useEffect(() => {
    if (result.kind !== 'issue' || !pendingStage.current) return
    document.getElementById(pendingStage.current)?.scrollIntoView({ block: 'start' })
    pendingStage.current = null
  }, [result])

  // A tab, a history entry and a bookmark each say which story they hold — under the mark the
  // tab adds while Claude Code runs or has just finished (tabStatus.ts).
  useEffect(() => {
    setTabTitle(result.kind === 'issue' ? `${result.issue.key} · QA Compass` : 'QA Compass')
  }, [result])
  useEffect(() => watchRuns(), [])

  const story = useMemo(
    () =>
      result.kind === 'issue'
        ? { key: result.issue.key, summary: result.issue.summary, site: result.issue.project.site }
        : null,
    [result],
  )
  const loading = result.kind === 'loading'
  // One thread per story, held here because three places open the same panel: the card's header,
  // the bar that replaces it, and the palette. Hooks cannot be called conditionally, so it is
  // made for every render and handed out only when there is a story to ask about.
  const ask = useAskState(story?.key ?? '')

  return (
    <AskProvider value={story ? ask : null}>
      <header className="topbar">
        <h1>QA Compass</h1>
        {/* Jira, QMetry and Claude Code: how each last answered, or what Claude is running now. */}
        <HeaderStatus onOpenStory={(storyKey) => openStory(storyKey, { stage: 'stage-analysis' })} />
        {/* The products these stories belong to, each one a way into its environments. The list is
            web/src/environments.ts, and is empty until a team fills it in. */}
        <div className="products">
          <CommandPalette story={story} recent={recent} mine={mine} onLookup={lookup} />
          {PRODUCTS.map((product) => (
            <ProductMenu key={product.name} product={product} />
          ))}
          {onboarding?.ready && (
            <button
              type="button"
              className="action ghost"
              aria-pressed={setupOpen}
              onClick={() => (setupOpen ? leaveSetup() : withTransition(() => setSetupOpen(true)))}
            >
              Setup
            </button>
          )}
          <ThemeToggle />
        </div>
      </header>
      <ShortcutsHelp />

      {/* Until a Jira site and a project are connected, the setup is the page: every other part
          needs both, and would only fail one request at a time. */}
      {showSetup && (
        <main className="main setup-page">
          <Setup
            status={onboarding}
            onChanged={refreshOnboarding}
            onClose={onboarding.ready ? leaveSetup : null}
          />
        </main>
      )}

      {/* Three items, so the one column a phone gets can be ordered the way the work goes: the
          box you type in, then the story, then the lists you browse when you have no story yet.
          Side by side they are a rail and a pane — see App.css. */}
      {!showSetup && (
      <div className="layout">
        {/* role="search" makes it a landmark: outside <main> and <aside>, a screen reader's
            landmark list skipped the one control the page starts from. */}
        <form className="find" role="search" onSubmit={submit}>
          <label htmlFor="story-key">Open a story</label>
          <div className="row">
            <input
              id="story-key"
              ref={input}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="PROJ-123, or a link"
              aria-keyshortcuts="/"
              title="A story key, a Jira link, a cycle key (PROJ-TR-12) or several keys. Press / to get here."
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="action" disabled={!key.trim() || loading}>
              {loading ? 'Opening…' : 'Open'}
            </button>
          </div>
        </form>

        <main className="main">
          {result.kind === 'idle' && <Welcome />}
          {result.kind === 'loading' && (
            <div className="lookup-state">
              <h2>
                Opening <span className="transition-key">{result.what}</span>…
              </h2>
              <p className="meta">{result.detail}</p>
            </div>
          )}
          {result.kind === 'error' && (
            <div className="lookup-state" role="alert">
              <h2>{result.title}</h2>
              <p>{result.message}</p>
            </div>
          )}
          {result.kind === 'not-found' && (
            <div className="lookup-state" role="alert">
              <h2>
                {/* The detective looks around once and sweeps a lens over the key; decoration, so
                    hidden from screen readers and still under prefers-reduced-motion. */}
                <span aria-hidden="true" className="detective">
                  🕵️
                </span>{' '}
                <span className="missing-key">
                  {result.key}
                  <span aria-hidden="true" className="lens">
                    🔍
                  </span>
                </span>{' '}
                has vanished without a trace
              </h2>
              <p className="meta">
                Either it never existed, or Jira is keeping it from you — a 404 means both. Double-check the key?
              </p>
            </div>
          )}
          {result.kind === 'choose' && (
            <div className="lookup-state">
              <h2>{result.title}</h2>
              {result.note && <p className="meta">{result.note}</p>}
              <ul className="choose-list">
                {result.keys.map((storyKey) => (
                  <li key={storyKey}>
                    <KeyPreview issueKey={storyKey}>
                      <button type="button" className="action" onClick={(event) => openStory(storyKey, { from: event.currentTarget })}>
                        {storyKey}
                      </button>
                    </KeyPreview>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* Keyed by story: its read versions belong to one story, not to whichever came before. */}
          {result.kind === 'issue' && <IssueCard key={result.issue.key} issue={result.issue} />}
          <Environment />
          <Feedback />
        </main>

        <aside className="rail">
          <MyStories onOpen={openFromList} onLoaded={setMine} />
          {/* Drawn for the automation suite's owner only; renders nothing for anyone else. */}
          <AutomationQueue />
          <RecentStories stories={recent} onOpen={openFromList} />
        </aside>
      </div>
      )}

      {/* Portals itself to the body, so where it sits in this tree is only about who provides it. */}
      <AskPanel />
    </AskProvider>
  )
}


/**
 * What the pane says before a story is open.
 *
 * It names the four stages in the order they happen, which is the whole mental model this page is
 * built on — so the one screen a newcomer meets first is also the one that explains it.
 */
function Welcome() {
  return (
    <div className="welcome">
      <h2>Where a story stands in QA</h2>
      <p className="meta prose">
        {/* Not "on the left": the search box is beside this pane on a wide screen and above it on
            a narrow one, and a direction that is wrong half the time is worse than none. */}
        Type a story key — or paste a Jira link, a cycle key or a column of keys — or pick one from your open QA
        work. <kbd>/</kbd> puts you in the search box and <kbd>Ctrl</kbd> <kbd>K</kbd> jumps anywhere. Nothing here
        changes Jira or QMetry until you ask it to, and every change says what it will do first.
      </p>
      <dl>
        <dt>Analysis</dt>
        <dd>the saved review, the questions it raised and the test cases it suggested</dd>
        <dt>QA sub-tasks</dt>
        <dd>the story's design and execution tickets — created here when they are missing</dd>
        <dt>Test cases</dt>
        <dd>what is linked in your test management tool, and the test cycle you can build out of it</dd>
        <dt>Test runs</dt>
        <dd>which cycles ran the story, how it went, and the bugs that came out of it</dd>
      </dl>
    </div>
  )
}

export default App

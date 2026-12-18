import { useEffect, useState } from 'react'

export type AgentData<T> =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; status: number | null }
  /** `at` is when the answer was read — earlier than now when it came from `reuseFor`. */
  | { kind: 'loaded'; data: T; at: number }

// One object, so a component that memoises on the returned value does not recompute on every
// render while a request is in flight.
const LOADING: AgentData<never> = { kind: 'loading' }

// The last answer per url, for the reads that opt into reuse. Per page load and in memory only: it
// is a way of not asking QMetry twice in a minute, not a store of anything.
const answers = new Map<string, AgentData<unknown> & { kind: 'loaded' }>()

// Loads one /api route. Render the calling component with key={storyKey}, so another story
// starts out loading; the request of a story that is no longer shown is cancelled.
//
// `version` asks for the same url again — for data a write on this page just changed. Remounting
// with a key does that too, and is still the way for a component that owns its own request; this
// exists for data that is read once above and handed to two stages, which cannot be remounted
// from inside either of them.
//
// A null url asks nothing and keeps saying "loading". It is for the one case where the caller
// already knows the answer and asking would only waste an agent call — a project with no QMetry
// project has no test cases to fetch — so the caller shows its own message and never reads this
// result. Hooks cannot be called conditionally, which is why the condition lives in the url.
//
// `reuseFor` (ms) lets a first read take the answer this page already got for the same url, if it
// is younger than that. It is for the QMetry reads, which cost a request per test case and run
// into QMetry's rate limit when a tester flips between stories: coming back to one is then
// instant, and the caller shows how old the answer is (`at`) with a way to read it again (a
// higher `version`, which never reuses). Only first reads reuse — anything that asked again on
// purpose gets a fresh answer, and that answer is what the next first read reuses.
export function useAgentData<T>(url: string | null, version = 0, reuseFor = 0): AgentData<T> {
  // What was asked for is part of what was answered, so "we are loading something else now" is
  // read off during render rather than written back in an effect.
  const asked = `${version} ${url}`
  const [answer, setAnswer] = useState<{ to: string; data: AgentData<T> }>({ to: '', data: LOADING })

  const kept = url !== null && version === 0 && reuseFor > 0 ? answers.get(url) : undefined
  const reused = kept && Date.now() - kept.at < reuseFor ? kept : undefined

  useEffect(() => {
    if (url === null || reused) return
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json()
        const at = Date.now()
        const loaded = { kind: 'loaded' as const, data: body as T, at }
        // Kept as the object itself, so a reused answer is the same object on every render.
        if (response.ok) answers.set(url, loaded)
        setAnswer({
          to: asked,
          data: response.ok ? loaded : { kind: 'error', message: body.error, status: body.status ?? null },
        })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setAnswer({ to: asked, data: { kind: 'error', message: 'The server is not reachable.', status: null } })
        }
      })
    return () => controller.abort()
    // `reused` is derived from url and version, which are already here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, version, asked])

  if (reused) return reused as AgentData<T>
  return answer.to === asked ? answer.data : LOADING
}

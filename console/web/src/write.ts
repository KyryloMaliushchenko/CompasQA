import { useState } from 'react'

/**
 * Asking the server to change something in Jira or QMetry. The header is what the server checks
 * before it runs anything (another site cannot send it without a CORS preflight this server never
 * answers), so every such request carries it — see fromThisPage in server/src/index.ts.
 */
export async function postWrite<T>(url: string, body: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'X-QA-Pipeline': 'run', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('The server is not reachable.')
  }
  const result = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(result.error ?? 'The change did not go through.')
  return result
}

export type WriteState<T> =
  | { kind: 'idle' }
  | { kind: 'working' }
  | { kind: 'done'; result: T }
  | { kind: 'error'; message: string }

/**
 * Which rows are ticked. Everything the analysis suggested starts ticked: the common answer is
 * "all of them", and the viewer unticks what the ticket does not need — but the button names the
 * number it will act on, and asks before it does.
 */
export function useSelection(ids: number[]): {
  selected: ReadonlySet<number>
  toggle: (id: number) => void
  setAll: (all: boolean) => void
} {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set(ids))

  function toggle(id: number) {
    setSelected((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  function setAll(all: boolean) {
    setSelected(all ? new Set(ids) : new Set<number>())
  }

  return { selected, toggle, setAll }
}

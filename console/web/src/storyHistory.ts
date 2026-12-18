// The agent's jira:history output, and when this browser last had a story open.

export type HistoryEvent =
  | { at: string; by: string | null; kind: 'created' }
  | { at: string; by: string | null; kind: 'status'; from: string | null; to: string | null }
  | { at: string; by: string | null; kind: 'assignee'; to: string | null }
  | { at: string; by: string | null; kind: 'edited'; field: 'summary' | 'description' | 'acceptanceCriteria'; edits: number }
  | { at: string; by: string | null; kind: 'planned'; field: 'fixVersion' | 'sprint'; added: string[]; removed: string[] }
  | { at: string; by: string | null; kind: 'comment'; text: string }

export interface StoryHistory {
  key: string
  events: HistoryEvent[]
}

const STORAGE_KEY = 'qa-pipeline:last-seen'
const MAX_STORIES = 200

// Read once per story per page load. "Since your last visit" means since before this page was
// opened: React's development double-mount, and coming back to the story later in the same
// session, must both get the same answer rather than "just now".
const previous = new Map<string, string | null>()

/**
 * When this browser last had the story open before this page load — null on the first visit —
 * and the story recorded as seen now. Idempotent per key per page load, which is what lets a
 * component call it from a state initialiser.
 */
export function lastVisit(key: string): string | null {
  if (!previous.has(key)) {
    const stored = readSeen()
    previous.set(key, stored[key] ?? null)
    const kept = Object.entries({ ...stored, [key]: new Date().toISOString() })
      .sort((a, b) => Date.parse(b[1]) - Date.parse(a[1]))
      .slice(0, MAX_STORIES)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)))
    } catch {
      // Storage blocked: every visit is a first one, and nothing is marked new.
    }
  }
  return previous.get(key) ?? null
}

function readSeen(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string' && !Number.isNaN(Date.parse(entry[1])),
      ),
    )
  } catch {
    return {}
  }
}

/** The events after the last visit; none on a first visit, when nothing can be "new". */
export function newSince(history: StoryHistory | null, since: string | null): number {
  if (!history || !since) return 0
  const after = Date.parse(since)
  return history.events.filter((event) => Date.parse(event.at) > after).length
}

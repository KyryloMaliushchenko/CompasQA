// How long this browser's earlier runs took, per kind of run — what the cockpit's estimate is made
// of. Per browser like the recent stories: it is the viewer's own history, not a team average.

const STORAGE_KEY = 'qa-pipeline:run-durations'
const KEPT = 8
const recorded = new Set<string>()

function readAll(): Record<string, number[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed)
        .filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]))
        .map(([id, values]) => [id, values.filter((value): value is number => typeof value === 'number' && value > 0)]),
    )
  } catch {
    return {}
  }
}

/** The last few durations of this kind of run, in milliseconds, oldest first. */
export function pastDurations(id: string): number[] {
  return readAll()[id] ?? []
}

/**
 * Keeps the duration of a run that succeeded — once per run, however many renders see it end. A
 * stopped or failed run says nothing about how long the next one will take, so it is not kept.
 */
export function rememberDuration(id: string, startedAt: string, ms: number): void {
  if (recorded.has(startedAt)) return
  recorded.add(startedAt)
  const all = readAll()
  all[id] = [...(all[id] ?? []), ms].slice(-KEPT)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all))
  } catch {
    // Storage blocked: the cockpit simply has no estimate to offer.
  }
}

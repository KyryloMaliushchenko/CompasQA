// Stories this browser looked up recently. Kept in localStorage, so every viewer has their own
// list and nothing leaves the machine; when storage is unavailable the list is simply empty.
export interface RecentStory {
  key: string
  summary: string
}

const STORAGE_KEY = 'qa-pipeline:recent'
const MAX_RECENT = 8

export function readRecent(): RecentStory[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isRecentStory) : []
  } catch {
    return []
  }
}

export function rememberRecent(story: RecentStory): RecentStory[] {
  const list = [story, ...readRecent().filter((s) => s.key !== story.key)].slice(0, MAX_RECENT)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Storage is full or blocked; the list still updates for this page.
  }
  return list
}

function isRecentStory(value: unknown): value is RecentStory {
  const story = value as RecentStory | null
  return typeof story?.key === 'string' && typeof story?.summary === 'string'
}

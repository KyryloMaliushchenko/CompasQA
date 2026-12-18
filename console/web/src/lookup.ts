/**
 * What a pasted or typed text points at.
 *
 * People name a story by pasting where they are standing — a Jira link, a board with
 * `selectedIssue=` in it, a cycle key out of QMetry, a column of keys copied from Slack — and
 * asking them to strip that down to a key is how the wrong key gets typed in. So the keys are read
 * out of whatever arrives. Nothing is guessed beyond that: a QMetry link carries an internal id
 * instead of a key, and a test case key does not say which story it belongs to, so both are said
 * so rather than turned into something else.
 */
export type Lookup =
  | { kind: 'story'; key: string }
  | { kind: 'stories'; keys: string[] }
  | { kind: 'cycle'; key: string }
  | { kind: 'unsupported'; key: string; reason: string }
  | { kind: 'nothing' }

// The same shapes the server checks (isIssueKey, isQmetryKey): PROJ-123, and PROJ-TR-123 for
// QMetry's own entities. Bounded by anything that cannot be part of a key, so "/browse/PROJ-501?"
// and "PROJ-501," both yield the key.
const KEY = /(?<![A-Z0-9-])([A-Z][A-Z0-9]+-(?:[A-Z]{2}-)?\d+)(?![\d-])/g

const QMETRY_KINDS: Record<string, string> = { TR: 'cycle', TC: 'test case', TP: 'test plan' }

export function parseLookup(text: string): Lookup {
  const keys = [...new Set([...text.toUpperCase().matchAll(KEY)].map((match) => match[1]!))]
  if (keys.length === 0) {
    return /qmetry|testcycle/i.test(text)
      ? { kind: 'unsupported', key: '', reason: 'A QMetry link carries an internal id, not a key — paste the cycle key (PROJ-TR-12) instead.' }
      : { kind: 'nothing' }
  }

  const issues = keys.filter((key) => !/-[A-Z]{2}-\d+$/.test(key))
  if (keys.length === 1) {
    const [key] = keys as [string]
    const qmetry = /-([A-Z]{2})-\d+$/.exec(key)?.[1]
    if (!qmetry) return { kind: 'story', key }
    if (qmetry === 'TR') return { kind: 'cycle', key }
    return {
      kind: 'unsupported',
      key,
      reason: `${key} is a QMetry ${QMETRY_KINDS[qmetry] ?? 'key'}, and it does not say which story it belongs to — paste the story or the cycle key.`,
    }
  }
  // Several keys: the stories among them. A cycle pasted along with them is ignored rather than
  // opened in place of the list the viewer evidently meant.
  if (issues.length === 1) return { kind: 'story', key: issues[0]! }
  if (issues.length > 1) return { kind: 'stories', keys: issues }
  return { kind: 'unsupported', key: keys.join(', '), reason: 'Several QMetry keys and no story key — paste one at a time.' }
}

/** The story the address bar names, so a link to the page opens that story. */
export function storyFromUrl(): string | null {
  const key = new URLSearchParams(window.location.search).get('story')?.toUpperCase() ?? null
  return key && /^[A-Z][A-Z0-9]+-\d+$/.test(key) ? key : null
}

/**
 * Whatever followed the address bar's keyword: Chrome's site search with
 * `http://localhost:5273/?q=%s` turns "qa PROJ-501" — or "qa <a Jira link>" — into this. It is read
 * like a paste, then taken out of the address so the URL names a story, not a search.
 */
export function queryFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get('q')
}

/** The address of a story on this page — what "Copy link" hands over and the address bar shows. */
export function storyUrl(key: string | null): string {
  const url = new URL(window.location.href)
  url.hash = ''
  url.searchParams.delete('q')
  if (key) url.searchParams.set('story', key)
  else url.searchParams.delete('story')
  return url.toString()
}

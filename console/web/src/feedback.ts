// The feedback field's link: a GitHub issue, filled in, opened in a new tab. Nothing is sent from
// here — the viewer reads the issue on GitHub and posts it there, or does not.

/** Set by vite.config.ts from the root package.json. */
declare const __QA_COMPASS__: { version: string; issues: string }

export const ABOUT_QA_COMPASS = __QA_COMPASS__

/**
 * GitHub answers a longer link with an error page instead of the form. Cyrillic or CJK text grows
 * six- to nine-fold when encoded, so the limit is on the link, not on the characters typed.
 */
export const MAX_LINK = 8000

/** The machine's OS as the browser reports it — the console runs on the same machine. */
export function operatingSystem(userAgent: string): string {
  if (/Windows/i.test(userAgent)) return 'Windows'
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macOS'
  if (/Linux|X11/i.test(userAgent)) return 'Linux'
  return 'unknown OS'
}

/** The first line of the text, as the issue's title — GitHub lets the viewer change it. */
export function issueTitle(text: string): string {
  const firstLine = text.trim().split(/\r?\n/)[0]?.replace(/\s+/g, ' ').trim() ?? ''
  return firstLine.length > 72 ? `${firstLine.slice(0, 71).trimEnd()}…` : firstLine
}

export function issueLink(text: string, os: string, about = ABOUT_QA_COMPASS): string {
  const body = `${text.trim()}\n\n---\nQA Compass ${about.version} · ${os} · sent from the console's feedback field`
  return `${about.issues}/new?title=${encodeURIComponent(issueTitle(text))}&body=${encodeURIComponent(body)}`
}

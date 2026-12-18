// Light or dark, as this browser last left it. A per-browser convenience like the recent stories
// and the QMetry folders — nothing here is sent anywhere, and nothing is created from it.
//
// Nothing stored means "follow the operating system", which is what the page did before the
// switch existed and what it still does on a browser nobody has clicked it in. The first click
// pins a choice, and from then on the machine going dark at dusk no longer moves the page — which
// is the whole point of having been asked.

const STORAGE_KEY = 'qa-pipeline:theme'

export type Theme = 'light' | 'dark'

/** What the operating system is asking for right now. */
export function systemTheme(): Theme {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** The pinned choice, or null while this browser is still following the system. */
export function readTheme(): Theme | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    // Anything this page did not write is ignored rather than coerced into one of the two.
    return stored === 'light' || stored === 'dark' ? stored : null
  } catch {
    return null
  }
}

export function rememberTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // Storage is full or blocked; the page keeps this theme until it is reloaded.
  }
}

/**
 * Put the choice where the stylesheet can see it.
 *
 * `data-theme` on <html> is what the two `color-scheme` rules in index.css key on, and
 * `color-scheme` is what every `light-dark()` token resolves against — so one attribute repaints
 * the page. The same attribute is set by the inline script in index.html before the first paint:
 * without it the page would render in the system theme and flip a frame later, on every load.
 */
export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}

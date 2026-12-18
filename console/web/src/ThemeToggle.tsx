import { useEffect, useState } from 'react'
import { applyTheme, readTheme, rememberTheme, systemTheme, type Theme } from './theme.ts'
import './ThemeToggle.css'

/**
 * Light or dark, as a little sky you can flip.
 *
 * This is the one control on the page that changes nothing outside the browser — no Jira, no
 * QMetry, no Claude limits — so it is the one allowed to enjoy itself: the sun rolls across the
 * sky, overshoots, comes down grey and cratered, and three stars blink on behind it. Every bit of
 * that is off under `prefers-reduced-motion`, where the two skies simply swap. An animation
 * nobody asked for is the first thing to go for the people who asked not to have them.
 *
 * It is a real `<button role="switch">`, so it is reachable by keyboard and reads out as "Dark
 * theme, switch, on" rather than as a picture — the sun and the moon are decoration, and the
 * shape, not only the colour, is what tells them apart for anyone looking.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => readTheme() ?? systemTheme())

  // Until the first click this browser follows the operating system, so it has to keep following
  // it while the page is open: a machine that goes dark at sunset should take the page with it.
  // After a click `readTheme()` answers, this effect re-runs and unsubscribes — the choice wins.
  useEffect(() => {
    if (readTheme() !== null) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const follow = (event: MediaQueryListEvent) => setTheme(event.matches ? 'dark' : 'light')
    media.addEventListener('change', follow)
    return () => media.removeEventListener('change', follow)
  }, [theme])

  function flip() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    applyTheme(next)
    rememberTheme(next)
  }

  const dark = theme === 'dark'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      className={`theme-toggle${dark ? ' is-dark' : ''}`}
      // The joke is the whole budget for jokes on this page, and it is in a tooltip, where
      // nobody has to read it twice.
      title={dark ? 'Let there be light' : 'Turn the lights off'}
      onClick={flip}
    >
      <span className="sky" aria-hidden="true">
        <span className="stars">
          <span className="star" />
          <span className="star" />
          <span className="star" />
        </span>
        <span className="orb">
          <span className="crater" />
          <span className="crater" />
        </span>
      </span>
    </button>
  )
}

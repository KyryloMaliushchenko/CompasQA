import { useEffect, useEffectEvent, useRef, useState } from 'react'
import './ShortcutsHelp.css'

/**
 * "?" lists every key the page answers to.
 *
 * A shortcut nobody has been told about is a feature nobody has, and the place people look for
 * them — after GitHub, Gmail and Jira itself — is behind "?". Only keys that work are listed;
 * the browser's own Back and Forward are, because the page puts each story in the history.
 */
const SHORTCUTS: { keys: string[][]; what: string }[] = [
  { keys: [['/']], what: 'Put the cursor in the story search' },
  { keys: [['Ctrl', 'K'], ['⌘', 'K']], what: 'Jump to a story, a stage or an environment' },
  { keys: [['Enter']], what: 'In the search: open a key, a Jira link, a cycle key or a list of keys' },
  { keys: [['Enter']], what: "In a skill's field: copy the command" },
  { keys: [['Alt', '←'], ['Alt', '→']], what: 'The story before, and after — each one is a step in the history' },
  { keys: [['Esc']], what: 'Close a dialog' },
  { keys: [['?']], what: 'This list' },
]

export function ShortcutsHelp() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal()
    else if (!open && element.open) element.close()
  }, [open])

  // A question mark typed into a field is a question mark.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null
    if (event.key !== '?' || target?.closest('input, textarea, select, [contenteditable="true"]')) return
    event.preventDefault()
    setOpen((value) => !value)
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <dialog
      ref={dialog}
      className="dialog shortcuts"
      aria-labelledby="shortcuts-title"
      onClose={() => setOpen(false)}
      onClick={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      <div className="shortcuts-body">
        <h2 id="shortcuts-title">Keyboard shortcuts</h2>
        <dl>
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.what}>
              <dt>
                {shortcut.keys.map((combo, index) => (
                  <span key={index}>
                    {index > 0 && <span className="or"> or </span>}
                    {combo.map((key) => (
                      <kbd key={key}>{key}</kbd>
                    ))}
                  </span>
                ))}
              </dt>
              <dd>{shortcut.what}</dd>
            </div>
          ))}
        </dl>
        <form method="dialog">
          <button type="submit" className="action">
            Close
          </button>
        </form>
      </div>
    </dialog>
  )
}

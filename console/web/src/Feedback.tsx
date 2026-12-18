import { useId, useState } from 'react'
import { ABOUT_QA_COMPASS, issueLink, MAX_LINK, operatingSystem } from './feedback.ts'
import './Feedback.css'

/**
 * Feedback on QA Compass — the last thing on the page. It opens a GitHub issue, filled in with the
 * text, the version and the OS, in a new tab; nothing leaves this page by itself. The viewer reads
 * the issue there and posts it, or closes the tab.
 *
 * No story key goes with it, and the field says why: the issue is public, and the viewer's Jira
 * keys, links and colleagues' names belong to their company.
 */
export function Feedback() {
  const [text, setText] = useState('')
  const [openedAt, setOpenedAt] = useState<Date | null>(null)
  const fieldId = useId()
  const hintId = useId()

  const os = operatingSystem(navigator.userAgent)
  const link = issueLink(text, os)
  const empty = text.trim().length === 0
  const tooLong = link.length > MAX_LINK

  function open() {
    window.open(link, '_blank', 'noopener,noreferrer')
    setOpenedAt(new Date())
  }

  return (
    <section className="feedback" aria-labelledby="feedback-title">
      <h2 id="feedback-title">Feedback</h2>
      <p className="meta">
        Something missing, wrong or confusing? Write it here and GitHub opens in a new tab with an issue
        filled in — your text, QA Compass {ABOUT_QA_COMPASS.version} and {os}. Nothing is posted until you
        submit it there, and you need a GitHub account to do so.
      </p>
      <p className="meta">
        <strong>Issues are public.</strong> Leave out your company's ticket keys, links and people's names.
      </p>

      <div className="folder feedback-field">
        <label htmlFor={fieldId}>What would you like to say?</label>
        <textarea
          id={fieldId}
          rows={4}
          value={text}
          aria-describedby={hintId}
          onChange={(event) => {
            setText(event.target.value)
            setOpenedAt(null)
          }}
        />
      </div>

      <div className="feedback-actions">
        <button type="button" className="action primary" disabled={empty || tooLong} onClick={open}>
          Open an issue on GitHub
        </button>
        <span id={hintId} className={`meta feedback-count${tooLong ? ' over' : ''}`}>
          {tooLong
            ? 'Too long to pass in a link — shorten it here, and add the rest on GitHub.'
            : 'The first line becomes the title.'}
        </span>
      </div>

      {openedAt && (
        <p className="meta" role="status">
          Opened at {openedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} — post it on
          GitHub to send it. Your text stays here until you change it.
        </p>
      )}
    </section>
  )
}

import { useState } from 'react'
import type { TestManagement } from './issue.ts'
import { CAPABILITY_WORD, runToolCheck, type ToolCheckResult } from './toolCheck.ts'
import './ToolCheck.css'

type Capability = keyof TestManagement['can']

const OUTCOME = {
  passed: { word: 'passed', badge: 'done' },
  failed: { word: 'failed', badge: 'failed' },
  skipped: { word: 'not checked', badge: 'todo' },
} as const

/**
 * What an experimental tool waits for before this page reads it from the project, and the button
 * that does it: `tool:check` on this story, with the viewer's own key, changing nothing in the tool.
 * "No test cases" would be a statement about coverage nobody made.
 *
 * The result belongs to the card, not to this note: a check run from the Test cases stage also
 * answers for the Test runs stage, and a passing one makes this note go away. Each note shows the
 * line about its own read.
 */
export function ToolCheckNote({
  tool,
  projectKey,
  storyKey,
  capability,
  what,
  result,
  onChecked,
}: {
  tool: TestManagement
  projectKey: string
  storyKey: string
  capability: Capability
  what: string
  result: ToolCheckResult | null
  onChecked: (result: ToolCheckResult) => void
}) {
  return (
    <div>
      <p className="meta">
        QA Compass's {tool.label} support is experimental: it shows {what} once it has read real ones from your site. The
        check does that read here, with your key, and changes nothing in {tool.label}.
      </p>
      <ToolCheck projectKey={projectKey} story={storyKey} label={`Check with ${storyKey}`} result={result} only={capability} onResult={onChecked} />
    </div>
  )
}

/**
 * The check from the page: a button, and what it found read by read. With a story it tries that
 * one; without, the project's most recently updated stories. A failed check is an answer — the
 * agent's own words say what went wrong — and only a request that did not go through is an error.
 */
export function ToolCheck({
  projectKey,
  story,
  label,
  result,
  only,
  onResult,
}: {
  projectKey: string
  story?: string
  label: string
  result: ToolCheckResult | null
  /** Show only this read's line, where the note is about one read. */
  only?: Capability
  onResult: (result: ToolCheckResult) => void
}) {
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function check() {
    setRunning(true)
    setError(null)
    try {
      onResult(await runToolCheck(projectKey, story))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setRunning(false)
    }
  }

  const lines = (result?.capabilities ?? []).filter((entry) => !only || entry.capability === only)
  return (
    <div className="tool-check">
      <div className="tool-check-action">
        <button type="button" className="action" disabled={running} onClick={() => void check()}>
          {running ? 'Checking…' : result ? 'Check again' : label}
        </button>
        {running && <span className="meta">reading {story ?? 'recent stories'} — this can take a minute</span>}
      </div>
      <div aria-live="polite">
        {error && <p className="notice">{error}</p>}
        {!running && result?.problem && <p className="notice">{result.problem}</p>}
        {!running && lines.length > 0 && (
          <ul className="tool-check-results">
            {lines.map((entry) => (
              <li key={entry.capability}>
                <span className={`badge ${OUTCOME[entry.outcome].badge}`}>{OUTCOME[entry.outcome].word}</span>
                <strong>{CAPABILITY_WORD[entry.capability]}</strong> — {entry.detail}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

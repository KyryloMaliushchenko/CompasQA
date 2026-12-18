import { FIELD_LABEL, lineDiff, type RequirementChange, type RequirementChanges as Changes } from './requirementChanges.ts'
import type { AgentData } from './useAgentData.ts'
import './ChangedRequirements.css'

function shortDate(value: string): string {
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Says when the saved analysis was written against requirements that have since changed.
 *
 * The costliest quiet mistake in QA is testing against last week's acceptance criteria: the review
 * still reads well, its cases still look right, and nothing on the page says the ticket moved on.
 * This states it — which fields, how many edits, who made the last one and when — and shows the
 * net change from the text the analysis saw to the text there now. It does not say "re-run the
 * analysis": whether a reworded line changes the tests is the tester's call, and the button for
 * it is right above.
 *
 * Edits that only recoloured or re-spaced the text are named in one quiet line instead. PROJ's
 * stories are recoloured all the time while being written, and an alarm over a recolour is one
 * people learn to skip — after which they skip the real one too.
 */
export function ChangedRequirements({ state, savedAt }: { state: AgentData<Changes> | null; savedAt: string }) {
  if (!state || state.kind === 'loading') return null
  if (state.kind === 'error') {
    return (
      <p className="meta">
        Could not read the story's history to compare it with the analysis: {state.message}
      </p>
    )
  }
  const words = state.data.changes.filter((change) => !change.formattingOnly)
  const formatting = state.data.changes.filter((change) => change.formattingOnly)
  if (words.length === 0 && formatting.length === 0) return null

  return (
    <div className="changed-requirements">
      {words.length > 0 && (
        <div className="notice" role="status">
          <p>
            <strong>The requirements changed after this analysis.</strong> It was saved {shortDate(savedAt)}; the
            review and its suggested cases were written against the earlier text.
          </p>
          <ul>
            {words.map((change) => (
              <li key={change.field}>
                <ChangedField change={change} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {formatting.length > 0 && (
        <p className="meta">
          {formatting.map((change) => FIELD_LABEL[change.field]).join(' and ')}{' '}
          {formatting.length === 1 ? 'was' : 'were'} edited since, formatting only — the words are the same.
        </p>
      )}
    </div>
  )
}

function ChangedField({ change }: { change: RequirementChange }) {
  const diff = lineDiff(change.before, change.after)
  return (
    <details>
      <summary>
        <strong>{FIELD_LABEL[change.field]}</strong>{' '}
        <span className="meta">
          {change.edits} {change.edits === 1 ? 'edit' : 'edits'}, last {shortDate(change.lastEditedAt)}
          {change.lastEditedBy ? ` by ${change.lastEditedBy}` : ''}
        </span>
      </summary>
      {diff ? (
        <pre className="requirement-diff" aria-label={`What changed in the ${FIELD_LABEL[change.field].toLowerCase()}`}>
          {diff.map((line, index) =>
            line.kind === 'gap' ? (
              <span key={index} className="gap">
                {'  '}… {line.lines} unchanged {line.lines === 1 ? 'line' : 'lines'}
                {'\n'}
              </span>
            ) : (
              // The sign carries the meaning too, so the colour is never the only thing saying it.
              <span key={index} className={line.kind}>
                {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '− ' : '  '}
                {line.text}
                {'\n'}
              </span>
            ),
          )}
        </pre>
      ) : (
        <div className="requirement-both">
          <p className="meta">Too long to compare line by line here — both versions in full:</p>
          <pre>{change.before || '(empty)'}</pre>
          <pre>{change.after || '(empty)'}</pre>
        </div>
      )}
    </details>
  )
}

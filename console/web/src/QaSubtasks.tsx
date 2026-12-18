import { useState } from 'react'
import { KeyPreview } from './KeyPreview.tsx'
import { qaSubtaskLevel, type Issue, type QaRole, type Subtask } from './issue.ts'
import { Stage } from './Stage.tsx'
import { StatusBadge } from './StatusBadge.tsx'
import { postWrite, type WriteState } from './write.ts'

const QA_ROLES: { role: QaRole; label: string }[] = [
  { role: 'design', label: 'Design' },
  { role: 'execute', label: 'Execute' },
]

/** What jira:qa-subtasks printed, and what went wrong after the sub-tasks already existed. */
interface SubtasksEnsured {
  output: string
  /** Set when the run created them and then failed at something later — a refused transition. */
  problem: string | null
}

/**
 * The story's QA sub-tasks — and, where one is missing, the way to create it.
 *
 * Which sub-task is the design one and which the execution one comes from the agent's `qaRole`,
 * matched by the same code `jira:qa-subtasks` uses; the page never reads a title. The button is
 * offered only where the project keeps the convention and something is really missing: the
 * sub-task type, the two titles and the in-progress status live in the project's profile in the
 * agent, and a project without one is refused there rather than guessed at here.
 *
 * Creating them is idempotent — an existing sub-task is kept, and one that belongs to a colleague
 * keeps its assignee — so a second click repairs a half-finished run instead of making a twin.
 * Afterwards the list is re-read from Jira rather than patched from what the POST replied: what
 * this card says about a ticket should be what Jira says about it.
 *
 * Rendered with key={issue.key} so another story gets a fresh component rather than this one's list.
 */
export function QaSubtasks({ issue }: { issue: Issue }) {
  const [subtasks, setSubtasks] = useState<Subtask[]>(issue.subtasks)
  const [state, setState] = useState<WriteState<SubtasksEnsured>>({ kind: 'idle' })
  // The write went through but the card could not be brought up to date — two different things,
  // and saying only the first would leave "not found" sitting above a sub-task that now exists.
  const [unrefreshed, setUnrefreshed] = useState(false)

  if (!issue.project.qaSubtaskConvention) {
    return (
      <Stage id="stage-subtasks" title="QA sub-tasks">
        <p className="meta">{issue.project.key} does not keep QA sub-tasks, so there is nothing to look for here.</p>
      </Stage>
    )
  }

  // A sub-task has no sub-tasks of its own and an epic is above the stories that do, and
  // jira:qa-subtasks refuses both. Listing two roles as "not found" and offering a button that
  // cannot work — or, on an epic, one that files QA work where nobody looks — would be two wrong answers.
  const level = qaSubtaskLevel(issue)
  if (level) {
    return (
      <Stage id="stage-subtasks" title="QA sub-tasks">
        <p className="meta">
          {level === 'below'
            ? `${issue.key} is itself a ${issue.issueType} — QA sub-tasks hang off the story above it, so open that one.`
            : `${issue.key} (${issue.issueType}) sits above the stories — QA sub-tasks hang off each story under it, so open one of those.`}
        </p>
      </Stage>
    )
  }

  const missing = QA_ROLES.filter(({ role }) => !subtasks.some((subtask) => subtask.qaRole === role))
  const working = state.kind === 'working'

  async function refresh() {
    try {
      const response = await fetch(`/api/issue/${encodeURIComponent(issue.key)}`)
      const body = (await response.json()) as Partial<Issue>
      if (!response.ok || !Array.isArray(body.subtasks)) throw new Error('not read')
      setSubtasks(body.subtasks)
      setUnrefreshed(false)
    } catch {
      setUnrefreshed(true)
    }
  }

  async function create() {
    const what = missing.map(({ label }) => label.toLowerCase()).join(' and ')
    if (
      !window.confirm(
        `Create the ${what} QA sub-task${missing.length === 1 ? '' : 's'} on ${issue.key}?\n\n` +
          `They are named and typed by ${issue.project.key}'s own convention, assigned to you, and moved to ` +
          `the project's in-progress status.\n\n` +
          `A sub-task that already exists is kept — nothing is duplicated.`,
      )
    ) {
      return
    }
    setState({ kind: 'working' })
    try {
      const result = await postWrite<SubtasksEnsured>(`/api/issue/${encodeURIComponent(issue.key)}/qa-subtasks`, {})
      setState({ kind: 'done', result })
      await refresh()
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <Stage
      id="stage-subtasks"
      title="QA sub-tasks"
      chips={
        missing.length === 0 ? (
          <span className="chip">design and execute</span>
        ) : (
          <span className="badge missing">
            {missing.length === QA_ROLES.length ? 'neither created' : `${missing[0].label.toLowerCase()} missing`}
          </span>
        )
      }
    >
      <ul>
        {QA_ROLES.map(({ role, label }) => {
          const subtask = subtasks.find((item) => item.qaRole === role)
          return (
            <li key={role}>
              <span className="role">{label}</span>
              {subtask ? (
                <>
                  <KeyPreview issueKey={subtask.key}>
                    <a href={`${issue.project.site}/browse/${subtask.key}`} target="_blank" rel="noreferrer">
                      {subtask.key}
                    </a>
                  </KeyPreview>
                  <StatusBadge status={subtask.status} category={subtask.statusCategory} />
                </>
              ) : (
                <span className="badge missing">not found</span>
              )}
            </li>
          )
        })}
      </ul>

      {missing.length > 0 && (
        <div className="actions">
          <button type="button" className="action primary" onClick={create} disabled={working}>
            {working ? 'Creating…' : `Create the missing ${missing.length === 1 ? 'sub-task' : 'sub-tasks'}`}
          </button>
          <span className="meta">
            Named by {issue.project.key}'s convention, assigned to you and moved to its in-progress status. One that
            already exists is kept, not duplicated.
          </span>
        </div>
      )}

      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'done' && (
        <div role="status">
          {state.result.problem && (
            <p className="meta" role="alert">
              <span className="badge missing">not finished</span> {state.result.problem} — the sub-tasks above exist,
              so do not create them again; put the rest right in Jira.
            </p>
          )}
          {/* The agent's own account of what it created, moved and left alone. */}
          <pre className="preview">{state.result.output.trim()}</pre>
          {unrefreshed && (
            <p className="meta">Jira could not be read again just now — reload the page to see the list above change.</p>
          )}
        </div>
      )}
    </Stage>
  )
}

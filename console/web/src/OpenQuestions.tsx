import { useState } from 'react'
import { QUESTIONS_HEADING, type OpenQuestion } from './analysis.ts'
import type { IssueComment } from './issue.ts'
import { postWrite, useSelection, type WriteState } from './write.ts'

interface PostedResult {
  posted: number[]
  skipped: { id: number; reason: string }[]
  url: string | null
}

/**
 * The open questions the analysis raised, each one tickable, and one button that comments the
 * ticked ones on the story.
 *
 * Nobody is mentioned. Who should answer is a judgement about a team, and a wrong mention sends a
 * notification to a real person that cannot be taken back — so the card reminds the viewer to
 * ping whoever owns the ticket instead, and keeps reminding until somebody replies.
 */
export function OpenQuestions({
  issueKey,
  questions,
  comments,
}: {
  issueKey: string
  questions: OpenQuestion[]
  comments: IssueComment[]
}) {
  const { selected, toggle, setAll } = useSelection(questions.map((question) => question.id))
  const [state, setState] = useState<WriteState<PostedResult>>({ kind: 'idle' })

  const picked = questions.filter((question) => selected.has(question.id))
  const working = state.kind === 'working'
  // Posted earlier and still the last word on the ticket — the reminder outlives this page.
  const waiting = state.kind === 'done' ? 'just now' : askedAndUnanswered(comments)

  async function post() {
    const question =
      `Comment ${plural(picked.length, 'open question')} on ${issueKey}?\n\n` +
      'Everyone watching the ticket will see the comment. Nobody is mentioned, so remember to ' +
      'ping whoever should answer.'
    if (!window.confirm(question)) return
    setState({ kind: 'working' })
    try {
      setState({
        kind: 'done',
        result: await postWrite<PostedResult>(`/api/issue/${encodeURIComponent(issueKey)}/questions`, {
          ids: picked.map((item) => item.id),
        }),
      })
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <details className="picker">
      <summary>
        Open questions <span className="meta">({questions.length})</span>
      </summary>

      <label className="pick-all">
        <input
          type="checkbox"
          checked={picked.length === questions.length}
          ref={(input) => {
            if (input) input.indeterminate = picked.length > 0 && picked.length < questions.length
          }}
          onChange={(event) => setAll(event.target.checked)}
          disabled={working}
        />
        Select all
      </label>

      <ul className="pick questions">
        {questions.map((question) => (
          <li key={question.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.has(question.id)}
                onChange={() => toggle(question.id)}
                disabled={working}
              />
              <span className="row-id">#{question.id}</span>
              <QuestionText question={question} />
            </label>
          </li>
        ))}
      </ul>

      <div className="actions">
        <button type="button" className="action primary" onClick={post} disabled={working || !picked.length}>
          {working ? 'Commenting…' : `Comment ${plural(picked.length, 'question')} on ${issueKey}`}
        </button>
      </div>

      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'done' && <PostedReport result={state.result} />}
      {waiting && (
        <p className="notice" role="status">
          Nobody was mentioned in the comment{waiting === 'just now' ? '' : ` posted ${waiting}`}, and no one has
          commented since. <strong>Ping the BA or the reporter</strong> so the questions get answered.
        </p>
      )}
    </details>
  )
}

function PostedReport({ result }: { result: PostedResult }) {
  return (
    <p className="meta" role="status">
      {result.posted.length > 0 ? (
        <>
          <span className="badge done">{plural(result.posted.length, 'question')} commented</span>{' '}
          {result.url && (
            <a href={result.url} target="_blank" rel="noreferrer">
              Open the comment
            </a>
          )}
        </>
      ) : (
        <span className="badge">nothing new to ask</span>
      )}
      {result.skipped.length > 0 && ` · ${plural(result.skipped.length, 'question')} had been asked already`}
    </p>
  )
}

/** The bold lead-in as the question's name, the rest as a sentence, sub-bullets as their own list. */
function QuestionText({ question }: { question: OpenQuestion }) {
  const [first = '', ...rest] = question.text.split('\n')
  const body = question.title ? first.replace(/^\*\*.*?\*\*/, '') : first
  return (
    <span className="summary">
      {question.title && <strong>{question.title}</strong>}
      {withoutMarkdown(body)}
      {rest.length > 0 && (
        <ul>
          {rest.map((line, index) => (
            <li key={index}>{withoutMarkdown(line.replace(/^[-*]\s+/, ''))}</li>
          ))}
        </ul>
      )}
    </span>
  )
}

/** The emphasis markers the analysis writes; Jira renders them, this page shows the words. */
function withoutMarkdown(text: string): string {
  return text.replace(/\*\*|[*`]/g, '')
}

/**
 * When the story's newest comment is one of these asks, nobody has answered it yet. Only the last
 * comments are known (the agent returns twenty), which is as far back as a reminder is useful.
 */
function askedAndUnanswered(comments: IssueComment[]): string | null {
  const last = comments[comments.length - 1]
  if (!last?.text.includes(QUESTIONS_HEADING)) return null
  return new Date(last.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

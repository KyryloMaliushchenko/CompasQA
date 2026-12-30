import { useState, type FormEvent } from 'react'
import {
  CASE_FIELDS,
  FIELD_LABEL,
  fileIdentity,
  filesProblem,
  OUTCOME_WORD,
  OUTCOMES,
  REQUIRED_FIELDS,
  RUN_FIELDS,
  sendImport,
  type ColumnChoice,
  type ColumnField,
  type ColumnUse,
  type ImportAnswer,
  type ImportRead,
} from './csvImport.ts'
import type { Outcome } from './testRuns.ts'
import './CsvImport.css'

type Phase = { kind: 'idle' } | { kind: 'working'; what: string } | { kind: 'error'; text: string }

const plural = (count: number, word: string, many = `${word}s`) => `${count.toLocaleString('en')} ${count === 1 ? word : many}`

const when = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : `${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

/**
 * A project's test cases and runs from the CSV exports of the tool that keeps them — for a tool QA
 * Compass cannot ask. The files are read on this computer and the import is kept there; nothing is
 * sent to any service.
 *
 * A preview always comes first, and the import is offered only for exactly what was previewed: the
 * columns are matched by their names, and a wrong guess (the "Status" of a case taken for a result,
 * say) would read as coverage. Every column can be pointed at by hand, and the choice is kept in the
 * project's profile so the next import reads the same.
 */
export function CsvImport({
  projectKey,
  becomesCsv,
  onImported,
  onCancel,
}: {
  projectKey: string
  /** The project keeps its cases nowhere yet: importing says, from now on, that they come from CSV. */
  becomesCsv: boolean
  onImported: (line: string) => Promise<void>
  onCancel: () => void
}) {
  const [tool, setTool] = useState('')
  const [cases, setCases] = useState<File | null>(null)
  const [runs, setRuns] = useState<File[]>([])
  const [columns, setColumns] = useState<ColumnChoice>({})
  const [results, setResults] = useState<Record<string, Outcome>>({})
  const [answer, setAnswer] = useState<ImportAnswer | null>(null)
  const [previewedFor, setPreviewedFor] = useState<string | null>(null)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })

  const working = phase.kind === 'working'
  const notSendable = filesProblem(cases, runs)
  // What a preview was made of. The import is the same request without dryRun, so it is offered only
  // while nothing has changed since; anything changed is previewed again first.
  const asked = JSON.stringify({ files: [cases, ...runs].map((file) => file && fileIdentity(file)), columns, results, tool: tool.trim() })
  const current = previewedFor === asked

  async function send(dryRun: boolean) {
    if (!cases) return
    setPhase({ kind: 'working', what: dryRun ? 'Reading the files…' : `Importing ${projectKey}…` })
    try {
      const got = await sendImport({ project: projectKey, cases, runs, columns, results, tool, dryRun })
      if (got.ok && got.written) {
        const ran = got.runs.reduce((sum, run) => sum + run.results, 0)
        await onImported(
          `Imported ${plural(got.cases.count, 'test case')} of ${projectKey}, covering ${plural(got.cases.stories, 'story', 'stories')}` +
            (got.runs.length ? `, with ${plural(ran, 'result')}` : '') +
            `. Its stories show them now.`,
        )
        return
      }
      setAnswer(got)
      setPreviewedFor(asked)
      setPhase({ kind: 'idle' })
    } catch (error) {
      setPhase({ kind: 'error', text: error instanceof Error ? error.message : String(error) })
    }
  }

  const caseHeaders = answer ? (answer.ok ? answer.cases.headers : (answer.headers.cases ?? [])) : []
  const runHeaders = answer ? [...new Set((answer.ok ? answer.runs : answer.headers.runs).flatMap((run) => run.headers))] : []

  return (
    <div className="csv-import">
      <p className="meta prose">
        Export {projectKey}'s test cases as CSV from the tool that keeps them, with the column that names the Jira
        stories each one covers. For runs, add the results exports too: one file per run, or one with a run column. The
        files are read on this computer and the import is kept there only; nothing is sent to any service.
      </p>
      <form
        className="setup-form"
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          void send(true)
        }}
      >
        <label>
          <span>
            The tool <span className="meta">— optional; the name the page uses for it, such as TestRail</span>
          </span>
          <input value={tool} onChange={(event) => setTool(event.target.value)} maxLength={60} autoComplete="off" />
        </label>
        <label>
          Test cases export
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={(event) => setCases(event.target.files?.[0] ?? null)}
          />
        </label>
        <label>
          <span>
            Results exports <span className="meta">— optional; one or more</span>
          </span>
          <input
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            multiple
            onChange={(event) => setRuns([...(event.target.files ?? [])])}
          />
        </label>
        <div className="actions">
          <button type="submit" className="action" disabled={working || notSendable !== null}>
            {answer ? 'Preview again' : 'Preview'}
          </button>
          <button type="button" className="action ghost" onClick={onCancel} disabled={working}>
            Cancel
          </button>
        </div>
      </form>
      {cases && notSendable && <p className="notice">{notSendable}</p>}

      {answer && !answer.ok && (
        <p className="notice csv-problem" role="alert">
          {answer.problem}
          {answer.field && ` Choose the column for “${FIELD_LABEL[answer.field]}” below and preview again.`}
        </p>
      )}
      {answer?.ok && <ImportSummary read={answer} />}

      {answer && (
        <fieldset className="csv-columns" disabled={working}>
          <legend>Which column holds what</legend>
          {CASE_FIELDS.map((field) => (
            <ColumnRow
              key={field}
              field={field}
              headers={caseHeaders}
              named={columns}
              used={answer.ok ? answer.cases.columns[field] : undefined}
              saved={answer.ok ? undefined : answer.saved?.columns[field]}
              flagged={!answer.ok && answer.field === field}
              onChoose={(choice) => setColumns(chosen(columns, field, choice))}
            />
          ))}
          {runHeaders.length > 0 &&
            RUN_FIELDS.map((field) => (
              <ColumnRow
                key={field}
                field={field}
                headers={runHeaders}
                named={columns}
                used={answer.ok ? firstUse(answer, field) : undefined}
                saved={answer.ok ? undefined : answer.saved?.columns[field]}
                flagged={!answer.ok && answer.field === field}
                onChoose={(choice) => setColumns(chosen(columns, field, choice))}
              />
            ))}
        </fieldset>
      )}

      {answer?.ok && answer.results.length > 0 && (
        <fieldset className="csv-results" disabled={working}>
          <legend>What each result counts as</legend>
          {answer.results.map((result) => {
            const outcome = results[result.name] ?? result.outcome
            return (
              <label key={result.name} className="csv-row">
                <span>
                  <strong>{result.name}</strong> <span className="meta">× {result.count.toLocaleString('en')}</span>
                </span>
                <select
                  value={outcome}
                  onChange={(event) => setResults({ ...results, [result.name]: event.target.value as Outcome })}
                >
                  {OUTCOMES.map((option) => (
                    <option key={option} value={option}>
                      {OUTCOME_WORD[option]}
                    </option>
                  ))}
                </select>
                {result.name in results ? (
                  <span className="badge todo">you chose</span>
                ) : outcome === 'other' ? (
                  <span className="badge missing">check it</span>
                ) : (
                  <span />
                )}
              </label>
            )
          })}
          {answer.resultWordCount > answer.results.length && (
            <p className="notice">
              And {plural(answer.resultWordCount - answer.results.length, 'more word')}. A tool writes its results in a
              handful of words, so the column taken for the result most likely holds something else: choose the right one
              above.
            </p>
          )}
        </fieldset>
      )}

      {answer?.ok && (
        <div className="csv-commit">
          <p className="meta">
            {answer.replaces
              ? `This replaces the import of ${when(answer.replaces)}.`
              : `This is the first import of ${projectKey} on this computer.`}
            {becomesCsv && ` ${projectKey}'s profile will then say its test cases come from CSV exports.`}
            {!current && ' Something changed since the preview: preview again before importing.'}
          </p>
          <div className="actions">
            <button type="button" className="action primary" disabled={working || !current} onClick={() => void send(false)}>
              Import {plural(answer.cases.count, 'test case')}
            </button>
          </div>
        </div>
      )}

      {phase.kind === 'working' && (
        <p className="meta" role="status">
          {phase.what}
        </p>
      )}
      {phase.kind === 'error' && (
        <p className="notice" role="alert">
          {phase.text}
        </p>
      )}
    </div>
  )
}

/** The columns chosen here with one field's choice changed; `undefined` hands it back to the agent. */
function chosen(columns: ColumnChoice, field: ColumnField, choice: string | null | undefined): ColumnChoice {
  const next = { ...columns }
  if (choice === undefined) delete next[field]
  else next[field] = choice
  return next
}

/** A result field's column as the first results file that has one used it. */
function firstUse(read: ImportRead, field: (typeof RUN_FIELDS)[number]): ColumnUse | null {
  return read.runs.find((run) => run.columns[field])?.columns[field] ?? null
}

const HOW: Record<ColumnUse['how'], { word: string; tone: string }> = {
  named: { word: 'you chose', tone: 'todo' },
  saved: { word: 'from the profile', tone: 'done' },
  guessed: { word: 'guessed — check it', tone: 'missing' },
}

/**
 * One field and the column it is read from. Its value is the column chosen here, else the one the
 * agent used (or, when it could not read the files, the one the profile names); "find it" hands
 * the choice back to the agent.
 */
function ColumnRow({
  field,
  headers,
  named,
  used,
  saved,
  flagged,
  onChoose,
}: {
  field: ColumnField
  headers: string[]
  named: ColumnChoice
  /** The column the preview used: null for none; undefined when there was no preview to use one. */
  used: ColumnUse | null | undefined
  /** The profile's column, for when the files could not be read. */
  saved: string | null | undefined
  /** The field the agent's refusal is about. */
  flagged: boolean
  onChoose: (choice: string | null | undefined) => void
}) {
  const required = REQUIRED_FIELDS.has(field)
  const isNamed = Object.hasOwn(named, field)
  const header = isNamed ? named[field] : used !== undefined ? (used?.header ?? null) : saved
  const value = header === undefined ? 'find' : header === null ? 'none' : `h:${header}`
  const options = header && !headers.includes(header) ? [...headers, header] : headers
  // Said only of a column that is there: "none" and "find it" speak for themselves.
  const how = !header ? null : isNamed ? HOW.named : used ? HOW[used.how] : used === undefined ? HOW.saved : null

  return (
    <label className={flagged ? 'csv-row flagged' : 'csv-row'}>
      <span>
        {FIELD_LABEL[field]} {required && <span className="meta">— needed</span>}
      </span>
      <select
        value={value}
        onChange={(event) => {
          const picked = event.target.value
          onChoose(picked === 'find' ? undefined : picked === 'none' ? null : picked.slice(2))
        }}
      >
        <option value="find">Let QA Compass find it</option>
        {!required && <option value="none">The file has none</option>}
        {options.map((option) => (
          <option key={option} value={`h:${option}`}>
            {option}
            {headers.includes(option) ? '' : ' (not in this file)'}
          </option>
        ))}
      </select>
      {flagged ? (
        <span className="badge failed">change this</span>
      ) : how ? (
        <span className={`badge ${how.tone}`}>{how.word}</span>
      ) : (
        <span />
      )}
    </label>
  )
}

function ImportSummary({ read }: { read: ImportRead }) {
  const { cases } = read
  return (
    <div className="csv-summary">
      <p>
        <strong>{cases.file}</strong>: {plural(cases.count, 'test case')}, covering{' '}
        {plural(cases.stories, 'story', 'stories')} of {read.project}.
      </p>
      <ul className="meta">
        {cases.rowsWithoutKey > 0 && <li>Rows without a case id, read as steps of the case above: {cases.rowsWithoutKey.toLocaleString('en')}.</li>}
        {cases.withoutStory > 0 && <li>Cases that name no story — kept, and shown on none: {cases.withoutStory.toLocaleString('en')}.</li>}
        {cases.linksDropped > 0 && <li>Links left out because they are not http(s) addresses: {cases.linksDropped.toLocaleString('en')}.</li>}
      </ul>
      {read.runs.map((run) => (
        <div key={run.file}>
          <p>
            <strong>{run.file}</strong>: {plural(run.results, 'result')}
            {run.wholeFileRun && `, all in one run named "${run.wholeFileRun}" — the file has no run column`}.
          </p>
          {run.unknownCaseCount > 0 && (
            <ul className="meta">
              <li>
                Results left out because their case is not in the cases export: {run.unknownCaseCount.toLocaleString('en')} (
                {run.unknownCases.slice(0, 5).join(', ')}
                {run.unknownCaseCount > 5 ? ', …' : ''}).
              </li>
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

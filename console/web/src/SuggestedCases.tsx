import { useState } from 'react'
import type { TestManagement } from './issue.ts'
import type { SuggestedTestCase } from './analysis.ts'
import { readFolder, rememberFolder } from './qmetryFolder.ts'
import { postWrite, useSelection, type WriteState } from './write.ts'

/** What the agent recorded for every case that exists in QMetry after the run. */
interface CreatedTestCase {
  key: string
  summary: string
  folderPath?: string
  /** The case exists but its steps or its Jira link failed — it is repaired, never re-created. */
  problem?: string
}

interface CreateResult {
  created: CreatedTestCase[]
  output: string
}

/**
 * The test cases the analysis suggested, each one tickable, and one button that creates the
 * ticked ones in QMetry. The folder is named by the viewer: the page never guesses where a
 * team's cases belong, and the agent refuses a path that does not exist rather than creating it.
 */
export function SuggestedCases({
  issueKey,
  projectKey,
  testManagement,
  cases,
  onCreated,
}: {
  issueKey: string
  projectKey: string
  /** Creating them is offered only where the project's tool can take them; export is offered always. */
  testManagement: TestManagement
  cases: SuggestedTestCase[]
  onCreated: () => void
}) {
  const { selected, toggle, setAll } = useSelection(cases.map((testCase) => testCase.id))
  const [folder, setFolder] = useState(readFolder)
  const [state, setState] = useState<WriteState<CreateResult>>({ kind: 'idle' })

  const picked = cases.filter((testCase) => selected.has(testCase.id))
  const working = state.kind === 'working'
  const canCreate = testManagement.can.createCases
  // Every case is the default and needs no list; a selection is named, so the file holds what is ticked.
  const exportUrl =
    `/api/issue/${encodeURIComponent(issueKey)}/analysis/export.csv` +
    (picked.length < cases.length ? `?only=${picked.map((testCase) => testCase.id).join(',')}` : '')
  const exportLink = picked.length ? (
    <a className={canCreate ? 'action ghost' : 'action primary'} href={exportUrl} download>
      Export {plural(picked.length, 'case')} as CSV
    </a>
  ) : (
    <button type="button" className="action" disabled>
      Export as CSV
    </button>
  )

  async function create() {
    const path = folder.trim()
    const question =
      `Create ${plural(picked.length, 'test case')} in QMetry?\n\n` +
      `Folder: ${path}\n\n` +
      'They are created in the project\'s review status and linked to ' +
      `${issueKey}. The folder must already exist.`
    if (!window.confirm(question)) return
    rememberFolder(path)
    setState({ kind: 'working' })
    try {
      const result = await postWrite<CreateResult>(`/api/issue/${encodeURIComponent(issueKey)}/test-cases`, {
        ids: picked.map((testCase) => testCase.id),
        folderPath: path,
      })
      setState({ kind: 'done', result })
      // The Test cases stage reads QMetry again, so the new cases appear there with their links.
      if (result.created.length) onCreated()
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <details className="picker">
      <summary>
        Suggested test cases <span className="meta">({cases.length})</span>
      </summary>

      <label className="pick-all">
        <input
          type="checkbox"
          checked={picked.length === cases.length}
          ref={(input) => {
            if (input) input.indeterminate = picked.length > 0 && picked.length < cases.length
          }}
          onChange={(event) => setAll(event.target.checked)}
          disabled={working}
        />
        Select all
      </label>

      <ul className="pick">
        {cases.map((testCase) => (
          <li key={testCase.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.has(testCase.id)}
                onChange={() => toggle(testCase.id)}
                disabled={working}
              />
              <span className="row-id">#{testCase.id}</span>
              <span className="summary">{testCase.title}</span>
              <span className="meta">
                {testCase.type} · {testCase.priority} · {plural(testCase.steps.length, 'step')}
              </span>
            </label>
          </li>
        ))}
      </ul>

      {!canCreate && (
        <>
          <p className="meta">
            {projectKey} keeps its test cases in {testManagement.label}. Export them as CSV — one row per step — and
            import them where your team keeps its cases: it is made for the step-per-row import of Xray, Zephyr Scale and TestRail.
          </p>
          <div className="actions">{exportLink}</div>
        </>
      )}

      {canCreate && (
        <>
          <div className="actions">
            <label className="folder">
              QMetry folder{' '}
              <input
                value={folder}
                onChange={(event) => setFolder(event.target.value)}
                placeholder="QA / Payments / Release 25"
                size={34}
                disabled={working}
              />
            </label>
            <button type="button" className="action primary" onClick={create} disabled={working || !picked.length || !folder.trim()}>
              {working ? 'Creating…' : `Create ${plural(picked.length, 'case')} in QMetry`}
            </button>
            {exportLink}
          </div>
          <p className="meta">The folder has to exist already — a path with a typo is refused, not created.</p>
        </>
      )}

      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {state.kind === 'done' && <CreateReport result={state.result} />}
    </details>
  )
}

function CreateReport({ result }: { result: CreateResult }) {
  if (!result.created.length) {
    return (
      <p className="meta" role="alert">
        Nothing was created. {result.output}
      </p>
    )
  }
  const incomplete = result.created.filter((testCase) => testCase.problem)
  return (
    <div role="status">
      <p className="meta">
        <span className="badge done">{plural(result.created.length, 'case')} created</span>{' '}
        {result.created[0]?.folderPath && `in ${result.created[0].folderPath}`}
      </p>
      <ul className="cases">
        {result.created.map((testCase) => (
          <li key={testCase.key}>
            {testCase.key}
            <span className="summary">{testCase.summary}</span>
            {testCase.problem && <span className="badge missing">{testCase.problem}</span>}
          </li>
        ))}
      </ul>
      {incomplete.length > 0 && (
        <p className="meta" role="alert">
          {plural(incomplete.length, 'case')} exist but {incomplete.length === 1 ? 'is' : 'are'} incomplete — repair{' '}
          {incomplete.length === 1 ? 'it' : 'them'} in QMetry rather than creating {incomplete.length === 1 ? 'it' : 'them'}{' '}
          again.
        </p>
      )}
    </div>
  )
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

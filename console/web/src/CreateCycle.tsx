import { useMemo, useState } from 'react'
import { placeRun, prefixOf, proposeCycleName, type RunPlacement } from './cycleNaming.ts'
import { FolderPicker, type Folder } from './FolderPicker.tsx'
import { readCycleDefaults, rememberCycleDefaults } from './qmetryFolder.ts'
import type { TestCase } from './testCases.ts'
import type { TestRuns } from './testRuns.ts'
import type { AgentData } from './useAgentData.ts'
import { postWrite, useSelection, type WriteState } from './write.ts'

/** QMetry's own priority vocabulary, which the agent maps to the project's ids. */
const PRIORITIES = ['Blocker', 'High', 'Medium', 'Low'] as const

interface CycleCreated {
  output: string
  result: {
    cycle: { key: string; summary: string; url: string | null }
    testPlan: { key: string; summary: string; url: string | null; created: boolean } | null
    /** The keys that were asked for — what the viewer ticked. */
    requested: string[]
    linked: string[]
    notLinked: string[]
    /** Everything the cycle really holds afterwards, which is not the same thing. */
    inCycle: string[]
    /** What QMetry put in by itself when the cycle was linked to the story. */
    addedByIssueLink: string[]
    linkedToIssues: string[]
  } | null
}

/**
 * Builds a QMetry test cycle out of the story's test cases.
 *
 * The four names and paths start filled in, and none of them is a convention this page invented:
 * the run number and the prefix come from the cycles this story has really run in, the plan is
 * named after the story because that is the agent's own rule, and the two folders are where this
 * browser last created a cycle and a plan. Every one of them says where it came from and stays
 * editable — what the viewer actually used is what gets remembered for the next story.
 *
 * See cycleNaming.ts for the parsing, and qmetryFolder.ts for what is kept per project.
 */
export function CreateCycle({
  issueKey,
  storySummary,
  projectKey,
  testCases,
  executionSubtask,
  jiraPriority,
  runs,
  onCreated,
}: {
  issueKey: string
  storySummary: string
  projectKey: string
  testCases: TestCase[]
  executionSubtask: string | null
  jiraPriority: string | null
  runs: AgentData<TestRuns>
  onCreated: () => void
}) {
  // Test case keys are QMetry's, not Jira's, so the selection is by key rather than by row number.
  const byIndex = testCases.map((testCase, index) => ({ index, testCase }))
  const { selected, toggle, setAll } = useSelection(byIndex.map((row) => row.index))
  const [defaults] = useState(() => readCycleDefaults(projectKey))

  const placement = useMemo(() => (runs.kind === 'loaded' ? placeRun(runs.data.cycles) : null), [runs])
  // The story's own runs are the better source; this browser's last cycle is the fallback.
  const prefix = placement && placement.prefix !== '' ? placement.prefix : defaults.prefix
  const proposed = placement ? proposeCycleName(prefix, placement, storySummary) : ''

  // null is "nobody has typed here yet", which is what makes the field show the proposal — and
  // what stops a late QMetry answer overwriting a name the viewer has already written.
  const [typedSummary, setTypedSummary] = useState<string | null>(null)
  const summary = typedSummary ?? proposed
  const [folder, setFolder] = useState<Folder | null>(defaults.cycleFolder)
  const [withPlan, setWithPlan] = useState(true)
  const [planSummary, setPlanSummary] = useState(storySummary)
  const [planFolder, setPlanFolder] = useState<Folder | null>(defaults.planFolder)
  const [priority, setPriority] = useState<string>(
    jiraPriority && (PRIORITIES as readonly string[]).includes(jiraPriority) ? jiraPriority : 'Medium',
  )
  const [reportToJira, setReportToJira] = useState(true)
  const [state, setState] = useState<WriteState<CycleCreated>>({ kind: 'idle' })
  const [preview, setPreview] = useState<WriteState<CycleCreated>>({ kind: 'idle' })

  const picked = byIndex.filter((row) => selected.has(row.index)).map((row) => row.testCase)
  const working = state.kind === 'working' || preview.kind === 'working'
  const ready = picked.length > 0 && summary.trim() !== '' && (!withPlan || planSummary.trim() !== '')

  /** What the request looks like — the same body for the preview and for the real thing. */
  function body(dryRun: boolean) {
    return {
      testCaseKeys: picked.map((testCase) => testCase.key),
      summary: summary.trim(),
      folderId: folder?.id ?? null,
      priority,
      plan: withPlan ? { summary: planSummary.trim(), folderId: planFolder?.id ?? null } : null,
      executionSubtask,
      reportToJira,
      dryRun,
    }
  }

  // Creating a cycle and a plan is the heaviest thing this page does, and only the agent can say
  // whether the plan will be created or an existing one reused. No confirmation: it creates nothing.
  async function showPreview() {
    setPreview({ kind: 'working' })
    try {
      setPreview({
        kind: 'done',
        result: await postWrite<CycleCreated>(`/api/issue/${encodeURIComponent(issueKey)}/cycle`, body(true)),
      })
    } catch (error) {
      setPreview({ kind: 'error', message: (error as Error).message })
    }
  }

  async function create() {
    const question =
      `Create a QMetry test cycle with ${plural(picked.length, 'test case')}?\n\n` +
      `Name: ${summary.trim()}\n` +
      `Folder: ${folder ? folder.path : 'the project root'}\n` +
      `Test plan: ${withPlan ? planSummary.trim() : 'none'}\n` +
      `Plan folder: ${withPlan ? (planFolder ? planFolder.path : 'the project root') : '—'}\n` +
      `Priority: ${priority}\n\n` +
      (reportToJira ? `It is then commented on ${issueKey}.` : 'Nothing is commented in Jira.')
    if (!window.confirm(question)) return
    setState({ kind: 'working' })
    try {
      const result = await postWrite<CycleCreated>(`/api/issue/${encodeURIComponent(issueKey)}/cycle`, body(false))
      setState({ kind: 'done', result })
      if (result.result) {
        // Learn from what was really created, not from what was offered: the next story in this
        // project starts from the prefix and the folders a cycle actually landed in.
        rememberCycleDefaults(projectKey, {
          prefix: prefixOf(summary.trim()) || defaults.prefix,
          cycleFolder: folder,
          planFolder: withPlan ? planFolder : defaults.planFolder,
        })
        onCreated()
      }
    } catch (error) {
      setState({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <details className="picker">
      <summary>
        Create a test cycle <span className="meta">({testCases.length} linked cases)</span>
      </summary>

      <label className="pick-all">
        <input
          type="checkbox"
          checked={picked.length === testCases.length}
          ref={(input) => {
            if (input) input.indeterminate = picked.length > 0 && picked.length < testCases.length
          }}
          onChange={(event) => setAll(event.target.checked)}
          disabled={working}
        />
        Select all
      </label>

      <ul className="pick keys">
        {byIndex.map(({ index, testCase }) => (
          <li key={testCase.key}>
            <label>
              <input
                type="checkbox"
                checked={selected.has(index)}
                onChange={() => toggle(index)}
                disabled={working}
              />
              <span className="row-id">{testCase.key}</span>
              <span className="summary">{testCase.summary}</span>
              {testCase.status && <span className="badge">{testCase.status}</span>}
            </label>
          </li>
        ))}
      </ul>

      {/* Ticking a few of the cases does not build a cycle of a few. The cycle is linked to the
          story so the run can be traced back to it, and QMetry answers an issue link by syncing
          every case linked to that issue into the cycle. Saying so here is the difference between
          a form that lies and one that explains; the result below then offers to undo that part. */}
      {picked.length < testCases.length && (
        <p className="notice" role="status">
          <strong>Unticking does not keep a case out of the cycle.</strong> It is linked to {issueKey}
          {executionSubtask && ` and ${executionSubtask}`} so the run can be traced back, and QMetry answers that by
          putting every case linked to {executionSubtask ? 'them' : issueKey} into it — cases another team wrote
          included. Create it, then take the extra ones out from the result below.
        </p>
      )}

      <div className="cycle-form">
        <WhichRun runs={runs} placement={placement} issueKey={issueKey} />

        <label className="folder">
          Cycle name{' '}
          <input
            className="long-name"
            value={summary}
            onChange={(event) => setTypedSummary(event.target.value)}
            placeholder={placement ? 'the way your team names cycles' : 'waiting for QMetry…'}
            disabled={working}
          />
        </label>
        {placement && prefix === '' && (
          <p className="meta field-note">
            No prefix to go on — neither this story nor your last cycle in {projectKey} has one. Put whatever your
            team writes in front of <code>RUN_</code> at the start of the name; it is kept for the next story.
          </p>
        )}
        <FolderPicker kind="cycle" label="Cycle folder" value={folder} onChange={setFolder} disabled={working} />

        <label className="review">
          Priority{' '}
          <select value={priority} onChange={(event) => setPriority(event.target.value)} disabled={working}>
            {PRIORITIES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          {jiraPriority && <span className="meta">the story is {jiraPriority} in Jira</span>}
        </label>

        <label className="pick-all">
          <input
            type="checkbox"
            checked={withPlan}
            onChange={(event) => setWithPlan(event.target.checked)}
            disabled={working}
          />
          Put it in a test plan
        </label>
        {withPlan && (
          <>
            <label className="folder">
              Plan name{' '}
              <input
                className="long-name"
                value={planSummary}
                onChange={(event) => setPlanSummary(event.target.value)}
                placeholder="the plan holds this story's runs together"
                disabled={working}
              />
            </label>
            <p className="meta field-note">
              The summary of {issueKey} — the plan carries the story, the cycle carries the run number.
            </p>
            <FolderPicker
              kind="plan"
              label="Plan folder"
              value={planFolder}
              onChange={setPlanFolder}
              disabled={working}
            />
          </>
        )}

        <label className="pick-all">
          <input
            type="checkbox"
            checked={reportToJira}
            onChange={(event) => setReportToJira(event.target.checked)}
            disabled={working}
          />
          Comment the cycle on {issueKey}
          {executionSubtask && ` and write it into ${executionSubtask}`}
        </label>

        <div className="actions">
          <button type="button" className="action ghost" onClick={showPreview} disabled={working || !ready}>
            {preview.kind === 'working' ? 'Checking…' : 'Preview'}
          </button>
          <button type="button" className="action primary" onClick={create} disabled={working || !ready}>
            {state.kind === 'working' ? 'Creating…' : `Create a cycle with ${plural(picked.length, 'case')}`}
          </button>
        </div>
      </div>

      {preview.kind === 'error' && (
        <p className="meta" role="alert">
          {preview.message}
        </p>
      )}
      {preview.kind === 'done' && (
        <pre className="preview" role="status">
          {preview.result.output.trim()}
        </pre>
      )}

      <p className="meta">
        A plan that already carries this name is the story's plan from an earlier run — the new cycle is linked into
        it instead of a twin being created. The fix version and sprint come off {issueKey} itself.
      </p>

      {state.kind === 'error' && (
        <p className="meta" role="alert">
          {state.message}
        </p>
      )}
      {/* Removing what QMetry added changes the cycle, so the runs stage has to read it again. */}
      {state.kind === 'done' && <CycleReport created={state.result} onChanged={onCreated} />}
    </details>
  )
}

/**
 * Which run this would be, and what it is counted from. Only cycles named as numbered runs count:
 * a release-wide UAT that happens to hold this story's cases is somebody else's cycle, and
 * numbering the story's next run after it would be wrong — so those are listed separately rather
 * than quietly dropped.
 */
function WhichRun({
  runs,
  placement,
  issueKey,
}: {
  runs: AgentData<TestRuns>
  placement: RunPlacement | null
  issueKey: string
}) {
  if (runs.kind === 'loading') {
    return <p className="meta">Reading QMetry for this story's earlier runs…</p>
  }
  if (runs.kind === 'error' || !placement) {
    return (
      <p className="meta" role="alert">
        The earlier runs could not be read{runs.kind === 'error' ? ` — ${runs.message}` : ''}. Nothing is proposed
        below: check in QMetry which run this is before you name it.
      </p>
    )
  }
  return (
    <div className="which-run">
      <p>
        <span className="badge progress">Run {String(placement.number).padStart(placement.width, '0')}</span>{' '}
        <span className="meta">
          {placement.previous.length === 0
            ? `${issueKey} has no numbered run yet.`
            : `${issueKey} already has ${plural(placement.previous.length, 'numbered run')}.`}
        </span>
      </p>
      {placement.previous.length > 0 && (
        <ul className="pick keys">
          {placement.previous.map((run) => (
            <li key={run.key}>
              <span className="row-id">{run.key}</span>
              <span className="summary">{run.summary}</span>
            </li>
          ))}
        </ul>
      )}
      {placement.others.length > 0 && (
        <p className="meta">
          Its cases also appear in {plural(placement.others.length, 'cycle')} that is not a numbered run (
          {placement.others.map((cycle) => cycle.key).join(', ')}) — not counted here, because those belong to a
          release rather than to {issueKey}.
        </p>
      )}
    </div>
  )
}

/**
 * What the cycle really holds — not what was asked for.
 *
 * The two numbers differ whenever the cycle is linked to an issue, and the agent is the one that
 * knows by how much: it reads the cycle back *after* the issue link and reports the difference as
 * `addedByIssueLink`. Showing only the requested count is what made a cycle of five look created
 * while the team opened one of forty.
 *
 * Taking them out again is offered here and nowhere else. A cycle a minute old has been executed
 * by nobody, so a case leaving it loses nothing; the same button beside a run in progress would
 * throw away somebody's Pass or Fail along with the case. The same command exists in the agent
 * for a cycle that is already being run, where a person can weigh that.
 */
function CycleReport({ created, onChanged }: { created: CycleCreated; onChanged: () => void }) {
  const [removal, setRemoval] = useState<WriteState<{ output: string }>>({ kind: 'idle' })

  if (!created.result) {
    return (
      <p className="meta" role="alert">
        No cycle was created. {created.output}
      </p>
    )
  }
  const { cycle, testPlan, requested, linked, notLinked, inCycle, addedByIssueLink, linkedToIssues } = created.result
  const extras = addedByIssueLink ?? []
  const held = inCycle?.length ?? linked.length
  const picked =
    linked.length === (requested?.length ?? linked.length)
      ? `the ${linked.length} you picked`
      : `${linked.length} of the ${requested!.length} you picked`
  const removed = removal.kind === 'done'

  async function removeExtras() {
    if (
      !window.confirm(
        `Take ${plural(extras.length, 'test case')} out of ${cycle.key}?\n\n` +
          `${extras.join(', ')}\n\n` +
          `They stay in QMetry and stay linked to the story — only this cycle stops holding them. ` +
          `The cycle keeps the ${plural(linked.length, 'case')} you picked.`,
      )
    ) {
      return
    }
    setRemoval({ kind: 'working' })
    try {
      const result = await postWrite<{ output: string }>(`/api/cycle/${encodeURIComponent(cycle.key)}/unlink`, {
        testCaseKeys: extras,
      })
      setRemoval({ kind: 'done', result })
      onChanged()
    } catch (error) {
      setRemoval({ kind: 'error', message: (error as Error).message })
    }
  }

  return (
    <div role="status">
      <p className="meta">
        <span className="badge done">{cycle.key} created</span> {cycle.summary}{' '}
        {cycle.url && (
          <a href={cycle.url} target="_blank" rel="noreferrer">
            Open in QMetry
          </a>
        )}
      </p>
      {testPlan && (
        <p className="meta">
          Test plan {testPlan.key} — {testPlan.created ? 'created' : 'an existing one, reused'} · {testPlan.summary}
        </p>
      )}
      {/* Past tense once some have been taken out again, or this line and the agent's account
          below it would stand side by side giving two different counts for the same cycle. */}
      {removed ? (
        <p className="meta">
          It was created holding {plural(held, 'case')} — {picked} and {plural(extras.length, 'case')} QMetry added.
          What it holds now:
        </p>
      ) : (
        <p className="meta">
          {plural(held, 'case')} in the cycle — {picked}
          {extras.length > 0 && `, plus ${plural(extras.length, 'case')} QMetry added itself`}.
        </p>
      )}
      {notLinked.length > 0 && (
        <p className="meta" role="alert">
          <span className="badge missing">{plural(notLinked.length, 'case')} did not link</span> {notLinked.join(', ')}{' '}
          — add them in QMetry rather than creating the cycle again.
        </p>
      )}

      {extras.length > 0 && !removed && (
        <div className="added-cases">
          <p className="meta">
            <span className="badge missing">{plural(extras.length, 'case')} added by QMetry</span> linking the cycle to{' '}
            {(linkedToIssues ?? []).join(', ') || 'the story'} added every case already linked there, whoever wrote
            them: {extras.join(', ')}.
          </p>
          <div className="actions">
            <button type="button" className="action primary" onClick={removeExtras} disabled={removal.kind === 'working'}>
              {removal.kind === 'working' ? 'Removing…' : `Take ${plural(extras.length, 'case')} out of ${cycle.key}`}
            </button>
            <span className="meta">
              Or keep them, and the cycle is this story's full coverage. Nothing is deleted either way — a case taken
              out stays in QMetry and stays linked to the story.
            </span>
          </div>
        </div>
      )}
      {removal.kind === 'error' && (
        <p className="meta" role="alert">
          {removal.message}
        </p>
      )}
      {/* The agent reads the cycle back after unlinking and says what it holds; that is the answer
          worth showing, not this page's arithmetic about what it should hold. */}
      {removal.kind === 'done' && <pre className="preview">{removal.result.output.trim()}</pre>}
    </div>
  )
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

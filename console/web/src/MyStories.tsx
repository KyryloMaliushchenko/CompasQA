import { useEffect, useState } from 'react'
import { NeedsAttention, type AttentionItem } from './NeedsAttention.tsx'
import { StatusBadge } from './StatusBadge.tsx'
import { useAgentData } from './useAgentData.ts'
import './MyStories.css'

// The agent's qa:attention output: the same rows qa:my-stories prints, and what of them is
// unfinished. One read for both blocks — two commands would sweep Jira and QMetry twice for the
// same stories, and the rail would ask QMetry once per story for each of them.
interface MyStory {
  key: string
  summary: string
  status: string
  statusCategory: string | null
  qaSubtasks: { key: string; role: 'design' | 'execute'; status: string; statusCategory: string | null }[]
  analysis: { saved: boolean; openQuestions?: number | null }
  testCases: { total: number; byStatus: { name: string; count: number }[] } | null
}

interface MyStoriesData {
  project: string
  truncated: boolean
  items: AttentionItem[]
  stories: MyStory[]
}

const ROLE_LABEL = { design: 'Design', execute: 'Execute' } as const

// Refresh remounts the list, so it asks the agent again after something changed in Jira.
export function MyStories({
  onOpen,
  onLoaded,
}: {
  onOpen: (key: string, from?: HTMLElement | null, stage?: string) => void
  /** The stories once read — the command palette offers them too, without asking Jira again. */
  onLoaded?: (stories: { key: string; summary: string }[]) => void
}) {
  const [version, setVersion] = useState(0)
  return (
    <MyStoriesList
      key={version}
      onOpen={onOpen}
      onLoaded={onLoaded}
      onRefresh={() => setVersion((value) => value + 1)}
    />
  )
}

function MyStoriesList({
  onOpen,
  onLoaded,
  onRefresh,
}: {
  onOpen: (key: string, from?: HTMLElement | null, stage?: string) => void
  onLoaded?: (stories: { key: string; summary: string }[]) => void
  onRefresh: () => void
}) {
  const state = useAgentData<MyStoriesData>('/api/attention')
  useEffect(() => {
    if (state.kind === 'loaded') onLoaded?.(state.data.stories.map(({ key, summary }) => ({ key, summary })))
  }, [state, onLoaded])
  return (
    <>
      {/* Left out entirely when the read failed: the list below carries the message, and an
          empty reminder would say "nothing is waiting on you" about stories nobody could read. */}
      {state.kind !== 'error' && (
        <NeedsAttention
          items={state.kind === 'loaded' ? state.data.items : []}
          loading={state.kind === 'loading'}
          onOpen={onOpen}
        />
      )}
      <section className="my-stories">
        <div className="my-stories-head">
          <h3>
            My QA stories
            {state.kind === 'loaded' && (
              <span className="count">
                {' '}
                ({state.data.stories.length} in {state.data.project})
              </span>
            )}
          </h3>
          <button type="button" className="refresh" onClick={onRefresh} disabled={state.kind === 'loading'}>
            Refresh
          </button>
        </div>
        {state.kind === 'loading' && <p className="hint">Looking for your open QA sub-tasks…</p>}
        {state.kind === 'error' && (
          <p className="hint" role="alert">
            {state.message}
          </p>
        )}
        {state.kind === 'loaded' && state.data.stories.length === 0 && (
          <p className="hint">No open QA sub-tasks are assigned to you in {state.data.project}.</p>
        )}
        {state.kind === 'loaded' && state.data.stories.length > 0 && (
          <ul>
            {state.data.stories.map((story) => (
              <li key={story.key}>
                <button
                  type="button"
                  onClick={(event) => onOpen(story.key, event.currentTarget.querySelector<HTMLElement>('.row-key'))}
                >
                  <span className="row-head">
                    <span className="row-key">{story.key}</span>
                    <span className="row-summary">{story.summary}</span>
                  </span>
                  <span className="chips">
                    <StatusBadge status={story.status} category={story.statusCategory} />
                    <AnalysisChip analysis={story.analysis} />
                    {story.qaSubtasks.map((qa) => (
                      <StatusBadge key={qa.key} status={`${ROLE_LABEL[qa.role]}: ${qa.status}`} category={qa.statusCategory} />
                    ))}
                    <CasesChip testCases={story.testCases} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {state.kind === 'loaded' && state.data.truncated && (
          <p className="hint">More QA sub-tasks matched than one page of Jira results holds; the list is incomplete.</p>
        )}
      </section>
    </>
  )
}

function AnalysisChip({ analysis }: { analysis: MyStory['analysis'] }) {
  if (!analysis.saved) return <span className="badge missing">not analysed</span>
  if (analysis.openQuestions == null) return <span className="badge">analysed</span>
  if (analysis.openQuestions > 0) {
    return (
      <span className="badge missing">
        {analysis.openQuestions} open question{analysis.openQuestions === 1 ? '' : 's'}
      </span>
    )
  }
  return <span className="badge done">analysed</span>
}

function CasesChip({ testCases }: { testCases: MyStory['testCases'] }) {
  // null: the project keeps no cases in QMetry, which is not a gap.
  if (testCases === null) return null
  if (testCases.total === 0) return <span className="badge missing">no test cases</span>
  return (
    <span className="badge" title={testCases.byStatus.map((status) => `${status.name} ${status.count}`).join(', ')}>
      {testCases.total} test case{testCases.total === 1 ? '' : 's'}
    </span>
  )
}

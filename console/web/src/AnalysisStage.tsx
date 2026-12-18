import type { AnalysisDetail } from './analysis.ts'
import { ChangedRequirements } from './ChangedRequirements.tsx'
import type { IssueComment, TestManagement } from './issue.ts'
import { wordChanges, type RequirementChanges } from './requirementChanges.ts'
import { OpenQuestions } from './OpenQuestions.tsx'
import { RunAnalysis } from './RunAnalysis.tsx'
import { ANALYSIS_SKILLS, EPIC_SKILLS } from './skills.ts'
import { SkillCommands } from './SkillCommands.tsx'
import { Stage } from './Stage.tsx'
import { SuggestedCases } from './SuggestedCases.tsx'
import type { AgentData } from './useAgentData.ts'
import './AnalysisStage.css'

/**
 * One window for every report this page opens, instead of a new tab per click. A named target is
 * only honoured without rel="noopener" — which rel="noreferrer" implies — and dropping it is safe
 * here because the report is served by this same server, not by another site.
 */
const REPORT_WINDOW = 'qa-pipeline-report'

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

// The analysis is read in IssueCard, because the pipeline strip at the top of the card reports on
// it too. Rendered with a key per story and per finished run, so the pickers below start clean.
export function AnalysisStage({
  issueKey,
  analysis: state,
  changes,
  comments,
  isEpic,
  projectKey,
  testManagement,
  onAnalysed,
  onCasesCreated,
}: {
  projectKey: string
  /** Whether the suggested cases can be created in the project's tool, or only exported. */
  testManagement: TestManagement
  issueKey: string
  analysis: AgentData<AnalysisDetail>
  /** How the requirements changed after the saved analysis; null when there is none to compare. */
  changes: AgentData<RequirementChanges> | null
  comments: IssueComment[]
  /** An epic is reviewed across its sibling stories, which is a different skill and a different key. */
  isEpic: boolean
  onAnalysed: () => void
  onCasesCreated: () => void
}) {
  const analysis = state.kind === 'loaded' ? state.data : null
  return (
    <Stage
      id="stage-analysis"
      title="Analysis"
      chips={<AnalysisChips state={state} changes={changes} />}
      action={
        analysis?.report ? (
          <a className="action" href={`/api/reports/${encodeURIComponent(analysis.report)}`} target={REPORT_WINDOW}>
            Open report
          </a>
        ) : null
      }
    >
      <RunAnalysis issueKey={issueKey} onFinished={onAnalysed} />
      {analysis?.savedAt && <ChangedRequirements state={changes} savedAt={analysis.savedAt} />}
      {analysis?.testCases && analysis.testCases.length > 0 && (
        <SuggestedCases
          issueKey={issueKey}
          projectKey={projectKey}
          testManagement={testManagement}
          cases={analysis.testCases}
          onCreated={onCasesCreated}
        />
      )}
      {analysis?.questions && analysis.questions.length > 0 && (
        <OpenQuestions issueKey={issueKey} questions={analysis.questions} comments={comments} />
      )}
      <SkillCommands issueKey={issueKey} skills={isEpic ? [...EPIC_SKILLS, ...ANALYSIS_SKILLS] : ANALYSIS_SKILLS} />
    </Stage>
  )
}

/**
 * The state of the analysis, in the heading rather than in a sentence below it.
 *
 * Open questions keep their badge: a count the agent found and nobody has answered is a status,
 * not a number this page added up. The rest are chips — flat facts about a saved file.
 */
function AnalysisChips({
  state,
  changes,
}: {
  state: AgentData<AnalysisDetail>
  changes: AgentData<RequirementChanges> | null
}) {
  if (state.kind === 'loading') return <span className="chip">looking for a saved analysis…</span>
  if (state.kind === 'error') {
    return (
      <span className="badge missing" role="alert">
        {state.message}
      </span>
    )
  }
  const analysis = state.data
  if (!analysis.saved) return <span className="badge missing">not analysed yet</span>

  const saved = analysis.savedAt
    ? new Date(analysis.savedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null
  return (
    <>
      {analysis.kind && <span className="chip">{analysis.kind} review</span>}
      {saved && <span className="chip">saved {saved}</span>}
      {changes?.kind === 'loaded' && wordChanges(changes.data).length > 0 && (
        <span className="badge missing">requirements changed since</span>
      )}
      {analysis.suggestedTestCases != null && (
        <span className="chip">{plural(analysis.suggestedTestCases, 'suggested case')}</span>
      )}
      {analysis.openQuestions != null &&
        (analysis.openQuestions > 0 ? (
          <span className="badge missing">{plural(analysis.openQuestions, 'open question')}</span>
        ) : (
          <span className="badge done">no open questions</span>
        ))}
    </>
  )
}

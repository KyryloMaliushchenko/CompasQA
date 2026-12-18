// The part of the agent's analysis:detail output this page reads. It is analysis:status plus the
// questions and the test cases themselves — what the card lets the viewer tick.

export interface AnalysisTestStep {
  action: string
  testData?: string
  expected: string
}

/** A row of the analysis' suggested test case table. `id` is its `#`, and what `--only` selects. */
export interface SuggestedTestCase {
  id: number
  title: string
  type: string
  priority: string
  preconditions: string
  steps: AnalysisTestStep[]
  tracesTo: string
  regression: boolean
  automation: string
}

/** A finding of the "Gaps & Open Questions for BA" section, `text` as the markdown it was written in. */
export interface OpenQuestion {
  id: number
  title: string | null
  text: string
}

export interface AnalysisDetail {
  key: string
  saved: boolean
  savedAt?: string
  report?: string | null
  kind?: string | null
  openQuestions?: number | null
  suggestedTestCases?: number | null
  /** Null when the report has no open questions section — not the same as a section that found none. */
  questions?: OpenQuestion[] | null
  /** Null when no testcases.json was saved, or when it does not validate. */
  testCases?: SuggestedTestCase[] | null
}

/** The heading jira:report-questions gives its comment — how the card recognises its own ask. */
export const QUESTIONS_HEADING = 'Open questions from the QA analysis'

// The part of the agent's jira:issue output this page reads.
export type QaRole = 'design' | 'execute'

export interface Subtask {
  key: string
  summary: string
  status: string
  statusCategory: string | null
  qaRole: QaRole | null
}

/** The most recent comments of the story, oldest first — the agent returns the last twenty. */
export interface IssueComment {
  author: string
  created: string
  text: string
}

export interface Issue {
  key: string
  summary: string
  status: string
  statusCategory: string | null
  issueType: string
  /** Jira's level of the type: -1 sub-task, 0 story/task/bug, 1 epic and above; null when Jira sent none. */
  issueTypeLevel: number | null
  /** The story's Jira priority — proposed as the cycle's, in QMetry's own vocabulary when it matches. */
  priority: string | null
  subtasks: Subtask[]
  comments: IssueComment[]
  project: {
    key: string
    site: string
    qmetryProjectId: number | null
    /** The tool the project keeps its test cases in, and what can be done with it here. */
    testManagement: TestManagement
    qaSubtaskConvention: boolean
  }
}

/** The agent's src/testManagement/types.ts TestManagementInfo. Ask `can`, never which tool it is. */
export interface TestManagement {
  kind: 'qmetry' | 'xray' | 'csv' | 'none'
  /** For sentences: "Asking QMetry…". */
  label: string
  /** "experimental": built from the tool's documentation; it reads only what `tool:check` has passed here. */
  maturity: 'verified' | 'experimental'
  /** What an experimental tool holds back until `qa-compass tool:check` passes it on this computer. */
  awaitingCheck?: (keyof TestManagement['can'])[]
  /**
   * A tool read from CSV exports (qa-compass cases:import): when they were read on this computer —
   * the moment its answers describe — or null when nothing has been imported here yet.
   */
  imported?: { at: string; files: string[]; runs: boolean } | null
  can: {
    readCases: boolean
    createCases: boolean
    readRuns: boolean
    createCycles: boolean
    /** One cycle's results reported on the story — the Report run button. */
    reportRuns: boolean
    automationFlow: boolean
  }
}

/** Whether the tool holds this back until a `tool:check` passes it — as opposed to never doing it. */
export function awaitsCheck(tool: TestManagement, capability: keyof TestManagement['can']): boolean {
  return tool.awaitingCheck?.includes(capability) ?? false
}

/**
 * A tool read from CSV exports that this computer has none of yet: asking it could only answer
 * "import first", so nothing is asked and the stages say where to import.
 */
export function awaitsImport(tool: TestManagement): boolean {
  return tool.kind === 'csv' && tool.imported === null
}

/**
 * When a tool read from CSV exports was read, in words: what its answers describe, since the tool
 * itself is never asked. Each stage names its own files — the cases export, or the results ones.
 * Null for any other tool.
 */
export function importedLine(tool: TestManagement, of: 'cases' | 'runs'): string | null {
  if (tool.kind !== 'csv' || !tool.imported) return null
  const [cases, ...runs] = tool.imported.files
  const files = of === 'cases' ? [cases] : runs
  const at = new Date(tool.imported.at)
  const when = Number.isNaN(at.getTime())
    ? 'at an unknown time'
    : `${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  return `As exported in ${files.join(', ')}, imported ${when}. Import again on the Setup page when the export changes.`
}

/**
 * Where an issue stands against the story level that QA sub-tasks hang off: a sub-task is below
 * it, an epic above it, and jira:qa-subtasks refuses both (the agent's qaSubtaskRefusal, decided
 * the same way). The type's level is what decides; its name only when Jira sent no level.
 */
export function qaSubtaskLevel(issue: Issue): 'below' | 'above' | null {
  const level = issue.issueTypeLevel ?? null
  if (level === null) return issue.issueType.toLowerCase().replace(/[-\s]/g, '').includes('subtask') ? 'below' : null
  if (level < 0) return 'below'
  return level > 0 ? 'above' : null
}

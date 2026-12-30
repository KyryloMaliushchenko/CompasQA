import type { Outcome } from './testRuns.ts'
import { postWrite } from './write.ts'

// The agent's `cases:import --json`, sent through the server's POST /api/csv-import.

/** What a test case row can say, and a result row — the agent's CASE_FIELDS and RUN_FIELDS. */
export const CASE_FIELDS = ['key', 'summary', 'stories', 'folder', 'priority', 'status', 'url'] as const
export const RUN_FIELDS = ['case', 'result', 'run', 'defects'] as const
export type CaseField = (typeof CASE_FIELDS)[number]
export type RunField = (typeof RUN_FIELDS)[number]
export type ColumnField = CaseField | RunField

/** Without these the import is refused; the rest may be left out. */
export const REQUIRED_FIELDS: ReadonlySet<ColumnField> = new Set(['key', 'summary', 'stories', 'case', 'result'])

export const FIELD_LABEL: Record<ColumnField, string> = {
  key: "Test case's id",
  summary: 'Title',
  stories: 'Jira stories it covers',
  folder: 'Folder or section',
  priority: 'Priority',
  status: 'Status',
  url: 'Link to the case',
  case: 'Test case of the result',
  result: 'Result',
  run: 'Run, cycle or execution',
  defects: 'Bugs',
}

export const OUTCOMES: Outcome[] = ['pass', 'fail', 'blocked', 'not-run', 'other']
export const OUTCOME_WORD: Record<Outcome, string> = {
  pass: 'a pass',
  fail: 'a failure',
  blocked: 'blocked',
  'not-run': 'not run',
  other: 'run, neither pass nor failure',
}

export interface ColumnUse {
  header: string
  how: 'named' | 'saved' | 'guessed'
}

/** A column per field: chosen here, or null for "the file has none". */
export type ColumnChoice = Partial<Record<ColumnField, string | null>>

export interface CsvReading {
  tool: string | null
  columns: ColumnChoice
  results?: Record<string, Outcome>
}

export interface ImportRead {
  project: string
  ok: true
  /** True for a preview, which writes nothing. */
  dryRun: boolean
  importedAt: string
  /** When the import this one replaces was made; null for the first one on this computer. */
  replaces: string | null
  cases: {
    file: string
    headers: string[]
    count: number
    rowsWithoutKey: number
    withoutStory: number
    stories: number
    linksDropped: number
    columns: Record<CaseField, ColumnUse | null>
  }
  runs: {
    file: string
    headers: string[]
    wholeFileRun: string | null
    results: number
    unknownCases: string[]
    unknownCaseCount: number
    columns: Record<RunField, ColumnUse | null>
  }[]
  /** The most frequent result words — at most forty; `resultWordCount` says how many there are. */
  results: { name: string; count: number; outcome: Outcome }[]
  resultWordCount: number
  reading: CsvReading
  written: boolean
}

/** The files could not be read as asked: what is wrong, and the columns each readable file has. */
export interface ImportProblem {
  project: string
  ok: false
  problem: string
  /** The field whose column is in question, when the problem is a column. */
  field?: ColumnField | null
  headers: { cases: string[] | null; runs: { file: string; headers: string[] }[] }
  /** How the profile reads the project's exports so far, or null before its first import. */
  saved: CsvReading | null
}

export type ImportAnswer = ImportRead | ImportProblem

/** The agent's limits, checked before a file is read here: an export it would refuse is not sent. */
export const MAX_FILE_BYTES = 50 * 1024 * 1024
export const MAX_TOTAL_BYTES = 60 * 1024 * 1024
export const MAX_RUN_FILES = 20

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`

/** Why these files cannot be sent, or null when they can. */
export function filesProblem(cases: File | null, runs: File[]): string | null {
  if (!cases) return 'Choose the CSV export of the test cases.'
  if (runs.length > MAX_RUN_FILES) return `Choose at most ${MAX_RUN_FILES} results files at once.`
  for (const file of [cases, ...runs]) {
    if (file.size > MAX_FILE_BYTES) return `${file.name} is ${megabytes(file.size)}; QA Compass reads exports of up to ${megabytes(MAX_FILE_BYTES)}.`
  }
  const names = runs.map((file) => file.name.toLowerCase())
  if (new Set(names).size !== names.length) return 'Two results files have the same name; a file without a run column names its run after the file.'
  const total = [cases, ...runs].reduce((sum, file) => sum + file.size, 0)
  if (total > MAX_TOTAL_BYTES) return `These files are ${megabytes(total)} together; import them in parts.`
  return null
}

/**
 * A file's bytes as base64, as they are on disk: the agent decides the encoding (and refuses one it
 * cannot read), which reading the file as text here would decide for it, silently.
 */
function base64Of(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const url = String(reader.result)
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.onerror = () => reject(new Error(`${file.name} could not be read. Choose it again.`))
    reader.readAsDataURL(file)
  })
}

/** Something that changes when a different file is chosen, though it has the same name. */
export const fileIdentity = (file: File) => `${file.name}:${file.size}:${file.lastModified}`

export interface ImportRequest {
  project: string
  cases: File
  runs: File[]
  columns: ColumnChoice
  results: Record<string, Outcome>
  tool: string
  /** A preview reads and reports, and writes nothing. */
  dryRun: boolean
}

export async function sendImport(request: ImportRequest): Promise<ImportAnswer> {
  // A results column means nothing without a results file, and the agent refuses it: one chosen
  // before the results files were taken away again stays here for when they come back.
  const columns = Object.fromEntries(
    Object.entries(request.columns).filter(([field]) => request.runs.length || !(RUN_FIELDS as readonly string[]).includes(field)),
  )
  const [cases, ...runs] = await Promise.all([request.cases, ...request.runs].map(async (file) => ({ name: file.name, data: await base64Of(file) })))
  return postWrite<ImportAnswer>('/api/csv-import', {
    project: request.project,
    cases,
    runs,
    columns,
    results: request.results,
    ...(request.tool.trim() ? { tool: request.tool.trim() } : {}),
    dryRun: request.dryRun,
  })
}

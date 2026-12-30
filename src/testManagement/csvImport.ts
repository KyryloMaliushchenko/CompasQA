/**
 * A project's test cases and runs, read from CSV exports of whatever tool keeps them. Pure: which
 * column holds what, the words a result is written in, and the snapshot a later `cases:story` reads.
 * src/csv.ts reads the text; src/scripts/cases-import.ts reads the files and keeps the result.
 *
 * Every tool names its columns its own way, and nobody here keeps an account with each of them, so
 * the column names below are common names, not a promise about any one tool's export. The import
 * says which column it took for what, and how it chose it — named by the user, kept in the profile,
 * or guessed — so a wrong guess is visible the first time rather than read as coverage.
 */
import type { ParsedCsv } from "../csv.js";
import type { ResultOutcome, ResultVocabulary } from "./results.js";

/** What a test case row can say. The first three are needed to tell a story's coverage. */
export const CASE_FIELDS = ["key", "summary", "stories", "folder", "priority", "status", "url"] as const;
/** What a result row can say. Without a run column, each file is one run, named after the file. */
export const RUN_FIELDS = ["case", "result", "run", "defects"] as const;
export type CaseField = (typeof CASE_FIELDS)[number];
export type RunField = (typeof RUN_FIELDS)[number];
export type ColumnField = CaseField | RunField;
export const COLUMN_FIELDS: readonly ColumnField[] = [...CASE_FIELDS, ...RUN_FIELDS];

const REQUIRED: ReadonlySet<ColumnField> = new Set(["key", "summary", "stories", "case", "result"]);

/** What each field is, in an error that asks for it. */
const FIELD_MEANING: Record<ColumnField, string> = {
  key: "the test case's id",
  summary: "the test case's title",
  stories: "the Jira stories a test case covers",
  folder: "the folder or section a test case is filed in",
  priority: "the test case's priority",
  status: "the test case's status",
  url: "a link to the test case in its tool",
  case: "the test case a result is for",
  result: "the result",
  run: "the run, cycle or execution a result belongs to",
  defects: "the bugs linked to a result",
};

/**
 * Common column names, compared without case, spaces or punctuation, in the order they are tried.
 * Where one export could carry two of them, the more specific comes first: a results export often
 * has its own row "ID" beside the "Case ID" the result is for.
 */
const ALIASES: Record<ColumnField, string[]> = {
  key: ["key", "id", "testcaseid", "caseid", "testcasekey", "testkey", "testid", "issuekey"],
  summary: ["title", "summary", "name", "testcasename", "testcasetitle", "casename", "testname"],
  stories: [
    "references",
    "refs",
    "requirements",
    "requirement",
    "coverageissues",
    "coverage",
    "coveredissues",
    "linkedissues",
    "linkedstories",
    "stories",
    "story",
    "jiraissues",
    "issues",
  ],
  folder: ["sectionhierarchy", "folderpath", "folder", "section", "path", "suite", "module"],
  priority: ["priority"],
  status: ["status", "state"],
  url: ["url", "link"],
  case: ["caseid", "testcaseid", "testcasekey", "testcase", "testkey", "case", "key", "id"],
  result: ["result", "status", "executionstatus", "testresult", "outcome"],
  run: ["run", "testrun", "runname", "cycle", "testcycle", "cyclename", "testexecution", "execution"],
  defects: ["defects", "bugs", "defect", "bug", "linkeddefects", "issues"],
};

const comparable = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A refusal of the files or their columns. `fact` says what is wrong in words any reader can act on
 * — the console's setup page shows it beside the column to change; the message adds the command
 * line's way of fixing it. `field` is the field whose column is in question, when one is.
 */
export class CsvImportError extends Error {
  constructor(
    readonly fact: string,
    readonly field: ColumnField | null,
    commandHint = "",
  ) {
    super(commandHint ? `${fact} ${commandHint}` : fact);
  }
}

/** A column name per field: chosen on the command line, kept in the profile, or null for "not this". */
export type ColumnChoice = Partial<Record<ColumnField, string | null>>;

export interface ColumnUse {
  header: string;
  /** "named" on the command line, "saved" in the profile, "guessed" from a common name. */
  how: "named" | "saved" | "guessed";
}

export interface ResolvedColumns<F extends ColumnField> {
  index: Record<F, number | null>;
  used: Record<F, ColumnUse | null>;
}

/**
 * Which column holds each field. A name given on the command line wins, then the profile's, then a
 * common name. A named column the file does not have is refused, never replaced by a guess: the
 * export changed, and the person should decide what it means. A required field with no column is
 * refused with every column the file has.
 */
export function resolveColumns<F extends ColumnField>(
  parsed: ParsedCsv,
  fields: readonly F[],
  named: ColumnChoice,
  saved: ColumnChoice,
  file: string,
  projectKey: string,
): ResolvedColumns<F> {
  const headers = parsed.header;
  const listed = headers.map((header) => `"${header}"`).join(", ");
  const findExact = (wanted: string) => headers.findIndex((header) => header.toLowerCase() === wanted.trim().toLowerCase());
  const taken = new Set<number>();
  const index = {} as Record<F, number | null>;
  const used = {} as Record<F, ColumnUse | null>;

  const choose = (field: F, at: number, how: ColumnUse["how"]) => {
    taken.add(at);
    index[field] = at;
    used[field] = { header: headers[at]!, how };
  };
  const leaveOut = (field: F, why: string) => {
    if (REQUIRED.has(field)) {
      throw new CsvImportError(`${file} needs a column for ${field} (${FIELD_MEANING[field]}); ${why}.`, field, `Name it with --column ${field}="<column>".`);
    }
    index[field] = null;
    used[field] = null;
  };

  // Named columns first, so a guess never takes a column someone named for another field.
  const pending: F[] = [];
  for (const field of fields) {
    const fromCommand = Object.hasOwn(named, field);
    const choice = fromCommand ? named[field] : saved[field];
    if (choice === undefined) {
      pending.push(field);
      continue;
    }
    if (choice === null || choice.trim() === "") {
      leaveOut(field, fromCommand ? "it was left out" : `the ${projectKey} profile leaves it out`);
      continue;
    }
    const at = findExact(choice);
    if (at < 0) {
      const source = fromCommand ? "The column chosen" : `The ${projectKey} profile's column`;
      const way = REQUIRED.has(field) ? "" : `, or leave it out with --column ${field}=`;
      throw new CsvImportError(
        `${source} for ${field}, "${choice}", is not in ${file}. Its columns: ${listed}.`,
        field,
        `Name the column with --column ${field}="<column>"${way}.`,
      );
    }
    choose(field, at, fromCommand ? "named" : "saved");
  }

  for (const field of pending) {
    let at = -1;
    for (const alias of ALIASES[field]) {
      at = headers.findIndex((header, position) => !taken.has(position) && comparable(header) === alias);
      if (at >= 0) break;
    }
    if (at >= 0) choose(field, at, "guessed");
    else if (REQUIRED.has(field)) {
      throw new CsvImportError(
        `${file} has no column QA Compass knows for ${field} (${FIELD_MEANING[field]}). Its columns: ${listed}.`,
        field,
        `Name the column with --column ${field}="<column>".`,
      );
    } else leaveOut(field, "");
  }
  return { index, used };
}

/** An imported test case, as cases:story shows it, with the stories it covers. */
export interface ImportedCase {
  key: string;
  summary: string;
  status: string | null;
  priority: string | null;
  folder: string | null;
  url: string | null;
  stories: string[];
}

/** One result of one test case in one run. A result left empty is null: in the run, not run yet. */
export interface ImportedResult {
  case: string;
  run: string;
  result: string | null;
  defects: string[];
}

/** What `cases:import` keeps on this computer, and every read of the project answers from. */
export interface CsvImport {
  version: 1;
  project: string;
  /** When the files were read — the moment every answer from them describes. */
  importedAt: string;
  /** The files' names, without their folders. */
  files: { cases: string; runs: string[] };
  testCases: ImportedCase[];
  /** Null when no runs were imported: then nothing is said about runs, not "never run". */
  results: ImportedResult[] | null;
}

const ISSUE_KEY = /\b[A-Za-z][A-Za-z0-9]+-\d+\b/g;
const issueKeys = (text: string) => [...new Set((text.match(ISSUE_KEY) ?? []).map((key) => key.toUpperCase()))];

const cell = (row: string[], at: number | null) => (at === null ? "" : (row[at] ?? "").trim());
const orNull = (text: string) => text || null;

/** A link that opens a page: http or https. Anything else — `javascript:` among them — is dropped. */
export function safeUrl(text: string): string | null {
  if (!/^https?:\/\//i.test(text)) return null;
  try {
    return new URL(text).href;
  } catch {
    return null;
  }
}

/**
 * The bugs a result names: Jira keys wherever they appear in the cell (a link to an issue included),
 * and anything else kept as written, so a bug filed outside Jira is still shown rather than dropped.
 */
export function defectReferences(text: string): string[] {
  const references = new Set<string>();
  for (const token of text.split(/[\s,;]+/)) {
    if (!token) continue;
    const keys = issueKeys(token);
    if (keys.length) keys.forEach((key) => references.add(key));
    else references.add(token.slice(0, 80));
  }
  return [...references];
}

export interface CasesRead {
  testCases: ImportedCase[];
  columns: Record<CaseField, ColumnUse | null>;
  /** Rows without a case id: steps of the case above them, in a step-per-row export. */
  rowsWithoutKey: number;
  linksDropped: number;
}

/**
 * The test cases of a cases export. A row with an id starts a case (or adds to one with the same
 * id); a row without one is a step of the case above it, which this does not need. Stories are the
 * Jira keys in the stories cell, however they are separated.
 */
export function readCases(parsed: ParsedCsv, columns: ResolvedColumns<CaseField>): CasesRead {
  const { index } = columns;
  const byKey = new Map<string, ImportedCase>();
  let rowsWithoutKey = 0;
  let linksDropped = 0;
  for (const row of parsed.rows) {
    const key = cell(row, index.key);
    if (!key) {
      rowsWithoutKey += 1;
      continue;
    }
    const link = cell(row, index.url);
    const url = link ? safeUrl(link) : null;
    if (link && !url) linksDropped += 1;
    const found: ImportedCase = {
      key,
      summary: cell(row, index.summary),
      status: orNull(cell(row, index.status)),
      priority: orNull(cell(row, index.priority)),
      folder: orNull(cell(row, index.folder)),
      url,
      stories: issueKeys(cell(row, index.stories)),
    };
    const known = byKey.get(key.toUpperCase());
    if (!known) {
      byKey.set(key.toUpperCase(), found);
      continue;
    }
    // The same case on another row: what it adds is kept, what it repeats is not.
    known.summary ||= found.summary;
    known.status ??= found.status;
    known.priority ??= found.priority;
    known.folder ??= found.folder;
    known.url ??= found.url;
    known.stories = [...new Set([...known.stories, ...found.stories])];
  }
  return { testCases: [...byKey.values()], columns: columns.used, rowsWithoutKey, linksDropped };
}

export interface ResultsRead {
  results: ImportedResult[];
  columns: Record<RunField, ColumnUse | null>;
  /** Result rows naming a case the cases export does not have: they cannot be tied to a story. */
  unknownCases: string[];
}

/** The results of one runs export. Without a run column, the whole file is one run named `fallbackRun`. */
export function readResults(
  parsed: ParsedCsv,
  columns: ResolvedColumns<RunField>,
  caseKeys: ReadonlySet<string>,
  fallbackRun: string,
): ResultsRead {
  const { index } = columns;
  const results: ImportedResult[] = [];
  const unknown = new Set<string>();
  for (const row of parsed.rows) {
    const key = cell(row, index.case);
    if (!key) continue;
    if (!caseKeys.has(key.toUpperCase())) {
      unknown.add(key);
      continue;
    }
    results.push({
      case: key,
      run: cell(row, index.run) || fallbackRun,
      result: orNull(cell(row, index.result)),
      defects: defectReferences(cell(row, index.defects)),
    });
  }
  return { results, columns: columns.used, unknownCases: [...unknown] };
}

/** A run named after its file: "sprint-12 results.csv" → "sprint-12 results". */
export function runNameOf(fileName: string): string {
  return fileName.replace(/\.[^.]+$/, "") || fileName;
}

/**
 * The common words for results, by outcome, compared without case or spaces. Most tools say one of
 * these; a team's own result, and a word that means different things in different tools (Retest,
 * Skipped, In progress), is "other" — run, never a pass — until the project's profile says otherwise.
 */
const RESULT_WORDS: Record<string, Exclude<ResultOutcome, "other">> = {
  pass: "pass",
  passed: "pass",
  ok: "pass",
  success: "pass",
  succeeded: "pass",
  fail: "fail",
  failed: "fail",
  failure: "fail",
  blocked: "blocked",
  notrun: "not-run",
  notexecuted: "not-run",
  unexecuted: "not-run",
  untested: "not-run",
  todo: "not-run",
  notstarted: "not-run",
};

/** The name a result is shown under when its cell was empty. */
export const CSV_NOT_RUN = "Not run";

export const RESULT_OUTCOMES: readonly ResultOutcome[] = ["pass", "fail", "blocked", "not-run", "other"];

/**
 * The outcome of a result as the export writes it. `chosen` is the profile's own word list — a
 * team's "Retest" as a failure — and wins over the common words; both ignore case.
 */
export function csvResults(chosen: Record<string, ResultOutcome> = {}): ResultVocabulary {
  const own = new Map(Object.entries(chosen).map(([name, outcome]) => [name.trim().toLowerCase(), outcome]));
  return {
    notRun: CSV_NOT_RUN,
    outcome(name) {
      return own.get(name.trim().toLowerCase()) ?? RESULT_WORDS[comparable(name)] ?? "other";
    },
  };
}

/** How many results carry each name, and what each name counts as. */
export function resultNames(results: ImportedResult[], vocabulary: ResultVocabulary) {
  const counts = new Map<string, number>();
  for (const result of results) {
    const name = result.result ?? CSV_NOT_RUN;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, count]) => ({ name, count, outcome: vocabulary.outcome(name) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** The stories of the project the cases cover, each once. */
export function storiesOf(testCases: ImportedCase[], projectKey: string): string[] {
  const prefix = `${projectKey.toUpperCase()}-`;
  return [...new Set(testCases.flatMap((testCase) => testCase.stories.filter((story) => story.startsWith(prefix))))];
}

/** Reads an import kept on disk; null for anything that is not one, of this project. */
export function parseCsvImport(value: unknown, projectKey: string): CsvImport | null {
  if (typeof value !== "object" || value === null) return null;
  const data = value as Partial<CsvImport>;
  if (data.version !== 1 || data.project !== projectKey.toUpperCase()) return null;
  if (typeof data.importedAt !== "string" || !Array.isArray(data.testCases)) return null;
  if (typeof data.files?.cases !== "string" || !Array.isArray(data.files.runs)) return null;
  if (data.results !== null && !Array.isArray(data.results)) return null;
  return data as CsvImport;
}

/** How a profile reads a project's exports: the `csv` block of projects.ts, repeated here to stay pure. */
export interface CsvReading {
  tool: string | null;
  columns: ColumnChoice;
  results?: Record<string, ResultOutcome>;
}

export interface CsvFileInput {
  /** The file's name without its folder: what the import and every answer name it by. */
  name: string;
  parsed: ParsedCsv;
}

export interface CsvImportInput {
  projectKey: string;
  cases: CsvFileInput;
  runs: CsvFileInput[];
  /** --column choices. */
  named: ColumnChoice;
  /** The profile's csv block, or null when the project has none yet. */
  saved: CsvReading | null;
  /** --tool, when given. */
  tool?: string;
  /** --result choices: a result word and the outcome it counts as. */
  results: Record<string, ResultOutcome>;
  now: Date;
}

export interface CsvImportPlan {
  data: CsvImport;
  /** The profile's csv block after this import. */
  reading: CsvReading;
  report: {
    cases: {
      file: string;
      /** Every column the file has, for a page that offers them to choose from. */
      headers: string[];
      count: number;
      rowsWithoutKey: number;
      withoutStory: number;
      /** Stories of the project that at least one case covers. */
      stories: number;
      linksDropped: number;
      columns: Record<CaseField, ColumnUse | null>;
    };
    runs: {
      file: string;
      headers: string[];
      /** The run every result of the file is in, when the file has no run column. */
      wholeFileRun: string | null;
      results: number;
      unknownCases: string[];
      columns: Record<RunField, ColumnUse | null>;
    }[];
    results: { name: string; count: number; outcome: ResultOutcome }[];
  };
}

/** The first few values of a column, to show someone what a column they pointed at holds. */
function samples(parsed: ParsedCsv, at: number | null): string {
  if (at === null) return "";
  const values = parsed.rows.map((row) => (row[at] ?? "").trim()).filter(Boolean).slice(0, 3);
  return values.length ? ` Its first values: ${values.map((value) => JSON.stringify(value.slice(0, 60))).join(", ")}.` : " It is empty.";
}

/**
 * Everything one `cases:import` decides, without touching a file: the columns, the cases, the
 * results, what the profile will say afterwards, and what to tell the person. It refuses an import
 * that would show coverage that is not there — no case naming a story of the project, results that
 * name none of the cases — rather than keeping it.
 */
export function planCsvImport(input: CsvImportInput): CsvImportPlan {
  const { projectKey, named } = input;
  const saved = input.saved?.columns ?? {};
  for (const field of Object.keys(named)) {
    if (!(COLUMN_FIELDS as readonly string[]).includes(field)) {
      throw new Error(`--column ${field}: QA Compass reads ${COLUMN_FIELDS.join(", ")}.`);
    }
    if ((RUN_FIELDS as readonly string[]).includes(field) && !input.runs.length) {
      throw new Error(`--column ${field} is a column of a results export; name one with --runs <results.csv>.`);
    }
  }

  const caseColumns = resolveColumns(input.cases.parsed, CASE_FIELDS, named, saved, input.cases.name, projectKey);
  const cases = readCases(input.cases.parsed, caseColumns);
  const storyColumn = caseColumns.used.stories!.header;
  if (!cases.testCases.length) {
    throw new CsvImportError(`${input.cases.name} has no test case: no row has a value in "${caseColumns.used.key!.header}".`, "key");
  }
  const stories = storiesOf(cases.testCases, projectKey);
  if (!stories.length) {
    throw new CsvImportError(
      `None of the ${cases.testCases.length} test cases in ${input.cases.name} names a story of ${projectKey} in "${storyColumn}".` +
        samples(input.cases.parsed, caseColumns.index.stories) +
        ` If they are ${projectKey}'s cases, the stories are in another column.`,
      "stories",
      `Name it with --column stories="<column>".`,
    );
  }

  const caseKeys = new Set(cases.testCases.map((testCase) => testCase.key.toUpperCase()));
  const runs: CsvImportPlan["report"]["runs"] = [];
  const results: ImportedResult[] = [];
  const runColumns: ColumnChoice = {};
  for (const file of input.runs) {
    const columns = resolveColumns(file.parsed, RUN_FIELDS, named, saved, file.name, projectKey);
    const wholeFileRun = columns.index.run === null ? runNameOf(file.name) : null;
    const read = readResults(file.parsed, columns, caseKeys, runNameOf(file.name));
    if (!read.results.length) {
      throw new CsvImportError(
        `None of the results in ${file.name} names a test case of ${input.cases.name} in "${columns.used.case!.header}".` +
          samples(file.parsed, columns.index.case) +
          ` The cases are named like ${JSON.stringify(cases.testCases[0]!.key)}.`,
        "case",
        `Name the column that holds the case with --column case="<column>".`,
      );
    }
    results.push(...read.results);
    runs.push({ file: file.name, headers: file.parsed.header, wholeFileRun, results: read.results.length, unknownCases: read.unknownCases, columns: read.columns });
    for (const field of RUN_FIELDS) if (read.columns[field]) runColumns[field] ??= read.columns[field]!.header;
  }

  // What the profile says afterwards: the columns used, so a re-import and a teammate read the same;
  // a field someone left out stays out; a field nobody chose and nothing matched is guessed again.
  const columns: ColumnChoice = {};
  const keep = (field: ColumnField, header: string | undefined) => {
    if (header !== undefined) columns[field] = header;
    else if (named[field] === null || named[field] === "" || (!Object.hasOwn(named, field) && saved[field] === null)) columns[field] = null;
  };
  for (const field of CASE_FIELDS) keep(field, caseColumns.used[field]?.header);
  for (const field of RUN_FIELDS) {
    if (input.runs.length) keep(field, runColumns[field] ?? undefined);
    else if (saved[field] !== undefined) columns[field] = saved[field];
  }
  const own = { ...input.saved?.results, ...input.results };
  const reading: CsvReading = {
    tool: input.tool?.trim() || input.saved?.tool || null,
    columns,
    ...(Object.keys(own).length ? { results: own } : {}),
  };

  const data: CsvImport = {
    version: 1,
    project: projectKey.toUpperCase(),
    importedAt: input.now.toISOString(),
    files: { cases: input.cases.name, runs: input.runs.map((file) => file.name) },
    testCases: cases.testCases,
    results: input.runs.length ? results : null,
  };

  return {
    data,
    reading,
    report: {
      cases: {
        file: input.cases.name,
        headers: input.cases.parsed.header,
        count: cases.testCases.length,
        rowsWithoutKey: cases.rowsWithoutKey,
        withoutStory: cases.testCases.filter((testCase) => !testCase.stories.length).length,
        stories: stories.length,
        linksDropped: cases.linksDropped,
        columns: cases.columns,
      },
      runs,
      results: resultNames(results, csvResults(own)),
    },
  };
}

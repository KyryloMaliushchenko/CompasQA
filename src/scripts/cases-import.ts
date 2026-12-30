import fs from "node:fs";
import path from "node:path";
import { decodeCsvBytes, MAX_CSV_BYTES, parseCsv } from "../csv.js";
import { loadProject, PROJECTS_DIR, type ProjectProfile } from "../projects.js";
import {
  CASE_FIELDS,
  CsvImportError,
  RESULT_OUTCOMES,
  RUN_FIELDS,
  planCsvImport,
  type ColumnChoice,
  type ColumnUse,
  type CsvFileInput,
  type CsvImportPlan,
} from "../testManagement/csvImport.js";
import { csvImportFile, readCsvImport, saveCsvImport } from "../testManagement/importStore.js";
import type { ResultOutcome } from "../testManagement/results.js";

/**
 * A project's test cases and runs, read from CSV exports of the tool that keeps them, for a tool QA
 * Compass cannot ask. Changes only this computer: the data goes to <home>/imports/<KEY>.json, and
 * how the files were read to the project's profile. Asks nothing of any service.
 */
const USAGE = `Usage: qa-compass cases:import <PROJECT_KEY> <cases.csv> [--runs <results.csv>]... [--column <field>=<column>]...
                                 [--result "<word>=<outcome>"]... [--tool "<name>"] [--dry-run] [--json]

  <cases.csv>   the test cases, exported from your tool: one row per case (or per step, the case's
                id on its first row), with the Jira stories each covers in a column of its own
  --runs        results exported from the tool: the case, its result, and the run (cycle, execution)
                it belongs to — or one file per run, named after the run. Repeat for several files.
  --column      the column a field is in, when the guess is wrong or there is none. Fields:
                ${CASE_FIELDS.join(", ")} (cases); ${RUN_FIELDS.join(", ")} (results).
                --column folder= leaves an optional field out.
  --result      what a result word counts as: ${RESULT_OUTCOMES.join(", ")} — "Retest=fail"
  --tool        the tool's name, for sentences: "the test cases in TestRail"
  --dry-run     read and report; write nothing
  --json        print the report as JSON`;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Every value of a flag that may repeat. */
function values(args: string[], flag: string): string[] {
  const found: string[] = [];
  args.forEach((arg, index) => {
    if (arg !== flag) return;
    const next = args[index + 1];
    if (next === undefined || next.startsWith("--")) fail(`${flag} needs a value.\n${USAGE}`);
    found.push(next);
  });
  return found;
}

function pairs(entries: string[], flag: string): [string, string][] {
  return entries.map((entry) => {
    const at = entry.indexOf("=");
    if (at <= 0) fail(`${flag} takes <name>=<value> (got "${entry}").`);
    return [entry.slice(0, at).trim(), entry.slice(at + 1).trim()];
  });
}

function readCsvFile(file: string): CsvFileInput {
  const name = path.basename(file);
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch {
    throw new Error(`${file} cannot be read: no such file.`);
  }
  if (size > MAX_CSV_BYTES) throw new Error(`${name} is ${Math.ceil(size / 1024 / 1024)} MB; QA Compass reads exports of up to ${MAX_CSV_BYTES / 1024 / 1024} MB.`);
  return { name, parsed: parseCsv(decodeCsvBytes(fs.readFileSync(file), name), name) };
}

/** The profile with its csv block replaced, written the way project:init writes one. */
function writeProfile(profile: ProjectProfile, reading: CsvImportPlan["reading"]): string {
  const target = path.join(PROJECTS_DIR, `${profile.key}.json`);
  const raw = JSON.parse(fs.readFileSync(target, "utf8")) as Record<string, unknown>;
  raw["csv"] = reading;
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(raw, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, target);
  return target;
}

/** Result words listed: a tool has a handful; dozens mean the column holds something else. */
const MAX_WORDS_SHOWN = 40;

const HOW: Record<ColumnUse["how"], string> = { named: "you named it", saved: "from the profile", guessed: "guessed — check it" };

function columnLines(columns: Record<string, ColumnUse | null>): string[] {
  const width = Math.max(...Object.keys(columns).map((field) => field.length));
  return Object.entries(columns).map(([field, use]) =>
    use ? `  ${field.padEnd(width)}  ← "${use.header}"  (${HOW[use.how]})` : `  ${field.padEnd(width)}  — no column`,
  );
}

const plural = (count: number, word: string, many = `${word}s`) => `${count.toLocaleString("en")} ${count === 1 ? word : many}`;

function printReport(plan: CsvImportPlan, projectKey: string): void {
  const { cases, runs, results } = plan.report;
  const lines = [
    `${cases.file}: ${plural(cases.count, "test case")}, covering ${plural(cases.stories, "story", "stories")} of ${projectKey}.`,
    ...columnLines(cases.columns),
  ];
  if (cases.rowsWithoutKey) lines.push(`  Rows without a case id, read as steps of the case above and skipped: ${cases.rowsWithoutKey.toLocaleString("en")}.`);
  if (cases.withoutStory) lines.push(`  Cases that name no story, kept and shown on none: ${cases.withoutStory.toLocaleString("en")}.`);
  if (cases.linksDropped) lines.push(`  Links left out because they are not http(s) addresses: ${cases.linksDropped.toLocaleString("en")}.`);
  for (const run of runs) {
    lines.push(
      "",
      `${run.file}: ${plural(run.results, "result")}${run.wholeFileRun ? `, all in one run named "${run.wholeFileRun}" (the file has no run column)` : ""}.`,
      ...columnLines(run.columns),
    );
    if (run.unknownCases.length) {
      const shown = run.unknownCases.slice(0, 5).map((key) => JSON.stringify(key)).join(", ");
      lines.push(`  Results skipped because their case is not in the cases export: ${run.unknownCases.length} (${shown}${run.unknownCases.length > 5 ? ", …" : ""}).`);
    }
  }
  if (results.length) {
    lines.push("", "Results, and what each counts as:");
    for (const result of results.slice(0, MAX_WORDS_SHOWN)) lines.push(`  ${result.name}: ${result.count.toLocaleString("en")} → ${result.outcome}`);
    const rest = results.slice(MAX_WORDS_SHOWN);
    if (rest.length) {
      const count = rest.reduce((sum, result) => sum + result.count, 0);
      lines.push(`  … and ${plural(rest.length, "more word", "more words")}, ${plural(count, "result")} together — is "${plan.report.runs[0]?.columns.result?.header}" really the result?`);
    }
    const other = results.filter((result) => result.outcome === "other");
    if (other.length) {
      lines.push(
        `  "other" counts as run, never as a pass or a failure. If ${other.map((result) => `"${result.name}"`).join(", ")} means more, ` +
          `say so with --result "${other[0]!.name}=fail" (${RESULT_OUTCOMES.filter((outcome) => outcome !== "other").join(", ")}).`,
      );
    }
  }
  console.log(lines.join("\n"));
}

function main() {
  const args = process.argv.slice(2);
  const flagsWithValue = new Set(["--runs", "--column", "--result", "--tool"]);
  const positional = args.filter((arg, index) => !arg.startsWith("--") && !flagsWithValue.has(args[index - 1] ?? ""));
  const [projectArg, casesFile, extra] = positional;
  if (!projectArg || !casesFile || extra !== undefined || !/^[A-Za-z][A-Za-z0-9]+$/.test(projectArg)) fail(USAGE);
  for (const arg of args) {
    if (arg.startsWith("--") && !flagsWithValue.has(arg) && !["--dry-run", "--json"].includes(arg)) fail(`Unknown option ${arg}.\n${USAGE}`);
  }
  const projectKey = projectArg.toUpperCase();
  const dryRun = args.includes("--dry-run");
  const asJson = args.includes("--json");

  const profile = loadProject(projectKey);
  if (profile.qmetry) fail(`${projectKey} keeps its test cases in QMetry, which QA Compass reads directly: there is nothing to import.`);
  if (profile.xray) fail(`${projectKey} keeps its test cases in Xray, which QA Compass reads directly: there is nothing to import.`);

  const named: ColumnChoice = Object.fromEntries(pairs(values(args, "--column"), "--column"));
  const results: Record<string, ResultOutcome> = {};
  for (const [word, outcome] of pairs(values(args, "--result"), "--result")) {
    if (!(RESULT_OUTCOMES as readonly string[]).includes(outcome)) fail(`--result ${word}=${outcome}: the outcome is one of ${RESULT_OUTCOMES.join(", ")}.`);
    results[word] = outcome as ResultOutcome;
  }
  const tool = values(args, "--tool")[0];
  if (tool !== undefined && (!tool.trim() || tool.length > 60)) fail("--tool takes the tool's name, such as \"TestRail\".");

  const before = readCsvImport(projectKey);
  const read: { cases: CsvFileInput | null; runs: CsvFileInput[] } = { cases: null, runs: [] };
  let plan: CsvImportPlan;
  try {
    read.cases = readCsvFile(casesFile);
    for (const file of values(args, "--runs")) read.runs.push(readCsvFile(file));
    plan = planCsvImport({
      projectKey,
      cases: read.cases,
      runs: read.runs,
      named,
      saved: profile.csv ?? null,
      ...(tool !== undefined ? { tool } : {}),
      results,
      now: new Date(),
    });
  } catch (error) {
    if (!asJson) throw error;
    // For a page: what is wrong, and the columns of every file that could be read, so a person
    // can point at the right ones and try again. An answer, not a failure of the command.
    console.log(
      JSON.stringify(
        {
          project: projectKey,
          ok: false,
          // The fact without the command line's flags: the page offers the columns to choose instead.
          problem: error instanceof CsvImportError ? error.fact : error instanceof Error ? error.message : String(error),
          field: error instanceof CsvImportError ? error.field : null,
          headers: { cases: read.cases?.parsed.header ?? null, runs: read.runs.map((file) => ({ file: file.name, headers: file.parsed.header })) },
          saved: profile.csv ?? null,
        },
        null,
        2,
      ),
    );
    return;
  }

  let written: { data: string; profile: string } | null = null;
  if (!dryRun) {
    // The data first: a profile that names CSV with no data here says "import it", which is true.
    written = { data: saveCsvImport(plan.data), profile: writeProfile(profile, plan.reading) };
  }

  if (asJson) {
    const { cases, runs, results: resultWords } = plan.report;
    const answer = {
      project: projectKey,
      ok: true,
      dryRun,
      importedAt: plan.data.importedAt,
      replaces: before?.importedAt ?? null,
      cases,
      // A results export may name thousands of cases the cases export lacks; a few show the pattern.
      runs: runs.map((run) => ({ ...run, unknownCases: run.unknownCases.slice(0, 20), unknownCaseCount: run.unknownCases.length })),
      // Most frequent first. A free-text column taken for the result has a word per row, which a
      // page cannot offer to choose from; the count says that is what happened.
      results: resultWords.slice(0, MAX_WORDS_SHOWN),
      resultWordCount: resultWords.length,
      reading: plan.reading,
      written: written !== null,
    };
    console.log(JSON.stringify(answer, null, 2));
    return;
  }
  printReport(plan, projectKey);
  console.log("");
  if (!written) {
    console.log(`Nothing was written (--dry-run). Without it, this replaces ${before ? `the import of ${before.importedAt}` : "nothing — it would be the first import"}.`);
    return;
  }
  console.log(
    `Imported into ${csvImportFile(projectKey)}${before ? `, replacing the import of ${before.importedAt}` : ""}. ` +
      `The ${projectKey} profile now reads these columns. Stories show what these files said at ${plan.data.importedAt}; ` +
      `import again when they change.`,
  );
  if (!plan.data.results) console.log(`No results export was given, so nothing is shown about runs. Add one with --runs <results.csv>.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

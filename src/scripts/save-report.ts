import fs from "node:fs/promises";
import path from "node:path";
import { compassPaths } from "../home.js";
import { fileURLToPath } from "node:url";
import { getJiraIssue } from "../skills/jira.js";
import {
  cardFor,
  parseLegacyIndex,
  renderIndex,
  renderReport,
  splitSections,
  type IndexCard,
  type ReportMeta,
} from "../report/render.js";
import { checkAnalysisSections } from "../analysisSections.js";
import { ANALYSIS_KINDS, validateAnalysisFile, type AnalysisFile, type AnalysisKind } from "../testcases.js";

/**
 * Saves an analysis as <analyses>/<KEY>.html and puts its card at the top of the index, where
 * <analyses> is `analyses/` in the user's QA Compass folder (src/home.ts).
 *
 * Inputs, both written by the analysis skill:
 *   <analyses>/<KEY>.md              — the printed analysis, one `## ` section per output section
 *   <analyses>/<KEY>.testcases.json  — the test cases (required for deep and short reviews)
 * The header (summary, status, priority, parent, labels) is read from Jira, not retyped.
 *
 * The folder is personal: it is outside the tool, so every tester keeps their own reports and nobody
 * else sees them. Its stylesheets are copied in from src/report/ on every save.
 */

const DIR = compassPaths().analyses;
const INDEX_JSON = path.join(DIR, "index.json");
const INDEX_HTML = path.join(DIR, "index.html");
const STYLESHEETS = ["report.css", "index.css"];
const STYLES_SOURCE = fileURLToPath(new URL("../report/", import.meta.url));

const USAGE = `Usage:
  qa-compass report:save <KEY> --kind deep|short|questions|epic [--date YYYY-MM-DD]
  qa-compass report:save --rebuild-index`;

async function exists(file: string): Promise<boolean> {
  return fs.access(file).then(() => true, () => false);
}

async function loadCards(): Promise<IndexCard[]> {
  if (await exists(INDEX_JSON)) {
    return (JSON.parse(await fs.readFile(INDEX_JSON, "utf8")) as { cards: IndexCard[] }).cards;
  }
  // First run: seed the manifest from the hand-written index, so no existing card is lost.
  return (await exists(INDEX_HTML)) ? parseLegacyIndex(await fs.readFile(INDEX_HTML, "utf8")) : [];
}

/**
 * Writes the index, keeping only cards whose report is still on disk — a deleted report must
 * not leave a dead link behind — and refreshes the stylesheets. Returns the cards kept.
 */
async function saveCards(cards: IndexCard[]): Promise<IndexCard[]> {
  await fs.mkdir(DIR, { recursive: true });
  for (const file of STYLESHEETS) await fs.copyFile(path.join(STYLES_SOURCE, file), path.join(DIR, file));

  const kept: IndexCard[] = [];
  for (const card of cards) {
    if (await exists(path.join(DIR, card.href))) kept.push(card);
    else console.log(`Dropped the card of ${card.key}: ${card.href} no longer exists`);
  }

  await fs.writeFile(INDEX_JSON, `${JSON.stringify({ cards: kept }, null, 2)}\n`, "utf8");
  await fs.writeFile(INDEX_HTML, renderIndex(kept), "utf8");
  return kept;
}

function today(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function main() {
  const args = process.argv.slice(2);

  if (args.includes("--rebuild-index")) {
    const kept = await saveCards(await loadCards());
    console.log(`Index rebuilt: ${path.resolve(INDEX_HTML)} (${kept.length} cards)`);
    return;
  }

  const key = args.find((arg) => /^[A-Z][A-Z0-9]+-\d+$/.test(arg));
  const kindIndex = args.indexOf("--kind");
  const kind = (kindIndex === -1 ? undefined : args[kindIndex + 1]) as AnalysisKind | undefined;
  const dateIndex = args.indexOf("--date");
  const date = dateIndex === -1 ? today() : args[dateIndex + 1];

  if (!key || !kind || !ANALYSIS_KINDS.includes(kind) || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    console.error(USAGE);
    process.exit(1);
  }

  const markdownPath = path.join(DIR, `${key}.md`);
  const testCasesPath = path.join(DIR, `${key}.testcases.json`);
  const problems: string[] = [];

  if (!(await exists(markdownPath))) {
    console.error(`${markdownPath} does not exist — write the analysis there first.`);
    process.exit(1);
  }

  const sections = splitSections(await fs.readFile(markdownPath, "utf8"));
  if (!sections.length) problems.push(`${markdownPath} has no "## " sections`);
  // The output format is enforced here rather than left to the skill prompt: a report saved as
  // one kind used to carry another kind's sections, which is how the analysis grew to say the
  // same thing twice — once as prose, once as a row of the test case table.
  problems.push(
    ...checkAnalysisSections(kind, sections.map((section) => section.title)).map(
      (problem) => `${markdownPath}: ${problem}`,
    ),
  );

  let analysis: AnalysisFile | null = null;
  if (await exists(testCasesPath)) {
    const parsed = JSON.parse(await fs.readFile(testCasesPath, "utf8")) as unknown;
    const invalid = validateAnalysisFile(parsed);
    if (invalid.length) {
      problems.push(...invalid.map((problem) => `${testCasesPath}: ${problem}`));
    } else {
      analysis = parsed as AnalysisFile;
      if (analysis.ticket !== key) problems.push(`${testCasesPath} is for ${analysis.ticket}, not ${key}`);
      if (analysis.kind !== kind) problems.push(`${testCasesPath} says kind "${analysis.kind}", but --kind is "${kind}"`);
    }
  } else if (kind === "deep" || kind === "short") {
    problems.push(`${testCasesPath} does not exist — a ${kind} review must save its test cases there`);
  }

  if (problems.length) {
    console.error("Report not saved:");
    problems.forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
  }

  const issue = await getJiraIssue(key);
  const meta: ReportMeta = {
    key: issue.key,
    summary: issue.summary,
    issueType: issue.issueType,
    status: issue.status,
    priority: issue.priority,
    mvpPriority: issue.mvpPriority,
    parent: issue.parent,
    labels: issue.labels,
  };

  const htmlPath = path.join(DIR, `${key}.html`);
  await fs.writeFile(
    htmlPath,
    renderReport({ meta, kind, date, sections, testCases: analysis ? analysis.testCases : null }),
    "utf8",
  );

  // Re-analysis replaces the ticket's card and moves it to the top.
  const cards = (await loadCards()).filter((card) => card.key !== key);
  const kept = await saveCards([cardFor(meta, kind, date), ...cards]);

  // Absolute paths: the reply links to the report, and the terminal makes them clickable.
  console.log(`Saved: ${path.resolve(htmlPath)}`);
  console.log(`Index updated: ${path.resolve(INDEX_HTML)} (${kept.length} cards)`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

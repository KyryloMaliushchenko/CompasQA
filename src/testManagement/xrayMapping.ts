/**
 * Xray Cloud's answers, turned into what QA Compass shows. Pure, so every rule here is tested on
 * invented answers: src/skills/xray.ts asks Xray, src/testManagement/xray.ts puts the two together.
 *
 * Every name in this file — the hosts, the link that says a test covers a story, the run statuses,
 * the fields of a run — comes from Xray's documentation, not from a site anyone here could try.
 * That is what `tool:check` is for: until it has read real data with them, none of this is used.
 */
import type { CaseCycle } from "../storyRuns.js";
import { resultVocabulary } from "./results.js";
import type { StoryRunBug } from "./types.js";

/**
 * Xray Cloud's own hosts, by region. A profile names a region, never a host, so a profile written
 * by someone else cannot send the Xray key to an address of their choosing.
 */
export const XRAY_REGIONS = {
  global: "https://xray.cloud.getxray.app",
  us: "https://us.xray.cloud.getxray.app",
  eu: "https://eu.xray.cloud.getxray.app",
  au: "https://au.xray.cloud.getxray.app",
} as const;
export type XrayRegion = keyof typeof XRAY_REGIONS;

/**
 * Xray's built-in run statuses: TODO (in an execution, not run yet), EXECUTING, PASSED, FAILED and
 * ABORTED. An aborted run did not finish, so it is red the way a blocked one is, never a pass.
 * EXECUTING is a run under way: "other", run but not passed — like an in-progress result anywhere.
 * BLOCKED is not built in, but teams add it so often that leaving it "other" would hide a red result.
 * Any other status a team added is "other".
 */
export const XRAY_RESULTS = resultVocabulary("TODO", {
  PASSED: "pass",
  FAILED: "fail",
  ABORTED: "blocked",
  BLOCKED: "blocked",
});

const STORY_KEY = /^[A-Z][A-Z0-9]+-\d+$/;
const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/i;
const ISSUE_ID = /^\d+$/;

/** A JQL string literal: quotes and backslashes escaped, so a name can never end the query early. */
export function jqlString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * The tests covering a story. Xray Cloud keeps coverage as a Jira issue link — "is tested by" read
 * from the story — so Jira finds them, and the issue type keeps out anything else linked that way.
 */
export function coverageJql(storyKey: string, config: { testIssueType: string; coverageLink: string }): string {
  if (!STORY_KEY.test(storyKey)) throw new Error(`"${storyKey}" is not a story key`);
  return (
    `issue in linkedIssues(${jqlString(storyKey)}, ${jqlString(config.coverageLink)}) ` +
    `AND issuetype = ${jqlString(config.testIssueType)} ORDER BY key ASC`
  );
}

/** "/Checkout/Payments" → "Checkout / Payments", as folder paths read everywhere else; the root is none. */
export function folderPath(folder: { path?: unknown } | null | undefined): string | null {
  const path = typeof folder?.path === "string" ? folder.path : "";
  const parts = path
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length ? parts.join(" / ") : null;
}

/** A test as Jira lists it: Xray addresses a test by its issue id, people by its key. */
export interface XrayCase {
  id: string;
  key: string;
}

/** One test run as Xray's GraphQL answers it — every field optional, because none was seen. */
export interface XrayTestRun {
  id?: unknown;
  status?: { name?: unknown } | null;
  test?: { issueId?: unknown } | null;
  testExecution?: { issueId?: unknown; jira?: Record<string, unknown> | null } | null;
  defects?: unknown[] | null;
  steps?: { defects?: unknown[] | null }[] | null;
}

const text = (value: unknown): string => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");

/** A Jira status as Xray's `jira` field returns it: an object with a name, or a bare name. */
function statusName(value: unknown): string | null {
  if (typeof value === "string") return value || null;
  if (typeof value === "object" && value !== null) return text((value as { name?: unknown }).name) || null;
  return null;
}

/**
 * Each of the story's tests with the runs it has had. A Test Execution is what Xray groups runs in,
 * so it is the "cycle"; the run's status is the result there. A run of a test the story does not
 * link, or one outside any execution, is left out. A test with no run at all is listed with none.
 */
export function caseCyclesFromRuns(cases: XrayCase[], runs: XrayTestRun[]): { testCaseKey: string; cycles: CaseCycle[] }[] {
  const byIssueId = new Map(cases.map((testCase) => [testCase.id, { testCaseKey: testCase.key.toUpperCase(), cycles: [] as CaseCycle[] }]));
  for (const run of runs) {
    const entry = byIssueId.get(text(run.test?.issueId));
    const execution = run.testExecution;
    if (!entry || !execution) continue;
    const jira = execution.jira ?? {};
    entry.cycles.push({
      id: text(execution.issueId),
      // An execution without its key stays without one, so the check reports it instead of hiding it.
      key: text(jira["key"]).toUpperCase(),
      summary: text(jira["summary"]),
      status: statusName(jira["status"]),
      executionResult: text(run.status?.name) || null,
    });
  }
  return [...byIssueId.values()];
}

/** A defect linked to a run of one of the story's tests, as Xray names it: an issue id or a key. */
export interface DefectLink {
  defect: string;
  cycle: string;
  testCaseKey: string;
}

/**
 * Every defect linked to the story's runs — on the run, or on one of its steps, where a tester who
 * executes step by step files them. A reference that is neither an issue id nor a key is refused:
 * dropping it would hide a bug, and it means Xray answers in a shape this adapter does not know.
 */
export function defectLinks(cases: XrayCase[], runs: XrayTestRun[]): DefectLink[] {
  const keyOf = new Map(cases.map((testCase) => [testCase.id, testCase.key.toUpperCase()]));
  const links: DefectLink[] = [];
  for (const run of runs) {
    const testCaseKey = keyOf.get(text(run.test?.issueId));
    if (!testCaseKey || !run.testExecution) continue;
    const cycle = text(run.testExecution.jira?.["key"]).toUpperCase();
    const references = [...(run.defects ?? []), ...(run.steps ?? []).flatMap((step) => step?.defects ?? [])];
    for (const reference of new Set(references.map(text))) {
      if (!ISSUE_ID.test(reference) && !ISSUE_KEY.test(reference)) {
        throw new Error("Xray API (test runs) listed a defect that is neither an issue id nor an issue key.");
      }
      links.push({ defect: ISSUE_KEY.test(reference) ? reference.toUpperCase() : reference, cycle, testCaseKey });
    }
  }
  return links;
}

/** What Jira says about an issue: enough to name a bug and to tell whether it is done. */
export interface JiraIssueBrief {
  key: string;
  summary: string;
  status: string | null;
  statusCategory: string | null;
}

export const UNREADABLE_BUG = "(could not be read in Jira)";

/**
 * The bugs, one per issue, with every execution each was linked on. The same bug named by its id in
 * one run and by its key in another is one bug. A bug Jira would not show keeps the reference it
 * was linked by, and no status category — so it never lands in the retest queue on a guess.
 */
export function bugsFromLinks(
  links: DefectLink[],
  issues: Map<string, JiraIssueBrief | null>,
): (StoryRunBug & { links: { cycle: string; testCaseKey: string }[] })[] {
  const bugs = new Map<string, StoryRunBug & { links: { cycle: string; testCaseKey: string }[] }>();
  for (const link of links) {
    const issue = issues.get(link.defect) ?? null;
    const key = issue?.key.toUpperCase() || link.defect;
    const bug = bugs.get(key) ?? {
      key,
      summary: issue ? issue.summary : UNREADABLE_BUG,
      status: issue?.status ?? null,
      statusCategory: issue?.statusCategory ?? null,
      cycles: [],
      testCaseKeys: [],
      links: [],
    };
    if (!bug.cycles.includes(link.cycle)) bug.cycles.push(link.cycle);
    if (!bug.testCaseKeys.includes(link.testCaseKey)) bug.testCaseKeys.push(link.testCaseKey);
    if (!bug.links.some((known) => known.cycle === link.cycle && known.testCaseKey === link.testCaseKey)) {
      bug.links.push({ cycle: link.cycle, testCaseKey: link.testCaseKey });
    }
    bugs.set(key, bug);
  }
  return [...bugs.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** `items` in slices of `size`: Xray answers at most a hundred of anything per request. */
export function chunks<T>(items: T[], size: number): T[][] {
  const slices: T[][] = [];
  for (let start = 0; start < items.length; start += size) slices.push(items.slice(start, start + size));
  return slices;
}

/** One page of a paged Xray answer. */
export interface XrayPage<T> {
  total?: unknown;
  results?: T[] | null;
}

/**
 * Every page of a paged answer, read in turn until `total` is reached. A page that comes back empty
 * before then ends the reading rather than asking forever; more than `maxItems` is refused rather
 * than cut short, because a list missing its end reads as complete.
 */
export async function collectPages<T>(
  label: string,
  fetchPage: (start: number) => Promise<XrayPage<T>>,
  maxItems = 10_000,
): Promise<T[]> {
  const items: T[] = [];
  for (;;) {
    const page = await fetchPage(items.length);
    const results = page.results ?? [];
    items.push(...results);
    if (items.length > maxItems) throw new Error(`${label}: more than ${maxItems} answers, too many to read here.`);
    const total = typeof page.total === "number" ? page.total : items.length;
    if (results.length === 0 || items.length >= total) return items;
  }
}

/**
 * The bugs linked to a story's runs, for a tool that names them and leaves Jira to say what they
 * are. An adapter lists each link — which bug, on which case, in which run — and this reads each bug
 * once from Jira and folds the links into one entry per bug. Pure apart from the read it is handed.
 */
import { mapLimited } from "../mapLimited.js";
import type { StoryRunBug } from "./types.js";

/** One bug linked to one test case's result in one run, as the tool names it: an issue id or key, or other text. */
export interface DefectLink {
  defect: string;
  cycle: string;
  testCaseKey: string;
}

/** What Jira says about an issue: enough to name a bug and to tell whether it is done. */
export interface JiraIssueBrief {
  key: string;
  summary: string;
  status: string | null;
  statusCategory: string | null;
}

export const UNREADABLE_BUG = "(could not be read in Jira)";
/** A bug a tool names by something Jira cannot be asked about: another tracker's number, a link elsewhere. */
export const NOT_A_JIRA_KEY = "(not a Jira key, so not looked up)";

export type LinkedBug = StoryRunBug & { links: { cycle: string; testCaseKey: string }[] };

/**
 * The bugs, one per issue, with every execution each was linked on. The same bug named by its id in
 * one run and by its key in another is one bug. A bug Jira would not show keeps the reference it
 * was linked by, and no status category — so it never lands in the retest queue on a guess.
 */
export function bugsFromLinks(links: DefectLink[], issues: Map<string, JiraIssueBrief | null>): LinkedBug[] {
  const bugs = new Map<string, LinkedBug>();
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

// Bugs are read from Jira one by one; a few at a time keeps a story with many to seconds.
const CONCURRENCY = 6;

/**
 * Reads each linked bug once and folds the links. `readable` says which references Jira can be
 * asked about at all: a reference it cannot read keeps no status, which is better than asking Jira
 * for a number another tracker gave and being answered about some other issue.
 */
export async function readLinkedBugs(
  links: DefectLink[],
  read: (reference: string) => Promise<JiraIssueBrief | null>,
  readable: (reference: string) => boolean = () => true,
): Promise<LinkedBug[]> {
  const references = [...new Set(links.map((link) => link.defect))].filter(readable);
  const answers = await mapLimited(references, CONCURRENCY, (reference) => read(reference).catch(() => null));
  const issues = new Map<string, JiraIssueBrief | null>(references.map((reference, index) => [reference, answers[index] ?? null]));
  const asked = new Set(references);
  // A bug nobody asked Jira about must not read as one Jira failed to show.
  return bugsFromLinks(links, issues).map((bug) =>
    bug.summary === UNREADABLE_BUG && !asked.has(bug.key) ? { ...bug, summary: NOT_A_JIRA_KEY } : bug,
  );
}

/**
 * What of a tester's own QA work is unfinished, as facts rather than advice. Pure.
 *
 * `qa:my-stories` already says where each of the viewer's stories stands. This reads the same
 * facts and keeps only the ones that are a **contradiction** — work that was started and left,
 * or a state that cannot be right — because a reminder that fires on things that are fine is one
 * people learn to ignore, and then it is worse than nothing.
 *
 * So "no test cases yet" is not on its own a finding: a story whose design sub-task is in
 * progress is a story whose test cases are being written right now. What is a finding is an
 * *execute* sub-task in progress with nothing linked, or an analysis that suggested fourteen
 * cases none of which reached the test management tool. Each item below is one line of fact and the story it is
 * about; what to do with it is the tester's call, as everywhere else.
 *
 * One check that is deliberately **not** here: a missing QA sub-task. The search this is built
 * on returns the sub-tasks assigned to the viewer and open, so a role that is absent may simply
 * be somebody else's or already done. Absence here is not evidence, and `jira:qa-subtasks` is
 * the command that really knows.
 */
import type { SavedAnalysisStatus } from "./analysisFiles.js";
import type { MyQaStory } from "./myQaStories.js";
import type { RequirementChange } from "./requirementChanges.js";

export type AttentionKind =
  | "requirements-changed"
  | "executing-without-cases"
  | "not-analysed"
  | "cases-not-created"
  | "open-questions";

/**
 * Most quietly costly first, which is also the order they are listed in. Requirements that moved
 * after the analysis come top because nothing else notices them: the review still reads well,
 * the cases still pass, and they are testing last week's acceptance criteria.
 */
const ORDER: AttentionKind[] = [
  "requirements-changed",
  "executing-without-cases",
  "not-analysed",
  "cases-not-created",
  "open-questions",
];

export interface AttentionItem {
  key: string;
  summary: string;
  status: string;
  statusCategory: string | null;
  kind: AttentionKind;
  /** One line, a fact and nothing else — no "you should". */
  fact: string;
}

export interface StoryFacts {
  story: MyQaStory;
  analysis: SavedAnalysisStatus;
  /** Null when the project keeps its cases in no tool this can read, which is not a gap. */
  testCases: { total: number } | null;
  /** Null when nothing was asked — no saved analysis means no moment to measure "since" from. */
  changes: RequirementChange[] | null;
}

const FIELD_NAMES: Record<string, string> = {
  summary: "Summary",
  description: "Description",
  acceptanceCriteria: "Acceptance Criteria",
};

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function times(n: number): string {
  return n === 1 ? "once" : n === 2 ? "twice" : `${n} times`;
}

/** In progress, by Jira's category rather than by a status name — names differ per project. */
function started(statusCategory: string | null): boolean {
  return statusCategory === "indeterminate";
}

export function attentionFor(facts: StoryFacts): AttentionItem[] {
  const { story, analysis, testCases, changes } = facts;
  const about = (kind: AttentionKind, fact: string): AttentionItem => ({
    key: story.key,
    summary: story.summary,
    status: story.status,
    statusCategory: story.statusCategory,
    kind,
    fact,
  });

  const items: AttentionItem[] = [];
  const executing = story.qaSubtasks.some((subtask) => subtask.role === "execute" && started(subtask.statusCategory));
  const noCases = testCases !== null && testCases.total === 0;

  // Formatting-only edits are left out here as they are in the card: PROJ's stories are recoloured
  // while they are being written, and an alarm over a recolour teaches people to skip the real one.
  const real = (changes ?? []).filter((change) => !change.formattingOnly);
  if (analysis.saved && real.length > 0) {
    const edits = real.reduce((n, change) => n + change.edits, 0);
    const fields = list(real.map((change) => FIELD_NAMES[change.field] ?? change.field));
    items.push(about("requirements-changed", `${fields} edited ${times(edits)} since the analysis was saved`));
  }

  if (executing && noCases) {
    items.push(about("executing-without-cases", "Execution is in progress and no test case is linked"));
  }

  if (executing && !analysis.saved) {
    items.push(about("not-analysed", "Execution is in progress and no analysis is saved"));
  }

  // Only when execution has not started: there the stronger line above already says it.
  if (!executing && analysis.saved && noCases && (analysis.suggestedTestCases ?? 0) > 0) {
    const suggested = analysis.suggestedTestCases ?? 0;
    items.push(
      about(
        "cases-not-created",
        `The analysis suggests ${suggested} test case${suggested === 1 ? "" : "s"} and none is linked to the story`,
      ),
    );
  }

  if (analysis.saved && (analysis.openQuestions ?? 0) > 0) {
    const open = analysis.openQuestions ?? 0;
    items.push(about("open-questions", `${open} open question${open === 1 ? "" : "s"} in the analysis`));
  }

  return items;
}

/**
 * Every story's items, worst first — but **grouped by story**, so two findings about the same
 * one sit together. Sorting by kind alone put a story's changed requirements at the top and its
 * open questions four rows down, which reads as two jobs when it is one story to open.
 *
 * A story is ranked by its worst finding, and within a story the same order applies. Jira's own
 * ordering never shows through, so the list does not reshuffle when somebody touches a ticket.
 */
export function attentionItems(stories: StoryFacts[]): AttentionItem[] {
  const items = stories.flatMap(attentionFor);
  const rank = (kind: AttentionKind) => ORDER.indexOf(kind);
  const worst = new Map<string, number>();
  for (const item of items) {
    worst.set(item.key, Math.min(worst.get(item.key) ?? Number.POSITIVE_INFINITY, rank(item.kind)));
  }
  return items.sort(
    (a, b) =>
      worst.get(a.key)! - worst.get(b.key)! || a.key.localeCompare(b.key) || rank(a.kind) - rank(b.kind),
  );
}

/** The same list as lines, for a terminal or a scheduled run — where there is no page to draw it. */
export function attentionText(items: AttentionItem[], project: string): string {
  if (items.length === 0) return `Nothing is waiting on you in ${project}.`;
  const lines = items.map((item) => `  ${item.key}  ${item.fact}`);
  const stories = new Set(items.map((item) => item.key)).size;
  return [
    `${items.length} thing${items.length === 1 ? "" : "s"} waiting on you in ${project}, across ${stories} ${
      stories === 1 ? "story" : "stories"
    }:`,
    ...lines,
  ].join("\n");
}

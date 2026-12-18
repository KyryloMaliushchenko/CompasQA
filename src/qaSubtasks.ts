/**
 * The team's QA sub-task convention: a story carries one sub-task for designing its test cases
 * and one for executing them. The titles, the sub-task issue type and the status names differ
 * per project, so they live in projects/<KEY>.json — this module only renders and matches them.
 *
 * Nothing here talks to Jira, so it is unit-tested without a network.
 */

/** The two sub-tasks a story gets. */
export const QA_SUBTASK_ROLES = ["design", "execute"] as const;

export type QaSubtaskRole = (typeof QA_SUBTASK_ROLES)[number];

export interface QaSubtaskConfig {
  /** The project's sub-task issue type, e.g. "Sub-task" — Jira rejects an unknown name. */
  issueType: string;
  /** Title templates; `{summary}` is replaced by the story's summary. */
  summaries: Record<QaSubtaskRole, string>;
  /** The status both sub-tasks are moved to when they are created; null leaves them alone. */
  inProgressStatus: string | null;
  /** The status the design sub-task is moved to once the test cases exist; null leaves it alone. */
  doneStatus: string | null;
}

/** Jira refuses a summary longer than this, so a long story title is cut rather than rejected. */
export const JIRA_SUMMARY_MAX = 255;

/** The literal text a template starts with, which is what identifies an existing sub-task. */
export function qaSubtaskPrefix(template: string): string {
  const placeholder = template.indexOf("{summary}");
  return (placeholder === -1 ? template : template.slice(0, placeholder)).trim();
}

/**
 * The title of a story's sub-task. A story summary long enough to push the title past Jira's
 * 255-character limit is truncated — the prefix is what makes the sub-task findable, so it is
 * the story part that gives way.
 */
export function renderQaSubtaskSummary(template: string, storySummary: string): string {
  const story = storySummary.trim();
  const full = template.replace("{summary}", story);
  if (full.length <= JIRA_SUMMARY_MAX) return full;

  const keep = story.length - (full.length - JIRA_SUMMARY_MAX) - 1;
  if (keep <= 0) return full.slice(0, JIRA_SUMMARY_MAX);
  return template.replace("{summary}", `${story.slice(0, keep).trimEnd()}…`);
}

/**
 * The story's existing sub-task for this role, if it has one. Matched on the template's prefix
 * and case-insensitively: the convention is written by hand, and "Test cases" and "Test Cases"
 * both occur in PROJ.
 */
export function findQaSubtask<T extends { summary: string }>(
  subtasks: readonly T[],
  template: string,
): T | undefined {
  const prefix = qaSubtaskPrefix(template).toLowerCase();
  if (!prefix) return undefined;
  return subtasks.find((subtask) => subtask.summary.trim().toLowerCase().startsWith(prefix));
}

/**
 * Which QA sub-task a title belongs to, or null for any other sub-task ([FE], [BE], …).
 * Uses the same prefix match as findQaSubtask, so the two never disagree about a sub-task.
 */
export function qaSubtaskRole(
  summary: string,
  summaries: Record<QaSubtaskRole, string>,
): QaSubtaskRole | null {
  return QA_SUBTASK_ROLES.find((role) => findQaSubtask([{ summary }], summaries[role])) ?? null;
}

/**
 * Why the two templates cannot tell the sub-tasks apart, or null when they can. One prefix that
 * starts with the other would make every design sub-task match the execute role as well.
 */
export function qaSubtaskPrefixConflict(summaries: Record<QaSubtaskRole, string>): string | null {
  const design = qaSubtaskPrefix(summaries.design).toLowerCase();
  const execute = qaSubtaskPrefix(summaries.execute).toLowerCase();
  if (!design || !execute) return "both templates need text before {summary} to be found again";
  if (design === execute) return "both templates start with the same text";
  if (design.startsWith(execute) || execute.startsWith(design)) {
    return "one template's text before {summary} starts with the other's, so a sub-task matches both";
  }
  return null;
}

/**
 * Why this issue cannot carry QA sub-tasks, or null when it can. They hang off a story: a sub-task
 * cannot have sub-tasks, and an epic is above the stories that do — two created on it would be
 * QA work filed where nobody looks for it.
 *
 * Decided by Jira's level of the issue type, which is the same in every project. An issue read
 * without a level falls back to the type's name, which is all this check had before.
 */
export function qaSubtaskRefusal(issue: {
  key: string;
  issueType: string;
  issueTypeLevel: number | null;
}): string | null {
  const named = issue.issueType.toLowerCase().replace(/[-\s]/g, "").includes("subtask");
  if (issue.issueTypeLevel === null ? named : issue.issueTypeLevel < 0) {
    return `${issue.key} is itself a ${issue.issueType} — pass the story, not one of its sub-tasks.`;
  }
  if (issue.issueTypeLevel !== null && issue.issueTypeLevel > 0) {
    return `${issue.key} (${issue.issueType}) sits above the stories — QA sub-tasks belong on the stories under it, so pass one of those.`;
  }
  return null;
}

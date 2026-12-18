/**
 * The stories a tester has open QA work on: their open sub-tasks reduced to the QA ones (by the
 * project's convention, the same match jira:qa-subtasks uses) and grouped by parent story. Pure.
 */
import { qaSubtaskRole, type QaSubtaskRole } from "./qaSubtasks.js";
import type { JiraOpenSubtask } from "./skills/jira.js";

export interface MyQaStory {
  key: string;
  summary: string;
  status: string;
  statusCategory: string | null;
  qaSubtasks: { key: string; role: QaSubtaskRole; status: string; statusCategory: string | null }[];
}

export function groupMyQaStories(
  subtasks: JiraOpenSubtask[],
  summaries: Record<QaSubtaskRole, string>,
): MyQaStory[] {
  const stories = new Map<string, MyQaStory>();
  for (const subtask of subtasks) {
    const role = qaSubtaskRole(subtask.summary, summaries);
    if (!role || !subtask.parent) continue;
    const story = stories.get(subtask.parent.key) ?? { ...subtask.parent, qaSubtasks: [] };
    story.qaSubtasks.push({ key: subtask.key, role, status: subtask.status, statusCategory: subtask.statusCategory });
    stories.set(story.key, story);
  }
  // Design before execute within a story; stories keep Jira's order (most recently updated first).
  for (const story of stories.values()) {
    story.qaSubtasks.sort((a, b) => (a.role === b.role ? 0 : a.role === "design" ? -1 : 1));
  }
  return [...stories.values()];
}

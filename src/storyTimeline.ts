/**
 * A story's life in Jira, newest first — for the QA pipeline UI, which shows it on the card and
 * marks what happened since the viewer last looked. Pure: the command reads the issue and its
 * changelog, this only orders and condenses them.
 *
 * Only what a tester reads a story for: when it was created, how its status moved, who it was
 * assigned to, when its requirements were edited, when it was planned into a release or a sprint,
 * and what was said in comments. Everything else in the changelog (labels, links, rank, watchers)
 * is left out — a history that lists every field is one nobody reads.
 */
import type { ChangelogHistory, RequirementField } from "./requirementChanges.js";

export type TimelineEvent =
  | { at: string; by: string | null; kind: "created" }
  | { at: string; by: string | null; kind: "status"; from: string | null; to: string | null }
  | { at: string; by: string | null; kind: "assignee"; to: string | null }
  | { at: string; by: string | null; kind: "edited"; field: RequirementField; edits: number }
  /**
   * What was added to and taken out of the field. Jira logs a sprint change as the whole list
   * before and after ("Sprint 19, Sprint 20, Sprint 21"), which hides the one sprint that moved.
   */
  | { at: string; by: string | null; kind: "planned"; field: "fixVersion" | "sprint"; added: string[]; removed: string[] }
  | { at: string; by: string | null; kind: "comment"; text: string };

export interface TimelineInput {
  created: string;
  creator: string | null;
  histories: ChangelogHistory[];
  comments: { created: string; author: string | null; text: string }[];
  fieldIds: Record<RequirementField, string | null> & { sprint: string | null };
}

/**
 * Edits of one field by one person this close together are one sitting: PROJ's stories are written
 * in Jira, and a description gets saved eleven times in an afternoon. Shown one by one they would
 * bury the status changes they sit between.
 */
const SITTING_MS = 60 * 60_000;
const EXCERPT = 180;

export function storyTimeline(input: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [{ at: input.created, by: input.creator, kind: "created" }];
  const requirementOf = new Map<string, RequirementField>();
  for (const field of ["summary", "description", "acceptanceCriteria"] as const) {
    const id = input.fieldIds[field];
    if (id) requirementOf.set(id, field);
  }

  const histories = [...input.histories].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  for (const history of histories) {
    for (const item of history.items) {
      const at = history.created;
      const by = history.author;
      const requirement = item.fieldId ? requirementOf.get(item.fieldId) : undefined;
      if (item.fieldId === "status") events.push({ at, by, kind: "status", from: item.from, to: item.to });
      else if (item.fieldId === "assignee") events.push({ at, by, kind: "assignee", to: item.to });
      else if (item.fieldId === "fixVersions" || (input.fieldIds.sprint && item.fieldId === input.fieldIds.sprint)) {
        const before = names(item.from);
        const after = names(item.to);
        const added = after.filter((name) => !before.includes(name));
        const removed = before.filter((name) => !after.includes(name));
        const field = item.fieldId === "fixVersions" ? "fixVersion" : "sprint";
        if (added.length || removed.length) events.push({ at, by, kind: "planned", field, added, removed });
      } else if (requirement) {
        const last = [...events].reverse().find((event) => event.kind === "edited" && event.field === requirement);
        if (last && last.kind === "edited" && last.by === by && Date.parse(at) - Date.parse(last.at) <= SITTING_MS) {
          last.edits += 1;
          last.at = at;
        } else {
          events.push({ at, by, kind: "edited", field: requirement, edits: 1 });
        }
      }
    }
  }

  for (const comment of input.comments) {
    const text = comment.text.replace(/\s+/g, " ").trim();
    events.push({
      at: comment.created,
      by: comment.author,
      kind: "comment",
      text: text.length > EXCERPT ? `${text.slice(0, EXCERPT).trimEnd()}…` : text,
    });
  }

  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

/** A changelog value that may list several sprints or versions, as names. */
function names(value: string | null): string[] {
  return (value ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
}

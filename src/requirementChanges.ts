/**
 * How a story's requirements changed after a point in time — for the QA pipeline UI, which says
 * when a saved analysis was written against text that has since been edited. Pure: the command
 * reads Jira's changelog, this only interprets it.
 *
 * Jira's changelog carries the whole text of a summary, description or rich-text custom field
 * before and after every edit, in wiki markup. So the text a story had at a given moment is the
 * `from` of the first edit after it, and the text it has now is the `to` of the last — the net
 * change, however many edits came in between.
 */

/** The fields a QA analysis is written against. */
export type RequirementField = "summary" | "description" | "acceptanceCriteria";

export interface ChangelogHistory {
  created: string;
  author: string | null;
  items: { fieldId: string | null; from: string | null; to: string | null }[];
}

export interface RequirementChange {
  field: RequirementField;
  /** How many edits of this field came after `since`. */
  edits: number;
  lastEditedAt: string;
  lastEditedBy: string | null;
  /** The text when `since` was taken, and now — colour markup and trailing spaces stripped. */
  before: string;
  after: string;
  /**
   * True when the edits changed nothing but formatting (colours, spacing). PROJ's stories are
   * recoloured often while being written, and an alarm over a recolour is one people learn to skip.
   */
  formattingOnly: boolean;
}

/**
 * Strips what changes the look of the text and not its words: Jira's `{color:…}` spans and
 * whitespace at line ends. Bold, headings and lists stay, because a heading that became a list
 * item may well be a changed requirement.
 */
export function normaliseRequirementText(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .replace(/\{color(?::[^}]*)?\}/g, "")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

/**
 * The net change of each requirement field after `since` (an ISO time), oldest field first in the
 * order summary, description, acceptance criteria. A field with no edit after `since` is absent.
 * With `since` null every edit counts, and `before` is the text the field was first given.
 */
export function requirementChangesSince(
  histories: ChangelogHistory[],
  fieldIds: Record<RequirementField, string | null>,
  since: string | null,
): RequirementChange[] {
  const after = since === null ? Number.NEGATIVE_INFINITY : Date.parse(since);
  const ordered = [...histories].sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  const changes: RequirementChange[] = [];

  for (const field of ["summary", "description", "acceptanceCriteria"] as const) {
    const id = fieldIds[field];
    if (!id) continue;
    const edits = ordered.flatMap((history) =>
      Date.parse(history.created) > after
        ? history.items.filter((item) => item.fieldId === id).map((item) => ({ history, item }))
        : [],
    );
    if (edits.length === 0) continue;
    const first = edits[0]!;
    const last = edits[edits.length - 1]!;
    const before = normaliseRequirementText(first.item.from ?? "");
    const now = normaliseRequirementText(last.item.to ?? "");
    changes.push({
      field,
      edits: edits.length,
      lastEditedAt: last.history.created,
      lastEditedBy: last.history.author,
      before,
      after: now,
      formattingOnly: before === now,
    });
  }
  return changes;
}

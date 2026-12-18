/**
 * The run checklist of a ticket analysis: the part of the saved `<KEY>.md` that is
 * deliberately *not* test cases — what must be true before the run, what the change does beyond
 * the feature, and what is worth poking at.
 *
 * It is parsed out of the report rather than kept in `<KEY>.testcases.json`, because that file is
 * validated against QMetry's shape and feeds `qmetry:create`; a checklist item has no steps and no
 * expected result and would have to be faked into one. The analysis prints it as a `## ` section
 * with bold group names and `- ` items, which is all this reads.
 */

export interface ChecklistGroup {
  /** "Before the run", "Around the change", "Worth poking" — or "" for items written under no group. */
  title: string;
  items: string[];
}

const HEADING = /^##\s+(.+?)\s*$/;
const GROUP = /^\*\*(.+?)\*\*:?\s*$/;
const ITEM = /^[-*]\s+(.*)$/;

/** A section whose title starts with "Run Checklist" — the rest of the title is free text. */
function isChecklistHeading(title: string): boolean {
  return /^run\s+checklist\b/i.test(title.replace(/\*\*/g, "").trim());
}

/**
 * The checklist of an analysis, group by group. Empty when the report has no such section or the
 * section only states that there is nothing beyond the cases — which is a valid analysis, so it is
 * not an error anywhere.
 *
 * Continuation lines are joined into the item above them: the reports wrap at ~95 columns and an
 * item that names its source is regularly two lines long.
 */
export function extractRunChecklist(markdown: string): ChecklistGroup[] {
  const groups: ChecklistGroup[] = [];
  let inSection = false;
  let current: ChecklistGroup | null = null;

  const open = (title: string): ChecklistGroup => {
    const group: ChecklistGroup = { title, items: [] };
    groups.push(group);
    return group;
  };

  for (const raw of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const heading = HEADING.exec(raw);
    if (heading) {
      // Any other `## ` section ends the checklist.
      if (inSection) break;
      inSection = isChecklistHeading(heading[1]!);
      continue;
    }
    if (!inSection) continue;

    const line = raw.trim();
    if (!line) continue;

    const group = GROUP.exec(line);
    if (group) {
      current = open(group[1]!.trim());
      continue;
    }

    const item = ITEM.exec(line);
    if (item) {
      // A checkbox is tolerated on the way in and dropped: Jira renders a plain bullet list.
      const text = item[1]!.replace(/^\[[ xX]?\]\s*/, "").trim();
      if (!text) continue;
      if (!current) current = open("");
      current.items.push(text);
      continue;
    }

    // Prose between the bullets ("Nothing beyond the test cases below.") is not an item; only a
    // wrapped continuation of one is kept.
    if (current && current.items.length) {
      current.items[current.items.length - 1] += ` ${line}`;
    }
  }

  return groups.filter((group) => group.items.length);
}

/** Total items, for the one-line summary a command prints before it writes anything. */
export function countChecklistItems(groups: ChecklistGroup[]): number {
  return groups.reduce((total, group) => total + group.items.length, 0);
}

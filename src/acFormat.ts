import type { AdfNode } from "./adf.js";

/**
 * Turns drafted acceptance criteria into the ADF format this code writes AC in:
 * **one paragraph per criterion**, its first line the title ("AC1 — …"), then Given/When/Then as
 * further lines of the same paragraph separated by `hardBreak` — not as separate paragraphs, which
 * is what Jira produces if you simply type them and is not how the field is kept.
 *
 * The title and the leading Gherkin keyword of each line are bold, so a long criterion stays
 * scannable in a narrow Jira field; the rest of the line is plain.
 *
 * It lives here rather than in `src/scripts/` so it can be unit-tested: the script around it is a
 * CLI that runs on import, and the shape of this ADF is the part that is easy to get quietly wrong.
 */

export interface CriterionInput {
  /** The paragraph's first line, e.g. "AC1 — Publish button is shown once the product has a price". */
  heading: string;
  /** The remaining lines of the same paragraph (Given / When / Then / And). */
  lines?: string[];
}

export interface AcFileInput {
  /** An optional intro paragraph — e.g. where these AC came from. */
  preamble?: string[];
  criteria: CriterionInput[];
}

/** Matched at the start of a line only, so "Givens" and a keyword mid-sentence are left alone. */
const GHERKIN_KEYWORDS = ["Given", "When", "Then", "And", "But"];

export const bold = (text: string): AdfNode => ({
  type: "text",
  text,
  marks: [{ type: "strong" }],
});

/** "Then the lock is removed" → bold "Then" followed by the plain rest of the line. */
export function gherkinLine(line: string): AdfNode[] {
  const keyword = GHERKIN_KEYWORDS.find(
    (word) => line === word || line.startsWith(`${word} `),
  );

  if (!keyword) return [{ type: "text", text: line }];

  const rest = line.slice(keyword.length);

  return rest ? [bold(keyword), { type: "text", text: rest }] : [bold(keyword)];
}

/** The preamble: every line plain, joined by hardBreak inside one paragraph. */
export function plainParagraph(lines: string[]): AdfNode {
  const content: AdfNode[] = [];

  lines.forEach((line, index) => {
    if (index > 0) content.push({ type: "hardBreak" });
    content.push({ type: "text", text: line });
  });

  return { type: "paragraph", content };
}

export function criterionParagraph(criterion: CriterionInput): AdfNode {
  const content: AdfNode[] = [bold(criterion.heading)];

  for (const line of criterion.lines ?? []) {
    content.push({ type: "hardBreak" });
    content.push(...gherkinLine(line));
  }

  return { type: "paragraph", content };
}

export function buildNodes(input: AcFileInput): AdfNode[] {
  const nodes: AdfNode[] = [];

  if (input.preamble && input.preamble.length > 0) {
    nodes.push(plainParagraph(input.preamble));
  }

  for (const criterion of input.criteria) {
    nodes.push(criterionParagraph(criterion));
  }

  return nodes;
}

/** The plain text of one built paragraph — what `--dry-run` prints so it can be read before it is sent. */
export function paragraphText(node: AdfNode): string {
  return (node.content ?? [])
    .map((child) => (child.type === "hardBreak" ? "\n" : ((child as { text?: string }).text ?? "")))
    .join("");
}

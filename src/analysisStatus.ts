/**
 * What a saved analysis (`<KEY>.md` + `<KEY>.testcases.json` in the user's analyses folder) amounts to at a
 * glance — for the QA pipeline UI, which shows whether a story was analysed and what is still
 * open. Pure: the command reads the files, this only interprets them.
 */
import { ANALYSIS_KINDS, type AnalysisKind } from "./testcases.js";

export interface AnalysisSummary {
  kind: AnalysisKind | null;
  /**
   * Findings in the section whose title says "Open Questions" — "Gaps & Open Questions for BA"
   * today, "Contradictions & Open Questions" in reports saved before the format was cut. Null
   * when the report has no such section. `report:save` requires those words in the title for
   * exactly this reason (src/analysisSections.ts).
   */
  openQuestions: number | null;
  /** Rows of the suggested test case table; null when no testcases.json was saved. */
  suggestedTestCases: number | null;
}

/** One finding of the open questions section, as `analysis:detail` hands it to a program. */
export interface OpenQuestion {
  /**
   * Its 1-based position in the section. Stable for as long as the analysis is not saved again,
   * which is what lets a caller say *which* questions it means — the QA pipeline UI ticks them
   * and `jira:report-questions --only 1,3` posts those. A new analysis renumbers them, so an id
   * is never stored anywhere; it is read and used in the same breath.
   */
  id: number;
  /** The bold lead-in of the bullet ("Undo window"), when it has one. */
  title: string | null;
  /** The whole finding as markdown, the leading "- " dropped and wrapped lines joined. */
  text: string;
}

const HEADING = /^##\s+(.+?)\s*$/;
// A finding is a bullet at the start of the line; indented bullets and wrapped lines belong to it.
const FINDING = /^[-*]\s+\S/;
// An indented bullet under a finding — kept on its own line, unlike a wrapped line.
const SUB_FINDING = /^\s+[-*]\s+\S/;
const TITLE = /^\*\*(.+?)\*\*/;

/**
 * The findings of the open questions section, in the order they are printed. Null — not an empty
 * array — when the report has no such section at all: "nobody asked" and "nothing was found" are
 * different answers, and the UI says so differently.
 */
export function readOpenQuestions(markdown: string): OpenQuestion[] | null {
  let inSection = false;
  let texts: string[] | null = null;
  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const heading = HEADING.exec(line);
    if (heading) {
      if (inSection) break;
      inSection = /open\s+questions/i.test(heading[1]!.replace(/\*\*/g, ""));
      if (inSection) texts = [];
      continue;
    }
    if (!inSection || texts === null) continue;
    if (FINDING.test(line)) {
      texts.push(line.replace(/^[-*]\s+/, "").trim());
    } else if (texts.length && line.trim()) {
      // A wrapped line continues the sentence; a sub-bullet is its own line, as it was written.
      texts[texts.length - 1] += (SUB_FINDING.test(line) ? "\n" : " ") + line.trim();
    }
  }
  return texts === null
    ? null
    : texts.map((text, index) => ({
        id: index + 1,
        title: TITLE.exec(text)?.[1]?.trim() ?? null,
        text,
      }));
}

export function summariseAnalysis(markdown: string, testCasesFile: unknown): AnalysisSummary {
  const file = (typeof testCasesFile === "object" && testCasesFile !== null ? testCasesFile : {}) as {
    kind?: unknown;
    testCases?: unknown;
  };
  return {
    kind: ANALYSIS_KINDS.find((kind) => kind === file.kind) ?? null,
    openQuestions: readOpenQuestions(markdown)?.length ?? null,
    suggestedTestCases: Array.isArray(file.testCases) ? file.testCases.length : null,
  };
}

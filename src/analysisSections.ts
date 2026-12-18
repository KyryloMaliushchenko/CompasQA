import type { AnalysisKind } from "./testcases.js";

/**
 * Which `## ` sections an analysis of each kind may print — checked by `report:save` before the
 * report is rendered.
 *
 * It is enforced here rather than asked for in the skill prompt because asking did not work:
 * `PROJ-5011.md` was saved as `--kind short`, whose output format lists four
 * sections, and contains all thirteen of the deep one. A format that only a prompt defends drifts
 * back to "print everything I thought about", which is the complaint this list exists to answer —
 * the report said the same thing twice, once as prose and once as a row of the test case table.
 *
 * The rule the sections encode: every finding becomes a row of the test case table, a question in
 * the gaps section, or nothing at all.
 */
export interface AnalysisSectionRule {
  /** The title as the skill prints it — quoted back when a report breaks the rule. */
  title: string;
  /** What a printed heading must start with to count as this section. */
  pattern: RegExp;
  /** A section that is always printed, even when its answer is "none" in one line. */
  required: boolean;
  /** Something the title must also contain, and the reason it matters. */
  alsoContains?: { pattern: RegExp; reason: string };
}

const TESTABILITY: AnalysisSectionRule = {
  title: "Testability",
  pattern: /^testability\b/i,
  required: false,
};

/**
 * The one home of everything the ticket does not answer: what blocks test design, what
 * contradicts what, and the ask that goes to the BA. "Recommendations for BA / PM" used to be a
 * section of its own and was a restatement of this one in the imperative — in PROJ-5016, ten
 * recommendations against the same ten contradictions.
 */
const GAPS: AnalysisSectionRule = {
  title: "Gaps & Open Questions for BA",
  pattern: /^gaps\b/i,
  required: true,
  alsoContains: {
    pattern: /open\s+questions/i,
    reason: 'src/analysisStatus.ts reads the findings of a section whose title says "Open Questions" — the QA pipeline UI shows the count, lets the viewer tick them, and jira:report-questions comments the ticked ones on the story',
  },
};

const TEST_CASES: AnalysisSectionRule = {
  title: "Suggested Test Cases",
  pattern: /^suggested test cases\b/i,
  required: true,
};

const RUN_CHECKLIST: AnalysisSectionRule = {
  title: "Run Checklist",
  pattern: /^run checklist\b/i,
  required: true,
};

const RELATED_TICKETS: AnalysisSectionRule = {
  title: "Related Tickets Analyzed",
  pattern: /^related tickets\b/i,
  required: false,
};

const FUNCTIONAL: AnalysisSectionRule = {
  title: "Functional Requirements",
  pattern: /^functional requirements\b/i,
  required: false,
};

const NEGATIVE: AnalysisSectionRule = { title: "Negative Scenarios", pattern: /^negative\b/i, required: false };
const BOUNDARY: AnalysisSectionRule = { title: "Boundary / Edge Cases", pattern: /^boundary\b/i, required: false };
const ROLES: AnalysisSectionRule = { title: "Roles and Permissions", pattern: /^roles\b/i, required: false };
const INTEGRATION: AnalysisSectionRule = {
  title: "Integration Considerations",
  pattern: /^integration\b/i,
  required: false,
};
const NON_FUNCTIONAL: AnalysisSectionRule = {
  title: "Non-Functional Considerations",
  pattern: /^non-functional\b/i,
  required: false,
};

const STORIES: AnalysisSectionRule = { title: "Stories Reviewed", pattern: /^stories\b/i, required: true };
const CROSS_STORY: AnalysisSectionRule = {
  title: "Contradictions Between Stories",
  pattern: /^contradictions\b/i,
  required: true,
};
const PER_STORY_QUESTIONS: AnalysisSectionRule = {
  title: "Per-Story Open Questions",
  pattern: /^per-story\b/i,
  required: false,
  alsoContains: {
    pattern: /open\s+questions/i,
    reason: 'src/analysisStatus.ts counts the findings of a section whose title says "Open Questions"',
  },
};

/**
 * There is no "API Considerations" anywhere: a table of endpoints restates a contract the reader
 * can open themselves. What an API reveals about the ticket lands in the gaps section or in an
 * API row of the test case table.
 */
export const ANALYSIS_SECTIONS: Record<AnalysisKind, AnalysisSectionRule[]> = {
  short: [TESTABILITY, GAPS, TEST_CASES, RUN_CHECKLIST],
  questions: [TESTABILITY, GAPS],
  deep: [
    TESTABILITY,
    RELATED_TICKETS,
    FUNCTIONAL,
    GAPS,
    NEGATIVE,
    BOUNDARY,
    ROLES,
    INTEGRATION,
    NON_FUNCTIONAL,
    TEST_CASES,
    RUN_CHECKLIST,
  ],
  epic: [STORIES, CROSS_STORY, PER_STORY_QUESTIONS],
};

/** The heading as it is compared: bold markers and surrounding space are not part of the title. */
function normalise(title: string): string {
  return title.replace(/\*\*/g, "").trim();
}

/**
 * What is wrong with the sections of a saved analysis, in the order a reader would fix them.
 * An empty list means the report may be rendered.
 */
export function checkAnalysisSections(kind: AnalysisKind, titles: string[]): string[] {
  const rules = ANALYSIS_SECTIONS[kind];
  const allowed = rules.map((rule) => rule.title).join(", ");
  const problems: string[] = [];
  const seen = new Map<AnalysisSectionRule, string>();
  const printed: AnalysisSectionRule[] = [];

  for (const raw of titles) {
    const title = normalise(raw);
    const rule = rules.find((candidate) => candidate.pattern.test(title));
    if (!rule) {
      problems.push(
        `"${title}" is not a section of a ${kind} analysis. Allowed: ${allowed}. ` +
          "Whatever it holds belongs in one of those sections, in the test case table, or nowhere.",
      );
      continue;
    }
    if (seen.has(rule)) {
      problems.push(`"${rule.title}" appears twice: "${seen.get(rule)}" and "${title}"`);
      continue;
    }
    seen.set(rule, title);
    printed.push(rule);
    if (rule.alsoContains && !rule.alsoContains.pattern.test(title)) {
      problems.push(`"${title}" must also say "${rule.title}" — ${rule.alsoContains.reason}`);
    }
  }

  for (const rule of rules) {
    if (rule.required && !seen.has(rule)) {
      problems.push(`"${rule.title}" is missing — a ${kind} analysis always prints it, even when the answer is one line`);
    }
  }

  const expected = rules.filter((rule) => seen.has(rule));
  if (printed.some((rule, index) => rule !== expected[index])) {
    problems.push(`The sections are out of order. Expected: ${expected.map((rule) => rule.title).join(" → ")}`);
  }

  return problems;
}

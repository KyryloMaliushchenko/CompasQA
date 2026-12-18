import { PRIORITY_NAMES, type PriorityName, type QMetryFieldConfig, type QMetryProjectConfig } from "./projects.js";
import type { CreateQMetryTestCaseInput, QMetryCustomFieldEntry } from "./skills/qmetry.js";
import { checkRequiredText, JIRA_KEY_PATTERN } from "./validation.js";

/**
 * The machine-readable half of a ticket analysis: the saved `<KEY>.testcases.json`.
 *
 * It exists so test cases travel between skills as a file rather than through the
 * conversation — `/qmetry-create-tests` then works after the context was compacted, in a new
 * session, or a day later — and so mapping them to QMetry is done by code instead of being
 * re-derived by the model from a markdown table every time. The vocabulary is the same for
 * every project (priority Blocker/High/Medium/Low, regression yes/no, an expected result on
 * every step); the project's profile maps it to that project's QMetry ids, so nothing has to be
 * translated or invented at the hand-off.
 */
export const ANALYSIS_KINDS = ["deep", "short", "questions", "epic"] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

export const AUTOMATION_VALUES = ["To be automated", "No automation"] as const;
export type AutomationValue = (typeof AUTOMATION_VALUES)[number];

export interface AnalysisTestStep {
  action: string;
  testData?: string;
  expected: string;
}

export interface AnalysisTestCase {
  /** The `#` column of the printed table — what the user refers to when excluding rows. */
  id: number;
  title: string;
  /** Positive, Negative, Boundary, Regression, Smoke, Role/Permission, API, Integration, Security, ... */
  type: string;
  priority: PriorityName;
  preconditions: string;
  steps: AnalysisTestStep[];
  /** What the case verifies: "AC2", "Description", "PROJ-1234", "spec: GET /api/v1/orders/{id}". */
  tracesTo: string;
  /** Should this case be re-run in future releases? Maps to QMetry "Regression Test Case". */
  regression: boolean;
  automation: AutomationValue;
}

export interface AnalysisFile {
  version: 1;
  ticket: string;
  kind: AnalysisKind;
  testCases: AnalysisTestCase[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Validates a parsed testcases.json. Returns every problem found, not just the first one. */
export function validateAnalysisFile(value: unknown): string[] {
  const problems: string[] = [];
  const add = (problem: string | null) => {
    if (problem) problems.push(problem);
  };

  if (!isRecord(value)) return ["the file is not a JSON object"];

  if (value["version"] !== 1) problems.push(`version must be 1 (got ${JSON.stringify(value["version"])})`);

  const ticket = value["ticket"];
  if (typeof ticket !== "string" || !JIRA_KEY_PATTERN.test(ticket)) {
    problems.push(`ticket must be a Jira key (got ${JSON.stringify(ticket)})`);
  }

  if (!ANALYSIS_KINDS.includes(value["kind"] as AnalysisKind)) {
    problems.push(`kind must be one of ${ANALYSIS_KINDS.join(", ")} (got ${JSON.stringify(value["kind"])})`);
  }

  const testCases = value["testCases"];
  if (!Array.isArray(testCases)) {
    problems.push("testCases must be a list (an empty list for a questions-only review)");
    return problems;
  }

  const seenIds = new Set<number>();

  testCases.forEach((raw, index) => {
    const where = `testCases[${index}]`;

    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }

    const id = raw["id"];
    if (typeof id !== "number" || !Number.isInteger(id) || id < 1) {
      problems.push(`${where}.id must be a positive integer`);
    } else if (seenIds.has(id)) {
      problems.push(`${where}.id ${id} is used twice`);
    } else {
      seenIds.add(id);
    }

    const label = typeof id === "number" ? `test case #${id}` : where;
    add(checkRequiredText(`${label} title`, raw["title"]));
    add(checkRequiredText(`${label} type`, raw["type"]));
    add(checkRequiredText(`${label} tracesTo`, raw["tracesTo"]));

    if (!PRIORITY_NAMES.includes(raw["priority"] as PriorityName)) {
      problems.push(
        `${label} priority must be one of ${PRIORITY_NAMES.join(", ")} (got ${JSON.stringify(raw["priority"])})`,
      );
    }

    if (typeof raw["preconditions"] !== "string") {
      problems.push(`${label} preconditions must be text (use "" when there are none)`);
    }

    if (typeof raw["regression"] !== "boolean") {
      problems.push(`${label} regression must be true or false`);
    }

    if (!AUTOMATION_VALUES.includes(raw["automation"] as AutomationValue)) {
      problems.push(`${label} automation must be one of: ${AUTOMATION_VALUES.join(", ")}`);
    }

    const steps = raw["steps"];
    if (!Array.isArray(steps) || steps.length === 0) {
      problems.push(`${label} has no steps`);
    } else {
      steps.forEach((step, stepIndex) => {
        if (!isRecord(step)) {
          problems.push(`${label} step ${stepIndex + 1} is not an object`);
          return;
        }
        add(checkRequiredText(`${label} step ${stepIndex + 1} action`, step["action"]));
        add(checkRequiredText(`${label} step ${stepIndex + 1} expected`, step["expected"]));
        if (step["testData"] !== undefined && typeof step["testData"] !== "string") {
          problems.push(`${label} step ${stepIndex + 1} testData must be text`);
        }
      });
    }
  });

  return problems;
}

/**
 * One option of a field, by name and case-insensitively ("YES" matches "Yes"); nothing when the
 * project has no such field or option, so that field is left unset rather than set wrongly.
 */
function optionOf(field: QMetryFieldConfig | null | undefined, option: string): QMetryCustomFieldEntry[] {
  if (!field) return [];
  const match = Object.entries(field.values).find(([name]) => name.toLowerCase() === option.toLowerCase());
  return match ? [{ id: field.id, value: match[1] }] : [];
}

/** Maps one analysed test case to QMetry's create input, using the project's field and option ids. */
export function toQMetryInput(
  file: AnalysisFile,
  testCase: AnalysisTestCase,
  options: { qmetry: QMetryProjectConfig; folderId?: number },
): CreateQMetryTestCaseInput {
  const { projectId, priorities, fields } = options.qmetry;
  const priority = priorities[testCase.priority];

  return {
    projectId,
    summary: testCase.title.trim(),
    description: `${testCase.type} — traces to ${testCase.tracesTo} (${file.ticket})`,
    ...(testCase.preconditions.trim() ? { precondition: testCase.preconditions.trim() } : {}),
    ...(priority !== undefined ? { priority } : {}),
    customFields: [
      ...optionOf(fields.type, "Functional"),
      ...(testCase.type === "Regression" ? optionOf(fields.type, "Regression") : []),
      ...(testCase.type === "Smoke" ? optionOf(fields.type, "Smoke") : []),
      ...optionOf(fields.automated, testCase.automation),
      ...optionOf(fields.testingLevel, "QA"),
      ...optionOf(fields.regressionTestCase, testCase.regression ? "YES" : "NO"),
    ],
    steps: testCase.steps.map((step) => ({
      stepDetails: step.action.trim(),
      ...(step.testData?.trim() ? { testData: step.testData.trim() } : {}),
      expectedResult: step.expected.trim(),
    })),
    ...(options.folderId !== undefined ? { folderId: options.folderId } : {}),
    linkToIssues: [file.ticket],
  };
}

/** Normalises a summary for duplicate detection: case, punctuation and spacing don't make a case new. */
export function normalizeSummary(summary: string): string {
  return summary
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Parses "3,7" or "3, 7" into ids; throws on anything that is not a list of positive integers. */
export function parseIdList(value: string, flag: string): number[] {
  const ids = value.split(",").map((part) => Number(part.trim()));
  if (!ids.length || ids.some((id) => !Number.isInteger(id) || id < 1)) {
    throw new Error(`${flag} expects test case numbers like "3,7" (got "${value}")`);
  }
  return ids;
}

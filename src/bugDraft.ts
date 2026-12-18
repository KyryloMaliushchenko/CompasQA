import {
  checkRequiredText,
  checkRequiredTextList,
  draftMarkers,
  JIRA_KEY_PATTERN,
  isBlankOrPlaceholder,
  unansweredQuestions,
  type DraftMarkerKind,
} from "./validation.js";

export interface BugInput {
  projectKey: string;
  issueType?: string;
  summary: string;
  environment: string;
  steps: string[];
  expected: string;
  actual: string;
  preconditions?: string[];
  evidence?: string[];
  /** How many times it reproduced out of how many attempts — without this the report can't be assessed. */
  reproducibility?: string;
  /** What else was checked: a different browser, a different user, a different environment. */
  isolation?: string[];
  severity?: string;
  priorityName?: string;
  relatedIssues?: string[];
  labels?: string[];
  extraFields?: Record<string, unknown>;
}

/**
 * What a required field is for, phrased as the question the draft asks while it is still empty.
 * A draft is written before the answers exist, so an absent field has to render as a visible
 * question rather than vanish: a hole the reporter can see is a hole they can fill.
 */
const REQUIRED_TEXT_QUESTIONS = {
  summary: "what fails, where, under what condition",
  environment: "which environment, build or date, browser/client, user role",
  expected: "the expected behaviour, and where that expectation comes from",
  actual: "what was actually observed, as an observation rather than a conclusion",
} as const;

const REQUIRED_LIST_QUESTIONS = {
  steps: "the steps that trigger it, with the specific data used",
} as const;

/** Free-text fields scanned for markers, whether or not they are required. */
const TEXT_FIELDS = [
  "summary",
  "environment",
  "expected",
  "actual",
  "reproducibility",
  "severity",
  "priorityName",
] as const;

/** List fields scanned for markers, whether or not they are required. */
const LIST_FIELDS = ["preconditions", "steps", "evidence", "isolation"] as const;

export interface DraftHole {
  /** Where it is — "steps[2]", "expected". */
  field: string;
  kind: DraftMarkerKind;
  note: string;
  /** The whole value the marker sits in. A bare [UNVERIFIED] has no note, but its sentence does. */
  value: string;
}

export interface DraftStatus {
  /** Unanswered questions. Nothing may be filed while this is non-empty. */
  blocking: DraftHole[];
  /** Values filled in from context, offered for correction. They do not block. */
  assumed: DraftHole[];
  /** Facts deliberately recorded as not checked. They do not block, and belong in the ticket. */
  unverified: DraftHole[];
}

/** What to print for a hole: its own note, or the sentence it sits in when it has none. */
function holeText(hole: DraftHole): string {
  return hole.note || hole.value || "unspecified";
}

function* fieldValues(bug: BugInput): Generator<[string, unknown]> {
  for (const field of TEXT_FIELDS) yield [field, bug[field]];
  for (const field of LIST_FIELDS) {
    const list = bug[field];
    if (!Array.isArray(list)) continue;
    for (const [index, item] of list.entries()) yield [`${field}[${index + 1}]`, item];
  }
}

/** Every marker in a draft, sorted into what blocks filing and what merely annotates it. */
export function draftStatus(bug: BugInput): DraftStatus {
  const status: DraftStatus = { blocking: [], assumed: [], unverified: [] };

  for (const [field, value] of fieldValues(bug)) {
    for (const marker of draftMarkers(value)) {
      const hole: DraftHole = { field, kind: marker.kind, note: marker.note, value: String(value).trim() };
      if (marker.kind === "NEEDED") status.blocking.push(hole);
      else if (marker.kind === "ASSUMED") status.assumed.push(hole);
      else status.unverified.push(hole);
    }
  }

  return status;
}

/**
 * The draft as it should be shown: a required field that is simply absent becomes the question
 * it is waiting for, so the preview always renders a whole report. Without this the first look at
 * a thin observation is a validation error, which is what made the skill feel like an interrogation
 * instead of a draft.
 */
export function displayBug(bug: BugInput): BugInput {
  const shown: BugInput = { ...bug };

  for (const [field, question] of Object.entries(REQUIRED_TEXT_QUESTIONS) as [
    keyof typeof REQUIRED_TEXT_QUESTIONS,
    string,
  ][]) {
    const value = shown[field];
    // A hand-written "[NEEDED: where does this expectation come from?]" is the whole value, so it
    // reads as a placeholder — but it is a better question than the canned one, and must survive.
    if (isBlankOrPlaceholder(value) && unansweredQuestions(value).length === 0) {
      shown[field] = `[NEEDED: ${question}]`;
    }
  }

  for (const [field, question] of Object.entries(REQUIRED_LIST_QUESTIONS) as [
    keyof typeof REQUIRED_LIST_QUESTIONS,
    string,
  ][]) {
    const list = shown[field];
    const empty =
      !Array.isArray(list) ||
      list.length === 0 ||
      list.every((item) => isBlankOrPlaceholder(item) && unansweredQuestions(item).length === 0);
    if (empty) shown[field] = [`[NEEDED: ${question}]`];
  }

  return shown;
}

/**
 * The minimum without which a bug report isn't worth submitting.
 * The check lives here, not just in the skill's instructions: it's exactly the lack of these fields
 * that causes the "can't reproduce / give more details" cycle, and it must be impossible to bypass —
 * which is why whitespace, "…", "TBD", a "<template hint>" or an unanswered [NEEDED: …] count as
 * missing, not as filled in.
 */
export function validateBugReport(bug: BugInput): string[] {
  const problems = [
    checkRequiredText("projectKey", bug.projectKey),
    checkRequiredText("summary", bug.summary),
    checkRequiredText("environment", bug.environment),
    checkRequiredTextList("steps", bug.steps),
    checkRequiredText("expected", bug.expected),
    checkRequiredText("actual", bug.actual),
  ].filter((problem): problem is string => problem !== null);

  for (const field of ["preconditions", "evidence", "isolation", "labels"] as const) {
    const value = bug[field];
    if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) {
      problems.push(`${field} must be a list of text items`);
    }
  }

  // A question left in an optional field would be filed verbatim, where it reads as the reporter
  // not knowing their own report. The required fields are already covered by the checks above.
  const required = new Set(["summary", "environment", "expected", "actual"]);
  for (const [field, value] of fieldValues(bug)) {
    if (required.has(field) || field.startsWith("steps[")) continue;
    const unanswered = unansweredQuestions(value);
    if (unanswered.length) problems.push(`${field} still asks: ${unanswered.join("; ")}`);
  }

  for (const key of bug.relatedIssues ?? []) {
    if (!JIRA_KEY_PATTERN.test(key)) problems.push(`relatedIssues contains "${key}", which is not a Jira key`);
  }

  return problems;
}

/** The block printed under a draft preview: what still blocks it, and what it assumed. */
export function formatDraftStatus(status: DraftStatus): string {
  const lines: string[] = [];

  if (status.blocking.length) {
    lines.push(`BLOCKS FILING — ${status.blocking.length} unanswered:`);
    for (const hole of status.blocking) lines.push(`  - ${hole.field}: ${holeText(hole)}`);
    lines.push("");
    lines.push("Answer each one, then run the dry run again. Do not delete a marker to get past it.");
  } else {
    lines.push("Nothing unanswered — this draft can be filed.");
  }

  if (status.assumed.length) {
    lines.push("");
    lines.push(`Assumed, correct if wrong — ${status.assumed.length}:`);
    for (const hole of status.assumed) lines.push(`  - ${hole.field}: ${holeText(hole)}`);
  }

  if (status.unverified.length) {
    lines.push("");
    lines.push(`Recorded as not checked — ${status.unverified.length} (these stay in the ticket):`);
    for (const hole of status.unverified) lines.push(`  - ${hole.field}: ${holeText(hole)}`);
  }

  return lines.join("\n");
}

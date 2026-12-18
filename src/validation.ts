/**
 * Values that look filled in but carry no information: an ellipsis copied from a template,
 * "TBD", "N/A", a dash, or a template hint like "<what you saw>". A required field holding
 * one of these is treated as missing — otherwise a gate that only checks for an empty string
 * is passed by exactly the placeholders the skills' own JSON templates show.
 */
const PLACEHOLDER =
  /^(?:…+|\.{2,}|-+|_+|\?+|tbd|tba|todo|n\/?a|none|null|undefined|placeholder|x{3,}|<[^>]*>|\[[^\]]*\])$/i;

export function isBlankOrPlaceholder(value: unknown): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  return trimmed === "" || PLACEHOLDER.test(trimmed);
}

/**
 * A draft carries its own holes. `[NEEDED: which template id?]` is a question that must be
 * answered before anything is written to Jira; `[ASSUMED: …]` and `[UNVERIFIED]` are honest
 * annotations that may survive into the ticket, because "we did not check another browser"
 * is information and pretending otherwise is not.
 *
 * They are matched **anywhere inside** a value, not only as the whole value: a draft step reads
 * "Open Product Page [NEEDED: which id?]", and it is the sentence around the hole that makes
 * the hole answerable. PLACEHOLDER above only catches a value that is nothing but brackets.
 */
const DRAFT_MARKER = /\[(NEEDED|ASSUMED|UNVERIFIED)\b[\s:—–-]*([^\]]*)\]/gi;

export type DraftMarkerKind = "NEEDED" | "ASSUMED" | "UNVERIFIED";

export interface DraftMarker {
  kind: DraftMarkerKind;
  /** What the marker says — the question for NEEDED, the basis for ASSUMED. May be empty. */
  note: string;
}

/** Every draft marker in a value, in the order they appear. */
export function draftMarkers(value: unknown): DraftMarker[] {
  if (typeof value !== "string") return [];
  return [...value.matchAll(DRAFT_MARKER)].map((match) => ({
    kind: match[1]!.toUpperCase() as DraftMarkerKind,
    note: (match[2] ?? "").trim(),
  }));
}

/** The questions a value still asks — the markers that block writing it anywhere. */
export function unansweredQuestions(value: unknown): string[] {
  return draftMarkers(value)
    .filter((marker) => marker.kind === "NEEDED")
    .map((marker) => marker.note || "unspecified");
}

/**
 * Checks a required free-text field. Returns a problem description, or null if the value is usable.
 *
 * The question is looked for before the placeholder test, because a field that is nothing but
 * `[NEEDED: where is this written?]` is caught by both — and "still asks: where is this written?"
 * tells the reporter what to go and find, while "is a placeholder" only tells them it is not filled in.
 */
export function checkRequiredText(name: string, value: unknown): string | null {
  if (typeof value !== "string") return `${name} must be a text value`;
  const unanswered = unansweredQuestions(value);
  if (unanswered.length) return `${name} still asks: ${unanswered.join("; ")}`;
  if (isBlankOrPlaceholder(value)) return `${name} is empty or a placeholder ("${value.trim()}")`;
  return null;
}

/**
 * Checks a required list of free-text items: at least one item, and no item that is blank, a
 * placeholder, or still asking a question. The first unusable item is reported with its position.
 */
export function checkRequiredTextList(name: string, value: unknown): string | null {
  if (!Array.isArray(value)) return `${name} must be a list`;
  if (value.length === 0) return `${name} is empty`;
  for (const [index, item] of value.entries()) {
    const problem = checkRequiredText(`${name}[${index + 1}]`, item);
    if (problem) return problem;
  }
  return null;
}


export const JIRA_KEY_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/;

/**
 * Attachments that would leak a session: an unsanitized HAR carries the bearer token and
 * cookies of the tester's session; a log or JSON dump often does too.
 */
const SENSITIVE_HEADERS = new Set(["authorization", "cookie", "set-cookie", "x-api-key", "apikey"]);
const TOKEN_PATTERN = /Bearer\s+[A-Za-z0-9\-_.=]{20,}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/;

interface HarHeader {
  name?: string;
  value?: string;
}

/** Names of sensitive headers that carry a value anywhere in a parsed HAR. */
export function harSensitiveHeaders(har: unknown): string[] {
  const found = new Set<string>();
  const entries = (har as { log?: { entries?: unknown[] } })?.log?.entries ?? [];
  for (const entry of entries as { request?: { headers?: HarHeader[] }; response?: { headers?: HarHeader[] } }[]) {
    for (const header of [...(entry.request?.headers ?? []), ...(entry.response?.headers ?? [])]) {
      if (header.name && SENSITIVE_HEADERS.has(header.name.toLowerCase()) && header.value) {
        found.add(header.name.toLowerCase());
      }
    }
  }
  return [...found];
}

/** Whether a text looks like it contains a bearer token or a JWT. */
export function containsToken(text: string): boolean {
  return TOKEN_PATTERN.test(text);
}

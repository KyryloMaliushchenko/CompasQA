/**
 * The fix version(s) and the sprint a ticket carries in Jira, carried over onto the QMetry
 * objects designed from it — the test cases, their cycle and its test plan.
 *
 * QMetry stores both as **Jira's own numeric ids** (`fixVersions: [20106]`, `sprint: 9146`),
 * not as names, so nothing here is ever derived from a label: a value is copied from the ticket
 * or it is left unset. An empty field stays empty and is reported, because the alternative —
 * guessing the "current" release — would put a wrong version on a case nobody checks again.
 *
 * The parsing lives here, away from the API calls, because the two rules worth getting right
 * (which sprint of several, and what to do when linked tickets disagree) are decisions, not
 * plumbing, and they are unit-tested.
 */

/** A Jira fix version or sprint: the numeric id QMetry wants, with the name used for reporting. */
export interface ReleaseValue {
  id: number;
  name: string;
}

export interface ReleaseFields {
  /** Jira allows several; QMetry takes several too, so all of them are carried over. */
  fixVersions: ReleaseValue[];
  /** QMetry holds exactly one sprint, so a ticket in several is reduced by pickSprint(). */
  sprint: ReleaseValue | null;
}

export const EMPTY_RELEASE_FIELDS: ReleaseFields = { fixVersions: [], sprint: null };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Jira writes a version id as a string ("20106") and a sprint id as a number. Both end up numeric. */
function numericId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const id = Number(value.trim());
    return id > 0 ? id : null;
  }
  return null;
}

/** `fields.fixVersions` of a Jira issue. Entries without a usable id are dropped, not faked. */
export function parseFixVersions(raw: unknown): ReleaseValue[] {
  if (!Array.isArray(raw)) return [];
  const values: ReleaseValue[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = numericId(entry["id"]);
    if (id === null) continue;
    values.push({ id, name: typeof entry["name"] === "string" ? entry["name"] : String(id) });
  }
  return values;
}

/**
 * The one sprint to put on the QMetry objects, out of the Sprint custom field's list.
 *
 * A story carried over from one sprint to the next stays in both — Jira keeps the whole history
 * in the field and appends the newest. QMetry holds a single sprint id, so one has to be chosen:
 * the active one, and failing that the last of the list, which is the most recent Jira added.
 * Picking the first would label a carried-over story with the sprint it did *not* get finished in.
 */
export function pickSprint(raw: unknown): ReleaseValue | null {
  if (!Array.isArray(raw)) return null;

  const sprints: { value: ReleaseValue; state: string }[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = numericId(entry["id"]);
    if (id === null) continue;
    sprints.push({
      value: { id, name: typeof entry["name"] === "string" ? entry["name"] : String(id) },
      state: typeof entry["state"] === "string" ? entry["state"].toLowerCase() : "",
    });
  }
  if (!sprints.length) return null;

  const active = sprints.find((sprint) => sprint.state === "active");
  return (active ?? sprints[sprints.length - 1]!).value;
}

/**
 * The release fields of several linked tickets as one set, for a test case linked to more than
 * one issue.
 *
 * Fix versions are a list on both sides, so they are unioned. A sprint is a single value: when
 * the tickets name different ones there is no answer that is not a guess, so it is left unset
 * and said out loud. Agreeing tickets (the usual case — a story and its QA sub-task) just work.
 */
export function mergeReleaseFields(
  entries: { ticket: string; fields: ReleaseFields }[],
): { fields: ReleaseFields; notes: string[] } {
  const notes: string[] = [];

  const fixVersions: ReleaseValue[] = [];
  const seenVersion = new Set<number>();
  for (const entry of entries) {
    for (const version of entry.fields.fixVersions) {
      if (seenVersion.has(version.id)) continue;
      seenVersion.add(version.id);
      fixVersions.push(version);
    }
  }

  const sprints = new Map<number, { value: ReleaseValue; tickets: string[] }>();
  for (const entry of entries) {
    const sprint = entry.fields.sprint;
    if (!sprint) continue;
    const seen = sprints.get(sprint.id);
    if (seen) seen.tickets.push(entry.ticket);
    else sprints.set(sprint.id, { value: sprint, tickets: [entry.ticket] });
  }

  let sprint: ReleaseValue | null = null;
  if (sprints.size === 1) {
    sprint = [...sprints.values()][0]!.value;
  } else if (sprints.size > 1) {
    const named = [...sprints.values()]
      .map((entry) => `${entry.value.name} (${entry.tickets.join(", ")})`)
      .join(" vs ");
    notes.push(`the linked tickets are in different sprints — ${named}; sprint left unset`);
  }

  return { fields: { fixVersions, sprint }, notes };
}

/**
 * The release fields as QMetry's create body wants them. An empty field is **left out** rather
 * than sent as `[]` or `null`: the object then keeps whatever QMetry already has, and a project
 * that does not use these fields is untouched.
 */
export function releaseFieldsToQMetry(
  fields: ReleaseFields,
): { fixVersions?: number[]; sprint?: number } {
  return {
    ...(fields.fixVersions.length ? { fixVersions: fields.fixVersions.map((version) => version.id) } : {}),
    ...(fields.sprint ? { sprint: fields.sprint.id } : {}),
  };
}

/** True when there is nothing to carry over at all — the caller then says so instead of staying quiet. */
export function hasReleaseFields(fields: ReleaseFields): boolean {
  return fields.fixVersions.length > 0 || fields.sprint !== null;
}

/** One line for the log: what will be written, with an em dash for what the ticket does not have. */
export function describeReleaseFields(fields: ReleaseFields): string {
  const versions = fields.fixVersions.map((version) => version.name).join(", ") || "—";
  return `fix version: ${versions} | sprint: ${fields.sprint?.name ?? "—"}`;
}

/**
 * Why each field came out empty, named the way the user would name it. Empty when both are set.
 * The caller turns this into the "left empty, here is why" message.
 *
 * `sprintFieldConfigured: false` means the *project profile* has no Sprint field id, which is a
 * different problem from a ticket that has no sprint — and pointing at the ticket would send the
 * reader to look in the wrong place.
 */
export function missingReleaseFields(
  fields: ReleaseFields,
  options: { sprintFieldConfigured?: boolean } = {},
): string[] {
  const missing: string[] = [];
  if (!fields.fixVersions.length) missing.push("no fix version on the ticket");
  if (options.sprintFieldConfigured === false) {
    missing.push("no Sprint field in the project profile (jira.fields.sprint — add it or re-run project:init)");
  } else if (!fields.sprint) {
    missing.push("no sprint on the ticket");
  }
  return missing;
}

/**
 * The same two fields as QMetry reads them back — the only way to know they applied.
 *
 * QMetry accepts a body with fields it does not know and answers 2xx without storing them, so a
 * successful create proves nothing on its own. A fix version comes back as `[{id, name}]` and an
 * unset field as `null`; the sprint's shape is read defensively (`{id, name}`, `{id, sprintName}`
 * or a bare id), because the spec documents no schema for it.
 */
export function parseQMetryReleaseFields(data: unknown): ReleaseFields {
  if (!isRecord(data)) return EMPTY_RELEASE_FIELDS;

  const raw = data["sprint"];
  let sprint: ReleaseValue | null = null;
  if (isRecord(raw)) {
    const id = numericId(raw["id"]);
    const name = raw["name"] ?? raw["sprintName"];
    if (id !== null) sprint = { id, name: typeof name === "string" ? name : String(id) };
  } else {
    const id = numericId(raw);
    if (id !== null) sprint = { id, name: String(id) };
  }

  return { fixVersions: parseFixVersions(data["fixVersions"]), sprint };
}

/**
 * What was asked for but is not there after the read-back, by name. Empty means it all applied.
 * Only the ids are compared: QMetry returns its own copy of the name.
 */
export function releaseFieldsNotApplied(wanted: ReleaseFields, actual: ReleaseFields): string[] {
  const missing: string[] = [];
  const present = new Set(actual.fixVersions.map((version) => version.id));
  const lost = wanted.fixVersions.filter((version) => !present.has(version.id));
  if (lost.length) missing.push(`fix version ${lost.map((version) => version.name).join(", ")}`);
  if (wanted.sprint && actual.sprint?.id !== wanted.sprint.id) {
    missing.push(`sprint ${wanted.sprint.name}`);
  }
  return missing;
}

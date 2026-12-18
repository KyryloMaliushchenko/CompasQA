import {
  PRIORITY_NAMES,
  type JiraFieldRole,
  type PriorityName,
  type QMetryFieldConfig,
  type QMetryFieldRole,
} from "./projects.js";
import type { QMetryCustomFieldDefinition } from "./skills/qmetry.js";

/**
 * The name matching behind `project:init`: which Jira and QMetry fields of a new project play
 * the roles a profile knows. Pure, so the guesses are tested rather than trusted; everything
 * it is unsure about is returned as a note for the person who reviews the draft profile.
 */

const norm = (name: string) => name.trim().toLowerCase();

/** Names a field may carry on a site, in order of preference. */
export const JIRA_FIELD_NAMES: Record<JiraFieldRole, string[]> = {
  acceptanceCriteria: ["Acceptance Criteria"],
  releaseNotes: ["Release Notes"],
  mvpPriority: ["MVP Priority", "MoSCoW", "MoSCoW Priority"],
  sprint: ["Sprint"],
};

export const QMETRY_FIELD_NAMES: Record<QMetryFieldRole, string[]> = {
  type: ["Type", "Test Type"],
  automated: ["Automated", "Automation", "Automation Status"],
  testingLevel: ["Testing Level", "Test Level"],
  regressionTestCase: ["Regression Test Case", "Regression"],
};

/** Options the mapping in testcases.ts asks each field for. */
export const QMETRY_REQUIRED_OPTIONS: Record<QMetryFieldRole, string[]> = {
  type: ["Functional", "Regression", "Smoke"],
  automated: ["To be automated", "No automation"],
  testingLevel: ["QA"],
  regressionTestCase: ["YES", "NO"],
};

/** Exact names first, then the usual alternatives — reported, because they are a guess. */
const PRIORITY_ALIASES: Record<PriorityName, string[]> = {
  Blocker: ["Critical", "Highest"],
  High: ["Major"],
  Medium: ["Normal"],
  Low: ["Minor", "Lowest"],
};

export interface Discovery<T> {
  value: T;
  notes: string[];
}

/**
 * Picks the Jira custom field for each role. Several fields with the same name are common on a
 * shared site; the one this project actually fills (`filled`: field id → non-empty count in its
 * recent issues) wins.
 */
export function pickJiraFields(
  fields: { id: string; name: string; custom?: boolean }[],
  filled: Map<string, number>,
): Discovery<Record<JiraFieldRole, string | null>> {
  const notes: string[] = [];
  const value = {} as Record<JiraFieldRole, string | null>;

  for (const [role, names] of Object.entries(JIRA_FIELD_NAMES) as [JiraFieldRole, string[]][]) {
    const candidates = fields.filter(
      (field) => field.id.startsWith("customfield_") && names.some((name) => norm(name) === norm(field.name)),
    );
    if (!candidates.length) {
      value[role] = null;
      notes.push(`${role}: no custom field named ${names.map((name) => `"${name}"`).join(" or ")} on this site — left empty`);
      continue;
    }
    const ranked = [...candidates].sort((a, b) => (filled.get(b.id) ?? 0) - (filled.get(a.id) ?? 0));
    const best = ranked[0]!;
    value[role] = best.id;
    if ((filled.get(best.id) ?? 0) === 0) {
      notes.push(`${role}: ${best.id} ("${best.name}") exists but is empty in the project's recent issues — check it is the right field`);
    } else if (candidates.length > 1) {
      notes.push(`${role}: ${candidates.length} fields share the name; chose ${best.id}, the one this project fills`);
    }
  }

  return { value, notes };
}

/** Maps the project's QMetry custom fields to the roles, with every option the API listed. */
export function mapQMetryFields(
  definitions: QMetryCustomFieldDefinition[],
): Discovery<Record<QMetryFieldRole, QMetryFieldConfig | null>> {
  const notes: string[] = [];
  const value = {} as Record<QMetryFieldRole, QMetryFieldConfig | null>;

  for (const [role, names] of Object.entries(QMETRY_FIELD_NAMES) as [QMetryFieldRole, string[]][]) {
    const field = names
      .map((name) => definitions.find((definition) => norm(definition.name) === norm(name)))
      .find(Boolean);
    const options = field?.options ?? [];
    if (!field || !options.length) {
      value[role] = null;
      notes.push(`${role}: no QMetry field named ${names.map((name) => `"${name}"`).join(" or ")} with options — cases will not set it`);
      continue;
    }
    value[role] = { id: field.id, values: Object.fromEntries(options.map((option) => [option.value, option.id])) };
    const missing = QMETRY_REQUIRED_OPTIONS[role].filter(
      (wanted) => !options.some((option) => norm(option.value) === norm(wanted)),
    );
    if (missing.length) {
      notes.push(`${role} ("${field.name}"): no option ${missing.map((name) => `"${name}"`).join(", ")} — that value will be left unset`);
    }
  }

  return { value, notes };
}

/** The analysis vocabulary (Blocker/High/Medium/Low) mapped to the project's priority ids. */
export function mapPriorities(priorities: { id: number; name: string }[]): Discovery<Partial<Record<PriorityName, number>>> {
  const notes: string[] = [];
  const value: Partial<Record<PriorityName, number>> = {};

  for (const wanted of PRIORITY_NAMES) {
    const exact = priorities.find((priority) => norm(priority.name) === norm(wanted));
    const alias = exact
      ? undefined
      : priorities.find((priority) => PRIORITY_ALIASES[wanted].some((name) => norm(name) === norm(priority.name)));
    const match = exact ?? alias;
    if (match) value[wanted] = match.id;
    if (alias) notes.push(`priority ${wanted} ← "${alias.name}" (a guess by name — check it)`);
    if (!match) notes.push(`priority ${wanted}: no matching priority — cases with it get the project default`);
  }

  return { value, notes };
}

/** "/jira/apps/<app>/<env>" from any QMetry link, and its projectId — the two things only a link gives. */
export function parseQMetryAppLink(url: string): { appPath: string | null; projectId: number | null } {
  const decoded = url.includes("%3D") || url.includes("%26") ? decodeURIComponent(url) : url;
  const appPath = /\/jira\/apps\/[^/?#]+\/[^/?#]+/.exec(decoded)?.[0] ?? null;
  const projectId = decoded.match(/[?&#]projectId=(\d+)/)?.[1];
  return { appPath, projectId: projectId ? Number(projectId) : null };
}

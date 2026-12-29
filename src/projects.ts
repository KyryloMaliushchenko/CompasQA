import fs from "node:fs";
import path from "node:path";
import { compassPaths } from "./home.js";
import { normalizeSiteUrl, useAtlassianSite } from "./config.js";
import { testManagementInfo } from "./testManagement/info.js";
import { usableInfo } from "./testManagement/checkStore.js";
import { XRAY_REGIONS, type XrayRegion } from "./testManagement/xrayMapping.js";
import { COLUMN_FIELDS, RESULT_OUTCOMES, type ColumnField } from "./testManagement/csvImport.js";
import type { ResultOutcome } from "./testManagement/results.js";
import { QA_SUBTASK_ROLES, qaSubtaskPrefixConflict, type QaSubtaskConfig, type QaSubtaskRole } from "./qaSubtasks.js";

/**
 * Project profiles: everything that differs between Jira projects lives in
 * `projects/<KEY>.json` — which Atlassian site the project is on, the ids of its Jira custom
 * fields, its QMetry project and field/option ids, its Confluence spaces, its API catalogue.
 *
 * The project is always taken from the ticket key (`PROJ-123` → `PROJ`). A project without a
 * profile is refused with the command that creates one, never served with another project's
 * ids: that is how OTHER-28 once got every PROJ test case reported as its coverage.
 */

/** The priority vocabulary an analysis writes; a profile maps it to the project's own ids. */
export const PRIORITY_NAMES = ["Blocker", "High", "Medium", "Low"] as const;
export type PriorityName = (typeof PRIORITY_NAMES)[number];

/** QMetry fields a case created from an analysis sets. A project without one leaves it unset. */
export const QMETRY_FIELD_ROLES = ["type", "automated", "testingLevel", "regressionTestCase"] as const;
export type QMetryFieldRole = (typeof QMETRY_FIELD_ROLES)[number];

/**
 * Jira custom fields the analysis reads. A project without one reads it as empty.
 *
 * `sprint` is Jira's own Sprint field (a greenhopper field, so a custom field with a different
 * id on every site). It is read for its **id**, not its text, because QMetry stores a sprint as
 * Jira's numeric sprint id — see src/releaseFields.ts.
 */
export const JIRA_FIELD_ROLES = ["acceptanceCriteria", "releaseNotes", "mvpPriority", "sprint"] as const;
export type JiraFieldRole = (typeof JIRA_FIELD_ROLES)[number];

/**
 * Roles a profile written before they existed may simply leave out. An absent one reads as `null`
 * — the project has no such field — so pulling a change that adds a role never makes everyone edit
 * the profile of every project they work on before their commands run again.
 */
const OPTIONAL_JIRA_FIELD_ROLES: readonly JiraFieldRole[] = ["sprint"];

/** A QMetry custom field: its id ("qcf_…") and its options' ids by option name. */
export interface QMetryFieldConfig {
  id: string;
  values: Record<string, number>;
}

export interface QMetryProjectConfig {
  /** QMetry's numeric project id (the `projectId` in a QMetry URL). */
  projectId: number;
  /** Path of the QMetry app inside the Jira site, for links to test cases; null = no links. */
  appPath: string | null;
  /** The analysis vocabulary mapped to the project's priority ids. */
  priorities: Partial<Record<PriorityName, number>>;
  fields: Partial<Record<QMetryFieldRole, QMetryFieldConfig | null>>;
  /**
   * The status a newly created test case is set to, by name — resolved to the project's own status
   * id at creation time. A case this tool wrote has not been reviewed by anyone yet, so the default
   * is a review status (for example "Pending Review") and never "Done": marking an unread case Done is a
   * claim nobody made. Absent or null leaves the case at whatever QMetry's own default is.
   */
  defaultCaseStatus?: string | null;
}

/**
 * Xray Cloud for a project. Nothing in it is a credential or a host: the region picks one of Xray's
 * own hosts (testManagement/xrayMapping.ts), so a profile cannot send the Xray key anywhere else.
 */
export interface XrayProjectConfig {
  /** Where the site's Xray answers. "global" reaches every region; a regional host is closer to the data. */
  region: XrayRegion;
  /** The Jira issue type of an Xray test in this project: "Test", unless an admin renamed it. */
  testIssueType: string;
  /**
   * The issue link that says a test covers a story, as the story reads it: "is tested by" unless an
   * admin set Xray's coverage to another link type.
   */
  coverageLink: string;
}

/**
 * A project whose tool QA Compass cannot ask, read from that tool's CSV exports instead
 * (testManagement/csvImport.ts). The profile keeps how the exports are read, so a re-import and a
 * teammate with the same profile read them the same way; the data itself stays on each computer.
 */
export interface CsvProjectConfig {
  /** The tool the exports come from, for sentences ("the test cases in TestRail"); null when unnamed. */
  tool: string | null;
  /** The column each field is read from; null leaves an optional field out. A field not listed is guessed. */
  columns: Partial<Record<ColumnField, string | null>>;
  /** The team's own result words and what they count as — {"Retest": "fail"}. Others use common words. */
  results?: Record<string, ResultOutcome>;
}

export interface ProjectProfile {
  version: 1;
  /** The Jira project key — also the file name. */
  key: string;
  name: string;
  /** The Atlassian site; credentials are picked by this URL (see useAtlassianSite). */
  site: string;
  jira: { fields: Record<JiraFieldRole, string | null> };
  /** Null when the project keeps no test cases in QMetry. */
  qmetry: QMetryProjectConfig | null;
  /**
   * Present when the project keeps its test cases in Xray Cloud; absent or null otherwise. A profile
   * names one tool: one with both a qmetry and an xray block is refused.
   */
  xray?: XrayProjectConfig | null;
  /**
   * Present when the project's test cases are read from CSV exports (cases:import); absent or null
   * otherwise. Like the other tool blocks, it excludes them.
   */
  csv?: CsvProjectConfig | null;
  /** Spaces /confluence-search narrows to by default. */
  confluenceSpaces: string[];
  /**
   * The team's QA sub-task convention — the titles of the design and execution sub-tasks, the
   * sub-task issue type and the statuses they move through. Null, or absent in a profile written
   * before this existed, when the project has no such convention: `jira:qa-subtasks` then refuses
   * rather than inventing titles another team would have to clean up.
   */
  qaSubtasks?: QaSubtaskConfig | null;
  /**
   * Who decides which of the project's test cases are automated. Absent or null where the project
   * has no automation suite: nobody can then propose a case for automation, and the console shows
   * no such checkbox. Proposals live in QMetry's own "Automated" field (see automationApproval.ts).
   */
  automation?: AutomationConfig | null;
}

export interface AutomationConfig {
  /** The Atlassian account id of the suite's owner — the one person who approves or declines. */
  owner: string;
  /** How the owner is named on screen ("waiting for …"). Not used to decide anything. */
  ownerName: string;
}

/**
 * The user's profiles, in their QA Compass folder (src/home.ts) rather than in the installed tool:
 * a profile is a team's description of its own project, and an update of the tool must not touch it.
 */
export const PROJECTS_DIR = compassPaths().projects;

const PROJECT_KEY = /^[A-Z][A-Z0-9]+$/;

/** "PROJ-5008" → "PROJ", "PROJ-TC-5002" → "PROJ", "proj" → "PROJ". */
export function projectKeyOf(key: string): string {
  const match = /^([A-Za-z][A-Za-z0-9]+)(?:-|$)/.exec(key.trim());
  if (!match) throw new Error(`"${key}" is neither a Jira key nor a project key`);
  return match[1]!.toUpperCase();
}

export class ProjectNotConfiguredError extends Error {
  constructor(readonly projectKey: string) {
    super(
      `Project ${projectKey} has no profile: ${path.join(PROJECTS_DIR, `${projectKey}.json`)} does not exist. ` +
        `Create it with: qa-compass project:init ${projectKey} [--site https://<site>.atlassian.net] ` +
        `[--qmetry-url "<any QMetry link from that project>" | --xray global]`,
    );
    this.name = "ProjectNotConfiguredError";
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isId = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value > 0;

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[], where: string): string[] {
  return Object.keys(value)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${where}.${key} is not a known setting (a typo would be silently ignored)`);
}

/** Every problem of a parsed profile; empty means it is usable. */
export function validateProjectProfile(value: unknown, expectedKey?: string): string[] {
  if (!isRecord(value)) return ["the profile is not a JSON object"];
  const problems = unknownKeys(
    value,
    ["version", "key", "name", "site", "jira", "qmetry", "xray", "csv", "confluenceSpaces", "qaSubtasks", "automation"],
    "profile",
  );

  if (value["version"] !== 1) problems.push(`version must be 1 (got ${JSON.stringify(value["version"])})`);

  const key = value["key"];
  if (typeof key !== "string" || !PROJECT_KEY.test(key)) {
    problems.push(`key must be a Jira project key like "PROJ" (got ${JSON.stringify(key)})`);
  } else if (expectedKey && key !== expectedKey) {
    problems.push(`key is "${key}", but the file is named ${expectedKey}.json`);
  }

  if (typeof value["name"] !== "string" || !value["name"].trim()) problems.push("name is empty");

  const site = value["site"];
  if (typeof site !== "string" || !/^https:\/\/[^/\s]+$/.test(site.replace(/\/+$/, ""))) {
    problems.push(`site must be a URL like https://your-company.atlassian.net (got ${JSON.stringify(site)})`);
  }

  const jira = value["jira"];
  const jiraFields = isRecord(jira) ? jira["fields"] : undefined;
  if (!isRecord(jira) || !isRecord(jiraFields)) {
    problems.push("jira.fields is missing");
  } else {
    problems.push(...unknownKeys(jira, ["fields"], "jira"));
    problems.push(...unknownKeys(jiraFields, JIRA_FIELD_ROLES, "jira.fields"));
    for (const role of JIRA_FIELD_ROLES) {
      const id = jiraFields[role];
      if (id === undefined && OPTIONAL_JIRA_FIELD_ROLES.includes(role)) continue;
      if (id !== null && (typeof id !== "string" || !/^customfield_\d+$/.test(id))) {
        problems.push(`jira.fields.${role} must be a "customfield_<number>" id or null (got ${JSON.stringify(id)})`);
      }
    }
  }

  const qmetry = value["qmetry"];
  if (qmetry !== null) {
    if (!isRecord(qmetry)) {
      problems.push("qmetry must be an object, or null when the project keeps no test cases in QMetry");
    } else {
      problems.push(
        ...unknownKeys(qmetry, ["projectId", "appPath", "priorities", "fields", "defaultCaseStatus"], "qmetry"),
      );
      if (!isId(qmetry["projectId"])) problems.push("qmetry.projectId must be a positive integer");
      const appPath = qmetry["appPath"];
      if (appPath !== null && (typeof appPath !== "string" || !appPath.startsWith("/jira/apps/"))) {
        problems.push('qmetry.appPath must start with "/jira/apps/", or be null');
      }

      // Only the name is checked here: the ids are the project's own and are resolved against the
      // live status list when a case is created, which is also what reports an unknown name.
      const defaultCaseStatus = qmetry["defaultCaseStatus"];
      if (defaultCaseStatus !== undefined && defaultCaseStatus !== null) {
        if (typeof defaultCaseStatus !== "string" || !defaultCaseStatus.trim()) {
          problems.push('qmetry.defaultCaseStatus must be a status name (e.g. "Pending Review"), or null');
        }
      }

      const priorities = qmetry["priorities"];
      if (!isRecord(priorities)) {
        problems.push("qmetry.priorities is missing");
      } else {
        problems.push(...unknownKeys(priorities, PRIORITY_NAMES, "qmetry.priorities"));
        for (const [name, id] of Object.entries(priorities)) {
          if (!isId(id)) problems.push(`qmetry.priorities.${name} must be a QMetry priority id`);
        }
      }

      const fields = qmetry["fields"];
      if (!isRecord(fields)) {
        problems.push("qmetry.fields is missing");
      } else {
        problems.push(...unknownKeys(fields, QMETRY_FIELD_ROLES, "qmetry.fields"));
        for (const role of QMETRY_FIELD_ROLES) {
          const field = fields[role];
          if (field === undefined || field === null) continue;
          if (!isRecord(field) || typeof field["id"] !== "string" || !/^qcf_\d+$/.test(field["id"])) {
            problems.push(`qmetry.fields.${role}.id must be a "qcf_<number>" id`);
            continue;
          }
          const values = field["values"];
          if (!isRecord(values) || !Object.keys(values).length) {
            problems.push(`qmetry.fields.${role}.values must map option names to ids`);
          } else {
            for (const [option, id] of Object.entries(values)) {
              if (!isId(id)) problems.push(`qmetry.fields.${role}.values["${option}"] must be an option id`);
            }
          }
        }
      }
    }
  }

  const xray = value["xray"];
  if (xray !== undefined && xray !== null) {
    if (!isRecord(xray)) {
      problems.push("xray must be an object, or null when the project keeps no test cases in Xray");
    } else {
      problems.push(...unknownKeys(xray, ["region", "testIssueType", "coverageLink"], "xray"));
      if (typeof xray["region"] !== "string" || !Object.hasOwn(XRAY_REGIONS, xray["region"])) {
        problems.push(`xray.region must be one of ${Object.keys(XRAY_REGIONS).join(", ")} (got ${JSON.stringify(xray["region"])})`);
      }
      for (const [field, example] of [
        ["testIssueType", "Test"],
        ["coverageLink", "is tested by"],
      ] as const) {
        const text = xray[field];
        if (typeof text !== "string" || !text.trim() || text.length > 100) {
          problems.push(`xray.${field} must be a name such as "${example}"`);
        }
      }
    }
    if (value["qmetry"] !== null && value["qmetry"] !== undefined) {
      problems.push("a project keeps its test cases in one tool: set qmetry to null, or remove the xray block");
    }
  }

  const csv = value["csv"];
  if (csv !== undefined && csv !== null) {
    if (!isRecord(csv)) {
      problems.push("csv must be an object, or null when the project's test cases are not read from CSV exports");
    } else {
      problems.push(...unknownKeys(csv, ["tool", "columns", "results"], "csv"));
      const tool = csv["tool"];
      if (tool !== null && (typeof tool !== "string" || !tool.trim() || tool.length > 60)) {
        problems.push(`csv.tool must be the tool's name, such as "TestRail", or null`);
      }
      const columns = csv["columns"];
      if (!isRecord(columns)) {
        problems.push("csv.columns must be an object naming the column of each field ({} to guess them all)");
      } else {
        for (const [field, header] of Object.entries(columns)) {
          if (!(COLUMN_FIELDS as readonly string[]).includes(field)) {
            problems.push(`csv.columns.${field} is not a field QA Compass reads (${COLUMN_FIELDS.join(", ")})`);
          } else if (header !== null && (typeof header !== "string" || !header.trim() || header.length > 200)) {
            problems.push(`csv.columns.${field} must be a column name, or null to leave it out`);
          }
        }
      }
      const results = csv["results"];
      if (results !== undefined) {
        if (!isRecord(results)) problems.push(`csv.results must map result words to outcomes, such as {"Retest": "fail"}`);
        else {
          for (const [word, outcome] of Object.entries(results)) {
            if (!word.trim() || word.length > 100 || !(RESULT_OUTCOMES as readonly unknown[]).includes(outcome)) {
              problems.push(`csv.results.${word} must be one of ${RESULT_OUTCOMES.join(", ")} (got ${JSON.stringify(outcome)})`);
            }
          }
        }
      }
    }
    const other = [value["qmetry"] ? "qmetry" : null, value["xray"] ? "xray" : null].filter(Boolean);
    if (other.length) {
      problems.push(`a project keeps its test cases in one tool: remove the csv block, or set ${other.join(" and ")} to null`);
    }
  }

  const spaces = value["confluenceSpaces"];
  if (!Array.isArray(spaces) || spaces.some((space) => typeof space !== "string" || !space.trim())) {
    problems.push("confluenceSpaces must be a list of space keys (empty when there are none)");
  }

  const qaSubtasks = value["qaSubtasks"];
  if (qaSubtasks !== undefined && qaSubtasks !== null) {
    if (!isRecord(qaSubtasks)) {
      problems.push("qaSubtasks must be an object, or null when the project has no QA sub-task convention");
    } else {
      problems.push(
        ...unknownKeys(qaSubtasks, ["issueType", "summaries", "inProgressStatus", "doneStatus"], "qaSubtasks"),
      );

      const issueType = qaSubtasks["issueType"];
      if (typeof issueType !== "string" || !issueType.trim()) {
        problems.push('qaSubtasks.issueType must be the project\'s sub-task issue type name (e.g. "Sub-task")');
      }

      // A status name is resolved against the issue's live transitions, which is also what
      // reports an unknown one; null means "create it and leave its status alone".
      for (const status of ["inProgressStatus", "doneStatus"] as const) {
        const name = qaSubtasks[status];
        if (name !== null && (typeof name !== "string" || !name.trim())) {
          problems.push(`qaSubtasks.${status} must be a status name, or null to leave the status alone`);
        }
      }

      const summaries = qaSubtasks["summaries"];
      if (!isRecord(summaries)) {
        problems.push("qaSubtasks.summaries is missing");
      } else {
        problems.push(...unknownKeys(summaries, QA_SUBTASK_ROLES, "qaSubtasks.summaries"));
        const templates: Partial<Record<QaSubtaskRole, string>> = {};
        for (const role of QA_SUBTASK_ROLES) {
          const template = summaries[role];
          if (typeof template !== "string" || !template.includes("{summary}")) {
            problems.push(
              `qaSubtasks.summaries.${role} must be a title template containing {summary}, ` +
                'e.g. "[QA] Design Test Cases for {summary}"',
            );
          } else {
            templates[role] = template;
          }
        }
        if (QA_SUBTASK_ROLES.every((role) => templates[role])) {
          const conflict = qaSubtaskPrefixConflict(templates as Record<QaSubtaskRole, string>);
          if (conflict) problems.push(`qaSubtasks.summaries: ${conflict}`);
        }
      }
    }
  }

  const automation = value["automation"];
  if (automation !== undefined && automation !== null) {
    if (!isRecord(automation)) {
      problems.push("automation must be an object, or null when the project has no automation suite");
    } else {
      problems.push(...unknownKeys(automation, ["owner", "ownerName"], "automation"));
      for (const field of ["owner", "ownerName"] as const) {
        const text = automation[field];
        if (typeof text !== "string" || !text.trim()) {
          problems.push(`automation.${field} must be a non-empty string`);
        }
      }
      // Proposals are kept in QMetry's "Automated" field, so the field and the three values the
      // flow moves a case through have to be configured, or every proposal would fail at QMetry.
      const qmetry = value["qmetry"];
      const automated = isRecord(qmetry) && isRecord(qmetry["fields"]) ? qmetry["fields"]["automated"] : undefined;
      const values = isRecord(automated) && isRecord(automated["values"]) ? automated["values"] : null;
      for (const option of AUTOMATION_FIELD_VALUES) {
        if (!values || typeof values[option] !== "number") {
          problems.push(`automation needs qmetry.fields.automated.values["${option}"]`);
        }
      }
    }
  }

  return problems;
}

/** The values of QMetry's "Automated" field the approval flow moves a case through. */
export const AUTOMATION_FIELD_VALUES = ["In progress", "Automated", "No automation"] as const;

const cache = new Map<string, ProjectProfile>();

/** The profile of a project, by project key or by any of its ticket or test case keys. */
export function loadProject(keyOrIssueKey: string): ProjectProfile {
  const key = projectKeyOf(keyOrIssueKey);
  const cached = cache.get(key);
  if (cached) return cached;

  const file = path.join(PROJECTS_DIR, `${key}.json`);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new ProjectNotConfiguredError(key);
    throw error;
  }

  const parsed = JSON.parse(text) as unknown;
  const problems = validateProjectProfile(parsed, key);
  if (problems.length) {
    throw new Error(`${file} is not a valid profile:\n  - ${problems.join("\n  - ")}`);
  }

  const profile = parsed as ProjectProfile;
  // An omitted optional field id becomes an explicit null, so nothing downstream has to ask
  // whether the key was in the file.
  for (const role of OPTIONAL_JIRA_FIELD_ROLES) {
    if (profile.jira.fields[role] === undefined) profile.jira.fields[role] = null;
  }
  cache.set(key, profile);
  return profile;
}

/** Every profile in projects/, for lookups that start from a QMetry id. */
export function listProjects(): ProjectProfile[] {
  const files = fs.existsSync(PROJECTS_DIR) ? fs.readdirSync(PROJECTS_DIR) : [];
  return files.filter((file) => /^[A-Z][A-Z0-9]+\.json$/.test(file)).map((file) => loadProject(file.slice(0, -5)));
}

/** Loads the project's profile and points this process at its Atlassian site. */
export function useProject(keyOrIssueKey: string): ProjectProfile {
  const profile = loadProject(keyOrIssueKey);
  useAtlassianSite(profile.site);
  return profile;
}

/** One project for a run that was given several keys; keys of different projects are refused. */
export function useSingleProject(keys: string[]): ProjectProfile {
  const projects = [...new Set(keys.map(projectKeyOf))];
  if (projects.length !== 1) {
    throw new Error(
      `These keys belong to ${projects.length ? projects.join(", ") : "no project"} — run the command once per project.`,
    );
  }
  return useProject(projects[0]!);
}

/** The profile whose QMetry project has this id — a QMetry URL or a bare id carries no project key. */
export function useProjectByQMetryId(projectId: number): ProjectProfile {
  const match = listProjects().find((profile) => profile.qmetry?.projectId === projectId);
  if (!match) {
    throw new Error(`No profile in projects/ uses QMetry project ${projectId}. Pass the project key instead, or run project:init.`);
  }
  return useProject(match.key);
}

/**
 * The project a command uses when it is given no ticket or project key: JIRA_PROJECT_KEY, else the
 * only profile in projects/. With several and none chosen it says so rather than picking one.
 */
export function defaultProjectKey(): string {
  const named = process.env["JIRA_PROJECT_KEY"]?.trim();
  if (named) return named;
  const profiles = listProjects();
  if (profiles.length === 1) return profiles[0]!.key;
  throw new Error(
    profiles.length === 0
      ? "There is no project profile yet — run qa-compass project:init <KEY> first."
      : `There are several project profiles (${profiles.map((profile) => profile.key).join(", ")}) — set JIRA_PROJECT_KEY in .env ` +
        "to the one a command uses when it names none.",
  );
}

/**
 * For a command that names no project (Confluence search, project:init without --site):
 * JIRA_BASE_URL when it is set, else the default project's site. Returns the site's URL.
 */
export function useDefaultSite(): string {
  const site = process.env["JIRA_BASE_URL"]?.trim() || loadProject(defaultProjectKey()).site;
  useAtlassianSite(site);
  return normalizeSiteUrl(site);
}

/** A `--project` value: a project key ("PROJ"), or QMetry's numeric project id ("10000"). */
export function useProjectArg(value: string): ProjectProfile {
  return /^\d+$/.test(value.trim()) ? useProjectByQMetryId(Number(value)) : useProject(value);
}

export function requireQMetry(profile: ProjectProfile): QMetryProjectConfig {
  if (!profile.qmetry) {
    throw new Error(
      `Project ${profile.key} keeps no test cases in QMetry (its profile has no qmetry block). ` +
        `Export a story's suggested cases as CSV with qa-compass cases:export <STORY-KEY>; if the project does use QMetry, ` +
        `re-run qa-compass project:init ${profile.key} --qmetry-url "<a QMetry link from it>" --force.`,
    );
  }
  return profile.qmetry;
}

export function requireXray(profile: ProjectProfile): XrayProjectConfig {
  if (!profile.xray) throw new Error(`Project ${profile.key} keeps no test cases in Xray (its profile has no xray block).`);
  return profile.xray;
}

export function requireCsv(profile: ProjectProfile): CsvProjectConfig {
  if (!profile.csv) throw new Error(`Project ${profile.key} does not read its test cases from CSV exports (its profile has no csv block).`);
  return profile.csv;
}

/** Link to a test case in the QMetry app, or null when the profile has no app path. */
export function qmetryTestCaseUrl(profile: ProjectProfile, testCaseId: string, versionNo: number): string | null {
  if (!profile.qmetry?.appPath) return null;
  return (
    `${normalizeSiteUrl(profile.site)}${profile.qmetry.appPath}/TestCaseDetail/${testCaseId}/${versionNo}` +
    `?projectId=${profile.qmetry.projectId}&projectKey=${profile.key}`
  );
}

/**
 * Link to a test cycle or a test plan in the QMetry app, or null when the profile has no app path.
 *
 * The detail routes mirror TestCaseDetail; unlike a test case they take no version segment.
 */
export function qmetryEntityUrl(
  profile: ProjectProfile,
  entity: "TestCycleDetail" | "TestPlanDetail",
  id: string,
): string | null {
  if (!profile.qmetry?.appPath) return null;
  return (
    `${normalizeSiteUrl(profile.site)}${profile.qmetry.appPath}/${entity}/${id}` +
    `?projectId=${profile.qmetry.projectId}&projectKey=${profile.key}`
  );
}

/** What a skill needs to know about the ticket's project before it plans its steps. */
export function describeProject(profile: ProjectProfile) {
  return {
    key: profile.key,
    name: profile.name,
    site: profile.site,
    qmetryProjectId: profile.qmetry?.projectId ?? null,
    // The tool the project keeps its test cases in, and what QA Compass can do with it — what a
    // page or a skill should ask, rather than whether this one is QMetry. An experimental tool's
    // reads are on only once tool:check has passed them on this computer.
    testManagement: usableInfo(testManagementInfo(profile), profile.key),
    confluenceSpaces: profile.confluenceSpaces,
    jiraFieldsNotConfigured: JIRA_FIELD_ROLES.filter((role) => !profile.jira.fields[role]),
    // Whether the team keeps "[QA] Design/Execute…" sub-tasks; without it a missing one is no gap.
    qaSubtaskConvention: Boolean(profile.qaSubtasks),
  };
}

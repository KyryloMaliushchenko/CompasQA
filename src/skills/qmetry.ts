import { qmetryConfig, buildAtlassianAuthHeaders, loadJiraConfig } from "../config.js";
import {
  parseQMetryReleaseFields,
  type ReleaseFields,
} from "../releaseFields.js";
import { request, requestJson } from "../http.js";
import type { QMetryFieldConfig, QMetryProjectConfig } from "../projects.js";
import { checkRequiredText, JIRA_KEY_PATTERN } from "../validation.js";

/** Auth is two headers together: QMetry's own apiKey plus the Atlassian Basic header. */
export function qmetryHeaders(): Record<string, string> {
  return {
    apiKey: qmetryConfig.apiKey,
    ...buildAtlassianAuthHeaders(loadJiraConfig()),
    Accept: "application/json",
    "Content-Type": "application/json",
  };
}

function qmetryUrl(path: string): string {
  return `${qmetryConfig.baseUrl}/rest/api/latest${path}`;
}

export interface QMetryFolder {
  id: number;
  parentId?: number;
  name: string;
  children?: QMetryFolder[];
}

/** Test cases, test cycles and test plans each have their own, separate folder tree. */
export type QMetryFolderKind = "testcase" | "testcycle" | "testplan";

/**
 * One of the project's folder trees.
 *
 * This endpoint's path isn't guessable from the rest of the API: it's nested under /projects/{projectId}/
 * and spells the entity with a dash (`testcase-folders`). The obvious variants — /folders,
 * /testcases/folders, /testcase/folders — all return 404.
 */
export async function getQMetryFolders(
  projectId: number,
  kind: QMetryFolderKind = "testcase",
): Promise<QMetryFolder[]> {
  const json = await requestJson<{ total: number; data: QMetryFolder[] }>(
    qmetryUrl(`/projects/${projectId}/${kind}-folders`),
    { headers: qmetryHeaders() },
    { label: `QMetry API (${kind}-folders)` },
  );
  return json.data;
}

/** The test case folder tree — the one folders are created in and test cases are filed into. */
export function getQMetryTestCaseFolders(projectId: number): Promise<QMetryFolder[]> {
  return getQMetryFolders(projectId, "testcase");
}

export interface QMetryFolderRef {
  folderId: number;
  projectId: number;
  /** The Jira project key, when the link carries one — it selects the project's profile. */
  projectKey?: string;
}

/**
 * Extracts folderId/projectId from a folder URL copied from QMetry's address bar.
 *
 * This is the primary way the user specifies a folder: the folderId from the URL is exactly the
 * parentId the create endpoint wants, so nothing needs to be guessed. The folder name
 * doesn't work for this (the PROJ tree has ~25 non-unique names), and a text path is easy to
 * enter incompletely — nesting goes 10 levels deep.
 */
export function parseQMetryFolderUrl(url: string): QMetryFolderRef {
  // The URL is sometimes copied with its query string percent-encoded.
  const decoded = url.includes("%3D") || url.includes("%26") ? decodeURIComponent(url) : url;
  const folderId = decoded.match(/[?&#]folderId=(\d+)/)?.[1];
  const projectId = decoded.match(/[?&#]projectId=(\d+)/)?.[1];
  const projectKey = decoded.match(/[?&#]projectKey=([A-Za-z][A-Za-z0-9]+)/)?.[1];

  if (!folderId || !projectId) {
    throw new Error(
      `Could not parse the QMetry folder link: ${url}. Expected folderId and projectId parameters — open the target folder in QMetry and copy the address bar.`,
    );
  }

  return {
    folderId: Number(folderId),
    projectId: Number(projectId),
    ...(projectKey ? { projectKey: projectKey.toUpperCase() } : {}),
  };
}

/** Returns the human-readable path to a folder by its id — to show the user for confirmation. */
export function findQMetryFolderPathById(
  tree: QMetryFolder[],
  folderId: number,
): string | null {
  for (const node of tree) {
    if (node.id === folderId) return node.name;

    const childPath = findQMetryFolderPathById(node.children ?? [], folderId);
    if (childPath) return `${node.name} / ${childPath}`;
  }

  return null;
}

function findChildByName(
  nodes: QMetryFolder[],
  name: string,
): QMetryFolder | undefined {
  return nodes.find(
    (node) => node.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
}

export function splitFolderPath(path: string): string[] {
  return path
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);
}

/** Looks up a folder by a path like "QA/Payments/UI". Creates nothing. */
export function findQMetryFolderByPath(
  tree: QMetryFolder[],
  path: string,
): QMetryFolder | null {
  let level = tree;
  let match: QMetryFolder | null = null;

  for (const segment of splitFolderPath(path)) {
    const found = findChildByName(level, segment);
    if (!found) return null;
    match = found;
    level = found.children ?? [];
  }

  return match;
}

/** Creates a folder inside an existing parentId. */
export async function createQMetryFolder(
  projectId: number,
  parentId: number,
  folderName: string,
): Promise<QMetryFolder> {
  return requestJson<QMetryFolder>(
    qmetryUrl(`/projects/${projectId}/testcase-folders`),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({ parentId, folderName }),
    },
    { label: "QMetry API (create folder)" },
  );
}

/**
 * Resolves a path into a folderId.
 *
 * Missing segments are created only with `createMissing` — otherwise a typo in one segment
 * ("Saved crads") would silently grow a new branch in the team's tree. The top-level folder
 * must already exist either way: POST requires a parentId, and the project root's id isn't
 * returned in the tree, so a top-level folder can't be created "from scratch".
 */
export async function ensureQMetryFolderPath(
  projectId: number,
  path: string,
  options: { createMissing: boolean },
): Promise<number> {
  const [rootSegment, ...rest] = splitFolderPath(path);

  if (!rootSegment) {
    throw new Error("Empty QMetry folder path.");
  }

  const tree = await getQMetryTestCaseFolders(projectId);
  const root = findChildByName(tree, rootSegment);

  if (!root) {
    throw new Error(
      `The top-level folder "${rootSegment}" doesn't exist in QMetry — create it manually, the API can only create folders inside an existing parentId.`,
    );
  }

  let currentId = root.id;
  let currentPath = root.name;
  let level = root.children ?? [];

  for (const segment of rest) {
    const found = findChildByName(level, segment);

    if (found) {
      currentId = found.id;
      currentPath = `${currentPath} / ${found.name}`;
      level = found.children ?? [];
      continue;
    }

    if (!options.createMissing) {
      throw new Error(
        `Folder "${segment}" does not exist under "${currentPath}". Check the path for a typo, ` +
          "or pass --create-folders to create the missing segments.",
      );
    }

    const created = await createQMetryFolder(projectId, currentId, segment);
    currentId = created.id;
    currentPath = `${currentPath} / ${segment}`;
    level = [];
  }

  return currentId;
}

/**
 * One value of a test case custom field. `id` is the field's string id ("qcf_<number>") and
 * `value` a scalar option id — a multi-select field (Type) repeats its id once per value.
 * The ids are a project's own; they come from its profile (projects/<KEY>.json).
 */
export interface QMetryCustomFieldEntry {
  id: string;
  value: number;
}

/** A project's test case custom field, as GET …/testcase-custom-fields returns it. */
export interface QMetryCustomFieldDefinition {
  id: string;
  name: string;
  options?: { id: number; value: string }[];
}

/** The project's test case custom fields with their options — what project:init maps by name. */
export async function getQMetryTestCaseCustomFields(projectId: number): Promise<QMetryCustomFieldDefinition[]> {
  const body = await requestJson<QMetryCustomFieldDefinition[] | { data?: QMetryCustomFieldDefinition[] }>(
    qmetryUrl(`/projects/${projectId}/testcase-custom-fields`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (testcase-custom-fields)" },
  );
  return Array.isArray(body) ? body : (body.data ?? []);
}

/** The project's test case priorities. The spec documents no response schema; read defensively. */
export async function getQMetryPriorities(projectId: number): Promise<{ id: number; name: string }[]> {
  const body = await requestJson<{ id: number; name: string }[] | { data?: { id: number; name: string }[] }>(
    qmetryUrl(`/projects/${projectId}/priorities`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (priorities)" },
  );
  return Array.isArray(body) ? body : (body.data ?? []);
}

export interface QMetryTestCaseStep {
  stepDetails: string;
  testData?: string;
  expectedResult: string;
}

export interface CreateQMetryTestCaseInput {
  projectId: number;
  summary: string;
  description?: string;
  precondition?: string;
  /**
   * Numeric priority ID (the project profile's `qmetry.priorities`).
   * The API field is specifically named `priority`; the code used to send `priorityId`, which
   * silently failed to apply the priority — the API just ignores unknown fields without an error.
   */
  priority?: number;
  /** Custom field values, with the project's own field and option ids. */
  customFields: QMetryCustomFieldEntry[];
  steps: QMetryTestCaseStep[];
  /** Folder ID in the QMetry tree — resolved from a human path via ensureQMetryFolderPath(). */
  folderId?: number;
  /**
  /**
   * The Jira fix version ids and sprint id carried over from the ticket (src/releaseFields.ts).
   * Left out when the ticket does not carry them: QMetry keeps whatever is already there, so an
   * absent field never clears a value somebody set by hand.
   */
  fixVersions?: number[];
  sprint?: number;
  /**
   * Jira keys to link the case to (the story it was designed from). Required: an unlinked case
   * cannot be found by ticket, so it is invisible to release-based regression selection.
   */
  linkToIssues: string[];
}

export interface QMetryTestCaseCreated {
  id: string;
  key: string;
  versionNo: number;
  summary: string;
}

/**
 * Everything that must hold before a case is created, checked in code rather than left to the
 * skill's instructions — the same reason the bug-report gate lives in its script. Ids are
 * checked against the project's profile: QMetry silently ignores a field or option id it does
 * not know, so a wrong id would only show up as a case with the field missing. Returns the
 * list of problems; empty means the input is valid.
 */
export function validateCreateQMetryTestCaseInput(
  input: CreateQMetryTestCaseInput,
  qmetry: QMetryProjectConfig,
): string[] {
  const problems: string[] = [];
  const add = (problem: string | null) => {
    if (problem) problems.push(problem);
  };

  add(checkRequiredText("summary", input.summary));

  if (input.projectId !== qmetry.projectId) {
    problems.push(`projectId ${input.projectId} is not this project's QMetry project (${qmetry.projectId})`);
  }

  if (!Array.isArray(input.linkToIssues) || input.linkToIssues.length === 0) {
    problems.push("linkToIssues is empty — every test case must be linked to the story it was designed from");
  } else {
    for (const key of input.linkToIssues) {
      if (typeof key !== "string" || !JIRA_KEY_PATTERN.test(key)) {
        problems.push(`linkToIssues contains "${String(key)}", which is not a Jira key`);
      }
    }
  }

  if (!Array.isArray(input.steps) || input.steps.length === 0) {
    problems.push("steps is empty — a test case needs at least one step");
  } else {
    input.steps.forEach((step, index) => {
      add(checkRequiredText(`steps[${index + 1}].stepDetails`, step?.stepDetails));
      add(checkRequiredText(`steps[${index + 1}].expectedResult`, step?.expectedResult));
    });
  }

  if (input.priority !== undefined && !Object.values(qmetry.priorities).includes(input.priority)) {
    problems.push(`priority ${input.priority} is not one of the project's priority ids`);
  }

  if (!Array.isArray(input.customFields)) {
    problems.push("customFields must be a list (empty when the project sets none)");
  } else {
    const fields = Object.entries(qmetry.fields).filter(
      (entry): entry is [string, QMetryFieldConfig] => entry[1] != null,
    );
    for (const entry of input.customFields) {
      const field = fields.find(([, config]) => config.id === entry?.id);
      if (!field) {
        problems.push(`customFields has ${JSON.stringify(entry?.id)}, which is not a field in this project's profile`);
      } else if (!Object.values(field[1].values).includes(entry.value)) {
        problems.push(`customFields: ${entry.value} is not an option of ${field[0]} (${field[1].id})`);
      }
    }
  }

  return problems;
}

/** "type: Functional+Smoke | regressionTestCase: NO | …" — the plan in the words the user knows. */
export function describeQMetryCustomFields(entries: QMetryCustomFieldEntry[], qmetry: QMetryProjectConfig): string {
  return Object.entries(qmetry.fields)
    .map(([role, config]) => {
      if (!config) return `${role}: not in project`;
      const names = entries
        .filter((entry) => entry.id === config.id)
        .map((entry) => Object.entries(config.values).find(([, id]) => id === entry.value)?.[0] ?? String(entry.value));
      return `${role}: ${names.join("+") || "—"}`;
    })
    .join(" | ");
}

/**
 * The case exists in QMetry, but a later stage failed. It must be repaired, not re-created —
 * re-creating it would leave a duplicate behind.
 */
export class QMetryPartialCreateError extends Error {
  constructor(
    readonly created: QMetryTestCaseCreated,
    readonly stage: "steps" | "link",
    cause: unknown,
  ) {
    super(
      `${created.key} was created, but ${stage === "steps" ? "adding its steps" : "linking it to Jira"} failed: ` +
        (cause instanceof Error ? cause.message : String(cause)),
    );
    this.name = "QMetryPartialCreateError";
  }
}

/**
 * Creates a test case in QMetry: the case itself, then its steps, then its Jira link — and reads
 * the link back, since a 2xx from this API proves nothing. Assignee/reporter are explicitly set
 * to the owner of JIRA_ACCOUNT_ID.
 *
 * If the case is created but a later stage fails, throws QMetryPartialCreateError carrying the
 * created case, so the caller can record it instead of losing track of it.
 */
export async function createQMetryTestCase(
  input: CreateQMetryTestCaseInput,
): Promise<QMetryTestCaseCreated> {
  const created = await requestJson<QMetryTestCaseCreated>(
    qmetryUrl(`/testcases?projectId=${input.projectId}`),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({
        summary: input.summary,
        projectId: input.projectId,
        description: input.description,
        precondition: input.precondition,
        priority: input.priority,
        folderId: input.folderId,
        assignee: qmetryConfig.defaultAccountId,
        reporter: qmetryConfig.defaultAccountId,
        ...(input.fixVersions?.length ? { fixVersions: input.fixVersions } : {}),
        ...(input.sprint !== undefined ? { sprint: input.sprint } : {}),
        customFields: input.customFields,
      }),
    },
    { label: "QMetry API (create testcase)" },
  );

  try {
    await addQMetryTestCaseSteps(input.projectId, created.id, created.versionNo, input.steps);
  } catch (error) {
    throw new QMetryPartialCreateError(created, "steps", error);
  }

  try {
    await linkQMetryTestCaseToIssues(input.projectId, created.id, created.versionNo, input.linkToIssues);
    await verifyQMetryTestCaseLinks(created.id, created.versionNo, input.linkToIssues);
  } catch (error) {
    throw new QMetryPartialCreateError(created, "link", error);
  }

  return created;
}

/**
 * Adds steps to an already-created test case.
 * The endpoint and body format (a plain array, no wrapper) were found via DevTools —
 * this isn't in QMetry's public documentation.
 */
export async function addQMetryTestCaseSteps(
  projectId: number,
  testCaseId: string,
  versionNo: number,
  steps: QMetryTestCaseStep[],
): Promise<void> {
  await request(
    qmetryUrl(`/testcases/${testCaseId}/versions/${versionNo}/teststeps?projectId=${projectId}`),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify(
        steps.map((step) => ({
          stepDetails: step.stepDetails,
          testData: step.testData ?? "",
          expectedResult: step.expectedResult,
        })),
      ),
    },
    { label: "QMetry API (teststeps)" },
  );
}

/**
 * Links a test case to Jira tickets (requirements).
 *
 * Without this link, a test case can't be found by ticket — and that's exactly how
 * regression scope is built for a release. Linking uses a JQL filter, because the API takes its own
 * numeric requirementId, and JQL avoids having to resolve a Jira key to that id.
 *
 * NOTE on the path: link uses /version/ singular, while unlink and every other
 * operation use /versions/ plural. This is not a typo.
 */
export async function linkQMetryTestCaseToIssues(
  projectId: number,
  testCaseId: string,
  versionNo: number,
  issueKeys: string[],
): Promise<void> {
  const jql = `key in (${issueKeys.map((key) => `'${key}'`).join(", ")})`;

  await request(
    qmetryUrl(`/testcases/${testCaseId}/version/${versionNo}/requirements/link?projectId=${projectId}`),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({ filter: { jql } }),
    },
    { label: "QMetry API (link requirements)" },
  );
}

/** Jira keys of the requirements a test case version is linked to. */
export async function getQMetryTestCaseRequirementKeys(
  testCaseId: string,
  versionNo: number,
): Promise<string[]> {
  const keys: string[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: { key: string }[] }>(
      qmetryUrl(
        `/testcases/${testCaseId}/requirements?tcVersionNo=${versionNo}&startAt=${startAt}&maxResults=100`,
      ),
      { headers: qmetryHeaders() },
      { label: "QMetry API (linked requirements)" },
    );
    const batch = page.data ?? [];
    keys.push(...batch.map((item) => item.key.toUpperCase()));
    startAt += batch.length;
    if (!batch.length || keys.length >= page.total) return keys;
  }
}

/**
 * Reads the links back after linking. The link call answers 2xx even when its JQL matches
 * nothing (a typo in the key, a key from another project) — the same silent-success habit as
 * the `issueKeys` search filter — so the response alone proves nothing.
 */
export async function verifyQMetryTestCaseLinks(
  testCaseId: string,
  versionNo: number,
  expectedKeys: string[],
): Promise<void> {
  const expected = expectedKeys.map((key) => key.toUpperCase());

  for (let attempt = 1; attempt <= 2; attempt++) {
    const linked = await getQMetryTestCaseRequirementKeys(testCaseId, versionNo);
    const missing = expected.filter((key) => !linked.includes(key));
    if (!missing.length) return;

    if (attempt === 2) {
      throw new Error(
        `the link request was accepted, but ${missing.join(", ")} is not linked ` +
          `(read back: ${linked.join(", ") || "nothing"})`,
      );
    }
    // Give QMetry a moment in case the link is applied asynchronously.
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

export interface QMetryTestCaseStatus {
  id: number;
  name: string;
  isDefault: boolean;
  isArchive: boolean;
}

/**
 * The project's test case statuses. Status ids are a project's own, so they are always
 * resolved here by name rather than kept anywhere: qmetry:set-status does exactly that.
 */
export async function getQMetryTestCaseStatuses(
  projectId: number,
): Promise<QMetryTestCaseStatus[]> {
  return requestJson<QMetryTestCaseStatus[]>(
    qmetryUrl(`/projects/${projectId}/testcase-statuses`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (testcase-statuses)" },
  );
}

export interface UpdateQMetryTestCaseInput {
  summary?: string;
  description?: string;
  precondition?: string;
  /** Numeric priority ID — the same values as on creation. */
  priority?: number;
  /** Numeric status ID, resolved by name with getQMetryTestCaseStatuses(). */
  status?: number;
  assignee?: string;
  reporter?: string;
  /** Option-type custom fields, the same shape as on creation: field id and option id. */
  customFields?: { id: string; value: number }[];
}

/**
 * Updates an existing test case (PUT /testcases/{id}/versions/{no}).
 *
 * Two quirks that make this easy to get wrong:
 * - the endpoint is version-scoped, so it needs not just the id but also versionNo (returned
 *   by create and search) — unlike archive, which doesn't know about versions;
 * - success is a 204 with no body, so the response can't be parsed as JSON.
 *
 * The status field is named `status` and takes a numeric ID, not a name like "Done".
 * QMetry silently ignores unknown or misnamed fields, so after updating,
 * the case has to be read back via getQMetryTestCaseVersion() — a 204 on its own proves
 * nothing.
 */
export async function updateQMetryTestCase(
  projectId: number,
  testCaseId: string,
  versionNo: number,
  input: UpdateQMetryTestCaseInput,
): Promise<void> {
  await request(
    qmetryUrl(`/testcases/${testCaseId}/versions/${versionNo}?projectId=${projectId}`),
    {
      method: "PUT",
      headers: qmetryHeaders(),
      body: JSON.stringify(input),
    },
    { label: "QMetry API (update testcase)" },
  );
}

/** A test case's lookup fields come back as {id, name} objects, not bare IDs. */
export interface QMetryLookupValue {
  id: number;
  name: string;
}

export interface QMetryTestCaseVersion {
  id: string;
  key: string;
  version: number;
  summary: string;
  priority?: QMetryLookupValue;
  status?: QMetryLookupValue;
  assignee?: string;
  projectId: number;
}

/**
 * Reads a specific version of a test case — needed specifically to verify that a field
 * actually applied after an update.
 *
 * The response is wrapped in {data: {...}} (unlike create, which returns the object
 * directly), and lookup fields come back as {id, name}, not a number — so comparing
 * against the sent ID must use status.id specifically, otherwise the check falsely shows "not applied".
 * Custom fields are not part of this response, so they cannot be verified this way.
 */
export async function getQMetryTestCaseVersion(
  projectId: number,
  testCaseIdOrKey: string,
  versionNo: number,
): Promise<QMetryTestCaseVersion> {
  const body = await requestJson<{ data: QMetryTestCaseVersion }>(
    qmetryUrl(`/testcases/${testCaseIdOrKey}/versions/${versionNo}?projectId=${projectId}`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (get testcase version)" },
  );
  return body.data;
}

/**
 * The prose of a test case version — its description (often Given/When/Then) and precondition, in
 * Jira wiki markup as QMetry stores them. The version GET returns them only when asked by name.
 */
export async function getQMetryTestCaseText(
  projectId: number,
  testCaseId: string,
  versionNo: number,
): Promise<{ description: string | null; precondition: string | null }> {
  const body = await requestJson<{ data: { description?: string | null; precondition?: string | null } }>(
    qmetryUrl(`/testcases/${testCaseId}/versions/${versionNo}?projectId=${projectId}&fields=description,precondition`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (get testcase text)" },
  );
  return { description: body.data.description || null, precondition: body.data.precondition || null };
}

export interface QMetryStoredTestStep {
  seqNo: number;
  stepDetails: string;
  testData: string | null;
  expectedResult: string | null;
}

/**
 * The steps of a test case version, in order. Read through a search — a GET on the same path
 * answers 405 — so it is a POST, marked idempotent because it changes nothing.
 */
export async function getQMetryTestCaseSteps(
  projectId: number,
  testCaseId: string,
  versionNo: number,
): Promise<QMetryStoredTestStep[]> {
  const steps: QMetryStoredTestStep[] = [];
  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: QMetryStoredTestStep[] }>(
      qmetryUrl(
        `/testcases/${testCaseId}/versions/${versionNo}/teststeps/search?projectId=${projectId}&startAt=${startAt}&maxResults=100`,
      ),
      { method: "POST", headers: qmetryHeaders(), body: "{}" },
      { label: "QMetry API (read teststeps)", idempotent: true },
    );
    const batch = page.data ?? [];
    steps.push(...batch);
    startAt += batch.length;
    if (!batch.length || steps.length >= page.total) return steps.sort((a, b) => a.seqNo - b.seqNo);
  }
}

/**
 * Resolves a status name (or a bare id) to the project's own status. Statuses differ per project,
 * so a name that does not exist there is an error that names the ones that do, rather than a silent
 * no-op — QMetry would accept an unknown id without complaint.
 */
export async function resolveQMetryTestCaseStatus(
  projectId: number,
  nameOrId: string,
): Promise<QMetryTestCaseStatus> {
  const statuses = await getQMetryTestCaseStatuses(projectId);
  const match = statuses.find(
    (item) => item.name.toLowerCase() === nameOrId.toLowerCase() || String(item.id) === nameOrId,
  );
  if (!match) {
    throw new Error(
      `Status "${nameOrId}" does not exist in QMetry project ${projectId}. Available: ` +
        statuses.map((item) => `${item.name} (${item.id})`).join(", "),
    );
  }
  return match;
}

export interface QMetryStatusApplication {
  key: string;
  ok: boolean;
  /** The status the case really carries after the write, as read back from QMetry. */
  status: string | null;
}

/**
 * Sets a status on one test case and proves it applied.
 *
 * The read-back is the whole point: the update answers 204 whatever it did, and QMetry drops a
 * field it does not recognise without an error, so the response says nothing about the result.
 */
export async function applyQMetryTestCaseStatus(
  projectId: number,
  testCase: { id: string; versionNo: number; key?: string },
  statusId: number,
): Promise<QMetryStatusApplication> {
  await updateQMetryTestCase(projectId, testCase.id, testCase.versionNo, { status: statusId });
  const readBack = await getQMetryTestCaseVersion(projectId, testCase.id, testCase.versionNo);
  return {
    key: readBack.key ?? testCase.key ?? testCase.id,
    ok: readBack.status?.id === statusId,
    status: readBack.status?.name ?? null,
  };
}

export interface QMetryFoundTestCase {
  key: string;
  id: string;
  summary?: string;
  priority?: { name?: string };
  status?: { name?: string };
  labels?: { name?: string }[];
  folders?: { id: number; name: string }[];
  version?: { versionNo: number };
  fixVersions?: unknown;
  sprint?: unknown;
}

/**
 * Paginated test case search. Pagination matters: without it, large folders silently truncate
 * at a hundred. `fields` must not include `customFields` — the search answers 400 to it.
 *
 * To search by ticket use the `requirementJQL` filter: the documented `issueKeys` filter is
 * accepted (200) but always returns 0 on this instance.
 */
export async function searchQMetryTestCases(
  projectId: number,
  filter: Record<string, unknown>,
  fields = "summary,priority,status,folders",
): Promise<QMetryFoundTestCase[]> {
  const found: QMetryFoundTestCase[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: QMetryFoundTestCase[] }>(
      qmetryUrl(`/testcases/search?startAt=${startAt}&maxResults=100&fields=${fields}`),
      {
        method: "POST",
        headers: qmetryHeaders(),
        body: JSON.stringify({ filter: { projectId, archived: false, ...filter } }),
      },
      { label: "QMetry API (search testcases)", idempotent: true },
    );
    const batch = page.data ?? [];
    found.push(...batch);
    startAt += batch.length;
    if (!batch.length || found.length >= page.total) return found;
  }
}

/**
 * The fix version(s) and sprint the test cases of one ticket really carry, by case key.
 *
 * QMetry ignores a field it does not know and still answers 2xx, so reading back is the only
 * proof the values were stored. It goes through the search because the version GET does not
 * return these fields, and it is asked per *ticket* rather than per case: one request then
 * covers every case a run created from that story.
 */
export async function getQMetryTestCaseReleaseFieldsByTicket(
  projectId: number,
  ticketKey: string,
): Promise<Map<string, ReleaseFields>> {
  const found = await searchQMetryTestCases(
    projectId,
    { requirementJQL: `key = '${ticketKey}'` },
    "fixVersions,sprint",
  );
  return new Map(found.map((testCase) => [testCase.key.toUpperCase(), parseQMetryReleaseFields(testCase)]));
}

/**
 * Test cases whose option-type custom field holds one option — the one way to read such a field
 * in bulk: the search refuses `customFields` in `fields` (400) and the version GET leaves custom
 * fields out, but the search *filters* by them. The value goes as the option id, as a string;
 * an array is refused with 400. Checked against a project's "Automated" field: the counts of its four
 * values added up to the project's total number of cases.
 */
export function searchQMetryTestCasesByOption(
  projectId: number,
  fieldId: string,
  optionId: number,
  filter: Record<string, unknown> = {},
  fields = "summary,priority,status,folders",
): Promise<QMetryFoundTestCase[]> {
  return searchQMetryTestCases(projectId, { ...filter, customFields: [{ id: fieldId, value: String(optionId) }] }, fields);
}

/** Test cases linked to one Jira ticket. */
export function searchQMetryTestCasesByTicket(
  projectId: number,
  ticketKey: string,
): Promise<QMetryFoundTestCase[]> {
  return searchQMetryTestCases(projectId, { requirementJQL: `key = '${ticketKey}'` });
}

/** Latest version of each test case key, found with the search's `key` filter (one exact match per key). */
export async function resolveQMetryTestCaseKeys(
  projectId: number,
  keys: string[],
): Promise<{ found: { key: string; id: string; versionNo: number; summary: string }[]; missing: string[] }> {
  const found: { key: string; id: string; versionNo: number; summary: string }[] = [];
  const missing: string[] = [];

  for (const key of keys) {
    const match = (await searchQMetryTestCases(projectId, { key }, "summary")).find(
      (testCase) => testCase.key.toUpperCase() === key.toUpperCase(),
    );
    if (match?.version?.versionNo) {
      found.push({ key: match.key, id: match.id, versionNo: match.version.versionNo, summary: match.summary ?? "" });
    } else {
      missing.push(key);
    }
  }

  return { found, missing };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-05" or "2026-10-05T09:00" -> "05/Oct/2026 09:00", the only format the API accepts. */
export function toQMetryDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?$/.exec(value);
  if (!match) throw new Error(`Date "${value}" must look like 2026-10-05 or 2026-10-05T09:00`);
  const [, year, month, day, hour = "00", minute = "00"] = match;
  return `${day}/${MONTHS[Number(month) - 1]}/${year} ${hour}:${minute}`;
}

export interface CreateQMetryTestCycleInput {
  projectId: number;
  summary: string;
  description?: string;
  /** Priority id from the project's profile — the same project-wide list the test cases use. */
  priority?: number;
  /** dd/MMM/yyyy HH:mm, the only format the API accepts. */
  plannedStartDate?: string;
  plannedEndDate?: string;
  folderId?: number;
  /**
   * The Jira fix version ids and sprint id carried over from the ticket (src/releaseFields.ts).
   * Left out when the ticket does not carry them: QMetry keeps whatever is already there, so an
   * absent field never clears a value somebody set by hand.
   */
  fixVersions?: number[];
  sprint?: number;
}

/**
 * Creates an empty test cycle. Its test cases are linked by a separate call, so a failure there
 * leaves an identifiable cycle behind instead of an unknown state.
 *
 * The 201 response has no documented schema; the id and key are read defensively.
 */
export async function createQMetryTestCycle(
  input: CreateQMetryTestCycleInput,
): Promise<{ id: string; key: string }> {
  const body = await requestJson<{ id?: string; key?: string; data?: { id?: string; key?: string } }>(
    qmetryUrl("/testcycles"),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({
        ...input,
        assignee: qmetryConfig.defaultAccountId,
        reporter: qmetryConfig.defaultAccountId,
      }),
    },
    { label: "QMetry API (create test cycle)" },
  );
  const id = body.id ?? body.data?.id;
  const key = body.key ?? body.data?.key;
  if (!id || !key) {
    throw new Error(`QMetry created a test cycle but returned no id/key: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return { id: String(id), key: String(key) };
}

export async function linkTestCasesToQMetryCycle(
  cycleId: string,
  testCases: { id: string; versionNo: number }[],
): Promise<void> {
  await request(
    qmetryUrl(`/testcycles/${cycleId}/testcases`),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({ testCases: testCases.map(({ id, versionNo }) => ({ id, versionNo })) }),
    },
    { label: "QMetry API (link test cases to cycle)" },
  );
}

/**
 * Removes test cases from a cycle. The cases themselves are untouched — only their place in the
 * cycle goes, and linking them back restores it.
 *
 * The cases are named by id and version, exactly like the link call. The documented `filter`
 * alternative does **not** work here: `{filter: {key: "PROJ-TC-1,PROJ-TC-2"}}` answers 2xx and
 * removes nothing. `unlinkAll` is never sent.
 */
export async function unlinkTestCasesFromQMetryCycle(
  cycleId: string,
  testCases: { id: string; versionNo: number }[],
): Promise<void> {
  if (!testCases.length) throw new Error("No test cases to unlink.");
  await request(
    qmetryUrl(`/testcycles/${cycleId}/testcases`),
    {
      method: "DELETE",
      headers: qmetryHeaders(),
      body: JSON.stringify({
        unlinkAll: false,
        testCases: testCases.map(({ id, versionNo }) => ({ id, versionNo })),
      }),
    },
    { label: "QMetry API (unlink test cases from cycle)" },
  );
}

/** Keys of the test cases linked to a cycle — to verify a link call, which answers 200 "with warning" on partial success. */
export async function getQMetryCycleTestCaseKeys(cycleId: string): Promise<string[]> {
  const keys: string[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: { key: string }[] }>(
      qmetryUrl(`/testcycles/${cycleId}/testcases/search?startAt=${startAt}&maxResults=100`),
      { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: {} }) },
      { label: "QMetry API (test cycle test cases)", idempotent: true },
    );
    const batch = page.data ?? [];
    keys.push(...batch.map((item) => item.key.toUpperCase()));
    startAt += batch.length;
    if (!batch.length || keys.length >= page.total) return keys;
  }
}

export interface CreateQMetryTestPlanInput {
  projectId: number;
  summary: string;
  description?: string;
  folderId?: number;
  /**
   * The Jira fix version ids and sprint id carried over from the ticket (src/releaseFields.ts).
   * Left out when the ticket does not carry them: QMetry keeps whatever is already there, so an
   * absent field never clears a value somebody set by hand.
   */
  fixVersions?: number[];
  sprint?: number;
}

/**
 * Creates a test plan. A plan is a container for test *cycles*, not for test cases — QMetry has
 * no "add a test case to a plan" endpoint at all, and a plan's testcaseCount is the sum of the
 * counts of its cycles. So the order is always: cases -> cycle -> link the cycle to the plan.
 *
 * The 201 response has no documented schema; the id and key are read defensively.
 */
export async function createQMetryTestPlan(
  input: CreateQMetryTestPlanInput,
): Promise<{ id: string; key: string }> {
  const body = await requestJson<{ id?: string; key?: string; data?: { id?: string; key?: string } }>(
    qmetryUrl("/testplans"),
    {
      method: "POST",
      headers: qmetryHeaders(),
      body: JSON.stringify({ ...input, reporter: qmetryConfig.defaultAccountId }),
    },
    { label: "QMetry API (create test plan)" },
  );
  const id = body.id ?? body.data?.id;
  const key = body.key ?? body.data?.key;
  if (!id || !key) {
    throw new Error(`QMetry created a test plan but returned no id/key: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return { id: String(id), key: String(key) };
}

/**
 * Fills in a test plan's fix version(s) and sprint after it was created.
 *
 * Needed because a story's second run reuses the plan its first run created, and a plan made
 * before this existed carries nothing. `fieldsInRequest` is what keeps this from being a
 * whole-object update: it names the only two fields the call may touch, so the plan's folder,
 * status and priority are left alone. The API still requires `summary`, so the plan's current
 * one is sent back unchanged. Fix versions are **added**, never replaced — a value somebody set
 * by hand survives.
 *
 * Answers 204 with no body, and QMetry drops a field it does not like without saying so, so the
 * caller reads the plan back.
 */
export async function addQMetryTestPlanReleaseFields(
  planId: string,
  summary: string,
  fields: { fixVersions?: number[]; sprint?: number },
): Promise<void> {
  const fieldsInRequest = [
    ...(fields.fixVersions?.length ? ["FIX_VERSION"] : []),
    ...(fields.sprint !== undefined ? ["SPRINT"] : []),
  ];
  if (!fieldsInRequest.length) return;

  await request(
    qmetryUrl(`/testplans/${encodeURIComponent(planId)}`),
    {
      method: "PUT",
      headers: qmetryHeaders(),
      body: JSON.stringify({
        summary,
        fieldsInRequest,
        ...(fields.fixVersions?.length ? { fixVersions: { add: fields.fixVersions } } : {}),
        ...(fields.sprint !== undefined ? { sprint: fields.sprint } : {}),
      }),
    },
    { label: `QMetry API (test plan ${planId} fix version/sprint)` },
  );
}

export interface QMetryTestPlan {
  id: string;
  key: string;
  summary: string;
  /** Read so a caller that writes to the plan can prove its PUT changed nothing else. */
  description: string | null;
  folderName: string | null;
  status: string | null;
  releaseFields: ReleaseFields;
}

/** Reads a plan by key or id, so a typo fails before a cycle is attached to the wrong plan. */
export async function getQMetryTestPlan(
  idOrKey: string,
): Promise<QMetryTestPlan> {
  const body = await requestJson<{ data?: Record<string, unknown> }>(
    qmetryUrl(`/testplans/${encodeURIComponent(idOrKey)}?fields=key,summary,description,folder,status,fixVersions,sprint`),
    { headers: qmetryHeaders() },
    { label: `QMetry API (test plan ${idOrKey})`, idempotent: true },
  );
  const data = body.data ?? (body as Record<string, unknown>);
  if (!data?.["id"] || !data?.["key"]) throw new Error(`QMetry has no test plan "${idOrKey}"`);
  const lookup = (value: unknown) =>
    typeof value === "object" && value !== null ? String((value as { name?: unknown }).name ?? "") : null;
  return {
    id: String(data["id"]),
    key: String(data["key"]),
    summary: String(data["summary"] ?? ""),
    description: data["description"] == null ? null : String(data["description"]),
    folderName: lookup(data["folder"]),
    status: lookup(data["status"]),
    releaseFields: parseQMetryReleaseFields(data),
  };
}

export interface QMetryFoundTestPlan {
  id: string;
  key: string;
  summary: string;
}

/**
 * Paginated test plan search. The documented `summary` filter is a *contains* match, so the exact
 * summary is compared by the caller rather than trusted — a filter that answers 200 and matches the
 * wrong set is this API's recurring trap (`issueKeys` on cases, `requirementJQL` on cycles).
 */
export async function searchQMetryTestPlans(
  projectId: number,
  filter: Record<string, unknown>,
): Promise<QMetryFoundTestPlan[]> {
  const found: QMetryFoundTestPlan[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: { id: string; key: string; summary?: string }[] }>(
      qmetryUrl(`/testplans/search?startAt=${startAt}&maxResults=100&fields=key,summary`),
      {
        method: "POST",
        headers: qmetryHeaders(),
        body: JSON.stringify({ filter: { projectId, archived: false, ...filter } }),
      },
      { label: "QMetry API (search test plans)", idempotent: true },
    );
    const batch = page.data ?? [];
    found.push(...batch.map((plan) => ({ id: String(plan.id), key: plan.key, summary: String(plan.summary ?? "") })));
    startAt += batch.length;
    if (!batch.length || found.length >= page.total) return found;
  }
}

/**
 * The project's test plan with exactly this summary, so a repeat run of a story lands in the plan
 * the first run created instead of in a second plan with the same name. Null when there is none.
 */
export async function findQMetryTestPlanBySummary(
  projectId: number,
  summary: string,
): Promise<QMetryFoundTestPlan | null> {
  const wanted = summary.trim().toLowerCase();
  const matches = (await searchQMetryTestPlans(projectId, { summary: summary.trim() })).filter(
    (plan) => plan.summary.trim().toLowerCase() === wanted,
  );
  return matches[0] ?? null;
}

/** Links cycles to a plan. The filter takes the keys comma-separated, and answers 204 either way. */
export async function linkTestCyclesToQMetryPlan(planId: string, cycleKeys: string[]): Promise<void> {
  await request(
    qmetryUrl(`/testplans/${planId}/testcycles`),
    {
      method: "PUT",
      headers: qmetryHeaders(),
      body: JSON.stringify({ filter: { key: cycleKeys.join(",") } }),
    },
    { label: "QMetry API (link test cycles to plan)" },
  );
}

/** Keys of the cycles linked to a plan — to verify the link, which answers 204 even when it matched nothing. */
export async function getQMetryPlanCycleKeys(planId: string): Promise<string[]> {
  const keys: string[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: { key: string }[] }>(
      qmetryUrl(`/testplans/${planId}/testcycles?startAt=${startAt}&maxResults=100&fields=key,summary`),
      { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: {} }) },
      { label: "QMetry API (test plan cycles)", idempotent: true },
    );
    const batch = page.data ?? [];
    keys.push(...batch.map((item) => item.key.toUpperCase()));
    startAt += batch.length;
    if (!batch.length || keys.length >= page.total) return keys;
  }
}

/**
 * Links a cycle to Jira issues ("requirements"): the story and its QA execution sub-task.
 * Like the test case link this takes a JQL filter and answers 2xx even when the JQL matched
 * nothing — always read it back with getQMetryCycleRequirementKeys().
 */
export async function linkQMetryCycleToIssues(cycleId: string, issueKeys: string[]): Promise<void> {
  const jql = `key in (${issueKeys.map((key) => `'${key.toUpperCase()}'`).join(", ")})`;
  await request(
    qmetryUrl(`/testcycles/${cycleId}/requirements/link`),
    { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: { jql } }) },
    { label: "QMetry API (link cycle to issues)" },
  );
}

/** The Jira issues a cycle is linked to. */
export async function getQMetryCycleRequirementKeys(cycleId: string): Promise<string[]> {
  const keys: string[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{ total: number; data?: { key: string }[] }>(
      qmetryUrl(`/testcycles/${cycleId}/requirements?startAt=${startAt}&maxResults=100`),
      { headers: qmetryHeaders() },
      { label: "QMetry API (cycle requirements)", idempotent: true },
    );
    const batch = page.data ?? [];
    keys.push(...batch.map((item) => item.key.toUpperCase()));
    startAt += batch.length;
    if (!batch.length || keys.length >= page.total) return keys;
  }
}

export interface QMetryTestCycle {
  id: string;
  key: string;
  summary: string;
  description: string | null;
  folderName: string | null;
  status: string | null;
  /** Null when the cycle has none: QMetry answers `"priority": {}`, not an absent key. */
  priority: string | null;
  plannedStartDate: string | null;
  plannedEndDate: string | null;
  testcaseCount: number | null;
  defectCount: number | null;
  /** The fix version(s) and sprint the cycle carries — empty when it has none. */
  releaseFields: ReleaseFields;
}

/**
 * Reads a cycle by key or id. The response wraps the cycle in `data`, and a field name the API
 * does not know comes back as a warningMessage instead of failing the call.
 */
export async function getQMetryTestCycle(idOrKey: string): Promise<QMetryTestCycle> {
  const fields =
    "key,summary,description,folder,status,priority,plannedStartDate,plannedEndDate,testcaseCount,defectCount,fixVersions,sprint";
  const body = await requestJson<{ data?: Record<string, unknown> }>(
    qmetryUrl(`/testcycles/${encodeURIComponent(idOrKey)}?fields=${fields}`),
    { headers: qmetryHeaders() },
    { label: `QMetry API (test cycle ${idOrKey})`, idempotent: true },
  );
  const data = (body.data ?? body) as Record<string, any>;
  if (!data?.id || !data?.key) {
    throw new Error(`QMetry returned no test cycle for "${idOrKey}": ${JSON.stringify(body).slice(0, 300)}`);
  }
  return {
    id: String(data.id),
    key: String(data.key),
    summary: String(data.summary ?? ""),
    description: data.description ?? null,
    folderName: data.folder?.name ?? null,
    status: data.status?.name ?? null,
    priority: data.priority?.name ?? null,
    plannedStartDate: data.plannedStartDate ?? null,
    plannedEndDate: data.plannedEndDate ?? null,
    testcaseCount: typeof data.testcaseCount === "number" ? data.testcaseCount : null,
    defectCount: typeof data.defectCount === "number" ? data.defectCount : null,
    releaseFields: parseQMetryReleaseFields(data),
  };
}

/** QMetry's name for a test case nobody has executed yet — and what a missing result means. */
export const NOT_EXECUTED = "Not Executed";

export interface QMetryCycleExecution {
  key: string;
  summary: string;
  /** "Pass", "Fail", "Blocked", "Not Executed" — or whatever else the project configured. */
  result: string;
  /** The cycle's own id for this test case, needed to read the execution behind the result. */
  mapId: number;
  /** Atlassian account id of whoever recorded the result; null while the case is unexecuted. */
  executedById: string | null;
  /** As QMetry formats it: "05/Oct/2026 14:46". */
  executedOn: string | null;
}

/**
 * The execution result recorded for every test case of a cycle.
 *
 * The search gives the result but not who recorded it: `executionAssignee` is whoever the case was
 * assigned to (usually nobody), not the person who executed it. That only exists on the execution
 * itself, which is one call per test case — so the details are fetched separately and in parallel,
 * a few at a time, and a cycle nobody has executed costs nothing extra.
 */
export async function getQMetryCycleExecutions(cycleId: string): Promise<QMetryCycleExecution[]> {
  const executions: QMetryCycleExecution[] = [];

  for (let startAt = 0; ; ) {
    const page = await requestJson<{
      total: number;
      data?: {
        key: string;
        summary?: string;
        executionResult?: { name?: string } | null;
        testCycleTestCaseMapId?: number;
      }[];
    }>(
      qmetryUrl(
        `/testcycles/${cycleId}/testcases/search?startAt=${startAt}&maxResults=100&fields=key,summary,executionResult`,
      ),
      { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: {} }) },
      { label: "QMetry API (cycle executions)", idempotent: true },
    );
    const batch = page.data ?? [];
    executions.push(
      ...batch.map((item) => ({
        key: item.key.toUpperCase(),
        summary: item.summary ?? "",
        result: item.executionResult?.name?.trim() || NOT_EXECUTED,
        mapId: item.testCycleTestCaseMapId ?? 0,
        executedById: null as string | null,
        executedOn: null as string | null,
      })),
    );
    startAt += batch.length;
    if (!batch.length || executions.length >= page.total) break;
  }

  const executed = executions.filter((item) => item.result !== NOT_EXECUTED && item.mapId);
  const BATCH = 5;
  for (let index = 0; index < executed.length; index += BATCH) {
    await Promise.all(
      executed.slice(index, index + BATCH).map(async (execution) => {
        const details = await getQMetryTestCaseExecution(cycleId, execution.mapId);
        execution.executedById = details.executedById;
        execution.executedOn = details.executedOn;
      }),
    );
  }

  return executions;
}

/** The latest execution recorded for one test case of a cycle: who ran it and when. */
export async function getQMetryTestCaseExecution(
  cycleId: string,
  mapId: number,
): Promise<{ executedById: string | null; executedOn: string | null }> {
  const body = await requestJson<{
    executions?: { data?: { executed?: { executedBy?: string; executedOn?: string } }[] };
  }>(
    qmetryUrl(`/testcycles/${cycleId}/testcases/${mapId}/executions`),
    { headers: qmetryHeaders() },
    { label: "QMetry API (test case execution)", idempotent: true },
  );
  // The newest execution is the one the cycle shows; the list is ordered oldest-first.
  const latest = (body.executions?.data ?? []).at(-1);
  return {
    executedById: latest?.executed?.executedBy ?? null,
    executedOn: latest?.executed?.executedOn ?? null,
  };
}

export interface QMetryExecutionCount {
  result: string;
  count: number;
}

/**
 * QMetry's own count per execution result for a cycle — the numbers its UI shows. Read beside the
 * per-execution rows rather than instead of them: the rows say *which* case ended how, and a
 * disagreement between the two is worth reporting rather than hiding.
 *
 * The `filter` key is required even when empty; without it the API answers
 * `400 Invalid filter request, filter can not be null`.
 */
export async function getQMetryCycleExecutionSummary(cycleId: string): Promise<QMetryExecutionCount[]> {
  const body = await requestJson<{ data?: { executionResult?: { name?: string }; count?: number }[] }>(
    qmetryUrl(`/testcycles/${cycleId}/testcases/summary`),
    { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: {} }) },
    { label: "QMetry API (cycle execution summary)", idempotent: true },
  );
  return (body.data ?? [])
    .filter((entry) => entry.executionResult?.name)
    .map((entry) => ({ result: String(entry.executionResult!.name), count: Number(entry.count ?? 0) }));
}

export interface QMetryCycleDefect {
  key: string;
  summary: string;
  status: string | null;
  priority: string | null;
  testCaseKey: string;
  executedOn: string | null;
}

/**
 * The defects linked while executing a cycle. The API answers with a row per execution, so the
 * same bug comes back once for every step it was linked to; a (bug, test case) pair is unique here.
 */
export async function getQMetryCycleDefects(cycleId: string): Promise<QMetryCycleDefect[]> {
  const rows: QMetryCycleDefect[] = [];
  const seen = new Set<string>();

  for (let startAt = 0; ; ) {
    const page = await requestJson<{
      total: number;
      data?: {
        defectIssueKey?: string;
        defectIssueSummary?: string;
        testCaseKey?: string;
        status?: { name?: string };
        priority?: { name?: string };
        executed?: { executedOn?: string };
      }[];
    }>(
      qmetryUrl(
        `/testcycles/${cycleId}/defects/search?startAt=${startAt}&maxResults=100&fields=executionResult,executedOn,executedBy`,
      ),
      { method: "POST", headers: qmetryHeaders(), body: JSON.stringify({ filter: {} }) },
      { label: "QMetry API (cycle defects)", idempotent: true },
    );
    const batch = page.data ?? [];
    for (const row of batch) {
      if (!row.defectIssueKey) continue;
      const pair = `${row.defectIssueKey}|${row.testCaseKey ?? ""}`;
      if (seen.has(pair)) continue;
      seen.add(pair);
      rows.push({
        key: row.defectIssueKey.toUpperCase(),
        summary: row.defectIssueSummary ?? "",
        status: row.status?.name ?? null,
        priority: row.priority?.name ?? null,
        testCaseKey: (row.testCaseKey ?? "").toUpperCase(),
        executedOn: row.executed?.executedOn ?? null,
      });
    }
    startAt += batch.length;
    if (!batch.length || startAt >= page.total) return rows;
  }
}

export interface QMetryTestCaseCycle {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  /** This test case's result in that cycle; null when it was never executed there. */
  executionResult: string | null;
}

/**
 * The test cycles a test case is in, with its result in each. A cycle cannot be found by ticket
 * in this API (issueKeys returns 0, requirementJQL is ignored), so a story's runs are found from
 * its test cases instead.
 */
export async function getQMetryTestCaseCycles(testCaseId: string): Promise<QMetryTestCaseCycle[]> {
  const cycles: QMetryTestCaseCycle[] = [];
  for (let startAt = 0; ; ) {
    const page = await requestJson<{
      total: number;
      data?: {
        id: string;
        key: string;
        summary?: string;
        status?: { name?: string };
        executionResult?: { name?: string } | null;
      }[];
    }>(
      qmetryUrl(`/testcases/${testCaseId}/testcycles?startAt=${startAt}&maxResults=50`),
      { headers: qmetryHeaders() },
      { label: "QMetry API (test case cycles)" },
    );
    const batch = page.data ?? [];
    for (const row of batch) {
      cycles.push({
        id: row.id,
        key: row.key,
        summary: row.summary ?? "",
        status: row.status?.name ?? null,
        executionResult: row.executionResult?.name ?? null,
      });
    }
    startAt += batch.length;
    if (!batch.length || startAt >= page.total) return cycles;
  }
}

export interface CycleRunSummary {
  total: number;
  /** Counts per result name, in QMetry's own vocabulary — the names are configured per project. */
  byResult: { name: string; count: number }[];
  executed: number;
  notExecuted: number;
  passed: number;
  failed: number;
  /** Neither Pass, Fail nor Not Executed: Blocked, and any result the project added. */
  other: number;
  /** True only when every test case of the cycle has a result. */
  complete: boolean;
  /** Failed cases with no defect linked in this cycle — an unfiled bug, or a result nobody documented. */
  failedWithoutDefect: string[];
  /**
   * Who recorded the results, by Atlassian account id, most cases first. Empty when nothing was
   * executed; the account ids are turned into names by the caller, which has Jira.
   */
  executedBy: { accountId: string; count: number }[];
  /** The first and last execution date QMetry recorded, as it formats them. */
  executedOn: { first: string; last: string } | null;
  /** The linked bugs, deduplicated, with the cases they came from. */
  defects: { key: string; summary: string; status: string | null; testCaseKeys: string[] }[];
}

/**
 * Turns a cycle's executions and defects into the numbers a run report states. Pure, so the
 * reporting is testable without QMetry — and so that "everything passed" can never be inferred
 * from a cycle whose cases were simply never executed.
 */
export function summariseCycleRun(
  executions: QMetryCycleExecution[],
  defects: QMetryCycleDefect[],
): CycleRunSummary {
  const counts = new Map<string, number>();
  for (const execution of executions) counts.set(execution.result, (counts.get(execution.result) ?? 0) + 1);

  const byResult = [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const countOf = (name: string) => counts.get(name) ?? 0;
  const passed = countOf("Pass");
  const failed = countOf("Fail");
  const notExecuted = countOf(NOT_EXECUTED);

  const casesWithDefect = new Set(defects.map((defect) => defect.testCaseKey));
  const byDefect = new Map<string, { key: string; summary: string; status: string | null; testCaseKeys: string[] }>();
  for (const defect of defects) {
    const entry = byDefect.get(defect.key) ?? {
      key: defect.key,
      summary: defect.summary,
      status: defect.status,
      testCaseKeys: [],
    };
    if (defect.testCaseKey && !entry.testCaseKeys.includes(defect.testCaseKey)) {
      entry.testCaseKeys.push(defect.testCaseKey);
    }
    byDefect.set(defect.key, entry);
  }

  return {
    total: executions.length,
    byResult,
    executed: executions.length - notExecuted,
    notExecuted,
    passed,
    failed,
    other: executions.length - passed - failed - notExecuted,
    complete: executions.length > 0 && notExecuted === 0,
    failedWithoutDefect: executions
      .filter((execution) => execution.result === "Fail" && !casesWithDefect.has(execution.key))
      .map((execution) => execution.key),
    defects: [...byDefect.values()].sort((a, b) => a.key.localeCompare(b.key)),
    executedBy: countExecutors(executions),
    executedOn: executionDateRange(executions),
  };
}

function countExecutors(executions: QMetryCycleExecution[]): { accountId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const execution of executions) {
    if (execution.executedById) counts.set(execution.executedById, (counts.get(execution.executedById) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([accountId, count]) => ({ accountId, count }))
    .sort((a, b) => b.count - a.count || a.accountId.localeCompare(b.accountId));
}

/** QMetry's dates are "05/Oct/2026 14:46" strings, so they are ordered by parsing, not by compare. */
function executionDateRange(executions: QMetryCycleExecution[]): { first: string; last: string } | null {
  const dated = executions
    .map((execution) => execution.executedOn)
    .filter((value): value is string => Boolean(value))
    .map((value) => ({ value, time: Date.parse(value.replace(/^(\d{2})\/(\w{3})\/(\d{4})/, "$2 $1, $3")) }))
    .filter((entry) => !Number.isNaN(entry.time))
    .sort((a, b) => a.time - b.time);

  if (!dated.length) return null;
  return { first: dated[0]!.value, last: dated.at(-1)!.value };
}

/**
 * Archives a test case (soft-delete). DELETE /testcases/{id} requires a separate
 * "Test Case Delete" permission that may not be granted — archive works as a practical substitute.
 *
 * IMPORTANT: never call this on your own initiative/proactively (e.g. as "cleanup" after
 * an error or a failed creation) — only when the user has explicitly asked to archive
 * these specific test cases. Archiving is a visible change in the real QMetry; the decision
 * to do it is always the user's.
 */
export async function archiveQMetryTestCase(
  projectId: number,
  testCaseId: string,
): Promise<void> {
  await request(
    qmetryUrl(`/testcases/${testCaseId}/archive?projectId=${projectId}`),
    { method: "PUT", headers: qmetryHeaders() },
    { label: "QMetry API (archive)" },
  );
}

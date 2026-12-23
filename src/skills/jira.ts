import fs from "node:fs/promises";
import path from "node:path";
import { loadJiraConfig, buildAtlassianAuthHeaders } from "../config.js";
import { adfToText, type AdfNode } from "../adf.js";
import { HttpError, request, requestJson } from "../http.js";
import { defaultProjectKey, describeProject, useProject } from "../projects.js";
import { qaSubtaskRole, type QaSubtaskRole } from "../qaSubtasks.js";
import type { ChangelogHistory } from "../requirementChanges.js";
import {
  EMPTY_RELEASE_FIELDS,
  parseFixVersions,
  pickSprint,
  type ReleaseFields,
} from "../releaseFields.js";

function jiraHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...buildAtlassianAuthHeaders(loadJiraConfig()),
    Accept: "application/json",
    ...extra,
  };
}

/**
 * Fetches the raw issue JSON from the Jira Cloud REST API (v3, rich text as ADF), from the
 * site this process is pointed at — callers select it with useProject().
 */
export async function fetchJiraIssueRaw(issueKey: string): Promise<unknown> {
  const config = loadJiraConfig();
  return requestJson<unknown>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
    { headers: jiraHeaders() },
    { label: `Jira API (issue ${issueKey})` },
  );
}

/**
 * Every edit of the issue, oldest first, as Jira records it: who, when, and each field's text
 * before and after. Paged, because the endpoint returns a hundred at a time and a story that was
 * written in Jira easily has more.
 */
export async function getJiraChangelog(issueKey: string): Promise<ChangelogHistory[]> {
  const config = loadJiraConfig();
  const histories: ChangelogHistory[] = [];
  for (let startAt = 0; ; ) {
    const page = await requestJson<{
      isLast?: boolean;
      total?: number;
      values?: {
        created: string;
        author?: { displayName?: string };
        items?: { fieldId?: string; fromString?: string | null; toString?: string | null }[];
      }[];
    }>(
      `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`,
      { headers: jiraHeaders() },
      { label: `Jira API (issue ${issueKey} changelog)`, idempotent: true },
    );
    const batch = page.values ?? [];
    for (const history of batch) {
      histories.push({
        created: history.created,
        // Only the display name — never the author's email address.
        author: history.author?.displayName ?? null,
        items: (history.items ?? []).map((item) => ({
          fieldId: item.fieldId ?? null,
          from: item.fromString ?? null,
          to: item.toString ?? null,
        })),
      });
    }
    startAt += batch.length;
    if (!batch.length || page.isLast || (page.total !== undefined && startAt >= page.total)) return histories;
  }
}

interface JiraApiAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string;
}

interface JiraApiComment {
  author?: { displayName?: string };
  created: string;
  body: AdfNode | null;
}

interface JiraApiStatus {
  name: string;
  // Jira's grouping of every workflow status: "new" (To Do), "indeterminate" (In Progress), "done".
  statusCategory?: { key: string };
}

interface JiraApiIssue {
  key: string;
  fields: {
    summary: string;
    description: AdfNode | null;
    status: JiraApiStatus;
    issuetype: { name: string; subtask?: boolean; hierarchyLevel?: number };
    priority: { name: string } | null;
    labels: string[];
    parent?: { key: string; fields: { summary: string } };
    subtasks?: { key: string; fields: { summary: string; status: JiraApiStatus } }[];
    fixVersions?: unknown;
    attachment?: JiraApiAttachment[];
    comment?: { comments: JiraApiComment[]; total: number };
    // Custom fields (Acceptance Criteria, Release Notes, MVP Priority) have a different id on
    // every site; the project's profile says which ones to read.
    [customField: `customfield_${string}`]: unknown;
  };
}

/**
 * A custom field's value as text, whatever its type on this site: rich text (ADF), plain text,
 * a select (`{value}`) or a multi-select. Empty when the field is unset or not configured.
 */
function customFieldText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(customFieldText).filter(Boolean).join(", ");
  if (typeof value === "object") {
    const record = value as { type?: string; value?: unknown; name?: unknown };
    if (record.type === "doc") return adfToText(value as AdfNode).trim();
    if (typeof record.value === "string") return record.value;
    if (typeof record.name === "string") return record.name;
  }
  return String(value);
}

export interface JiraIssueAttachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  created: string;
}

export interface JiraIssueComment {
  author: string;
  created: string;
  text: string;
}

/** How many of the most recent comments are returned. Older ones are counted, not shown. */
const MAX_COMMENTS = 20;

export interface JiraIssueSummary {
  key: string;
  summary: string;
  description: string;
  acceptanceCriteria: string;
  releaseNotes: string;
  status: string;
  /**
   * Jira's category of that status — "new", "indeterminate" or "done" — the same in every
   * workflow, unlike the status names; null when Jira sends none.
   */
  statusCategory: string | null;
  issueType: string;
  /**
   * Jira's level of that issue type: -1 for a sub-task, 0 for a story, task or bug, 1 for an epic
   * and above it. The type names differ per project ("Sub-task", "Subtask"), the level does not.
   * Null when Jira sends neither the level nor the sub-task flag.
   */
  issueTypeLevel: number | null;
  priority: string | null;
  mvpPriority: string | null;
  labels: string[];
  /**
   * The release the ticket is scheduled for and the sprint it is in — carried onto the QMetry
   * test cases, cycle and plan designed from it (see src/releaseFields.ts). Empty when the
   * ticket does not carry them, which on this project is common and is reported rather than
   * filled in.
   */
  releaseFields: ReleaseFields;
  parent: { key: string; summary: string } | null;
  /**
   * Needed to find the QA sub-task ("[QA] Design Test Cases…") for reporting test cases.
   * `qaRole` says which QA sub-task it is by the project's convention — null for any other
   * sub-task, and for every sub-task of a project that has no such convention.
   */
  subtasks: {
    key: string;
    summary: string;
    status: string;
    statusCategory: string | null;
    qaRole: QaSubtaskRole | null;
  }[];
  /**
   * Files attached to the issue. Images embedded in the description/AC appear in the text as
   * `[image: <filename>]` with the same filename — their content is not visible as text and can
   * be downloaded on request with `jira:attachment`.
   */
  attachments: JiraIssueAttachment[];
  /**
   * The most recent comments, oldest first. Clarifications and decisions are often made here
   * rather than edited into the description, so a review that ignores them raises questions
   * that were already answered — or misses an answer that changed the requirement.
   */
  comments: JiraIssueComment[];
  commentsTotal: number;
  /**
   * What is configured for the ticket's project — whether it has QMetry, an API catalogue,
   * Confluence spaces, and which Jira fields it lacks — so a skill skips what does not apply
   * instead of reaching for another project's tools.
   */
  project: ReturnType<typeof describeProject>;
}

/**
 * The ticket's fix version(s) and sprint. `fixVersions` is a standard Jira field; the sprint is a
 * greenhopper custom field whose id differs per site, so it comes from the project's profile —
 * a project without it simply has no sprint, rather than reading someone else's field.
 */
function readReleaseFields(
  fields: Record<string, unknown>,
  sprintFieldId: string | null,
): ReleaseFields {
  return {
    fixVersions: parseFixVersions(fields["fixVersions"]),
    sprint: sprintFieldId ? pickSprint(fields[sprintFieldId]) : null,
  };
}

/**
 * Just the release fields of an issue, without pulling the whole ticket.
 *
 * This is what `qmetry:create` and `qmetry:create-cycle` call: they already know which story
 * they are working from and need two values off it, so asking Jira for the description, every
 * comment and every attachment would be a waste on every run.
 */
export async function getJiraIssueReleaseFields(issueKey: string): Promise<ReleaseFields> {
  const project = useProject(issueKey);
  const sprintFieldId = project.jira.fields.sprint;
  const config = loadJiraConfig();
  const wanted = ["fixVersions", ...(sprintFieldId ? [sprintFieldId] : [])].join(",");

  const issue = await requestJson<{ fields?: Record<string, unknown> }>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=${wanted}`,
    { headers: jiraHeaders() },
    { label: `Jira API (issue ${issueKey} release fields)`, idempotent: true },
  );

  return issue.fields ? readReleaseFields(issue.fields, sprintFieldId) : EMPTY_RELEASE_FIELDS;
}

/** Fetches the issue and returns only the fields needed for QA analysis, as plain text. */
export async function getJiraIssue(issueKey: string): Promise<JiraIssueSummary> {
  const project = useProject(issueKey);
  const raw = (await fetchJiraIssueRaw(issueKey)) as JiraApiIssue;
  const fields = raw.fields;
  const allComments = fields.comment?.comments ?? [];
  const custom = (id: string | null) => (id ? customFieldText(fields[id as `customfield_${string}`]) : "");

  return {
    key: raw.key,
    summary: fields.summary,
    description: adfToText(fields.description).trim(),
    acceptanceCriteria: custom(project.jira.fields.acceptanceCriteria),
    releaseNotes: custom(project.jira.fields.releaseNotes),
    status: fields.status.name,
    statusCategory: fields.status.statusCategory?.key ?? null,
    issueType: fields.issuetype.name,
    issueTypeLevel: fields.issuetype.hierarchyLevel ?? (fields.issuetype.subtask === true ? -1 : null),
    priority: fields.priority?.name ?? null,
    mvpPriority: custom(project.jira.fields.mvpPriority) || null,
    labels: fields.labels,
    releaseFields: readReleaseFields(fields, project.jira.fields.sprint),
    parent: fields.parent
      ? { key: fields.parent.key, summary: fields.parent.fields.summary }
      : null,
    subtasks: (fields.subtasks ?? []).map((subtask) => ({
      key: subtask.key,
      summary: subtask.fields.summary,
      status: subtask.fields.status.name,
      statusCategory: subtask.fields.status.statusCategory?.key ?? null,
      qaRole: project.qaSubtasks ? qaSubtaskRole(subtask.fields.summary, project.qaSubtasks.summaries) : null,
    })),
    attachments: (fields.attachment ?? []).map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      mimeType: attachment.mimeType,
      size: attachment.size,
      created: attachment.created,
    })),
    // Only the display name — never the author's email address.
    comments: allComments.slice(-MAX_COMMENTS).map((comment) => ({
      author: comment.author?.displayName ?? "(unknown)",
      created: comment.created,
      text: adfToText(comment.body).trim(),
    })),
    commentsTotal: fields.comment?.total ?? allComments.length,
    project: describeProject(project),
  };
}

/**
 * Downloads one attachment of an issue, chosen by filename or attachment id, and returns
 * the saved path. Used only on request: an attachment can be large, and it is the tester's
 * call whether a screenshot is worth opening.
 */
export async function downloadJiraAttachment(
  issueKey: string,
  filenameOrId: string,
  outDir: string,
): Promise<{ path: string; attachment: JiraIssueAttachment }> {
  const issue = await getJiraIssue(issueKey);
  const attachment =
    issue.attachments.find((item) => item.id === filenameOrId) ??
    issue.attachments.find((item) => item.filename === filenameOrId) ??
    issue.attachments.find((item) => item.filename.toLowerCase() === filenameOrId.toLowerCase());

  if (!attachment) {
    const available = issue.attachments.map((item) => `${item.filename} (id ${item.id})`).join(", ");
    throw new Error(
      `${issueKey} has no attachment "${filenameOrId}". Attachments: ${available || "none"}`,
    );
  }

  const config = loadJiraConfig();
  // The content endpoint redirects to Atlassian's media service; fetch follows it.
  const response = await request(
    `${config.baseUrl}/rest/api/3/attachment/content/${attachment.id}`,
    { headers: jiraHeaders({ Accept: "*/*" }) },
    { label: `Jira API (attachment ${attachment.filename})`, timeoutMs: 120_000 },
  );

  await fs.mkdir(outDir, { recursive: true });
  // The filename comes from Jira; strip anything that could escape the output directory.
  const safeName = attachment.filename.replace(/[\\/:*?"<>|]+/g, "_");
  const target = path.join(outDir, `${attachment.id}-${safeName}`);
  await fs.writeFile(target, Buffer.from(await response.arrayBuffer()));

  return { path: target, attachment };
}

/** Uploads local files as attachments of an issue. */
export async function uploadJiraAttachments(issueKey: string, files: string[]): Promise<string[]> {
  useProject(issueKey);
  const config = loadJiraConfig();
  const form = new FormData();

  for (const file of files) {
    form.append("file", new Blob([await fs.readFile(file)]), path.basename(file));
  }

  const uploaded = await requestJson<{ filename: string }[]>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/attachments`,
    {
      method: "POST",
      // Jira requires this header on attachment uploads (XSRF protection).
      headers: jiraHeaders({ "X-Atlassian-Token": "no-check" }),
      body: form,
    },
    { label: `Jira API (attach to ${issueKey})`, timeoutMs: 120_000 },
  );

  return uploaded.map((item) => item.filename);
}

export interface CreateJiraIssueInput {
  projectKey: string;
  issueType: string;
  summary: string;
  description: AdfNode;
  /** Priority name, e.g. "High". The list of valid values is in the project's createmeta. */
  priorityName?: string;
  labels?: string[];
  /** The story this issue is a sub-task of. The issue type must be a sub-task type. */
  parentKey?: string;
  /** Atlassian account id to assign the issue to; left unassigned when absent. */
  assigneeAccountId?: string;
  /** Extra fields if the project requires its own (e.g. required customfield_*). */
  extraFields?: Record<string, unknown>;
}

/** Creates an issue (bug, task, sub-task) and returns its key. */
export async function createJiraIssue(
  input: CreateJiraIssueInput,
): Promise<{ key: string; id: string }> {
  useProject(input.projectKey);
  const config = loadJiraConfig();

  const fields: Record<string, unknown> = {
    project: { key: input.projectKey },
    issuetype: { name: input.issueType },
    summary: input.summary,
    description: { version: 1, type: "doc", content: input.description.content ?? [] },
    ...(input.priorityName ? { priority: { name: input.priorityName } } : {}),
    ...(input.labels?.length ? { labels: input.labels } : {}),
    ...(input.parentKey ? { parent: { key: input.parentKey } } : {}),
    ...(input.assigneeAccountId ? { assignee: { id: input.assigneeAccountId } } : {}),
    ...input.extraFields,
  };

  return requestJson<{ key: string; id: string }>(
    `${config.baseUrl}/rest/api/3/issue`,
    {
      method: "POST",
      headers: jiraHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ fields }),
    },
    { label: "Jira API (create issue)" },
  );
}

export interface JiraIssueState {
  status: string;
  /** "new", "indeterminate" or "done" — the same in every workflow, unlike the status name. */
  statusCategory: string | null;
  assigneeAccountId: string | null;
  assigneeName: string | null;
}

/** The issue's current status and assignee — what decides whether a move is needed at all. */
export async function getJiraIssueState(issueKey: string): Promise<JiraIssueState> {
  useProject(issueKey);
  const config = loadJiraConfig();
  const issue = await requestJson<{
    fields?: {
      status?: { name?: string; statusCategory?: { key?: string } };
      assignee?: { accountId?: string; displayName?: string } | null;
    };
  }>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=status,assignee`,
    { headers: jiraHeaders() },
    { label: `Jira API (issue ${issueKey} state)` },
  );

  return {
    status: issue.fields?.status?.name ?? "",
    statusCategory: issue.fields?.status?.statusCategory?.key ?? null,
    assigneeAccountId: issue.fields?.assignee?.accountId ?? null,
    assigneeName: issue.fields?.assignee?.displayName ?? null,
  };
}

/** Assigns the issue. Jira takes `null` as "unassigned", which this never sends. */
export async function assignJiraIssue(issueKey: string, accountId: string): Promise<void> {
  useProject(issueKey);
  const config = loadJiraConfig();
  await request(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/assignee`,
    {
      method: "PUT",
      headers: jiraHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ accountId }),
    },
    { label: `Jira API (assign ${issueKey})` },
  );
}

export interface JiraTransition {
  id: string;
  /** The transition's own name ("Start Progress"), which is not the status it leads to. */
  name: string;
  toStatus: string;
}

/**
 * The transitions available to this user on this issue right now. A workflow names transitions
 * and statuses separately ("Start Progress" → "In Progress"), so a status is only reachable
 * through the transition that targets it — and which transitions exist depends on the issue's
 * current status, not only on the project.
 */
export async function getJiraTransitions(issueKey: string): Promise<JiraTransition[]> {
  useProject(issueKey);
  const config = loadJiraConfig();
  const response = await requestJson<{
    transitions?: { id?: string; name?: string; to?: { name?: string } }[];
  }>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
    { headers: jiraHeaders() },
    { label: `Jira API (transitions of ${issueKey})` },
  );

  return (response.transitions ?? [])
    .filter((transition) => transition.id)
    .map((transition) => ({
      id: transition.id!,
      name: transition.name ?? "",
      toStatus: transition.to?.name ?? "",
    }));
}

/**
 * Moves the issue to a status **by the status' name**, not by a transition name — the names of
 * transitions are a workflow's private business and differ per project, while the status is what
 * the team reads on the board.
 *
 * Returns what actually happened, so a caller can report it honestly: an issue already in that
 * status is left alone rather than counted as a move. A status with no transition leading to it
 * is an error naming the ones that do, because Jira answers 400 with nothing a reader can act on.
 */
export async function transitionJiraIssue(
  issueKey: string,
  statusName: string,
): Promise<"moved" | "already there"> {
  const current = await getJiraIssueState(issueKey);
  if (current.status.toLowerCase() === statusName.trim().toLowerCase()) return "already there";

  const transitions = await getJiraTransitions(issueKey);
  const match = transitions.find(
    (transition) => transition.toStatus.toLowerCase() === statusName.trim().toLowerCase(),
  );
  if (!match) {
    const reachable = transitions.map((transition) => `"${transition.toStatus}"`).join(", ");
    throw new Error(
      `${issueKey} cannot be moved to "${statusName}" from "${current.status}". ` +
        (reachable ? `From here it can go to: ${reachable}.` : "It has no available transitions."),
    );
  }

  const config = loadJiraConfig();
  await request(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
    {
      method: "POST",
      headers: jiraHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ transition: { id: match.id } }),
    },
    { label: `Jira API (transition ${issueKey} to ${statusName})` },
  );
  return "moved";
}

/** The issue's rich-text fields this code knows how to append to. */
export type JiraAdfField = "description" | "acceptanceCriteria" | "releaseNotes";

/**
 * Appends nodes to the end of an ADF field of the issue, preserving the existing content. The
 * custom fields' ids come from the project's profile; a project without the field is refused.
 *
 * Jira's PUT overwrites the whole field, so the current value is read first — otherwise
 * appending would wipe out everything already in the issue. An empty field comes back as `null`
 * (not as an empty doc), so `content` has to be defaulted when the value is missing.
 */
export async function appendToJiraIssueAdfField(
  issueKey: string,
  field: JiraAdfField,
  nodes: AdfNode[],
): Promise<void> {
  const project = useProject(issueKey);
  const fieldId = field === "description" ? "description" : project.jira.fields[field];
  if (!fieldId) {
    throw new Error(`Project ${project.key} has no ${field} field configured in projects/${project.key}.json.`);
  }

  const config = loadJiraConfig();
  const raw = (await fetchJiraIssueRaw(issueKey)) as JiraApiIssue;
  const fields = raw.fields as unknown as Record<string, { content?: AdfNode[] } | string | null>;
  const existing = fields[fieldId];
  if (typeof existing === "string") {
    throw new Error(`${fieldId} on ${issueKey} is a plain-text field, not rich text — this code only appends to rich text.`);
  }

  const value = {
    version: 1,
    type: "doc",
    content: [...(existing?.content ?? []), ...nodes],
  };

  await request(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}`,
    {
      method: "PUT",
      headers: jiraHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ fields: { [fieldId]: value } }),
    },
    // Retrying this PUT is safe: it carries the complete new value, so a repeat sets the
    // same content again rather than appending a second time.
    { label: `Jira API (update ${issueKey})` },
  );
}

/** Appends nodes to the end of the issue's description, preserving the existing content. */
export async function appendToJiraIssueDescription(
  issueKey: string,
  nodes: AdfNode[],
): Promise<void> {
  await appendToJiraIssueAdfField(issueKey, "description", nodes);
}

/**
 * Adds a comment to an issue. Unlike the field writers this appends nothing and replaces nothing,
 * so it cannot lose existing content — but it is not idempotent: posting twice leaves two
 * comments. Callers check the issue's existing comments first (getJiraIssue returns the last 20).
 *
 * The POST is deliberately not marked idempotent, so a timed-out call is never retried into a
 * duplicate comment; it is reported as "may or may not have been applied" instead.
 */
export async function addJiraComment(
  issueKey: string,
  nodes: AdfNode[],
): Promise<{ id: string; url: string }> {
  const config = loadJiraConfig();
  const body = await requestJson<{ id?: string }>(
    `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`,
    {
      method: "POST",
      headers: jiraHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ body: { version: 1, type: "doc", content: nodes } }),
    },
    { label: `Jira API (comment on ${issueKey})` },
  );
  const id = body.id ? String(body.id) : "";
  return {
    id,
    url: `${config.baseUrl}/browse/${issueKey.toUpperCase()}${id ? `?focusedCommentId=${id}` : ""}`,
  };
}

/**
 * The display name of an Atlassian account — QMetry records who executed a test case as an account
 * id, which means nothing to a reader. Only the display name is returned: the account's email is
 * never surfaced, exactly as for comment authors.
 */
export async function getJiraUserDisplayName(accountId: string): Promise<string | null> {
  const config = loadJiraConfig();
  try {
    const user = await requestJson<{ displayName?: string }>(
      `${config.baseUrl}/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`,
      { headers: jiraHeaders() },
      { label: "Jira API (user)", idempotent: true },
    );
    return user.displayName ?? null;
  } catch {
    // A deactivated or deleted account answers 404 — the run is still reportable without the name.
    return null;
  }
}

export interface JiraSearchResult {
  key: string;
  summary: string;
  status: string;
  priority: string | null;
  issueType: string;
  created: string;
  url: string;
}

export interface JiraSearchResponse {
  results: JiraSearchResult[];
  /**
   * False means more matches exist beyond `results` (Jira's newer /search/jql endpoint
   * pages by token, not by offset, and no longer reports a total count) — narrow the
   * query rather than assuming these are all the matches.
   */
  isLast: boolean;
}

export interface JiraOpenSubtask {
  key: string;
  summary: string;
  status: string;
  statusCategory: string | null;
  parent: { key: string; summary: string; status: string; statusCategory: string | null } | null;
}

/**
 * The viewer's open sub-tasks of one type in a project, each with its parent story — the starting
 * point of "my QA work". `currentUser()` is the owner of the API token, so every tester gets their
 * own. `truncated` says more matched than one page holds.
 */
export async function searchMyOpenSubtasks(
  projectKey: string,
  issueType: string,
  maxResults = 100,
): Promise<{ subtasks: JiraOpenSubtask[]; truncated: boolean }> {
  const config = loadJiraConfig();
  const jql =
    `project = "${projectKey}" AND issuetype = "${issueType}" AND assignee = currentUser() ` +
    `AND statusCategory != Done ORDER BY updated DESC`;
  const raw = await requestJson<{
    isLast?: boolean;
    issues: {
      key: string;
      fields: {
        summary: string;
        status: JiraApiStatus;
        parent?: { key: string; fields: { summary: string; status: JiraApiStatus } };
      };
    }[];
  }>(
    `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
      `&maxResults=${maxResults}&fields=summary,status,parent`,
    { headers: jiraHeaders() },
    { label: "Jira API (my open sub-tasks)" },
  );
  return {
    truncated: raw.isLast === false,
    subtasks: raw.issues.map((issue) => ({
      key: issue.key,
      summary: issue.fields.summary,
      status: issue.fields.status.name,
      statusCategory: issue.fields.status.statusCategory?.key ?? null,
      parent: issue.fields.parent
        ? {
            key: issue.fields.parent.key,
            summary: issue.fields.parent.fields.summary,
            status: issue.fields.parent.fields.status.name,
            statusCategory: issue.fields.parent.fields.status.statusCategory?.key ?? null,
          }
        : null,
    })),
  };
}

/** An issue as a list of test cases needs it: the id other tools address it by, and what people read. */
export interface JiraIssueListed {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  statusCategory: string | null;
  priority: string | null;
}

/**
 * Every issue a JQL query matches, page after page (/search/jql pages by token). More than `limit`
 * is refused rather than cut short, because a list missing its end reads as complete.
 */
export async function searchAllJiraIssues(jql: string, label: string, limit = 2000): Promise<JiraIssueListed[]> {
  const config = loadJiraConfig();
  const issues: JiraIssueListed[] = [];
  let pageToken: string | undefined;
  do {
    const raw = await requestJson<{
      isLast?: boolean;
      nextPageToken?: string;
      issues?: { id: string; key: string; fields?: { summary?: string; status?: JiraApiStatus; priority?: { name?: string } | null } }[];
    }>(
      `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=100&fields=summary,status,priority` +
        (pageToken ? `&nextPageToken=${encodeURIComponent(pageToken)}` : ""),
      { headers: jiraHeaders() },
      { label },
    );
    for (const issue of raw.issues ?? []) {
      issues.push({
        id: String(issue.id),
        key: issue.key,
        summary: issue.fields?.summary ?? "",
        status: issue.fields?.status?.name ?? null,
        statusCategory: issue.fields?.status?.statusCategory?.key ?? null,
        priority: issue.fields?.priority?.name ?? null,
      });
    }
    if (issues.length > limit) throw new Error(`${label}: more than ${limit} issues match, too many to read here.`);
    pageToken = raw.isLast === false && raw.nextPageToken ? raw.nextPageToken : undefined;
  } while (pageToken);
  return issues;
}

/**
 * One issue by its id or key, on the site this process is pointed at, whatever its project — a bug
 * often lives in a project of its own. Null when Jira does not show it to this account.
 */
export async function getJiraIssueBrief(
  idOrKey: string,
): Promise<{ key: string; summary: string; status: string | null; statusCategory: string | null } | null> {
  const config = loadJiraConfig();
  try {
    const issue = await requestJson<{ key: string; fields?: { summary?: string; status?: JiraApiStatus } }>(
      `${config.baseUrl}/rest/api/3/issue/${encodeURIComponent(idOrKey)}?fields=summary,status`,
      { headers: jiraHeaders() },
      { label: `Jira API (issue ${idOrKey})` },
    );
    return {
      key: issue.key,
      summary: issue.fields?.summary ?? "",
      status: issue.fields?.status?.name ?? null,
      statusCategory: issue.fields?.status?.statusCategory?.key ?? null,
    };
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

/** Runs a JQL query against /rest/api/3/search/jql and maps the common fields. */
export async function searchJiraByJql(jql: string, maxResults = 15): Promise<JiraSearchResponse> {
  const config = loadJiraConfig();
  const url =
    `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}` +
    `&maxResults=${maxResults}&fields=summary,status,priority,issuetype,created`;

  const raw = await requestJson<{
    isLast: boolean;
    issues: Array<{
      key: string;
      fields: {
        summary: string;
        status: { name: string };
        priority: { name: string } | null;
        issuetype: { name: string };
        created: string;
      };
    }>;
  }>(url, { headers: jiraHeaders() }, { label: "Jira API (search)" });

  return {
    isLast: raw.isLast,
    results: raw.issues.map((issue) => ({
      key: issue.key,
      summary: issue.fields.summary,
      status: issue.fields.status.name,
      priority: issue.fields.priority?.name ?? null,
      issueType: issue.fields.issuetype.name,
      created: issue.fields.created,
      url: `${config.baseUrl}/browse/${issue.key}`,
    })),
  };
}

/**
 * Searches issues by free text (Jira's `text ~` operator, which matches summary,
 * description and comments). Used to check for an existing bug before filing a new
 * one — `issueTypes` defaults to Bug for that reason, but any type can be searched.
 *
 * Uses `/rest/api/3/search/jql` — the older `/rest/api/3/search` was retired by
 * Atlassian (returns 410 Gone) and replaced with this token-paginated endpoint, which
 * has no `total` field, only `isLast`.
 */
export async function searchJiraIssues(
  query: string,
  options: { projectKey?: string; issueTypes?: string[]; maxResults?: number } = {},
): Promise<JiraSearchResponse> {
  const { projectKey = defaultProjectKey(), issueTypes = ["Bug"], maxResults = 15 } = options;
  useProject(projectKey);
  const escapedQuery = query.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const typeClause = issueTypes.length
    ? `issuetype in (${issueTypes.map((type) => `"${type}"`).join(", ")}) AND `
    : "";
  const jql = `project = "${projectKey}" AND ${typeClause}text ~ "${escapedQuery}" ORDER BY created DESC`;
  return searchJiraByJql(jql, maxResults);
}

/** A project on the active site — the starting point of project:init, which has no profile yet. */
export async function getJiraProject(projectKey: string): Promise<{ id: string; key: string; name: string }> {
  const config = loadJiraConfig();
  return requestJson<{ id: string; key: string; name: string }>(
    `${config.baseUrl}/rest/api/3/project/${encodeURIComponent(projectKey)}`,
    { headers: jiraHeaders() },
    { label: `Jira API (project ${projectKey})` },
  );
}

/** Every field on the active site, custom ones included, with its id and display name. */
export async function getJiraFields(): Promise<{ id: string; name: string; custom: boolean }[]> {
  const config = loadJiraConfig();
  return requestJson<{ id: string; name: string; custom: boolean }[]>(
    `${config.baseUrl}/rest/api/3/field`,
    { headers: jiraHeaders() },
    { label: "Jira API (fields)" },
  );
}

/**
 * How many of a project's most recently updated issues have each field filled — what tells
 * apart same-named custom fields on a shared site.
 */
export async function countFilledJiraFields(projectKey: string, fieldIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>(fieldIds.map((id) => [id, 0]));
  if (!fieldIds.length) return counts;

  const config = loadJiraConfig();
  const jql = `project = "${projectKey}" ORDER BY updated DESC`;
  const raw = await requestJson<{ issues: { fields: Record<string, unknown> }[] }>(
    `${config.baseUrl}/rest/api/3/search/jql?jql=${encodeURIComponent(jql)}&maxResults=50&fields=${fieldIds.join(",")}`,
    { headers: jiraHeaders() },
    { label: "Jira API (search)" },
  );
  for (const issue of raw.issues) {
    for (const id of fieldIds) {
      if (customFieldText(issue.fields[id])) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Direct children of an issue (the stories of an epic, the sub-tasks of a story), optionally
 * only those whose summary matches `match` — a release container can hold far more stories
 * than are worth reviewing together.
 */
export async function getJiraIssueChildren(
  issueKey: string,
  options: { match?: string; maxResults?: number } = {},
): Promise<JiraSearchResponse> {
  useProject(issueKey);
  const matchClause = options.match
    ? ` AND summary ~ "${options.match.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`
    : "";
  return searchJiraByJql(`parent = "${issueKey}"${matchClause} ORDER BY created ASC`, options.maxResults ?? 100);
}

/** Who the configured email and API token are — the first thing setup asks the site. */
export async function getJiraMyself(): Promise<{ accountId: string; displayName: string }> {
  const config = loadJiraConfig();
  return requestJson<{ accountId: string; displayName: string }>(
    `${config.baseUrl}/rest/api/3/myself`,
    { headers: jiraHeaders() },
    { label: "Jira API (myself)" },
  );
}

/**
 * Whether the site is Jira Cloud. Asked without credentials' help in reading the answer: Server and
 * Data Center answer this too, with another deploymentType, and everything here needs Cloud.
 */
export async function getJiraDeployment(): Promise<{ deploymentType: string | null; serverTitle: string | null }> {
  const config = loadJiraConfig();
  const info = await requestJson<{ deploymentType?: string; serverTitle?: string }>(
    `${config.baseUrl}/rest/api/3/serverInfo`,
    { headers: jiraHeaders() },
    { label: "Jira API (serverInfo)" },
  );
  return { deploymentType: info.deploymentType ?? null, serverTitle: info.serverTitle ?? null };
}

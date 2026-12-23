/**
 * How Jira and the test management tools last answered, from the agent commands this server ran — what the page's
 * header shows, so "why is nothing loading" has an answer on screen.
 *
 * Nothing is asked to find out: it is the outcome of the last real command for each service,
 * kept in memory. Only what says something about the service counts. A 404 is an answer (Jira is
 * up and says the issue is missing or hidden), so it is "ok"; 429 is the rate limit QMetry hits
 * when stories are opened in quick succession; 401/403 is a credential the agent's .env no longer
 * has; 5xx and timeouts are the service failing. A failure with no HTTP status — the agent refusing
 * an argument, say — is about the request, not the service, and changes nothing here.
 */

export type ServiceName = "jira" | "qmetry" | "xray";

export interface ServiceOutcome {
  state: "ok" | "limited" | "refused" | "failing";
  at: string;
  status: number | null;
  /** The agent's own first line, for a state other than ok. */
  message: string | null;
}

const outcomes = new Map<ServiceName, ServiceOutcome>();
// The tool the last cases:* or runs:* command named. A timeout names nothing, and is put on it.
let testManagementTool: ServiceName | null = null;

// By the command's namespace: jira:issue, qmetry:folders. cases:* and runs:* ask the project's test
// management tool, whichever it is: their JSON names it when they succeed, and a failure goes to
// the tool the last one named. Commands that are not one service's (qa:attention reads both,
// analysis:* reads local files) say nothing about either.
function serviceOf(command: string, stdout?: string): ServiceName | null {
  const namespace = command.split(":")[0];
  if (namespace === "jira" || namespace === "qmetry") return namespace;
  if (namespace !== "cases" && namespace !== "runs") return null;
  if (stdout === undefined) return testManagementTool;
  try {
    const tool = (JSON.parse(stdout) as { tool?: unknown }).tool;
    return tool === "qmetry" || tool === "xray" ? (testManagementTool = tool) : null;
  } catch {
    return null;
  }
}

// A failed request names its service first ("Xray API (tests) returned 401 …"), which is better
// evidence than the namespace: a qmetry:* or cases:* command asks Jira as well.
function serviceNamed(message: string): ServiceName | null {
  if (/^Jira\b/.test(message)) return "jira";
  if (/^QMetry\b/.test(message)) return "qmetry";
  return /^Xray\b/.test(message) ? "xray" : null;
}

export function recordSuccess(command: string, stdout?: string): void {
  const service = serviceOf(command, stdout);
  if (service) outcomes.set(service, { state: "ok", at: new Date().toISOString(), status: null, message: null });
}

export function recordFailure(command: string, status: number | null, message: string): void {
  const service = serviceNamed(message) ?? serviceOf(command);
  if (!service) return;
  const timedOut = /did not finish within/.test(message);
  const state =
    status === 404 ? "ok"
    : status === 429 ? "limited"
    : status === 401 || status === 403 ? "refused"
    : (status !== null && status >= 500) || timedOut ? "failing"
    : null;
  if (state) outcomes.set(service, { state, at: new Date().toISOString(), status, message: state === "ok" ? null : message });
}

export function servicesHealth(): Record<ServiceName, ServiceOutcome | null> {
  return { jira: outcomes.get("jira") ?? null, qmetry: outcomes.get("qmetry") ?? null, xray: outcomes.get("xray") ?? null };
}

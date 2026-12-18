import { HttpError } from "../http.js";
import { projectKeyOf } from "../projects.js";
import { explainCheckFailure, type CheckedService } from "../setup.js";
import { getFigmaMe } from "../skills/figma.js";
import { getJiraDeployment, getJiraMyself, getJiraProject } from "../skills/jira.js";
import { getQMetryPriorities } from "../skills/qmetry.js";

/**
 * Read-only: asks one service whether the credentials in the environment work, and prints the
 * answer as JSON — `{"ok": true, …who you are…}` or `{"ok": false, "problem": "<what to do>"}`.
 * A failed check is an answer, not an error, so it exits 0; only a wrong call exits 1.
 *
 *   qa-compass setup:check jira                    who the email and token are, and that the site is Jira Cloud
 *   qa-compass setup:check qmetry --project PROJ   that QMetry answers for that project with the API key
 *   qa-compass setup:check figma                   who the Figma token belongs to
 *
 * The console runs it with the values a person has just typed in the environment of this one
 * process, before anything is written to their .env: a token that does not work is never saved.
 */

const USAGE = "Usage: qa-compass setup:check jira | qmetry --project <KEY> | figma";

async function check(service: CheckedService, args: string[]): Promise<Record<string, unknown>> {
  if (service === "jira") {
    const me = await getJiraMyself();
    const deployment = await getJiraDeployment();
    if (deployment.deploymentType && deployment.deploymentType !== "Cloud") {
      return {
        ok: false,
        problem: `This is Jira ${deployment.deploymentType}. QA Compass works with Jira Cloud only: it reads the v3 API and its rich-text format.`,
      };
    }
    return { ok: true, accountId: me.accountId, displayName: me.displayName, site: deployment.serverTitle };
  }
  if (service === "qmetry") {
    const index = args.indexOf("--project");
    const key = index >= 0 ? args[index + 1] : undefined;
    if (!key) throw new Error(USAGE);
    let project: { id: string; name: string };
    try {
      project = await getJiraProject(projectKeyOf(key));
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) {
        return { ok: false, problem: `Jira has no project ${key.toUpperCase()}, or this account cannot see it.` };
      }
      throw Object.assign(error as Error, { service: "jira" });
    }
    await getQMetryPriorities(Number(project.id));
    return { ok: true, projectId: Number(project.id), projectName: project.name };
  }
  const me = await getFigmaMe();
  return { ok: true, handle: me.handle };
}

async function main() {
  const [service, ...rest] = process.argv.slice(2);
  if (service !== "jira" && service !== "qmetry" && service !== "figma") {
    console.error(USAGE);
    process.exit(1);
  }
  try {
    console.log(JSON.stringify(await check(service, rest), null, 2));
  } catch (error) {
    if (error instanceof Error && error.message === USAGE) {
      console.error(USAGE);
      process.exit(1);
    }
    const asked = ((error as { service?: CheckedService }).service ?? service) as CheckedService;
    const status = error instanceof HttpError ? error.status : null;
    const message = error instanceof Error ? error.message : String(error);
    // A variable that is not set is a problem of the setup, said as the agent says it everywhere.
    const problem = /^Missing required environment variable/.test(message) ? message : explainCheckFailure(asked, status, message);
    console.log(JSON.stringify({ ok: false, status, problem }, null, 2));
  }
}

void main();

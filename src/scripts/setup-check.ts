import { HttpError } from "../http.js";
import { projectKeyOf } from "../projects.js";
import { explainCheckFailure, type CheckedService } from "../setup.js";
import { getFigmaMe } from "../skills/figma.js";
import { getJiraDeployment, getJiraMyself, getJiraProject } from "../skills/jira.js";
import { getQMetryPriorities } from "../skills/qmetry.js";
import { checkXrayKey } from "../skills/xray.js";
import { XRAY_REGIONS, type XrayRegion } from "../testManagement/xrayMapping.js";

/**
 * Read-only: asks one service whether the credentials in the environment work, and prints the
 * answer as JSON — `{"ok": true, …who you are…}` or `{"ok": false, "problem": "<what to do>"}`.
 * A failed check is an answer, not an error, so it exits 0; only a wrong call exits 1.
 *
 *   qa-compass setup:check jira                    who the email and token are, and that the site is Jira Cloud
 *   qa-compass setup:check qmetry --project PROJ   that QMetry answers for that project with the API key
 *   qa-compass setup:check xray --project PROJ --region global   that Jira has the project, and that
 *                                                  Xray accepts the API key in that region
 *   qa-compass setup:check figma                   who the Figma token belongs to
 *
 * The console runs it with the values a person has just typed in the environment of this one
 * process, before anything is written to their .env: a token that does not work is never saved.
 */

const USAGE = `Usage: qa-compass setup:check jira | qmetry --project <KEY> | xray --project <KEY> --region <${Object.keys(XRAY_REGIONS).join("|")}> | figma`;

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

/** The Jira project a tool is set up for; a project Jira does not show is the answer, not an error. */
async function jiraProject(key: string): Promise<{ id: string; name: string } | { ok: false; problem: string }> {
  try {
    return await getJiraProject(projectKeyOf(key));
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) {
      return { ok: false, problem: `Jira has no project ${key.toUpperCase()}, or this account cannot see it.` };
    }
    throw Object.assign(error as Error, { service: "jira" });
  }
}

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
    const key = option(args, "--project");
    if (!key) throw new Error(USAGE);
    const project = await jiraProject(key);
    if ("ok" in project) return project;
    await getQMetryPriorities(Number(project.id));
    return { ok: true, projectId: Number(project.id), projectName: project.name };
  }
  if (service === "xray") {
    const key = option(args, "--project");
    const region = option(args, "--region");
    if (!key || !region || !Object.hasOwn(XRAY_REGIONS, region)) throw new Error(USAGE);
    const project = await jiraProject(key);
    if ("ok" in project) return project;
    // Only the key is tried: whether Xray's answers are what QA Compass reads is tool:check's job.
    await checkXrayKey(region as XrayRegion);
    return { ok: true, projectId: Number(project.id), projectName: project.name };
  }
  const me = await getFigmaMe();
  return { ok: true, handle: me.handle };
}

async function main() {
  const [service, ...rest] = process.argv.slice(2);
  if (service !== "jira" && service !== "qmetry" && service !== "xray" && service !== "figma") {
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

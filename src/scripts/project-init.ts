import fs from "node:fs/promises";
import path from "node:path";
import { normalizeSiteUrl, useAtlassianSite } from "../config.js";
import { compassPaths } from "../home.js";
import { mapPriorities, mapQMetryFields, parseQMetryAppLink, pickJiraFields, JIRA_FIELD_NAMES } from "../projectDiscovery.js";
import {
  listProjects,
  PROJECTS_DIR,
  projectKeyOf,
  useDefaultSite,
  validateProjectProfile,
  type CsvProjectConfig,
  type ProjectProfile,
  type QMetryProjectConfig,
  type XrayProjectConfig,
} from "../projects.js";
import { XRAY_REGIONS, type XrayRegion } from "../testManagement/xrayMapping.js";
import { countFilledJiraFields, getJiraFields, getJiraProject } from "../skills/jira.js";
import { getQMetryPriorities, getQMetryTestCaseCustomFields } from "../skills/qmetry.js";

/**
 * Writes a draft profile, projects/<KEY>.json, for a Jira project — the step that lets every
 * command work on a project other than PROJ. Everything it can learn from the APIs it fills in:
 * the project's name, which custom fields hold Acceptance Criteria / Release Notes / MVP
 * Priority, the QMetry project with its custom fields, options and priorities. What it guessed
 * or could not find is listed for review, because a wrong id fails silently in QMetry.
 *
 * Reads only. The one thing it writes is the local file, and never over an existing one
 * without --force.
 */

const USAGE = `Usage:
  qa-compass project:init <PROJECT_KEY> [--site https://<site>.atlassian.net] [--qmetry-url "<any QMetry link from the project>" | --no-qmetry | --xray <region> | --csv] [--force]

  --site        the project's Atlassian site (default: JIRA_BASE_URL, else the default project's site).
                Every site needs <NAME>_JIRA_BASE_URL in .env; other <NAME>_ variables only where they differ
  --qmetry-url  a link copied from the project in QMetry: gives the app path for links to test cases,
                and the QMetry project id when it is not the Jira project id
  --no-qmetry   the project keeps no test cases in QMetry
  --xray        the project keeps its test cases in Xray Cloud (experimental): global, us, eu or au —
                the region of the Xray API key. QA Compass reads from Xray once qa-compass tool:check has passed
  --csv         the project keeps its test cases in another tool, read from its CSV exports: import them
                with qa-compass cases:import. Replacing a profile keeps how its exports were read
  --force       replace an existing projects/<KEY>.json
  --json        print only a JSON summary of what was written (for the console's setup page)`;

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) throw new Error(`${flag} needs a value`);
  return value;
}

/**
 * The csv block of the profile being replaced, if it has one. Read as it is: the profile written
 * afterwards is validated whole, so a broken block is refused there rather than half-kept here.
 */
async function csvBlockOf(target: string): Promise<CsvProjectConfig | null> {
  try {
    const existing = JSON.parse(await fs.readFile(target, "utf8")) as { csv?: unknown };
    return existing.csv && typeof existing.csv === "object" ? (existing.csv as CsvProjectConfig) : null;
  } catch {
    return null;
  }
}

async function discoverQMetry(
  projectId: number,
  appPath: string | null,
  notes: string[],
): Promise<QMetryProjectConfig | null> {
  try {
    const [definitions, priorities] = await Promise.all([
      getQMetryTestCaseCustomFields(projectId),
      getQMetryPriorities(projectId),
    ]);
    const fields = mapQMetryFields(definitions);
    const mapped = mapPriorities(priorities);
    notes.push(...fields.notes, ...mapped.notes);
    if (!appPath) notes.push("qmetry.appPath: unknown — pass --qmetry-url to get links to test cases in Jira reports");
    return { projectId, appPath, priorities: mapped.value, fields: fields.value };
  } catch (error) {
    notes.push(
      `qmetry: QMetry did not answer for project ${projectId} (${error instanceof Error ? error.message.split("\n")[0] : error}). ` +
        "Written as null. If the project does use QMetry, re-run with --qmetry-url and --force.",
    );
    return null;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const keyArg = args.find((arg, index) => !arg.startsWith("--") && !["--site", "--qmetry-url", "--xray"].includes(args[index - 1] ?? ""));
  if (!keyArg || args.includes("--help")) {
    console.error(USAGE);
    process.exit(1);
  }

  const json = args.includes("--json");
  const say = json ? () => {} : (line: string) => console.log(line);
  const key = projectKeyOf(keyArg);
  if (key !== keyArg.toUpperCase()) throw new Error(`Pass the project key ("${key}"), not a ticket key.`);
  const target = path.join(PROJECTS_DIR, `${key}.json`);
  const force = args.includes("--force");
  if (!force && (await fs.access(target).then(() => true, () => false))) {
    console.error(`${target} already exists. Edit it, or re-run with --force to replace it.`);
    process.exit(1);
  }

  const xrayRegion = argValue(args, "--xray");
  if (xrayRegion !== undefined && !Object.hasOwn(XRAY_REGIONS, xrayRegion)) {
    throw new Error(`--xray takes the region of the Xray API key: ${Object.keys(XRAY_REGIONS).join(", ")} (got "${xrayRegion}").`);
  }
  const tools = [xrayRegion !== undefined, args.includes("--csv"), args.includes("--qmetry-url") || args.includes("--no-qmetry")];
  if (tools.filter(Boolean).length > 1) {
    throw new Error("A project keeps its test cases in one tool: pass --xray, --csv, or --qmetry-url / --no-qmetry — one of them.");
  }

  const siteArg = argValue(args, "--site");
  // useDefaultSite falls back to the default project's site, and a first project has none to fall
  // back to: "run project:init first" would be the answer to the command that is doing just that.
  if (!siteArg && !process.env["JIRA_BASE_URL"]?.trim() && listProjects().length === 0) {
    throw new Error(`Name the Jira site: set JIRA_BASE_URL in ${compassPaths().env}, or pass --site https://<site>.atlassian.net.`);
  }
  if (siteArg) useAtlassianSite(siteArg);
  const site = siteArg ? normalizeSiteUrl(siteArg) : useDefaultSite();

  const notes: string[] = [];
  const project = await getJiraProject(key);
  say(`Jira: ${project.key} "${project.name}" on ${site} (project id ${project.id})`);

  const fields = await getJiraFields();
  const candidateIds = fields
    .filter((field) => Object.values(JIRA_FIELD_NAMES).flat().some((name) => name.toLowerCase() === field.name.trim().toLowerCase()))
    .map((field) => field.id)
    .filter((id) => id.startsWith("customfield_"));
  const jira = pickJiraFields(fields, await countFilledJiraFields(key, candidateIds));
  notes.push(...jira.notes);

  let qmetry: QMetryProjectConfig | null = null;
  let xray: XrayProjectConfig | null = null;
  let csv: CsvProjectConfig | null = null;
  if (args.includes("--csv")) {
    // Which column holds what was chosen by a person at an import; reading the project from Jira
    // again is no reason to forget it. A first profile guesses them all at its first import.
    csv = (await csvBlockOf(target)) ?? { tool: null, columns: {} };
    notes.push(
      `csv: the test cases are read from CSV exports — import them with qa-compass cases:import ${key} <cases.csv>, ` +
        "or Import CSV on the console's setup page. Until then, its stories show no test cases",
    );
  } else if (xrayRegion !== undefined) {
    // Xray's own defaults. Nothing is asked of Xray here: tool:check is what tries the key and these names.
    xray = { region: xrayRegion as XrayRegion, testIssueType: "Test", coverageLink: "is tested by" };
    const keySet = Boolean(process.env["XRAY_CLIENT_ID"]?.trim() && process.env["XRAY_CLIENT_SECRET"]?.trim());
    notes.push(
      `xray: testIssueType "Test" and coverageLink "is tested by" are Xray's defaults — edit them if your admin renamed either`,
      `xray: experimental. ${keySet ? "Run" : `Set XRAY_CLIENT_ID and XRAY_CLIENT_SECRET in ${compassPaths().env}, then run`} ` +
        `qa-compass tool:check ${key}: until it passes, QA Compass reads nothing from Xray`,
    );
  } else if (args.includes("--no-qmetry")) {
    notes.push("qmetry: null (--no-qmetry)");
  } else {
    const link = argValue(args, "--qmetry-url");
    const fromLink = link ? parseQMetryAppLink(link) : { appPath: null, projectId: null };
    // QMetry for Jira Cloud addresses a project by its Jira project id; a link overrides that.
    const qmetryProjectId = fromLink.projectId ?? Number(project.id);
    const appPath =
      fromLink.appPath ??
      listProjects().find((other) => normalizeSiteUrl(other.site) === site && other.qmetry?.appPath)?.qmetry?.appPath ??
      null;
    qmetry = await discoverQMetry(qmetryProjectId, appPath, notes);
    if (qmetry) say(`QMetry: project ${qmetryProjectId} answered`);
  }

  const profile: ProjectProfile = {
    version: 1,
    key,
    name: project.name,
    site,
    jira: { fields: jira.value },
    qmetry,
    ...(xray ? { xray } : {}),
    ...(csv ? { csv } : {}),
    confluenceSpaces: [],
  };
  notes.push(
    "confluenceSpaces: empty — add the space keys /confluence-search should narrow to",
  );

  const problems = validateProjectProfile(profile, key);
  if (problems.length) {
    console.error(`The discovered profile is not valid — nothing written:\n  - ${problems.join("\n  - ")}`);
    process.exit(1);
  }

  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  await fs.writeFile(target, `${JSON.stringify(profile, null, 2)}\n`, "utf8");

  if (json) {
    console.log(
      JSON.stringify(
        { written: target, key, name: profile.name, site, testManagement: qmetry ? "qmetry" : xray ? "xray" : csv ? "csv" : "none", notes },
        null,
        2,
      ),
    );
    return;
  }
  say(`\nWritten: ${target}`);
  say("\nReview it (a wrong id is silently ignored by QMetry):");
  notes.forEach((note) => say(`  - ${note}`));
  say(`\nThen check it with: qa-compass jira:issue ${key}-<a ticket number>`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

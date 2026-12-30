import { execFile } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { updateEnvFile } from "../../../src/envFile.ts";
import { setOutsideTheFile } from "../../../src/home.ts";
import { jiraTokenFor, QMETRY_REGIONS, siteFromLink } from "../../../src/setup.ts";
import { XRAY_REGIONS } from "../../../src/testManagement/xrayMapping.ts";
import { claudeProblem } from "./claudeRun.ts";
import { stageUpload, UploadInputError } from "./csvUpload.ts";
import { folders } from "./compassFolder.ts";
import { config } from "./config.ts";

const execFileAsync = promisify(execFile);

/**
 * Setting QA Compass up from the page: what is missing, and the forms that fill it in.
 *
 * Every value a person types is checked by the agent before it is kept — `setup:check` runs with
 * the typed values in its own environment only — so a token that does not work is never saved,
 * and the person learns that now rather than from the first story that fails to open. What passes
 * is written to their .env (src/envFile.ts keeps every other line of it) and into this server's
 * environment, which every agent command it starts inherits, so nothing needs a restart.
 *
 * Nothing secret goes back to the page: a token is reported as set or not set, never echoed.
 */

export const SETUP_COMMANDS = {
  "setup:status": "src/scripts/setup-status.ts",
  "setup:check": "src/scripts/setup-check.ts",
  // Writes one local file, the profile, and nothing anyone else sees.
  "project:init": "src/scripts/project-init.ts",
  // Reads the project's tool and writes one local file, the check's result: what switches an
  // experimental tool's reads on for this computer. Nothing is written to the tool.
  "tool:check": "src/scripts/tool-check.ts",
  // Reads CSV exports the page sent and writes two local files: the import and the profile's csv
  // block. Asks nothing of any service.
  "cases:import": "src/scripts/cases-import.ts",
} as const;
type SetupCommand = keyof typeof SETUP_COMMANDS;

export class SetupInputError extends Error {}
export class SetupCommandError extends Error {}

// Discovering a project reads its fields and QMetry's: slower than a lookup, far from a run.
const TIMEOUT_MS = 90_000;
// A check reads a story's runs too, which in QMetry costs a request per test case.
// An import of a large export is parsing, not waiting — a few seconds — but the files can be 50 MB.
const TIMEOUTS: Partial<Record<SetupCommand, number>> = { "tool:check": 5 * 60_000, "cases:import": 3 * 60_000 };

// Not through agent.ts: a check with a mistyped token must not paint Jira red in the header, which
// reports how Jira answers the values that are in use.
async function runSetup(command: SetupCommand, args: string[], env: Record<string, string> = {}): Promise<unknown> {
  const timeout = TIMEOUTS[command] ?? TIMEOUT_MS;
  try {
    const { stdout } = await execFileAsync(process.execPath, [config.tsxCli, join(config.agentPath, SETUP_COMMANDS[command]), ...args], {
      cwd: config.agentPath,
      timeout,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, ...env },
    });
    return JSON.parse(stdout) as unknown;
  } catch (error) {
    const failure = error as { killed?: boolean; stderr?: string };
    if (failure.killed) throw new SetupCommandError(`${command} did not finish within ${timeout / 1000} s`);
    const firstLine = failure.stderr?.split("\n").find((line) => line.trim())?.trim();
    throw new SetupCommandError(firstLine ?? `${command} failed without an error message`);
  }
}

/** Keeps values in the .env and in this server's environment, and names those the shell overrides. */
function keep(values: Record<string, string>): string[] {
  // A first save starts from the documented template, so the file a person later opens explains
  // every setting rather than holding one bare line.
  const template = join(config.agentPath, ".env.example");
  if (!existsSync(folders.env) && existsSync(template)) {
    mkdirSync(dirname(folders.env), { recursive: true });
    copyFileSync(template, folders.env);
  }
  updateEnvFile(folders.env, values);
  const overridden: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    // A variable from the shell wins over the file — in this server now and in the next one.
    if (setOutsideTheFile(name)) overridden.push(name);
    else process.env[name] = value;
  }
  return overridden;
}

function overriddenNote(names: string[]): string | null {
  if (!names.length) return null;
  return (
    `Saved, but ${names.join(", ")} ${names.length === 1 ? "is" : "are"} also set in your system environment, ` +
    "which wins over the file. Remove it there for the saved value to be used."
  );
}

const text = (value: unknown, max = 2048): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Where the native installer and the package managers put the Claude Code CLI. */
function claudeCandidates(): string[] {
  const home = homedir();
  const windows = process.platform === "win32";
  const candidates = windows
    ? [join(home, ".local", "bin", "claude.exe")]
    : [join(home, ".local", "bin", "claude"), join(home, ".claude", "local", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude"];
  return candidates.filter((path) => existsSync(path) && path !== config.claudePath);
}

export async function onboardingStatus(): Promise<unknown> {
  const status = (await runSetup("setup:status", [])) as Record<string, unknown>;
  const watched = ["JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN", "JIRA_ACCOUNT_ID", "QMETRY_API_KEY", "QMETRY_BASE_URL", "XRAY_CLIENT_ID", "XRAY_CLIENT_SECRET", "FIGMA_API_TOKEN", "PRODUCTION_HOSTS", "JIRA_PROJECT_KEY", "CLAUDE_PATH"];
  const problem = claudeProblem();
  return {
    ...status,
    claude: { path: config.claudePath, problem, found: problem ? claudeCandidates() : [] },
    setOutsideTheFile: watched.filter((name) => setOutsideTheFile(name)),
  };
}

interface CheckAnswer {
  ok: boolean;
  problem?: string;
  [key: string]: unknown;
}

export async function connectJira(body: Record<string, unknown>): Promise<{ displayName: string; note: string | null }> {
  const site = siteFromLink(text(body["site"]));
  if (!site) throw new SetupInputError("Give your Jira site's address, such as https://your-team.atlassian.net.");
  const email = text(body["email"], 320);
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new SetupInputError("Give the email address of your Atlassian account.");
  // An empty token field keeps the saved one — the page never has it to send back — but only for
  // the site it was saved with: a new address gets no token it was not given.
  const savedSite = process.env["JIRA_BASE_URL"];
  const token = jiraTokenFor(site, text(body["token"]), { site: savedSite, token: process.env["JIRA_API_TOKEN"] });
  if (!token) {
    throw new SetupInputError(
      process.env["JIRA_API_TOKEN"]?.trim() && savedSite?.trim()
        ? "Paste the API token again: a saved token is only sent to the site it was saved with."
        : "Paste an API token — create one at id.atlassian.com → Security → API tokens.",
    );
  }

  const answer = (await runSetup("setup:check", ["jira"], {
    JIRA_BASE_URL: site,
    JIRA_EMAIL: email,
    JIRA_API_TOKEN: token,
  })) as CheckAnswer;
  if (!answer.ok) throw new SetupInputError(answer.problem ?? "Jira did not accept these.");

  const overridden = keep({
    JIRA_BASE_URL: site,
    JIRA_EMAIL: email,
    JIRA_API_TOKEN: token,
    JIRA_ACCOUNT_ID: String(answer["accountId"]),
  });
  return { displayName: String(answer["displayName"]), note: overriddenNote(overridden) };
}

export async function connectFigma(body: Record<string, unknown>): Promise<{ handle: string; note: string | null }> {
  const token = text(body["token"]);
  if (!token) throw new SetupInputError("Paste a Figma personal access token.");
  const answer = (await runSetup("setup:check", ["figma"], { FIGMA_API_TOKEN: token })) as CheckAnswer;
  if (!answer.ok) throw new SetupInputError(answer.problem ?? "Figma did not accept this token.");
  return { handle: String(answer["handle"]), note: overriddenNote(keep({ FIGMA_API_TOKEN: token })) };
}

export async function addProject(body: Record<string, unknown>): Promise<unknown> {
  const key = text(body["key"], 20).toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(key)) throw new SetupInputError("A project key is letters and digits, such as PROJ.");
  const testManagement = body["testManagement"];
  if (testManagement !== "qmetry" && testManagement !== "xray" && testManagement !== "csv" && testManagement !== "none") {
    throw new SetupInputError("Choose where the project keeps its test cases.");
  }

  if (!process.env["JIRA_BASE_URL"]?.trim() || !process.env["JIRA_API_TOKEN"]?.trim()) {
    throw new SetupInputError("Connect your Jira site first: the project is read from it.");
  }
  const args = [key, "--json"];
  if (body["replace"] === true) args.push("--force");
  let note: string | null = null;

  if (testManagement === "none") {
    args.push("--no-qmetry");
  } else if (testManagement === "csv") {
    // Nothing to check: no service is asked. The exports are imported afterwards, from the list.
    args.push("--csv");
  } else if (testManagement === "xray") {
    // The region is picked from Xray's own list, never typed: the key goes to Xray's hosts only.
    const region = text(body["xrayRegion"], 20);
    if (!Object.hasOwn(XRAY_REGIONS, region)) throw new SetupInputError("Choose the region of your Xray API key.");
    // An empty field keeps the saved half. A client id and a secret are a pair, so a new id with the
    // old secret simply fails the check below, and nothing is saved.
    const clientId = text(body["clientId"]) || process.env["XRAY_CLIENT_ID"]?.trim() || "";
    const clientSecret = text(body["clientSecret"]) || process.env["XRAY_CLIENT_SECRET"]?.trim() || "";
    if (!clientId || !clientSecret) {
      throw new SetupInputError("Paste the Xray API key's client id and secret — in Jira: Apps → Xray → API Keys.");
    }
    const values = { XRAY_CLIENT_ID: clientId, XRAY_CLIENT_SECRET: clientSecret };
    const answer = (await runSetup("setup:check", ["xray", "--project", key, "--region", region], values)) as CheckAnswer;
    if (!answer.ok) throw new SetupInputError(answer.problem ?? "Xray did not accept this key.");
    note = overriddenNote(keep(values));
    args.push("--xray", region);
  } else {
    const region = body["region"];
    if (region !== "us" && region !== "au") throw new SetupInputError("Choose the QMetry region your Jira site uses.");
    const apiKey = text(body["apiKey"]) || process.env["QMETRY_API_KEY"]?.trim() || "";
    if (!apiKey) throw new SetupInputError("Paste the QMetry API key — in Jira: QMetry → Configuration → Open API.");
    const values = { QMETRY_BASE_URL: QMETRY_REGIONS[region], QMETRY_API_KEY: apiKey };
    const answer = (await runSetup("setup:check", ["qmetry", "--project", key], values)) as CheckAnswer;
    if (!answer.ok) throw new SetupInputError(answer.problem ?? "QMetry did not answer for this project.");
    note = overriddenNote(keep(values));
    const link = text(body["qmetryLink"]);
    if (link) args.push("--qmetry-url", link);
  }

  const result = (await runSetup("project:init", args)) as Record<string, unknown>;
  return { ...result, note };
}

/**
 * `tool:check` from the page: reads a story's test cases and runs through the project's tool and
 * keeps the outcome on this computer, which is what switches an experimental tool's reads on. With
 * a story it tries that one; without, the project's most recently updated stories. A failed check
 * is an answer (JSON with the details), not an error. `--shapes` stays in the terminal: it writes a
 * file at a path the person chooses, and the page has no business choosing paths.
 */
export async function checkTool(body: Record<string, unknown>): Promise<unknown> {
  const project = text(body["project"], 20).toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(project)) throw new SetupInputError("A project key is letters and digits, such as PROJ.");
  const args = [project];
  const story = text(body["story"], 40).toUpperCase();
  if (story) {
    if (!/^[A-Z][A-Z0-9]+-\d+$/.test(story) || !story.startsWith(`${project}-`)) {
      throw new SetupInputError(`${story} is not a story of ${project}.`);
    }
    args.push("--story", story);
  }
  return runSetup("tool:check", args);
}

/**
 * `cases:import` from the page: the CSV exports it sent, staged in a temp folder for the command and
 * deleted afterwards. A preview (`dryRun`, the default) writes nothing; an import keeps the data and
 * the columns. A file the agent cannot read, or a column it cannot find, comes back as an answer with
 * `ok: false`, the problem and every file's columns, so the page can offer them to choose from.
 */
export async function importCsv(body: Record<string, unknown>): Promise<unknown> {
  let staged;
  try {
    staged = stageUpload(body);
  } catch (error) {
    if (error instanceof UploadInputError) throw new SetupInputError(error.message);
    throw error;
  }
  try {
    return await runSetup("cases:import", staged.args);
  } finally {
    staged.cleanup();
  }
}

export function saveSettings(body: Record<string, unknown>): { note: string | null } {
  const values: Record<string, string> = {};
  if ("productionHosts" in body) {
    const hosts = text(body["productionHosts"])
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((host) => {
        // A pasted URL is reduced to its host, which is what the list holds.
        try {
          return new URL(/^[a-z]+:\/\//i.test(host) ? host : `https://${host}`).hostname.toLowerCase();
        } catch {
          throw new SetupInputError(`Not a host name: ${host}`);
        }
      });
    values["PRODUCTION_HOSTS"] = [...new Set(hosts)].join(",");
  }
  if ("defaultProject" in body) {
    const key = text(body["defaultProject"], 20).toUpperCase();
    if (key && !/^[A-Z][A-Z0-9]+$/.test(key)) throw new SetupInputError("A project key is letters and digits, such as PROJ.");
    values["JIRA_PROJECT_KEY"] = key;
  }
  if ("claudePath" in body) {
    const path = text(body["claudePath"]);
    if (!path || !existsSync(path)) throw new SetupInputError("There is no file at that path.");
    if (process.platform === "win32" && /\.(cmd|bat|ps1)$/i.test(path)) {
      throw new SetupInputError("Point it at claude.exe: a .cmd script cannot be started without a shell.");
    }
    values["CLAUDE_PATH"] = path;
    if (!setOutsideTheFile("CLAUDE_PATH")) config.claudePath = path;
  }
  if (!Object.keys(values).length) throw new SetupInputError("Nothing to save.");
  return { note: overriddenNote(keep(values)) };
}

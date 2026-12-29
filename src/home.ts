import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { config as loadDotenv } from "dotenv";

/**
 * Where a user's own QA Compass data lives: their credentials, their project profiles, their
 * saved analyses and bug drafts. Never inside the installed tool — an update replaces the tool,
 * and a stranger's tokens and reports must survive it and never end up in its git history.
 *
 * `QA_COMPASS_HOME` moves it (a second identity, a shared team folder for profiles, a test);
 * otherwise it is `~/.qa-compass` on every OS — one place the README can name, rather than three
 * per-OS conventions a user has to look up before they can find their own .env.
 *
 * Pure apart from reading the environment and the home directory, so every command, the console
 * and the UI suite resolve the same folder without importing each other.
 */

export interface CompassPaths {
  /** The folder itself. */
  home: string;
  /** Credentials and settings: Jira, QMetry, production hosts, the console's Claude CLI. */
  env: string;
  /** One profile per Jira project, `<KEY>.json`. */
  projects: string;
  /** Saved analyses: `<KEY>.md`, `<KEY>.testcases.json`, the rendered HTML and the index. */
  analyses: string;
  /** Bug reports being written, before they are filed. */
  bugDrafts: string;
  /** The last `tool:check` of each project, `<KEY>.json`: what its test management tool really does here. */
  checks: string;
  /** The last `cases:import` of each project, `<KEY>.json`: its test cases and runs as its CSV exports said. */
  imports: string;
  /** The console's access key: a browser without it is answered nothing (src/consoleKey.ts). */
  consoleKey: string;
  /** The page `qa-compass console` opens, which hands the key to the browser off the command line. */
  consoleOpen: string;
}

export const HOME_VARIABLE = "QA_COMPASS_HOME";

export function compassHome(
  env: Record<string, string | undefined> = process.env,
  homedir: () => string = os.homedir,
): string {
  const chosen = env[HOME_VARIABLE]?.trim();
  if (chosen) return path.resolve(expandTilde(chosen, homedir));
  return path.join(homedir(), ".qa-compass");
}

/** `~/x` → the home directory's x: a shell expands it, a value read from .env or a GUI does not. */
function expandTilde(value: string, homedir: () => string): string {
  if (value === "~") return homedir();
  if (value.startsWith("~/") || value.startsWith("~\\")) return path.join(homedir(), value.slice(2));
  return value;
}

export function compassPaths(home: string = compassHome()): CompassPaths {
  return {
    home,
    env: path.join(home, ".env"),
    projects: path.join(home, "projects"),
    analyses: path.join(home, "analyses"),
    bugDrafts: path.join(home, "bug-drafts"),
    checks: path.join(home, "checks"),
    imports: path.join(home, "imports"),
    consoleKey: path.join(home, "console.key"),
    consoleOpen: path.join(home, "console-open.html"),
  };
}

let loaded = false;
let setBeforeTheFile: ReadonlySet<string> = new Set();

/**
 * Reads `<home>/.env` into process.env once per process. A variable already set in the
 * environment wins — that is how a run is pointed somewhere for one command without editing the
 * file. A missing file is not an error here: each command then fails on the one variable it
 * needs, which names what to fill in.
 */
export function loadCompassEnv(): void {
  if (loaded) return;
  loaded = true;
  setBeforeTheFile = new Set(Object.keys(process.env));
  const file = compassPaths().env;
  if (fs.existsSync(file)) loadDotenv({ path: file, quiet: true });
}

/**
 * Whether a variable was set before the .env was read — by the shell, the system or whoever
 * started this process. Such a value wins over the file, so writing the file does not change it:
 * whoever offers to save a value there must say so instead of reporting it saved.
 */
export function setOutsideTheFile(name: string): boolean {
  loadCompassEnv();
  return setBeforeTheFile.has(name);
}

/** What Claude Code itself reads — its own sign-in and settings — and how this machine reaches the network. */
const CLAUDE_READS = /^(?:(?:ANTHROPIC|CLAUDE)_\w*|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS)$/i;

/**
 * `env` without the variables the .env supplied, other than the ones Claude Code itself reads.
 * `setBefore` names what was in the environment before the file was read; anything else came
 * from the file, or was saved to it since (the console's setup does both at once).
 */
export function withoutFileVariables(env: NodeJS.ProcessEnv, setBefore: ReadonlySet<string>): NodeJS.ProcessEnv {
  const kept: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (setBefore.has(name) || CLAUDE_READS.test(name)) kept[name] = value;
  }
  return kept;
}

/**
 * The environment to start a Claude Code run in: this process's, without the tokens the .env gave
 * it. Such a run reads text other people wrote, and a model talked into printing its environment
 * should find no credential there. It loses nothing by it: every QA Compass command the run
 * starts reads the file itself (`loadCompassEnv`). A variable set outside the file stays — it
 * reaches every program started from that shell anyway, and a command may depend on it.
 */
export function environmentForClaude(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  loadCompassEnv();
  return withoutFileVariables(env, setBeforeTheFile);
}

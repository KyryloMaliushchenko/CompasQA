import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dependencyFile } from "../../../src/dependencyPath.ts";
import { folders, loadCompassEnv } from "./compassFolder.ts";

// The same .env as every agent command: the one in the user's QA Compass folder. A missing file
// surfaces below as a missing variable.
loadCompassEnv();

// The agent is the root of the repository this console lives in (console/server/src → ../../..).
// QA_AGENT_PATH still wins, for running this console against an agent checked out elsewhere.
const BUNDLED_AGENT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

function readAgentPath(): string {
  const path = process.env.QA_AGENT_PATH?.trim() || BUNDLED_AGENT;
  if (!existsSync(join(path, "package.json")) || !existsSync(join(path, "src", "scripts"))) {
    throw new Error(`No QA agent at ${path}: expected its package.json and src/scripts there. Check QA_AGENT_PATH in ${folders.env}.`);
  }
  return path;
}

// The Claude Code CLI that runs an analysis: CLAUDE_PATH, else `claude` found on PATH. Only the
// "Run analysis" button needs it, so a missing CLI does not stop the server; a CLAUDE_PATH that
// points nowhere does, since that is a typo.
function readClaudePath(): string {
  const path = process.env.CLAUDE_PATH;
  if (!path) return "claude";
  if (!existsSync(path)) throw new Error(`CLAUDE_PATH points at a file that does not exist: ${path}`);
  return path;
}

// What every agent command runs through. Resolved from the agent, not spelled out under its
// node_modules: installed with npm, its dependencies are hoisted beside it.
function readTsxCli(agentPath: string): string {
  const cli = dependencyFile(agentPath, "tsx/cli");
  if (!cli) throw new Error(`tsx is not installed for the QA agent at ${agentPath}. Run npm install there.`);
  return cli;
}

const agentPath = readAgentPath();

export const config = {
  agentPath,
  tsxCli: readTsxCli(agentPath),
  claudePath: readClaudePath(),
};

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  COMMAND_AREAS,
  PLAYWRIGHT_COMMANDS,
  SCRIPT_COMMANDS,
  isPlaywrightCommand,
  isScriptCommand,
  type CommandName,
} from "./commands.js";
import { dependencyFile } from "./dependencyPath.js";

/**
 * `qa-compass <command> [args…]` — every command from any folder. A script command runs in this
 * process: argv is rewritten to what `tsx src/scripts/<file>.ts <args…>` would have given it and
 * the script is imported, so no script needs to know how it was started and nothing is spawned
 * twice. The UI suite's commands are the Playwright CLI on the suite's config.
 */

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPTS_DIR = path.join(ROOT, "src", "scripts");
const SUITE_CONFIG = path.join(ROOT, "automation", "playwright.config.ts");
const RUNS_DIR = path.join(ROOT, "automation", "runs");
const PLAYWRIGHT_CLI = dependencyFile(ROOT, "@playwright/test/cli");

export function allCommands(): CommandName[] {
  return [...Object.keys(SCRIPT_COMMANDS), ...Object.keys(PLAYWRIGHT_COMMANDS)].sort() as CommandName[];
}

function version(): string {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version?: string };
  return manifest.version ?? "unknown";
}

export function helpText(): string {
  const byArea = new Map<string, string[]>();
  for (const name of allCommands()) {
    const area = name.split(":")[0]!;
    const title = COMMAND_AREAS[area] ?? area;
    byArea.set(title, [...(byArea.get(title) ?? []), name]);
  }
  const lines = ["Usage: qa-compass <command> [arguments]", ""];
  for (const [title, names] of byArea) lines.push(`${title}:`, `  ${names.join("  ")}`, "");
  lines.push(
    "A command run without its arguments prints what it takes.",
    "Your settings, profiles and analyses: qa-compass paths",
  );
  return lines.join("\n");
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length]!;
}

/**
 * What a mistyped name was probably meant to be: the commands a typo or two away, closest first;
 * failing that, the commands that share a word with it ("cycle" finds every cycle command).
 */
export function suggestions(name: string): CommandName[] {
  const wanted = name.toLowerCase();
  const close = allCommands()
    .map((command) => ({ command, distance: editDistance(wanted, command) }))
    .filter(({ distance }) => distance <= 2)
    .sort((a, b) => a.distance - b.distance)
    .map(({ command }) => command);
  if (close.length) return close;
  const words = wanted.split(/[:\-]/).filter((word) => word.length > 2);
  return allCommands().filter((command) => words.some((word) => command.split(/[:\-]/).includes(word)));
}

async function runScript(file: string, args: string[]): Promise<void> {
  const script = path.join(SCRIPTS_DIR, file);
  process.argv = [process.argv[0]!, script, ...args];
  await import(pathToFileURL(script).href);
}

function runPlaywright(template: readonly string[], args: string[]): Promise<void> {
  // An installed package ships no automation/ folder: the suite is your tests, committed in a clone.
  const refusal = !fs.existsSync(SUITE_CONFIG)
    ? `The UI suite lives in a git clone of QA Compass, and this installation is not one (${ROOT}). See the README's UI suite section.`
    : !PLAYWRIGHT_CLI
      ? `Playwright is not installed. Run npm install in ${ROOT}, then npx playwright install chromium.`
      : null;
  if (refusal || !PLAYWRIGHT_CLI) {
    console.error(refusal);
    process.exitCode = 1;
    return Promise.resolve();
  }
  const cli = PLAYWRIGHT_CLI;
  const playwrightArgs = template.map((part) => part.replace("{config}", SUITE_CONFIG).replace("{runs}", RUNS_DIR));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [cli, ...playwrightArgs, ...args], { cwd: ROOT, stdio: "inherit" });
    child.on("exit", (code, signal) => {
      process.exitCode = code ?? (signal ? 1 : 0);
      resolve();
    });
  });
}

export async function main(argv: string[]): Promise<void> {
  const [name, ...args] = argv;
  if (name === undefined || name === "--help" || name === "-h" || name === "help") {
    console.log(helpText());
    return;
  }
  if (name === "--version" || name === "-v") {
    console.log(version());
    return;
  }
  if (isScriptCommand(name)) return runScript(SCRIPT_COMMANDS[name], args);
  if (isPlaywrightCommand(name)) return runPlaywright(PLAYWRIGHT_COMMANDS[name], args);

  const similar = suggestions(name);
  console.error(
    `Unknown command: ${name}` +
      (similar.length ? `\nDid you mean: ${similar.slice(0, 5).join(", ")}?` : "") +
      "\nEvery command: qa-compass --help",
  );
  process.exitCode = 1;
}

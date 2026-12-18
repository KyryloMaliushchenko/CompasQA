import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { browserCommand, buildDecision, newestSourceTime } from "../consoleLaunch.js";
import { readOrCreateConsoleKey, sessionLink, writeOpenPage } from "../consoleKey.js";
import { compassPaths } from "../home.js";

/**
 * `qa-compass console` — the console in one command: builds the page when it is missing or older
 * than its sources, starts the server (which then serves the page too, on one port) in this
 * process, and opens it in the browser. Ctrl+C stops it. A console already running is opened, not
 * started twice.
 *
 * Developing the page itself is still two processes with hot reload: `npm run dev` in
 * console/server and in console/web (console/README.md).
 */

const USAGE = `Usage:
  qa-compass console [--no-open] [--no-build]
  qa-compass console --link

  --no-open    start without opening the browser
  --no-build   use the built page as it is, even when its sources are newer
  --link       print the link that opens the console in another browser, and start nothing`;

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WEB_DIR = path.join(ROOT, "console", "web");
const DIST_INDEX = path.join(WEB_DIR, "dist", "index.html");
const SERVER_ENTRY = path.join(ROOT, "console", "server", "src", "index.ts");
const URL_OF_PAGE = "http://127.0.0.1:3101";
// The page while it is being developed, through Vite's proxy (console/README.md).
const URL_OF_DEV_PAGE = "http://localhost:5273";

function builtAt(): number | null {
  try {
    return fs.statSync(DIST_INDEX).mtimeMs;
  } catch {
    return null;
  }
}

function viteCli(): string | null {
  for (const candidate of [path.join(ROOT, "node_modules", "vite", "bin", "vite.js"), path.join(WEB_DIR, "node_modules", "vite", "bin", "vite.js")]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function buildPage(reason: string): void {
  const vite = viteCli();
  if (!vite) {
    throw new Error(
      `The console's page needs building (${reason}), but Vite is not installed. Run npm install in ${ROOT} first.`,
    );
  }
  console.log(`Building the console's page (${reason})…`);
  const result = spawnSync(process.execPath, [vite, "build", "--logLevel", "warn"], { cwd: WEB_DIR, stdio: "inherit" });
  if (result.status !== 0) throw new Error("Building the console's page failed — see the messages above.");
}

/** Whether a QA Compass server already answers on the console's port. */
async function alreadyRunning(): Promise<boolean> {
  try {
    const response = await fetch(`${URL_OF_PAGE}/api/health`, { signal: AbortSignal.timeout(1500) });
    return response.ok && (response.headers.get("content-type") ?? "").includes("application/json");
  } catch {
    return false;
  }
}

async function waitUntilUp(): Promise<boolean> {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await alreadyRunning()) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/**
 * Opens the console with its key (src/consoleKey.ts): the browser is given a file in the user's own
 * folder that posts the key, never a URL with the key in it — a command line is readable by other
 * accounts on the machine, and the browser's would keep it for as long as it runs.
 */
function openBrowser(): void {
  const paths = compassPaths();
  const page = writeOpenPage(paths.consoleOpen, URL_OF_PAGE, readOrCreateConsoleKey(paths.consoleKey));
  const fallback = "Open it in your browser with the link from: qa-compass console --link";
  const { command, args } = browserCommand(process.platform, page);
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => console.log(fallback));
    child.unref();
  } catch {
    console.log(fallback);
  }
}

/** The links for another browser, or for the page under development. They carry the key: keep them to yourself. */
function printLinks(): void {
  const key = readOrCreateConsoleKey(compassPaths().consoleKey);
  console.log("Open QA Compass in any browser on this computer with this link. It carries your console's key:");
  console.log("keep it to yourself — whoever has it can use QA Compass as you.\n");
  console.log(`  ${sessionLink(URL_OF_PAGE, key)}\n`);
  console.log(`While developing the page (npm run dev in console/web): ${sessionLink(URL_OF_DEV_PAGE, key)}`);
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => !["--no-open", "--no-build", "--link"].includes(arg));
  if (unknown.length) {
    console.error(`Unknown option: ${unknown.join(" ")}\n${USAGE}`);
    process.exit(1);
  }
  if (args.includes("--link")) {
    printLinks();
    return;
  }
  const open = !args.includes("--no-open");

  if (await alreadyRunning()) {
    console.log(`QA Compass is already running: ${URL_OF_PAGE}`);
    if (open) openBrowser();
    return;
  }

  const decision = buildDecision(builtAt(), newestSourceTime(WEB_DIR));
  if (decision.build && !(args.includes("--no-build") && decision.reason === "stale")) buildPage(decision.reason);

  await import(pathToFileURL(SERVER_ENTRY).href);
  if (!(await waitUntilUp())) {
    console.error(`The server did not answer on ${URL_OF_PAGE} — see the messages above.`);
    process.exit(1);
  }
  console.log("Stop it with Ctrl+C.");
  if (open) openBrowser();
  else console.log("To open it in a browser: qa-compass console --link");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

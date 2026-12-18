import { spawn } from "node:child_process";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { latestRun, publishRun } from "../automationPublish.js";
import {
  clearRunner,
  PLAYWRIGHT_CLI,
  readNightly,
  REPO,
  RUNNER_LOG,
  RUNS_DIR,
  runInProgress,
  startedBy,
  suiteOwnership,
  suiteTarget,
  TSX_CLI,
  writeRunner,
  type RunTrigger,
} from "../automationRunner.js";

/**
 * Runs the whole UI suite against one environment and publishes the result for everyone.
 * WRITES: the suite creates and deletes its test data on that environment, and the result is
 * pushed to the automation-results branch.
 *
 *   qa-compass automation:run --env <url> [--detach] [--no-publish]
 *   qa-compass automation:run --nightly          (what the scheduled task runs)
 *
 * --detach starts the run in a process of its own and returns at once — how the console starts
 * one, since a suite outlives any request. The run's output goes to automation/runs/runner.log.
 *
 * Refused for anyone but the suite's owner (a started run is published), for production (in
 * code, no flag), and while another run is going on this machine — whoever started it.
 */
const SCRIPT = fileURLToPath(import.meta.url);

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function refuse(message: string): never {
  console.error(message);
  process.exit(1);
}

/** "2026-12-14-060003" — the reporter's folder name for a run started at this moment. */
function stampOf(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

async function main() {
  const nightly = process.argv.includes("--nightly");
  const detach = process.argv.includes("--detach");
  const publish = !process.argv.includes("--no-publish");
  // Set by --detach on the process it starts: the parent already checked, and wrote the state
  // file with this process's id, so checking again would find "a run is going" — this one.
  const child = process.argv.includes("--detached-child");
  const trigger: RunTrigger = nightly ? "nightly" : "now";

  const owner = suiteOwnership();
  if (!owner.isOwner) {
    refuse(
      `Only the suite's owner${owner.ownerName ? ` (${owner.ownerName})` : ""} starts a run that gets published. ` +
        "Anybody can run it locally with qa-compass ui.",
    );
  }

  const wanted = argument("--env") ?? (nightly ? readNightly()?.baseUrl : undefined);
  if (!wanted) {
    refuse(nightly ? "No nightly environment is saved — set one with qa-compass automation:schedule." : "Name the environment: --env <url>.");
  }
  const target = suiteTarget(wanted);
  if ("refusal" in target) refuse(target.refusal);

  if (!child) {
    const busy = runInProgress();
    if (busy) {
      refuse(
        `A run is already going on ${new URL(busy.baseUrl).host}, started ${startedBy(busy.trigger)} at ${new Date(busy.startedAt).toLocaleTimeString()}.`,
      );
    }
  }

  if (detach) {
    fs.mkdirSync(RUNS_DIR, { recursive: true });
    const args = [TSX_CLI, SCRIPT, "--env", target.baseUrl, "--detached-child", ...(nightly ? ["--nightly"] : []), ...(publish ? [] : ["--no-publish"])];
    const started = spawn(process.execPath, args, { cwd: REPO, detached: true, stdio: "ignore", windowsHide: true });
    if (!started.pid) refuse("The run could not be started.");
    // Written here, before this process returns, so a second click a second later finds it.
    writeRunner({ pid: started.pid, baseUrl: target.baseUrl, startedAt: new Date().toISOString(), trigger });
    started.unref();
    const after = publish ? "It publishes the result when it ends" : "The result stays on this machine (--no-publish)";
    console.log(`Started the UI suite on ${new URL(target.baseUrl).host}. ${after}; its output goes to automation/runs/runner.log.`);
    return;
  }

  const startedAt = new Date();
  if (!child) writeRunner({ pid: process.pid, baseUrl: target.baseUrl, startedAt: startedAt.toISOString(), trigger });
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const log = fs.createWriteStream(RUNNER_LOG, { flags: "w" });
  const say = (line: string) => {
    console.log(line);
    log.write(`${line}\n`);
  };

  try {
    say(`${startedAt.toISOString()} · ${trigger === "nightly" ? "nightly run" : "run"} on ${target.baseUrl}`);
    const exitCode = await new Promise<number | null>((resolve) => {
      const suite = spawn(process.execPath, [PLAYWRIGHT_CLI, "test", "--config", "automation/playwright.config.ts"], {
        cwd: REPO,
        // dotenv never overrides a variable already set, so this wins over APP_BASE_URL in .env.
        env: { ...process.env, APP_BASE_URL: target.baseUrl, AUTOMATION_NO_OPEN: "1" },
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
      for (const stream of [suite.stdout, suite.stderr]) {
        stream.on("data", (chunk: Buffer) => {
          process.stdout.write(chunk);
          log.write(chunk);
        });
      }
      suite.on("error", (error) => {
        say(`The suite could not be started: ${error.message}`);
        resolve(null);
      });
      suite.on("close", resolve);
    });
    say(`Suite finished (exit ${exitCode ?? "—"}).`);

    // The reporter names the run's folder after the moment it began, a second or two after ours.
    const latest = latestRun();
    if (!latest || latest.name < stampOf(startedAt) || latest.run.baseUrl !== target.baseUrl) {
      say("The suite wrote no run record, so there is nothing to publish — see the output above.");
      process.exitCode = 1;
      return;
    }
    if (!publish) {
      say(`Run ${latest.name} kept on this machine (--no-publish).`);
      return;
    }
    try {
      say(publishRun(latest.name, latest.run));
    } catch (error) {
      say(`Publishing failed: ${error instanceof Error ? error.message.split("\n")[0] : String(error)} — publish it later with qa-compass automation:publish.`);
      process.exitCode = 1;
    }
  } finally {
    clearRunner();
    log.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  clearRunner();
  process.exit(1);
});

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  clearNightly,
  CRON_LOG,
  NIGHTLY_TASK,
  nightlyTaskXml,
  parseTime,
  REPO,
  RUNS_DIR,
  suiteOwnership,
  suiteTarget,
  TSX_CLI,
  writeNightly,
} from "../automationRunner.js";
import { readCrontab, writeCrontab } from "../crontab.js";
import { cronLine, withNightly, withoutNightly } from "../nightlyCron.js";

/**
 * Sets up — or takes down — the nightly run on this machine: a Windows Task Scheduler task on
 * Windows, a line of the user's crontab on macOS and Linux.
 *
 *   qa-compass automation:schedule --at 06:00 --env <url>   (creates or replaces it)
 *   qa-compass automation:schedule --off
 *
 * WRITES this machine's schedule, and through it decides where tomorrow's test data goes — so it
 * is the owner's, and production is refused the same way automation:run refuses it.
 *
 * The time is this machine's clock. 06:00 in Kyiv is 23:00 the evening before in New York: nobody
 * on either side is working on the environment while the suite creates and deletes data on it.
 */

const RUN_SCRIPT = path.join(REPO, "src", "scripts", "automation-run.ts");

function turnOff(): void {
  if (process.platform === "win32") {
    try {
      execFileSync("schtasks", ["/Delete", "/F", "/TN", NIGHTLY_TASK], { stdio: "pipe", windowsHide: true });
      console.log("The nightly run is off.");
    } catch {
      console.log("There was no nightly run to turn off.");
    }
    return;
  }
  const crontab = readCrontab();
  const without = withoutNightly(crontab);
  if (without === crontab) {
    console.log("There was no nightly run to turn off.");
    return;
  }
  writeCrontab(without);
  console.log("The nightly run is off.");
}

function scheduleWithTaskScheduler(at: string): void {
  const xml = nightlyTaskXml({ at, node: process.execPath, tsxCli: TSX_CLI, script: RUN_SCRIPT, workingDirectory: REPO });
  // Task Scheduler reads its XML as UTF-16 with a byte-order mark.
  const file = path.join(os.tmpdir(), `qa-compass-nightly-${process.pid}.xml`);
  fs.writeFileSync(file, `${String.fromCharCode(0xfeff)}${xml}`, "utf16le");
  try {
    execFileSync("schtasks", ["/Create", "/F", "/TN", NIGHTLY_TASK, "/XML", file], { stdio: "pipe", windowsHide: true });
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
    throw new Error(`Task Scheduler refused the task: ${stderr.split("\n")[0] || "no reason given"}`);
  } finally {
    fs.rmSync(file, { force: true });
  }
}

function scheduleWithCron(at: string): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  const line = cronLine({
    at,
    node: process.execPath,
    tsxCli: TSX_CLI,
    script: RUN_SCRIPT,
    workingDirectory: REPO,
    log: CRON_LOG,
    // cron starts with a bare PATH, and git (publishing) or a QA_COMPASS_HOME set here would be lost.
    env: {
      PATH: process.env["PATH"] ?? "/usr/bin:/bin",
      ...(process.env["QA_COMPASS_HOME"] ? { QA_COMPASS_HOME: process.env["QA_COMPASS_HOME"] } : {}),
    },
  });
  writeCrontab(withNightly(readCrontab(), line));
}

function main() {
  const owner = suiteOwnership();
  if (!owner.isOwner) {
    console.error(`Only the suite's owner${owner.ownerName ? ` (${owner.ownerName})` : ""} schedules the nightly run.`);
    process.exit(1);
  }

  if (process.argv.includes("--off")) {
    turnOff();
    clearNightly();
    return;
  }

  const atIndex = process.argv.indexOf("--at");
  const envIndex = process.argv.indexOf("--env");
  const at = atIndex >= 0 ? parseTime(process.argv[atIndex + 1] ?? "") : null;
  if (!at) {
    console.error("Give the time as --at HH:MM, on this machine's clock — 06:00, say.");
    process.exit(1);
  }
  const target = suiteTarget(envIndex >= 0 ? (process.argv[envIndex + 1] ?? "") : "");
  if ("refusal" in target) {
    console.error(envIndex >= 0 ? target.refusal : "Name the environment: --env <url>.");
    process.exit(1);
  }

  const windows = process.platform === "win32";
  if (windows) scheduleWithTaskScheduler(at);
  else scheduleWithCron(at);
  writeNightly({ baseUrl: target.baseUrl, at });

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const when = windows
    ? "while you are logged on; it wakes the machine where the power plan allows"
    : "while the machine is awake — cron does not wake it, and a morning it sleeps through is skipped";
  console.log(`Every day at ${at} (${zone}) this machine runs the suite on ${new URL(target.baseUrl).host} and publishes the result — ${when}.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  process.exit(1);
}

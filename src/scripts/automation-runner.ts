import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { CRON_LOG, NIGHTLY_TASK, readNightly, runInProgress, suiteOwnership, taskOutcome } from "../automationRunner.js";
import { cronAvailable, readCrontab } from "../crontab.js";
import { cronTaskStatus } from "../nightlyCron.js";

/**
 * Read-only JSON for the console's run controls: whether the token's owner is the suite's owner,
 * what is running, and the nightly schedule as the machine's scheduler reports it — Task Scheduler
 * on Windows, the user's crontab and its log on macOS and Linux: next run, last run and how that
 * ended. For anyone but the owner it answers {"isOwner": false} and asks the machine nothing.
 */
interface TaskInfo {
  state: string;
  nextRun: string | null;
  lastRun: string | null;
  lastResult: number | null;
  outcome: "ok" | "failed" | "never" | "running";
}

// PowerShell rather than `schtasks /Query`, whose text output is in the system's language. The
// task name is this module's constant, never an argument.
const QUERY = `
$t = Get-ScheduledTask -TaskName '${NIGHTLY_TASK}' -ErrorAction SilentlyContinue
if (-not $t) { 'null'; exit }
$i = Get-ScheduledTaskInfo -TaskName '${NIGHTLY_TASK}'
$next = $null; if ($i.NextRunTime) { $next = $i.NextRunTime.ToString('o') }
$last = $null; if ($i.LastRunTime -and $i.LastRunTime.Year -gt 2000) { $last = $i.LastRunTime.ToString('o') }
[pscustomobject]@{ state = [string]$t.State; nextRun = $next; lastRun = $last; lastResult = $i.LastTaskResult } | ConvertTo-Json -Compress
`;

function readScheduledTask(): TaskInfo | null {
  const output = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", QUERY], {
    encoding: "utf8",
    windowsHide: true,
    timeout: 20_000,
  }).trim();
  if (output === "null" || !output) return null;
  const task = JSON.parse(output) as Omit<TaskInfo, "outcome">;
  return { ...task, outcome: taskOutcome(task.lastResult, task.lastRun) };
}

function readCronTask(): TaskInfo | null {
  const log = fs.existsSync(CRON_LOG) ? fs.readFileSync(CRON_LOG, "utf8") : null;
  return cronTaskStatus({
    crontab: readCrontab(),
    log,
    logWrittenAt: log === null ? null : fs.statSync(CRON_LOG).mtime,
    nightlyRunning: runInProgress()?.trigger === "nightly",
    now: new Date(),
  });
}

function main() {
  const owner = suiteOwnership();
  if (!owner.isOwner) {
    console.log(JSON.stringify({ isOwner: false, ownerName: owner.ownerName }, null, 2));
    return;
  }
  const windows = process.platform === "win32";
  const scheduler = windows ? "task-scheduler" : cronAvailable() ? "cron" : null;
  const nightly = readNightly();
  const task = !nightly || !scheduler ? null : windows ? readScheduledTask() : readCronTask();
  console.log(
    JSON.stringify(
      {
        isOwner: true,
        ownerName: owner.ownerName,
        running: runInProgress(),
        canSchedule: scheduler !== null,
        scheduler,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        // `task` is null when the settings are saved but the scheduler has no such entry — removed by hand.
        nightly: nightly ? { ...nightly, task } : null,
      },
      null,
      2,
    ),
  );
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  process.exit(1);
}

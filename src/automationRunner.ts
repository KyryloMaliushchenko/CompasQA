import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { currentAtlassianAccountId } from "./config.js";
import { dependencyFile } from "./dependencyPath.js";
import { listProjects, useProject } from "./projects.js";
import { isProductionHost, PRODUCTION_HOSTS_MISSING, productionHosts } from "./production.js";

/**
 * Starting the UI suite on purpose — now, or every morning — rather than by hand with `qa-compass ui`.
 * Shared by `automation:run`, `automation:stop`, `automation:schedule` and `automation:runner`.
 *
 * Three things are decided here and nowhere else:
 * - **where a run may go**: any http(s) host but production, which is refused with no flag to get
 *   round it — the suite creates and deletes its own test data, and that is not done where real
 *   users work;
 * - **who may start one**: the suite's owner, named in the project profile, because a started run
 *   is also published for everyone. Anybody can still run the suite locally with `qa-compass ui`;
 * - **that only one runs at a time**: two suites on one machine would fight over the same browser
 *   session file and the same live file, and on one environment over the same test data.
 */
export const REPO = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
export const RUNS_DIR = path.join(REPO, "automation", "runs");
/** A run this module started: its process, where it goes, since when. Removed when it ends. */
export const RUNNER_FILE = path.join(RUNS_DIR, "runner.json");
/** Written by the reporter after every test of any run, however it was started. */
export const LIVE_FILE = path.join(RUNS_DIR, "live.json");
/** The output of the last run this module started — the first place to look when one went wrong. */
export const RUNNER_LOG = path.join(RUNS_DIR, "runner.log");
/** On macOS and Linux, cron's own output for the nightly run, and each run's exit code (nightlyCron.ts). */
export const CRON_LOG = path.join(RUNS_DIR, "nightly-cron.log");
/** Where the nightly run goes and when. Machine-local and gitignored, like the task it describes. */
export const NIGHTLY_FILE = path.join(REPO, "automation", "nightly.json");
/** The Windows Task Scheduler task the nightly run is. One per machine. */
export const NIGHTLY_TASK = "QA Compass nightly UI suite";
// Resolved, not spelled out: an installed package has its dependencies hoisted beside it.
export const PLAYWRIGHT_CLI = dependencyFile(REPO, "@playwright/test/cli") ?? path.join(REPO, "node_modules", "@playwright", "test", "cli.js");
export const TSX_CLI = dependencyFile(REPO, "tsx/cli") ?? path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs");

// A state file this old belongs to a run that died without cleaning up, not to one still going.
const STALE_MS = 3 * 60 * 60_000;

/**
 * Who holds the lock: a whole-suite run from the console or the nightly task, or `automation:try`
 * repeating one new spec — which holds it too, since it logs in and creates templates the same way.
 */
export type RunTrigger = "now" | "nightly" | "try";

const TRIGGERS: readonly RunTrigger[] = ["now", "nightly", "try"];

export interface RunnerState {
  pid: number;
  baseUrl: string;
  startedAt: string;
  trigger: RunTrigger;
}

export interface NightlySettings {
  baseUrl: string;
  /** "06:00", on this machine's clock. */
  at: string;
}

/** A run going on now, whoever started it: this module, or somebody's `qa-compass ui` in a terminal. */
export interface RunInProgress {
  baseUrl: string;
  startedAt: string;
  trigger: RunTrigger | "terminal";
}

/** Who started a run, in the words a refusal uses: "… is already running <here>". */
export function startedBy(trigger: RunInProgress["trigger"]): string {
  switch (trigger) {
    case "terminal":
      return "from a terminal";
    case "nightly":
      return "by the nightly schedule";
    case "try":
      return "by automation:try, repeating one spec";
    default:
      return "from the console";
  }
}

/**
 * The origin a run goes to, or why it may not go there. Production is refused by the hosts .env
 * lists (see production.ts); with none listed, every run is refused rather than guessed about.
 */
export function suiteTarget(
  url: string,
  production: readonly string[] | null = productionHosts(),
): { baseUrl: string } | { refusal: string } {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return { refusal: `Not a link: ${url}` };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { refusal: `Not a web address: ${url}` };
  if (production === null) return { refusal: PRODUCTION_HOSTS_MISSING };
  if (isProductionHost(parsed.origin, production)) {
    return { refusal: `${parsed.host} is production — the suite creates and deletes content, so it never runs there.` };
  }
  return { baseUrl: parsed.origin };
}

/** "06:00" — a time of day as Task Scheduler takes it, or null. */
export function parseTime(text: string): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(text.trim());
  return match ? `${match[1]}:${match[2]}` : null;
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists and belongs to someone else — still alive.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function fresh(startedAt: unknown): boolean {
  return typeof startedAt === "string" && Date.now() - Date.parse(startedAt) < STALE_MS;
}

export function readRunner(): RunnerState | null {
  const state = readJson(RUNNER_FILE) as Partial<RunnerState> | null;
  if (!state || typeof state.pid !== "number" || typeof state.baseUrl !== "string" || !fresh(state.startedAt)) return null;
  if (!isAlive(state.pid)) return null;
  const trigger = TRIGGERS.find((known) => known === state.trigger) ?? "now";
  return { pid: state.pid, baseUrl: state.baseUrl, startedAt: state.startedAt!, trigger };
}

export function writeRunner(state: RunnerState): void {
  fs.mkdirSync(RUNS_DIR, { recursive: true });
  fs.writeFileSync(RUNNER_FILE, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

export function clearRunner(): void {
  fs.rmSync(RUNNER_FILE, { force: true });
}

/** The live file of a run whose process still exists — a crashed run's file says nothing. */
export function readLive(): { baseUrl: string; startedAt: string; pid?: number } | null {
  const live = readJson(LIVE_FILE) as { baseUrl?: unknown; startedAt?: unknown; pid?: unknown } | null;
  if (!live || typeof live.baseUrl !== "string" || !fresh(live.startedAt)) return null;
  if (typeof live.pid === "number" && !isAlive(live.pid)) return null;
  return { baseUrl: live.baseUrl, startedAt: live.startedAt as string, ...(typeof live.pid === "number" ? { pid: live.pid } : {}) };
}

export function runInProgress(): RunInProgress | null {
  const runner = readRunner();
  if (runner) return { baseUrl: runner.baseUrl, startedAt: runner.startedAt, trigger: runner.trigger };
  const live = readLive();
  return live ? { baseUrl: live.baseUrl, startedAt: live.startedAt, trigger: "terminal" } : null;
}

export function readNightly(): NightlySettings | null {
  const settings = readJson(NIGHTLY_FILE) as Partial<NightlySettings> | null;
  if (!settings || typeof settings.baseUrl !== "string" || typeof settings.at !== "string" || !parseTime(settings.at)) return null;
  const target = suiteTarget(settings.baseUrl);
  return "baseUrl" in target ? { baseUrl: target.baseUrl, at: settings.at } : null;
}

export function writeNightly(settings: NightlySettings): void {
  fs.writeFileSync(NIGHTLY_FILE, `${JSON.stringify(settings, null, 2)}\n`, "utf8");
}

export function clearNightly(): void {
  fs.rmSync(NIGHTLY_FILE, { force: true });
}

/**
 * Whether this process acts as the suite's owner — the account in the first project profile that
 * has an `automation` block, compared with the Atlassian account the agent's token is.
 */
export function suiteOwnership(): { isOwner: boolean; ownerName: string | null } {
  const withSuite = listProjects().filter((project) => project.automation);
  const first = withSuite[0];
  if (!first?.automation) return { isOwner: false, ownerName: null };
  // The account id is per Atlassian site, so the site is chosen first.
  useProject(first.key);
  return { isOwner: currentAtlassianAccountId() === first.automation.owner, ownerName: first.automation.ownerName };
}

const xmlEscape = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The nightly task, as Task Scheduler's own XML — the only form that carries every setting this
 * needs; schtasks' flags cannot set a working directory or wake the machine.
 *
 * - **Runs while the owner is logged on** (InteractiveToken): no password is stored anywhere.
 * - **Wakes the machine** to run, where the power plan allows wake timers.
 * - **Does not catch up** a missed morning (StartWhenAvailable false): the hour was chosen so
 *   nobody is working on the environment, and a run that starts at nine because the laptop was
 *   off at six puts its test data under people's hands. A missed night is just missed.
 * - **One at a time**, and stopped after two hours: a suite that has not finished by then is hung.
 */
export function nightlyTaskXml(input: { at: string; node: string; tsxCli: string; script: string; workingDirectory: string }): string {
  const argumentsLine = `"${input.tsxCli}" "${input.script}" --nightly`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>${xmlEscape("Runs the UI suite of QA Compass and publishes the result to its automation-results branch. Created by qa-compass automation:schedule; remove with qa-compass automation:schedule --off.")}</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T${input.at}:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT2H</ExecutionTimeLimit>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEscape(input.node)}</Command>
      <Arguments>${xmlEscape(argumentsLine)}</Arguments>
      <WorkingDirectory>${xmlEscape(input.workingDirectory)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

/** What Task Scheduler's LastTaskResult means, for the codes a daily task actually ends with. */
export function taskOutcome(result: number | null, lastRun: string | null): "ok" | "failed" | "never" | "running" {
  if (result === 267011 || lastRun === null) return "never"; // SCHED_S_TASK_HAS_NOT_RUN
  if (result === 267009) return "running"; // SCHED_S_TASK_RUNNING
  return result === 0 ? "ok" : "failed";
}

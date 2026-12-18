/**
 * The nightly run as a cron line, for macOS and Linux — what the Windows Task Scheduler task is on
 * Windows (automationRunner.ts). Pure: the script reads and writes the crontab, this decides what is
 * in it.
 *
 * The line carries a marker comment, so it is found, replaced and removed by that marker alone and
 * every other line of the user's crontab is left exactly as it was.
 *
 * What cron cannot do that the Windows task does: wake the computer (a machine asleep at that time
 * skips the morning, as the Windows task skips one it missed) and stop a run after two hours.
 */

export const CRON_MARKER = "# QA Compass nightly UI suite";
/** Written to the log after every run, with its exit code: cron keeps no record of how a run ended. */
export const EXIT_MARK = "QA Compass nightly exit";

/** A word for a POSIX shell: single-quoted, a single quote inside closed, escaped and reopened. */
export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export interface CronLineInput {
  /** "HH:MM", this machine's clock. */
  at: string;
  node: string;
  tsxCli: string;
  script: string;
  workingDirectory: string;
  /** Where cron's own output goes — a failure before the run writes its log would vanish otherwise. */
  log: string;
  /**
   * Variables the run needs and cron does not give it: cron starts with a bare PATH (git, which
   * publishing needs, may not be on it) and knows nothing of QA_COMPASS_HOME.
   */
  env: Record<string, string>;
}

export function cronLine(input: CronLineInput): string {
  // cron turns % into a newline before any shell sees the line.
  const withPercent = [input.node, input.tsxCli, input.script, input.workingDirectory, input.log, ...Object.values(input.env)].find((value) =>
    value.includes("%"),
  );
  if (withPercent !== undefined) throw new Error(`cron cannot run a command whose path contains "%": ${withPercent}`);
  const [hour, minute] = input.at.split(":").map(Number) as [number, number];
  const env = Object.entries(input.env)
    .filter(([name]) => /^[A-Z_][A-Z0-9_]*$/.test(name))
    .map(([name, value]) => `${name}=${shellQuote(value)}`)
    .join(" ");
  const command = [input.node, input.tsxCli, input.script].map(shellQuote).join(" ");
  return (
    `${minute} ${hour} * * * cd ${shellQuote(input.workingDirectory)} && ${env ? `${env} ` : ""}` +
    `${command} --nightly >> ${shellQuote(input.log)} 2>&1; echo "${EXIT_MARK} $?" >> ${shellQuote(input.log)} ${CRON_MARKER}`
  );
}

function lines(crontab: string): string[] {
  return crontab.split(/\r?\n/).filter((line, index, all) => line !== "" || index < all.length - 1);
}

/** The crontab without our line, everything else untouched. */
export function withoutNightly(crontab: string): string {
  const kept = lines(crontab).filter((line) => !line.includes(CRON_MARKER));
  return kept.length ? `${kept.join("\n")}\n` : "";
}

/** The crontab with our line in place of any earlier one. */
export function withNightly(crontab: string, line: string): string {
  return `${withoutNightly(crontab)}${line}\n`;
}

/** The time our line runs at, "HH:MM", or null when the crontab has no such line. */
export function nightlyCronTime(crontab: string): string | null {
  const line = lines(crontab).find((candidate) => candidate.includes(CRON_MARKER) && !candidate.trimStart().startsWith("#"));
  const match = line ? /^\s*(\d{1,2})\s+(\d{1,2})\s/.exec(line) : null;
  if (!match) return null;
  return `${match[2]!.padStart(2, "0")}:${match[1]!.padStart(2, "0")}`;
}

/** The next time a daily "HH:MM" comes round on this machine's clock, after `now`. */
export function nextDailyRun(at: string, now: Date): Date {
  const [hour, minute] = at.split(":").map(Number) as [number, number];
  const next = new Date(now);
  next.setHours(hour, minute, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next;
}

/** The exit code of the last run the log records, or null when it records none. */
export function lastCronExit(log: string): number | null {
  const codes = [...log.matchAll(new RegExp(`^${EXIT_MARK} (\\d+)\\s*$`, "gm"))];
  const last = codes.at(-1);
  return last ? Number(last[1]) : null;
}

/** The nightly cron line as the console shows a scheduled task — the shape Task Scheduler's reading has. */
export interface CronTaskStatus {
  state: "Ready" | "Running";
  nextRun: string;
  /** When the cron log was last written: the end of the last run, or the run going on now. */
  lastRun: string | null;
  lastResult: number | null;
  outcome: "ok" | "failed" | "never" | "running";
}

/**
 * What the nightly cron line has done, from the crontab and its log. Null when the crontab holds no
 * nightly line — the settings are saved but the line was removed by hand. A log that ends in output
 * with no exit code after it is a run that never finished (the machine slept or shut down), which
 * is a failure, not the previous run's result.
 */
export function cronTaskStatus(input: {
  crontab: string;
  log: string | null;
  logWrittenAt: Date | null;
  nightlyRunning: boolean;
  now: Date;
}): CronTaskStatus | null {
  const at = nightlyCronTime(input.crontab);
  if (!at) return null;
  const nextRun = nextDailyRun(at, input.now).toISOString();
  const lastRun = input.log?.trim() && input.logWrittenAt ? input.logWrittenAt.toISOString() : null;
  if (input.nightlyRunning) return { state: "Running", nextRun, lastRun, lastResult: null, outcome: "running" };
  if (!lastRun || !input.log) return { state: "Ready", nextRun, lastRun: null, lastResult: null, outcome: "never" };
  const marks = [...input.log.matchAll(new RegExp(`^${EXIT_MARK} \\d+\\s*$`, "gm"))];
  const last = marks.at(-1);
  const after = last ? input.log.slice((last.index ?? 0) + last[0].length) : input.log;
  const lastResult = after.trim() ? null : lastCronExit(input.log);
  return { state: "Ready", nextRun, lastRun, lastResult, outcome: lastResult === 0 ? "ok" : "failed" };
}

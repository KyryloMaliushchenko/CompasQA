import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { readableAgentError } from "./agentError.ts";
import { recordFailure, recordSuccess } from "./health.ts";
import { config } from "./config.ts";

const execFileAsync = promisify(execFile);

// The only agent commands the UI may run — every one of them only reads.
// Each maps to the script behind the agent command of the same name (src/commands.ts; a test checks it).
export const READ_ONLY_COMMANDS = {
  "jira:issue": "src/scripts/get-jira-issue.ts",
  // Reads the story's changelog; has no option that writes.
  "jira:requirement-changes": "src/scripts/jira-requirement-changes.ts",
  // The story's life in Jira — the issue and its changelog, read and condensed; nothing else.
  "jira:history": "src/scripts/jira-history.ts",
  // Where a story's cases stand in the automation flow, and the owner's queue of proposals. Both
  // only read; the queue answers {owner: false} to anyone but the suite's owner.
  "automation:story": "src/scripts/automation-story.ts",
  "automation:queue": "src/scripts/automation-queue.ts",
  // The UI suite's recent runs. It runs `git fetch` of the agent's automation-results branch, which
  // moves that clone's remote-tracking ref and nothing else — local, like a read of a cache, and
  // never a push (that is automation:publish, which is in neither list).
  "automation:results": "src/scripts/automation-results.ts",
  // Who may start the suite from here, what is running, and the nightly task as the machine's
  // scheduler reports it (Task Scheduler, or the crontab). For anyone but the owner it asks nothing.
  "automation:runner": "src/scripts/automation-runner.ts",
  "cases:story": "src/scripts/cases-story.ts",
  "runs:story": "src/scripts/runs-story.ts",
  "analysis:status": "src/scripts/analysis-status.ts",
  "analysis:detail": "src/scripts/analysis-detail.ts",
  // A superset of qa:my-stories: the same rows, plus what of them is unfinished. One command
  // rather than two, because the rail draws both from it and two would sweep Jira and QMetry
  // twice for the same stories.
  "qa:attention": "src/scripts/qa-attention.ts",
  "qmetry:cycle-results": "src/scripts/qmetry-cycle-results.ts",
  "qmetry:folders": "src/scripts/list-qmetry-folders.ts",
} as const;

export type AgentCommand = keyof typeof READ_ONLY_COMMANDS;

const ISSUE_KEY = /^[A-Z][A-Z0-9]+-\d+$/;
// QMetry's own keys: PROJ-TR-502 (cycle), PROJ-TC-5001 (case), PROJ-TP-8 (plan). They are not
// Jira issue keys, so isIssueKey rejects them and they need their own check.
const QMETRY_KEY = /^[A-Z][A-Z0-9]+-[A-Z]{2}-\d+$/;

// Every command here is an API call. A command that needs longer than this does not belong in
// a list whose whole point is that it only reads.
const TIMEOUT_MS = 60_000;

export function isIssueKey(value: string): boolean {
  return ISSUE_KEY.test(value);
}

export function isQmetryKey(value: string): boolean {
  return QMETRY_KEY.test(value);
}

export class AgentCommandError extends Error {
  constructor(
    message: string,
    // The HTTP status the agent reported from Jira or QMetry, when its error names one.
    readonly status: number | null = null,
  ) {
    super(message);
  }
}

// The first stderr line is the agent's own error ("HttpError: Jira API … returned 404 …");
// the rest is a stack trace with local paths, which belongs in the server log, not on the page.
function describeFailure(command: AgentCommand, error: unknown): AgentCommandError {
  const failure = error as { killed?: boolean; stderr?: string };
  if (failure.killed) {
    return new AgentCommandError(`${command} did not finish within ${TIMEOUT_MS / 1000} s`);
  }
  const firstLine = failure.stderr?.split("\n").find((line) => line.trim())?.trim();
  const status = firstLine?.match(/returned (\d{3})\b/)?.[1];
  return new AgentCommandError(
    firstLine ? readableAgentError(firstLine) : `${command} failed without an error message`,
    status ? Number(status) : null,
  );
}

// Runs the script with node directly — no shell, so an argument can never become a command.
async function run(command: AgentCommand, args: string[]): Promise<string> {
  const script = join(config.agentPath, READ_ONLY_COMMANDS[command]);
  try {
    const { stdout } = await execFileAsync(process.execPath, [config.tsxCli, script, ...args], {
      cwd: config.agentPath,
      timeout: TIMEOUT_MS,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    });
    recordSuccess(command, stdout);
    return stdout;
  } catch (error) {
    console.error(`[${command} ${args.join(" ")}]`, (error as { stderr?: string }).stderr ?? error);
    const failure = describeFailure(command, error);
    recordFailure(command, failure.status, failure.message);
    throw failure;
  }
}

export async function runAgentCommand(command: AgentCommand, args: string[]): Promise<unknown> {
  return JSON.parse(await run(command, args));
}

/**
 * The same, for a read command that prints a report for a person and writes its JSON to `--out`
 * (`qmetry:cycle-results`). Its stdout is the human text, which the page has no use for.
 *
 * The caller names the file because it may need the file itself and not only its contents:
 * `jira:report-run` takes the results of `qmetry:cycle-results` as a path.
 */
export async function runAgentCommandToFile(
  command: AgentCommand,
  args: string[],
  outPath: string,
): Promise<void> {
  await run(command, [...args, "--out", outPath]);
}

/** A read command whose JSON goes to a file, when only the contents are wanted. */
export async function readAgentCommandFile(command: AgentCommand, args: string[]): Promise<unknown> {
  const outPath = join(tmpdir(), `qa-pipeline-read-${randomUUID()}.json`);
  try {
    await runAgentCommandToFile(command, args, outPath);
    return JSON.parse(await readFile(outPath, "utf8"));
  } finally {
    await rm(outPath, { force: true });
  }
}

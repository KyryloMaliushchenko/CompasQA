import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { isIssueKey, isQmetryKey, runAgentCommandToFile } from "./agent.ts";
import { readableAgentError } from "./agentError.ts";
import { recordFailure, recordSuccess } from "./health.ts";
import { folders } from "./compassFolder.ts";
import { config } from "./config.ts";

const execFileAsync = promisify(execFile);

/**
 * The agent commands the UI may run that change something outside this machine — kept apart from
 * READ_ONLY_COMMANDS in agent.ts on purpose, so that neither list can grow into the other by
 * accident. Everything here needs the page's own guard (see fromThisPage in index.ts) and a
 * confirmation from the viewer, because it writes to Jira and QMetry, which the whole team sees.
 *
 * Nothing may be added here that the viewer cannot see the result of and undo.
 */
export const WRITE_COMMANDS = {
  "qmetry:create": "src/scripts/create-qmetry-testcase.ts",
  "jira:report-questions": "src/scripts/report-questions-to-jira.ts",
  "jira:report-run": "src/scripts/report-run-to-jira.ts",
  "qmetry:create-cycle": "src/scripts/create-qmetry-cycle.ts",
  "jira:report-cycle": "src/scripts/report-cycle-to-jira.ts",
  "jira:qa-subtasks": "src/scripts/ensure-qa-subtasks.ts",
  // Takes cases back out of a cycle. It is here, not in the read list, because it changes a cycle
  // the team runs from — and it belongs on the page at all only because QMetry puts cases in that
  // nobody asked for: linking a cycle to a story pulls in every case linked to that story.
  "qmetry:cycle-unlink": "src/scripts/qmetry-cycle-unlink.ts",
  // Moves cases through the automation flow: QMetry's "Automated" field, and the owner's
  // approvals file in the agent. Who may do what is the agent's to decide (automationApproval.ts),
  // not this page's: the page only hides the owner's buttons from everyone else.
  "automation:set": "src/scripts/automation-set.ts",
  // Runs the UI suite on an environment and publishes the result: the suite creates and deletes
  // the data its tests make there, and the push reaches everyone's console. Always with --detach, so this
  // returns in a second and the run goes on in a process of its own. The owner, production and
  // "one run at a time" are the agent's refusals, in code.
  "automation:run": "src/scripts/automation-run.ts",
  // The brake of the one above: kills the run's process tree, publishes nothing.
  "automation:stop": "src/scripts/automation-stop.ts",
  // A task in this machine's scheduler — local, but it decides where tomorrow's test data goes
  // and that tomorrow's result is pushed, so it is a write like the run it schedules.
  "automation:schedule": "src/scripts/automation-schedule.ts",
} as const;

type WriteCommand = keyof typeof WRITE_COMMANDS;

// Creating a QMetry case is three requests (case, steps, Jira link), one case at a time; a dozen
// of them is a minute or two. The analysis run has its own, longer budget in analysisRun.ts.
const TIMEOUT_MS = 5 * 60_000;

/**
 * A write that needs longer than five minutes names its own limit here, rather than every write
 * getting the longest one. None does today.
 */
const TIMEOUTS: Partial<Record<WriteCommand, number>> = {};

function timeoutFor(command: WriteCommand): number {
  return TIMEOUTS[command] ?? TIMEOUT_MS;
}

export class WriteBusyError extends Error {}

/** The page asked for something that is not a request at all — a bad selection, an empty path. */
export class WriteInputError extends Error {}

export class WriteCommandError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    /**
     * What the command printed before it failed. A script that creates something and only then
     * trips over a later step has already changed Jira or QMetry, and the account of what it did
     * is on stdout — thrown away, the page would report nothing happened when something did.
     */
    readonly output: string = "",
  ) {
    super(message);
  }
}

// One write at a time. Two clicks must not create the same test cases twice: qmetry:create
// refuses duplicates by summary, but only against what QMetry already holds — two runs racing
// each other would both read "not there yet".
let busy = false;

/**
 * An argument that would be read as a flag is refused before anything runs. execFile already
 * makes a shell impossible, so an argument can never become a *command* — but a folder path of
 * "--create-folders" would still become an *option*, and that one turns a typo into a new folder
 * tree in QMetry instead of the error it should be.
 */
function checkArgument(value: string, what: string): string {
  if (!value.trim()) throw new WriteInputError(`${what} is empty.`);
  if (value.startsWith("-")) throw new WriteInputError(`${what} may not start with "-".`);
  if (/[\r\n]/.test(value)) throw new WriteInputError(`${what} may not span lines.`);
  return value;
}

/** Ids as the analysis numbers them: 1, 2, 3 — never anything a caller made up. */
function checkIds(ids: unknown): number[] {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new WriteInputError("Select at least one row.");
  }
  if (!ids.every((id) => typeof id === "number" && Number.isInteger(id) && id >= 1)) {
    throw new WriteInputError("A selection is a list of row numbers.");
  }
  return [...new Set(ids as number[])].sort((a, b) => a - b);
}

// Same shape as agent.ts: the agent's own first stderr line is the message worth showing, the
// stack trace with local paths belongs in the server log.
function describeFailure(command: WriteCommand, error: unknown): WriteCommandError {
  const failure = error as { killed?: boolean; stderr?: string; stdout?: string };
  const output = failure.stdout ?? "";
  if (failure.killed) {
    return new WriteCommandError(`${command} did not finish within ${timeoutFor(command) / 60_000} minutes`, null, output);
  }
  // On Windows a script that calls process.exit while a handle is closing crashes with
  // 0xC0000409 and prints libuv's assertion after its own message. That line says nothing to the
  // person reading the error, and it arrives on the same stderr as the sentence that does.
  const lines =
    failure.stderr
      ?.split("\n")
      .filter((line) => line.trim() && !/^Assertion failed:/.test(line.trim())) ?? [];
  const firstLine = lines[0]?.trim();
  const status = firstLine?.match(/returned (\d{3})\b/)?.[1];
  // A validation failure prints the reason over several lines ("The input is incomplete — …"),
  // and only the first of them would not say what is wrong.
  const message = [firstLine ? readableAgentError(firstLine) : "", ...lines.slice(1, 6)].join(" ").trim();
  // Not every failure speaks on stderr: jira:qa-subtasks creates the sub-tasks, reports a status
  // transition the workflow refused on stdout, and exits 1 with stderr empty. "Failed without an
  // error message" is the one thing that is certainly not true about that run.
  const lastPrinted = output.split("\n").filter((line) => line.trim()).pop()?.trim();
  return new WriteCommandError(
    message || lastPrinted || `${command} failed without an error message`,
    status ? Number(status) : null,
    output,
  );
}

async function runWrite(command: WriteCommand, args: string[]): Promise<string> {
  if (busy) throw new WriteBusyError("Another change is still being made. Wait for it to finish.");
  busy = true;
  const script = join(config.agentPath, WRITE_COMMANDS[command]);
  try {
    const { stdout } = await execFileAsync(process.execPath, [config.tsxCli, script, ...args], {
      cwd: config.agentPath,
      timeout: timeoutFor(command),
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
  } finally {
    busy = false;
  }
}

/** What qmetry:create records in --out for every case that exists in QMetry afterwards. */
export interface CreatedTestCase {
  id: string;
  key: string;
  summary: string;
  versionNo?: number;
  folderPath?: string;
  /** Set when the case exists but its steps or its Jira link failed — repair it, do not re-create it. */
  problem?: string;
}

/**
 * Creates the selected suggested test cases of a story's saved analysis in QMetry.
 *
 * --create-folders is deliberately never passed: a folder path the viewer typed is one typo away
 * from a new tree of folders nobody wanted, and without the flag a missing segment is an error
 * that names the path.
 *
 * The result is read from --out rather than from stdout, because qmetry:create writes every case
 * it created there the moment it exists — including on a run that failed half-way, whose cases
 * would otherwise be invisible and get created a second time by the retry.
 */
export async function createTestCases(
  key: string,
  ids: unknown,
  folderPath: string,
): Promise<{ created: CreatedTestCase[]; output: string }> {
  const selection = checkIds(ids);
  checkArgument(folderPath, "The QMetry folder path");
  const outPath = join(tmpdir(), `qa-pipeline-created-${randomUUID()}.json`);
  try {
    const output = await runWrite("qmetry:create", [
      "--from",
      // The agent resolves a key to that story's saved testcases.json in the user's analyses folder.
      key,
      "--only",
      selection.join(","),
      "--folder-path",
      folderPath,
      "--out",
      outPath,
    ]);
    return { created: await readCreated(outPath), output };
  } catch (error) {
    // A run that failed after creating some cases still recorded them; the page has to show
    // those, or the viewer will create them again.
    const created = await readCreated(outPath);
    if (created.length && error instanceof WriteCommandError) {
      return { created, output: error.message };
    }
    throw error;
  } finally {
    await rm(outPath, { force: true });
  }
}

async function readCreated(outPath: string): Promise<CreatedTestCase[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(outPath, "utf8"));
    return Array.isArray(parsed) ? (parsed as CreatedTestCase[]) : [];
  } catch {
    return [];
  }
}

/**
 * Creates the story's missing QA sub-tasks — design and execution — assigns them to the agent
 * token's owner and moves them into the project's in-progress status.
 *
 * Only the project's own convention is used: the titles and statuses come from the agent's
 * project profile, and a project without one is refused there rather than guessed at here. The
 * command is idempotent — a sub-task that already exists is reused, and one that belongs to a
 * colleague keeps its assignee — so a second click repairs instead of duplicating.
 *
 * `--design-done` is deliberately not offered: moving the design sub-task to done is a claim that
 * the test cases are written, and nothing on this page can see whether they are.
 */
export async function ensureQaSubtasks(storyKey: string): Promise<{ output: string; problem: string | null }> {
  try {
    return { output: await runWrite("jira:qa-subtasks", [storyKey]), problem: null };
  } catch (error) {
    // The sub-tasks are created first and transitioned after, so a workflow that refuses the move
    // fails a run in which two sub-tasks already exist. Reporting only the failure would send the
    // viewer to create them a second time.
    if (error instanceof WriteCommandError && error.output.trim()) {
      return { output: error.output, problem: error.message };
    }
    throw error;
  }
}

/**
 * Comments an executed cycle's result on the story — and on its QA execution sub-task, where the
 * run was tracked — with the HTML report attached unless the viewer turned it off.
 *
 * The results are re-read here rather than taken from the browser: the page showed the viewer the
 * numbers it read a moment ago, and what gets commented has to be what QMetry says now, not what
 * a web page round-tripped. It is also why the page cannot shape the claim made on the ticket.
 */
export async function reportRun(
  storyKey: string,
  cycleKey: string,
  options: { executionSubtask?: string; withReport: boolean },
): Promise<{ output: string }> {
  if (!isQmetryKey(cycleKey)) throw new WriteInputError(`Not a QMetry cycle key: ${cycleKey}`);
  if (options.executionSubtask && !isIssueKey(options.executionSubtask)) {
    throw new WriteInputError(`Not a Jira issue key: ${options.executionSubtask}`);
  }
  const resultsPath = join(tmpdir(), `qa-pipeline-run-${randomUUID()}.json`);
  try {
    await runAgentCommandToFile("qmetry:cycle-results", [cycleKey], resultsPath);
    const output = await runWrite("jira:report-run", [
      storyKey,
      resultsPath,
      ...(options.executionSubtask ? ["--execution-subtask", options.executionSubtask] : []),
      ...(options.withReport ? [] : ["--no-report"]),
    ]);
    return { output };
  } finally {
    await rm(resultsPath, { force: true });
  }
}

/** Blocker | High | Medium | Low — QMetry's own vocabulary, mapped to the project's ids by the agent. */
const PRIORITIES = new Set(["Blocker", "High", "Medium", "Low"]);

export interface CycleInput {
  testCaseKeys: unknown;
  summary: unknown;
  folderId: unknown;
  priority: unknown;
  /** Absent means "no test plan", which the agent requires to be said out loud (`--no-plan`). */
  plan: unknown;
  executionSubtask?: string;
  /** Comment the cycle and its plan on the story, as story mode normally does. */
  reportToJira: boolean;
  /**
   * Check and print the plan, create nothing. It stays a write command with the write guard, not
   * a read one: a `--dry-run` is one flag away from the real thing, and the day that flag is
   * dropped by a typo the request must still be the one only this page can make.
   */
  dryRun?: boolean;
}

function checkFolderId(value: unknown, what: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new WriteInputError(`${what} is not a QMetry folder id.`);
  }
  return value;
}

/**
 * Creates a QMetry test cycle from the story's test cases, inside a test plan, and comments both
 * on the story.
 *
 * Everything the team decides is asked of the viewer and passed through — the cycle's name, its
 * folder, the plan's name and folder, the priority. The page proposes nothing: how a team names
 * its cycles is a convention that lives with the team, not in this repository, and the agent's
 * skill is explicit that these are asked and never assumed. What the *agent* decides stays with
 * the agent: the fix version and sprint come off the linked issues, and a plan that already
 * carries the summary is reused instead of twinned.
 */
export async function createCycle(storyKey: string, input: CycleInput): Promise<{ output: string; result: unknown }> {
  const keys = input.testCaseKeys;
  if (!Array.isArray(keys) || keys.length === 0) throw new WriteInputError("Select at least one test case.");
  for (const key of keys) {
    if (typeof key !== "string" || !isQmetryKey(key)) {
      throw new WriteInputError(`Not a QMetry test case key: ${String(key)}`);
    }
  }
  if (typeof input.summary !== "string") throw new WriteInputError("The cycle needs a name.");
  const summary = checkArgument(input.summary.trim(), "The cycle name");
  if (typeof input.priority !== "string" || !PRIORITIES.has(input.priority)) {
    throw new WriteInputError("The priority is one of Blocker, High, Medium, Low.");
  }
  if (input.executionSubtask && !isIssueKey(input.executionSubtask)) {
    throw new WriteInputError(`Not a Jira issue key: ${input.executionSubtask}`);
  }

  let testPlan: { summary: string; folderId?: number } | undefined;
  if (input.plan) {
    const plan = input.plan as { summary?: unknown; folderId?: unknown };
    if (typeof plan.summary !== "string") throw new WriteInputError("The test plan needs a name.");
    const planFolderId = checkFolderId(plan.folderId, "The test plan folder");
    testPlan = { summary: checkArgument(plan.summary.trim(), "The test plan name") };
    if (planFolderId !== null) testPlan.folderId = planFolderId;
  }

  const folderId = checkFolderId(input.folderId, "The cycle folder");
  const cycleFile = {
    summary,
    description: `Test run for ${storyKey}.`,
    testCaseKeys: keys,
    priority: input.priority,
    ...(folderId !== null ? { folderId } : {}),
    ...(testPlan ? { testPlan } : {}),
    linkToIssues: [storyKey, ...(input.executionSubtask ? [input.executionSubtask] : [])],
  };

  const cyclePath = join(tmpdir(), `qa-pipeline-cycle-${randomUUID()}.json`);
  const resultPath = join(tmpdir(), `qa-pipeline-cycle-result-${randomUUID()}.json`);
  try {
    await writeFile(cyclePath, JSON.stringify(cycleFile, null, 2), "utf8");
    // A cycle that links issues and names no plan is refused unless this is said out loud, so the
    // decision is never made by forgetting to fill a field in.
    const noPlan = testPlan ? [] : ["--no-plan"];
    if (input.dryRun) {
      // The dry run is the only thing that can say which of the two will happen to the test plan —
      // created, or an existing one with the same summary reused.
      return { output: await runWrite("qmetry:create-cycle", [cyclePath, ...noPlan, "--dry-run"]), result: null };
    }
    let output = await runWrite("qmetry:create-cycle", [cyclePath, ...noPlan, "--out", resultPath]);
    const result = await readJsonOrNull(resultPath);

    if (input.reportToJira && result !== null) {
      // The run checklist comes from the saved analysis; a story with none has no checklist to
      // write, and asking for one that is not there fails the comment after the cycle exists.
      const hasAnalysis = existsSync(join(folders.analyses, `${storyKey}.md`));
      output += await runWrite("jira:report-cycle", [
        storyKey,
        resultPath,
        ...(input.executionSubtask ? ["--execution-subtask", input.executionSubtask] : []),
        ...(hasAnalysis ? [] : ["--no-checklist"]),
      ]);
    }
    return { output, result };
  } finally {
    await rm(cyclePath, { force: true });
    await rm(resultPath, { force: true });
  }
}

async function readJsonOrNull(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Takes test cases back out of a cycle — the ones QMetry put there itself.
 *
 * Linking a cycle to a story makes QMetry sync every test case linked to that story into it, so a
 * cycle built from a ticked subset comes out holding all of them, another team's included. The
 * agent reports exactly which cases that added (`addedByIssueLink`), and this removes them.
 *
 * Nothing is deleted: the cases stay in QMetry and can be linked back (`--into`). The agent
 * refuses a key that is not in the cycle and refuses to empty one, then reads the cycle back —
 * which is why the page passes keys and reads the agent's account rather than deciding itself.
 */
export async function unlinkCycleCases(cycleKey: string, caseKeys: unknown): Promise<{ output: string }> {
  if (!isQmetryKey(cycleKey)) throw new WriteInputError(`Not a QMetry cycle key: ${cycleKey}`);
  if (!Array.isArray(caseKeys) || caseKeys.length === 0) {
    throw new WriteInputError("Select at least one test case to take out of the cycle.");
  }
  const keys = [...new Set(caseKeys.map((key) => String(key).toUpperCase()))];
  for (const key of keys) {
    if (!isQmetryKey(key)) throw new WriteInputError(`Not a QMetry test case key: ${key}`);
  }
  return { output: await runWrite("qmetry:cycle-unlink", [cycleKey.toUpperCase(), ...keys]) };
}

export interface QuestionsPosted {
  key: string;
  posted: number[];
  skipped: { id: number; reason: string }[];
  url: string | null;
}

/** Comments the selected open questions of the saved analysis on the story. Mentions nobody. */
export async function commentQuestions(key: string, ids: unknown): Promise<QuestionsPosted> {
  const selection = checkIds(ids);
  const stdout = await runWrite("jira:report-questions", [key, "--only", selection.join(",")]);
  try {
    return JSON.parse(stdout) as QuestionsPosted;
  } catch {
    throw new WriteCommandError("The agent did not report what it posted.");
  }
}

const AUTOMATION_ACTIONS = new Set(["propose", "withdraw", "approve", "decline", "mark-automated"]);
// A handful is what one story or one sitting of the queue holds; more is a mistake, not a batch.
const MAX_AUTOMATION_KEYS = 50;

/**
 * Proposes, withdraws, approves, declines or marks automated test cases. The cases go by key, the
 * action by name from a fixed list — nothing typed reaches the agent. A case the agent refuses (not
 * the owner, already automated, no committed test for mark-automated) or cannot confirm makes it exit 1 after doing the rest, so its
 * output is returned with the problem rather than thrown away: some cases may have changed.
 */
export async function setAutomation(action: unknown, keys: unknown): Promise<{ output: string; problem: string | null }> {
  if (typeof action !== "string" || !AUTOMATION_ACTIONS.has(action)) throw new WriteInputError(`Not an automation action: ${String(action)}`);
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_AUTOMATION_KEYS) {
    throw new WriteInputError(`Name between 1 and ${MAX_AUTOMATION_KEYS} test cases.`);
  }
  const cases = keys.map((key) => String(key).toUpperCase());
  const wrong = cases.find((key) => !isQmetryKey(key) || !/-TC-\d+$/.test(key));
  if (wrong) throw new WriteInputError(`Not a QMetry test case key: ${wrong}`);
  try {
    return { output: await runWrite("automation:set", [action, ...cases]), problem: null };
  } catch (error) {
    if (error instanceof WriteCommandError && error.output.trim()) return { output: error.output, problem: error.message };
    throw error;
  }
}

/**
 * The environment a suite run goes to, as the page sends it: a link and nothing else. Production
 * is the agent's refusal, not this page's — a second opinion about which host is production is a
 * second place to be wrong.
 */
function checkEnvironmentLink(value: unknown): string {
  const link = checkArgument(String(value ?? "").trim(), "The environment");
  let parsed: URL;
  try {
    parsed = new URL(link);
  } catch {
    throw new WriteInputError(`Not a link: ${link}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new WriteInputError(`Not a web address: ${link}`);
  return parsed.origin;
}

/** Starts the whole UI suite on an environment, in the background; the agent publishes the result. */
export async function startSuite(environment: unknown): Promise<{ output: string }> {
  return { output: await runWrite("automation:run", ["--env", checkEnvironmentLink(environment), "--detach"]) };
}

/** Stops the run the console or the nightly task started. */
export async function stopSuite(): Promise<{ output: string }> {
  return { output: await runWrite("automation:stop", []) };
}

const TIME_OF_DAY = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Creates or replaces the nightly task, or removes it. */
export async function scheduleNightly(body: Record<string, unknown>): Promise<{ output: string }> {
  if (body["off"] === true) return { output: await runWrite("automation:schedule", ["--off"]) };
  const at = String(body["at"] ?? "");
  if (!TIME_OF_DAY.test(at)) throw new WriteInputError("Give the time as HH:MM — 06:00, say.");
  return { output: await runWrite("automation:schedule", ["--at", at, "--env", checkEnvironmentLink(body["environment"])]) };
}

import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { analysesAccess } from "./compassFolder.ts";
import { config } from "./config.ts";
import { environmentForClaude } from "../../../src/home.ts";
import { killProcessTree, treeSpawnOptions } from "../../../src/processTree.ts";

/**
 * Running one thing through the Claude Code CLI and following it.
 *
 * Both the story reviews and the skills the page runs go through here, so that "one at a time" is
 * one lock rather than two that each think they are alone: every run spends the viewer's Claude
 * limits, and two at once spend them twice for no more work.
 *
 * The caller brings the prompt and the exact tools. Nothing here builds either from what the
 * browser sent — the registries do that from fixed tables.
 */

// A short analysis took 3 minutes; a stuck one is stopped rather than left running. The deep
// review and the wider skills are longer by design, which is what the budget has to cover.
const RUN_TIMEOUT_MS = 15 * 60_000;

export interface ClaudeRun {
  /** Which entry of a registry this is — the page compares it to know if the run is its own. */
  id: string;
  label: string;
  /** What it is running on: a story key, an epic key, the words the viewer typed. */
  subject: string;
  state: "running" | "succeeded" | "failed";
  step: string;
  /** Every step the run has been through and when it began — the page lists them with durations. */
  steps: { label: string; at: string }[];
  /**
   * The last thing Claude wrote between tool calls, on one line: enough to see that a run in its
   * third minute is still thinking about the ticket and not stuck.
   */
  thought: string | null;
  /**
   * Tokens so far, as the CLI reports them: what Claude read (prompt, cache writes and cache
   * reads) and what it wrote. Raw numbers, not a guess at what they cost.
   */
  usage: { input: number; output: number };
  /** How long the run took, by the CLI's own count, once it has finished. */
  durationMs?: number;
  startedAt: string;
  finishedAt?: string;
  error?: string;
  /**
   * What Claude Code answered, once it finished. Null for a run whose result is a file the page
   * re-reads instead (the analyses), and for one that has not finished.
   */
  output?: string | null;
  /**
   * The CLI's own session id, as soon as it names one. A follow-up question resumes this session
   * instead of starting a new one, and the hand-off to the terminal continues the very same
   * conversation — which is what keeps a question asked here and the same question carried on in
   * Claude Code one thread rather than two.
   */
  sessionId?: string | null;
}

export class ClaudeBusyError extends Error {}
export class ClaudeUnavailableError extends Error {}

/**
 * Why the CLI cannot be started, or null when it can — asked before a run and by `/api/setup`, so
 * the page can say it instead of offering a button that fails only once pressed ("spawn claude
 * ENOENT", after a confirmation about usage limits).
 *
 * spawn() without a shell starts only what the OS can execute directly: on Windows an .exe or
 * .com, never the claude.cmd that `npm i -g` puts on PATH — that one needs cmd.exe, which this
 * server never uses. Checked on each call because it is a few file lookups, but the server's PATH
 * is the one it started with, so a CLI installed since needs a restart either way.
 */
export function claudeProblem(): string | null {
  const windows = process.platform === "win32";
  if (config.claudePath !== "claude") {
    const shim = config.claudePath.match(/\.(cmd|bat|ps1)$/i)?.[0];
    return windows && shim
      ? `CLAUDE_PATH points at a ${shim} script, which cannot be started without a shell — point it at claude.exe.`
      : null;
  }
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const found = (name: string) => dirs.some((dir) => existsSync(join(dir, name)));
  if (windows ? found("claude.exe") || found("claude.com") : found("claude")) return null;
  if (windows && found("claude.cmd")) {
    return (
      "Only claude.cmd (an npm install) is on PATH, and it cannot be started without a shell. " +
      "Install the native build, or give the path to claude.exe on the Setup page."
    );
  }
  return "Claude Code is not on this server's PATH. Install it, or give the path to it on the Setup page.";
}

let current: ClaudeRun | null = null;
// The process behind `current`, while it runs — what Stop and the timeout end.
let currentChild: ChildProcess | null = null;
// Told when `current` ends, whichever way it ended: the result, the timeout, Stop, a crash.
let currentFinish: ((run: ClaudeRun) => void) | null = null;

export function currentRun(): ClaudeRun | null {
  return current;
}

export function isRunning(): boolean {
  return current?.state === "running";
}

export interface StartOptions {
  id: string;
  label: string;
  subject: string;
  /** Built by the caller's registry, never concatenated from a browser string. */
  prompt: string;
  /** Exactly what this run may do. The headless CLI ignores the agent's settings.json. */
  tools: string[];
  /** Turns a tool call into the line the page shows while it works. */
  describeStep?: (tool: string, input: { command?: unknown }) => string | null;
  /** True when the result is a file the page re-reads, so the answer text is not kept. */
  savesFiles?: boolean;
  /** A session to continue rather than start, from an earlier run's `sessionId`. */
  resume?: string | null;
  /**
   * Called once when the run ends, either way. A registry that keeps what its runs produced — a
   * thread of questions and answers — needs the moment the run ends, and polling its own object
   * for a state change would be the same thing written worse.
   */
  onFinish?: (run: ClaudeRun) => void;
}

export function startClaude(options: StartOptions): ClaudeRun {
  if (current?.state === "running") {
    throw new ClaudeBusyError(`${current.label} is already running on ${current.subject || "this project"}`);
  }
  const problem = claudeProblem();
  if (problem) throw new ClaudeUnavailableError(problem);
  const startedAt = new Date().toISOString();
  const run: ClaudeRun = {
    id: options.id,
    label: options.label,
    subject: options.subject,
    state: "running",
    step: "Starting Claude Code",
    steps: [{ label: "Starting Claude Code", at: startedAt }],
    thought: null,
    usage: { input: 0, output: 0 },
    startedAt,
    output: null,
    sessionId: null,
  };
  current = run;
  currentFinish = options.onFinish ?? null;
  const messages: Messages = new Map();

  // No shell: the prompt is one argument, so nothing in it can become a command.
  const child = spawn(
    config.claudePath,
    [
      "-p",
      options.prompt,
      "--output-format",
      "stream-json",
      "--verbose",
      // Before --allowedTools, which takes values until the next flag and would swallow the id.
      ...(options.resume ? ["--resume", options.resume] : []),
      // The saved analyses are outside the agent's folder (the user's QA Compass folder): without
      // this a run could neither read one nor save one. Whether it may write there is still decided
      // by the tools below — only the runs that save files are given the Edit rule.
      "--add-dir",
      analysesAccess().addDir,
      "--allowedTools",
      ...options.tools,
      "--disallowedTools",
      "PowerShell",
    ],
    // Without the .env's tokens: the run reads text other people wrote, and the commands it
    // starts read the file themselves (src/home.ts, environmentForClaude).
    {
      cwd: config.agentPath,
      env: environmentForClaude(),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      ...treeSpawnOptions(),
    },
  );
  currentChild = child;
  const timer = setTimeout(() => {
    finish(run, `${options.label} was stopped after ${RUN_TIMEOUT_MS / 60_000} minutes`);
    killTree(child);
  }, RUN_TIMEOUT_MS);

  let pending = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) applyEvent(run, line, options, messages);
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => (stderr += chunk));

  child.on("error", (error) => finish(run, `Could not start Claude Code (${config.claudePath}): ${error.message}`));
  child.on("close", (code) => {
    clearTimeout(timer);
    if (currentChild === child) currentChild = null;
    if (run.state === "running") {
      finish(
        run,
        code === 0 ? null : `Claude Code stopped (exit code ${code}). ${stderr.trim().split("\n").at(-1) ?? ""}`,
      );
    }
  });
  return run;
}

function finish(run: ClaudeRun, error: string | null): void {
  if (run.state !== "running") return;
  run.state = error ? "failed" : "succeeded";
  run.finishedAt = new Date().toISOString();
  if (error) run.error = error;
  // Only for the run holding the lock: applyEvent is also exercised against recorded lines, with
  // a run of its own that no registry is waiting on.
  if (run === current) {
    const done = currentFinish;
    currentFinish = null;
    done?.(run);
  }
}

/**
 * Stops the run from the page — the way out of a review that has gone the wrong way, before it
 * spends the rest of the viewer's limits. What it did so far is lost; a saved analysis stays as it
 * was, since `report:save` is its last step.
 */
export function stopRun(): ClaudeRun | null {
  const run = current;
  if (!run || run.state !== "running" || !currentChild) return null;
  const seconds = Math.round((Date.now() - Date.parse(run.startedAt)) / 1000);
  finish(run, `Stopped from the page after ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
  killTree(currentChild);
  return run;
}

// Claude Code starts the agent's commands as children of its own, which outlive it when only it is
// killed — so the whole tree goes (src/processTree.ts: taskkill /T on Windows, the process group
// elsewhere, which is why the child is spawned with treeSpawnOptions()).
function killTree(child: ChildProcess): void {
  if (child.pid) killProcessTree(child.pid);
  else child.kill();
}

// A run must not outlive the console: Ctrl+C in its terminal would otherwise leave a review spending
// the viewer's Claude limits with nobody left to see or stop it.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.once(signal, () => {
    if (currentChild) killTree(currentChild);
    process.exit(signal === "SIGINT" ? 130 : 143);
  });
}

/** Usage per message id: the CLI repeats a message's usage on every block of it. */
type Messages = Map<string, { input: number; output: number }>;

interface StreamEvent {
  type?: string;
  message?: { id?: string; content?: unknown; usage?: Usage };
  is_error?: boolean;
  result?: unknown;
  subtype?: unknown;
  usage?: Usage;
  duration_ms?: number;
  session_id?: string;
}

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

function read(usage: Usage): { input: number; output: number } {
  return {
    input: (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0),
    output: usage.output_tokens ?? 0,
  };
}

const THOUGHT_LENGTH = 220;

/**
 * One line of stream-json applied to the run: tool calls become steps, text between them the
 * latest thought, usage adds up per message, and the result ends the run. Exported so its parsing
 * can be checked against recorded lines without starting the CLI.
 */
export function applyEvent(run: ClaudeRun, line: string, options: StartOptions, messages: Messages): void {
  let event: StreamEvent;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  // Every event carries it, the first one included, so a run that fails later still has its id.
  if (event.session_id) run.sessionId = event.session_id;
  if (event.type === "assistant") {
    for (const part of (event.message?.content as { type?: string; name?: string; input?: unknown; text?: string }[]) ?? []) {
      if (part.type === "tool_use") {
        const step = options.describeStep?.(part.name ?? "", (part.input ?? {}) as { command?: unknown });
        if (step && step !== run.step) {
          run.step = step;
          run.steps.push({ label: step, at: new Date().toISOString() });
        }
      } else if (part.type === "text" && part.text?.trim()) {
        const text = part.text.replace(/\s+/g, " ").trim();
        run.thought = text.length > THOUGHT_LENGTH ? `${text.slice(0, THOUGHT_LENGTH).trimEnd()}…` : text;
      }
    }
    if (event.message?.id && event.message.usage) {
      messages.set(event.message.id, read(event.message.usage));
      run.usage = [...messages.values()].reduce(
        (total, each) => ({ input: total.input + each.input, output: total.output + each.output }),
        { input: 0, output: 0 },
      );
    }
  } else if (event.type === "result") {
    // The result's own totals are the CLI's final word; the running sum was the best until then.
    if (event.usage) run.usage = read(event.usage);
    if (typeof event.duration_ms === "number") run.durationMs = event.duration_ms;
    const answer = typeof event.result === "string" ? event.result : "";
    if (event.is_error) {
      finish(run, `${options.label} did not finish: ${String(event.result ?? event.subtype).slice(0, 300)}`);
      return;
    }
    // A run whose result is a file leaves its chatter behind; the page reads the file instead.
    run.output = options.savesFiles ? null : answer;
    finish(run, null);
  }
}

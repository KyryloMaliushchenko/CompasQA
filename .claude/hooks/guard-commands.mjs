#!/usr/bin/env node
/**
 * PreToolUse guard for this project's commands that change something other people can see,
 * or that move a baseline. The skills already say "ask first"; this makes it a property of
 * the harness instead of the prompt: Claude Code shows a confirmation for these commands even
 * when a skill's allowed-tools pre-approves them.
 *
 * Prints a "permissionDecision": "ask" for a guarded command and nothing otherwise (the normal
 * permission flow applies). It never denies, and it stays out of the way on malformed input.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);

let command = "";
try {
  command = JSON.parse(Buffer.concat(chunks).toString("utf8"))?.tool_input?.command ?? "";
} catch {
  process.exit(0);
}

// Every command of ours in the command line, also inside `cd x && …` chains: `qa-compass <command>
// <args>` however it is started (`qa-compass.cmd`, `npx qa-compass`, `node bin/qa-compass.mjs`),
// and the older `npm run <command> -- <args>`, with npm's own flags (`npm run --silent jira:bug …`)
// — a command copied from an old note must still be stopped.
const INVOCATION =
  /\b(?:npm(?:\.cmd)?\s+run(?:-script)?\s+(?:--?[\w-]+\s+)*|qa-compass(?:\.cmd|\.ps1|\.mjs)?\s+)([\w:-]+)([^;&|\n]*)/g;
const invocations = [...String(command).matchAll(INVOCATION)].map((match) => ({ script: match[1], args: match[2] ?? "" }));

const has = (args, flag) => new RegExp(`(^|\\s)${flag}(\\s|=|$)`).test(args);
/** The value a flag was given, so a reason can name the issue a command would write to. */
const valueOf = (args, flag) => new RegExp(`(^|\\s)${flag}[\\s=]+(\\S+)`).exec(args)?.[2] ?? null;

/**
 * What a cycle file would actually create, read from the file the command names.
 *
 * Without this the confirmation shows a path, not a plan: "creates a test cycle" tells you
 * nothing about whether a *test plan* is about to appear in QMetry too, or how many cases go in.
 * Anything unreadable falls back to the plain reason — the hook must never block on its own bugs.
 */
function describeCycleFile(args) {
  try {
    const file = args
      .split(/\s+/)
      .map((arg) => arg.replace(/^["']|["']$/g, ""))
      .find((arg) => /\.json$/i.test(arg) && !arg.startsWith("--"));
    if (!file) return "";

    const input = JSON.parse(readFileSync(file, "utf8"));
    const cases = Array.isArray(input.testCaseKeys) ? input.testCaseKeys.length : 0;
    const parts = [`cycle "${String(input.summary ?? "").slice(0, 60)}" with ${cases} test case(s)`];

    if (input.testPlan?.key) parts.push(`into the EXISTING test plan ${input.testPlan.key}`);
    else if (input.testPlan?.summary)
      parts.push(`into the test plan "${String(input.testPlan.summary).slice(0, 60)}" (created unless one already carries that name)`);
    else parts.push("no test plan");

    if (input.priority) parts.push(`priority ${String(input.priority).slice(0, 20)}`);

    if (Array.isArray(input.linkToIssues) && input.linkToIssues.length) {
      parts.push(
        `linked to ${input.linkToIssues.join(", ")} — which also adds every test case already linked to those issues`,
      );
    }
    return `: ${parts.join(", ")}`;
  } catch {
    return "";
  }
}

/**
 * The user's .env, where src/home.ts puts it: QA_COMPASS_HOME, else ~/.qa-compass. Repeated here
 * rather than imported because a hook runs on every command and must start without TypeScript.
 */
function compassEnvFile() {
  const chosen = process.env.QA_COMPASS_HOME?.trim();
  const home = chosen ? resolve(chosen.replace(/^~(?=$|[\\/])/, homedir())) : join(homedir(), ".qa-compass");
  return join(home, ".env");
}

/**
 * Which environment a UI run would touch.
 *
 * Named in the reason because "runs the UI suite" is not something anyone can judge, while
 * "creates and deletes data on the test environment" is. Only APP_BASE_URL is read; nothing
 * else in .env is looked at, and an unreadable file falls back rather than blocking.
 */

function uiTarget() {
  try {
    const match = readFileSync(compassEnvFile(), "utf8").match(/^APP_BASE_URL=(.+)$/m);
    return match?.[1]?.trim() || "the configured environment";
  } catch {
    return "the configured environment";
  }
}

/** The words of an argument string, quotes taken off. */
function words(args) {
  return args
    .trim()
    .split(/ +/)
    .map((word) => word.replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

/** What `automation:set <action> <keys…>` would change, and where. */
function describeAutomationSet(args) {
  const [action = "", ...keys] = words(args).filter((word) => word !== "--");
  const cases = keys.join(", ") || "the cases named";
  switch (action) {
    case "propose":
      return `proposes ${cases} for automation — QMetry's "Automated" field becomes "In progress", which the team sees`;
    case "withdraw":
    case "decline":
      return `sets QMetry's "Automated" field of ${cases} to "No automation"${action === "decline" ? " and removes them from automation/approved.json" : ""}`;
    case "approve":
      return `approves ${cases} for automation in automation/approved.json — commit it for other consoles to see`;
    case "mark-automated":
      return `marks ${cases} "Automated" in QMetry — a claim, for the whole team, that a committed test covers each`;
    default:
      return "changes the automation flow of test cases";
  }
}

const RULES = [
  {
    // Unconditional: there is no flag that makes a run safe.
    // The suite drives a real browser against an environment the team shares, and from the
    // first data-creating test onwards it leaves and removes content there.
    script: "ui",
    when: () => true,
    reason: () =>
      `runs the UI regression suite against ${uiTarget()} — a shared environment where the suite ` +
      "creates and deletes the data its tests make",
  },
  // The automation flow. Each names what it moves, because "automation:set approve" says nothing
  // about whether the next thing to change is a QMetry field the team sees or a file in this repo.
  { script: "automation:set", when: () => true, reason: describeAutomationSet },
  {
    script: "automation:try",
    when: () => true,
    reason: (args) => {
      const spec = words(args).find((word) => word.endsWith(".spec.ts")) ?? "a spec";
      const times = valueOf(args, "--repeat") ?? "3";
      return `runs ${spec} ${times} times on ${valueOf(args, "--env") ?? "the environment named"} — it creates and deletes the data its tests make there`;
    },
  },
  {
    script: "automation:run",
    when: () => true,
    reason: (args) =>
      `runs the whole UI suite on ${has(args, "--nightly") ? "the nightly environment" : (valueOf(args, "--env") ?? "the environment named")}, ` +
      "creating and deleting the data its tests make there" +
      (has(args, "--no-publish") ? "" : ", and publishes the result on the automation-results branch every tester's console reads"),
  },
  { script: "automation:stop", when: () => true, reason: "stops the UI suite run going on this machine — nothing of it is published" },
  {
    script: "automation:schedule",
    when: () => true,
    reason: (args) =>
      has(args, "--off")
        ? "removes the nightly UI suite run from this computer's scheduler (Task Scheduler, or the crontab on macOS and Linux)"
        : `schedules the whole UI suite every day at ${valueOf(args, "--at") ?? "?"} on ${valueOf(args, "--env") ?? "?"} on this computer, publishing each result`,
  },
  {
    script: "automation:publish",
    when: () => true,
    reason: "pushes the latest UI suite run to the automation-results branch every tester's console reads",
  },
  { script: "jira:bug", when: (args) => !has(args, "--dry-run"), reason: "files a real Jira bug the team will see" },
  { script: "jira:append-ac", when: (args) => !has(args, "--dry-run"), reason: "writes acceptance criteria into a Jira ticket" },
  {
    script: "jira:report-questions",
    when: (args) => !has(args, "--dry-run"),
    reason: "comments the analysis' open questions on a Jira story, where the whole team sees them",
  },
  { script: "qmetry:create", when: (args) => !has(args, "--dry-run"), reason: "creates real test cases in QMetry" },
  {
    script: "jira:qa-subtasks",
    when: (args) => !has(args, "--dry-run"),
    // Creating sub-tasks and moving a status are two different claims about someone's work, and
    // the command line shows only a story key — so the reason says which of the two this is.
    reason: (args) =>
      has(args, "--design-done")
        ? "moves the QA design sub-task of a Jira story to its done status"
        : "creates the two QA sub-tasks on a Jira story, assigns them to you and moves both to in progress",
  },
  {
    script: "qmetry:create-cycle",
    when: (args) => !has(args, "--dry-run"),
    reason: (args) => `creates in QMetry${describeCycleFile(args) || " a real test cycle, and a test plan if the file asks for one"}`,
  },
  { script: "qmetry:cycle-unlink", when: (args) => !has(args, "--dry-run"), reason: "removes test cases from a test cycle the team sees" },
  { script: "jira:report-cycle", when: (args) => !has(args, "--dry-run"), reason: "comments on a Jira story and writes into the QA sub-task" },
  {
    script: "jira:report-run",
    when: (args) => !has(args, "--dry-run"),
    reason: (args) => {
      // The sub-task is a second issue the comment and the attachment land on — naming it is the
      // difference between confirming one write and confirming two.
      const subtask = valueOf(args, "--execution-subtask");
      return (
        `comments the test run result on a Jira story${subtask ? ` and on ${subtask}` : ""}` +
        (has(args, "--no-report") ? "" : ` and attaches the HTML test report to ${subtask ? "each" : "it"}`)
      );
    },
  },
];

const hits = invocations.flatMap(({ script, args }) =>
  RULES.filter((rule) => rule.script === script && rule.when(args)).map(
    (rule) => `${script} ${typeof rule.reason === "function" ? rule.reason(args) : rule.reason}`,
  ),
);

if (hits.length) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: `Needs your confirmation: ${hits.join("; ")}.`,
      },
    }),
  );
}
process.exit(0);

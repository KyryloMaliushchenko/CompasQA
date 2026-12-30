import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import {
  AgentCommandError,
  isIssueKey,
  isQmetryKey,
  readAgentCommandFile,
  runAgentCommand,
  type AgentCommand,
} from "./agent.ts";
import { isReviewKind, startAnalysis } from "./analysisRun.ts";
import { AskInputError, askThread, startAsk } from "./askRun.ts";
import { analysisToCsv, readSavedAnalysis } from "../../../src/caseExport.ts";
import { parseIdList } from "../../../src/testcases.ts";
import { servicesHealth } from "./health.ts";
import { UPLOAD_BODY_LIMIT } from "./csvUpload.ts";
import { addProject, checkTool, connectFigma, connectJira, importCsv, onboardingStatus, saveSettings, SetupCommandError, SetupInputError } from "./onboarding.ts";
import { ClaudeBusyError, ClaudeUnavailableError, claudeProblem, currentRun, stopRun } from "./claudeRun.ts";
import { isSkillId, listSkills, SkillInputError, startSkill } from "./skillRun.ts";
import { folders } from "./compassFolder.ts";
import { REPORTS_PATH, securityHeaders } from "./securityHeaders.ts";
import { accessControl, hasKey } from "./access.ts";
import { readOrCreateConsoleKey } from "../../../src/consoleKey.ts";
import { config } from "./config.ts";
import {
  commentQuestions,
  createCycle,
  createTestCases,
  ensureQaSubtasks,
  scheduleNightly,
  setAutomation,
  startSuite,
  stopSuite,
  reportRun,
  unlinkCycleCases,
  WriteBusyError,
  WriteCommandError,
  WriteInputError,
} from "./writes.ts";

const HOST = "127.0.0.1";
const PORT = 3101;
// Vite's port while the page is being developed (web/vite.config.ts); the built page is served
// from PORT by this server itself.
const DEV_PAGE_PORT = 5273;
// The built page (`npm run build` in web/, or `qa-compass console`, which builds it when needed).
const PAGE_DIST = fileURLToPath(new URL("../../web/dist/", import.meta.url));

const app = express();

// Every request must name this machine as the page does — the dev page through Vite's proxy or the
// built page here. A site that rebinds its own name to 127.0.0.1 can reach this port from a browser,
// but its requests carry its own name in Host, so even the read-only routes (a story's requirements,
// test results) never answer it.
const PAGE_HOSTS = new Set([`localhost:${DEV_PAGE_PORT}`, `127.0.0.1:${PORT}`, `localhost:${PORT}`]);
app.use((req: Request, res: Response, next: NextFunction) => {
  if (PAGE_HOSTS.has(req.get("Host") ?? "")) return next();
  res.status(403).json({ error: "This server answers QA Compass on this machine only." });
});

// What the browser may run: the page's own scripts only, and nothing at all in a saved report.
app.use(securityHeaders);

// Who may use the API: a browser holding this user's key (access.ts). The Host check above stops
// other sites; this stops other accounts on the same machine, which reach 127.0.0.1 too.
const CONSOLE_KEY = readOrCreateConsoleKey(folders.consoleKey);
app.use(accessControl(CONSOLE_KEY));

// The bodies this server takes are lists of row numbers and a folder path, so the limit is small on
// purpose: nothing here has a reason to accept a payload — except CSV exports sent to be imported.
// That one route takes files, and refuses a request from anywhere but this page before reading one.
const smallBodies = express.json({ limit: "16kb" });
const csvUploads = express.json({ limit: UPLOAD_BODY_LIMIT });
app.use("/api/csv-import", (req: Request, res: Response, next: NextFunction) => {
  if (fromThisPage(req)) return next();
  res.status(403).json({ error: "This can only be done from QA Compass." });
});
app.use((req: Request, res: Response, next: NextFunction) => (req.path === "/api/csv-import" ? csvUploads : smallBodies)(req, res, next));

// The server is up, and how Jira and QMetry last answered the agent (health.ts) — read by the
// header every few seconds, so it costs nothing: no service is asked. Without the key it says only
// that the server is up, which is what `qa-compass console` asks before starting a second one.
app.get("/api/health", (req, res) => {
  res.json(hasKey(req, CONSOLE_KEY) ? { ok: true, services: servicesHealth() } : { ok: true, locked: true });
});

/**
 * Where the commands this page hands over have to be run. The skills live in the agent's
 * `.claude/skills/`, so a Claude Code opened on *this* repository does not have them — which the
 * page cannot say without knowing the path.
 *
 * It is a local path on the viewer's own machine, sent to a page only the viewer can open (the
 * server binds to 127.0.0.1 and answers no other origin). That is a different thing from the
 * local paths kept out of error messages, which are noise in somebody else's stack trace.
 */
app.get("/api/setup", (_req, res) => {
  res.json({ agentPath: config.agentPath, claudePath: config.claudePath, claudeProblem: claudeProblem() });
});

// Setting QA Compass up: what is missing, and the forms that fill it in (onboarding.ts). Each form
// is checked against the service before anything is kept, and only this page may send one.
app.get("/api/onboarding", async (_req, res) => {
  try {
    res.json(await onboardingStatus());
  } catch (error) {
    if (!(error instanceof SetupCommandError)) throw error;
    res.status(502).json({ error: error.message });
  }
});

function setupRoute(handler: (body: Record<string, unknown>) => unknown) {
  return async (req: Request, res: Response) => {
    if (!fromThisPage(req)) {
      res.status(403).json({ error: "This can only be done from QA Compass." });
      return;
    }
    try {
      res.json(await handler(((req.body ?? {}) as Record<string, unknown>)));
    } catch (error) {
      if (error instanceof SetupInputError) res.status(400).json({ error: error.message });
      else if (error instanceof SetupCommandError) res.status(502).json({ error: error.message });
      else throw error;
    }
  };
}

app.post("/api/onboarding/jira", setupRoute(connectJira));
app.post("/api/onboarding/project", setupRoute(addProject));
app.post("/api/onboarding/figma", setupRoute(connectFigma));
app.post("/api/onboarding/settings", setupRoute(saveSettings));
app.post("/api/tool-check", setupRoute(checkTool));
app.post("/api/csv-import", setupRoute(importCsv));

// Every route runs one agent command for one issue key, and answers the same way.
function agentRoute(command: AgentCommand) {
  return async (req: Request<{ key: string }>, res: Response) => {
    const key = req.params.key.toUpperCase();
    if (!isIssueKey(key)) {
      res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
      return;
    }
    try {
      res.json(await runAgentCommand(command, [key]));
    } catch (error) {
      if (!(error instanceof AgentCommandError)) throw error;
      res.status(error.status === 404 ? 404 : 502).json({ error: error.message, status: error.status });
    }
  };
}

app.get("/api/issue/:key", agentRoute("jira:issue"));
app.get("/api/issue/:key/test-cases", agentRoute("cases:story"));
app.get("/api/issue/:key/test-runs", agentRoute("runs:story"));
app.get("/api/issue/:key/analysis", agentRoute("analysis:status"));
// The saved analysis in full: the open questions and the suggested test cases themselves, which
// the card lets the viewer tick. The summary route stays, because the overview shows only counts.
app.get("/api/issue/:key/analysis/detail", agentRoute("analysis:detail"));
// The suggested test cases as CSV, one row per step, for importing them into any tool. Read from the
// saved analysis by the agent's own exporter; nothing leaves this machine but the download.
app.get("/api/issue/:key/analysis/export.csv", (req: Request<{ key: string }>, res: Response) => {
  const key = req.params.key.toUpperCase();
  if (!isIssueKey(key)) {
    res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
    return;
  }
  const only = typeof req.query["only"] === "string" && req.query["only"] ? req.query["only"] : null;
  let csv: string;
  try {
    csv = analysisToCsv(readSavedAnalysis(key), only === null ? undefined : parseIdList(only, "only"));
  } catch (error) {
    res.status(404).json({ error: error instanceof Error ? error.message.split("\n")[0] : String(error) });
    return;
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${key}.testcases.csv"`);
  res.send(csv);
});
// The story's life in Jira, newest first: status moves, edits, plans and comments.
app.get("/api/issue/:key/history", agentRoute("jira:history"));
// Where the story's test cases stand in the automation flow, for the "Automate" checkboxes.
app.get("/api/issue/:key/automation", agentRoute("automation:story"));

// The suite owner's queue of proposals. Anyone else gets {owner: false}: the agent decides who
// the owner is, from its project profile and the token it runs with.
app.get("/api/automation/queue", async (_req, res) => {
  try {
    res.json(await runAgentCommand("automation:queue", []));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(502).json({ error: error.message, status: error.status });
  }
});

// The UI suite's last runs as published to the agent's automation-results branch, plus — on the
// machine that runs the suite — the run going on now and a finished one not published yet.
app.get("/api/automation/results", async (_req, res) => {
  try {
    res.json(await runAgentCommand("automation:results", []));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(502).json({ error: error.message, status: error.status });
  }
});

// The owner's run controls: who may use them, what is running, the nightly task. Anyone else gets
// {isOwner: false} and sees no controls.
app.get("/api/automation/runner", async (_req, res) => {
  try {
    res.json(await runAgentCommand("automation:runner", []));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(502).json({ error: error.message, status: error.status });
  }
});

// Starting, stopping and scheduling the suite — each changes what happens on a shared environment,
// so each is behind the same guard as every write, and the agent refuses anyone but the owner.
app.post("/api/automation/run", async (req: Request, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "This can only be done from QA Compass." });
    return;
  }
  try {
    res.json(await startSuite(((req.body ?? {}) as Record<string, unknown>)["environment"]));
  } catch (error) {
    sendWriteFailure(res, error);
  }
});
app.post("/api/automation/stop", async (req: Request, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "This can only be done from QA Compass." });
    return;
  }
  try {
    res.json(await stopSuite());
  } catch (error) {
    sendWriteFailure(res, error);
  }
});
app.post("/api/automation/nightly", async (req: Request, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "This can only be done from QA Compass." });
    return;
  }
  try {
    res.json(await scheduleNightly((req.body ?? {}) as Record<string, unknown>));
  } catch (error) {
    sendWriteFailure(res, error);
  }
});

// Proposing a case for automation, or deciding on one. Behind the same guard as every write.
app.post("/api/automation", async (req: Request, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "This can only be done from QA Compass." });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  try {
    res.json(await setAutomation(body["action"], body["keys"]));
  } catch (error) {
    sendWriteFailure(res, error);
  }
});

// How the story's summary, description and AC changed after a moment — the page passes the time
// its saved analysis was written, to say when that analysis was written against older text.
// `since` must be an ISO time as analysis:detail reports it: a free string here would reach the
// agent's argument list, and a time is all the command takes.
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
app.get("/api/issue/:key/requirement-changes", async (req: Request<{ key: string }>, res: Response) => {
  const key = req.params.key.toUpperCase();
  const since = String(req.query["since"] ?? "");
  if (!isIssueKey(key)) {
    res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
    return;
  }
  if (!ISO_TIME.test(since) || Number.isNaN(Date.parse(since))) {
    res.status(400).json({ error: `Not a time to compare with: ${since}` });
    return;
  }
  try {
    res.json(await runAgentCommand("jira:requirement-changes", [key, "--since", since]));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(error.status === 404 ? 404 : 502).json({ error: error.message, status: error.status });
  }
});

// What an executed QMetry cycle produced — the counts, the cases that did not pass, the bugs, and
// whether the run is complete. Read-only, and the facts the Test runs stage makes the viewer read
// before it lets them comment the run on a story.
app.get("/api/cycle/:key/results", async (req: Request<{ key: string }>, res: Response) => {
  const key = req.params.key.toUpperCase();
  if (!isQmetryKey(key)) {
    res.status(400).json({ error: `Not a QMetry cycle key: ${req.params.key}` });
    return;
  }
  try {
    res.json(await readAgentCommandFile("qmetry:cycle-results", [key]));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(error.status === 404 ? 404 : 502).json({ error: error.message, status: error.status });
  }
});

// QMetry's folder trees, so the page can offer real folders instead of asking for an id. Cycles,
// plans and test cases each have their own tree. The project's tree has over a thousand folders,
// so a search term is required rather than optional: the whole list helps nobody choose.
const FOLDER_KINDS = new Set(["case", "cycle", "plan"]);

app.get("/api/folders", async (req: Request, res: Response) => {
  const kind = String(req.query["kind"] ?? "case");
  const match = String(req.query["match"] ?? "").trim();
  if (!FOLDER_KINDS.has(kind)) {
    res.status(400).json({ error: `Not a folder tree: ${kind}` });
    return;
  }
  if (match.length < 2) {
    res.status(400).json({ error: "Type at least two characters to search the folders." });
    return;
  }
  // The agent would read it as an option, not as text to search for.
  if (match.startsWith("-")) {
    res.status(400).json({ error: "A folder search cannot start with a dash." });
    return;
  }
  try {
    res.json(await runAgentCommand("qmetry:folders", ["--kind", kind, "--match", match, "--json"]));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(502).json({ error: error.message, status: error.status });
  }
});

// The viewer's own QA work in the agent's default project, and what of it is unfinished: no key
// to check, the same errors.
app.get("/api/attention", async (_req, res) => {
  try {
    res.json(await runAgentCommand("qa:attention", []));
  } catch (error) {
    if (!(error instanceof AgentCommandError)) throw error;
    res.status(502).json({ error: error.message, status: error.status });
  }
});

// The user's saved analysis reports (HTML and their stylesheets), read-only. Only this folder:
// express.static refuses paths that climb out of it, and never serves dotfiles.
app.use(
  REPORTS_PATH,
  express.static(folders.analyses, { dotfiles: "deny", index: false }),
);

// Starting an analysis spends the viewer's Claude limits, so it is accepted from this page only.
// Another site cannot send a custom header without a CORS preflight, which this server never
// answers; the Origin and Host checks shut out other sites and DNS rebinding as well.
// Exact values, no patterns: the page in development (Vite, proxying to this server) and the built
// page this server serves itself, under either name of this machine.
const PAGE_ORIGINS = new Set([
  `http://localhost:${DEV_PAGE_PORT}`,
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`,
]);

function fromThisPage(req: Request): boolean {
  return (
    req.get("X-QA-Pipeline") === "run" &&
    PAGE_ORIGINS.has(req.get("Origin") ?? "") &&
    PAGE_HOSTS.has(req.get("Host") ?? "")
  );
}

app.post("/api/issue/:key/analysis/run", (req: Request<{ key: string }>, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "An analysis can only be started from QA Compass." });
    return;
  }
  const key = req.params.key.toUpperCase();
  if (!isIssueKey(key)) {
    res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
    return;
  }
  // Which review, by name. The prompt itself is built in analysisRun.ts from a fixed table, so
  // nothing the browser sent is ever part of what Claude Code is asked to do.
  const review = (req.body as { review?: unknown })?.review ?? "standard";
  if (!isReviewKind(review)) {
    res.status(400).json({ error: `Not a review this page can start: ${String(review)}` });
    return;
  }
  try {
    res.status(202).json(startAnalysis(key, review));
  } catch (error) {
    if (error instanceof ClaudeUnavailableError) {
      res.status(503).json({ error: error.message });
    } else if (error instanceof ClaudeBusyError) {
      res.status(409).json({ error: error.message, run: currentRun() });
    } else {
      throw error;
    }
  }
});

// One Claude Code run at a time, whichever started it — a review or a skill.
app.get("/api/run", (_req, res) => {
  res.json(currentRun());
});

// Stopping a run saves the viewer's limits, but it still changes what the server is doing, so it
// gets the same guard as starting one: no other site gets to end somebody's review.
app.post("/api/run/stop", (req, res) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "A run can only be stopped from QA Compass." });
    return;
  }
  const run = stopRun();
  if (!run) {
    res.status(409).json({ error: "Nothing is running." });
    return;
  }
  res.json(run);
});

// The skills this page may start, without the tool lists, which are the server's business.
app.get("/api/skills", (_req, res) => {
  res.json(listSkills());
});

// Starting one spends the viewer's Claude limits, so it gets the same guard as a review.
app.post("/api/skills/:id/run", (req, res) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "A skill can only be started from QA Compass." });
    return;
  }
  const id = req.params.id;
  if (!isSkillId(id)) {
    res.status(400).json({ error: `Not a skill this page can start: ${id}` });
    return;
  }
  try {
    res.status(202).json(startSkill(id, (req.body as { input?: unknown })?.input));
  } catch (error) {
    if (error instanceof SkillInputError) {
      res.status(400).json({ error: error.message });
    } else if (error instanceof ClaudeUnavailableError) {
      res.status(503).json({ error: error.message });
    } else if (error instanceof ClaudeBusyError) {
      res.status(409).json({ error: error.message, run: currentRun() });
    } else {
      throw error;
    }
  }
});

// The questions asked about one story so far, with the session a follow-up continues. Kept in
// the server's memory, so the panel is still there after a reload and the thread does not
// restart every time somebody switches story and comes back.
app.get("/api/issue/:key/ask", (req: Request<{ key: string }>, res: Response) => {
  const key = req.params.key.toUpperCase();
  if (!isIssueKey(key)) {
    res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
    return;
  }
  res.json(askThread(key));
});

// Asking spends the viewer's Claude limits, so it is guarded like a review — and it only reads,
// which is why it can run headless at all (see askRun.ts).
app.post("/api/issue/:key/ask", (req: Request<{ key: string }>, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "A question can only be asked from QA Compass." });
    return;
  }
  try {
    res.status(202).json(startAsk(req.params.key, (req.body as { question?: unknown })?.question));
  } catch (error) {
    if (error instanceof AskInputError) {
      res.status(400).json({ error: error.message });
    } else if (error instanceof ClaudeUnavailableError) {
      res.status(503).json({ error: error.message });
    } else if (error instanceof ClaudeBusyError) {
      res.status(409).json({ error: error.message, run: currentRun() });
    } else {
      throw error;
    }
  }
});

/**
 * A route that changes something in Jira or QMetry. It gets the same guard as starting an
 * analysis — and needs it more: a run only spends this viewer's Claude limits, while these write
 * where the whole team looks. The page asks the viewer first; this makes sure the request came
 * from the page at all.
 */
function writeRoute(handler: (key: string, body: Record<string, unknown>) => Promise<unknown>) {
  return async (req: Request<{ key: string }>, res: Response) => {
    if (!fromThisPage(req)) {
      res.status(403).json({ error: "This can only be done from QA Compass." });
      return;
    }
    const key = req.params.key.toUpperCase();
    if (!isIssueKey(key)) {
      res.status(400).json({ error: `Not a Jira issue key: ${req.params.key}` });
      return;
    }
    try {
      res.json(await handler(key, (req.body ?? {}) as Record<string, unknown>));
    } catch (error) {
      sendWriteFailure(res, error);
    }
  };
}

/** The same answers for every write, wherever the key in the path came from. */
function sendWriteFailure(res: Response, error: unknown): void {
  if (error instanceof WriteInputError) {
    res.status(400).json({ error: error.message });
  } else if (error instanceof WriteBusyError) {
    res.status(409).json({ error: error.message });
  } else if (error instanceof WriteCommandError) {
    res.status(error.status === 404 ? 404 : 502).json({ error: error.message, status: error.status });
  } else {
    throw error;
  }
}

// The suggested test cases the viewer ticked, created in the QMetry folder the viewer named.
app.post(
  "/api/issue/:key/test-cases",
  writeRoute((key, body) =>
    createTestCases(key, body["ids"], typeof body["folderPath"] === "string" ? body["folderPath"] : ""),
  ),
);

// The open questions the viewer ticked, commented on the story. The page sends which, never what.
app.post("/api/issue/:key/questions", writeRoute((key, body) => commentQuestions(key, body["ids"])));

// The story's missing QA sub-tasks, created from the project's own convention. Nothing to send:
// which sub-tasks a project keeps, and what they are called, is the agent's to know.
app.post("/api/issue/:key/qa-subtasks", writeRoute((key) => ensureQaSubtasks(key)));

// A QMetry test cycle built from the story's test cases, in the folder and plan the viewer named.
app.post(
  "/api/issue/:key/cycle",
  writeRoute((key, body) =>
    createCycle(key, {
      testCaseKeys: body["testCaseKeys"],
      summary: body["summary"],
      folderId: body["folderId"],
      priority: body["priority"],
      plan: body["plan"],
      executionSubtask: typeof body["executionSubtask"] === "string" ? body["executionSubtask"] : undefined,
      reportToJira: body["reportToJira"] !== false,
      dryRun: body["dryRun"] === true,
    }),
  ),
);

/**
 * Test cases taken back out of a cycle — keyed by the cycle, which is not a Jira issue, so it
 * cannot use writeRoute. Same guard, same answers.
 *
 * It exists because creating a cycle does not do what the ticking suggests: linking the cycle to
 * the story makes QMetry add every case linked to that story, so a cycle built from a chosen few
 * comes out holding all of them. The page reports what really landed and offers to undo that part.
 */
app.post("/api/cycle/:key/unlink", async (req: Request<{ key: string }>, res: Response) => {
  if (!fromThisPage(req)) {
    res.status(403).json({ error: "This can only be done from QA Compass." });
    return;
  }
  const key = req.params.key.toUpperCase();
  if (!isQmetryKey(key)) {
    res.status(400).json({ error: `Not a QMetry cycle key: ${req.params.key}` });
    return;
  }
  try {
    res.json(await unlinkCycleCases(key, (req.body as { testCaseKeys?: unknown })?.testCaseKeys));
  } catch (error) {
    sendWriteFailure(res, error);
  }
});

// An executed cycle's result, commented on the story and on its QA execution sub-task.
app.post(
  "/api/issue/:key/run-report",
  writeRoute((key, body) =>
    reportRun(key, String(body["cycleKey"] ?? ""), {
      executionSubtask: typeof body["executionSubtask"] === "string" ? body["executionSubtask"] : undefined,
      // Attaching the HTML report is the default; the page says so and can turn it off.
      withReport: body["withReport"] !== false,
    }),
  ),
);

// The built page, when there is one: this server then is the whole console on one port. Anything
// under /api that no route answered stays a JSON 404 rather than becoming the page.
if (existsSync(join(PAGE_DIST, "index.html"))) {
  app.use(express.static(PAGE_DIST, { dotfiles: "deny", index: "index.html" }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" || req.path.startsWith("/api/")) return next();
    res.sendFile(join(PAGE_DIST, "index.html"));
  });
}
app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "No such API route." });
});

// Anything that got this far is a bug or a malformed request body; the page reads JSON, so an
// HTML error page from Express would reach it as "the server is not reachable".
app.use((error: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
  console.error(error);
  if (res.headersSent) return;
  res.status(error.status ?? 500).json({ error: error.status ? error.message : "The server failed to answer." });
});

app.listen(PORT, HOST, () => {
  console.log(`Server listening on http://${HOST}:${PORT}`);
  if (existsSync(join(PAGE_DIST, "index.html"))) console.log(`QA Compass: http://${HOST}:${PORT}`);
  console.log(`QA agent: ${config.agentPath}`);
});

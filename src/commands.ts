/**
 * Every command QA Compass offers, and the script in src/scripts/ behind it — the one list. The
 * `qa-compass` CLI runs from it (src/cli.ts), the skills and the console name commands from it,
 * and a unit test refuses a script with no command or a command with no script.
 *
 * Names keep the `area:verb` form they always had, so `qa-compass jira:issue PROJ-1` is the old
 * `npm run jira:issue -- PROJ-1` from any folder, without npm's banner on stdout.
 */
export const SCRIPT_COMMANDS = {
  "analysis:detail": "analysis-detail.ts",
  "analysis:status": "analysis-status.ts",
  "automation:case": "automation-case.ts",
  "automation:publish": "automation-publish.ts",
  "automation:queue": "automation-queue.ts",
  "automation:results": "automation-results.ts",
  "automation:run": "automation-run.ts",
  "automation:runner": "automation-runner.ts",
  "automation:schedule": "automation-schedule.ts",
  "automation:set": "automation-set.ts",
  "automation:stop": "automation-stop.ts",
  "automation:story": "automation-story.ts",
  "automation:try": "automation-try.ts",
  console: "console.ts",
  "cases:export": "cases-export.ts",
  "cases:import": "cases-import.ts",
  "cases:story": "cases-story.ts",
  "confluence:fetch": "fetch-confluence-page.ts",
  "confluence:page": "get-confluence-page.ts",
  "confluence:search": "search-confluence.ts",
  "docs:html": "render-doc.ts",
  "figma:fetch": "fetch-figma-frame.ts",
  "jira:append-ac": "append-acceptance-criteria.ts",
  "jira:attachment": "fetch-jira-attachment.ts",
  "jira:bug": "create-bug-report.ts",
  "jira:children": "get-jira-children.ts",
  "jira:fetch": "fetch-jira-issue.ts",
  "jira:history": "jira-history.ts",
  "jira:issue": "get-jira-issue.ts",
  "jira:qa-subtasks": "ensure-qa-subtasks.ts",
  "jira:report-cycle": "report-cycle-to-jira.ts",
  "jira:report-questions": "report-questions-to-jira.ts",
  "jira:report-run": "report-run-to-jira.ts",
  "jira:report-testcases": "report-testcases-to-jira.ts",
  "jira:requirement-changes": "jira-requirement-changes.ts",
  "jira:search-bugs": "search-jira-bugs.ts",
  "paths": "paths.ts",
  "project:init": "project-init.ts",
  "qa:attention": "qa-attention.ts",
  "qa:my-stories": "qa-my-stories.ts",
  "qmetry:by-tickets": "qmetry-testcases-by-tickets.ts",
  "qmetry:cases": "list-qmetry-testcases.ts",
  "qmetry:create": "create-qmetry-testcase.ts",
  "qmetry:create-cycle": "create-qmetry-cycle.ts",
  "qmetry:cycle-results": "qmetry-cycle-results.ts",
  "qmetry:cycle-unlink": "qmetry-cycle-unlink.ts",
  "qmetry:folder": "qmetry-folder.ts",
  "qmetry:folders": "list-qmetry-folders.ts",
  "qmetry:set-status": "set-qmetry-testcase-status.ts",
  "report:save": "save-report.ts",
  "runs:story": "runs-story.ts",
  "setup:check": "setup-check.ts",
  "setup:status": "setup-status.ts",
  "tool:check": "tool-check.ts",
} as const satisfies Record<string, `${string}.ts`>;

/**
 * Commands that are the Playwright CLI on the UI suite's config rather than a script of ours.
 * `{config}` is replaced by the config's absolute path, so they work from any folder too.
 */
export const PLAYWRIGHT_COMMANDS = {
  ui: ["test", "--config", "{config}"],
  "ui:headed": ["test", "--config", "{config}", "--headed"],
  "ui:report": ["show-report", "{runs}/_playwright"],
  "ui:codegen": ["codegen"],
} as const satisfies Record<string, readonly string[]>;

export type ScriptCommand = keyof typeof SCRIPT_COMMANDS;
export type PlaywrightCommand = keyof typeof PLAYWRIGHT_COMMANDS;
export type CommandName = ScriptCommand | PlaywrightCommand;

export function isScriptCommand(name: string): name is ScriptCommand {
  return Object.hasOwn(SCRIPT_COMMANDS, name);
}

export function isPlaywrightCommand(name: string): name is PlaywrightCommand {
  return Object.hasOwn(PLAYWRIGHT_COMMANDS, name);
}

/** What `qa-compass --help` groups the commands under, by the part before the colon. */
export const COMMAND_AREAS: Record<string, string> = {
  jira: "Jira: read stories, report back, file bugs",
  confluence: "Confluence: read and search pages",
  figma: "Figma: render a frame (only when asked)",
  cases: "Test cases, in whichever tool the project uses",
  runs: "Test runs, in whichever tool the project uses",
  qmetry: "QMetry: test cases, folders, cycles, results",
  qa: "Your QA work across stories",
  analysis: "Saved analyses",
  report: "Saved analyses",
  automation: "The UI suite: approvals, runs, results",
  ui: "The UI suite through Playwright",
  project: "Project profiles",
  setup: "Setting up: what is missing, and whether a connection works",
  tool: "Your test management tool: what QA Compass can really do with it",
  paths: "Your QA Compass folder",
  docs: "Documentation",
  console: "The console: your stories in the browser",
};

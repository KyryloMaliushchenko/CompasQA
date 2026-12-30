# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**QA Compass** is two things: the **agent** at the repository root (the commands, the skills, the UI
suite framework — this file) and the **console** in `console/`, a local web page that runs the
agent's commands and shows what they return (`console/CLAUDE.md`). The console finds the agent at
the repository root by itself.

## Commands

```bash
npm install          # install dependencies — the agent and the console (npm workspaces: console/server, console/web)
npm link             # once: puts the `qa-compass` command on PATH (bin/qa-compass.mjs); every command below is run with it, from any folder
npx tsc --noEmit     # type-check
npm test             # unit tests (node:test via tsx) for the pure functions: ADF, validation, report rendering, project profiles and discovery, the automation flow, the command registry
qa-compass --help    # every command, grouped by area; a mistyped name is answered with the closest ones

qa-compass jira:fetch <ISSUE-KEY>       # raw Jira issue JSON (debugging)
qa-compass jira:issue <ISSUE-KEY>       # clean Jira issue JSON (summary/description/AC/subtasks/attachments/comments/etc.)
qa-compass jira:requirement-changes <ISSUE-KEY> [--since <ISO time>]   # read-only JSON: for summary, description and AC edited after --since, the number of edits, the last one's time and author, the text then and now (colour markup stripped — read from the changelog, which keeps each field's whole text before and after every edit) and whether only formatting changed. The QA Compass passes a saved analysis' time to say the analysis was written against older requirements
qa-compass jira:history <ISSUE-KEY>     # read-only JSON: the story's life newest first (storyTimeline) — created, status moves, assignees, requirement edits condensed to one per sitting (same field, same person, within an hour), fix version and sprint as what was added and removed (Jira logs a sprint change as the whole list), and comment excerpts; author names only. The QA Compass shows it on the card and marks what is new since the viewer last looked
qa-compass jira:attachment <ISSUE-KEY> "<filename|id>" [out-dir]   # download one attachment (default: OS temp) — only when the user asked to open it
qa-compass jira:children <EPIC-KEY> [--match "words"]   # direct children of an issue, optionally filtered by summary
qa-compass jira:report-testcases <ISSUE-KEY> <created.json> ["<folder path>"]   # append a created-test-cases report to an issue description (appends, skips cases already listed)
qa-compass jira:report-questions <STORY-KEY> [--only 1,2,3] [--dry-run]   # comment the saved analysis' open questions on the story (ids from analysis:detail; the words come from the analysis, never from the caller); mentions nobody, and skips a question already asked in a recent comment
qa-compass jira:qa-subtasks <STORY-KEY> [--design-done] [--dry-run]   # the story's "[QA] Design/Execute Test Cases for …" sub-tasks: create what is missing, assign them to you, move both to in progress; --design-done moves the design one on once its cases exist
qa-compass jira:append-ac <ISSUE-KEY> <ac.json> [--dry-run]   # append acceptance criteria to the AC field in the team's Given/When/Then shape; --dry-run prints the text without writing
qa-compass jira:bug <bug.json> [--attach <file>]... [--dry-run]   # file a bug report; refuses one whose environment/steps/expected/actual is missing, a placeholder or still carrying a [NEEDED: …] hole; --dry-run prints the report as it would be filed, or the incomplete draft with its holes listed
qa-compass jira:search-bugs "<distinctive phrase>" [PROJECT_KEY]   # search existing Bug issues by free text (duplicate check before filing); defaults to JIRA_PROJECT_KEY, else the only profile in projects/

qa-compass project:init <PROJECT_KEY> [--site <url>] [--qmetry-url "<link>" | --no-qmetry | --xray <global|us|eu|au> | --csv] [--force] [--json]   # discover a project's profile (Jira fields, QMetry project/fields/priorities) into projects/<KEY>.json for review; --xray writes an Xray Cloud block with Xray's default names instead, and asks Xray nothing — tool:check is what tries it; --csv writes a `csv` block for a tool read from its exports (cases:import), keeping the replaced profile's when --force replaces one

qa-compass confluence:fetch <PAGE-ID>   # raw Confluence page JSON (debugging)
qa-compass confluence:page <PAGE-ID>    # clean Confluence page (plain text, with its last-modified date)
qa-compass confluence:search "<query>" [SPACE_KEY]   # CQL search — use distinctive phrases, not generic 2-3 word queries (Confluence's relevance ranking is weak on broad matches)

qa-compass figma:fetch "<figma-url>" <out.png>   # render a Figma frame to a local PNG

qa-compass qmetry:folders [PROJECT_KEY | QMETRY_ID] [--match "text"] [--depth N] [--kind case|cycle|plan] [--json]   # QMetry folder tree with ids (default JIRA_PROJECT_KEY, else the only profile); prefer --match — a real case tree can be >1000 folders; --json prints the same selection as { id, path } for programs such as the QA Compass, and nothing else goes to stdout
qa-compass qmetry:cases <folderId | folder-url | "Folder / Path"> [--project KEY] [--no-children]   # the test cases of a folder (sub-folders included), with status and priority
qa-compass qmetry:folder "<folder-url>" ["<sub-folder name>"]   # resolve a pasted QMetry folder URL to its path; with a name, create that sub-folder inside it
qa-compass qmetry:by-tickets <KEY> [KEY ...] [--siblings [--regression-only]]   # QMetry test cases linked to those tickets with status, grouped by folder; --siblings adds unlinked neighbours
qa-compass cases:export <STORY-KEY> [--only 1,3] [--out <file>|-]   # the test cases a saved analysis suggests as CSV, one row per step (src/caseExport.ts), for importing into Xray, Zephyr Scale, TestRail or a spreadsheet; beside the analysis as <KEY>.testcases.csv unless --out. Local only
qa-compass cases:import <PROJECT_KEY> <cases.csv> [--runs <results.csv>]... [--column <field>=<column>]... [--result "<word>=<outcome>"]... [--tool "<name>"] [--dry-run] [--json]   # changes only this computer: reads a tool's CSV exports — the cases with the stories each covers, and optionally results — into <home>/imports/<KEY>.json, and how they were read into the profile's `csv` block; prints the column it took for each field and how it chose it. cases:story and runs:story then answer from it, with `imported` (when, which files). With --json a refusal of the files is an answer, not a failure: `{ok: false, problem, field, headers, saved}` — the problem without the command line's flags, the field whose column is in question, and every readable file's columns. Refused for a QMetry or Xray project, for cases that name no story of the project, and for results that name none of the cases. See *CSV import*
qa-compass cases:story <STORY-KEY>          # read-only JSON: the test cases linked to one story in the project's test management tool (`src/testManagement/`; `tool` names it), each with its key, summary, status, priority, folder path and link — for programs such as the QA Compass
qa-compass tool:check <PROJECT_KEY> [--story <KEY>] [--shapes <file>]   # read-only toward the tool: reads one story's test cases and runs through the project's adapter and checks that what came back adds up (src/testManagement/check.ts, runCheck.ts) — without --story, the five most recently updated stories until one has cases. The result is kept in `<home>/checks/<KEY>.json`; an experimental tool reads only what it passed there, and the JSON's `testManagement` is the tool as this computer may now use it. The console runs it from a **Check** button (a story's stages, the setup page), never with --shapes. --shapes also writes the shape of every answer, field names and types without a value, for the person to read and attach to an issue if they choose. A failed check is an answer: JSON, exit 0
qa-compass runs:story <STORY-KEY>           # read-only JSON, through the project's tool (QMetry, or Xray once tool:check has passed it — there a Test Execution is the cycle): every test cycle holding the story's cases (found from the cases, one request each — cycles cannot be found by ticket), the results of the story's cases there, cases in no cycle, `casesExecuted` (the story's cases with a result in at least one cycle, each counted once — summing the cycles counts a case twice), the bugs linked to their executions with Jira's `statusCategory`, `retest` (`retestQueue`): each execution whose bug Jira calls done while the case still fails or is blocked in that cycle, with the case's results in its other cycles listed beside it rather than used to drop it — QMetry gives no dates here, so a Pass elsewhere may predate the bug — and `outcomes`: what each result name in the report means (pass, fail, blocked, not-run, other), which is what the console counts and colours by
qa-compass qa:my-stories [PROJECT_KEY]      # read-only JSON: the stories with open QA sub-tasks assigned to you (currentUser() = the token's owner), each with its QA sub-tasks, saved analysis and linked test cases by status — no runs, which cost a request per case
qa-compass qa:attention [PROJECT_KEY] [--text]   # read-only: the same stories, plus what of them is unfinished — requirements edited since the analysis, execution in progress with nothing linked or no analysis saved, an analysis whose suggested cases never reached QMetry, open questions. One changelog read per analysed story; --text prints it as lines for a terminal or a scheduled run
qa-compass automation:story <STORY-KEY>   # read-only JSON: where the story's test cases stand in the automation flow (proposed / approved / automated), whether the project has a suite at all, and whether the token's owner is the suite's owner. Two filtered QMetry searches plus automation/approved.json
qa-compass automation:queue                  # read-only JSON: the suite owner's queue — cases proposed and not yet decided, and approved and not yet automated, each approved one with the tests that already name it (`tests`, with `committed`). For anyone but the owner it answers {"owner": false} and asks QMetry nothing. A suite that does not load is `suiteError`, not a failure
qa-compass automation:set <propose|withdraw|approve|decline|mark-automated> <TC-KEY…>   # WRITES the automation flow (automationApproval.ts): propose → QMetry "Automated" = "In progress"; withdraw/decline → "No automation"; approve/decline also edit automation/approved.json; mark-automated → "Automated", only for an approved case that a COMMITTED test names in its `case` annotation (the approvals entry stays, as the record of who approved). Approve, decline and mark-automated are the owner's only, an approved case can be withdrawn by the owner only, an automated one by nobody. Every QMetry write is read back through the filtered search — the update answers 204 for a field it ignored
qa-compass automation:case <TC-KEY>       # read-only JSON for /automate-case: the case's steps, description, precondition and linked stories, the tests already naming it and the suite's tests naming no case. REFUSES (exit 1) a case the owner has not approved, and one already automated
qa-compass automation:try automation/e2e/<area>/<file>.spec.ts --env <url> [--repeat 3]   # WRITES on that environment as the suite does: runs one spec N times (default 3, at most 10) with retries OFF — a try exists to catch a flaky test, which one retry turns green. Production refused; holds the one-run lock (trigger "try"); publishes nothing and is not one of the suite's runs — its own reporters write to automation/runs/try/<stamp>/ (last 10 kept), never runs/<stamp>. Exit 0 only when every repeat of every test passed: a skip or a repeat that never started (login failed) is "not proven"
qa-compass automation:publish [--include-partial]   # WRITES (pushes): the newest automation/runs/<stamp>/run.json, compacted (no traces, errors cut to 1500 chars, a failed login setup turned into `blockedBy`), onto the `automation-results` branch, which keeps the last 7. Built with git plumbing and pushed by id, so the working tree, index and checked-out branch are untouched. A partial run (--grep, or only some spec files) is refused unless --include-partial
qa-compass automation:results                # read-only JSON for the console: the published runs (after a `git fetch` of that branch, which moves only this clone's remote-tracking ref), this machine's newest unpublished run (`local: true`), the run going on now (runs/live.json, ignored after 3 h or once its `pid` is gone), `running` (a run going on this machine, also before its first test and while it publishes — see automation:run) and `byCase` — each QMetry case's result in the newest run that tried it. A failed fetch is `fetchError`, not a failure
qa-compass automation:run --env <url> [--detach] [--no-publish]   # WRITES: runs the whole UI suite on that environment (any link from it; the origin is used) and publishes the result when it ends unless --no-publish. The suite owner's only; production refused in code with no flag (`suiteTarget` — the hosts `PRODUCTION_HOSTS` in .env lists; with none listed every run is refused); one run at a time on this machine, whoever started it (runs/runner.json, or live.json's pid for `qa-compass ui` in a terminal). --detach returns at once with the run in its own process — how the console starts a 20-minute run. `--nightly` in place of --env takes the environment from automation/nightly.json; it is what the scheduled task runs. Output in automation/runs/runner.log
qa-compass automation:stop                   # WRITES: stops the run the console or the nightly task started — the whole process tree (`taskkill /T` on Windows, the process group elsewhere) — and publishes nothing. A run started in a terminal is refused: stop it there. Anything a test had made and not deleted stays on the environment
qa-compass automation:schedule --at HH:MM --env <url> | --off   # WRITES: daily at that local time, `automation:run --nightly` with publishing — on Windows the Task Scheduler task "QA Compass nightly UI suite" (logged-on user only, wakes the computer, 2 h limit, a second start while one runs is ignored), on macOS and Linux one marked line of the user's crontab (only while the machine is awake; output and each run's exit code in automation/runs/nightly-cron.log). A missed morning is skipped, not caught up. Settings in automation/nightly.json (gitignored). The owner's only; production refused. --off deletes the task or the line, and the settings
qa-compass automation:runner                 # read-only JSON for the console's run controls: {isOwner:false} for anyone but the owner (asking the machine nothing); otherwise what is running, the machine's time zone, `scheduler` (`task-scheduler`, `cron`, or null where there is no cron), and the nightly settings with the task as the scheduler reports it (next run, last run, `outcome` read from Task Scheduler's result code or the exit code the cron line logged), `task: null` when the settings remain but the task or line was deleted by hand
qa-compass qmetry:create --from <KEY> --folder-id <id> [--only|--skip 3,7] [--dry-run] [--out created.json] [--status "<name>" | --no-status]   # create test cases from an analysis, in the project's review status, with the ticket's fix version and sprint
qa-compass qmetry:create <entries.json> [--create-folders] [--dry-run] [--out created.json] [--status "<name>" | --no-status]   # create QMetry-shaped entries
qa-compass qmetry:set-status --status "Done" (--file <created.json> | <id> ... --project KEY)   # move test cases on after review; resolves the name to an id and verifies by reading each case back
qa-compass qmetry:create-cycle <cycle.json> [--no-plan] [--into <CYCLE-KEY>] [--dry-run] [--out result.json]   # create a test cycle inside its test plan (reused when one already carries that summary), linked to the Jira issues it covers, and verify every link by reading it back; the cycle and the plan get the issues' fix version and sprint; a cycle that links issues and names no plan is refused unless --no-plan
qa-compass qmetry:cycle-unlink <CYCLE-KEY> <TC-KEY> ... [--dry-run]   # remove test cases from a cycle (the cases themselves stay); refuses to empty it and verifies by reading the cycle back
qa-compass qmetry:cycle-results <CYCLE-KEY> [--out results.json]   # read-only: the result per test case of an executed cycle, the bugs linked during the run, and the issues it covers
qa-compass jira:report-cycle <STORY-KEY> <cycle-result.json> [--execution-subtask <KEY>] [--checklist <report.md> | --no-checklist] [--dry-run]   # comment the created cycle and its test plan on the story, and write them into the QA execution sub-task together with the analysis' run checklist (from the story's saved <STORY-KEY>.md)
qa-compass jira:report-run <STORY-KEY> <results.json> [--execution-subtask <KEY>] [--no-report] [--report-out <dir>] [--dry-run]   # comment the executed run's result on the story — and on the QA execution sub-task when one is named — and attach the HTML test report to each (the dry run writes the report locally so it can be read first)

qa-compass report:save <KEY> --kind deep|short|questions|epic   # render <KEY>.md (+ .testcases.json) in your analyses folder to HTML and update the index (the folder is personal, outside the tool and outside git); refuses a report whose sections are not the ones that kind may print
qa-compass report:save --rebuild-index                            # re-render the index; drops cards whose report file is gone
qa-compass setup:status                     # read-only JSON: what is set up on this machine — the Jira connection (token reported as set or not, never printed), QMetry and Figma, production hosts, the profiles (and the ones that do not load), and `ready`: a complete Jira connection plus one profile on a site it can sign in to. Local files only
qa-compass setup:check jira | qmetry --project <KEY> | xray --project <KEY> --region <global|us|eu|au> | figma   # read-only JSON: asks the service whether the credentials in the environment work — who you are in Jira (and that it is Cloud), that QMetry answers for the project, that Xray accepts the API key in that region (one sign-in, the token thrown away: whether Xray's answers are what QA Compass reads is tool:check's job), who the Figma token is. A failed check is {"ok": false, "problem": "<what to do>"} with exit 0; the console runs it with typed values in that one process's environment before saving anything
qa-compass paths [home|env|projects|analyses|bugDrafts|checks|consoleKey|consoleOpen]   # where the user's own files are (src/home.ts): all as JSON, or one as a bare path; no network, no credentials (consoleKey is the key file's path, never the key)
qa-compass console [--no-open] [--no-build] [--link]            # the console in one command: builds console/web/dist when it is missing or older than its sources, starts the server in this process (it serves the page too, on 127.0.0.1:3101) and opens the browser; one already running is only opened. Its API answers only a browser holding the console's key (~/.qa-compass/console.key), which the browser is given by the file it opens; --link prints a link carrying the key for another browser or for the dev page, and does nothing else
qa-compass analysis:status <KEY>                                  # read-only JSON: whether your analyses folder holds an analysis of the story, when it was saved, its kind, open questions and suggested test cases — for programs such as the QA Compass
qa-compass analysis:detail <KEY>                                  # read-only JSON: the same, plus the open questions and the suggested test cases themselves — what the QA Compass ticks before calling jira:report-questions --only / qmetry:create --only
qa-compass docs:html COMMANDS.md                                   # render a repo document (COMMANDS.md) to a self-contained HTML page, mermaid diagrams drawn

qa-compass ui                           # the UI regression suite (automation/); every run writes automation/runs/<stamp>/index.html
qa-compass ui --grep "<words>"       # one suite or one test
qa-compass ui:headed                    # the same run in a visible browser
qa-compass ui:report                    # open Playwright's own HTML report (traces) of the last run
qa-compass ui:codegen <url>          # record actions by hand and get real selectors
```

After a change run `npx tsc --noEmit` — it type-checks `automation/` too, because the tsconfig has no `include` — and `npm test`. `npm test` runs the unit tests of the pure functions in `src/` and in `automation/reporting/` (node:test through tsx, no network); it never starts the UI suite, which needs a reachable environment and a live session. When a change touches that suite, run `qa-compass ui` as well. Playwright matches only `automation/e2e/**/*.spec.ts` while the unit tests are `*.test.ts`, so neither runner picks up the other's files. There is no linter.

CI (`.github/workflows/ci.yml`) runs the same checks — both type-checks, both unit test suites — plus the console page's build and a start of the CLI — from the clone, and from the packed tarball installed into an empty project — on Windows, macOS and Linux with Node 24, and on Linux with Node 22 and 26. It runs on a push to any branch but `automation-results` (which holds published runs rather than the tool), on a pull request from a fork — one from a branch here was already checked when it was pushed — and by hand. A test that only holds on one OS fails there, so a test that depends on the platform takes it as an argument (`permissionPath`, `browserCommand`, `treeSpawnOptions`) rather than reading `process.platform`.

The workflows are written for a public repository whose dependencies may one day be hijacked. Every action is pinned to a **commit**, with its version in a comment, because a tag can be moved to other code; for an annotated tag that is the commit it points to (`git ls-remote … 'refs/tags/vX^{}'`), not the tag object. Checkout runs with `persist-credentials: false`. Dependencies install with `npm ci --ignore-scripts`: nothing here needs an install script (esbuild and rolldown arrive as optional platform packages), and an install script is where a compromised package acts first. `npm audit signatures` checks the registry's signatures. Dependabot (`.github/dependabot.yml`) proposes updates a week after they appear (`cooldown`), npm minor and patch updates grouped, actions grouped. CodeQL (`codeql.yml`) analyses the TypeScript and the workflows, only while the repository is public: code scanning on a private repository needs a paid licence. A job asks the API for the visibility, because a scheduled run's event carries no repository. `release.yml` stages a version on a `vX.Y.Z` tag through npm's trusted publishing (OIDC, `id-token: write`, no token, provenance added by npm), in the `npm` environment, after proving the tag is on `main` and equals the version in `package.json` and `.claude-plugin/plugin.json`. It runs `npm stage publish`, never `npm publish`: the trusted publisher allows staging only, so a version goes public when the maintainer approves it on npmjs.com with a second factor no workflow can supply. Staging needs npm 11.15 or newer, hence Node 26 in that job; the console page is built in its own step because npm's docs do not promise that staging runs `prepack`. `publishConfig` sets no `provenance`: npm adds it by itself under trusted publishing, and the flag would make a hand publish from a laptop fail.

**The npm package** (`npm pack`; nothing is published without the maintainer's explicit yes) holds what `files` in `package.json` names: `bin/`, `src/` without tests or test data, the console server's sources, the **built** page (`console/web/dist`, which `prepack` builds — an installed package has no page sources, so `qa-compass console` never builds there), the skills, the guard hook and `.claude/settings.json`, `.env.example` (the setup page seeds `.env` from it), `tsconfig.json` and this file, which an analysis the console starts reads, since it runs in the package's folder. A root-only file is written `/CLAUDE.md` there: a bare name matches at any depth, and `console/CLAUDE.md` came along. `dotenv`, `express` and `tsx` are the only runtime dependencies, and installed into a project they are **hoisted** beside the package, so a dependency's file is never spelled `<root>/node_modules/<name>/…`: `dependencyFile()` (`src/dependencyPath.ts`) resolves it the way Node does, and the console server resolves tsx once, at start (`config.tsxCli`). The bin registers tsx with QA Compass's own `tsconfig.json`: run from a user's project, tsx would otherwise read theirs. **The UI suite is a clone's only** — the tests are the team's, committed beside the framework, and its results are shared on a branch of that repository — so `automation/` is not packaged and the `ui` commands say so instead of failing on a missing config.

**The Claude Code plugin** (`.claude-plugin/`) is this repository's root: `marketplace.json` offers one plugin with `"source": "./"`, and `plugin.json` adds `./.claude/skills/` to the plugin's skills and `hooks.json` runs the same guard script through `${CLAUDE_PLUGIN_ROOT}` — one copy of each, for a clone and for the plugin. Two rules follow. **A skill names another skill's file as `${CLAUDE_SKILL_DIR}/../<skill>/SKILL.md`**, never `.claude/skills/…`: installed as a plugin, the skills are not in the user's project, and Claude Code substitutes the variable in both cases. **The plugin's version is `package.json`'s** — `plugin.json` pins what users get, and the marketplace entry carries none. `src/pluginManifest.test.ts` checks both rules and that the two hooks run the same script on the same tools; after touching `.claude-plugin/`, also run `claude plugin validate .`. A plugin cannot bring permissions, so the README hands users the `permissions` block of `.claude/settings.json` to copy. `.claude/agents/` is not in the plugin (its default `agents/` folder does not exist here) — the console verifier is for developing this repository. The plugin's `bin/` folder goes on the Bash PATH as `qa-compass.mjs`; it does not shadow the `qa-compass` command, which the plugin needs installed. `claude plugin validate` warns that claude.ai refuses a plugin with a `bin/` folder, and that a plugin's `CLAUDE.md` is not loaded; neither matters here — the skills run a local CLI that claude.ai does not have, and this file is for developing the repository. `claude --plugin-dir . plugin details qa-compass` lists what the plugin loads and what it costs each session.

## Architecture

This project has three layers that are deliberately kept separate:

1. **`src/skills/*.ts`** (+ `src/scripts/*.ts` CLIs) — plain TypeScript modules that only fetch/write data from external systems (Jira, Confluence, Figma, QMetry) and do everything deterministic: validation, mapping to API ids, rendering. They do no LLM reasoning.
2. **`.claude/skills/*/SKILL.md`** — Claude Code Skills (slash commands) whose prompt bodies do the actual QA reasoning (ticket analysis, test case design), by running the layer-1 scripts via `!\`qa-compass ...\`` (the `qa-compass` CLI, `src/cli.ts`) and then having Claude Code itself analyze the output.
3. **`automation/`** — the Playwright UI regression suite: executable checks against the running application, driven by the Playwright runner rather than by Claude. It owns its config, sign-in setup and run reporter, and is the one directory whose tests are written by the QA who owns it rather than generated — `/automate-case` drafts one only for a case that QA approved, and it reaches the suite only through their commit. They belong neither in `src/skills/` (which never opens a browser to verify behaviour) nor in `.claude/skills/` (which is prompt text). See *The UI regression suite* below.

This split exists because the project intentionally avoids paying for a separate LLM API integration: analysis is done by Claude Code during an interactive session (covered by the user's existing Claude Pro plan), not by a standalone script calling a paid API. (An early standalone Claude-API script was removed for that reason.) New analysis features belong in `.claude/skills/` prompts; anything a prompt would otherwise have to get right by discipline — required fields, id mapping, HTML — belongs in layer 1, where it can be enforced.

### Shared plumbing (`src/home.ts`, `src/config.ts`, `src/http.ts`, `src/validation.ts`, `src/adf.ts`)

- `src/commands.ts` + `src/cli.ts` + `bin/qa-compass.mjs` — **the one list of commands** and the `qa-compass` CLI that runs them. A script command runs in the CLI's own process: argv is rewritten to what `tsx src/scripts/<file>.ts <args>` would have given the script, and the script is imported, so no script knows how it was started; `ui*` commands are the Playwright CLI on the suite's config. `package.json` keeps only developer scripts — a command that existed both as `npm run x` and `qa-compass x` would be documented twice and drift once. A unit test refuses a script with no command or a command with no script, and the console tests its own allowlists against the registry. The guard hook recognises `qa-compass x` however it is started, and the older `npm run x -- …` too.
- `src/home.ts` — **the user's QA Compass folder**: `~/.qa-compass` on every OS, or `QA_COMPASS_HOME` from the environment (never from the .env inside it, which is found through it). It holds everything that is the user's rather than the tool's: `.env`, `projects/`, `analyses/`, `bug-drafts/`. Nothing a user owns lives in the installed tool, so an update never touches it and git never sees a token. Every command, the console server (which imports this module) and the UI suite's config resolve it the same way; the guard hook repeats the two-line lookup because it must start without TypeScript. `loadCompassEnv()` reads the .env once per process and never overrides a variable already set in the environment — that is how one command is pointed elsewhere. `qa-compass paths` prints the folders, which is how a skill learns where to write.
- `src/config.ts` centralizes env vars. **Every value is read lazily (getters)**, so a command fails only for the variables it actually uses — `jira:issue` needs only the Jira ones. Jira and Confluence share the same Atlassian Cloud site and API token — `buildAtlassianAuthHeaders()` builds the header for both. Jira Server/Data Center is rejected explicitly: everything reads v3 and ADF, which Server does not return. **Several Atlassian sites**: the plain `JIRA_*`/`QMETRY_*` set is one site; another site is a second set with any prefix (`SECOND_JIRA_BASE_URL`, `SECOND_JIRA_EMAIL`, …), found by its URL (`findSitePrefix()`). Each variable is the site's own prefixed one when set, else the shared plain one (`resolveSiteVariable()`): an Atlassian account's email, token and account id work on every site it can open, so a site often needs only `<NAME>_JIRA_BASE_URL`. The base URL itself never falls back. `useAtlassianSite()` points the process at one site and refuses a second one, so a run never sends half its calls with another site's credentials. A command that names no project (Confluence, `project:init` without `--site`) uses `JIRA_BASE_URL`, else the default project's site (`useDefaultSite()`). A site's admin can block other organisations' tokens — the answer is `403 An admin blocked your API token access to this product` — and such a site needs its own `<NAME>_JIRA_EMAIL`/`_API_TOKEN`/`_ACCOUNT_ID`.
- `src/production.ts` — which hosts are production is the team's to say: `PRODUCTION_HOSTS` in .env, comma-separated. Anything that would write to an environment (the UI suite's runs, tries and schedule) refuses those hosts in code, with no flag around it, and refuses to start at all while the list is missing — not knowing which host is production is not the same as knowing this one is not.

### Test management (`src/testManagement/`)

A project keeps its test cases in a tool — QMetry, Xray Cloud (experimental, see *Xray Cloud* below),
any other tool through its CSV exports (see *CSV import* below) — or in none. `testManagementFor(profile)` returns that project's **adapter**, and everything that
is not about one tool asks it: `cases:story`, `runs:story`, `qa:my-stories`, `qa:attention`.

- **A caller asks what the tool can do, never which tool it is.** `info.can` lists
  `readCases`, `createCases`, `readRuns`, `createCycles`, `reportRuns` and `automationFlow`, and
  `describeProject()` carries it as `project.testManagement`, which is what the console and the
  skills read. A capability that is false is not offered at all.
- **A tool nobody here can try ships as experimental, and is proven on its users' sites.** Nobody
  can keep an account with every tool, so an adapter built from a tool's documentation is marked
  `maturity: "experimental"` (`verified` is one its maintainers tried). It reads only, and each read
  is switched on for a project only once `tool:check` has done it with real data on that computer
  (`infoAfterCheck`, `gatedAdapter` in `src/testManagement/check.ts`; `describeProject()` and
  `testManagementFor()` apply it, and `declaredTestManagement()` is the adapter as declared, for
  the check itself). A read that has not passed is refused with `NotCheckedError`, which names the
  command. A check passes only on evidence: stories without cases, or cases in no cycle, are
  `skipped`, not `passed`, and an answer whose counts do not add up `fails`. A write cannot be
  proven by reading, so an experimental tool writes nothing; a verified one reads every write
  back as it happens. `--shapes` describes each answer without a value: no host, no query, ids and
  keys in a path as `{id}`, a field name that looks like data as `<key>`, digits in a name as `<n>`
  (`observeJsonResponses()` in `src/http.ts` is the hook, and nothing but the check may use it).
  It is written to a file and goes nowhere by itself.
- **A run result is shown in the tool's words and judged by its outcome.** QMetry writes `Pass`,
  another tool `PASSED`, and a project may add results of its own. Each adapter passes a
  vocabulary (`src/testManagement/results.ts`) that gives a name one of five outcomes — pass,
  fail, blocked, not-run, other — to `summariseStoryRuns` and `retestQueue` (`src/storyRuns.ts`,
  which know no tool's names), and `runs:story` carries them as `outcomes`. A name the vocabulary
  does not know is `other`: it counts as run, because somebody set it, is never a pass and never a
  failure, so a case still in progress neither makes a story look done nor queues a retest.
- **"None" is a mode, not a failure.** A profile without a tool block (`qmetry`, `xray`, `csv`) keeps its cases in no
  tool: analyses and the cases they suggest stay on the machine. Its adapter refuses every read
  with `NotSupportedError` rather than answering with an empty list, because "no test cases
  linked" is a statement about coverage that nobody made.
- **What no tool takes is exported.** `cases:export` writes a saved analysis' cases as CSV, one
  row per step — the shape the step-per-row importers of Xray, Zephyr Scale and TestRail take,
  with the columns mapped in their own import screen. `Case ID` is on every row and the case's
  own fields only on its first, so a case is found whichever way an importer groups rows (by a
  column that changes, or by one filled only where a case starts). A cell that starts with
  `=` `+` `@` gets a leading apostrophe: ticket text reaches these cells, and a spreadsheet
  would run it as a formula. Not yet tried against each importer — that comes with each adapter.
  The console offers the export beside "Create in QMetry", and in its place where the project's
  tool cannot take the cases.
- Which tool a profile uses is decided in `info.ts`, apart from the adapters, so that
  `projects.ts` can describe a project without importing them (they import `projects.ts`).
- The adapter covers what every tool shares: the cases linked to a story and the runs that hold
  them. What is QMetry's own — folders, plans, statuses, the `Automated` field, creating cases
  and cycles — is still the `qmetry:*` commands on `src/skills/qmetry.ts`, and moves behind the
  adapter as a second tool needs it.

### Setting up (`src/setup.ts`, `src/envFile.ts`, `setup:status`, `setup:check`)

A stranger's first run is the console's setup page (`console/server/src/onboarding.ts`), and the
agent holds every rule it applies, so a terminal and the page can never disagree.

- **"Ready" is two things**: a complete Jira connection (site, email, token, account id) and one
  profile on a site those credentials sign in to (`setupStatus()`, unit-tested). QMetry, Xray, Figma and
  the production hosts belong to a feature and are offered, never required: a team without QMetry
  must not read that it is half set up.
- **Nothing is saved before it works.** `setup:check` asks the service with the values in its own
  environment, and the console runs it with what was typed in that one child process's
  environment; only a passing check writes the `.env`. The Jira check also reads `serverInfo`
  and refuses Server/Data Center, and it is where `JIRA_ACCOUNT_ID` comes from — nobody looks it
  up by hand any more. `explainCheckFailure()` turns a status into what to do (a 401 is the token,
  a 403 with "admin blocked" is the site's policy, `ENOTFOUND` is the address, a certificate
  error is a company proxy and `NODE_EXTRA_CA_CERTS`); `src/http.ts` now carries the cause's code
  into "fetch failed", which said nothing on its own.
- **`src/envFile.ts` edits the `.env` without losing anything**: a value is changed where it
  stands, a variable that is only a commented example is written below its example, a later
  duplicate is removed (dotenv reads the last one), and a value is quoted only when dotenv would
  otherwise read it differently. The write is a temporary file renamed into place, mode 600 on
  macOS and Linux. A first save starts from `.env.example`, so the file a person opens later
  explains itself.
- **A variable from the shell wins over the file** — `setOutsideTheFile()` in `src/home.ts`
  records which were set before the file was read. The page says so instead of reporting a value
  saved that will not be used.
- Tokens are reported as set or not set, never echoed: the page's token field says one is saved,
  and an empty field keeps it — **for the site it was saved with only** (`jiraTokenFor()`). The
  page names the site, and an Atlassian token works on every site its account can open, so a typo
  or a look-alike address with an empty field would otherwise be sent the token already on this
  machine; a new site needs its token pasted. QMetry and Xray need no such rule: each one's address
  is a region picked from a list, never typed. The page's list of Xray regions
  (`console/web/src/xrayRegions.ts`) names each with its host, and a server test keeps it equal to
  the agent's.

### Projects (`<QA Compass folder>/projects/<KEY>.json`, `src/projects.ts`)

Everything that differs between Jira projects is a **profile**, kept in the user's QA Compass folder (`src/home.ts`) — team configuration, not a secret, so a team shares it by handing the file around: the site, the ids of the Jira custom fields (AC, Release Notes, MVP Priority, Sprint — `null` when the project lacks one), the QMetry project with its field and option ids, the priority mapping and the status a created case starts in (`null` when the project keeps no cases in QMetry), or instead an `xray` block (region, the test issue type, the coverage link — see *Xray Cloud*; a profile with both is refused), Confluence spaces, and the **QA sub-task convention** (`qaSubtasks`: the sub-task issue type, a title template per role containing `{summary}`, and the in-progress/done status names — `null` when the team has no such convention, which makes `jira:qa-subtasks` refuse rather than invent titles). `validateProjectProfile()` rejects two title templates that cannot tell the roles apart, because a prefix that starts with the other's would match both. The folder holds only the profiles `project:init` wrote or a teammate handed over; the unit tests use `src/testdata/DEMO.json`, a profile with made-up ids.

- The project is always taken from the key (`PROJ-123`, `PROJ-TC-9` → `PROJ`; `useProject()` loads the profile and activates its site). A project without a profile is refused with the `project:init` command that creates one — **never served with another project's ids**: a coverage search in the wrong QMetry project reports that project's cases as this one's coverage. A command that names no project uses `JIRA_PROJECT_KEY`, else the only profile there is, and with several asks rather than picks (`defaultProjectKey()`). Keys of two projects in one run are refused (`useSingleProject()`).
- `validateProjectProfile()` rejects unknown keys too: a typo in a profile would otherwise be ignored as silently as QMetry ignores an unknown field.
- `project:init` discovers a draft: Jira fields by name (of same-named fields on a shared site, the one the project's recent issues fill), QMetry custom fields/options/priorities by name with aliases reported as guesses (`src/projectDiscovery.ts`, unit-tested). QMetry addresses a project by its Jira project id; a site without QMetry answers `404 … QMetry Test Management for JIRA is not enabled for this Space`, and the profile gets `qmetry: null`. The QMetry app path (for links) only comes from a pasted QMetry link (`--qmetry-url`) or another profile on the same site.
- Confluence uses `JIRA_BASE_URL`, else the default project's site.
- `src/http.ts` — every HTTP call goes through it: a timeout (Node's fetch has none), and retries that never duplicate a write — 429 is always retried, 5xx/timeouts only for idempotent requests (GET/PUT/DELETE, or a POST marked `idempotent` like a search). A timed-out POST says it may or may not have been applied.
- `src/validation.ts` — the shared "is this really filled in" check: blank, `…`, `TBD`, `N/A`, `<hint>` count as missing. Used by every gate that refuses incomplete input (bugs, test cases, AC, cycles). Also the HAR/token check for bug attachments. It additionally reads the **draft markers** a half-written report carries: `[NEEDED: …]` is an unanswered question and counts as missing **wherever it sits inside a value**, not only as the whole value, because a draft step reads `Open Product Page [NEEDED: which id?]` and it is the sentence around the hole that makes the hole answerable; `[ASSUMED: …]` and `[UNVERIFIED]` are honest annotations and pass. The question is checked *before* the placeholder rule, so a field that is nothing but `[NEEDED: where is this written?]` is reported as what it asks rather than as "a placeholder".
- `src/adf.ts` converts Atlassian Document Format to text for both Jira and Confluence. Rule: nothing a reader would see may silently disappear. Images become `[image: <filename>]` at their place (the filename matches the issue's attachment); mentions, status lozenges, dates and emoji keep their text; ordered lists keep their numbers; struck-through text stays `~~struck~~` (a crossed-out requirement must not read like a live one); code blocks are fenced; panels and expands keep their kind/title; Confluence macros leave a `[macro: …]` trace; `inlineCard`/`blockCard` keep their URL; tables render as markdown with `|` escaped.

### Jira (`src/skills/jira.ts`)

`getJiraIssue()` returns a cleaned-up issue: summary, description, acceptanceCriteria, releaseNotes, status, issueType, priority, mvpPriority, labels, parent, subtasks, **attachments** (filename, type, size) and the last 20 **comments** (author display name, date, text — never the author's email). Comments matter: clarifications and decisions are often made there instead of in the description. `status` comes with Jira's `statusCategory` (`new` / `indeterminate` / `done`) — the same in every workflow, unlike status names — for the issue and for each sub-task. `issueType` comes with `issueTypeLevel`, Jira's `hierarchyLevel` of the type (`-1` sub-task, `0` story/task/bug, `1` epic and above), which is how `qaSubtaskRefusal()` tells a story from what cannot carry QA sub-tasks — the type names differ per project (`Sub-task`, `Subtask`), the level does not. `subtasks` exists so a story's QA sub-task (`"[QA] Design Test Cases for …"`) can be found and reported to; each carries its status and a `qaRole` (`design` / `execute` / `null`) from the profile's `qaSubtasks`, matched the same way `jira:qa-subtasks` finds them. The `customfield_*` IDs it reads (Acceptance Criteria, Release Notes, MVP Priority, Sprint) come from the project's profile and are read whatever their type on that site (rich text, plain text, select). It also returns `releaseFields` — the ticket's fix version(s) and sprint (see *Fix version and sprint* below); `getJiraIssueReleaseFields()` fetches just those two for the QMetry commands, which need nothing else off the ticket. It also returns a `project` block (QMetry id, API catalogue, Confluence spaces, missing fields, and whether the team keeps QA sub-tasks — `qaSubtaskConvention`) so a skill skips what does not apply. Deliberately does *not* surface Jira's generic `issuelinks` graph — typically dozens of mostly-irrelevant entries; only tickets referenced in the description/AC *text* are followed (see the `jira-analyze-deep` skill).

`downloadJiraAttachment()` fetches one attachment by filename or id through `/rest/api/3/attachment/content/{id}` (it redirects to Atlassian's media service). `uploadJiraAttachments()` posts files with the `X-Atlassian-Token: no-check` header Jira requires.

`appendToJiraIssueAdfField()` is the only field writer — Jira's PUT replaces the whole field, so it reads the current value first and appends. It covers description, acceptanceCriteria and releaseNotes (ids from the profile; a project without the field is refused); an empty ADF field comes back as `null`, not as an empty doc. The format this code writes is AC as one paragraph per criterion — first line `AC{n} — title`, then Given/When/Then separated by `hardBreak`; `src/acFormat.ts` reproduces that format and `append-acceptance-criteria.ts` is the CLI around it. The title and each line's leading Gherkin keyword are bold, so a long criterion stays scannable in a narrow field; a keyword is matched at the **start of a line only**, so "Givens" and a keyword mid-sentence are left alone, and a line that is only a keyword produces no empty text node (Jira rejects a document containing one). The format lives in `src/` rather than in the script because the script runs `main()` on import, which makes its internals untestable. `report-testcases-to-jira.ts` skips cases whose key the description already contains, so a re-run never duplicates the section.

`createJiraIssue()` also creates **sub-tasks** (`parentKey`, `assigneeAccountId`). `transitionJiraIssue()` moves an issue **by the name of the target status, never by the name of the transition**: a workflow names the two separately, and in one real workflow the transition to `Done` on a sub-task is called `Done (2)` while `TODO` leads to `Submitted`, so matching on the transition name would miss. It reads the current status first, so an issue already there is reported as `already there` rather than moved, and a status with no transition leading to it fails naming the ones that do (from `Done` there is no way back to `In Progress`). `ensure-qa-subtasks.ts` (`jira:qa-subtasks`) builds the team's pair of QA sub-tasks on a story from the profile's `qaSubtasks` block; every part of it is idempotent — an existing sub-task is reused and never duplicated, a sub-task assigned to a colleague keeps its assignee, a matching status is left alone — so a re-run repairs a half-finished run. It refuses a sub-task and an epic (`qaSubtaskRefusal`): QA sub-tasks hang off a story, and two created on an epic would be QA work filed where nobody looks for it. A fresh sub-task starts in `Submitted`, from which `Start Work` reaches `In Progress`.

`addJiraComment()` is the only comment writer (`POST /rest/api/3/issue/{key}/comment`). A comment replaces nothing, so it cannot lose content — but it cannot be rewritten either, so the callers check first: `report-cycle-to-jira.ts` skips a story that already has a comment naming the cycle, and `report-run-to-jira.ts` skips a result whose headline (`<CYCLE>: 7 Pass, 2 Fail … (of 11)`) is already there, while a run with *different* numbers is posted as an update below the earlier one. It reports on the story and, with `--execution-subtask`, on the QA execution sub-task as well — the same comment and a copy of the report on each, since an attachment lives on one issue only; each issue is judged for duplicates on its own, so naming the sub-task after the story was already reported writes to the sub-task alone. The POST is deliberately **not** marked idempotent, so a timeout is never retried into a duplicate comment.

`searchJiraIssues()` runs a free-text JQL search (`text ~ "..."`) scoped to `issuetype in (...)` and a project, defaulting to Bug issues in `JIRA_PROJECT_KEY` (else the only profile) — the `bug-report` skill's duplicate check. It calls `/rest/api/3/search/jql` (the old `/rest/api/3/search` returns `410 Gone`); the replacement is token-paginated and has no `total`, only `isLast`. Reserved characters in error texts (`(`, `:`, `-`, `*`) are handled by Jira fine. `getJiraIssueChildren()` (`parent = KEY`) feeds the epic review.

### What of your own QA work is unfinished (`src/qaAttention.ts`, `qa:attention`)

`qa:my-stories` says where each of a tester's stories stands; this keeps only what is a
**contradiction** — work started and left, or a state that cannot be right — because a reminder
that fires on things that are fine is one people learn to ignore, and then it is worse than
nothing. So "no test cases yet" is not a finding on its own: a story whose *design* sub-task is in
progress is a story whose cases are being written right now. What is a finding is an **execute**
sub-task in progress with nothing linked, or an analysis that suggested fourteen cases none of
which reached QMetry. Each item is one line of fact and the story it is about — never advice, which
is also what the console draws it as.

Requirements edited after the analysis come first, because nothing else notices them: the review
still reads well and the cases still pass while they are testing last week's acceptance criteria.
Formatting-only edits are dropped here as they are in the UI. Items are **grouped by story**, each
story placed by its worst finding — sorting by kind alone put one story's two findings four rows
apart and read as two jobs.

One check is deliberately absent: a **missing QA sub-task**. This is built on the viewer's *open*
sub-tasks, so a role that is not there may be someone else's or already done — absence is not
evidence, and `jira:qa-subtasks` is the command that really knows.

`--text` prints the findings as lines, which is what a scheduled run or a terminal uses; the JSON
form is a superset of `qa:my-stories` so the console draws its list and its reminders from one
sweep of Jira and QMetry rather than two. Runs stay out for the same reason they are out of
`qa:my-stories`: a request per test case, times every story.

### Confluence (`src/skills/confluence.ts`)

Same Jira Cloud site, just `${JIRA_BASE_URL}/wiki`. `getConfluencePage()` requests `body-format=atlas_doc_format` so it can reuse `adfToText()` — the API returns `body.atlas_doc_format.value` as a **JSON string** that must be `JSON.parse`d — and returns the page's `lastModified` (its current version's date). `searchConfluence()` uses CQL (`text ~ "..."`); it only returns useful results for distinctive phrases, and returns `totalSize` so a too-broad query is visible. Each result carries `lastModified` and its space: this space is barely maintained, so a page's age is the main signal of whether to trust it at all.

### Figma (`src/skills/figma.ts`)

`parseFigmaUrl()` extracts `fileKey`/`nodeId` from a pasted URL: `/design/`, `/file/`, `/proto/`, `/board/`, branch links (the branch key is the file to render) and node ids written with a dash or an encoded colon (`12%3A34`), converted to the API's colon form. `fetchFigmaFrameImage()` renders the node to PNG. The token needs the **File content: Read** scope. Per project policy, a Figma link found in a ticket is never rendered automatically — always ask first, since rendering costs the user's Figma API usage. The same ask-first rule applies to Jira attachments.

### The UI regression suite (`automation/`)

The framework of a team's own UI suite: Playwright with the bundled chromium, pointed at a deployed environment through `APP_BASE_URL` (no default — `automation:run` and `automation:try` set it from the environment they were given). The tests are the team's; what this repository keeps is how they sign in, how a run is recorded and published, and how a test is tied to a QMetry case.

- `automation/setup/auth.setup.ts` signs in once and saves the browser state under `playwright/.auth/` (gitignored — it holds a live session); every test starts from that state via `dependencies: ["setup"]`. **How an application signs in is the application's own**, so the step is the team's to write. Until it is written the setup refuses ("No sign-in step is written for this application yet") and the run is reported as *nothing was checked* — never as a suite that passed on a sign-in page. An application with no sign-in says so with `APP_NO_LOGIN=1`.
- **The saved session is keyed by host** (`automation/setup/auth-state.ts`, `playwright/.auth/<host>.json`). A session one environment minted is usually accepted only there, and replaying it elsewhere does not fail loudly — the app serves its sign-in screen, which a check that only looks for a rendered page reads as success. Switching `APP_BASE_URL` therefore signs in afresh.
- The config reads `process.env` directly rather than importing `src/config.ts`, so the suite depends on none of the integrations' variables.
- **`retries: 1` even locally** — not to hide failures but to tell them apart: a test that passes on retry is reported as **flaky**, never as green. Without a retry the two are indistinguishable, and a flaky test trains everyone to ignore red. `workers: 1`, because a shared environment and parallel tests creating and deleting data interfere with people testing by hand.
- **Never `waitUntil: "networkidle"`**, and no fixed waits: an application that polls never goes idle. Every check is a web-first assertion on a real element.
- **Every run writes `automation/runs/<stamp>/`**: `run.json`, a self-contained `index.html` (the `src/report/report.css` the ticket analyses use, inlined so an archived run survives being moved) and that run's traces; the last 20 are kept. The report leads with the **delta against the previous run** and with **what was skipped** — a full result list is noise, and the only question in the morning is what is different. Failure classification is deliberately partial: only a connection-level error is called `environment`, everything else is `triage`, because "the application broke" and "the selector rotted" are indistinguishable from the error text and a confident wrong verdict costs more than none.
  The one exception is the setup's own refusal: when the host answers with an error status the setup throws "The environment did not serve the app: …" before anything else, and that sentence is filed under `environment`. The checks it kept from running get that as their skip reason.
- **A test says which QMetry case it automates** with `annotation: { type: "case", description: "PROJ-TC-…" }` (several for several cases; anything that is not a case key is ignored). That is the only link between a test and a case: the console never guesses one from a title. The reporter carries the keys into `run.json`, and `src/automationSuite.ts` reads them from the code with `playwright test --list` (which loads every spec and runs nothing) — that is how `automation:case`, `automation:queue` and `mark-automated` know which test covers which case. "Automated" in QMetry is set only for a key a **committed** test names (`git show HEAD:<file>`, matched as a whole string literal so `PROJ-TC-1` is never found inside `PROJ-TC-12`): a test only in a working tree can vanish with a checkout, and the field is a claim to the whole team.
- **A run narrowed to some spec files is partial**, like a `--grep` run: Playwright tells a reporter nothing about a file filter, so the reporter compares the files it loaded with the spec files on disk (`leavesOutSpecFiles`). A filter by line inside a file is still not seen.
- **While a run is going, `automation/runs/live.json` says where it is** — written after every test (renamed into place, so a reader never sees half a file), a retry replacing the attempt before it, and removed in `onEnd`. Its absence is what "nothing is running" means.
- **Results are shared through the `automation-results` branch, not QMetry** (`src/automationResults.ts`, `automation:publish`, `automation:results`). A published run counts the **checks only**; a run whose sign-in failed is published with `blockedBy` rather than as "0 failed", because the morning after an outage that is what testers need to read. A skip never decides a case's result (`latestByCase`): a blocked night would otherwise grey out every known Fail.
- **The suite is started by its owner only, and never on production** (`src/automationRunner.ts`, `automation:run`, `automation:stop`, `automation:schedule`; the console calls them from its UI automation block). Ownership is `suiteOwnership()` — the token's Atlassian account against the profile's `automation.owner`, the same rule `automation:set` applies to approvals — and production is the hosts `PRODUCTION_HOSTS` lists (`src/production.ts`), checked on the pasted link, with no flag around either; with no list, no run starts. One run at a time is a pid lock, not a convention: `runs/runner.json` for a run these commands started (its `pid` is the detached child's, written by the parent before it returns), `live.json`'s `pid` for one started any other way; a dead pid frees the lock, so a crash never leaves the suite unstartable. A detached run is `spawn(process.execPath, [tsx, script, …])` with `detached` and `stdio: "ignore"` — inherited pipes would keep the console's `execFile` waiting for twenty minutes. Stopping kills the whole process tree (`src/processTree.ts`), because Playwright's workers and browsers outlive their parent otherwise: `taskkill /PID <pid> /T /F` on Windows; elsewhere the run is spawned as its own process group (`detached`) and the group is signalled (`process.kill(-pid)`). The console's Claude runs are killed the same way, and also when the console itself is stopped. **The nightly schedule** is a Task Scheduler task on Windows and a crontab line on macOS and Linux (`src/nightlyCron.ts`, pure and unit-tested; `src/crontab.ts` reads and writes the crontab through the `crontab` command). The line carries a marker comment so it is replaced and removed without touching the user's other lines; it `cd`s into the tool, sets `PATH` and `QA_COMPASS_HOME` (cron starts with almost no environment), appends its output and then `QA Compass nightly exit <code>` to `automation/runs/nightly-cron.log`, which is where its status is read from. A path containing `%` is refused, because cron turns `%` into a newline. Cron cannot wake the machine — the confirmation says so. On Windows it is written as Task Scheduler XML (UTF-16 with a BOM, which `schtasks /XML` requires) rather than `schtasks /SC DAILY` flags, because only the XML can say *wake the computer* and *do not catch up a missed run*; its status is read through PowerShell's `Get-ScheduledTask`, because `schtasks /Query` prints in the system's language.

### QMetry (`src/skills/qmetry.ts`)

**Read the OpenAPI spec before guessing at this API** — it downloads as plain JSON (`qtm4j-spec.json` is gitignored):

```bash
curl -s -o qtm4j-spec.json https://api.swaggerhub.com/apis/qmetry-ada/qtm4j_cloud/restapi
```

Guessing endpoint paths is unusually unproductive (folders live at `/projects/{projectId}/testcase-folders`). A **404** says `No resource found for path`, a **405** says `HTTP Method ... is not supported` (path exists, wrong verb), and an invalid body returns a `Validation failed` list naming the fields it wants. Many response schemas are undocumented in the spec (e.g. creating a test cycle answers 201 with no schema) — read them defensively. Key facts:

- Auth is **two headers together**: `apiKey` (QMetry's own) plus the same Atlassian `Authorization: Basic` header (`qmetryHeaders()`).
- Base URL is `https://qtmcloud.qmetry.com` (US) or `https://syd-qtmcloud.qmetry.com` (Australia) — **not** the Jira site.
- `POST /rest/api/latest/testcases?projectId=<id>` creates a test case. `customFields` entries need `id` as the **string** `"qcf_<number>"` and a **scalar** `value` — for a multi-select field like Type, repeat the `id` once per value. The ids are a project's own and live in its profile: every option of the fields this code sets (Type, Automated, Testing Level, Regression Test Case) and the priorities — see `src/testdata/DEMO.json` for the shape. `validateCreateQMetryTestCaseInput()` checks every id against the profile, since QMetry would drop an unknown one silently; a field or option the project lacks is left unset, never borrowed from another project. Fields this code does not know are not set.
- **Regression Test Case is a real decision**: a real team marked its cases close to half YES and half NO. An early version of this code forced YES on every case it created, which made the flag useless in the folders it wrote. The analysis now decides it per row.
- **Creation is validated before anything is created** (`validateCreateQMetryTestCaseInput()`): a summary, at least one step each with an expected result, and `linkToIssues` — required, because an unlinked case cannot be found by ticket and is invisible to regression selection. `create-qmetry-testcase.ts` also refuses a case whose summary is already linked to the ticket (unless `--allow-duplicates`), and writes every case that exists to `--out` as it goes, so a run that fails half-way never loses track of what it created.
- Steps are a **separate** call: `POST /testcases/{id}/versions/{versionNo}/teststeps` with a **plain array** of `{stepDetails, testData, expectedResult}`. Linking uses `/version/{no}/` in the **singular** and a JQL filter (`{filter: {jql: "key in ('PROJ-1')"}}`). **The link is read back** via `GET /testcases/{id}/requirements?tcVersionNo=N` — the link call answers 2xx even when its JQL matched nothing. If steps or link fail after the case was created, `QMetryPartialCreateError` carries the created case: repair it, never re-create it.
- Searching test cases by ticket must use `requirementJQL`; the documented `issueKeys` filter answers 200 and always returns 0. The search's `fields` parameter accepts `status` and `estimatedTime` but answers **400 to `customFields`** — custom fields can be *filtered* on (`customFields: [{id, value}]` in the filter) but not returned. The `key` filter finds one case by key.
- `assignee`/`reporter` must be passed explicitly (`qmetryConfig.defaultAccountId`) or they default to the owner of `QMETRY_API_KEY` — a colleague's.
- `PUT /testcases/{id}/archive` archives; **never call `archiveQMetryTestCase` without the user's explicit per-action approval**.
- **Unknown fields are silently ignored, with no error.** A 2xx response is not evidence that a field applied — always read the object back. This masked `priority` (not `priorityId`) and `folderId` (not `folderPath`) for a long time.
- Status is set after creation via `PUT /testcases/{id}/versions/{no}` (204, no body); the id is resolved by name from `GET /projects/{id}/testcase-statuses`. Reading a version back returns `{data: {...}}` with lookups as `{id, name}` objects — compare `status.id`. That read does not include custom fields. **`qmetry:create` sets it itself**, to the profile's `qmetry.defaultCaseStatus` — e.g. "Pending Review", never "Done": a case this tool wrote has been read by nobody when it appears, and the team moves it on with `qmetry:set-status` once it has been reviewed. A status the project does not have is refused with the list of the ones it has, and because the cases exist by then, the failure names them and the command that repairs them instead of leaving them half-done.
- Folders: `ensureQMetryFolderPath()` creates missing segments only with `createMissing` (`--create-folders`) — a typo in a path must not grow a new branch. The **top-level** folder must already exist. Test cases, test cycles and test plans each have their **own** folder tree (`{testcase,testcycle,testplan}-folders`, `getQMetryFolders(projectId, kind)`): a cycle cannot go in a test case folder, and the three trees differ in size by orders of magnitude.
- A test cycle takes a **priority** (`priority`, the project-wide priority id — the same Blocker/High/Medium/Low list the test cases use, so the profile's `qmetry.priorities` serves both). Read it back with `GET /testcycles/{key}?fields=…,priority`: a cycle without one answers `"priority": {}`, not an absent key, and a GET with no `fields` returns almost nothing at all.
- **There is no usable report-export API.** The only one, `POST /gadgets/{filterId}/export-report`, needs a filter id copied out of the QMetry Test Report UI by hand and answers 202 with a task to poll on a route the spec does not document. The run report is therefore rendered here (`src/report/runReport.ts`, unit-tested) from the executions, and attached by `jira:report-run` to the story and to the QA execution sub-task. `POST /testcycles/{id}/testcases/summary` does give QMetry's own count per result — it needs `{filter: {}}` in the body, answering `400 Invalid filter request, filter can not be null` without it — and the report prints it beside the count computed from the executions rather than choosing one; a disagreement is stated.
- Test cycles: `POST /testcycles` (dates as `dd/MMM/yyyy HH:mm`), cases linked with `POST /testcycles/{id}/testcases` (`{testCases: [{id, versionNo}]}`, answers 200 "with warning" on partial success), verified with `POST /testcycles/{id}/testcases/search`. `GET /testcycles/{idOrKey}` reads a cycle. Teams name cycles as numbered runs (`<PREFIX>_RUN_01_<story summary>`, a repeat run `RUN_02`); the convention is asked, never assumed.
- **Test plans** hold test *cycles*, never test cases — there is no endpoint to put a case in a plan, and a plan's `testcaseCount` is the sum of its cycles'. `POST /testplans` needs only `projectId` + `summary`; `PUT /testplans/{id}/testcycles` (`{filter: {key: "PROJ-TR-1,PROJ-TR-2"}}`, 204 whatever it matched) links cycles, read back with `POST /testplans/{id}/testcycles`. A team may keep one plan per story, and may link cycles to plans inconsistently — so a cycle without a plan is normal data, not an error. `POST /testplans/search` is the one search filter in this API that behaves: its `summary` filter really filters (a *contains* match, so `findQMetryTestPlanBySummary()` compares the exact summary itself, and an unknown summary returns none). That is what makes a story's second run land in the plan its first run created instead of in a twin with the same name.
- A cycle is linked to the Jira issues it covers through **requirements**: `POST /testcycles/{id}/requirements/link` (`{filter: {jql}}`, 2xx even when the JQL matched nothing), read back with `GET /testcycles/{id}/requirements`. The team links both the story and its `[QA] Execute Test cases for …` sub-task.
- Removing cases from a cycle (`DELETE /testcycles/{id}/testcases`) takes `{testCases: [{id, versionNo}]}`, the same shape as the link call. The documented `filter` alternative is a trap: `{filter: {key: "PROJ-TC-1,PROJ-TC-2"}}` answers 2xx and removes **nothing** (observed on a real cycle). `unlinkAll` is never sent, and `qmetry:cycle-unlink` refuses to empty a cycle, refuses a key the cycle does not hold, and reads the cycle back to prove exactly the named cases left.
- **Linking a cycle to an issue also puts every test case linked to that issue into the cycle** (what `POST /testcycles/{id}/testcases/sync` does explicitly). Creating a cycle with 4 chosen cases and then linking its story left a cycle of 16 — the 12 cases the ticket already had came along. `create-qmetry-cycle.ts` therefore reads the cycle's contents again **after** the issue link and records `inCycle`/`addedByIssueLink`, because the count taken before it is not what the team sees; the Jira comment states the real contents.
- **Finding a cycle by ticket does not work the way it looks.** On the cycle search, the documented `issueKeys` filter returns 0 (as on test cases), and `requirementJQL` is **silently ignored** — it answered with every cycle of the project. Go from the test case instead (`GET /testcases/{id}/testcycles`), or keep the cycle key the creation recorded.
- Execution results: `POST /testcycles/{id}/testcases/search?fields=key,summary,executionResult` gives Pass/Fail/Blocked/Not Executed per case, `POST /testcycles/{id}/defects/search` the bugs linked during the run (one row per execution — the same bug repeats, so dedupe by key; each row carries `testCaseKey` and the bug's Jira status). `summariseCycleRun()` turns both into the numbers a report states and is unit-tested: **Not Executed is never a pass**, and a failed case with no linked defect is reported as such.

### Xray Cloud (`src/skills/xray.ts`, `src/testManagement/xray.ts`, `src/testManagement/xrayMapping.ts`)

**Experimental, and read-only**: built from Xray's documentation by people with no Xray site to try
it on, so it reads a story's cases and runs only once `tool:check` has done both with real data on
the user's computer (`gatedAdapter`), and it writes nothing. Everything below that names an Xray
field, path or status is the documentation's word, not something seen — which is exactly what
the check is for. Server and Data Center are not supported: their REST API is a different one.

- **The profile names a region, never a host.** `xray: { region, testIssueType, coverageLink }`;
  `region` picks one of Xray's own hosts (`XRAY_REGIONS`: global, us, eu, au), so a profile handed
  over by someone else cannot send the Xray key to an address of their choosing — the same reason
  `useAtlassianSite()` refuses a site no `*_JIRA_BASE_URL` points at. `project:init --xray <region>`
  writes Xray's defaults, `Test` and `is tested by`, and asks Xray nothing. The setup page offers
  Xray beside QMetry: it tries the pasted client id and secret with `setup:check xray` (one sign-in)
  before it keeps them, then runs `project:init --xray`, and says that `tool:check` comes next.
- **The key is an Xray API key** — `XRAY_CLIENT_ID` and `XRAY_CLIENT_SECRET`, site-prefixed like
  the QMetry key — exchanged at `POST /api/v2/authenticate` for a token that Xray answers as a bare
  JSON string and that lives in the process only. That call goes through `request()`, not
  `requestJson()`, so the shapes observer never sees the token, and `tokenFromAnswer()` refuses an
  answer of any other shape without repeating it. A unit test runs the whole adapter against an
  in-memory Jira and Xray (a stubbed `fetch`) and asserts the token goes to Xray only, the Jira
  token to Jira only, and the secret only to the sign-in.
- **Jira answers what Jira holds, Xray what only Xray knows.** An Xray test is a Jira issue:
  coverage is a Jira issue link, so the tests of a story are
  `issue in linkedIssues("<STORY>", "<coverageLink>") AND issuetype = "<testIssueType>"` (names
  quoted by `jqlString()`), paged through `/search/jql` with summaries, statuses and priorities.
  Xray's GraphQL (`POST /api/v2/graphql`, Bearer token) gives the folders (`getTests(issueIds)`) and
  the runs (`getTestRuns(testIssueIds)`) — a hundred per page and per id list, read to `total` by
  `collectPages()`, which refuses more than 10,000 rather than cutting a list short. GraphQL
  answers 200 with `errors` for a query it refused; that is an error here. `folders: false` (the
  story lists) asks Xray nothing.
- **If Xray knows none of the issues Jira found as tests, reading the cases fails**: the link or
  the issue type names something else on that site, and the list would be coverage that is not
  coverage.
- **A Test Execution stands where a cycle does**; a run's status is the case's result there.
  `XRAY_RESULTS`: `TODO` is not run, `PASSED` pass, `FAILED` fail, `ABORTED` blocked (it did not
  finish), `BLOCKED` blocked (not built in, but common), and `EXECUTING` or a status a team added
  is "other" — run, never a pass.
- **Defects come from the run and from its steps**, where a tester executing step by step files
  them, as issue ids or keys. Anything else is refused rather than dropped. Each is read from Jira
  by id or key, whatever its project (`readLinkedBugs()` in `src/testManagement/bugs.ts`, shared with
  the CSV adapter); one Jira will not show keeps the reference, the summary
  `(could not be read in Jira)` and no status category, so it stays out of the retest queue.
- **What the check is there to confirm**: the hosts and the GraphQL path, the Bearer header, the
  field names (`folder.path`, `testExecution.jira(fields: …)`, `defects`, `steps.defects`),
  whether `defects` holds ids or keys, that 100 runs with their steps stay within Xray's limits
  per query, and that coverage on the site is the `is tested by` link. A site that answers
  otherwise fails the check, and `--shapes` describes what it answered instead.

### CSV import (`src/csv.ts`, `src/testManagement/csvImport.ts`, `src/testManagement/csv.ts`, `cases:import`)

For a tool QA Compass cannot ask — TestRail, Zephyr Scale, qTest, a spreadsheet, anything that
exports CSV. `cases:import <KEY> <cases.csv> [--runs <results.csv>]…` reads the exports, keeps
the data in `<home>/imports/<KEY>.json` and how they were read in the profile's `csv` block;
`cases:story`, `runs:story` and everything above the adapter then answer from that file. It
changes only this computer and asks nothing of any service; `runs:story` asks Jira only about
bugs that are Jira keys.

- **Verified, because nothing is unknown but the age.** The reading is QA Compass's own and
  unit-tested, so the adapter is `maturity: "verified"` and needs no `tool:check`. What it cannot
  know is whether the exports are current: `info.imported` (`{at, files, runs}`, set by
  `usableInfo()` from the file on this computer, `null` when nothing is imported here) reaches
  `project.testManagement`, `setup:status` and the JSON of `cases:story` and `runs:story`, and the
  analysis skill states coverage as of it.
- **The parser reads what tools and Excel write** (`src/csv.ts`): RFC 4180 quotes, a `;` or tab
  separator detected from the header row, Excel's `sep=` line, a byte order mark, UTF-16 with its
  mark. An ANSI file is refused by name rather than decoded into replacement characters, a quote
  that never closes is refused with its line rather than swallowing the rest of the file, and
  over 50 MB is refused. Nothing in a cell is evaluated.
- **Columns are chosen in a fixed order, and printed with how**: `--column field=Header`, then the
  profile's, then common names (`ALIASES` — guesses about exports nobody here has seen, not
  promises about a tool). A named column the file lacks is refused, never replaced by a guess; a
  guess never takes a column named for another field; a results export's own `ID` loses to
  `Case ID`. The columns used are written back to the profile, so a re-import and a teammate read
  the same; a field left out with `--column folder=` stays out. Every results file of one import
  is read with the same columns, so files of two shapes are two imports' worth of `--column`.
- **Cases**: a row with an id starts (or extends) a case, a row without one is a step and is
  skipped; stories are every Jira key in the stories cell, a browse link included; a link column
  is kept only for http(s) (`safeUrl`), because the console renders it as a link.
- **Refused rather than shown as coverage**: a cases export where no case names a story of the
  project (the error shows the column's first values), and a results export none of whose rows
  names a case of the cases export (the error shows how the cases are named).
- **Runs**: a result belongs to the run its run column names, or, without one, to its file (one
  export per run, named after the file). An empty result is `Not run`. Without `--runs`, `results`
  is `null` and `can.readRuns` is false: nothing is said about runs, rather than "never run".
  Result words go through `csvResults()`: the profile's `csv.results` first (`--result
  "Retest=fail"`), then common words without case (`Passed`, `Untested`, `Not executed`…), and
  anything else is `other`, as everywhere.
- **Bugs** are the Jira keys in the defects cell, read through `readLinkedBugs()`
  (`src/testManagement/bugs.ts`, shared with Xray). A reference that is not a key — another
  tracker's number — is shown as written, as `(not a Jira key, so not looked up)`, and never sent
  to Jira, which would read a bare number as some issue's id.
- `planCsvImport()` is pure and holds every decision; the unit tests drive it. The script reads
  the files, writes the two outputs (the data first, each renamed into place) and prints the
  report. `--dry-run` writes nothing; `--json` is for programs such as the console.
- **A refusal is a `CsvImportError`**: `fact` says what is wrong in words that hold without a
  terminal, `field` names the field whose column is in question, and the message adds the
  `--column` hint. `--json` prints the fact and the field, so the console marks the column to
  change instead of quoting a flag nobody there can type. The result words listed are the forty
  most frequent, with `resultWordCount`: dozens of words mean the column taken for the result
  holds something else, and a page cannot offer a thousand choices.
- **`project:init --csv`** writes the `csv` block a project starts from (`{tool: null, columns:
  {}}` — everything guessed at the first import), so a project added as "another tool" says
  *waits for a CSV import* rather than *no test management*. Replacing a profile with `--force`
  keeps the old block: which column holds what was chosen by a person, and reading the project
  from Jira again is no reason to forget it.
- **The console imports from its setup page** (`POST /api/csv-import`, `console/server/src/csvUpload.ts`):
  the page sends each file's bytes in base64 — the agent decides the encoding, as from a terminal —
  and the server writes them to a folder of their own in the system temp, runs `cases:import
  --json` there and deletes the folder whatever happened. A preview comes first; the import is
  offered only for exactly what was previewed.

### Fix version and sprint (`src/releaseFields.ts`)

The ticket's fix version(s) and sprint are copied onto everything designed from it — the test
cases, their cycle and its test plan — at creation time, because QMetry stores them per object
and nothing else back-fills them later.

- **Only what the ticket has.** A ticket without a fix version produces cases without one, and
  the command says so instead of choosing a release. That is not a rare path: of the 20 most
  recent stories of one real project, 6 carried a fix version and 11 a sprint. An invented version is worse than
  none, because nobody ever checks it again.
- QMetry stores both as **Jira's own numeric ids** (`fixVersions: [20106]`, `sprint: 9146`), not
  names, so the values come from Jira and are never typed. `fixVersions` is a standard field;
  Sprint is a greenhopper custom field whose id differs per site and therefore lives in the
  project's profile (`jira.fields.sprint`) like every other custom field id. That key is
  **optional** (`OPTIONAL_JIRA_FIELD_ROLES`): a profile written before it existed stays valid and
  reads as "this project has no Sprint field", so pulling the change never makes a colleague edit
  the profile of every project they keep before their commands run again. A profile that omits it
  is told apart from a ticket that has no sprint, because pointing at the ticket would send the
  reader to look where the sprint may well be sitting.
- **A story carried over sits in several sprints** — Jira keeps the whole list and appends the
  newest — while QMetry holds exactly one. `pickSprint()` takes the active one, else the last of
  the list. Taking the first would label a carried-over story with the sprint it did *not* get
  finished in. When a case is linked to several tickets that name *different* sprints, the sprint
  is left unset and the disagreement is printed: there is no answer there that is not a guess.
- An empty field is **left out of the request**, never sent as `[]` or `null`, so a value a human
  set in QMetry is never cleared by a re-run.
- **Everything is read back**, as everywhere else in this API: the create answers 2xx whether or
  not it stored the field. Cases are read back per *ticket* (`fields=fixVersions,sprint` on the
  search — the version GET does not return them), the cycle and the plan by their own GET. A
  value that was sent and did not land fails the run; a value the ticket never had does not.
- A **test plan that already carries a different fix version** is left alone and reported. A
  story's second run reuses the plan its first run created, and adding a re-test cycle is not the
  thing that should quietly change a release somebody set. An *empty* plan is filled in
  (`addQMetryTestPlanReleaseFields()`, which scopes the PUT with `fieldsInRequest` so only these
  two fields are touched and the plan's summary, folder and status are not).

### Analysis reports (`<QA Compass folder>/analyses/`, `src/report/`, `src/testcases.ts`)

Every analysis writes two files and runs one script: `<KEY>.md` in the user's analyses folder (the printed analysis, `## ` per section) and `<KEY>.testcases.json` (the test cases — the format is defined and validated in `src/testcases.ts`), then `qa-compass report:save <KEY> --kind …`, which reads the header from Jira and renders `<KEY>.html` with the shared `report.css`, and keeps the index in `index.json` → `index.html`. The model never writes HTML: a report used to be 10–29 KB of hand-generated HTML with the stylesheet copied in. The markdown renderer escapes everything (ticket text is full of angle brackets).

**The folder is personal and outside the tool** (since 2026-12-17 in the user's QA Compass folder; before that `analyzed-tickets/`, git-ignored): every tester keeps their own reports, nobody else sees them, and the index no longer conflicts on every pull. The stylesheets live in `src/report/` and `report:save` copies them in, so a fresh clone works; it also drops index cards whose report file is gone. Saving is not optional: `<KEY>.testcases.json` is the input of `/qmetry-create-tests` and `<KEY>.md` of `/ac-draft`.

**Which sections a report may print is enforced by `report:save`, not by the skill prompt** (`src/analysisSections.ts`, unit-tested). The default review is four sections — Testability, **Gaps & Open Questions for BA**, Suggested Test Cases, Run Checklist — and a kind that prints any other one is refused before anything is rendered. The reason is both halves of a complaint the team made in 2026-10: the reports were far too long, and the length was duplication rather than depth. The same finding appeared as prose (*Negative Scenarios*, *Boundary*, *Roles*, *Integration*, *Non-Functional*) and again as a row of the test case table, while *Recommendations for BA / PM* restated the contradictions in the imperative — ten against the same ten in one real report. The rule the list encodes: **a finding becomes a row of the table, a question in the gaps section, or nothing**. Asking for this in the prompt had already failed — a real report was saved as `--kind short`, whose format listed four sections, and carried all thirteen of the deep one. Two titles are load-bearing and checked: the gaps section must keep the words "Open Questions" (`src/analysisStatus.ts` reads its bullets — `analysis:status` counts them for QA Compass's console, `analysis:detail` hands them over, and `jira:report-questions` comments the ones the viewer ticked on the story) and the checklist must stay `## Run Checklist` (`src/checklist.ts`). Reports saved before 2026-10-28 keep the old sections and still render; only a new save is checked.

The deep review keeps the descriptive sections on top of those four — it is the understanding pass, run on demand — and **no report has an API section**: a table of endpoints restates a contract the reader can open themselves. What an API reveals about the ticket lands in the gaps section or in an API row of the table.

The analysis also prints a **Run Checklist** — the checks that are deliberately *not* test cases (what must be true before the run, what the change does beyond the feature, what is worth poking at). It stays in the markdown only: `src/checklist.ts` reads it back out of `<KEY>.md` (a `## Run Checklist` heading, bold group lines, `- ` items) and `jira:report-cycle` writes it into the QA execution sub-task, where the person running the cycle will look. It is deliberately **not** in `testcases.json`: that file is validated against QMetry's shape, and a checklist item has no steps and no expected result, so it would have to be faked into one.

`testcases.json` is also the hand-off to QMetry: `qmetry:create --from` maps it to the ticket's project's QMetry ids in code. Its vocabulary is the same for every project — priority Blocker/High/Medium/Low, an expected result on every step, a regression and automation decision per row — so nothing is translated or invented at creation time, and `/qmetry-create-tests` works in a new session or after the conversation was compacted.

### Permissions and the guard hooks (`.claude/settings.json`, `.claude/hooks/guard-commands.mjs`, `.claude/hooks/guard-secrets.mjs`)

A second PreToolUse hook, `guard-secrets.mjs` (Read, Grep, Edit and Write), asks before Claude opens or searches a `.env` file, or searches the QA Compass folder that keeps one. No skill needs to — the commands read the tokens themselves — so it fires only on a mistake, or on a ticket whose text talked Claude into it; in the console's headless runs, where `Read` is allowed and nobody can answer, that means refused. It looks at Grep's `glob` and never at its `pattern`, which is a search in the text (`process.env` is not a file of tokens). Both hooks are run as Claude Code runs them in `src/guardHooks.test.ts`.

`settings.json` allows the read-only commands without prompts. A skill's `allowed-tools` pre-approves only within the turn that invoked it, so multi-turn skills would otherwise prompt for every lookup. The PreToolUse hook (Bash and PowerShell) forces a confirmation for every command that changes something others see — `ui` (the suite, on whatever `APP_BASE_URL` names), and `jira:bug`, `jira:append-ac`, `jira:report-questions`, `qmetry:create`, `qmetry:create-cycle`, `jira:qa-subtasks`, `jira:report-cycle`, `jira:report-run` without `--dry-run`, and every `automation:*` command that writes — `automation:set` (whose reason names the action and the cases, since "approve" changes a file in this repo while "propose" and "mark-automated" change a QMetry field the team sees), `automation:try`, `automation:run`, `automation:stop`, `automation:schedule` and `automation:publish` — even when a skill pre-approved it. It only ever asks, never denies. For `qmetry:create-cycle` it reads the cycle file named in the command and says what would be created — the cycle, how many cases, whether a **test plan** comes with it, and that linking an issue pulls in that issue's other cases — because the command line alone shows only a path, and a blind confirmation is not a confirmation. A rule's reason may therefore be a function of the arguments. Keep it in sync when adding a command that writes.

### `.claude/skills/`

Each skill documents its own procedure; only the constraints that are easy to break from outside are repeated here.

- **`jira-analyze`** — the default review: four sections (see *Analysis reports*), the gaps each carrying the ask that goes to the BA; also a questions-only mode (`/jira-analyze <KEY> questions`). It does not restate the analysis method: it **reads `jira-analyze-deep`'s SKILL.md** and follows it, so the two can't drift. **Do not break that cross-file reference when editing or renaming either skill.** Keeps `effort: high` deliberately — the shorter output changes what is printed, never how hard the ticket is analysed. It is the only skill Claude may invoke on its own (for "analyze PROJ-…" requests) — it reads data and writes only local report files.
- **`jira-analyze-deep`** — the full review, **on demand and no longer the default**: it adds the understanding pass (functional requirements, negative paths, boundaries, roles, integration, non-functional) for a feature that has to be understood before it can be tested. It is also the canonical home of the shared analysis method (also read by `jira-analyze-epic`), including the **Run Checklist** section and its rules: disjoint from the test case table, every item naming its source, nothing that cannot be executed on the environment as it stands (roles are the usual example — an environment where everyone works as one admin role cannot run a per-role case), at most 8 items, and empty when the cases cover everything. Over-specified on purpose: a terse prompt produced shallow analysis. Follows ticket links found in description/AC *text only*, never `issuelinks`; reads comments; checks existing QMetry coverage; never renders a Figma design or opens an attachment without asking. Its "Save the report" section is how every analysis is saved (md + testcases.json + `report:save`).
- **`jira-analyze-epic`** — sibling stories reviewed together for contradictions between them; no test case table, and each contradiction carries the ask that resolves it rather than repeating itself in a recommendations section.
- **`qmetry-create-tests`** — the saved `testcases.json` into real QMetry test cases via `qmetry:create --from` (dry-run preview, duplicate check, verified link, the project's review status). It does not offer to mark the *cases* Done — that is the reviewer's word, not the skill's — but it does close the **design sub-task** once the cases exist and are reported there, with `jira:qa-subtasks --design-done`: the two are different claims and must not be conflated when reporting back. It creates the story's pair of QA sub-tasks when they are missing (`jira:qa-subtasks`), so the execution one exists before `/test-cycle` needs it. Never assumes the folder or the rows; takes the folder as a pasted URL because folder names in a large tree are not unique.
- **`test-cycle`** — an agreed list of test cases into a QMetry test cycle, verified by reading the cycle back. Two shapes: one story's cases — **always inside a test plan** named after the story, linked to the story and its QA execution sub-task, then commented on the story with `jira:report-cycle`, which names the cycle and the plan each with its link — or a tier of `/regression-scope`, where the plan is asked about rather than assumed. The plan is enforced in code (`create-qmetry-cycle.ts` refuses a cycle that links issues and names no plan, `--no-plan` for the run that really has none), because a plan skipped by forgetting is exactly how it was skipped before. It still names no cycle and picks no folder on its own — conventions and folders are the user's to confirm.
- **`test-run-report`** — an executed cycle's result as a comment on the story and on the QA execution sub-task, with the HTML test report attached to each (`--no-report` to leave it out; the dry run writes the file so it is read before it is sent). The sub-task is where the person who ran the cycle works, so the result is put in front of them rather than only on the story. The counts come from the executions, never from the cycle's status field; an incomplete run is reported as incomplete, and a failed case with no linked bug is resolved with the user before anything is posted.
- **`ac-draft`** — proposed acceptance criteria in the team's format, appended only after approval; undecided behaviour is marked PROPOSED.
- **`regression-scope`** — turns release tickets into a tiered regression scope. It does not use Jira's `fixVersion` (filled inconsistently), reports tickets with *zero* linked test cases first, excludes Outdated cases, and sizes the run in cases, not invented hours.
- **`bug-report`** — a rough observation into a filed bug. It **drafts first and asks second**: from one sentence it writes the whole report to `<slug>.json` in the user's bug-drafts folder (personal, outside the tool) and shows it, with every fact it does not have marked in place as `[NEEDED: …]`, `[ASSUMED: …]` or `[UNVERIFIED]`, so the tester corrects a document instead of answering a list of eight questions. That was the 2026-10-29 change: the skill's gate was right and its interaction was wrong — a thin observation produced a validation error and an interrogation, which is the second most expensive loop after "cannot reproduce". What may be assumed is bounded in the prompt: the environment, the project key and the obvious navigation steps may be `[ASSUMED]`; the expected result **and its source**, reproducibility, what isolation showed, the specific ids and any uncaptured evidence are always `[NEEDED]`, because an assumption the tester can see costs one line while an invented fact costs a round trip days later. It still separates observation from conclusion, still **never invents a reproduction step**, and `[UNVERIFIED]` deliberately survives into the ticket — a report that quietly omits "we did not check another browser" implies a check that never happened. The pure part lives in `src/bugDraft.ts` (unit-tested: `displayBug()` renders an absent required field as the question it waits for, `draftStatus()` sorts the markers into blocking and annotating, `validateBugReport()` is the gate); the script keeps `main()`, so the logic had to leave it to be testable. `--dry-run` renders an **incomplete** draft rather than refusing it — refusing was what made the first look an error — while filing refuses any `[NEEDED: …]` anywhere, including in optional fields, where it would otherwise be published verbatim. `create-bug-report.ts` also refuses attachments that carry a session (unsanitized HAR, tokens), and the dry run reports an unsafe attachment without hiding the draft. The duplicate search is evidence the query found nothing, not proof no duplicate exists.
- **`automate-case`** — one QMetry case into a check of the UI suite: a new Playwright test, or the annotation on an existing test that already checks all of it (linking, never by a similar title — the assertions decide). **It works only for a case the owner approved**: `automation:case` refuses anything else, and the skill stops there rather than drafting "for later", because a test for an unapproved case is what the approval exists to prevent. It writes to the suite's own rules (data made through the API, an assertion per expected result, a reload where the case says "saved"), leaves out and names a step a browser cannot honestly check instead of standing a weaker assertion in for it, and proves the test with `automation:try` — three runs, retries off, so a flaky test cannot read green. A failure the product causes is a finding for `/bug-report`, never a test loosened until it passes. It does not commit: the commit is the owner's yes to the code. Only after it does `automation:set mark-automated` set QMetry's field, and that command refuses without a committed test naming the case.
- **`confluence-search`** — on-demand only, deliberately *outside* ticket analysis: the space is barely maintained, so it never overrides the ticket.

All skills except `jira-analyze` use `disable-model-invocation: true` (only the user can trigger them with the slash command) because they have real side effects or cost real API usage.

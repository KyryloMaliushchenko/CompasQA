# CLAUDE.md

Guidance for Claude Code when working in `console/`. The agent it runs is the root of this
repository, with its own [CLAUDE.md](../CLAUDE.md).

## What this is

**QA Compass's console** — a local web page that shows where a story stands in the QA pipeline
(analysis → test cases → QA sub-tasks → cycle → run → report). It does not talk to Jira or QMetry
itself: it runs the commands of the **agent** — the root of this repository — and shows what
they return. Today it shows a story's saved analysis (`analysis:detail`, with its HTML report),
its QA sub-tasks (`jira:issue`), the test cases linked to it in the project's test management tool
(`cases:story`) and the cycles those cases ran in with their results and bugs
(`runs:story` — found from the cases, one request each, since QMetry cannot find a cycle
by ticket; about ten seconds for a hundred cases). The QMetry stages load separately, so the
Jira card never waits for them — but the two of them share **one** `runs:story` call, read
in `IssueCard`'s `QmetryStages` and handed down, because the cycle form needs the same cycles the
runs list shows (to say which run a new one would be) and that call is the slowest thing here.
`useAgentData`'s `version` argument is how such shared data is re-read after a write; a component
that owns its own request still does it by remounting with a `key`.

At the bottom, **Environment & release** opens with the UI suite's last runs (`automation:results`
— when each ran, where, and what failed on which QMetry case), then hands over the skills that are
about a release rather than a story (`/regression-scope`). Nothing there is about one story.

In the rail, **Needs attention** and **My QA stories** both come from one command
(`qa:attention`). The list says where each of the viewer's stories stands — status, saved
analysis, QA sub-tasks, linked test case count — for the stories with open QA sub-tasks assigned
to them (`currentUser()` is the agent token's owner, so every tester sees their own). The block
above it keeps only what is **unfinished**, as facts the agent derived: requirements edited since
the analysis, execution in progress with nothing linked or with no analysis saved, an analysis
whose suggested cases never reached QMetry, open questions. One command for both, because two
would sweep Jira and QMetry twice for the same stories. Both deliberately leave runs out: they
cost a QMetry request per test case, so they stay in the card a click opens.

Mostly it reads. **A few things change something**, and each one asks the viewer first:

- **Run a skill** in the Environment section starts one of the agent's skills through the Claude
  Code CLI and shows what it answered — the drafted acceptance criteria, the bug report, the
  Confluence findings, the regression proposal. Each runs with its writing tool
  removed, so what comes back is a draft to read, and nothing reaches Jira or QMetry;
- **Ask about this story** opens a panel where a tester puts a question about the story on screen
  and Claude Code answers it, reading Jira, QMetry and the saved analysis and writing nothing.
  Each question is one run with its cost in front of it, a follow-up resumes the same CLI session,
  and the panel hands that session to the terminal when the answer ends in something only Claude
  Code may do;
- the Analysis stage can start a review through the Claude Code CLI — **standard**
  (`/jira-analyze <KEY>`), **questions only** (`/jira-analyze <KEY> questions`, which saves no
  `testcases.json`, so no suggested cases follow it) or **deep** (`/jira-analyze-deep <KEY>`).
  Such a run writes only the user's analyses folder (`compassFolder.ts`) and changes nothing in Jira or
  QMetry, but it takes minutes and spends the viewer's Claude limits;
- the suggested test cases of a saved analysis can be ticked and created in QMetry
  (`qmetry:create --only`), in a folder the **viewer names** — the page never guesses where a
  team's cases belong, and the folder has to exist already;
- the open questions of a saved analysis can be ticked and commented on the story
  (`jira:report-questions --only`). The comment **mentions nobody**: who should answer is a
  judgement about a team, and a wrong mention notifies a real person and cannot be taken back.
  The card instead reminds the viewer to ping whoever owns the ticket, and keeps reminding while
  that comment is still the last word on it;
- the story's linked test cases can be ticked into a new QMetry test cycle inside a test plan
  (`qmetry:create-cycle`), and the cycle commented on the story (`jira:report-cycle`);
- an executed test cycle's result can be commented on the story and on its QA execution sub-task
  (`jira:report-run`, with the HTML report attached unless turned off).
- the story's **missing QA sub-tasks** can be created (`jira:qa-subtasks`), where the project
  keeps the convention. The titles, the type and the statuses are the project's own, read by the
  agent from its profile; the page names none of them;
- the test cases **QMetry added to a new cycle by itself** can be taken back out
  (`qmetry:cycle-unlink`) — see the rule below, because that one exists to undo something this
  page cannot prevent;
- a test case can be **proposed for automation** by anyone and approved or declined by the
  suite's owner, who marks it automated once a committed test names it (`automation:set`); the
  test itself is written in Claude Code by `/automate-case`, which the queue hands over;
- the **UI suite** can be started on an environment, stopped, or scheduled for every morning
  (`automation:run`, `automation:stop`, `automation:schedule`) — by the suite's owner only, on an
  environment picked from the page's own list, never production.

The page sends **which** rows it means, never their text: the agent re-reads the words from the
saved analysis, so a web page cannot put arbitrary content into QMetry or into a Jira comment.

```
browser ── 127.0.0.1:3101 Express (server/) ── serves web/dist, the built page (`qa-compass console`)
   or ── localhost:5273 ── Vite (web/, developing) ── /api proxy ── 127.0.0.1:3101 Express (server/)
                                                             ├── node tsx <agent>/src/scripts/<script>.ts
                                                             │   (cwd = the repository root; the .env is the user's, ~/.qa-compass/.env)
                                                             └── claude -p "/jira-analyze <KEY>" (one at a time)
```

## Commands

```bash
qa-compass console   # the console as a user runs it: builds web/dist when stale, starts the server in-process, opens it
npm install          # at the repository root: npm workspaces install server/ and web/ with the agent

# server/ — Express 5, run by tsx, TypeScript 7
npm run dev          # tsx watch src/index.ts, restarts on save
npm run typecheck    # tsc --noEmit — tsx strips types without checking them
npm test             # node:test — the permission-path rule, the command lists against the agent's registry

# web/ — Vite 8, React 19, TypeScript 6
npm run dev          # http://localhost:5273, proxies /api to the server; open it once with the dev link from `qa-compass console --link`
npx tsc -b           # type-check
npm run lint         # oxlint
```

After a change run the type-check of the half you touched (and `npm run lint` in `web/`, `npm test`
in `server/`). While developing, both dev servers must run for the page on 5273 to work:
`ERR_CONNECTION_REFUSED` on 5273 means Vite is down; a proxy error / "server is not reachable"
means the server is. The server serves `web/dist` only when it exists, and `qa-compass console`
rebuilds it when a source is newer, so a stale build is never what a user sees.

The server finds the agent two folders up (`server/src/config.ts`'s `BUNDLED_AGENT`), so it needs no
setting. The user's `.env` (`~/.qa-compass/.env`, the same file every agent command reads — `compassFolder.ts`) may set `QA_AGENT_PATH` to run
the console against an agent checked out elsewhere; the server refuses to start when the folder it
ends up with is not an agent. `CLAUDE_PATH` is optional (default: `claude` on PATH) and only the Run analysis button needs it;
a `CLAUDE_PATH` that points at no file stops the server, since it is a typo.

## Rules that are easy to break

- **Two lists, and nothing moves between them.** `READ_ONLY_COMMANDS` in `server/src/agent.ts`
  holds commands that only read; `WRITE_COMMANDS` in `server/src/writes.ts` holds the ones that
  change something outside this machine — Jira, QMetry, or an environment the team works
  in. They are separate files with
  separate runners so neither can grow into the other by accident. Never put a command that
  writes in the read list — and not a write command's `--dry-run` either (`jira:qa-subtasks
  --dry-run` reads Jira and writes nothing, and it is still one flag away from creating two
  sub-tasks). Nothing goes into the write
  list that the viewer cannot see the result of and undo; everything else stays in Claude Code,
  where the agent's guard hook asks before each one.
- **A stage asks what the project's tool can do** (`issue.project.testManagement.can`), never
  whether it is QMetry: a project that keeps its cases in no tool gets a stage saying so and no
  request at all, and the header shows the QMetry or Xray pill only once that tool has been asked. A read an
  experimental tool holds back until `tool:check` passes it (`awaitsCheck`, `awaitingCheck`) is
  not "no tool": its stage shows `ToolCheckNote`, with a button that runs `tool:check` on that
  story, and the rail says `waits for tool:check` — "no test cases" there would be a claim about
  coverage nobody made. The check's answer carries the tool as this computer may now use it
  (`testManagement`), and `IssueCard` keeps it, so a passing check switches the reads on in place:
  the stages and the rail read the card's tool, not the one the story was opened with. Each
  stage's note shows the line about its own read. The setup page offers the same button beside a
  project whose `setup:status` entry lists `awaitingCheck`, without a story, so the agent tries
  the project's most recently updated ones.
- **The setup page has a third list, and it changes only this machine.** `SETUP_COMMANDS` in
  `server/src/onboarding.ts` — `setup:status`, `setup:check`, `project:init`, `tool:check`,
  `cases:import` — read Jira, QMetry, Xray and Figma and write the viewer's own `.env`, profiles,
  check results and CSV imports, nothing the team sees. `tool:check` (`POST /api/tool-check`, `checkTool()`) takes a project key
  and at most one story of that project, so no flag reaches the command — `--shapes` writes a file
  at a chosen path and stays in the terminal — and it has five minutes, because reading a story's
  runs in QMetry costs a request per test case. Its runner does
  not go through `agent.ts` on purpose: a check of a mistyped token must not paint Jira red in the
  header, which reports how Jira answers the values in use. A typed value is checked by
  `setup:check` in that one child's environment before `keep()` writes it, and `keep()` also sets
  it in the server's own `process.env`, which every agent command inherits — so nothing needs a
  restart. Until `ready` (a Jira connection and one usable profile) the setup is the whole page,
  because every other part needs both and would only fail one request at a time; afterwards it is
  the **Setup** button in the header.
- **A CSV import is the one route that takes files** (`POST /api/csv-import`, `importCsv()`,
  `server/src/csvUpload.ts`). Its body may be ~81 MB (60 MB of files in base64) where every other
  route takes 16 KB, so the request is refused unless it comes from the page *before* the body is
  read, and the larger limit is mounted for that path alone. `stageUpload()` checks every value
  the page can type (file names stripped of folders and of characters a file system reads, column
  names without newlines, result words that cannot read as a flag) and writes the files to a
  `mkdtemp` folder in the system temp; `importCsv()` deletes it in `finally`. The agent's `--json`
  answers a refusal of the files as `ok: false` with the problem, the field and every file's
  columns, so `CsvImport.tsx` marks the column to change. The page offers **Import** only for
  exactly what it previewed — files, columns, result words and tool name — because a wrong guess
  would read as coverage. A project kept in CSV with nothing imported on this computer
  (`awaitsImport`) is asked nothing: its stages say where to import and the rail says *waits for a
  CSV import*; once imported, each stage names its files and when they were read, and its reads
  are never reused from an earlier answer (they cost nothing, and must show a new import at once).
  Closing the setup page reads the open story again if something was saved there, since its tool
  may have changed.
- **A write takes row numbers, never text.** `createTestCases` and `commentQuestions` pass
  `--only <ids>` and let the agent read the words out of the saved analysis; `reportRun` re-reads
  the cycle from QMetry instead of taking the numbers the page displayed. An argument that
  would be read as a flag is refused first (`checkArgument`): `execFile` stops an argument
  becoming a *command*, but a folder path of `--create-folders` would still become an *option*,
  and that one turns a typo into a new QMetry folder tree instead of the error it should be.
  `--create-folders` is never passed. One write at a time, or two clicks create the cases twice.
- **Ticking does not decide what a cycle holds, and the page may not pretend it does.** Linking a
  cycle to a story is what makes the run traceable, and QMetry answers an issue link by syncing
  **every** test case linked to that issue into the cycle — another team's UAT cases included. So
  a cycle built from four ticked rows comes out holding forty, and for one release of this page it
  reported "4 cases linked into the cycle" while the team opened a cycle of forty. The agent
  already knew: `qmetry:create-cycle` reads the cycle back *after* the issue link and writes
  `inCycle` and `addedByIssueLink` beside `requested`. Those are the numbers to show —
  `linked.length` alone is the count of a request, not of a cycle. The form says so **before**
  the click, because the alternative is a tick box that does nothing, and the result offers
  `qmetry:cycle-unlink` for exactly the keys the agent named. That offer belongs **at creation and
  nowhere else**: a cycle a minute old has been executed by nobody, so a case leaving it loses
  nothing, while the same button beside a run in progress would throw away a tester's Pass or Fail
  with the case. Do not move it into the Test runs stage.
- **A missing QA sub-task is offered, not invented.** Where the project keeps the convention and a
  role has none, the card creates them (`QaSubtasks`, `jira:qa-subtasks`). Everything about them
  is the project's: the sub-task type, the two titles and the in-progress status come from the
  agent's profile, and a project without one is refused there — this page names no title. It is
  not offered on an issue that is itself a sub-task, nor on an epic, both of which the agent refuses
  outright; listing two roles as "not found" there and offering a button that cannot work — or, on
  an epic, one that files QA work where nobody looks — would be two wrong answers to the same
  question. Which is which comes from `issueTypeLevel` (Jira's `hierarchyLevel`), not the type's
  name: names differ per project (`Sub-task`, `Subtask`), the level does not. `--design-done` is deliberately not offered either: moving the design
  sub-task to done is a claim that the test cases are written, and nothing on this page can see
  whether they are. The run is idempotent — an existing sub-task is kept, a colleague's assignee is
  left alone — so the second click repairs instead of twinning. Afterwards the list is **re-read
  from Jira**, never patched from what the POST replied, and a re-read that fails says so rather
  than leaving "not found" above a sub-task that now exists.
- **Anyone proposes a case for automation; only the suite's owner decides** (`TestCaseList`'s
  "Automate" tick, `AutomationQueue` in the rail, `automation:*` in the agent). The tick appears
  only where the project's profile has an `automation` block — and the page names no
  project itself. Ticking and saving proposes (QMetry's "Automated" field → "In progress"),
  unticking withdraws ("No automation"). **Not "To be automated"**: the analysis sets that by
  default and thousands of cases in a real project carry it, so it cannot mean "somebody asked"; "In progress" was on
  three. The owner's yes is recorded in the agent's `automation/approved.json`, which changes only
  through a commit — a QMetry field anyone can edit would make "only the owner approves" a hidden
  button rather than a rule. Who the owner is, and who may do what, is the **agent's** to decide
  (`automationApproval.ts`'s `refusal`): the queue answers `{owner: false}` to anyone else without
  asking QMetry, and `automation:set` refuses their approvals; the page only hides what would be
  refused. An approved case is locked for everyone but the owner, an automated one for everybody.
  Ticks are saved together behind one primary button and a confirmation, like every picker here,
  and every QMetry change is read back by the agent through the search's `customFields` filter —
  the only way the field can be read at all, since the search refuses it in `fields`.
- **An approved case gets its test in Claude Code, and is marked automated here only once a
  committed test names it** (`AutomationQueue`'s approved list; the agent's `/automate-case`,
  `automation:case`, `automation:try` and `automation:set mark-automated`). Writing a test is code
  to read and to run three times with retries off, so it is a hand-off, not a button: each approved
  case without a committed test offers `/automate-case <KEY>` to copy, and the block ends with
  `WhereToRun`. The skill refuses a case the owner has not approved — the refusal is in the agent
  (`automation:case`), not in which rows this page happens to show. It is not in `skills.ts`: it is
  about one case and the owner's queue is the only place it is offered. Which test covers which
  case is the agent's answer, read from the suite's code (`playwright test --list`, each test's
  `case` annotation) and shown as file, line and title, with whether the commit exists — never a
  match by title. A case whose test is committed can be ticked and marked automated behind one
  primary button and a confirmation that says what the field claims, and the agent refuses a key
  no committed test names, because "Automated" is a claim to the whole team and a test only in a
  working tree can disappear with a checkout. A suite that does not load is said (`suiteError`),
  and then no case is offered for marking — not knowing is not the same as no test. A try in
  progress holds the same lock as a run and shows in the UI automation block as one, with Stop;
  it writes no live file and publishes nothing, so the block says its verdict is in the Claude
  Code session that started it.
- **The suite's results are what it recorded, for everyone, and nowhere near QMetry**
  (`AutomationRuns.tsx` at the top of the Environment section, `SuiteResult` under a case's title,
  the agent's `automation:results`). The suite runs on one machine; the agent publishes each run to
  its own `automation-results` git branch (the last seven), and every tester's console reads that
  branch — so the six o'clock run is on everyone's screen without the owner's PC being on, and no
  result is written into QMetry, which is a decision, not a gap. The read does a `git fetch`, which
  moves this clone's remote-tracking ref and nothing else; that is why it sits in the read
  list and `automation:publish` (a push) is in neither. **Everything said is the agent's**: the
  verdict per case (`byCase`, the newest run that *tried* it — a skip never hides a real result),
  a failure's cause (`environment` for a dropped connection or a host that would not serve
  `/login`, otherwise "to triage", because a missing element reads the same whether the product
  regressed or the selector rotted), and a night the login failed, which arrives as `blockedBy`
  and is said as **"Nothing was checked"**, never as 0 failed — that is the morning the block most
  needs to be right on. A run only on this machine says so ("not published"), and a `--grep` run
  says it is partial. The live run exists only on the machine running it, so only there does the
  block poll (every 15 s while checks report, every 5 s before the first one or while it
  publishes, keeping the last answer on screen). Times come from the run's absolute
  `finishedAt`/`ranAt` into the viewer's clock; the folder name is the runner's local time with no
  zone. The environment is named from `environments.ts` by host, and is the host where that list
  has no entry. The case line is under the title rather than a column, because most cases have no
  test and a column empty on every row but three is noise. Which test covers which case is the
  test's own `case` annotation — the page never matches a test to a case by its title.
- **Only the suite's owner starts it, and the question before a run says what the run does**
  (`SuiteRunner.tsx`, inside the UI automation block; the agent's `automation:run`,
  `automation:stop` and `automation:schedule`, and the read-only `automation:runner`). It passes
  the test the hand-off rule below uses: once started, a run needs nothing a person must supply —
  it signs in by itself, through the suite's own setup — and it leaves behind a result, not a
  changed environment, provided the tests delete what they make. Who the owner is, is the agent's
  (`suiteOwnership`); anyone else gets `{isOwner: false}` and the block draws nothing. The
  environment is **picked** from `environments.ts` (a product marked `suite: true`) with
  production taken off, never typed, and the agent refuses production in code anyway
  (`suiteTarget`, the hosts in the agent's `PRODUCTION_HOSTS`), with no flag to get round it. The confirmation names the environment and its host, what the run does there, how
  long the last whole run there took if this browser has seen one, and that the result is
  **published for everyone**: the first publish creates the shared branch, so a run is a write
  like any other. **A run is detached** — `automation:run --detach` returns in under a second and
  the suite goes on in its own process, which is how twenty minutes fit through a write route
  that stops at five — and the agent's lock (`runs/runner.json`, and `live.json`'s pid for a run
  started in a terminal) keeps it to one run whoever started it. **Stop** kills the process tree,
  publishes nothing, and says that whatever a test had made and not yet deleted stays there —
  when nothing can be undone, the page says what is left behind. A run started in a terminal gets no Stop here:
  its terminal is where it is stopped. The **nightly run** is a Task Scheduler task (Windows) or a crontab line (macOS, Linux) on
  the owner's computer, written by the agent (Task Scheduler: while logged on, wakes the computer,
  two hours at most; cron: only while the computer is awake; either way a missed morning is skipped
  rather than caught up); 06:00 Kyiv is the default because Ukraine has
  not started and America has finished. The block shows what the scheduler itself reports — next
  run, last run, how it ended — not what this page last asked for, and settings whose task was
  removed by hand say so. Scheduling, moving and turning it off are each a write behind a
  confirmation.
- **The page invents no team convention — it repeats back the one the data already shows.** How a
  team names its test cycles (`<PREFIX>_RUN_01_…`, say) lives in the agent's `/test-cycle` skill,
  which is explicit that the name, the folders and the priority are *asked* and never assumed. So
  `CreateCycle`'s four fields start filled, and **not one of them is a pattern this repository made
  up** (`web/src/cycleNaming.ts`): the run number and the prefix are parsed out of the cycles the
  story has really run in, the plan is named after the story because that is the agent's own rule
  (the plan carries the story, the cycle carries the run number), and the two folder ids are where
  this browser last created a cycle and a plan. Each one says in the form where it came from, each
  stays editable, and what is remembered afterwards is **what the viewer actually created with**,
  never what was offered — so a fresh browser with no earlier run proposes `RUN_01_<summary>` with
  no prefix rather than guessing one. Only cycles named as numbered runs are counted: a
  release-wide UAT that happens to hold the story's cases is somebody else's cycle, and it is
  listed as excluded rather than quietly dropped, because the viewer is being asked to agree with a
  number. Folders are still ids from a search of QMetry's real tree (`qmetry:folders --kind
  cycle|plan --json`, which is why that flag exists), and a stored value that is not an integer id
  is discarded on read, never coerced. What the *agent* decides stays with the agent — the fix
  version and sprint off the linked issues, and reusing a plan that already carries the summary
  instead of twinning it.
- **A skill the page runs gets its writing tool taken away.** `server/src/skillRun.ts` is the
  registry of skills the page may start headless, and what each may do. The reason a skill
  "needs a conversation" is almost always one tool: `/ac-draft` asks before `jira:append-ac`,
  `/bug-report` before `jira:bug`. Leave that tool out and the run produces the draft and stops —
  which is the half a page can honestly do, with applying it left as a separate, read-first act.
  Never grant a write here to save the viewer a step: a headless run has nobody to show the
  wording to, which is the whole reason the skill asks.
- **Feedback is a GitHub issue the viewer posts themselves** (`Feedback.tsx` at the very bottom
  of the page, `feedback.ts`). The field opens `<bugs.url>/new` in a new tab with the title and
  body filled in — the text, the version and the OS — and the server takes no part: no route, no
  credential, nothing sent until the viewer presses Submit on GitHub, where they can still change
  every word. The address and the version come from the root `package.json` (`bugs.url`,
  `version`) through Vite's `define`, and `vite.config.ts` refuses to build when `bugs.url` is
  not a GitHub issues page. **No story key goes with it**, and the field says to leave keys, links
  and names out: the issue is public and they belong to the viewer's company. The limit is on the
  link (`MAX_LINK`), not on characters typed — Cyrillic grows six-fold when encoded, and GitHub
  answers a link that is too long with an error page instead of the form.
- **A question is content; what runs is still the server's** (`server/src/askRun.ts`,
  `web/src/ask.ts`, `AskPanel.tsx`). The page refuses to judge — the pipeline gives no advice, the
  run report makes the viewer look instead of deciding, and the requirement-changes stage never
  says "re-run the analysis". The panel is the other half of that: **where the page has
  deliberately not judged, the viewer may ask**, and the answer comes back marked as Claude's
  reading, with its cost, never as something the page counted. It is not a contradiction of "the
  prompt is never built from what the browser sent", and the line is worth keeping straight: the
  prompt shape and the tool list are the server's fixed table, and the viewer's words go in as the
  question — exactly as `/bug-report` takes what the tester saw. The browser never picks *what*
  runs. Three things hold it inside the rest: **it can only read** (not one write command is in
  `ASK_TOOLS`, so a headless run needs nobody to approve anything — the same subtraction a skill
  gets, applied from the start); **one turn is one run** through the same single lock, cockpit and
  Stop, and the process exits with the answer, so a panel left open blocks nothing; and **a
  follow-up resumes the CLI's own session** (`--resume`), which is also what the hand-off hands
  over — `claude --resume <id>` continues the very same conversation in the terminal, where a
  write can be approved. That hand-off is the honest end of every answer that needs one: the
  panel's job is to get the viewer to the edge of a decision, not past it.
  Asking is **not** behind a `window.confirm`, and that is deliberate rather than an oversight: a
  question takes about a minute and gets asked several times in a row, and a dialog on each one is
  a dialog people learn to click through — which would also teach them to click through the
  analysis's. The price is on the button and beside it instead, and the button is `.action.primary`
  because it spends.
- **No *skill* that acts on the shared environment is startable from the page.** A scan that
  drives real browsers over the product, puts load on an environment the team works on, or moves
  a baseline the whole team's next scan is judged against stays a hand-off, however convenient a
  button would be. The test that decides it is not "does it touch an environment" — the UI suite
  runs on one and is a button. It is **what the run needs that a headless run cannot supply, and
  what it leaves behind.** A run that may open a login window for a person, or has to agree a
  scenario before it measures, cannot run headless; one that moves something shared and single
  should not. Against that: the suite asks nothing once started and leaves a result rather than a
  changed environment. Decide a new one on those two questions, not on whether the word
  "environment" appears.
- **A skill already replaced by a picker is not in the registry** — `/qmetry-create-tests`,
  `/test-cycle`, `/test-run-report`. The picker is deterministic, instant and
  costs no Claude limits; asking a model to do the same thing is strictly worse. Nor are they in
  `web/src/skills.ts`: a replaced skill is gone from the page, not offered beside the thing that
  replaced it.
- **One Claude Code run at a time, whichever started it.** `server/src/claudeRun.ts` holds the
  spawn, the stream-json parsing and the single lock; `analysisRun.ts`, `skillRun.ts` and
  `askRun.ts` are three registries on top of it. Two runners with two locks would each think they
  were alone and spend the viewer's limits twice — so a fourth kind of run is another registry,
  never another runner. `GET /api/run` is the one place the page asks what is running.
- **A run shows what it is doing, and can be stopped** (`RunCockpit.tsx`, `applyEvent`). The server
  keeps from the stream: every step with when it began, the last text Claude wrote between tool
  calls (one line — the difference between "thinking" and "stuck" in minute three), and tokens
  read and written as the CLI reports them. Usage is summed **per message id**: the CLI repeats a
  message's usage on each of its blocks, and adding every event counts it several times; the
  result's own totals replace the sum at the end. The estimate is **the viewer's own** — this
  browser's last runs of the same kind (`runDurations.ts`, successful runs only); with none there
  is none, and the bar stripes instead of pretending to measure. Past the slowest earlier run it
  says "longer than any of your last N" rather than sitting at 99 %. Stop (`POST /api/run/stop`,
  behind `fromThisPage`) asks first, records why the run ended, and kills the **process tree** —
  the agent's scripts outlive their parent otherwise (`taskkill /T` on Windows, the process
  group elsewhere — `src/processTree.ts`); the 15-minute timeout uses the same, and so does
  stopping the console, which takes a running Claude down with it.
- **`web/src/skills.ts` is what is handed over instead of run**, and the stages show it under
  "More in Claude Code". **A handed-over command must say where it runs**: the skills live in the
  agent's `.claude/skills/` at the repository root, so a Claude Code opened in `console/` has none
  of them and answers that the command does not exist. That block is `web/src/WhereToRun.tsx`: it names the
  agent folder (`GET /api/setup`) and offers `cd "<agent>" && claude` for anyone without a session
  open. **It belongs wherever there is a Copy button, and once per section.** It used to live
  inside `SkillCommands`, which meant a section whose rows each handed over a
  command had the only sentence saying where to paste one sat inside a *collapsed* block below
  them, about different skills — the same half-feature one level up, which is why `SkillCommands`
  now takes `whereToRun={false}` where the section says it itself. A copy button that leaves the
  viewer guessing where to paste is half a feature.
  **A command with no Run button must say what to do, and only then why** (`HandOff`, from
  `skills.ts`'s `handOff`). It first read "No button here: it drives real browsers…" — a
  justification, answering a question nobody asked, while the tester went on looking for a
  control that does not exist and asked again how to use it. The action leads and points at the
  block below; the reason follows, because it is also what they deal with once they paste it (a
  login to complete, a scenario to agree). Keep it short: a section carrying three of these
  repeats its first clause three times, and a paragraph people skip is no better than the
  missing button. It is rendered in both blocks: a rule that holds only in the section it was
  written for is not a rule.
  **A field must visibly do something.** Typing a skill's argument into its field changed only small
  monospace text inside the button beside it, so it read as a field that does nothing — and
  Enter, which is what a person presses next, did nothing at all. Enter now copies and the
  button says "Copied!", which is why the copy action lives in `useCopy` (`web/src/copy.ts`)
  instead of privately inside `CopyButton`.
  **A row has one field, and both of its buttons read it.** `SkillRow` owns the argument;
  `RunSkill` is given it rather than keeping its own. `/regression-scope` is
  about a set of tickets nobody but the tester can name — which release, which of them are
  really in it — so the page asks (`skills.ts`'s `input`, or the runnable skill's own
  `input` from `GET /api/skills`, which wins, because the page must not disagree with the server
  about what a run expects). Two boxes for one answer, or a Copy that hands over
  `/regression-scope` with the keys dropped, is the question asked twice. The field starts from
  the story key only where the command really uses its argument (`command('x') !== command('')`):
  `/bug-report` takes what you saw go wrong, and a key typed into that box is a wrong answer put
  there by the page. It is not conditioned on the field being visible — which skills are runnable
  arrives from the server after the row mounts, and a field that appears a moment later would
  have missed its initial value. Pasted whitespace collapses to single spaces (`cleanArgument`):
  a column of keys copied out of Jira is one argument, and a newline would make one pasted
  command into several.
  A skill that is really "pick rows, run a script" becomes a picker
  instead. A skill that is not about one story — `/regression-scope` today — never goes on a story card: it lives in the **Environment &
  release** section below it, because offering a scan of the whole product on a ticket says it
  has a ticket's context. Adding a skill means deciding which of the three it is; do not grow a
  menu of every command the agent has, because Claude Code already is that menu and does it
  better.
- **A ghost action (`.action.ghost`) changes nothing by itself** — it previews, or hands a command
  over. It is visually distinct from a button that writes because a tester has to tell those
  apart without reading: one spends their Claude limits or writes where the team looks, the other
  does not. The cycle's **Preview** is a `qmetry:create-cycle --dry-run`, which creates nothing
  but still goes through the *write* route and its guard — a `--dry-run` is one flag away from the
  real thing, and it is the only thing that can say whether the test plan is created or reused.
  It shows the agent's own output verbatim rather than paraphrasing it.
- **Where a skill's value is judgement, the page states the facts and the person judges.**
  `/test-run-report` exists because a run needs reading before it is reported: Not Executed is
  not a pass, and a failure with no bug linked is how a defect gets lost. So `ReportRun` shows
  the counts, says when the run is incomplete, says how many issues the cycle covers (a release
  cycle covers a hundred, and the comment reports all of it), lists the linked bugs — and an
  incomplete run needs an explicit "report it as a partial run" before the button works. Never
  replace such a skill with a button that decides; replace it with one that makes the viewer
  look. The numbers the agent computes (`complete`, `failedWithoutDefect`) are what to show —
  the page never derives them itself.
- **A closed bug with its case still red is listed, not judged** (`RetestQueue.tsx`, the agent's
  `retest`). Which bug is done is Jira's status category, never a list of status names — one real
  project has Closed, Cancelled, UAT DONE and QA Done. Each entry shows the case's results in its other cycles
  beside it rather than being dropped for a pass there: with no execution dates in the results, that
  pass may be the retest or may predate the bug, and only a person can tell. Which result is a pass
  is the agent's `outcomes`, never the word. The one thing said in
  words is "fails in every cycle it is in", because it is a plain fact about the chips next to it;
  those entries sort first. A cancelled bug stays in the list on purpose — the case is still red,
  and somebody has to decide whether the case or the bug was wrong.
- **A failure with no bug starts a draft, from the facts, and stops where the facts do**
  (`DraftBug.tsx`, in the run report). The field of `/bug-report` is filled with the case, its
  title, the cycle and the story, ending at "Seen: " with the cursor there — what went wrong is the
  one thing only the tester who saw it can write, so Run stays hidden until something has been
  added (rewriting the facts counts). It is the same runnable skill as the stage's own row, with
  `jira:bug` removed: the result is a draft to read, never a filed bug.
- **The analysis run gets exactly its tools.** `server/src/analysisRun.ts` passes
  `--allowedTools` itself: the headless CLI ignores the agent's `.claude/settings.json` (the
  workspace is untrusted for it), and that file would grant far more anyway. `figma:fetch` and
  `jira:attachment` stay out because the skill must ask before them and nobody can answer;
  `PowerShell` is disallowed so the same commands cannot go around the Bash rules. A chained
  command (`cd … && qa-compass …`) is refused by the allowlist — that is the point, not a bug.
  `jira-analyze` and `jira-analyze-deep` declare the same tools, so one list covers both; `Read`
  is also what lets the standard review read the method out of the deep skill, where it lives.
- **The prompt is never built from what the browser sent.** The page names a review
  (`standard` | `questions` | `deep`); the words belong to the `REVIEWS` table in
  `analysisRun.ts`, and `isReviewKind` refuses anything else with a 400. Adding a review means
  adding a row there and its `Skill(...)` to `ALLOWED_TOOLS` — never interpolating a string.
- **Every POST is guarded against other sites.** `POST /api/issue/:key/analysis/run`,
  `…/test-cases`, `…/questions`, `…/cycle`, `…/run-report`, `…/ask`, `/api/run/stop`,
  `/api/automation` and `/api/automation/{run,stop,nightly}` all go through `fromThisPage`: the `X-QA-Pipeline: run` header
  (a cross-site page cannot send it without a CORS preflight this server never approves),
  an `Origin` from `PAGE_ORIGINS` (the dev page on 5273, the built page on 3101 under either name).
  **Every** request — reads included — must carry a `Host` from `PAGE_HOSTS` (a middleware before
  all routes): a site that rebinds its own name to 127.0.0.1 would otherwise read a story's
  requirements through the read routes, which have no other check. Never add CORS headers or
  relax these checks — the run spends the viewer's Claude limits, and the other two write where
  the whole team looks. One analysis at a time (409 otherwise), stopped after 15 minutes, and refused with a 503 when
  the CLI cannot be started (`claudeProblem` in `claudeRun.ts`, also sent by `GET /api/setup`, so
  every Run button is disabled and says why **before** the click — on Windows that includes a
  `claude.cmd` from `npm i -g`, which `spawn` without a shell cannot start); one
  write at a time (409 otherwise), stopped after 5 minutes.
- **Reports are served from the user's analyses folder only**, read-only, under `/api/reports`
  (`express.static` with `dotfiles: "deny"` and `index: false`); traversal out of the folder was
  checked against a real folder with decoy secrets next to it.
- **A report runs no script, and the page runs only its own** (`server/src/securityHeaders.ts`).
  A report is rendered from ticket text — anyone who can edit a ticket writes it — and served
  from the console's own origin, so a script that got past the renderer could post to every write
  route with the right Origin and header and pass `fromThisPage`. Its
  `Content-Security-Policy` is therefore `sandbox` with no scripts: the document gets an origin of
  its own (a request from it says `Origin: null`), and neither a `<script>` nor an `onerror`
  runs. Checked with a planted report that tried to change a setting: blocked, nothing posted. The
  page's own policy allows only its own scripts (`script-src 'self'`, no inline script — which is
  why the theme is set by `web/public/theme-init.js`, not by a script in `index.html`), talks
  only to this server, and cannot be framed. Never add an inline script or a third-party origin
  to the page; never give reports `allow-scripts` or `allow-same-origin`.
- **No shell, ever.** Agent scripts are started with `execFile(process.execPath, [tsx cli,
  script, ...args])`, so an argument cannot become a command. Do not switch to `exec`,
  `spawn(..., { shell: true })` or `npm run` (on Windows that needs a shell). Issue keys are
  still validated (`isIssueKey`) before anything runs.
- **`GET /api/setup` sends `QA_AGENT_PATH` and `CLAUDE_PATH` to the page**, which needs them to
  say where a handed-over command runs. That is not a leak and not a contradiction of the rule
  below: these are the viewer's own paths, on the viewer's own machine, sent to a page only they
  can open. What stays out of the page is a *stack trace* full of local paths — noise that says
  nothing to the person reading an error.
- **No credentials here.** The agent reads the user's `.env` (`~/.qa-compass/.env`), outside both
  the agent and this console. Nothing in this repo needs, stores or forwards a token.
- **A Claude Code run gets no token** (`environmentForClaude` in `src/home.ts`, used by
  `startClaude`). The server's own environment holds the `.env`'s values; a run reads text other
  people wrote, so it is started without every variable the file supplied, keeping only what
  Claude Code itself reads (`ANTHROPIC_*`, `CLAUDE_*`, proxies). It loses nothing: every
  `qa-compass` command it starts reads the file itself. Never pass `process.env` to that spawn.
- **The server binds to 127.0.0.1** and has no CORS: the page reaches it through Vite's proxy
  (`web/vite.config.ts`). Binding to all interfaces would expose a process that runs commands.
- **The API answers only a browser that holds the console's key** (`server/src/access.ts`,
  `src/consoleKey.ts`). 127.0.0.1 keeps the network out, not the other accounts on the same
  machine, and `fromThisPage` stops browsers, not `curl` — while every route acts with this
  user's tokens. So `accessControl` runs before every route: under `/api`, however the path is
  spelled (Express routes ignore case and doubled slashes, so the check does too), a request
  without the `qa_compass_key` cookie is answered 401 — JSON with `locked: true`, on which the
  page draws `web/src/Locked.tsx` instead of the app. Three paths hold no data and stay open:
  `/api/health` (which then says `locked: true` and nothing else), and `report.css`/`index.css`,
  which a sandboxed report fetches from an opaque origin and so without the cookie.
  `/api/session` takes the key — a POST from `<home>/console-open.html`, the file
  `qa-compass console` opens, or a GET from the link `--link` prints — sets the cookie
  (HttpOnly, `SameSite=Lax`) and sends the browser on to the page. The key never goes on a command
  line, which other accounts can read; that is also why Windows opens the file with
  `explorer.exe <file>` and not `cmd /c start`, which would split a path at an `&`. Never add a
  path that returns data to `PUBLIC_API`, and never print the key anywhere but `--link`.
- **Need new data? Extend the agent, don't re-implement it.** Jira/QMetry logic and team
  conventions live in the agent (layer 1, unit-tested). Example: which sub-task is the QA
  design one comes from the agent's `qaRole`, matched by the same code `jira:qa-subtasks`
  uses; the UI never guesses from titles. The fields the page reads are listed in
  `web/src/issue.ts`, and the agent's CLAUDE.md records that this UI depends on them.
- **Agent errors:** the first stderr line (the agent's own message) goes to the page, the stack
  trace with local paths goes to the server log. The HTTP status is read from
  `returned NNN` in that line; Jira's 404 becomes our 404, other failures 502. On Windows a
  failing agent script often exits with `0xC0000409` (a libuv assertion during
  `process.exit`), so only success/failure and stderr are meaningful, never the exit code.
- **Jira's 404 means "missing or no access"**, so the page never claims an issue does not
  exist.

## UI conventions

- **The page answers three questions, in this order: where is this story, what do I do next, and
  what will this button cost me.** Everything below is in service of those.
- **The pipeline is the page's premise, so it is drawn.** `Pipeline.tsx` puts four steps across the
  top of the card — analysis, sub-tasks, test cases, runs — each with a state, a one-line fact and
  a link to its stage. Every state is derived in `web/src/pipeline.ts` from data the card already
  holds; none of it is advice about what a team should do next. Two states earn their keep by
  refusing to flatter: `unknown` while QMetry is still answering (the Jira card arrives seconds
  first, and "none yet" would be wrong exactly while someone is looking), and `partial` for a
  cycle that exists and has executed nothing — the same "Not Executed is not a pass" trap the run
  report makes the viewer read, one step earlier. `partial` also holds until **every** case has run
  somewhere, counted per case (the agent's `casesExecuted`): summing the cycles once ticked
  a story green as "40 executed" with 25 of its 120 cases ever run. With no execution dates in the
  results, a fail or blocked result in any cycle keeps it unticked too, rather than guessing which
  result is the latest — and so does a result the tool's vocabulary does not know (`other`, for
  example one still in progress), which is not a pass. The fact names those results in the tool's
  own words, failures first. The marker, the colour **and** a word all carry
  the state; the word is visually hidden but read out, because a coloured stripe says nothing to
  someone who cannot see it.
- **A saved analysis says when the requirements moved on after it** (`ChangedRequirements.tsx`,
  `jira:requirement-changes --since <savedAt>`). Testing against last week's AC is the costliest
  quiet mistake there is: the review still reads well and nothing else on the page notices. The
  Analysis step goes `partial`, the heading carries a badge, and the stage lists each field with its
  edit count, last author and the net diff from the text the analysis saw to the text now (old
  line first, signed `−`/`+` so the colour is never the only carrier). It never says "re-run the
  analysis" — whether a reworded line changes the tests is the tester's call. Edits the agent marks
  `formattingOnly` get one quiet line and do not move the step: real stories are recoloured
  constantly while being written, and an alarm over a recolour teaches people to skip the real one.
  The request is made only once there is a saved analysis, and the server accepts `since` only as
  an ISO time — it ends up in the agent's argument list.
- **A stage announces itself and its state in its heading** (`Stage.tsx`: title, chips, one
  action, `id` for the strip to link to). The state used to be a sentence below the title —
  "short review · saved 28 Oct 2026 · 14 suggested test cases" — which is something you read, not
  something you see, while the title itself was `0.8125rem` uppercase grey and quieter than any
  line under it. A **chip** is a fact the page counted; a **badge** is a status from Jira or
  QMetry with a colour that means something. Do not dress one as the other.
- **Three levels of action, and the level is what it costs** — a tester has to tell them apart
  without reading the label. `.action.primary` (filled) writes to Jira or QMetry, or spends the
  viewer's Claude limits. `.action` (outlined) does something that writes nothing and costs
  nothing: opens a report, opens a story, searches QMetry's folders. `.action.ghost` (dashed)
  produces nothing at all: a dry run, a command copied for elsewhere. Before this, "Run analysis"
  — minutes of a model and the viewer's own limits — looked exactly like "Open report". The level
  is the cost and never the prominence: real work that writes nothing and spends no limits stays
  outlined however central it is to its block, because the moment the rule bends to "the main
  button of the block" the signal is gone.
- **One definition per shared class, unprefixed in `index.css`.** `.action` was defined twice —
  `.stage .action` in `AnalysisStage.css` and `.environment .action` in `Environment.css` —
  identical when written and already drifted: only one had a `:disabled` state, so a dead button
  in the Environment section still looked clickable. See the longer rule further down; this is the
  fourth instance and the first that was a *copy* rather than a scope.
- **Two panes, and the rail holds what you navigate by** (`App.css`): the story search, the
  viewer's open QA work and the recent stories. All three used to sit *below* the card, which on a
  story with an analysis and a run is two screens below it — a work queue nobody scrolls to is a
  work queue nobody uses. The layout is one grid with three areas, so the single column a phone
  gets is ordered the way the work goes (find, story, lists) rather than the way a desktop rail
  reads. Nothing says "on the left": that is wrong at half the widths this page is opened at.
- **The reminder states facts, and the agent is what decides which** (`NeedsAttention.tsx`, the
  agent's `src/qaAttention.ts`). "Execution is in progress and no test case is linked in QMetry",
  never "you should write test cases" — this is the easiest place on the page to start telling a
  team how to work, and the one where it would be most wrong. Which checks exist and in what
  order is the agent's, derived and unit-tested there; the page draws them and maps each kind to
  the stage that answers it. **A reminder that fires on things that are fine is one people learn
  to ignore**, so a story with no cases while its *design* sub-task is in progress raises nothing
  — that is the work, not a gap. It sits above My QA stories and is a second list of the same
  stories on purpose: the list answers "what am I on", this answers "what is waiting", and three
  lines read in a second beat six rows of chips to compare. It shows the first five and puts the
  rest behind one click, because a wall is not a reminder; the heading always counts them all.
  Nothing in it is coloured by severity — a list that shouts at its own top row teaches people to
  read only that row — and when the read fails the block is **left out entirely** rather than
  saying "nothing is waiting on you" about stories nobody could read.
- **The address bar names the story** (`?story=PROJ-123`, `web/src/lookup.ts`): a link opens it,
  Back returns to the one before, a tab says which it holds. Opening a story pushes; following the
  address bar (a link, Back) does not, or Back would go nowhere. An answer that is not a story — a
  choice, an error — takes the key out of the address, so the URL never names a card that is not
  on screen. `?q=` is for the browser's address-bar keyword (Chrome site search with
  `http://127.0.0.1:3101/?q=%s`, so "qa PROJ-123" or "qa <Jira link>" opens it): it is read like a
  paste, and replaced by `?story=` — or by nothing — once read. What the address asks for is worked
  out before the first render (`arrival`), so the page never shows the welcome text first.
- **Motion carries the state, and only the state.** Switching stories is a view transition
  (`viewTransition.ts`) in which the story key is the one thing that moves — from the list, into
  "Opening …", into the card's header — and the rest crossfades in 180 ms. Only one element per
  snapshot may hold the name, so the key being left behind gives it up while one is carried in
  (`data-transition-from`). The pipeline's line is its **own element** of four segments above the
  tiles, never joins between them (the tiles wrap, and joins are what break): a segment fills as its
  step gets an answer — whole for done or not applicable, half for started — and the marker of a
  step that just changed state pops once, because it is keyed by the state. Nothing moves without
  a change to show, and `prefers-reduced-motion` turns all of it off while every state is still in
  the tiles' words.
- **The tab says what happened while you were in Jira** (`tabStatus.ts`). A review takes minutes
  and nobody watches a tab for minutes, so the tab carries it: ⏳ and an amber dot on its icon while
  Claude Code runs (whichever tab or page started it — `GET /api/run` is polled every 3 s, which
  reads a variable in the server's memory), ✓/✕ and a green/red dot once it ends *unseen*, cleared
  the moment the tab is looked at, and a red dot while the open story has a retest queue. A run
  that ends unseen is also a system notification — permission is asked from the click that starts
  a run, the one moment it makes sense — and a badge on the icon where the page is installed as an
  app. `document.title` has one writer: the page sets the base with `setTabTitle`, the module adds
  the mark. The icon is the console's own (`public/favicon.svg`), drawn again with the dot in code.
- **The page celebrates one fact, once** (`celebrate.ts`, `allGreen` in `testRuns.ts`): every case
  of the story has run, every result anywhere is a pass (or not run in a cycle where the case ran
  elsewhere), no bug is still open. That is stricter
  than the pipeline's `done` on purpose — a burst over a story with an open bug would be the page
  flattering the run, the thing it exists not to do. Once per story per browser (localStorage,
  validated, capped), from the Test runs tile, on a canvas that ignores the pointer and removes
  itself. The "all green" badge in the stage says the same standing still, which is all that
  remains under `prefers-reduced-motion`. Bugs in the stage heading are counted open and closed
  apart: an amber "2 bugs" beside "all green" read as a contradiction when both were long closed.
- **A key can be read without leaving the page** (`KeyPreview.tsx`): bugs, QA sub-tasks and the
  stories of a choice show their type, status, summary and parent on hover *and on focus*, after
  450 ms so that sweeping across a list opens nothing. Escape and scrolling close it; the key is
  `aria-describedby` it while it is open; each key is read once per page load (a failure too, as
  null). It is portalled into `<main>`, fixed to the viewport — in `<body>` it was content outside
  every landmark. Where a preview wraps a key, its old `title` goes: two tooltips on one key is one
  too many.
- **`?` lists every key the page answers to** (`ShortcutsHelp.tsx`), and only keys that work. Any
  new shortcut goes into that list in the same change, or it is a shortcut nobody has. `?` and `/`
  typed into a field are characters, not commands. The palette and this list share `.dialog`
  (`index.css`), the modal box both are.
- The 404's detective looks around once and sweeps a lens over the missing key. It is the one joke
  outside the theme switch, it plays once, and it is off under `prefers-reduced-motion`.
- **The card ends with the story's life in Jira, and marks what you missed** (`StoryHistoryStage`,
  `jira:history`, `storyHistory.ts`). Status moves, assignees, requirement edits (one per sitting —
  the agent condenses them), release and sprint moves as what was added and removed, and comment
  excerpts, newest first. What happened after this browser last had the story open is tinted and
  labelled "new", under a "Your last visit" divider, and counted in the card's header as a link to
  the stage. The timeline itself is **folded** (`details.picker`, like the stage's other blocks):
  the heading already says how many events there are and how many are new, and a story that has
  lived a while has a long one. Arriving at `#stage-history` opens it — the header link sets that
  hash, and also opens the fold itself, because a second click on a hash already set fires no
  `hashchange`. "Last visit" is read **once per story per page load** and the visit recorded at the
  same time — so React's double mount and a second look in the same session agree — and a first
  visit marks nothing, because nothing can be new to someone who has not looked. Runs are not on
  it: QMetry gives no execution dates per case, and the stage says so rather than letting a story
  look as if it never ran. Status names here are neutral badges: the changelog carries names, not
  Jira's category, and a colour guessed from a name is what this page never does.
- **What is pasted is read for keys, never guessed past them** (`parseLookup`). A Jira link, a
  board with `selectedIssue=`, a column of keys from Slack: the keys come out of it. A cycle key
  opens its story at the runs when the cycle covers one and offers a choice when it covers more —
  a release cycle covers a hundred, and picking one would be a guess. A test case key and a QMetry
  link (which carries an internal id) are said to be unsupported, because neither names a story.
- **The command palette (Ctrl+K) holds no action that writes or spends** (`CommandPalette.tsx`):
  open, jump, copy, nothing else. A palette is built to be used fast and without reading, which is
  exactly the wrong place for a button whose cost the viewer has to see; those stay on the card,
  behind their confirmation. Each item says what it does in a word, in the same outline language as
  the buttons (dashed for a copy). `/` focuses the search box unless the viewer is already typing.
  Its one entry about the question panel **opens** it, which spends nothing; the asking stays in
  the panel, where the price is beside the button.
- **The question panel is a drawer, and deliberately not modal** (`AskPanel.tsx`). The question is
  almost always about a row that is still on the card — a failure, a changed field — so greying
  that out to ask about it answers the wrong need. It takes the right edge, full height, over the
  top bar, with no backdrop; the card stays readable and clickable, and Escape, the ✕ and the
  launcher close it. Under 700px it takes the screen, because a 30rem drawer on a phone is the
  screen anyway and the strip left beside it is only something to mis-tap. Inside, the question
  sits in a tinted box and the answer runs plain underneath it — not two facing bubbles, which
  would suggest a conversation that carries on by itself. The answer is prose in the page's own
  font, never a `<pre>`: a monospace block reads as output from a command, which is what the
  verbatim `.preview` blocks are and this is not.
  Claude answers in Markdown, so the panel renders **the little of it the answers use** —
  paragraphs, bullet and numbered lists, a heading line, `**bold**` and `` `code` `` — and the
  prompt asks for exactly that much. Rendering none of it put `**PROJ-123**` on screen with its
  asterisks, which is how a careful answer comes to look broken; rendering all of it would be a
  parser and a dependency for prose read in a narrow column. Nothing is set as HTML — the
  elements are built from text — so the subset is a design limit, not a safety one. If an answer
  ever needs a table, the question wanted a report and belongs in Claude Code.
- **The way in is quiet, and marks itself only when an answer is waiting.** `AskLauncher` sits in
  the card's header beside "Copy status" and again in `StoryBar`, because the header is what has
  scrolled away — the same reason that bar exists. It is outlined, since opening costs nothing.
  Its dot appears only when a run finished while the panel was closed and goes the moment it is
  opened: the rule the tab title already follows, and the reason is the one written against "a
  line that reassures on every load" — a button that glows every time is a button people stop
  seeing. The dot is a colour, so the words go beside it in `.read-out`.
- **The card owns every read its stages need** (`IssueCard.tsx`). Not for tidiness — the strip
  reports on all four stages and a child cannot tell its parent what it found. `useAgentData`
  takes a null url for the one case where asking is pointless (a project with no QMetry project),
  because hooks cannot be called conditionally and an agent run that can only fail is not free.
- **The QMetry reads are reused, and say how old they are** (`useAgentData`'s `reuseFor`, ten
  minutes, on `test-cases` and `test-runs` only). They cost a request per test case, and flipping
  between stories ran into QMetry's `429 Too many requests` for minutes at a time. A *first* read
  of a url takes the answer this page already has (returned during render, the same object each
  time); any read with a higher `version` — a write, or "Read QMetry again" — asks afresh, and that
  answer is what the next first read reuses. Everything else stays live: My QA stories refreshes by
  remounting, which a reused answer would silently defeat. The card says the age once it passes a
  minute (`Freshness`) and is silent before — "just now" on every load is a line people learn to
  skip. The card is keyed by story in `App`, so its versions belong to one story.
- **Once its header scrolls away, the story stays in view** (`StoryBar`): the key (back to the top
  of the card), the summary and the four steps as links, under the top bar whatever height it
  wraps to. Zero-height and sticky in the flow, so appearing never moves what is being read; on a
  phone it is the key and the four marks, the labels still read out.
- **"Copy status" hands the story over as text** (`storyStatus.ts`): the strip's four facts, open
  bugs, the cases still failing after their bug closed (counted by case — one case can have two
  closed bugs), and links to Jira and to this page — for a stand-up thread. Built only from what
  the card shows, so a step still loading is pasted as loading. Dashed, because it only copies.
- **A long case list can be searched** (`TestCaseList`, from nine cases): every word must appear in
  the key, title, status or folder; folders holding a match open, and the matching keys copy as one
  line.
- **One colour is one declaration, holding both themes** (`light-dark()` in `index.css`). It used
  to be a whole second palette under `@media (prefers-color-scheme: dark)` — twenty values written
  twice, which is the same bug as a class defined twice and would have become three copies the day
  a theme switch arrived. `light-dark()` resolves against the used `color-scheme`, so the switch is
  two rules (`:root[data-theme='light'|'dark'] { color-scheme: … }`) and nothing else; forcing
  `color-scheme` also gets the right scrollbars and form controls for free. A shadow is not a
  colour, so only its two colours go through it. Text pairs are checked at ≥ 4.5:1 in both themes.
- **The theme follows the system until somebody says otherwise** (`ThemeToggle`, `theme.ts`). No
  stored value means no `data-theme` attribute, which is what the page did before the switch
  existed, and the switch keeps following the OS while it is open — a machine that goes dark at
  dusk takes the page with it. The first click pins a choice and stops that, which is the point of
  having been asked. The attribute is set **in `index.html`, before the first paint**: React mounts
  too late, and a page that renders light and flips a frame later looks broken on every load.
  `prefers-reduced-motion` turns the whole performance off and the switch still switches — an
  animation nobody asked for is the first thing to go for the people who asked not to have one.
- **Type size has one knob**: `font-size` on `:root` in `index.css`. Every other size in the
  repository is in `rem` against it, so making the page a little bigger is that one number and not
  twenty `px` values in eight files. A `rem` at `:root` would be circular, which is why that one
  declaration is in `px`; and it is set as `font-size`/`font-family`/`line-height` rather than the
  `font:` shorthand, which would reintroduce the circularity.
- **Between the page's name and the product marks, the header says how the systems are**
  (`HeaderStatus`, `server/src/health.ts`): how Jira and the test management tool last answered, and whether Claude
  Code can run — or what it is running now, with its clock, as a pill that opens the story. "Why is
  nothing loading" kept having an answer the page did not show: QMetry's 429s, a CLI not found, a
  token gone from the user's `.env`. **Nothing is asked to find out**: the server keeps the outcome
  of the last real `jira:*` / `qmetry:*` command, and of `cases:*` / `runs:*` for the tool their JSON
  names (`tool`), from both runners, and `GET /api/health` returns it. A failure is put on the
  service its first line names (`Xray API (tests) returned 401…`) before the command's namespace,
  because a `cases:*` or `qmetry:*` command asks Jira as well. A 404 is an answer, so it counts as ok; 429 is `limited`, 401/403 `refused`, 5xx and timeouts
  `failing`; a failure with no HTTP status is about the request, not the service, and changes
  nothing. A service nothing has asked since the server started says "not asked yet" rather than
  claiming to be fine. The run comes from `tabStatus`'s existing poll (`subscribeRun`), not a
  second one. Below 900px the words go and the dots and names stay; a run keeps its clock.
- The header carries the page's name on the left and, opposite it, the **products** the stories
  are about (`web/src/environments.ts`'s `PRODUCTS`): a product's logo if it has one in
  `web/public/`, its name otherwise. With no products listed, that side is empty.
- **A product's mark opens its environments** (`ProductMenu`), because a tester opens those all
  day and keeps them in a bookmark folder otherwise. The list is `web/src/environments.ts` and is
  edited there: nothing serves it, since the agent keeps no list of environments.
  The menu only opens a page — it scans nothing and signs in to nothing. Two rules it keeps:
  **production says so**, with a badge that adds what the row's name does not (`real users`, not
  the word "production" twice); and **a product with no environments is just its mark**, not an
  empty menu and certainly not a guessed URL — it stays a mark until someone fills its list in.
  A product marked `suite: true` is also the one whose environments the UI suite can be run on. It is a
  real `<button>` with `aria-expanded`: Escape closes it and puts the focus back, a click
  outside closes it, and the mark inside carries `alt=""` because the button is already named.
- Colour is never the only carrier of meaning: a badge also says "not found" in words.
- Component styles live next to the component (`IssueCard.css`) with class-prefixed selectors,
  since Vite's CSS is global. The exception is a class several components share: `.meta`,
  `.badge`, `.notice` and `.where` are defined unprefixed in `index.css`. `.meta` was scoped to
  `.issue-card` until the Environment section used it outside one and it silently rendered as
  body text — a shared class prefixed by the first place it appeared is a bug waiting for the
  second place. `.where` was the same bug twice over: scoped to `details.skills`, it lost its
  styling the moment the Environment section needed it outside one.
- **One component, one stylesheet.** `SkillCommands` renders in a stage and in the Environment
  section, and its list layout was written out in full in *both* `AnalysisStage.css` and
  `Environment.css` — identical, and in step only for as long as nobody edited one of them. The
  rules now key on `details.skills` in `index.css`. A shared component's styles do not belong in
  a host's file; duplicating them is the same bug as scoping them, with the breakage deferred.
  `.preview` — the agent's own output, printed verbatim — was the same thing again, scoped to
  `.stage .preview` in `TestCasesStage.css` until the QA sub-tasks stage needed it; it is
  unprefixed in `index.css` now, like every other class more than one component renders.
  `.folder` — a labelled text field — was the third instance and the worst: scoped to
  `.stage .folder`, the fields in the Environment section rendered as raw browser defaults, no
  radius and no padding, the label at full body size. It looked like decoration, so it got
  reported as "I typed in the box and nothing happened". A field's label is `font-weight: 600`
  and its value is not: body text beside a box does not read as a label.
  `.action` was the fourth and the first that was a *copy* rather than a scope — see the rule
  above. Four instances is not a run of bad luck; it is what a global stylesheet does when a
  component's styles are filed under whoever rendered it first.
  The same rule applies **before** the second use, not after it. When the question panel needed a
  longer field, `textarea` went into the existing `.folder input, .folder select` rule rather than
  into a block of its own that happened to look the same; and the word behind a mark that is only
  a colour — written out privately three times already, as `.pipeline .state`, `.story-bar-state`
  and the header's — is now `.read-out` in `index.css`, which is what anything new uses. The three
  older copies are left where they are: rewriting working components is a separate change, and the
  point of putting it in `index.css` is that there is never a fourth.
- **Do not style a row's parts by position.** A `.meta:last-child` once meant "the line describing
  the command"; it silently moved to the hand-off note the day a row grew
  one after it, and two spans fought over the same width. Give the element a name (`.what`,
  `.hand-off`) — a selector that depends on nothing following it breaks when something does.
- **A row of controls is the same row every time.** In a skills block the field, Copy and Run
  share the first line and the description goes under them (`order` in `index.css`). Letting them
  all flow put one row's Run button at the end of a sentence and the next row's on a line of its
  own, so no two rows had their button in the same place. The same instinct makes a row that
  carries a label, an age, a Copy button, a sentence and notes one card rather than one flex row,
  or the button lands mid-paragraph and three of them read as prose with buttons in it. Cards are
  sized by their own contents (`align-items: start`) — stretching them to
  match the tallest left 150px of nothing under the shortest, which reads as a card that failed.
- **Check the narrow width, and check it with real content.** A flex or grid child with no
  `min-width: 0` refuses to shrink, and a bare `display: grid` makes one `auto` column that sizes
  to its widest child: either one pushes the whole page sideways, and the page had been scrolling
  horizontally at 560px for some time without anyone saying so. A copied command is the *content*
  of its button, not a label, so it wraps inside it (`.action code`) and is never truncated —
  what you are about to put on the clipboard is the one thing worth reading there.
- **A stage the strip links to needs `scroll-margin-top`**, or the heading lands under the sticky
  top bar and the jump looks like it went to the wrong place.
- `localStorage` is for per-browser conveniences only (recent stories, the light/dark choice, the
  QMetry folder last created in, and per project the cycle prefix and the two folder ids a cycle
  last landed in — most of it in `qmetryFolder.ts`). Every access is in `try/catch` and stored
  entries are validated
  on read, per field: a folder id that is not an integer is dropped rather than coerced, because
  it is written into QMetry. A stored value is only ever *offered* in a field the viewer confirms
  — nothing is created from it alone. The storage keys keep the `qa-pipeline:` prefix the page was
  first named with; renaming them would silently throw away what every viewer has stored, for
  nothing. The same goes for the `X-QA-Pipeline` header, which is a check the server makes.
- A button that cannot act is `disabled` and styled for it (`.action:disabled`): "Create" in the
  accent colour next to an empty folder field reads as a button that was ignored.
- Interface text is in English.

## The agent it reads

The page and the agent live in one repository and move together, so there is no version to
match — but the page still depends on the exact fields the agent prints, and a change to the
agent's output is a change to this page. The fields it reads are listed in `web/src/issue.ts` and
its neighbours, and the agent's CLAUDE.md records that this console depends on them. A few that
are easy to break:

- `qmetry:create-cycle` writes `requested`, `inCycle` and `addedByIssueLink` to `--out`; without
  them the report cannot say what the cycle really holds and the page has nothing to offer the
  removal for.
- `qa:attention` must carry both `items` and `stories`: the rail reads both from one call.
- `analysis:detail` is what the tickable lists read — `analysis:status` stays for the overview,
  which shows counts and would otherwise carry every question of every story.
- The card recognises its own ask by the heading `jira:report-questions` writes, kept in one place
  as `QUESTIONS_HEADING` in `web/src/analysis.ts`: change it in the agent and the reminder stops
  appearing.

The story's `priority` from `jira:issue` is proposed as the cycle's, but only when it is already
one of QMetry's four — this page invents no mapping between the two vocabularies. QMetry's own
keys (`PROJ-TR-12`, `PROJ-TC-…`, `PROJ-TP-…`) are not Jira issue keys, so they have their own
check, `isQmetryKey`. Badge colours come from Jira's status category, never from status names,
and from a run result's outcome (`outcomes` in `runs:story`: pass, fail, blocked, not-run, other —
the names themselves are the tool's own, so a page that coloured `Pass` would leave another tool's
`PASSED` grey); the one cycle's run report, which only QMetry gives (`can.reportRuns`), still
colours QMetry's own four names (`RESULT_CLASS`);
QMetry statuses of cases and cycles have no category and stay uncoloured. A missing QA sub-task
is flagged — and offered — only where the project keeps the convention.

## Git

- Everything that goes into git — commit messages, branch names, comments in tracked files —
  is in English.
- Commit as the repository-local `user.name` / `user.email` (`git config --local`); never
  change the global git config, which may belong to someone else on a shared machine.

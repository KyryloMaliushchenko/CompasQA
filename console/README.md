# QA Compass — the console

A page on your own machine that shows where a story stands in QA — analysis → QA sub-tasks →
test cases → test cycles — and runs the agent's commands for you. The agent is the root of this
repository; the console is the part in `console/`.

Type a story key and the card draws those four stages across the top, each with its state and a
one-line fact, and below them: the saved QA analysis (open questions, suggested test cases, the
HTML report), the QA sub-tasks (design / execute) with their status, the QMetry test cases linked
to the story grouped by folder, and the test cycles those cases ran in, with their results and the
bugs found. Everything links to Jira or QMetry.

Beside the card, **My QA stories** lists every story where an open QA sub-task is assigned to you,
one row each: the story's status, whether it was analysed and how many questions are open, your QA
sub-tasks and how many test cases are linked. **Needs attention** above it keeps only what is
unfinished.

Below the card, **Environment & release** is the part that is not about one story: the UI suite's
last runs and the release skills (`/regression-scope`).

It has no access of its own: it asks the agent for everything, and the agent uses your own Jira and
QMetry credentials. You see exactly what you would see in Jira — no more, no less.

## What it can change

Most of the page reads. These write, and each one asks you first, says what it will cost and
shows you what it did:

| What | Where | What it changes |
|---|---|---|
| **Run analysis** | Analysis | Runs `/jira-analyze` in Claude Code — minutes, and it counts against **your** Claude limits. Writes only your saved analyses (`~/.qa-compass/analyses`). |
| **Run a skill** | Environment | Starts one of the agent's skills headless and shows the answer: drafted AC, a bug report, a Confluence search, a regression scope. Each runs with its writing tool removed, so what comes back is a **draft** — nothing reaches Jira or QMetry. |
| **Ask about this story** | Card header | Claude Code answers a question about the story, reading Jira, QMetry and the saved analysis and writing nothing. Each question is one run, with its cost beside the button. |
| **Create in QMetry** | Test cases | Creates the ticked suggested cases, in a folder **you** name. The folder has to exist already. |
| **Comment the questions** | Analysis | Posts the ticked open questions on the story. The comment **mentions nobody** — ping whoever owns the ticket yourself. |
| **Create the cycle** | Test cases | Creates a QMetry test cycle in a test plan and links it to the story. Read the warning on the form — see below. |
| **Report the run** | Test runs | Comments the cycle's result on the story and on its QA execution sub-task, with the HTML report attached. |
| **Create QA sub-tasks** | QA sub-tasks | Creates the ones the project's convention expects and that are missing. A second click repairs rather than twins. |
| **Check the tool** | Test cases, Test runs, setup page | Shown only for a tool QA Compass supports as experimental. Reads one story's test cases and runs with your key and keeps the outcome in `~/.qa-compass/checks/`. Nothing is written to the tool; a read that passed is switched on at once. |
| **Import CSV** | Setup page | For a project whose tool QA Compass cannot ask: reads the CSV exports of its test cases and results, shows which column it took for what and lets you change it, and keeps nothing until you import. The import stays on this computer (`~/.qa-compass/imports/`), with the columns in the project's profile; nothing is sent to any service. |
| **Automation** | Test cases, rail | Anyone proposes a case for automation; the suite's owner approves it, starts the UI suite, stops it, or schedules it nightly — never on production. |

Worth reading twice: **ticking test cases does not decide what the cycle holds.** Linking a cycle
to a story is what makes the run traceable, and QMetry answers that by syncing **every** case
linked to that story into the cycle — another team's UAT cases included. So a cycle built from
four ticked rows can come out holding forty. The form says so before you click, the result shows
what the cycle really holds, and it offers to take the extra ones back out — there, and only
there, because a cycle a minute old has been executed by nobody.

One write at a time, and one Claude Code run at a time whichever started it — a second click gets
a plain "something is already running" instead of doing it twice.

## Before you start

- **Node.js 22** or newer (`node -v`).
- **The agent installed**: at the repository root, `npm install` and `npm link`. The Jira
  connection and a project profile are set up on the page itself: until both exist, the setup page
  is all it shows. See the [README](../README.md).
- **Claude Code CLI** — for **Run analysis**, **Run a skill** and **Ask**, and for the commands the
  page hands over rather than running itself. Install it with `irm https://claude.ai/install.ps1 | iex`
  in PowerShell (or the installer for your system), open a new terminal and check
  `claude --version`. Without it everything else works, and **Copy** puts the command on your
  clipboard to paste into Claude Code yourself.

## Set up (once)

Nothing of its own: `npm install` at the repository root installs the console with the agent (npm
workspaces), and `npm link` there puts `qa-compass` on PATH.

The server finds the agent two folders up by itself, and reads the same `.env` as the agent — the
one in your QA Compass folder (`~/.qa-compass/.env`). Two lines there are the console's own, both
optional: `CLAUDE_PATH` for a Claude Code CLI that is not on PATH, and `QA_AGENT_PATH` to point the
console at an agent somewhere else.

`npm install` may warn that it skipped an install script of `esbuild`. That is fine — nothing needs
to be approved.

## Run

```bash
qa-compass console            # from any folder
```

It builds the page when it is missing or older than its sources, starts the server — which serves
the page as well, one process on one port — and opens **http://127.0.0.1:3101**. `--no-open` leaves
the browser alone. Stop it with `Ctrl+C`. Run it again while it is running and it only opens the
page.

The console answers only a browser that holds its key (`~/.qa-compass/console.key`), so another
account on the same computer cannot use it with your tokens. `qa-compass console` gives your
default browser the key as it opens the page. For any other browser, `qa-compass console --link`
prints a link that does the same; it carries the key, so keep it to yourself.

### Developing the page

While changing the console itself, run the two halves with hot reload instead, in two terminals:
`npm run dev` in `console/server` (restarts on save) and `npm run dev` in `console/web` (Vite, on
**http://localhost:5273**, proxying `/api` to the server). Open it the first time with the dev
link `qa-compass console --link` prints, which gives that page the key.

## When something goes wrong

| What you see | What it means |
|---|---|
| `npm.ps1 cannot be loaded because running scripts is disabled` | PowerShell blocks npm's script. Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or type `npm.cmd` instead of `npm`. |
| The server stops with `No QA agent at …` | `QA_AGENT_PATH` in `~/.qa-compass/.env` names a wrong folder. Remove the line to use the agent in this repository. |
| The browser cannot open `127.0.0.1:3101` at all | `qa-compass console` is not running, or stopped with an error — see its terminal. |
| "The server is not reachable" on the page | `qa-compass console` was stopped. Start it again. |
| "This browser has not been given your console's key" | Run `qa-compass console` (it opens the page with the key), or open the link `qa-compass console --link` prints. A link from before the key was replaced answers "does not open QA Compass any more". |
| `This server answers QA Compass on this machine only` | The address in the browser is not `127.0.0.1:3101` or `localhost:3101` (or `localhost:5273` while developing). |
| An error that starts with `HttpError: Jira API … returned 401` | The agent's Jira token is invalid or expired — fix it in `~/.qa-compass/.env`. |
| "has vanished without a trace" | Jira does not know that key, or you have no access to it. |
| `Could not start Claude Code (claude): spawn claude ENOENT` | The Claude Code CLI is not installed or not on PATH. Install it (above), or set `CLAUDE_PATH` in `~/.qa-compass/.env` to its `claude.exe`. |
| The server stops with `CLAUDE_PATH points at a file that does not exist` | `CLAUDE_PATH` has a typo, or points into an old VS Code extension folder that an update replaced. |
| "Something is already running" | One analysis, one skill run and one write at a time. Wait for it to finish. |
| A copied command answers "unknown command" in Claude Code | You pasted it into a Claude Code opened in `console/`. The skills live at the repository root — the page prints the `cd` that gets you there. |

## Privacy

- The server listens on `127.0.0.1` only, so nobody else on the network can reach it, and it
  answers only a browser holding its key, so other accounts on this computer cannot use it either.
- The console holds no tokens; the agent keeps its own, and the page never sees them.
- "Recent stories", light or dark, and the QMetry folders you last created in are remembered **in
  your browser only** and are never sent anywhere.
- Nothing that writes can be set off from another website: each of those requests carries a header
  a cross-site page cannot send, and the server checks where it came from.
- When you tick rows the page sends **which** rows, never their text — the agent re-reads the
  words from the saved analysis, so a web page cannot put arbitrary content into QMetry or into a
  Jira comment.

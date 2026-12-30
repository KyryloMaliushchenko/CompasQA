# QA Compass

A QA agent for Claude Code, and a page that shows where each story stands.

- **The agent** — slash commands in Claude Code that take a Jira story from requirements to test
  cases, test runs reported back on the story, and bug reports. It runs on your existing Claude
  plan, with no separate AI key. The commands do the QA reasoning; small scripts talk to Jira,
  Confluence, Figma and QMetry, and refuse anything incomplete before it is written.
- **The console** — a page on your own machine that draws a story's pipeline (analysis → QA
  sub-tasks → test cases → runs), lists the stories waiting on you, and runs the agent's commands
  for you. It has no access of its own: everything goes through the agent and your own
  credentials.
- **The UI suite** (`automation/`) — the framework for your team's Playwright tests: sign-in,
  run reports, publishing results for everyone, and the link between a test and a test case.

Nothing other people can see — a bug, acceptance criteria, test cases, a cycle, a Jira comment,
a run of the suite — changes without your confirmation.

## What it does

| Area | Commands |
|---|---|
| Requirements | `/jira-analyze`, `/jira-analyze-deep`, `/jira-analyze-epic`, `/ac-draft`, `/confluence-search` |
| Test management | `/qmetry-create-tests`, `/test-cycle`, `/test-run-report`, `/regression-scope` |
| Defects | `/bug-report` |
| Automation | `/automate-case` |

Typical flow for one story: `/jira-analyze PROJ-123` → answer the open questions with the
BA/PO → `/qmetry-create-tests PROJ-123` → `/test-cycle PROJ-123` → run the cycle in QMetry →
`/test-run-report PROJ-TR-12`. For a release: `/regression-scope …` → `/test-cycle`.

Every command: [COMMANDS.md](COMMANDS.md) as tables, [SKILLS.md](SKILLS.md) in detail.

## Before you start

- **Node.js 22** or newer, on Windows, macOS or Linux.
- **Claude Code**, signed in to your Claude account — the analysis runs there, on your plan.
- **Jira Cloud** and an API token for your own account (id.atlassian.com › Security › API
  tokens). Jira Server and Data Center are not supported.
- **Your test cases** in QMetry, in Xray Cloud (experimental: it reads coverage and runs once
  `qa-compass tool:check` has passed on your site), in any other tool that exports CSV (TestRail,
  Zephyr Scale, a spreadsheet — read from the exports with `qa-compass cases:import`) — or in no
  tool at all: the analysis still works, and its test cases export as CSV for your tool's importer.

## Install

```bash
npm install -g qa-compass
qa-compass console       # opens the console; on a first run it is the setup page
```

The setup page asks for your Jira site, your email and the API token, then for a project key
and where that project keeps its test cases. Each value is checked against Jira or QMetry before
it is kept, so a token that does not work is reported there and never saved; your Atlassian
account id is read from Jira for you. `qa-compass setup:status` prints the same checklist in a
terminal, and `qa-compass --help` lists every command. In PowerShell, if running scripts is
disabled, type `qa-compass.cmd` instead.

Then add the commands to Claude Code. They come as a plugin, so they work in whatever folder you
open:

```text
/plugin install qa-compass --marketplace KyryloMaliushchenko/CompasQA
```

(On Claude Code older than 2.1.275: `/plugin marketplace add KyryloMaliushchenko/CompasQA`,
then `/plugin install qa-compass@qa-compass`.) A plugin's commands carry its name — type
`/qa-compass:jira-analyze PROJ-123`. The guard comes with the plugin, so anything that changes
what others see asks every time. Permissions cannot come with a plugin, so each lookup asks the
first time it runs; to allow the read-only ones for good, copy the `permissions` block of
[.claude/settings.json](.claude/settings.json) into your own `~/.claude/settings.json`.

### From a clone

The UI suite needs one (below), and so does working on QA Compass itself:

```bash
git clone https://github.com/KyryloMaliushchenko/CompasQA.git qa-compass
cd qa-compass
npm install
npm link                 # puts the `qa-compass` command on your PATH (undo: npm unlink -g qa-compass)
qa-compass console
code .                   # in this folder the commands load by themselves: /jira-analyze PROJ-123
```

## Your QA Compass folder

Your settings, project profiles, saved analyses and bug drafts live in `~/.qa-compass` on every
OS (`QA_COMPASS_HOME` in the environment moves it; `qa-compass paths` prints where it is) — never
inside the tool. An update replaces the tool and leaves your files alone, and git never sees your
tokens. The setup page writes `.env` there; you can also copy [.env.example](.env.example) there
as `.env` (`qa-compass paths env` prints the exact path) and fill it in by hand. Your tokens act
as you: keep them in that `.env` only, never in chat, tickets or commits.

Every project needs a profile — its Jira field ids, its QMetry project and fields, its QA
sub-task convention. The setup page writes it; in a terminal it is:

```bash
qa-compass project:init PROJ            # writes ~/.qa-compass/projects/PROJ.json from what Jira and QMetry report
qa-compass project:init PROJ --xray global   # the same, for a project that keeps its tests in Xray Cloud
```

For Xray, choose **Xray Cloud** on the setup page and paste the API key Xray gives you
(Jira › Apps › Xray › API Keys): its client id and secret are tried with Xray before they are
saved. In a terminal, put them in `.env` as `XRAY_CLIENT_ID` and `XRAY_CLIENT_SECRET` instead.
Then press **Check PROJ now** on the setup page, or run `qa-compass tool:check PROJ`: QA Compass
reads nothing from Xray until that check has read real cases and runs there.

For any other tool, export its test cases as CSV — with the Jira stories each one covers in a
column of its own — and, if you want runs too, its results. On the setup page, add the project as
**Another tool** and press **Import CSV** beside it: a preview shows which column it took for
what, lets you point at another, and nothing is kept until you import. In a terminal:

```bash
qa-compass project:init PROJ --csv   # the profile, if there is none yet
qa-compass cases:import PROJ cases.csv --runs results.csv --tool TestRail --dry-run   # shows which column it reads for what
qa-compass cases:import PROJ cases.csv --runs results.csv --tool TestRail             # keeps it on this computer
```

It prints the column it took for each field and how it chose it; when a guess is wrong, name the
column with `--column stories="Linked issues"`. Stories then show the cases and runs as of that
import, and say so: import again when the exports change.

Read the file it writes. It holds ids, never tokens, so you can hand it to teammates on the same
project: they put it in their own `projects/` folder instead of running `project:init` again.

## The console

```bash
qa-compass console       # starts it and opens http://127.0.0.1:3101
```

Stop it with Ctrl+C. It listens on this machine only, and answers only the browser it gave its
key to — not other accounts on the same computer. To open it in another browser, use the link
`qa-compass console --link` prints, and keep that link to yourself. It reads your `.env` and
sends your tokens nowhere but your own Jira, QMetry, Xray and Figma. What each part of the page does: [console/README.md](console/README.md).

## The UI suite

Set `APP_BASE_URL` and `PRODUCTION_HOSTS` in your `.env`, write your application's sign-in step,
and add tests. See [automation/README.md](automation/README.md).

The suite needs QA Compass as a **git clone** (above): your tests are committed beside the
framework, and the results of a run are shared on a branch of that repository. A copy installed
with npm has no `automation/` folder, and its `ui` commands say so.

## Good to know

- **Any Jira project.** The project comes from the ticket key and its settings from its profile
  in `~/.qa-compass/projects/`. A project without one is refused with the command that creates
  it, rather than being served another project's ids.
- **The analysis gives you more than a test case table.** Under it comes a **run checklist**:
  the checks that are deliberately *not* test cases — what must be true before you can run
  anything, what this change disturbs around itself, and two or three things worth poking at.
  Every item says where it came from. When you create the cycle, that checklist is written into
  the QA execution sub-task, where the person running it looks.
- **The run comes back as a report, not just a number.** `/test-run-report` comments the counts
  on the story and attaches an HTML report — every case's result, the bugs linked to them, and
  QMetry's own counts beside the ones computed from the executions, so a disagreement is visible
  rather than resolved for you.
- **A story's run always gets a test plan.** `/test-cycle` puts the cycle in a plan named after
  the story — reusing the story's existing plan for a repeat run instead of creating a twin.
- **No QMetry? The analysis still works.** A project that keeps its test cases elsewhere, or
  nowhere, gets the same review and the same test case table; `qa-compass cases:export PROJ-123`
  (or **Export as CSV** in the console) turns the cases into CSV, one row per step.
- **Any tool that exports CSV.** `qa-compass cases:import` reads a tool's exported cases and
  results, so a story shows its coverage, its runs and their bugs whatever keeps them. It names the
  column it took for each field, refuses an export where no case names a story of the project, and
  every answer says when the files were imported — an export is a moment, not the tool.
- **A tool nobody here could try is checked on yours.** Support for a test management tool that
  QA Compass's maintainers could not try is marked *experimental*: it only reads, and only once
  a check has read real cases and runs from your site with your own key — the **Check** button on a
  story or on the setup page, or `qa-compass tool:check PROJ`.
  `--shapes report.json` writes what the tool answered as field names and types, without a single
  value — read it, and attach it to an issue if you want to help fix the adapter.
- **Production is never a target.** List your production hosts in `PRODUCTION_HOSTS`; the suite
  refuses them in code, and refuses every run until the list is set.
- **Your reports are yours.** Each analysis is saved as `<KEY>.html` in your QA Compass folder,
  outside the tool and outside git, so it stays on your machine.
- **Nothing is sent anywhere else.** QA Compass talks to your Jira site (and its Confluence),
  QMetry, Xray and Figma with your credentials — and, for the UI suite, to the application you point it
  at and your clone's git remote. No telemetry, no account of ours. Feedback from the console
  opens a GitHub issue that you read and post yourself. The analysis itself runs in your Claude
  Code, under your Claude account's terms.

## More

- [COMMANDS.md](COMMANDS.md) — every command as a table, with a diagram of how they fit together
- [SKILLS.md](SKILLS.md) — every command in detail: the rules it follows and what it refuses
- [SECURITY.md](SECURITY.md) — what QA Compass can reach, how it is guarded, and how to report a
  vulnerability
- [CONTRIBUTING.md](CONTRIBUTING.md) — working on QA Compass: the checks, the rules, the layout
- [CLAUDE.md](CLAUDE.md) and [console/CLAUDE.md](console/CLAUDE.md) — how it is built, and the
  rules for changing it
- [wiki/](wiki/Home.md) — notes per system, plus the pitfalls found so far

## License

[MIT](LICENSE)

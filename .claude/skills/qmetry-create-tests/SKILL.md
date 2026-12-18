---
description: Create QMetry test cases from a ticket's saved analysis (<KEY>.testcases.json in the analyses folder) or the QMetry-ready table discussed in this conversation
arguments: [issue-key]
argument-hint: <ISSUE-KEY>
allowed-tools: Bash(qa-compass qmetry:create *) Bash(qa-compass qmetry:folder *) Bash(qa-compass qmetry:folders *) Bash(qa-compass qmetry:by-tickets *) Bash(qa-compass qmetry:set-status *) Bash(qa-compass jira:issue *) Bash(qa-compass jira:report-testcases *) Bash(qa-compass jira:qa-subtasks *) Bash(qa-compass paths *) Read Write Edit(~/.qa-compass/analyses/**)
disable-model-invocation: true
---

## Task

Create real test cases in QMetry for ticket `$issue-key`, in the QMetry project of the
ticket's Jira project, from the test cases its analysis produced (typically by
`/jira-analyze` or `/jira-analyze-deep`). This has a real, visible side effect in the
user's QMetry instance — never run it silently or automatically.

The mapping to QMetry's fields (priority ids, Type, Automated, Testing Level, Regression
Test Case, the Jira link) is done by `qa-compass qmetry:create` in code, with the ids of the
ticket's project from `projects/<PROJECT>.json`, and so are the checks: it refuses to
create anything if any row is incomplete or already exists on the ticket. Do not build
QMetry payloads by hand.

The ticket's **fix version and sprint** are carried onto every case the same way — read off
the ticket in Jira, never chosen here. The command prints what it found before it creates
anything and reads the values back afterwards. **When the ticket carries neither, the cases
get neither: report that to the user in your summary** (the command prints the line), because
a case with no fix version cannot be found by release later, and only the ticket can fix it.
Do not offer to pick a version or a sprint yourself. A project whose `testManagement.kind` (in `jira:issue`'s `project` block) is not `qmetry` keeps
no test cases in QMetry — say so, offer `qa-compass cases:export <KEY>` (CSV, one row per step, for
the team's own import) instead, and stop; a project without a profile needs `qa-compass
project:init` first.

## Step 1 — find the test cases

- `<KEY>.testcases.json` in your analyses folder (!`qa-compass paths analyses`;
  `--from <KEY>` below finds it by itself) is the source. It is written by every analysis,
  so it works even after the conversation was compacted or in a new session. If this
  conversation also shows a table for the ticket that differs from the file (rows edited
  since), ask which one is current.
- If there is no file but the table is in this conversation, write the file from the
  table first, in the format described in the **Save the report** section of
  `${CLAUDE_SKILL_DIR}/../jira-analyze-deep/SKILL.md` (`kind` "short" if unsure) — an expected
  result for every step, QMetry priorities, a regression and automation decision per row.
  Ask about anything the table does not say rather than inventing it.
- For cases the user dictates without an analysis ("create these 4 cases"), write the same
  format to the scratchpad and use it the same way — the checks are the point.
- If there is neither, say so and suggest `/jira-analyze <KEY>` first.

## Step 2 — always ask about the target folder

Before creating anything, ask the user which folder these test cases should go into
(e.g. a feature-specific folder, or a shared drafts folder like "QA Drafts"), or
whether no folder / the project root is fine. Do not default this silently and do not
skip the question even if a folder was discussed earlier in the session — confirm it
for this run. Only proceed once the user has answered.

**Ask for the folder as a URL, not as a name or a typed path.** What the user should
provide is: the QMetry URL of the folder the test cases go into — or, when a new
sub-folder is wanted, the URL of the folder it should be created *inside* — plus the
name for that new sub-folder. They get the URL by opening that folder in QMetry and
copying the address bar; it carries both `folderId` and `projectId`.

Do not accept a folder name alone, and treat a typed path as a fallback only: the PROJ
tree, for one, has well over a thousand folders nested up to 10 levels deep, with many
duplicated names ("Delete" appears 6 times), so names are ambiguous and hand-typed paths
routinely miss a level. A folder URL from another project than the ticket's is refused.

Resolve the URL and show the user the real path **before** creating anything:

```
qa-compass qmetry:folder "<folder-url>"
```

It prints the full human path (e.g. `QA / Payments / UI / Checkout /
Saved cards`). Show that path back to the user and get confirmation — this is what
catches a URL copied from the wrong folder. Then, if a sub-folder is wanted:

```
qa-compass qmetry:folder "<folder-url>" "<sub-folder name>"
```

It prints the new `folderId`. Fallbacks: without a URL, find the folder with
`qa-compass qmetry:folders <PROJECT> --match "<part of the name>"` (never list the whole tree), or
pass `--folder-path "<full path>"` instead of `--folder-id`. A path is never created
silently: a missing segment is an error unless `--create-folders` is added, which needs
the user's explicit go-ahead. A **top-level** folder cannot be created via API at all.

## Step 3 — confirm the rows, then preview

Ask (if not already stated) whether any rows should be skipped, by the `#` number of the
table — e.g. "skip #3 and #7". Never drop or add a row on your own judgement; if unsure
whether a row was meant to be excluded, ask. Then preview:

```
qa-compass qmetry:create --from <KEY> --folder-id <id> [--skip 3,7 | --only 1,2] --dry-run
```

The dry run creates nothing. It shows, per row, the priority, Type, **Regression** and
**Automation** values that will be set, the folder path and the Jira link — and lists any
row whose title is already a test case on this ticket. A field shown as "not in project"
or "—" will not be set, because the project has no such field or option; say so rather
than implying it was. Show that to the user and confirm, in particular the
Regression/Automation decisions: a real team split Regression roughly half and half, so
these are real choices, not defaults. If they want a value changed, edit
the JSON and preview again. Rows flagged as duplicates are skipped with `--skip` unless
the user says they are intentional (then `--allow-duplicates`).

## Step 4 — create them

The same command without `--dry-run`, plus an output file in the scratchpad:

```
qa-compass qmetry:create --from <KEY> --folder-id <id> [--skip …] --out <scratchpad>/created-<KEY>.json
```

Each case is created with its steps and its link to the ticket, and the link is read
back — QMetry answers 2xx even when nothing was linked. `--out` lists every case that
now exists in QMetry, written as it goes, so it is complete even if the run stopped
half-way (do not capture stdout instead: npm prepends its own lines).

Read the result lines, they are not all the same:

- `OK` — created, steps added, link verified.
- `PARTIAL` — the case **exists** but its steps or Jira link failed. Never re-create it
  (that leaves a duplicate). Tell the user which case needs repair; archiving it is their
  decision only.
- `FAILED` — not created. After the cause is fixed, re-run only those rows with the
  `--only` list the script prints.

## Step 5 — make sure the story has its QA sub-tasks

Test cases are the deliverable of a QA sub-task, so the story carries two: one for
designing the cases and one for executing them (for example **"[QA] Design Test Cases for …"**
and **"[QA] Execute Test Cases for …"**). `qa-compass jira:issue <STORY-KEY>` returns the
`subtasks` array. When the design one is missing, create both — the execution sub-task is
what `/test-cycle` reports to later, and a story that gets one now and the other in three
days is how the pair drifts apart:

```
qa-compass jira:qa-subtasks <STORY-KEY> [--dry-run]
```

It creates only what is missing, assigns each sub-task to **you** (the account the commands
run as) and moves both to the project's in-progress status. Everything it does is
idempotent: an existing sub-task is reused rather than duplicated, a sub-task already
assigned to a colleague keeps its assignee, and a status that already matches is left
alone — so a re-run repairs a half-finished run instead of repeating it.

- The titles, the sub-task issue type and the status names come from `qaSubtasks` in
  `projects/<KEY>.json`. A project whose profile has `"qaSubtasks": null` has no such
  convention: say so and do not invent titles for it.
- Show the user what it did. Creating issues on a story the team reads is visible work,
  and the guard hook will ask before it runs.
- If the user pointed at a specific ticket for this, use that ticket and skip the search.
- If several sub-tasks match one role, the command takes the first — say which it used and
  let the user correct it rather than guessing in silence.

## Step 6 — report the cases, then close the design sub-task

Append the report of what was created to the **design** sub-task:

```
qa-compass jira:report-testcases <DESIGN-SUBTASK-KEY> <scratchpad>/created-<KEY>.json
```

This appends a "Test cases created in QMetry" section listing every test case with a
link, plus the folder path recorded in the file. It **appends** and never overwrites, and
skips cases already listed there, so running it again does not duplicate the section.
Incomplete (partial) cases are marked as such in the report. Never write this report onto
the parent story instead — the sub-task is where the design work is tracked.

Then, and only once that report is in, move the design sub-task on:

```
qa-compass jira:qa-subtasks <STORY-KEY> --design-done
```

The cases exist and are reported, so the design work is delivered — that is what this
status says. It is **not** a claim that the cases were reviewed: they are created in the
project's review status (for example "Pending Review") and only a reviewer moves them to Done,
with `qmetry:set-status`. Do not conflate the two when reporting back.

- Skip this step when any row came back `FAILED` — the design is not finished. Say so and
  leave the sub-task in progress.
- A `PARTIAL` row is the user's call: the case exists but needs repair. Ask before closing.

## Step 7 — report back honestly

List the created keys (e.g. `PROJ-TC-5002`), each with the `url` that `--out` recorded for
it. The link is built from the project's profile; when the profile has no QMetry app path,
there is no `url` — give the keys alone and say that links need
`qa-compass project:init <PROJECT> --qmetry-url "<a QMetry link>" --force`. Never build a
link from another project's ids.

Also report the folder the test cases landed in, name any sub-folder created along the
way, and any partial or failed rows. Say what happened to the sub-tasks: which were
**created** and which already existed, who they are assigned to, the status each is in now,
and that the design one was moved on (or why it was not).

Then tell the user which fields this skill does **not** set, so they can fill them in
manually if needed: **Components** and **Sprint** (and custom fields such as Module or
App). Do not imply the skill handled them.

**Status** is set by `qmetry:create` itself, to the project's `qmetry.defaultCaseStatus`
(PROJ: **Pending Review**), and each case is read back to prove it applied. Say so when reporting
back, and do **not** offer to move them to Done: nobody has reviewed these cases yet, and Done is
the reviewer's word, not this skill's. Once the team has reviewed them:

```
qa-compass qmetry:set-status --status "Done" --file <scratchpad>/created-<KEY>.json
```

Only if the user asks for a different status up front, pass `--status "<name>"` to `qmetry:create`
(or `--no-status` to leave QMetry's own default). A name the project does not have is refused with
the list of the ones it has — the cases are already created at that point, so the output says which
ones to fix and with which command, and they are never re-created.

A QMetry 2xx response never proves a field applied — unknown field names are dropped
silently. If a new field is ever added to the payload, read the test case back before
reporting it as set.

## Step 8 — offer the run, do not start it

Test cases are not a run. Offer `/test-cycle <STORY-KEY>` as the next step — it builds a test
cycle from exactly these cases inside the story's test plan, links it to the story and its
QA execution sub-task, and comments both on the story. Do not invoke it yourself: a cycle is
something the team sees and schedules, and it is created when the user asks for it.

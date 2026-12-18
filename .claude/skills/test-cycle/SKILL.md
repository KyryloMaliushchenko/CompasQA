---
description: Create a QMetry test cycle — for one story (always inside a test plan, both reported to Jira) or from an agreed regression scope — and verify every case landed in it
arguments: [issue-key-or-test-case-keys]
argument-hint: <STORY-KEY | tier from /regression-scope | PROJ-TC-… keys>
allowed-tools: Bash(qa-compass qmetry:create-cycle *) Bash(qa-compass qmetry:by-tickets *) Bash(qa-compass qmetry:folders *) Bash(qa-compass qmetry:cases *) Bash(qa-compass jira:issue *) Bash(qa-compass jira:report-cycle *) Bash(qa-compass jira:qa-subtasks *) Read Write
disable-model-invocation: true
---

## Task

Turn an agreed list of test cases into a real QMetry test cycle. This creates something the whole
team sees in QMetry — never run it unasked, and never without the case list having been agreed
with the user.

Two shapes, same mechanics:

- **Story mode** (`/test-cycle PROJ-5010`) — one story's own test cases, usually right after
  `/qmetry-create-tests` created them. The cycle covers that story and nothing else, **always sits
  in a test plan**, and both are reported on the story in Jira.
- **Scope mode** (`/test-cycle tier 1`, or a list of keys) — a tier the user accepted from
  `/regression-scope`, or keys they list. No story and no Jira comment unless asked; **ask whether
  this run should sit in a test plan**, and in which one, rather than deciding either way.

## Step 1 — settle the list

- **Story mode.** The cases are the ones linked to the story: `qa-compass qmetry:by-tickets <STORY-KEY>`
  (or the `--out` file of the `qmetry:create` run, when it happened in this conversation). Show the
  list and the count. Cases that are **Outdated** are never included. If the story has cases nobody
  created in this session, ask whether they belong in the run — an older case may be out of scope.
- **Scope mode.** The tier the user accepted, or the keys they listed. Do not add or drop cases on
  your own judgement.
- A cycle lives in one project: the keys' prefix (`PROJ-TC-…`) selects it, and keys of two projects
  are refused.

## Step 2 — settle the cycle itself

Ask, do not assume:

- **Summary.** Name it the way the team names cycles — in PROJ that is `SHOP_RUN_01_<story summary>`,
  where `RUN_01` is the first run and a repeat run gets `RUN_02`. Propose a name in that shape and
  let the user correct it; conventions differ per project and the user is the one who reads these lists.
- **Folder.** Test cycles have their **own folder tree**, separate from test case folders:
  `qa-compass qmetry:folders <PROJECT> --kind cycle --match "<part of the name>"`. Show the path and
  the id, and confirm it before creating. Without a folder the cycle lands at the project root.
- **Test plan.** In story mode **every cycle goes into a plan** — the plan is what holds the
  story's runs together (first run, re-test, UAT), and the Jira comment reports it beside the cycle.
  A plan in QMetry is a container for **test cycles, not for test cases**: there is no way to put a
  case in a plan directly, so the order is always cases → cycle → plan.
  - **Name it after the story** — the plan carries the story summary, the cycle carries the run
    number. A plan that already carries that summary *is* the story's plan from an earlier run:
    `qmetry:create-cycle` finds it and links the new cycle into it instead of creating a twin, so
    a RUN_02 needs nothing extra. The dry run says which of the two will happen.
  - **Folder.** Plans have their own tree, separate from cycles and cases:
    `qa-compass qmetry:folders <PROJECT> --kind plan --match "<part of the name>"`. Ask for it
    together with the cycle's folder, in one question — it is only used when a plan is really created.
  - A specific existing plan is `{ "key": "PROJ-TP-8" }`. `--no-plan` exists for the one case
    where the user says this run should have none; the script refuses a cycle that links issues
    and names no plan, so the decision is never made by forgetting.
  - **Scope mode**: ask whether the regression cycle belongs in a plan at all, and if so which —
    there is no story to name it after.
- **Priority.** The cycle carries one of Blocker / High / Medium / Low, mapped to the project's
  own QMetry priority id. Propose the story's own Jira priority and let the user correct it; it is
  written as `"priority": "High"` in the file and read back after creation, because QMetry drops a
  field it does not like without an error.
- **Planned dates**, if the user gives them.
- **Fix version and sprint** are not in the file and are never asked about: they are read off the
  issues in `linkToIssues` and put on the cycle and on its test plan in code, then read back. Two
  cases to report rather than paper over: the issues carry neither (the cycle and plan then carry
  neither — say so), and the plan already carries a *different* fix version (it is left alone on
  purpose; the user decides whether the plan should follow the story). With `--into`, an existing
  cycle's own values are never touched.

## Step 3 — write the file and preview

Write `cycle.json` in the scratchpad:

```json
{
  "summary": "SHOP_RUN_01_ Show stock status per variant",
  "description": "First run of the test cases designed for PROJ-5010.",
  "testCaseKeys": ["PROJ-TC-5004", "PROJ-TC-5003"],
  "folderId": 5678,
  "priority": "High",
  "testPlan": { "summary": "Show stock status per variant", "folderId": 1234 },
  "linkToIssues": ["PROJ-5010", "PROJ-5012"],
  "plannedStartDate": "2026-10-06",
  "plannedEndDate": "2026-10-10"
}
```

- `testPlan` is either `{ "summary": …, "folderId": … }` — created, or reused when a plan already
  carries that summary — or `{ "key": "PROJ-TP-8" }` to link into a named one. Never both. It is
  left out only for a run the user said should have no plan, which then needs `--no-plan`.
- `linkToIssues` has a side effect worth stating to the user **before** the run: QMetry puts
  every test case already linked to those issues into the cycle as well. A story that has older
  cases will produce a cycle holding them too — which is right when the cycle should be the
  story's full coverage, and wrong when the user asked for a specific few. Say which it will be,
  and let them choose; the script reports what the cycle really holds afterwards.
- `linkToIssues` also puts a link to each of those issues in the cycle's **description**
  (`Jira: https://…/browse/PROJ-5010`). QMetry keeps the issue link on a separate tab, and the
  person who opens the cycle to run it sees the description first. Nothing to write by hand:
  the script appends it, and never twice.
- `linkToIssues` is what makes the cycle findable from the ticket: the **story** and its
  **"[QA] Execute Test cases for …" sub-task**. Find the sub-task with `qa-compass jira:issue <STORY-KEY>`
  (its `subtasks` array). If there is no such sub-task, offer to create the pair with
  `qa-compass jira:qa-subtasks <STORY-KEY>` — it creates only what is missing, assigns them to you
  and moves both to the project's in-progress status. If the user would rather not, link the story
  alone and say so. Never link the Design sub-task instead: it tracks writing the cases, not
  running them.

```
qa-compass qmetry:create-cycle <scratchpad>/cycle.json --dry-run
```

The dry run creates nothing. It resolves every key to its latest version and stops if any key does
not exist — show the resolved list, the count, the plan and the issues to the user and get a go-ahead.

**Never run the next step without having shown this output and been told to go ahead**, in this
turn, for this file. "Create the test cases" is not approval to create a cycle, and approval of a
cycle is not approval of a plan — the dry run names both, which is what the user is approving.

## Step 4 — create

```
qa-compass qmetry:create-cycle <scratchpad>/cycle.json --out <scratchpad>/cycle-<STORY-KEY>.json
```

It creates the cycle, links the cases, links the issues, creates/links the plan — and reads every
one of those back, because QMetry answers 2xx for a link that matched nothing. Read the output:

- `Linked and verified: N of N` — the cases are in.
- `NOT linked: …` — the cycle **exists**; never create it again. Add the missing cases with
  `qa-compass qmetry:create-cycle <file with only those keys> --into <CYCLE-KEY>`.
- A plan that does not contain the cycle, or issues that did not link, are reported the same way:
  the objects exist, so repair the link rather than re-running the whole thing.

## Step 5 — report it to Jira (story mode, not optional)

```
qa-compass jira:report-cycle <STORY-KEY> <scratchpad>/cycle-<STORY-KEY>.json --execution-subtask <SUBTASK-KEY> --dry-run
```

Show the preview, then run it without `--dry-run`. The comment names the **cycle and the plan, each
with its link**, how many cases the cycle really holds and the planned dates; the same block is
written into the **description of the QA execution sub-task**, where the tester looks for what to
run. Both writes are skipped if the cycle key is already there, so a re-run never duplicates them.

A story whose cycle was created and never reported is the failure this step exists to prevent: do
not end the turn on a created cycle. If the user declines the comment, say in the report back that
the story does not mention the cycle.

The sub-task also receives the **run checklist** of the ticket's analysis — the checks that are
deliberately not test cases, and therefore exist nowhere in QMetry — read from
the story's saved `<STORY-KEY>.md` in your analyses folder. There is nothing to do for it: it is skipped silently when
this machine has no analysis of that ticket, `--checklist <file.md>` points at another report,
and `--no-checklist` leaves it out. Say in your report back whether a checklist travelled.

Leave `--execution-subtask` out when the story has no such sub-task; say that in your report back.

## Step 6 — report back

Give the cycle key and link, how many cases it holds, the plan it sits in (or that there is none),
the issues it is linked to, the planned dates, and where the Jira comment landed.

Then say plainly what this skill did **not** do: it does not assign executions to anyone, does not
set the cycle's status, and records no results. The run itself happens in QMetry, by a person.
When it is done, `/test-run-report <CYCLE-KEY>` reports the result back to the story.

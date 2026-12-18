---
description: Read an executed QMetry test cycle and report its result on the story and the QA execution sub-task — counts, what did not pass, the bugs found, and what the run does not cover
arguments: [cycle-key]
argument-hint: <CYCLE-KEY> [STORY-KEY]
allowed-tools: Bash(qa-compass qmetry:cycle-results *) Bash(qa-compass jira:issue *) Bash(qa-compass jira:report-run *) Bash(qa-compass jira:search-bugs *) Read Write
disable-model-invocation: true
---

## Task

A tester has executed a test cycle in QMetry by hand. Report what that run produced as a comment on
the story **and on the `[QA] Execute Test cases for …` sub-task**, so the result is readable in Jira
by whoever did not open QMetry — including the person who ran the cycle, who works in the sub-task.

The comment is a statement about someone else's work on a ticket the whole team reads. Everything in
it comes from the executions themselves — never from the cycle's status field, never from what the
run was expected to produce.

## Step 1 — read the run

```
qa-compass qmetry:cycle-results <CYCLE-KEY> --out <scratchpad>/run-<CYCLE-KEY>.json
```

Read-only. It prints the result per test case, the bugs linked during the run, and the Jira issues
the cycle covers. The story is normally among them — if the cycle is linked to no issue, ask the
user which story this run belongs to rather than guessing from the cycle's name.

## Step 2 — judge whether there is a result worth reporting

This is the part that is yours, not the script's:

- **Not Executed is not a pass.** If the output says the run is not complete, the honest report is
  "partial run": say how many cases were never executed. Ask the user whether to report it now or
  wait — a partial run reported as a result is worse than no comment.
- **A failed case with no bug linked** is flagged by the script. Before reporting, resolve it with the
  user: is the bug filed but not linked (then link it in QMetry), or not filed at all (then
  `/bug-report` first)? A failure that leaves no trace in Jira is how a defect gets lost. If the user
  wants the report posted anyway, keep the line in it — do not quietly drop it.
- **Blocked** cases mean something stopped the run. Say what, when the user knows; "Blocked" alone
  tells a reader nothing.
- **Bugs listed as Closed** were linked in an earlier run of the same case, or fixed since. Do not
  present them as findings of this run without checking with the user.
- Do not compare the result to the acceptance criteria and declare the story done or not done. That
  is the team's call; the comment gives them the facts to make it.

## Step 3 — preview and post

Find the story's QA execution sub-task first — it is in the story's `subtasks`, named
`[QA] Execute Test cases for …`. Pass it as `--execution-subtask <KEY>`, so the result lands where
the run was tracked as well as on the story:

```
qa-compass jira:report-run <STORY-KEY> <scratchpad>/run-<CYCLE-KEY>.json \
  --execution-subtask <QA-EXECUTION-KEY> --dry-run
```

Only do this when such a sub-task exists. Do not create one, and do not guess between several
candidates — ask which one. Without the flag the report goes to the story alone, which is correct
for a run that has no sub-task; say which it was.

Show the preview. The comment holds: the cycle and its link, the counts per result, a warning panel
when cases were never executed, the cases that did not pass with their bugs, the bugs found, and the
date it was read. Both issues get the same comment and their own copy of the report — an attachment
lives on one issue only.

The dry run also writes the **HTML test report** — the result of every case, the bugs linked to
them, and QMetry's own counts beside the ones computed from the executions — and prints its path.
Open it, or offer it to the user, before posting: it is attached to the story by the real run, and
an attachment nobody read before it was sent is not a report anyone vouched for. `--no-report`
posts the comment alone; `--report-out <dir>` writes the file somewhere other than the temp dir.

QMetry itself has no API that produces this document — its only export endpoint needs a filter id
copied out of the UI by hand and answers with a task to poll on an undocumented route — so the
report is rendered from the executions this skill already read.

Post it only after the user has seen it — the same command without `--dry-run`:

```
qa-compass jira:report-run <STORY-KEY> <scratchpad>/run-<CYCLE-KEY>.json \
  --execution-subtask <QA-EXECUTION-KEY>
```

A comment reporting exactly these numbers is not posted twice. A later run of the same cycle with
different numbers **is** posted, as an update below the earlier one — the history of a story's runs
is worth keeping. Each issue is judged on its own, so adding the sub-task to a story that was already
reported writes to the sub-task alone rather than nothing.

## Step 4 — report back

The counts, the link of every comment posted (and which issue it went to), and what remains open:
unexecuted cases, failures without a bug, bugs still open. If the user wants those followed up, `/bug-report` files one properly and
`/test-cycle … --into <CYCLE-KEY>` adds re-test cases to the same cycle.

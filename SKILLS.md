# Skills

Eleven slash commands, described one by one. For the same list as a table you can scan in a
minute, see [COMMANDS.md](COMMANDS.md).

All but `/jira-analyze` are user-invoked only — the agent never triggers them by itself,
because each one has real side effects, costs real API usage, or (for Confluence) searches a
source that is only sometimes trustworthy. `/jira-analyze` only reads and saves a local
report, so asking in plain words ("analyze PROJ-123") runs it too.

Typical flow for one story: `/jira-analyze PROJ-123` → review the findings with the BA/PO →
`/qmetry-create-tests PROJ-123` → `/test-cycle PROJ-123` → run the cycle by hand in QMetry →
`/test-run-report PROJ-TR-12`. For a release: `/regression-scope …` → `/test-cycle`.

Commands that change something other people see — filing a bug, writing AC, creating test
cases or cycles, starting the UI suite — always stop for your confirmation
(a hook in `.claude/settings.json` enforces it, whatever a skill pre-approves).

**Any Jira project.** The project comes from the ticket key, and its settings — site, Jira
field ids, QMetry project and fields — from `projects/<KEY>.json`. A project without one is
refused with the command that creates it: `qa-compass project:init <KEY>` (add
`--site https://<site>.atlassian.net` for another Atlassian site), then review the file and
commit it for the team. What a project lacks (no QMetry, no AC field, no QA sub-task convention) is
skipped and said so.

**Reports are yours.** They are saved in your QA Compass folder (`~/.qa-compass/analyses`),
outside the tool and outside git: your analyses stay on your machine and nobody else sees them.

---

## `/jira-analyze <ISSUE-KEY> [questions]`

The default ticket review. Short output.

- Prints **Contradictions & Open Questions** and the **Suggested Test Cases for QMetry**
  table — nothing else. With `questions`, only the questions.
- Analyses just as deeply as the full version; only the report is trimmed.
- Reads the ticket's **comments** (decisions made there count) and lists its **attachments**;
  images embedded in the text show as `[image: <filename>]`, and it asks before opening one.
- Follows ticket keys referenced in the description/AC *text*; ignores Jira's
  `issuelinks` metadata (mostly unrelated noise).
- Checks which test cases **already exist** in QMetry for the ticket and proposes only gaps.
- Looks the feature up in the services' OpenAPI specs — request and response schemas —
  so API test cases name real endpoints, and flags error codes and enum values the
  acceptance criteria never address.
- Test cases come in QMetry's own terms: priorities Blocker/High/Medium/Low, an expected
  result for every step, and a Regression / Automation decision per row.
- Under the table comes a **run checklist**: the checks that are deliberately not test cases
  — what must be true before the run, what the change disturbs around itself, and two or three
  things worth poking at. Each item names its source, nothing duplicates a row of the table,
  and nothing goes in that cannot be executed on the environment as it stands. It is empty when
  the cases really do cover everything. `/test-cycle` later writes it into the
  `[QA] Execute Test cases…` sub-task.
- Saves the report as `<KEY>.html` in your analyses folder (and the test cases as
  `<KEY>.testcases.json`) — on your machine only — and links it at the end of the reply.

## `/jira-analyze-deep <ISSUE-KEY>`

The full review. Use when you need to understand a ticket, not just test it.

- Everything above, plus: testability check, related-tickets table, functional
  requirements, negative and boundary cases, roles and permissions, API and integration
  considerations, non-functional notes, and recommendations for BA/PM.
- Holds the shared analysis method — `/jira-analyze` and `/jira-analyze-epic` follow it.

## `/jira-analyze-epic <EPIC-KEY> [words]`

Sibling stories reviewed together.

- Stories that build one feature in slices look fine one by one and disagree with each
  other — state names, roles, what a record shows. This finds those contradictions.
- Narrow a big parent with words from the summaries (`/jira-analyze-epic PROJ-100 History tab`).
- Per-story open questions too; no test case table — test design happens per story after.

## `/qmetry-create-tests <ISSUE-KEY>`

Turns a review's test cases into real test cases in QMetry.

- **You provide:** the QMetry folder URL (open the folder, copy the address bar), the
  name for a sub-folder if you want one, and any rows to skip.
- Works from the saved `<KEY>.testcases.json` in your analyses folder, so it also works the next
  day or in a new session.
- Shows a **dry-run preview** first — priority, type, Regression and Automation per row,
  folder path — and refuses rows whose title already exists on the ticket.
- Every case is linked to the story, and the link is **read back** (QMetry answers OK even
  when nothing was linked). If a run fails half-way, it still knows exactly what was created.
- Appends a report — test case links plus the folder — to the story's
  QA design sub-task when one exists, and never twice.
- Every created case starts in the project's review status, read
  back to prove it applied — nobody has reviewed them yet, so none of them is marked Done.
  Moving them on is a separate step, after the team has read them.
- **Does not set:** Components, Sprint, Module/App.

## `/test-cycle <STORY-KEY | cases>`

Creates a QMetry test cycle from an agreed list, in one of two shapes.

- **For one story** (`/test-cycle PROJ-123`) — usually right after `/qmetry-create-tests`.
  Always puts the cycle in a **test plan** named after the story (a plan holds cycles, not cases,
  and it is what ties the first run, the re-test and the UAT run together); a plan that already
  carries that name is reused, so a second run lands in it rather than in a twin. Links the cycle
  to the story and its `[QA] Execute …` sub-task, and comments **both the cycle and the plan, each
  with its link**, on the story.
- **For a regression scope** (`/test-cycle tier 1`) — a tier you accepted from
  `/regression-scope`, or keys you list. It asks whether that run should sit in a plan; no Jira
  comment unless you ask.
- Cycles and plans have their **own folder trees**, separate from test case folders; the skill
  shows you the resolved path before creating anything.
- Linking the cycle to a story makes QMetry add **every test case already linked to that
  story** as well. That is right when the cycle should be the story's full coverage and wrong
  when you asked for a specific few — you are told which it will be beforehand, and what the
  cycle really holds afterwards.
- Gives the cycle a **priority** and puts a link to the story in its **description**, beside the
  issue link QMetry keeps on its own tab.
- Resolves every key first and stops if one does not exist; previews with a dry run.
- Writes the analysis' **run checklist** into the `[QA] Execute Test cases…` sub-task along
  with the cycle, read from your saved `<KEY>.md`. Skipped without a word when this
  machine has no analysis of that ticket.
- Reads the cycle, the plan and the issue links back, and says exactly what did not land.
- Does not assign executions, set the cycle's status, or record results.

## `/test-run-report <CYCLE-KEY>`

Reports an executed cycle's result as a comment on the story **and on the
`[QA] Execute Test cases for …` sub-task**, with an **HTML test report attached** to each — for
everyone who will not open QMetry, including the person who ran the cycle.

- Reads the result of every case, the bugs linked during the run, and who executed it and when
  (QMetry stores the executor only on the execution itself, as an account id, which is resolved
  to a name).
- **Not Executed is never a pass.** A run with unexecuted cases is reported as incomplete, with
  the number stated, or held back until you decide.
- A **failed case with no bug linked** to its execution is flagged before anything is posted:
  either the bug is not filed, or it is filed but not linked — both lose the defect.
- Says what the numbers are, not whether the story is done. That call is the team's.
- The same result is never commented twice; a later run with different numbers is posted as an
  update below the earlier one. Each issue is judged on its own, so adding the sub-task later
  does not re-post to the story.

## `/ac-draft <ISSUE-KEY>`

Proposed acceptance criteria for a ticket whose AC are empty or ambiguous.

- Written in the team's format (`AC{n} — title`, then Given/When/Then), continuing the
  ticket's numbering; built from the review's open questions.
- Behaviour nobody has decided yet is marked `[PROPOSED, needs PO decision]`.
- Shows you the exact text, and appends it to the AC field only after you approve.

## `/bug-report <what went wrong>`

Turns a rough observation of a failure into a bug report a developer can act on without
asking follow-up questions.

- **You provide:** whatever you noticed. It asks for the rest.
- **First decides whether it is a bug at all** — a requirements gap, works-as-designed,
  or broken test data each go somewhere other than the defect queue.
- Rewrites conclusions ("the API is broken") as observations ("POST … returned 500").
- Pushes for what ends the "cannot reproduce" loop: reproducibility count, what you
  already ruled out, evidence, and whether it used to work.
- Searches existing bugs for duplicates before drafting.
- Separates **severity** (impact, with a rubric) from **priority** (urgency), each with
  a reason.
- **Never invents a reproduction step or an expected result** — and the filing script
  rejects placeholders like `…` or `TBD` in the required fields.
- Attaches screenshots/recordings/HARs, but refuses a HAR or log that still carries a
  session token or cookies.
- Shows you the complete report exactly as it will be filed, and files it only after you
  approve.

## `/regression-scope <TICKET-KEYS>`

Builds a runnable regression scope from the tickets that went into a release.

- **You provide:** the list of release tickets. Jira's `fixVersion` is deliberately not
  used — few teams fill it consistently enough to trust.
- Finds the QMetry test cases linked to each ticket with their **status**, grouped by
  feature area, plus the unlinked neighbours in those areas (optionally only those marked
  Regression).
- **Reports tickets with no linked test cases first** — and for a bug, points to the story
  its cases usually belong to.
- **Outdated** cases are listed for cleanup, never put in the run; drafts are flagged.
- Proposes three tiers — must run / should run / smoke — sized in number of cases.
- Proposes scope only; `/test-cycle` turns a tier into a QMetry cycle.

## `/confluence-search <ISSUE-KEY | search terms>`

Looks for Confluence pages, on demand only.

- **You provide:** either a ticket key (it searches for pages about that feature) or
  plain search terms.
- Shows each page's **last-updated date and age**, because wiki pages go stale quietly.
- Lists candidates first and opens only the pages you pick.
- Deliberately not part of ticket analysis, and never overrides the ticket.

## `/automate-case <PROJ-TC-…>`

Turns one QMetry test case into a check of the UI suite in `automation/`.

- **Only a case the suite's owner approved.** `automation:case` refuses anything else, and the
  skill stops there rather than drafting a test "for later".
- Reads the case's steps from QMetry, then looks for a test that already checks all of it — the
  assertions decide, never a similar title. If one does, it only adds the `case` annotation.
- Otherwise writes a new test to the suite's rules: data prepared through the API, an assertion
  per expected result, a reload wherever the case says something is saved. A step a browser
  cannot honestly check is left out and named, not replaced with a weaker assertion.
- Proves the test with `automation:try` — three runs, retries off, so a flaky test cannot read
  green. A failure the product causes goes to `/bug-report`; the test is never loosened until it
  passes.
- **Does not commit.** The commit is the owner's yes to the code. Only after it does
  `automation:set mark-automated` set QMetry's Automated field, and it refuses a case no
  committed test names.

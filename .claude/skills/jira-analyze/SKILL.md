---
description: The default QA review of a Jira ticket — the gaps in the requirements with the question each puts to the BA, and the QMetry-ready test case table. Use when the user asks to analyze or review a ticket's requirements for QA or test design (e.g. "analyze PROJ-5008", "проаналізуй тікет PROJ-5008"). Not for quick questions about a ticket's status or fields, and not when the user asks for the deep/full review (that is /jira-analyze-deep).
arguments: [issue-key]
argument-hint: <ISSUE-KEY> [questions]
allowed-tools: Bash(qa-compass jira:issue *) Bash(qa-compass figma:fetch *) Bash(qa-compass jira:attachment *) Bash(qa-compass qmetry:by-tickets *) Bash(qa-compass cases:story *) Bash(qa-compass report:save *) Bash(qa-compass paths *) Read Edit(~/.qa-compass/analyses/**)
effort: high
---

## Jira Ticket

!`qa-compass jira:issue $issue-key`

To fetch any ticket key you spot referenced in the `description`/`acceptanceCriteria`
text, run: `qa-compass jira:issue <KEY>` via Bash.

Arguments as given: `$ARGUMENTS`

## What this is

The default ticket review: what a tester runs on a ticket they are about to test. It
prints only what they act on — **the gaps in the requirements, with the question each one
puts to the BA**, and **the test cases those requirements produce**. `/jira-analyze-deep`
is the exception, for a feature that has to be understood before it can be tested.

**What this command exists to leave out.** The reviews were reported as giving far too
much to read, and the reason was duplication, not thoroughness: the same finding was
printed once as prose (*Negative Scenarios*, *Boundary / Edge Cases*, *Roles*,
*Integration*, *Non-Functional*) and again as a row of the test case table, while
*Recommendations for BA / PM* restated the contradictions in the imperative — ten against
the same ten in PROJ-5016. So: **every finding becomes a row of the test case table, a
question in the gaps section, or nothing at all.** It is never printed twice.

**Questions-only mode.** If the arguments contain the word `questions` after the key
(`/jira-analyze PROJ-5003 questions`), or the user asks for "only the questions", print
only **Testability** (if anything needs flagging) and **Gaps & Open Questions for BA** —
no test case table, no run checklist. Use it for a quick pass over a ticket before test
design, e.g. several sibling stories in a row.

## Analyse exactly as thoroughly as the full version

Read `${CLAUDE_SKILL_DIR}/../jira-analyze-deep/SKILL.md` and follow its **Persona**, **Hard rule:
output language**, and **Step-by-step process** sections in full — including assessing
data completeness, reading the comments, following ticket keys referenced in the
description/AC text (and never the generic `issuelinks` metadata), checking which test
cases already exist in QMetry, and never opening an attached image or rendering a linked
Figma design without asking the user first.

**This command changes what you print, not how hard you think.** Do the whole analysis
internally — negative paths, boundaries, roles, API and integration considerations — and
then report only the sections below.

The gaps section is the primary deliverable here, so a shorter report must never mean a
shallower hunt: most of what you analysed silently is what lets you spot them.

## Output format (in English, always this structure)

Ticket: {KEY} — {Summary}

**These four sections and nothing else**, in this order. `report:save` refuses a report
that prints any other one (`src/analysisSections.ts`) — the format is enforced in code
because asking for it here did not hold: `PROJ-5011.md` was saved as a short review and
carried all thirteen sections of the deep one.

**Testability** — at most 4 bullets, each starting `[ok]`, `[warn]` or `[info]`: what
blocks test design outright (acceptance criteria empty, behaviour described only in an
image you were not allowed to open, a referenced ticket you could not fetch) first, then
what QMetry already covers and anything left unopened. Omit the section entirely when
there is nothing to flag — "the AC are fine" is not worth a line of its own.

**Gaps & Open Questions for BA** — always present, and the only home of everything the
ticket does not answer: description vs. acceptance criteria, this ticket vs. a linked one,
a comment vs. the description, stated behaviour vs. stated UI state, role names that don't
match across tickets, anything the ticket assumes but never states. One bullet each,
opening with a bold tag, stating the finding *and the ask that goes to the BA* ("name the
TTL a lock lives for, AC9 states none", not "AC9 is vague"). Mark each *confirmed in
ticket text* or *inferred*.

What belongs here, and nothing else:

- an answer that would change the expected result of a test case, or
- an answer without which a case cannot be written at all.

Everything else is not a question for the BA: it is a test case whose expected result is
"observe and report", or it is dropped. An enum value the AC never mention is a row, not a
question, unless the row cannot say what should happen. Aim for at most 7 items, merging
related asks into one rather than listing a variant per enum value. If a careful review
genuinely found none, say so in one line rather than dropping the section.

**Suggested Test Cases** (not in questions-only mode) — the same table as the
full version: # | Title | Type | Priority | Preconditions | Steps | Expected Result |
Traces to | Regression / Automation, with an expected result for every step and
QMetry's priorities (Blocker/High/Medium/Low). Cover the happy path, the negative and
boundary cases found, at least one role/permission check, and at least one regression
check against related existing functionality. Leave out what the QMetry lookup shows is
already covered, and say so in one line.

**Run Checklist — checks that are not test cases** (not in questions-only mode) — the same
section as the full version, under the same rules: three groups (**Before the run**, **Around
the change**, **Worth poking**), at most 8 `- ` items in total, every item naming its source
after an em dash, nothing that duplicates a row of the table, and nothing that cannot be
executed on the environment as it stands today. "Nothing beyond the test cases below." is a
valid answer when the cases really do cover everything.

Close with a single line noting that `/jira-analyze-deep <KEY>` adds the understanding
pass (functional requirements, negative/boundary/roles/integration/non-functional
sections) if they want it for this ticket.

## Save the report

Your analyses folder — written `<analyses>` below; it is in your QA Compass folder, outside this tool — is: !`qa-compass paths analyses`

Then follow the **Save the report** section of
`${CLAUDE_SKILL_DIR}/../jira-analyze-deep/SKILL.md` — every analysis is saved there, this one
included: `--kind short`, or `--kind questions` in questions-only mode (its
`testcases.json` has an empty `testCases` list).

## Tone and rules

- Never fabricate ticket content. If a field is empty or a referenced ticket is
  unreachable, say so instead of inferring silently.
- Do not soften or omit a gap to keep the report short. What the shorter format removes is
  duplication, never a finding: a contradiction that passes the filter is printed, and one
  that does not becomes a test case rather than disappearing.

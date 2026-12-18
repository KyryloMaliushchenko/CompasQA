---
description: Draft missing or ambiguous acceptance criteria for a Jira ticket in the team's Given/When/Then format, and append them to its AC field once the user approves
arguments: [issue-key]
argument-hint: <ISSUE-KEY>
allowed-tools: Bash(qa-compass jira:issue *) Bash(qa-compass jira:append-ac *) Bash(qa-compass paths *) Read Write
disable-model-invocation: true
---

## Jira Ticket

!`qa-compass jira:issue $issue-key`

## Task

A review keeps finding the same thing: acceptance criteria that are empty, ambiguous, or
silent about a state the feature obviously has. This turns those findings into proposed
AC in the team's own format, so the BA/PO has something concrete to accept or correct —
and appends them to the ticket only after the user approves the exact text.

## Step 1 — collect what the AC must answer

- If `<KEY>.md` exists in your analyses folder (!`qa-compass paths analyses`), Read it: its **Gaps & Open Questions for BA** is
  the input — each finding there already carries the ask that a criterion has to answer.
  (A report saved before 2026-10-28 has that content under **Contradictions & Open
  Questions** and **Recommendations for BA / PM** instead.) Otherwise work from the ticket
  above.
- Each proposed criterion must close one specific gap. Do not restate criteria the
  ticket already has, and do not invent product decisions: where the right behaviour is
  genuinely unknown, write the criterion as a question for the BA (see Step 2) rather than
  picking an answer.

## Step 2 — draft in the team's format

The format this skill writes is one criterion per paragraph: first line `AC{n} — title`, then Given /
When / Then (and And) lines — see PROJ-5005. Another project may write AC differently:
match the shape its existing tickets use, and if its profile has no Acceptance Criteria
field (`jiraFieldsNotConfigured` in `jira:issue`), the script cannot append — say so and
hand over the text instead. Continue the numbering after the ticket's
existing criteria. Keep each criterion testable: one behaviour, observable outcome, real
names of roles, screens and states as the ticket uses them.

When the behaviour is a decision nobody has made yet, mark it so it cannot be mistaken
for agreed scope: `AC7 — [PROPOSED, needs PO decision] Error state of a failed import`.

Write the file in the scratchpad:

```json
{
  "preamble": ["Proposed by QA from the review of 2026-10-02 — please confirm or correct."],
  "criteria": [
    {
      "heading": "AC7 — Failed import is shown as an error record",
      "lines": [
        "Given a Catalog Editor started an import that failed for at least one product",
        "When they open the Import history tab",
        "Then the record shows the Error status with the number of failed products"
      ]
    }
  ]
}
```

## Step 3 — preview, approve, append

```
qa-compass jira:append-ac <KEY> <scratchpad>/ac.json --dry-run
```

Show the printed text to the user exactly as it will appear. **Get explicit approval**
— this writes into the ticket's Acceptance Criteria field, which the whole team works
from. Then the same command without `--dry-run`. It appends after the existing criteria
and never overwrites them.

Report what was appended, and say plainly that criteria marked PROPOSED still need the
BA/PO's decision — appending them is a request, not an agreement.

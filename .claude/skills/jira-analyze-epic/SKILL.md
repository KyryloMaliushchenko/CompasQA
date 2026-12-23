---
description: Review sibling stories of one epic together — each story's open questions, plus the contradictions between the stories that a one-ticket review cannot see
arguments: [epic-key]
argument-hint: <EPIC-KEY> [words that narrow the stories, e.g. History tab]
allowed-tools: Bash(qa-compass jira:children *) Bash(qa-compass jira:issue *) Bash(qa-compass jira:attachment *) Bash(qa-compass qmetry:by-tickets *) Bash(qa-compass cases:story *) Bash(qa-compass report:save *) Bash(qa-compass paths *) Read Edit(~/.qa-compass/analyses/**)
disable-model-invocation: true
effort: high
---

## Task

Arguments as given: `$ARGUMENTS`

Stories that build one feature in slices — the History tab for products, variants, prices,
images, settings — each look consistent on their own and disagree with each other: one
calls a state "Publishing", the next "In progress"; one gives Store Managers access, the
next Catalog Editors; one shows the initiator's avatar, the next doesn't mention it. A
one-ticket review cannot see that. This one reviews the siblings together.

## Step 1 — pick the stories

```
qa-compass jira:children <EPIC-KEY> [--match "<words in the summary>"]
```

If the user gave words after the key, pass them as `--match`. A parent here is often a
release container with dozens of stories, not a feature epic: if more than ~8 come back,
list them and ask which belong together (or narrow with `--match`, trying more than one
wording — "History tab" misses "History of Master"). Never review more than ~8 at once:
the cross-check is the point, and it degrades with volume.

## Step 2 — read each story the way /jira-analyze-deep does

Read `${CLAUDE_SKILL_DIR}/../jira-analyze-deep/SKILL.md` and follow its **Persona**, **Hard rule:
output language** and **Step-by-step process** for every selected story — data
completeness, comments, referenced tickets, existing QMetry cases — including
never opening an attached image or a Figma design without asking. One request for all
images across the stories is fine; ask once, listing them by story and filename.

## Step 3 — cross-check the stories against each other

This is the deliverable. Compare, across all selected stories:

- **Vocabulary** — names of states, statuses, events, UI elements and roles for the same
  thing.
- **Roles and permissions** — who can see and do what, story by story.
- **Shared components** — the same panel, list, badge or record format described
  differently (columns, order, what a row shows, timestamps, avatars).
- **Behaviour at the seams** — what happens when two slices meet (a product published
  together with its variants; a variant deleted from a published product).
- **Coverage gaps** — what one story specifies and its siblings silently leave out, and
  what none of them specifies (error states, empty states, pagination).
- **Existing test cases** — patterns established by the earlier stories' QMetry cases
  that a later story contradicts.

Mark each finding *confirmed in ticket text* (cite both stories) vs *inferred*.

## Output format (in English)

Epic: {KEY} — {Summary}

**These three sections and nothing else**, in this order — `report:save` refuses any
other one (`src/analysisSections.ts`).

**Stories Reviewed** — table: Story | Status | Summary | Existing test cases (count).

**Contradictions Between Stories** — the primary section: one finding per bullet, each
naming the stories involved *and the ask that resolves it* ("agree one status vocabulary
across PROJ-5004 and PROJ-5006: …"). If a careful comparison found none, say so explicitly.

**Per-Story Open Questions** — for each story, the questions that concern only that story
(the questions-only output of `/jira-analyze`, condensed). Skip a story with none.

There is no separate recommendations section: the ask belongs on the finding that
produced it, or it is the same thing said twice. And no test case table — test design
happens per story (`/jira-analyze <KEY>`), after the contradictions are resolved.

## Save the report

Your analyses folder — written `<analyses>` below; it is in your QA Compass folder, outside this tool — is: !`qa-compass paths analyses`

Follow the **Save the report** section of
`${CLAUDE_SKILL_DIR}/../jira-analyze-deep/SKILL.md` for the epic key, with `--kind epic`: write
`<analyses>/<EPIC-KEY>.md` (the sections above as `## ` headings; each contradiction
as a bullet starting with a bold tag) and run `qa-compass report:save <EPIC-KEY> --kind epic`.
No testcases.json is needed for an epic review.

## Tone and rules

- Never fabricate ticket content; if a story cannot be fetched, say so and continue
  with the rest.
- Do not soften contradictions between stories because each story "works on its own" —
  the inconsistency is the defect.

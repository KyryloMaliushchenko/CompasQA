---
description: Build a runnable regression scope in QMetry from the list of tickets that went into a release
arguments: [ticket-keys]
argument-hint: <TICKET-KEY> [<TICKET-KEY> ...]
allowed-tools: Bash(qa-compass qmetry:by-tickets *) Bash(qa-compass jira:issue *)
disable-model-invocation: true
---

## Task

Given the tickets that went into a release, work out **which test cases should actually
be run** as regression — and, just as importantly, where the release has no test
coverage at all.

```
qa-compass qmetry:by-tickets PROJ-5007 PROJ-5002 ... [--siblings [--regression-only]]
```

This lists the QMetry test cases linked to each ticket, grouped by folder (feature
area), with each case's status. `--siblings` also lists unlinked test cases living in
those same folders; `--regression-only` limits those neighbours to cases marked
"Regression Test Case: YES".

It works on one project per run — the tickets' project and its QMetry project come from
`projects/<KEY>.json`. A release spanning several projects is scoped once per project,
and a project whose profile has no QMetry is reported as having no test management, not as
zero coverage.

## Step 1 — take the ticket list as given

The release scope is whatever list the user provides. Do **not** try to derive it from
Jira's `fixVersion`: that field is filled inconsistently on this project (of three
tickets sampled, only one had it), so a version-based query silently drops part of the
release. If the user asks for a `fixVersion` query anyway, run it but say plainly that
the result may be incomplete and why.

## Step 2 — read the output, and treat gaps as findings

Three things matter more than the list itself:

- **Tickets with zero linked test cases.** Report these first and by name. It means
  either the work was never test-designed, or the cases exist but nobody linked them —
  both are release risks, and neither is visible if you only report what was found. The
  script prints what kind of ticket it is: a **bug** rarely has cases of its own — its
  regression cases belong to the story it came from. Look for that story in the hints
  (parent, tickets referenced in the bug's text), run `qmetry:by-tickets` for it too, and
  if the story cannot be identified, ask the user rather than reporting the bug as an
  untested feature.
- **Status.** Cases marked **Outdated** (the team's status for a case whose
  functionality changed or disappeared) are never part of a run — list them separately as
  cleanup candidates. Cases in **Pending Review** / **Under Review** are unapproved drafts:
  keep them, but flag them.
- **Volume.** Linked cases grow fast: two tickets already return 86. A release can
  return several hundred, which is not a regression run. If the raw list is larger than a
  realistic run, say so explicitly rather than handing over an unusable list.

## Step 3 — tier the scope

Propose three tiers, with a one-line reason each, and let the user cut from there:

1. **Must run** — cases linked directly to the release tickets, prioritising High and
   any case whose title indicates a core flow. This is the non-negotiable tier.
2. **Should run** — `--siblings` output: cases in the same folders that the release did
   not touch directly but which cover the same feature area, where a regression would
   most plausibly land. If that list is too long, re-run with `--regression-only` — but
   note that cases created by `/qmetry-create-tests` before 2026-10 were all marked
   Regression YES by default, so in their folders the flag does not narrow anything yet.
3. **Smoke** — a small set covering the critical end-to-end paths of the product areas
   involved, to catch breakage outside the touched areas.

Where the same case covers several release tickets (the script reports these), call it
out — those are the highest-value cases in the run.

## Step 4 — report

Give the tiers as tables (test case key, priority, status, area, why it is in that
tier), the coverage gaps, the Outdated cases, and the **number of cases** in each tier.
Size the run in cases, not hours: QMetry holds no execution times for these cases, so an
hour estimate would be invented — if the user gives an average time per case, convert
with it and say that is the basis.

State plainly that the scope is a proposal based on links and folders, not an execution
record — nothing here has been run. To turn the agreed tiers into a QMetry test cycle,
offer `/test-cycle` with the chosen case keys.

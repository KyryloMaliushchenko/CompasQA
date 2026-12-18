---
description: Automate one QMetry test case the UI suite's owner approved — write its Playwright test, or link the existing test that already checks it — try it three times with retries off, and mark the case automated once the test is committed
arguments: [case-key]
argument-hint: <PROJ-TC-…>
allowed-tools: Bash(qa-compass automation:case *) Bash(qa-compass automation:try *) Bash(qa-compass automation:set mark-automated *) Read Write Edit Glob Grep
disable-model-invocation: true
---

## Task

Turn one approved QMetry test case into a check of the UI suite (`automation/`), so the nightly
run tells the team every morning whether what the case describes still works.

Two things make this worth doing carefully. The suite is **one person's** — its owner decides
what goes in, and a case reaches this skill only after they said yes. And a test that is green
when the product is broken is worse than no test: it is the reason nobody looks. Everything
below is about the test checking exactly what the case says, no less, and failing when it should.

---

## Step 1 — the case, and whether it may be automated

```
qa-compass automation:case $ARGUMENTS
```

It prints the case as JSON — its steps (action, data, expected result), description and
precondition (Jira wiki markup: `*bold*` and `{color}` are formatting, not content), the stories
it is linked to, the tests that already name it, and the suite's tests that name no case at all.

**It refuses a case the owner has not approved, and so does this skill.** Repeat its message and
stop. Do not draft a test "for later", do not suggest approving it from here: a test written for
an unapproved case is the exact thing the approval exists to prevent. The way in is the console —
anyone proposes a case from the story's test case list, and the owner decides.

It also refuses a case already automated: changing what such a test checks is a change to that
test, made there.

## Step 2 — is it already checked?

- **`tests` is not empty**: some test already names this case. If it is `committed`, skip to
  Step 6. If not, that is work in progress in this checkout — continue it rather than starting a
  second test.
- **`unlinked`** lists the tests that name no case. Read the titles, and open the code of any that
  sound close. If one of them already checks **everything** the case's expected results say — the
  assertions, not the title — the case is linked, not written again: add the annotation (Step 4)
  to that test, show which step each assertion covers, and go to Step 5.
- A test that covers some of the steps is not a link. Say which steps it covers, and ask whether to
  extend it or write a new one: extending changes a check other people already rely on.

Never link by a similar title. A title is a claim; the assertions are what runs.

## Step 3 — read the suite before writing anything

A suite has conventions that a test written from general Playwright knowledge breaks. Read them
before writing a line:

- `automation/README.md` — how a test is added here, and what the suite deliberately does **not**
  check. A case that falls outside the suite's scope is said so, and the skill stops: the owner
  approved a case the scope excludes, and that is theirs to resolve;
- `automation/setup/` — how the suite signs in. A setup that still refuses ("No sign-in step is
  written…") means no test can run yet; say so instead of writing one that cannot be tried;
- whatever the suite shares between tests — fixtures, page objects, data helpers — and the specs
  of the area the case belongs to (`automation/e2e/<area>/`), and `e2e/_template.spec.ts`. Use what
  exists; extend it where the case needs something it lacks.

## Step 4 — write the test

Put it in the area's spec file, or a new `<what>.spec.ts` next to them.

```ts
test(
  "an item duplicated to another list appears in that list",
  { annotation: { type: "case", description: "PROJ-TC-123" } },
  async ({ page, request }) => { … },
);
```

- **The annotation is the only link** between the test and the case: the console shows the
  test's result under the case, and `mark-automated` looks for it. One `case` per key; a test that
  covers two cases carries two. The title says what is expected in plain words — not the key, not
  the case's title copied.
- `test` and `expect` come from wherever the suite's other specs take them. If the suite has its
  own fixtures file, importing `@playwright/test` directly silently loses what it adds.
- **The precondition is data, made through the API** where the application has one, named so a
  colleague can tell it from their own work, and removed again afterwards. Reaching the starting
  point by clicking is how a suite becomes slow and fragile.
- **Every expected result is an assertion**, in the case's order. Where the case says something is
  saved, assert it after `page.reload()` — "it appeared" and "it was persisted" are different claims.
- Locators by role, label or text, as a user finds the control; web-first assertions
  (`await expect(locator).toBeVisible()`), never a fixed wait.
- A step that depends on a feature switched off on some environments: `test.skip(condition, "why")`,
  never a failure where it was never supposed to work.
- **A step a browser cannot honestly check** — a visual judgement, an email, another product — is
  left out and named, in a comment in the test and to the tester. Then the case is only partly
  automated; ask whether it still counts as automated before going on. Never stand a weaker
  assertion in for it.
- Assert nothing the case does not say. Leave out nothing it does say without saying so.

## Step 5 — try it, three times

Ask for the environment as a link if the tester has not named one — never assume the one in
`.env`; production is refused in code.

```
qa-compass automation:try automation/e2e/<area>/<file>.spec.ts --env <link>
```

It runs that spec three times with **retries off**, publishes nothing, and holds the same lock as
a whole run. It ends with one verdict:

- **Stable** — every test passed all three times. On to Step 6.
- **Not stable** — read the failure and the report it names before touching the test. Either the
  test is wrong (a locator, a race — fix it, then try again: the three runs must be of the final
  code), or **the product does not do what the case expects**. That is a finding, not a test to
  loosen: record it — the product's defect is a bug for `/bug-report`, with the evidence — and stop —
  whether a test that fails for a real defect is committed is the owner's call.
- **Not proven** — nothing failed, but something did not run: a flag is off there, or the sign-in
  failed (the setup says why). Try another environment, or say plainly
  that the test is unproven. Never report it as stable.

## Step 6 — hand it over, and mark it automated

Show the tester the change: the file, the test's title, the case key, which step each assertion
covers, and the try's verdict. **This skill does not commit.** The commit is the owner's yes to
the code, as `automation/approved.json` was their yes to the case.

Once it is committed:

```
qa-compass automation:set mark-automated <KEY>
```

That sets QMetry's "Automated" field — a claim, to the whole team, that a test covers the case —
and is refused unless a **committed** test names the case. It asks before it runs. The console's
automation queue offers the same button once the commit exists.

## What this skill never does

- writes a test for a case `automation:case` refused, or edits `automation/approved.json`;
- marks a case automated before its test is committed, or for a test that is not stable;
- runs the whole suite, publishes a run, or turns retries on to get a green;
- commits, pushes, or targets production.

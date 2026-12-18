# UI suite

The framework for a team's own Playwright suite: how it signs in, how a run is recorded and
published, and how a test is tied to a QMetry test case. The tests themselves are yours — this
folder ships with none, only `e2e/_template.spec.ts` to copy.

## Before the first run

1. Set `APP_BASE_URL` in your `.env` (`~/.qa-compass/.env`, `qa-compass paths env`) to the environment the tests run against. There is no default.
2. Set `PRODUCTION_HOSTS` in the same `.env`. `automation:run`, `automation:try` and
   `automation:schedule` refuse those hosts in code, and refuse **everything** until the list is
   set.
3. Write the sign-in step in `setup/auth.setup.ts` — a form, an SSO redirect, a test-only route:
   how your application signs in is its own. Until it is written the step fails and the run is
   reported as "nothing was checked", never as a pass. An application with no sign-in at all sets
   `APP_NO_LOGIN=1` in `.env` instead.

## Run

```bash
qa-compass ui                     # the whole suite, on APP_BASE_URL
qa-compass ui --grep checkout  # the tests whose title matches
qa-compass ui:headed              # in a visible browser
qa-compass ui:report              # open Playwright's own report of the last run
```

The browser session is saved **per host** (`playwright/.auth/`, gitignored), so switching
environments never hands one environment another's token.

The suite's owner starts runs from the console, or with `qa-compass automation:run --env <url>`,
and can schedule one every morning (`automation:schedule`: Task Scheduler on Windows, cron on macOS and Linux). Those runs are
published to the repository's `automation-results` branch, so every tester's console shows them.
See the UI suite section of [CLAUDE.md](../CLAUDE.md).

## The report

After each run `runs/<date-time>/` holds `index.html` (the report) and `run.json` (the summary the
console reads), and a short summary is printed to the terminal. The report opens by itself when
something failed. The last 20 runs are kept; older ones are deleted with their traces.

What the report leads with is **what changed since the previous run** and **what was not
checked**: nobody reads a full list of results, and a skip hides behind a green total otherwise.

**It names a failure's cause only in part, on purpose.** A dropped connection or a host that would
not serve the app is marked as the environment, and a test that passed on its retry as flaky.
"The application broke" and "the selector is out of date" read the same in an error message, so
that verdict is left to a person.

## Adding a test

1. Copy `e2e/_template.spec.ts` to `e2e/<area>/<what>.spec.ts`. Files whose name starts with `_`
   never run.
2. Prepare data through the API, not by clicking. A test starts where the check starts.
3. Click only what is being verified, and assert after a reload wherever the test is about
   something being saved.
4. Where the check depends on a feature that may be switched off on an environment, skip with
   the reason — `test.skip(condition, "why")`. An honest skip beats a test that fails on the
   environment it was never meant to pass on.
5. **Run a new test three times in a row** before committing it. A flaky test costs more than a
   missing one: it teaches people not to look at red.
   `qa-compass automation:try automation/e2e/<area>/<file>.spec.ts --env <url>` does exactly
   that — three runs with retries off — and publishes nothing.
6. A test that automates a QMetry case **names it in an annotation**:
   `{ annotation: { type: "case", description: "PROJ-TC-123" } }`. Without it the console shows no
   result under the case, and `automation:set mark-automated` refuses to mark the case Automated.
   A test is never matched to a case by its title.

For a case the suite's owner approved, **`/automate-case <PROJ-TC-…>`** in Claude Code does all of
this: it reads the steps from QMetry, looks for a test that already checks them (and then only adds
the annotation), otherwise writes a new one, proves it with `automation:try`, and stops before the
commit. It refuses a case the owner has not approved.

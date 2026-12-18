# Automation

The framework of a team's own UI suite, in `automation/`: Playwright with the bundled chromium, pointed at a deployed environment through `APP_BASE_URL`. The tests are the team's; what this repository keeps is how they sign in, how a run is recorded and published, and how a test is tied to a [[QMetry]] case. How to add a test: [automation/README.md](../automation/README.md).

## Sign-in

`automation/setup/auth.setup.ts` signs in once and saves the browser state per host (`playwright/.auth/`, gitignored — it holds a live session). How an application signs in is its own, so the steps are written there by the team. Until they are, the setup fails with a message that says so, and the run is reported as **"nothing was checked"** — never as a pass over a sign-in page. An application with no sign-in sets `APP_NO_LOGIN=1`.

The setup checks the environment answered before anything else: a host that serves an error is down or not deployed, and a failure about a login field would send someone to debug a selector on an environment that is not there.

## The run report

`automation/reporting/` writes `runs/<stamp>/index.html` and `run.json` after every run and keeps the last 20. It leads with what changed since the previous run and what was not checked. A failure's cause is named only where it can be: `environment` for a dropped connection or a host that would not serve the app, flaky for a pass on retry; everything else is "to triage", because a regression and a stale selector read the same.

## Publishing and the console

`automation:publish` pushes a run to the repository's `automation-results` branch (the last seven), and `automation:results` reads it back for the console — so a nightly run is on every tester's screen without the owner's machine being on. Nothing is written into QMetry.

## Who runs it

Only the suite's owner (the profile's `automation.owner`) starts runs, from the console or with `automation:run`, and schedules the nightly one (`automation:schedule`: Task Scheduler on Windows, cron on macOS and Linux). **Production is refused in code**: the hosts in `PRODUCTION_HOSTS`, and every host while that list is empty. One run at a time, whoever started it.

## A test and a QMetry case

A test names the cases it automates in a `case` annotation. The console and `automation:set mark-automated` read that from the code (`playwright test --list`) and never match a test to a case by its title. A case is proposed for automation by anyone, approved by the owner (`automation/approved.json`, which changes only through a commit), written by `/automate-case`, proven with `automation:try` (three runs, retries off) and marked Automated only once a committed test names it.

## Related

- [[Commands]]
- [[Gotchas#Automation]]

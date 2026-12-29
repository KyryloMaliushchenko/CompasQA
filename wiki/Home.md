# QA Compass — Vault

Wiki for **QA Compass**: Claude Code Skills and TypeScript modules that connect Claude Code to Jira, Confluence, Figma and QMetry, so a tester can analyze requirements, write test cases and report runs right in chat — without a separate paid LLM API (see [[Architecture]]) — plus the console that shows a story's pipeline and the framework for a team's UI suite.

This is a mirror of [CLAUDE.md](../CLAUDE.md) as linked notes — easier to browse in Obsidian than one long file. If CLAUDE.md changes, these notes should be updated by hand (there is no auto-sync). The console has its own [CLAUDE.md](../console/CLAUDE.md).

## Architecture

- [[Architecture]] — why there are two layers (data-fetch scripts vs. Claude Code Skills), and why there's no separate paid API
- [[Skills]] — every skill (`/jira-analyze`, `/qmetry-create-tests`, `/test-cycle`, etc.) with descriptions
- [[Commands]] — full reference of `qa-compass ...` commands

## Integrations (data layer, `src/skills/*.ts`)

- [[Jira]] — reading issues, appending AC/description, bug reports
- [[Confluence]] — reading/searching pages
- [[Figma]] — rendering frames to PNG for vision analysis
- [[QMetry]] — test cases, steps, folders, statuses, linking to tickets (the most complex and most reverse-engineered part)
- [[Xray]] — Xray Cloud, experimental and read-only: coverage and runs, switched on per project by `tool:check`
- [[CSV-import]] — any other tool, read from its CSV exports with `cases:import`: coverage and runs as of the import
- Analysis reports — `~/.qa-compass/analyses/`, rendered by `qa-compass report:save` (see [[Architecture#Analysis reports]])

## UI suite (`automation/`)

- [[Automation]] — the Playwright framework: sign-in, the run report, publishing results, and the link between a test and a QMetry case

## Cross-cutting

- [[Git]] — a working glossary: where the code lives, what each command moves, and what a second machine needs after a pull
- [[Gotchas]] — collected "silent" pitfalls across all systems (where an API silently ignores a field, where a name isn't guessable, etc.) — start here if something "seemed to work" but the result is wrong

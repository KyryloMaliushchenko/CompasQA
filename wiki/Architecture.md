# Architecture

The project is deliberately split into two layers:

1. **`src/skills/*.ts`** (+ the `src/scripts/*.ts` CLIs) — plain TypeScript modules that only read/write data from external systems ([[Jira]], [[Confluence]], [[Figma]], [[QMetry]]) and do everything deterministic: validation, mapping to API ids, rendering reports. There is no LLM reasoning here at all.
2. **[[Skills|`.claude/skills/*/SKILL.md`]]** — Claude Code Skills (slash commands) whose prompts do the actual QA work (ticket analysis, test case design) by running the layer-1 scripts via `!\`qa-compass ...\`` and having Claude Code itself analyze the result.

## Why this way

The project deliberately avoids a separate paid LLM API integration: the analysis is done by Claude Code itself during an interactive session (covered by the already-paid Claude Pro plan). An early standalone Claude-API script (`npm run dev`) was removed for that reason.

Rule of thumb for new work: reasoning goes into a skill prompt; anything a prompt would otherwise have to get right by discipline — required fields, id mapping, HTML — goes into layer 1, where it can be enforced.

## Shared plumbing

- `src/config.ts` — env variables, **read lazily**: a command fails only for the variables it uses. Jira and Confluence share one Atlassian token (`buildAtlassianAuthHeaders()`). Jira Cloud only — Server/DC is rejected explicitly. A second Atlassian site is a second set of the same variables with a prefix (`SECOND_JIRA_BASE_URL`, …), found by URL; a missing prefixed variable falls back to the plain one, except the URL. A process works with one site at a time; Confluence uses `JIRA_BASE_URL`, else the default project's site.
- `src/projects.ts` + `projects/<KEY>.json` — one profile per Jira project: site, Jira custom field ids, QMetry project/field/option/priority ids, Confluence spaces, the QA sub-task convention, the UI suite's owner. The project comes from the ticket key; no profile → refused with `qa-compass project:init <KEY>`, never served with another project's ids.
- `src/http.ts` — timeouts and retries for every call; a write is never retried when it might already have been applied (only 429 is).
- `src/validation.ts` — "is this really filled in": blank, `…`, `TBD`, `N/A`, `<hint>` count as missing. Every gate that refuses incomplete input uses it.
- `src/adf.ts` — Atlassian Document Format → text for both Jira and Confluence. Nothing a reader would see may disappear: images become `[image: <filename>]`, mentions/status lozenges/dates keep their text, ordered lists keep numbers, struck-through text stays `~~struck~~`, code blocks are fenced, tables keep their columns.

## Analysis reports

Every analysis writes `<KEY>.md` (in the user's analyses folder, `qa-compass paths analyses`) and `<KEY>.testcases.json`, then `qa-compass report:save <KEY> --kind …` renders the HTML (shared `report.css`, copied in from `src/report/`) and the index (`index.json` → `index.html`). The model no longer writes HTML. The folder is personal — git ignores it — so each tester's reports stay on their machine. `testcases.json` (format in `src/testcases.ts`) is also the hand-off to [[QMetry]] — `qmetry:create --from` maps it to ids in code.

## Checks

`npx tsc --noEmit` and `npm test` (node:test over the pure functions — no network). See [[Commands]].

## Permissions

`.claude/settings.json` allows read-only commands without prompts, and a PreToolUse hook (`.claude/hooks/guard-commands.mjs`) forces a confirmation for every command that writes somewhere others see — see [[Gotchas#Cross-cutting: ask before acting]].

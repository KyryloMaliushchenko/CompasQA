# Skills (`.claude/skills/`)

Claude Code Skills — slash commands that do the actual QA work (see [[Architecture]]). All but `/jira-analyze` use `disable-model-invocation: true` (only the user can invoke them, with an explicit command) — because they have a real side effect or spend real API quota. `/jira-analyze` only reads and saves a local report, so it may be run for a plain "analyze PROJ-…" request.

- **`/jira-analyze`** — the default ticket review, shorter output; `questions` mode prints only the open questions. Doesn't duplicate the analysis method — **it reads the `jira-analyze-deep` skill's SKILL.md** and follows it, so the two don't drift apart. Don't break this cross-reference when editing/renaming either one. `effort: high` is kept deliberately.
- **`/jira-analyze-deep`** — the full review, the canonical home of the shared analysis method (also used by `/jira-analyze-epic`). Deliberately over-specified — a shorter prompt produced shallow analysis. Follows ticket links only from the description/AC text, never `issuelinks`; reads comments; checks existing [[QMetry]] cases; never renders a [[Figma]] design or opens a [[Jira]] attachment without asking. Its "Save the report" section is how every analysis is saved.
- **`/jira-analyze-epic`** — sibling stories reviewed together, for the contradictions between them.
- **`/qmetry-create-tests`** — the saved `testcases.json` → real test cases in [[QMetry]] via `qmetry:create --from` (dry-run preview, duplicate check, link read back). Never assumes the folder or which rows — takes the folder as a URL.
- **`/test-cycle`** — an agreed list of cases → a QMetry test cycle, verified by reading it back.
- **`/test-run-report`** — an executed cycle → its result commented on the story and the QA execution sub-task, with the HTML report attached. Makes the tester look at Not Executed and at failures with no bug before reporting.
- **`/ac-draft`** — proposed acceptance criteria in the team's format, appended to the ticket only after approval.
- **`/regression-scope`** — release tickets → a tiered regression scope. Doesn't use `fixVersion`, reports tickets with **zero** linked test cases first, excludes Outdated cases, sizes the run in cases.
- **`/bug-report`** — a rough observation → a filed bug. Its job is to refuse a weak report: separates observation from conclusion, insists on reproduction count and what's been ruled out, **never invents a reproduction step**; the script rejects placeholders and session-carrying attachments.
- **`/automate-case`** — an approved QMetry case → a test in the UI suite, or the `case` annotation on a test that already checks it; proven with three runs, never committed by the skill (see [[Automation]]).
- **`/confluence-search`** — on request only, deliberately outside ticket analysis (see [[Confluence]]).

## Related

- [[Architecture]]
- [[Commands]]

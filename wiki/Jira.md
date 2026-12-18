# Jira

Module: [`src/skills/jira.ts`](../src/skills/jira.ts). Commands: [[Commands#Jira]].

## Reading

`getJiraIssue()` returns a cleaned-up issue: `summary`, `description`, `acceptanceCriteria`, `releaseNotes`, `status`, `issueType`, `priority`, `mvpPriority`, `labels`, `parent`, `subtasks`, `attachments` and the last 20 `comments` (author display name, date, text — never emails).

- Comments matter: decisions are often made there instead of in the description.
- Images embedded in the text show as `[image: <filename>]` where they sit; the filename matches `attachments`, and `qa-compass jira:attachment` downloads one — only when the user asked (same rule as [[Figma]]).
- `subtasks` exists so a story's QA sub-task (`"[QA] Design Test Cases for …"`) can be found and reported to after test cases are created in [[QMetry]].
- The `customfield_*` IDs (Acceptance Criteria, Release Notes, MVP Priority) are **specific to each project** — they live in its profile; re-discover via `GET /rest/api/3/field` elsewhere.
- Deliberately does **not** pull in the generic `issuelinks` graph — tickets are followed only when mentioned in the description/AC text.
- Jira Cloud only: v3 + ADF. Server/DC is rejected explicitly.

## Writing

`appendToJiraIssueAdfField()` is the only field writer: Jira's `PUT` replaces the whole field, so it reads the current value and **appends**. An empty ADF field comes back as `null`. The team writes AC one paragraph per criterion — `AC{n} — title`, then Given/When/Then separated by `hardBreak`; `append-acceptance-criteria.ts` reproduces it and rejects placeholders. `jira:report-testcases` skips cases the description already lists.

## Bug reports

`qa-compass jira:bug <bug.json>` refuses a bug whose environment/steps/expected/actual is missing **or a placeholder** (`…`, `TBD`, `<hint>`); `--dry-run` prints the complete report; `--attach` uploads files after creation and refuses an unsanitized HAR or a text file with a token. Which fields a Bug requires is per project — check its create screen before assuming more than project, issue type and summary.

## Search

`searchJiraIssues()` — `text ~` over `/rest/api/3/search/jql` (the old `/search` is 410 Gone; no `total`, only `isLast`). Reserved characters in error texts are fine. `getJiraIssueChildren()` — `parent = KEY`, optionally `summary ~ "…"`.

## Related

- [[Confluence]] — the same Atlassian account/token
- [[QMetry]] — `linkToIssues` links test cases to this ticket
- [[Gotchas]]

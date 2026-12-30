# Commands

Reference for the `qa-compass` commands; the complete list, with every flag, is in [CLAUDE.md](../CLAUDE.md). Check after any code change: `npx tsc --noEmit` (it covers `automation/` as well) and `npm test` (unit tests of the pure functions, no network). There is no linter in the agent; the console has its own checks (see its CLAUDE.md).

## General

```bash
npm install
npx tsc --noEmit
npm test                     # node:test over the pure functions, no network
```

## [[Jira]]

```bash
qa-compass jira:fetch <ISSUE-KEY>       # raw JSON (debug)
qa-compass jira:issue <ISSUE-KEY>       # clean JSON (summary/description/AC/subtasks/attachments/comments/...)
qa-compass jira:attachment <ISSUE-KEY> "<filename|id>" [out-dir]   # download one attachment — only when asked
qa-compass jira:children <EPIC-KEY> [--match "words"]
qa-compass jira:report-testcases <ISSUE-KEY> <created.json> ["<folder path>"]   # skips cases already reported
qa-compass jira:append-ac <ISSUE-KEY> <ac.json> [--dry-run]
qa-compass jira:bug <bug.json> [--attach <file>]... [--dry-run]
qa-compass jira:search-bugs "<distinctive phrase>" [PROJECT_KEY]
```

## [[Confluence]]

```bash
qa-compass confluence:fetch <PAGE-ID>
qa-compass confluence:page <PAGE-ID>
qa-compass confluence:search "<query>" [SPACE_KEY]   # distinctive phrases only, not 2-3 generic words
```

## [[Figma]]

```bash
qa-compass figma:fetch "<figma-url>" <out.png>
```

## [[Automation]]

```bash
qa-compass ui                           # sign in once, then run the suite on APP_BASE_URL
qa-compass ui:headed                    # the same run in a visible browser
qa-compass ui:report                    # open Playwright's report of the last run
qa-compass ui:codegen <url>          # record actions by hand and get real selectors

qa-compass automation:try automation/e2e/<area>/<file>.spec.ts --env <url>   # one spec, 3 runs, retries off
qa-compass automation:run --env <url> [--detach] [--no-publish]              # the owner's: the whole suite
qa-compass automation:results                                                   # read-only: published runs, by case
```

## [[QMetry]]

```bash
qa-compass project:init <PROJECT_KEY> [--site <url>] [--qmetry-url "<link>" | --no-qmetry | --xray <region> | --csv] [--force]   # draft projects/<KEY>.json
qa-compass qmetry:folders [PROJECT_KEY | QMETRY_ID] [--match "text"] [--depth N]
qa-compass qmetry:cases <folderId | folder-url | "Folder / Path"> [--project KEY] [--no-children]
qa-compass qmetry:folder "<folder-url>" ["<sub-folder name>"]
qa-compass qmetry:by-tickets <KEY> [KEY ...] [--siblings [--regression-only]]
qa-compass qmetry:create --from <KEY> --folder-id <id> [--only|--skip 3,7] [--dry-run] [--out created.json]
qa-compass qmetry:create <entries.json> [--create-folders] [--dry-run] [--out created.json]
qa-compass qmetry:set-status --status "Done" (--file <created.json> | <id> ... --project KEY)
qa-compass qmetry:create-cycle <cycle.json> [--no-plan] [--into <CYCLE-KEY>] [--dry-run] [--out result.json]
```

## Reports

```bash
qa-compass report:save <KEY> --kind deep|short|questions|epic
qa-compass report:save --rebuild-index
```

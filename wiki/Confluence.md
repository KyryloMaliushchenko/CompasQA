# Confluence

Module: [`src/skills/confluence.ts`](../src/skills/confluence.ts). Commands: [[Commands#Confluence]].

The same Jira Cloud site as [[Jira]] — just `${JIRA_BASE_URL}/wiki` instead of `/rest/api`, the same token.

## Reading a page

`getConfluencePage()` requests `body-format=atlas_doc_format` so it can reuse `adfToText()` from [[Architecture#Shared plumbing]]. API quirk: `body.atlas_doc_format.value` comes back as a **JSON string**, not a ready object — it needs a separate `JSON.parse`. The page's `lastModified` (its current version's date) is returned too, so a page opened by id still shows its age. Status lozenges, dates and macros survive the text conversion (`[DONE]`, `2026-01-01`, `[macro: jira]`).

## Search

`searchConfluence()` uses CQL (`text ~ "..."`). It only returns useful results for **distinctive phrases** (quotes from ticket text, exact UI strings) — short/generic queries (2-3 words) match hundreds of unrelated pages, because Confluence doesn't rank by semantic relevance.

- It returns `totalSize` alongside the page list precisely so a too-broad query is visible as a number, rather than guessed at.
- Each result carries `lastModified`/`friendlyLastModified` and its space (via `expand=content.space`) — the space is barely maintained, so a page's age is the main signal of whether to trust it at all.

## Usage policy

Used **only on request** — `confluence-search` (see [[Skills]]) is deliberately outside ticket analysis: it doesn't override the ticket, it's only searched when asked.

## Related

- [[Jira]] — shared credentials
- [[Gotchas]]

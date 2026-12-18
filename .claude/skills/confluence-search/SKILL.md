---
description: On-demand Confluence search by ticket key or free-text terms, with page age surfaced because the space is largely stale
arguments: [ticket-key-or-search-terms]
argument-hint: <ISSUE-KEY | search terms>
allowed-tools: Bash(qa-compass confluence:search *) Bash(qa-compass confluence:page *) Bash(qa-compass jira:issue *)
disable-model-invocation: true
---

## Task

Search Confluence on request. Two input forms, both valid:

- **A ticket key** (`PROJ-5007`) — fetch the ticket and search for pages about the
  feature it describes.
- **Free-text terms** (`stagger publish rules`) — search those words directly.

## Why this is a separate command

The Confluence space is barely maintained and holds a lot of information that is no
longer true. It is occasionally valuable, which is why this exists — but it is never
searched automatically during ticket analysis, only when the user explicitly asks for
it. Confluence never overrides the ticket: when the two disagree, the ticket wins and
the page is evidence of what someone believed at the time, not of current behaviour.

## Search narrowly — the ranking is weak

CQL matches text, not meaning, so a generic query buries anything useful: a query such as
`"Apply the discount to every item in the cart"` can return dozens of pages, the top hit a
release note from years ago.

- Search **distinctive** strings: exact UI labels, error text, feature names, a quoted
  sentence from the ticket. Never generic words like "discount", "cart", "settings".
- Run 2–4 narrow searches instead of one broad one.
- Narrow by space when the area is known. A ticket's project lists its spaces in
  `confluenceSpaces` (in the `project` block of `jira:issue`):
  `qa-compass confluence:search "<phrase>" <SPACE>`. An empty list means nobody has recorded
  the project's spaces yet — search unnarrowed and say so.
- Search runs on `JIRA_BASE_URL`, else the default project's site; a project on another
  site cannot be searched here yet — say so instead of reporting an empty result.
- The script prints the total match count. If it is large, the query was too broad —
  tighten it and search again rather than reporting the noise.

## When given a ticket key

1. `qa-compass jira:issue <KEY>`
2. Take candidate phrases from the summary, description and acceptance criteria:
   feature names, quoted UI strings, domain terms. Skip user-story boilerplate ("As a
   Store Manager, I want…") — it matches everything and means nothing.
3. Search each phrase, then report only pages plausibly about that same feature.

## Output

A short table: **Page | Space | Last updated (age) | Why it might be relevant**.

- Mark anything not updated in roughly a year or more as likely outdated.
- If nothing relevant turns up, say so plainly. That is a normal and useful result here
  — never pad the table with weak matches to look productive.
- Then ask which pages to open. Only fetch the ones the user picks:
  `qa-compass confluence:page <PAGE-ID>`

## After opening a page

- Summarise only what is relevant to the question asked.
- State the page's age next to anything taken from it.
- Call out explicitly where it contradicts the ticket, rather than blending the two
  into one answer.

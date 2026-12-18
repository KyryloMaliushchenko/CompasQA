# Gotchas

A roundup of "silent" pitfalls across the whole project — where something is accepted without an error but doesn't actually work, or where an obvious name turns out to be wrong. Start here if the result is wrong even though the response was successful (2xx).

## [[QMetry]] — the biggest source

- **Unknown fields are ignored silently, with no error.** A 2xx is not proof that a field applied — always read the object back. This is why it long looked like "priority doesn't work" and "folders aren't supported" — in reality the field is `priority`, not `priorityId`, and `folderId` (a number), not `folderPath`.
- `customFields[].value` as an array is structurally valid but is silently dropped — repeat the `id` once per value instead.
- Searching by ticket: the documented `issueKeys` filter is accepted (200), but always returns 0 — only `requirementJQL` works.
- **Linking a case to a ticket answers 2xx even when its JQL matched nothing** — read the links back (`GET /testcases/{id}/requirements`). Linking cases to a test cycle answers 200 "with warning" on partial success — read the cycle's cases back.
- `fields=customFields` on the search → **400**; filtering by custom fields works.
- A successful status `PUT` returns 204 with no body; parsing it as JSON breaks.
- `assignee`/`reporter`, if not passed explicitly, silently default to the owner of the API key.
- A create that fails at steps or linking leaves a real, half-built case behind: record it, repair it, never re-create it.

## [[Jira]]

- An empty ADF field comes back as `null`, not an empty doc — `content` has to be defaulted.
- `PUT` replaces the whole field — so appending always reads the current value first.
- An embedded image has no text — without a placeholder the analysis could not even tell a screenshot was there (3 of 5 early reports never mentioned the ticket's 24 images).
- Struck-through AC text used to read like a live requirement.

## [[Confluence]]

- CQL `text ~ "..."` doesn't rank by semantic relevance — short queries drown in unrelated matches. Distinctive phrases save the day.
- `body.atlas_doc_format.value` is a JSON string, not an object — needs `JSON.parse`.

## [[Automation]]

- **`dotenv` treats an unquoted `#` as the start of a comment.** A value containing one is silently truncated — a 16-character password arrived as 4. Quote any value with special characters.
- A present-but-empty line (`APP_BASE_URL=`) becomes an **empty string**, not `undefined`, so `??` passes it through and only `||` falls back.
- `aria-label` **overrides** visible text as an element's accessible name. A button that reads `Log In` but carries another label matches nothing in `getByRole("button", { name: "Log In" })`. axe does not report this either — its `label-content-name-mismatch` rule is experimental and off by default.
- **`waitUntil: "networkidle"` never resolves on a view that keeps polling.** Navigation fails after 60s on a view that rendered in 4. Wait for an element, never for the network.
- A single-page app often answers a forbidden route with **HTTP 200** and redirects client-side, so the status code says nothing about access. Find an element present on real views and absent on the 403 page, and assert on that.
- `storageState` captures cookies and `localStorage`, but **not `sessionStorage`**. An app that keeps its session in `sessionStorage` passes the setup and then runs every test signed out — check where the app keeps it before trusting a green setup.
- A host behind a VPN or tunnel can accept a TCP connection while TLS resets it, which surfaces as `net::ERR_CONNECTION_CLOSED` — the environment went away, the application did not break. The reporter files it under `environment`.

## Cross-cutting: ask before acting

Several actions deliberately require explicit user consent every time. The prompts say so, and since 2026-10 a PreToolUse hook (`.claude/hooks/guard-commands.mjs`) enforces a confirmation for the commands:

- [[Figma]] and Jira attachments — never opened automatically
- [[QMetry]] — never archive without explicit approval; creating test cases or cycles is confirmed
- filing a bug, appending AC, commenting on a story, creating QA sub-tasks — confirmed
- every [[Automation]] command that writes — a run, a try, a stop, the nightly schedule, publishing, approving or marking a case — confirmed

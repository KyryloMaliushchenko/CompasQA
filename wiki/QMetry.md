# QMetry

Module: [`src/skills/qmetry.ts`](../src/skills/qmetry.ts). Commands: [[Commands#QMetry]].

The least documented integration — QMetry Test Management for Jira Cloud has no usable public API reference (the human docs are an inaccessible SPA), which is why it first had to be reverse-engineered via DevTools. **Now, read the OpenAPI spec first, don't guess**:

```bash
curl -s -o qtm4j-spec.json https://api.swaggerhub.com/apis/qmetry-ada/qtm4j_cloud/restapi
```

Guessing paths here is especially unproductive (folders live at `/projects/{projectId}/testcase-folders`). Two signals when exploring: **404** = `No resource found for path`, **405** = `HTTP Method ... is not supported` (path exists, wrong method); an invalid body returns a `Validation failed` list naming the fields it wants. Many responses have no schema in the spec (creating a test cycle answers 201 with none) — read them defensively.

## Auth

Two headers **together**: `apiKey` (QMetry's own — Jira → QMetry → Configuration → Open API) + the same Atlassian `Authorization: Basic` used for [[Jira]]/[[Confluence]] (`qmetryHeaders()`). Base URL — `https://qtmcloud.qmetry.com` (US) or `https://syd-qtmcloud.qmetry.com` (Australia) — **not** the Jira site.

## Creating test cases

`POST /rest/api/latest/testcases?projectId=<id>`, then steps, then the Jira link — `createQMetryTestCase()` does all three and **reads the link back**.

- **Validated before anything is created** (`validateCreateQMetryTestCaseInput()`): summary, ≥1 step each with an expected result, and `linkToIssues` (required — an unlinked case can't be found by ticket and is invisible to regression selection). Placeholders count as missing.
- `qmetry:create` refuses a case whose summary is already linked to the ticket (`--allow-duplicates` to override), writes every created case to `--out` as it goes (a half-failed run never loses track), and reports `OK` / `PARTIAL` (exists, steps or link failed — repair, never re-create) / `FAILED` (re-run with `--only`).
- `--from <KEY>` maps an analysis to QMetry ids in code (`src/testcases.ts`).
- `customFields` entries: `id` — a **string** `"qcf_<number>"`, `value` — a **scalar** (an array is silently dropped); for multi-select (Type) repeat the `id` per value. The ids are per project, in `projects/<KEY>.json` (for example Type Smoke/Regression/Functional, Automated, Testing Level, Regression Test Case YES/NO, and the priorities). Every id is checked against the profile before creating; a field the project lacks is left unset. `qa-compass project:init <KEY>` discovers them by name.
- **Regression Test Case is a per-row decision**: teams split it close to half and half, so a default of YES marks half the cases wrong. Until 2026-10 this code forced YES.
- Steps: `POST /testcases/{id}/versions/{versionNo}/teststeps`, a **plain array** of `{stepDetails, testData, expectedResult}`.
- Linking: `/version/{no}/` **singular**, JQL filter `{filter: {jql: "key in ('PROJ-1')"}}`. Answers 2xx even when nothing was linked — verified with `GET /testcases/{id}/requirements?tcVersionNo=N`.
- `assignee`/`reporter` must be passed explicitly (`qmetryConfig.defaultAccountId`), otherwise they default to the owner of `QMETRY_API_KEY` (a colleague).

## Searching

- By ticket — only via `requirementJQL`; the documented `issueKeys` filter answers 200 and always returns 0.
- `fields` accepts `status`, `estimatedTime`; **`customFields` in `fields` → 400**. Custom fields can still be *filtered* on (`customFields: [{id, value}]`) — that's how `--regression-only` works.
- `key` filter finds one case by key (used to resolve keys for cycles).

## Archiving / deleting

`PUT /testcases/{id}/archive` archives. `DELETE /testcases/{id}` needs a separate permission. **Never call `archiveQMetryTestCase` without the user's explicit consent for that specific action.**

## Status (after creation)

`PUT /testcases/{id}/versions/{no}` — version-scoped, **204 with no body**. The status id is resolved by name from the project's statuses (To Do, In Progress, Done, Pending Review, Under Review, Outdated — the ids differ per project).

## Reading back

`GET /testcases/{idOrKey}/versions/{no}` returns `{data: {...}}`, lookups as `{id, name}` — compare `status.id`. Custom fields are **not** in this response.

## Folders

`/projects/{projectId}/testcase-folders`. `ensureQMetryFolderPath()` creates missing segments **only with `--create-folders`** — a typo must not grow a new branch. The top-level folder must already exist.

## Test cycles

`POST /testcycles` (dates `dd/MMM/yyyy HH:mm`), link with `POST /testcycles/{id}/testcases` (`{testCases: [{id, versionNo}]}` — answers 200 "with warning" on partial success), verify with `POST /testcycles/{id}/testcases/search`, read a cycle with `GET /testcycles/{idOrKey}`. `qmetry:create-cycle` resolves every key first and supports `--into` to add to an existing cycle. A cycle that links issues (a story's run) must name a test plan or pass `--no-plan`; a plan whose summary already exists is reused, found with `POST /testplans/search` — the one filter in this API whose `summary` really filters.

## Related

- [[Jira]] — `linkToIssues`
- `qmetry-create-tests`, `test-cycle`, `regression-scope` in [[Skills]]
- [[Gotchas]]

# Xray

Modules: [`src/skills/xray.ts`](../src/skills/xray.ts) (the GraphQL client), [`src/testManagement/xray.ts`](../src/testManagement/xray.ts) (the adapter), [`src/testManagement/xrayMapping.ts`](../src/testManagement/xrayMapping.ts) (pure mapping, unit-tested). The full notes are in [CLAUDE.md](../CLAUDE.md) under *Xray Cloud*.

**Experimental and read-only.** Nobody working on QA Compass has an Xray site, so the adapter was built from Xray's documentation. It reads a story's test cases and runs only once `qa-compass tool:check <KEY>` has done both with real data on the user's own site, and it never writes. Xray Cloud only.

Setting a project up:

```bash
qa-compass project:init SHOP --xray global   # region of the API key: global, us, eu or au
# .env: XRAY_CLIENT_ID=… and XRAY_CLIENT_SECRET=… (Jira › Apps › Xray › API Keys)
qa-compass tool:check SHOP                   # switches the reads on, or says what failed
qa-compass tool:check SHOP --shapes shapes.json   # what Xray answered, as field names and types only
```

How it reads:

- **Coverage is a Jira issue link**, so Jira finds a story's tests: `issue in linkedIssues("SHOP-1", "is tested by") AND issuetype = "Test"`. Both names are in the profile (`xray.coverageLink`, `xray.testIssueType`) for a site whose admin renamed them.
- **Xray answers what only Xray knows**: the folder of each test (`getTests`) and the runs (`getTestRuns`), a hundred at a time.
- **A Test Execution is the cycle**; a run's status is the result. `TODO` is not run, `PASSED` a pass, `FAILED` a fail, `ABORTED` and `BLOCKED` blocked, anything else (`EXECUTING`, a team's own status) is run but never a pass.
- **Defects** are read from the run and its steps and looked up in Jira; one Jira will not show stays out of the retest queue.

Pitfalls to expect, because none of this was seen on a real site:

- The documentation is the only source for the GraphQL path (`/api/v2/graphql`), the Bearer header, and the field names. A site that answers otherwise fails `tool:check`, and the `--shapes` file shows what it answered instead.
- If Xray knows none of the issues the coverage link finds as tests, reading the cases fails on purpose: the link or the issue type is wrong for that site.
- GraphQL answers HTTP 200 with an `errors` list for a query it refused; the client treats that as an error.

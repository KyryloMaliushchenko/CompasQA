import { xrayConfig } from "../config.js";
import { request, requestJson } from "../http.js";
import {
  XRAY_REGIONS,
  chunks,
  collectPages,
  type XrayRegion,
  type XrayTestRun,
} from "../testManagement/xrayMapping.js";

/**
 * Xray Cloud's GraphQL API, read-only. Built from Xray's documentation by people without an Xray
 * site, so nothing here is used until `tool:check` has read real data with it on the user's own site
 * (src/testManagement/check.ts).
 *
 * The key is an Xray API key — a client id and secret made in Xray's settings — exchanged for a
 * token that lives in this process only. It is sent to Xray's own hosts and nowhere else: the
 * profile names a region, and the host comes from the list in xrayMapping.ts.
 */

const tokens = new Map<string, Promise<string>>();

/**
 * Xray answers the authentication with the token as a bare JSON string. Anything else is refused
 * without being repeated: an answer of an unexpected shape could still carry a token.
 */
export function tokenFromAnswer(answer: unknown): string {
  if (typeof answer === "string" && /^[\w.~+/=-]{20,}$/.test(answer)) return answer;
  throw new Error("Xray API (authenticate) answered with something that is not a token.");
}

async function authenticate(host: string): Promise<string> {
  // request(), not requestJson(): the answer is the token, and no observer may ever see it.
  const response = await request(
    `${host}/api/v2/authenticate`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: xrayConfig.clientId, client_secret: xrayConfig.clientSecret }),
    },
    // Asking for a token twice does no harm, so a timeout may be retried.
    { label: "Xray API (authenticate)", idempotent: true },
  );
  return tokenFromAnswer(await response.json().catch(() => null));
}

function tokenFor(host: string): Promise<string> {
  let token = tokens.get(host);
  if (!token) {
    token = authenticate(host);
    // A failed sign-in is not kept: the next call tries again rather than repeating the failure.
    token.catch(() => tokens.delete(host));
    tokens.set(host, token);
  }
  return token;
}

/**
 * Whether Xray accepts the API key in this region: one sign-in, and the token is thrown away. What
 * the setup page asks before it saves a key, so a key that does not work is never kept.
 */
export async function checkXrayKey(region: XrayRegion): Promise<void> {
  await authenticate(XRAY_REGIONS[region]);
}

/** Xray's GraphQL errors, in a sentence. Only their messages: GraphQL errors carry no credential. */
export function graphqlErrorMessage(label: string, errors: unknown): string | null {
  if (!Array.isArray(errors) || errors.length === 0) return null;
  const messages = errors
    .map((error) => (typeof error === "object" && error !== null ? (error as { message?: unknown }).message : null))
    .filter((message): message is string => typeof message === "string" && message.trim() !== "")
    .slice(0, 3);
  return `${label} answered with errors: ${messages.length ? messages.join(" | ") : "no message"}`;
}

/** A read through Xray's GraphQL API. GraphQL answers 200 with `errors` for a query it refused. */
async function graphql<T>(region: XrayRegion, label: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const host = XRAY_REGIONS[region];
  const token = await tokenFor(host);
  const answer = await requestJson<{ data?: T | null; errors?: unknown }>(
    `${host}/api/v2/graphql`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ query, variables }),
    },
    // A query reads only, so it is safe to repeat after a timeout.
    { label, idempotent: true },
  );
  const failure = graphqlErrorMessage(label, answer.errors);
  if (failure) throw new Error(failure);
  if (!answer.data) throw new Error(`${label} answered with no data.`);
  return answer.data;
}

// Xray returns at most a hundred of anything per request.
const PAGE = 100;

const TESTS_QUERY = `query ($issueIds: [String], $start: Int, $limit: Int!) {
  getTests(issueIds: $issueIds, start: $start, limit: $limit) {
    total
    results { issueId folder { path } }
  }
}`;

/** Where each test is filed in Xray's test repository, by the test's issue id. */
export async function getXrayTestFolders(region: XrayRegion, issueIds: string[]): Promise<Map<string, { path?: unknown } | null>> {
  const label = "Xray API (tests)";
  const folders = new Map<string, { path?: unknown } | null>();
  for (const slice of chunks(issueIds, PAGE)) {
    const tests = await collectPages(label, async (start) => {
      const data = await graphql<{ getTests?: { total?: unknown; results?: { issueId?: unknown; folder?: { path?: unknown } | null }[] } }>(
        region,
        label,
        TESTS_QUERY,
        { issueIds: slice, start, limit: PAGE },
      );
      return data.getTests ?? {};
    });
    for (const test of tests) if (typeof test.issueId === "string") folders.set(test.issueId, test.folder ?? null);
  }
  return folders;
}

const TEST_RUNS_QUERY = `query ($testIssueIds: [String], $start: Int, $limit: Int!) {
  getTestRuns(testIssueIds: $testIssueIds, start: $start, limit: $limit) {
    total
    results {
      id
      status { name }
      test { issueId }
      testExecution { issueId jira(fields: ["key", "summary", "status"]) }
      defects
      steps { defects }
    }
  }
}`;

/** Every run of these tests, in every Test Execution that holds them. */
export async function getXrayTestRuns(region: XrayRegion, testIssueIds: string[]): Promise<XrayTestRun[]> {
  const label = "Xray API (test runs)";
  const runs: XrayTestRun[] = [];
  for (const slice of chunks(testIssueIds, PAGE)) {
    runs.push(
      ...(await collectPages<XrayTestRun>(label, async (start) => {
        const data = await graphql<{ getTestRuns?: { total?: unknown; results?: XrayTestRun[] } }>(region, label, TEST_RUNS_QUERY, {
          testIssueIds: slice,
          start,
          limit: PAGE,
        });
        return data.getTestRuns ?? {};
      })),
    );
  }
  return runs;
}

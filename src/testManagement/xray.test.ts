import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { validateProjectProfile, type ProjectProfile } from "../projects.js";
import { retestQueue, summariseStoryRuns } from "../storyRuns.js";
import { tokenFromAnswer, graphqlErrorMessage } from "../skills/xray.js";
import { UNREADABLE_BUG, bugsFromLinks } from "./bugs.js";
import { gatedAdapter } from "./check.js";
import { declaredTestManagement, testManagementFor, testManagementInfo } from "./index.js";
import { runToolCheck } from "./runCheck.js";
import { NotCheckedError } from "./types.js";
import { xrayAdapter } from "./xray.js";
import {
  XRAY_RESULTS,
  caseCyclesFromRuns,
  chunks,
  collectPages,
  coverageJql,
  defectLinks,
  folderPath,
  type XrayTestRun,
} from "./xrayMapping.js";

// Everything below is invented: an online shop's project, its tests and runs. Nobody here has an
// Xray site, so these answers are shaped after Xray's documentation — the shapes tool:check verifies.
const DEMO = JSON.parse(fs.readFileSync(fileURLToPath(new URL("../testdata/DEMO.json", import.meta.url)), "utf8")) as ProjectProfile;
const SHOP: ProjectProfile = {
  ...DEMO,
  key: "SHOP",
  name: "Online shop",
  qmetry: null,
  automation: null,
  xray: { region: "global", testIssueType: "Test", coverageLink: "is tested by" },
};

const CASES = [
  { id: "10001", key: "SHOP-11" },
  { id: "10002", key: "SHOP-12" },
  { id: "10003", key: "SHOP-13" },
];

const run = (test: string, execution: string, status: string, extra: Partial<XrayTestRun> = {}): XrayTestRun => ({
  id: `${test}-${execution}`,
  status: { name: status },
  test: { issueId: test },
  testExecution: {
    issueId: `9${execution}`,
    jira: { key: `SHOP-${execution}`, summary: `Checkout run ${execution}`, status: { name: "In Progress", statusCategory: { key: "indeterminate" } } },
  },
  ...extra,
});

test("a profile keeps its test cases in Xray with an xray block, and never in two tools", () => {
  assert.deepEqual(validateProjectProfile(SHOP, "SHOP"), []);
  assert.equal(testManagementInfo(SHOP).kind, "xray");
  assert.equal(declaredTestManagement(SHOP).info.maturity, "experimental");

  const both = { ...SHOP, qmetry: DEMO.qmetry };
  assert.match(validateProjectProfile(both, "SHOP").join("\n"), /one tool/);

  const broken = { ...SHOP, xray: { region: "mars", testIssueType: "", coverageLink: "is tested by", host: "https://elsewhere.example.com" } };
  const problems = validateProjectProfile(broken, "SHOP").join("\n");
  assert.match(problems, /xray\.region must be one of global, us, eu, au/);
  assert.match(problems, /xray\.testIssueType/);
  // A host is not a setting: the Xray key goes to Xray's own hosts only.
  assert.match(problems, /xray\.host is not a known setting/);
});

test("Xray is experimental: it never writes, and reads only what a check passed", async () => {
  // Whatever check this computer holds, an experimental tool never creates anything.
  const usable = testManagementFor(SHOP).info;
  assert.equal(usable.kind, "xray");
  assert.equal(usable.can.createCases, false);
  assert.equal(usable.can.createCycles, false);
  assert.equal(usable.can.reportRuns, false);

  const unchecked = gatedAdapter(xrayAdapter(SHOP), null, "SHOP");
  assert.deepEqual(unchecked.info.awaitingCheck, ["readCases", "readRuns"]);
  await assert.rejects(unchecked.storyCases("SHOP-1"), (error: unknown) => error instanceof NotCheckedError && /tool:check SHOP/.test(error.message));
});

test("coverage is found through the story's link, with names that cannot break out of the query", () => {
  assert.equal(
    coverageJql("SHOP-1", { testIssueType: "Test", coverageLink: "is tested by" }),
    'issue in linkedIssues("SHOP-1", "is tested by") AND issuetype = "Test" ORDER BY key ASC',
  );
  assert.equal(
    coverageJql("SHOP-1", { testIssueType: 'Test" OR project = "OTHER', coverageLink: "is \\tested" }),
    'issue in linkedIssues("SHOP-1", "is \\\\tested") AND issuetype = "Test\\" OR project = \\"OTHER" ORDER BY key ASC',
  );
  assert.throws(() => coverageJql('SHOP-1") OR ("x', { testIssueType: "Test", coverageLink: "is tested by" }));
});

test("a folder reads as a path, and the repository's root as no folder", () => {
  assert.equal(folderPath({ path: "/Checkout/Payments" }), "Checkout / Payments");
  assert.equal(folderPath({ path: "/" }), null);
  assert.equal(folderPath(null), null);
  assert.equal(folderPath({ path: 42 }), null);
});

test("each test gets the executions it ran in; runs of other tests are left out", () => {
  const runs = [
    run("10001", "100", "PASSED"),
    run("10001", "101", "FAILED"),
    run("10002", "100", "TODO"),
    run("99999", "100", "FAILED"), // a test the story does not link
    { id: "x", status: { name: "PASSED" }, test: { issueId: "10002" }, testExecution: null }, // in no execution
  ];
  const caseCycles = caseCyclesFromRuns(CASES, runs);
  assert.deepEqual(
    caseCycles.map(({ testCaseKey, cycles }) => [testCaseKey, cycles.map((cycle) => `${cycle.key}:${cycle.executionResult}:${cycle.status}`)]),
    [
      ["SHOP-11", ["SHOP-100:PASSED:In Progress", "SHOP-101:FAILED:In Progress"]],
      ["SHOP-12", ["SHOP-100:TODO:In Progress"]],
      ["SHOP-13", []],
    ],
  );

  const summary = summariseStoryRuns(caseCycles, XRAY_RESULTS);
  assert.deepEqual(summary.neverRun, ["SHOP-13"]);
  // SHOP-12 sits in an execution without a result: in a cycle, not run.
  assert.equal(summary.casesExecuted, 1);
  assert.deepEqual(summary.outcomes, { PASSED: "pass", FAILED: "fail", TODO: "not-run" });
});

test("Xray's run statuses mean what they say, and a status a team added is never a pass", () => {
  assert.equal(XRAY_RESULTS.outcome("PASSED"), "pass");
  assert.equal(XRAY_RESULTS.outcome("FAILED"), "fail");
  assert.equal(XRAY_RESULTS.outcome("ABORTED"), "blocked");
  assert.equal(XRAY_RESULTS.outcome("TODO"), "not-run");
  assert.equal(XRAY_RESULTS.outcome("EXECUTING"), "other");
  assert.equal(XRAY_RESULTS.outcome("PASSED WITH NOTES"), "other");
});

test("defects come from the run and its steps, by id or by key, and an unknown shape is refused", () => {
  const runs = [
    run("10001", "100", "FAILED", { defects: ["10500"], steps: [{ defects: ["shop-51"] }, { defects: ["10500"] }] }),
    run("10002", "101", "FAILED", { defects: ["SHOP-51"] }),
  ];
  assert.deepEqual(defectLinks(CASES, runs), [
    { defect: "10500", cycle: "SHOP-100", testCaseKey: "SHOP-11" },
    { defect: "SHOP-51", cycle: "SHOP-100", testCaseKey: "SHOP-11" },
    { defect: "SHOP-51", cycle: "SHOP-101", testCaseKey: "SHOP-12" },
  ]);
  assert.throws(() => defectLinks(CASES, [run("10001", "100", "FAILED", { defects: [{ key: "SHOP-51" }] })]), /neither an issue id nor an issue key/);
});

test("a bug named by id and by key is one bug; one Jira will not show stays out of the retest queue", () => {
  const runs = [
    run("10001", "100", "FAILED", { defects: ["10500"] }),
    run("10001", "101", "PASSED", { defects: ["SHOP-50"] }),
    run("10002", "100", "FAILED", { defects: ["SHOP-52"] }),
  ];
  const links = defectLinks(CASES, runs);
  const bugs = bugsFromLinks(
    links,
    new Map([
      ["10500", { key: "SHOP-50", summary: "Card declined twice", status: "Closed", statusCategory: "done" }],
      ["SHOP-50", { key: "SHOP-50", summary: "Card declined twice", status: "Closed", statusCategory: "done" }],
      ["SHOP-52", null],
    ]),
  );
  assert.deepEqual(
    bugs.map((bug) => [bug.key, bug.summary, bug.statusCategory, bug.cycles, bug.testCaseKeys]),
    [
      ["SHOP-50", "Card declined twice", "done", ["SHOP-100", "SHOP-101"], ["SHOP-11"]],
      ["SHOP-52", UNREADABLE_BUG, null, ["SHOP-100"], ["SHOP-12"]],
    ],
  );

  const queue = retestQueue(caseCyclesFromRuns(CASES, runs), bugs, XRAY_RESULTS);
  assert.deepEqual(
    queue.map((entry) => [entry.bug, entry.testCaseKey, entry.cycle, entry.result, entry.elsewhere]),
    [["SHOP-50", "SHOP-11", "SHOP-100", "FAILED", [{ cycle: "SHOP-101", result: "PASSED" }]]],
  );
});

test("pages are read to the end, an empty page stops the reading, and too many is refused", async () => {
  const pages = [["a", "b"], ["c"]];
  const starts: number[] = [];
  const all = await collectPages("Xray API (test)", async (start) => {
    starts.push(start);
    return { total: 3, results: pages[starts.length - 1] ?? [] };
  });
  assert.deepEqual(all, ["a", "b", "c"]);
  assert.deepEqual(starts, [0, 2]);

  assert.deepEqual(await collectPages("Xray API (test)", async () => ({ total: 10, results: [] })), []);
  await assert.rejects(collectPages("Xray API (test)", async () => ({ total: 500, results: ["x", "y", "z"] }), 5), /more than 5 answers/);
  assert.deepEqual(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test("the token is taken only when it looks like one, and never repeated in an error", () => {
  const token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl";
  assert.equal(tokenFromAnswer(token), token);
  for (const answer of [{ token }, `Bearer ${token}`, "", null]) {
    assert.throws(
      () => tokenFromAnswer(answer),
      (error: unknown) => error instanceof Error && !error.message.includes(token) && /not a token/.test(error.message),
    );
  }
  assert.equal(graphqlErrorMessage("Xray API (tests)", undefined), null);
  assert.equal(
    graphqlErrorMessage("Xray API (tests)", [{ message: 'Cannot query field "folder" on type "Test".' }]),
    'Xray API (tests) answered with errors: Cannot query field "folder" on type "Test".',
  );
});

// ---- The whole adapter, against an invented Jira and Xray that answer in memory ----

interface Sent {
  method: string;
  url: URL;
  authorization: string | null;
  body: unknown;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const FAKE_TOKEN = "eyJ0eXAiOiJKV1QifQ.eyJmYWtlIjp0cnVlfQ.ZmFrZS1zaWduYXR1cmU";

/** Jira and Xray as an online shop's site would answer: three tests on SHOP-1, two executions, two bugs. */
function fakeSite(sent: Sent[]): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, any>) : null;
    sent.push({ method: init?.method ?? "GET", url, authorization: headers.get("Authorization"), body });

    if (url.origin === "https://xray.cloud.getxray.app") {
      if (url.pathname === "/api/v2/authenticate") return json(FAKE_TOKEN);
      if (url.pathname !== "/api/v2/graphql" || headers.get("Authorization") !== `Bearer ${FAKE_TOKEN}`) return json({ error: "no" }, 401);
      const variables = body!["variables"] as Record<string, any>;
      if (String(body!["query"]).includes("getTestRuns")) {
        const runs = [
          run("10001", "100", "FAILED", { defects: ["10500"] }),
          run("10001", "101", "PASSED"),
          run("10002", "100", "EXECUTING", { steps: [{ defects: ["SHOP-52"] }] }),
        ].filter((testRun) => variables["testIssueIds"].includes(testRun.test?.issueId));
        // One run per page, so the paging is exercised as well.
        return json({ data: { getTestRuns: { total: runs.length, results: runs.slice(variables["start"], variables["start"] + 1) } } });
      }
      const folders: Record<string, string> = { "10001": "/Checkout/Payments", "10002": "/Checkout" };
      return json({
        data: {
          getTests: {
            total: variables["issueIds"].length,
            results: variables["issueIds"].map((issueId: string) => ({ issueId, folder: folders[issueId] ? { path: folders[issueId] } : null })),
          },
        },
      });
    }

    if (url.origin === "https://example.atlassian.net") {
      if (url.pathname === "/rest/api/3/search/jql") {
        assert.equal(url.searchParams.get("jql"), 'issue in linkedIssues("SHOP-1", "is tested by") AND issuetype = "Test" ORDER BY key ASC');
        const issue = (id: string, key: string, summary: string) => ({
          id,
          key,
          fields: { summary, status: { name: "Ready", statusCategory: { key: "new" } }, priority: { name: "High" } },
        });
        return url.searchParams.get("nextPageToken") === "page-2"
          ? json({ isLast: true, issues: [issue("10003", "SHOP-13", "Pay with a gift card")] })
          : json({
              isLast: false,
              nextPageToken: "page-2",
              issues: [issue("10001", "SHOP-11", "Pay by card"), issue("10002", "SHOP-12", "Pay on delivery")],
            });
      }
      if (url.pathname === "/rest/api/3/issue/10500") {
        return json({ key: "SHOP-50", fields: { summary: "Card declined twice", status: { name: "Closed", statusCategory: { key: "done" } } } });
      }
      if (url.pathname === "/rest/api/3/issue/SHOP-52") return json({ errorMessages: ["Issue does not exist"] }, 404);
    }
    throw new Error(`The fake site was asked something it does not know: ${init?.method ?? "GET"} ${url.href}`);
  };
}

test("the adapter reads a story's tests and runs from Jira and Xray, and sends each its own credential", async (t) => {
  const variables = {
    JIRA_BASE_URL: "https://example.atlassian.net",
    JIRA_EMAIL: "tester@example.com",
    JIRA_API_TOKEN: "jira-token-for-tests",
    XRAY_CLIENT_ID: "client-id-for-tests",
    XRAY_CLIENT_SECRET: "client-secret-for-tests",
  };
  const before = Object.fromEntries(Object.keys(variables).map((name) => [name, process.env[name]]));
  const realFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = realFetch;
    for (const [name, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, variables);
  const sent: Sent[] = [];
  globalThis.fetch = fakeSite(sent);

  const adapter = xrayAdapter(SHOP);
  const cases = await adapter.storyCases("SHOP-1");
  assert.deepEqual(cases, [
    { key: "SHOP-11", summary: "Pay by card", status: "Ready", priority: "High", folder: "Checkout / Payments", url: "https://example.atlassian.net/browse/SHOP-11" },
    { key: "SHOP-12", summary: "Pay on delivery", status: "Ready", priority: "High", folder: "Checkout", url: "https://example.atlassian.net/browse/SHOP-12" },
    { key: "SHOP-13", summary: "Pay with a gift card", status: "Ready", priority: "High", folder: null, url: "https://example.atlassian.net/browse/SHOP-13" },
  ]);

  const runs = await adapter.storyRuns("SHOP-1");
  assert.equal(runs.testCases, 3);
  assert.deepEqual(runs.neverRun, ["SHOP-13"]);
  assert.equal(runs.casesExecuted, 2);
  assert.deepEqual(
    runs.cycles.map((cycle) => [cycle.key, cycle.cases, cycle.byResult, cycle.url]),
    [
      ["SHOP-100", 2, [{ name: "EXECUTING", count: 1 }, { name: "FAILED", count: 1 }], "https://example.atlassian.net/browse/SHOP-100"],
      ["SHOP-101", 1, [{ name: "PASSED", count: 1 }], "https://example.atlassian.net/browse/SHOP-101"],
    ],
  );
  assert.deepEqual(runs.outcomes, { FAILED: "fail", PASSED: "pass", EXECUTING: "other" });
  assert.deepEqual(
    runs.bugs.map((bug) => [bug.key, bug.statusCategory]),
    [
      ["SHOP-50", "done"],
      ["SHOP-52", null],
    ],
  );
  assert.deepEqual(runs.retest.map((entry) => [entry.bug, entry.testCaseKey, entry.cycle]), [["SHOP-50", "SHOP-11", "SHOP-100"]]);

  // The Xray token goes to Xray only, the Jira token to Jira only, and the secret only to Xray's sign-in.
  for (const request of sent) {
    if (request.url.origin === "https://example.atlassian.net") assert.match(request.authorization ?? "", /^Basic /);
    else assert.ok(request.url.pathname === "/api/v2/authenticate" || request.authorization === `Bearer ${FAKE_TOKEN}`);
  }
  const signIns = sent.filter((request) => request.url.pathname === "/api/v2/authenticate");
  assert.equal(signIns.length, 1, "one sign-in serves every Xray request of the process");
  assert.deepEqual(signIns[0]!.body, { client_id: "client-id-for-tests", client_secret: "client-secret-for-tests" });
  assert.ok(!sent.some((request) => request.url.origin !== "https://xray.cloud.getxray.app" && JSON.stringify(request.body ?? "").includes("client-secret")));

  // And tool:check, run on the same answers, passes both reads.
  const check = await runToolCheck({ adapter, project: "SHOP", stories: ["SHOP-1"], explain: String });
  assert.deepEqual(
    check.capabilities.map((entry) => [entry.capability, entry.outcome]),
    [
      ["readCases", "passed"],
      ["readRuns", "passed"],
    ],
  );
});

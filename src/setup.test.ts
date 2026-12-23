import test from "node:test";
import assert from "node:assert/strict";
import { explainCheckFailure, jiraTokenFor, setupStatus, siteFromLink, type SetupFacts } from "./setup.js";

const FACTS: SetupFacts = {
  env: {},
  home: "/home/qa/.qa-compass",
  envFile: "/home/qa/.qa-compass/.env",
  envFileExists: false,
  profiles: [],
  brokenProfiles: [],
};

const JIRA = {
  JIRA_BASE_URL: "https://example.atlassian.net",
  JIRA_EMAIL: "qa@example.com",
  JIRA_API_TOKEN: "secret",
  JIRA_ACCOUNT_ID: "abc",
};

test("a fresh machine is not ready, and says which parts are missing without any token", () => {
  const status = setupStatus(FACTS);
  assert.equal(status.ready, false);
  assert.deepEqual(status.jira, { baseUrl: null, email: null, tokenSet: false, accountIdSet: false, complete: false });
  assert.equal(JSON.stringify(setupStatus({ ...FACTS, env: JIRA })).includes("secret"), false);
});

test("ready needs a complete Jira connection and a profile on a site it has credentials for", () => {
  const profile = { key: "PROJ", name: "Project", site: "https://example.atlassian.net", testManagement: "none" as const };
  assert.equal(setupStatus({ ...FACTS, env: JIRA }).ready, false);
  assert.equal(setupStatus({ ...FACTS, env: { ...JIRA, JIRA_ACCOUNT_ID: " " }, profiles: [profile] }).ready, false);
  const ready = setupStatus({ ...FACTS, env: JIRA, profiles: [profile] });
  assert.equal(ready.ready, true);
  assert.equal(ready.defaultProject, "PROJ");
  const elsewhere = setupStatus({ ...FACTS, env: JIRA, profiles: [{ ...profile, site: "https://other.atlassian.net" }] });
  assert.equal(elsewhere.ready, false);
  assert.equal(elsewhere.projects[0]!.siteHasCredentials, false);
});

test("with several profiles the default project is only the one named", () => {
  const profiles = ["AAA", "BBB"].map((key) => ({ key, name: key, site: JIRA.JIRA_BASE_URL, testManagement: "none" as const }));
  assert.equal(setupStatus({ ...FACTS, env: JIRA, profiles }).defaultProject, null);
  assert.equal(setupStatus({ ...FACTS, env: { ...JIRA, JIRA_PROJECT_KEY: "BBB" }, profiles }).defaultProject, "BBB");
});

test("an Xray key is set only when both of its halves are, and neither is ever repeated", () => {
  assert.deepEqual(setupStatus(FACTS).xray, { keySet: false });
  assert.deepEqual(setupStatus({ ...FACTS, env: { XRAY_CLIENT_ID: "id-value" } }).xray, { keySet: false });
  const both = setupStatus({ ...FACTS, env: { XRAY_CLIENT_ID: "id-value", XRAY_CLIENT_SECRET: "secret-value" } });
  assert.deepEqual(both.xray, { keySet: true });
  assert.equal(/id-value|secret-value/.test(JSON.stringify(both)), false);
});

test("production hosts are read as a list", () => {
  assert.deepEqual(setupStatus({ ...FACTS, env: { PRODUCTION_HOSTS: " app.example.com, ,www.example.com" } }).productionHosts, [
    "app.example.com",
    "www.example.com",
  ]);
});

test("any link into a site is cut down to the site, and only https is accepted", () => {
  assert.equal(siteFromLink("https://Example.atlassian.net/jira/software/projects/PROJ/boards/1"), "https://example.atlassian.net");
  assert.equal(siteFromLink("example.atlassian.net"), "https://example.atlassian.net");
  assert.equal(siteFromLink("http://example.atlassian.net"), null);
  assert.equal(siteFromLink("not a url"), null);
});

test("a failed check says what to do, by service and status", () => {
  assert.match(explainCheckFailure("jira", 401, "Jira API (myself) returned 401"), /email and API token/);
  assert.match(explainCheckFailure("jira", 403, "returned 403: An admin blocked your API token access"), /admin blocks/);
  assert.match(explainCheckFailure("jira", null, "fetch failed: getaddrinfo ENOTFOUND x.atlassian.net"), /could not be found/);
  assert.match(explainCheckFailure("jira", null, "fetch failed (SELF_SIGNED_CERT_IN_CHAIN)"), /NODE_EXTRA_CA_CERTS/);
  assert.match(explainCheckFailure("jira", null, "fetch failed (ECONNREFUSED)"), /refused or cut/);
  assert.match(explainCheckFailure("qmetry", 404, "returned 404: QMetry ... is not enabled for this Space"), /not enabled/);
  assert.match(explainCheckFailure("qmetry", 401, "returned 401"), /region/);
  assert.match(explainCheckFailure("xray", 401, "Xray API (authenticate) returned 401"), /XRAY_CLIENT_ID.*Apps → Xray → API Keys/);
  assert.match(explainCheckFailure("xray", 429, "Xray API (tests) returned 429"), /^Xray is limiting requests/);
  assert.match(explainCheckFailure("figma", 403, "returned 403"), /File content: Read/);
  assert.match(explainCheckFailure("figma", 503, "returned 503"), /error of its own/);
});

test("a saved Jira token is sent to the site it was saved with, and to no other", () => {
  const saved = { site: "https://example.atlassian.net", token: "saved-token" };
  assert.equal(jiraTokenFor("https://example.atlassian.net", "", saved), "saved-token");
  // The same site written another way is still that site.
  assert.equal(jiraTokenFor("https://example.atlassian.net", "", { ...saved, site: "https://Example.atlassian.net/" }), "saved-token");
  // A typo or a look-alike gets nothing: the token has to be pasted for it.
  assert.equal(jiraTokenFor("https://examp1e.atlassian.net", "", saved), null);
  assert.equal(jiraTokenFor("https://example.atlassian.net.evil.example", "", saved), null);
  assert.equal(jiraTokenFor("https://other.atlassian.net", "pasted-token", saved), "pasted-token");
  assert.equal(jiraTokenFor("https://example.atlassian.net", "", {}), null);
});

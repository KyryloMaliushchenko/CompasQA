import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compassPaths } from "./home.js";
import { fileURLToPath } from "node:url";
import { findSitePrefix, resolveSiteVariable } from "./config.js";
import {
  describeProject,
  loadProject,
  PROJECTS_DIR,
  ProjectNotConfiguredError,
  projectKeyOf,
  qmetryTestCaseUrl,
  validateProjectProfile,
  type ProjectProfile,
} from "./projects.js";

// A profile with made-up ids. The real ones are what project:init writes into a user's QA Compass
// folder, and a unit test that read those would pass or fail depending on whose machine it ran on.
const DEMO_FILE = fileURLToPath(new URL("./testdata/DEMO.json", import.meta.url));
const readDemo = () => JSON.parse(fs.readFileSync(DEMO_FILE, "utf8")) as Record<string, any>;
const DEMO = readDemo() as ProjectProfile;

test("the test profile is valid", () => {
  assert.deepEqual(validateProjectProfile(readDemo(), "DEMO"), []);
});

test("profiles are read from the user's QA Compass folder, never from the installed tool", () => {
  assert.equal(PROJECTS_DIR, compassPaths().projects);
});

test("the project comes from any ticket or test case key", () => {
  assert.equal(projectKeyOf("QA2-5008"), "QA2");
  assert.equal(projectKeyOf("QA2-TC-5002"), "QA2");
  assert.equal(projectKeyOf("atlas"), "ATLAS");
  assert.throws(() => projectKeyOf("5008"));
});

test("a project says whether it keeps QA sub-tasks, so a missing one is a gap only there", () => {
  assert.equal(describeProject(DEMO).qaSubtaskConvention, true);
  assert.equal(describeProject({ ...DEMO, qaSubtasks: null }).qaSubtaskConvention, false);
});

test("a project without a profile is refused with the command that creates one", () => {
  assert.throws(
    () => loadProject("NOPROFILE-1"),
    (error: unknown) => error instanceof ProjectNotConfiguredError && /qa-compass project:init NOPROFILE/.test(error.message),
  );
});

test("profile typos and malformed ids are reported, not ignored", () => {
  const profile = readDemo();
  const broken = {
    ...profile,
    qmtery: {},
    site: "example.atlassian.net",
    jira: { fields: { ...profile["jira"].fields, acceptanceCriteria: "10100" } },
    qmetry: { ...profile["qmetry"], priorities: { Critical: 1 }, fields: { type: { id: "1001", values: {} } } },
  };
  const problems = validateProjectProfile(broken, "DEMO").join("\n");
  for (const expected of ["profile.qmtery is not a known setting", "site must be a URL", "acceptanceCriteria must be", "qmetry.priorities.Critical", "qmetry.fields.type.id"]) {
    assert.match(problems, new RegExp(expected.replace(/\./g, "\\.")), expected);
  }
  assert.match(validateProjectProfile(profile, "OTHER").join("\n"), /file is named OTHER\.json/);
});

test("a created test case starts in a review status, never Done", () => {
  const profile = readDemo();

  // The status itself: a case this tool wrote has been reviewed by nobody when it appears.
  assert.equal(profile["qmetry"].defaultCaseStatus, "Pending Review");

  const withStatus = (defaultCaseStatus: unknown) => ({
    ...profile,
    qmetry: { ...profile["qmetry"], defaultCaseStatus },
  });

  // Absent and null are both "leave it at QMetry's own default" — profiles written before this
  // existed stay valid, and a project may genuinely not want a status set.
  const { defaultCaseStatus: _omitted, ...withoutStatus } = profile["qmetry"] as Record<string, unknown>;
  assert.deepEqual(validateProjectProfile({ ...profile, qmetry: withoutStatus }, "DEMO"), []);
  assert.deepEqual(validateProjectProfile(withStatus(null), "DEMO"), []);
  assert.deepEqual(validateProjectProfile(withStatus("Done"), "DEMO"), []);

  for (const bad of ["", "   ", 12345, false]) {
    assert.match(
      validateProjectProfile(withStatus(bad), "DEMO").join("\n"),
      /qmetry\.defaultCaseStatus must be a status name/,
      JSON.stringify(bad),
    );
  }
});

test("a site's credentials are found by its URL, the plain set first", () => {
  const env = {
    JIRA_BASE_URL: "https://first.atlassian.net",
    SECOND_JIRA_BASE_URL: "https://second.atlassian.net/",
    OTHER: "https://second.atlassian.net",
  };
  assert.equal(findSitePrefix(env, "https://FIRST.atlassian.net/"), "");
  assert.equal(findSitePrefix(env, "https://second.atlassian.net"), "SECOND_");
  assert.equal(findSitePrefix(env, "https://elsewhere.atlassian.net"), null);
  assert.equal(findSitePrefix({ ...env, FIRST_JIRA_BASE_URL: "https://first.atlassian.net" }, "https://first.atlassian.net"), "");
});

test("a site's own variable wins, the shared plain one fills the rest", () => {
  const env = { FIRST_JIRA_BASE_URL: "https://first.atlassian.net", JIRA_EMAIL: "me@x", SECOND_JIRA_EMAIL: "other@x", JIRA_API_TOKEN: " t " };
  assert.deepEqual(resolveSiteVariable(env, "SECOND_", "JIRA_EMAIL"), { value: "other@x", from: "SECOND_JIRA_EMAIL" });
  assert.deepEqual(resolveSiteVariable(env, "FIRST_", "JIRA_EMAIL"), { value: "me@x", from: "JIRA_EMAIL" });
  assert.deepEqual(resolveSiteVariable(env, "FIRST_", "JIRA_API_TOKEN"), { value: "t", from: "JIRA_API_TOKEN" });
  assert.equal(resolveSiteVariable(env, "FIRST_", "QMETRY_API_KEY"), null);
});

test("test case links keep the format the team already uses", () => {
  assert.equal(
    qmetryTestCaseUrl(DEMO, "abc", 1),
    "https://example.atlassian.net/jira/apps/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002" +
      "/TestCaseDetail/abc/1?projectId=10000&projectKey=DEMO",
  );
});

test("a profile written before `sprint` existed is still valid, but a typo in it is not", () => {
  // Adding a required field id would make everyone edit every project profile they keep before
  // their commands ran again — which is what pulling the change would otherwise cost them.
  const profile = readDemo();
  delete profile["jira"].fields.sprint;
  assert.deepEqual(validateProjectProfile(profile, "DEMO"), []);

  profile["jira"].fields.sprint = null;
  assert.deepEqual(validateProjectProfile(profile, "DEMO"), []);

  // Absent is fine; present and wrong is still an error, or a typo would be ignored silently.
  profile["jira"].fields.sprint = "10007";
  assert.deepEqual(validateProjectProfile(profile, "DEMO"), [
    'jira.fields.sprint must be a "customfield_<number>" id or null (got "10007")',
  ]);
});

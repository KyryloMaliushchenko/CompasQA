import test from "node:test";
import assert from "node:assert/strict";
import { mapPriorities, mapQMetryFields, parseQMetryAppLink, pickJiraFields } from "./projectDiscovery.js";

test("of several same-named Jira fields, the one the project fills wins", () => {
  const fields = [
    { id: "customfield_1", name: "Acceptance Criteria" },
    { id: "customfield_2", name: "acceptance criteria " },
    { id: "customfield_3", name: "Release Notes" },
    { id: "summary", name: "Summary" },
  ];
  const { value, notes } = pickJiraFields(fields, new Map([["customfield_2", 7], ["customfield_3", 0]]));
  assert.deepEqual(value, {
    acceptanceCriteria: "customfield_2",
    releaseNotes: "customfield_3",
    mvpPriority: null,
    sprint: null,
  });
  const all = notes.join("\n");
  assert.match(all, /2 fields share the name; chose customfield_2/);
  assert.match(all, /customfield_3 \("Release Notes"\) exists but is empty/);
  assert.match(all, /mvpPriority: no custom field/);
});

test("QMetry fields map by name with every option, and missing options are reported", () => {
  const { value, notes } = mapQMetryFields([
    { id: "qcf_1", name: "Type", options: [{ id: 11, value: "Functional" }, { id: 12, value: "Smoke" }] },
    { id: "qcf_2", name: "Regression", options: [{ id: 21, value: "Yes" }, { id: 22, value: "No" }] },
    { id: "qcf_3", name: "Testing Level", options: [] },
  ]);
  assert.deepEqual(value.type, { id: "qcf_1", values: { Functional: 11, Smoke: 12 } });
  assert.deepEqual(value.regressionTestCase, { id: "qcf_2", values: { Yes: 21, No: 22 } });
  assert.equal(value.testingLevel, null);
  assert.equal(value.automated, null);
  const all = notes.join("\n");
  assert.match(all, /type \("Type"\): no option "Regression"/);
  assert.doesNotMatch(all, /regressionTestCase \(/); // "Yes"/"No" satisfy YES/NO
});

test("priorities map exactly first, then by a reported alias", () => {
  const { value, notes } = mapPriorities([
    { id: 1, name: "Critical" },
    { id: 2, name: "High" },
    { id: 3, name: "Medium" },
  ]);
  assert.deepEqual(value, { Blocker: 1, High: 2, Medium: 3 });
  assert.match(notes.join("\n"), /Blocker ← "Critical"/);
  assert.match(notes.join("\n"), /priority Low: no matching priority/);
});

test("a QMetry link gives the app path and the project id", () => {
  const link =
    "https://example.atlassian.net/jira/apps/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002" +
    "/Manage/TestCase?folderId=12345&projectId=10000&projectKey=PROJ";
  assert.deepEqual(parseQMetryAppLink(link), {
    appPath: "/jira/apps/00000000-0000-0000-0000-000000000001/00000000-0000-0000-0000-000000000002",
    projectId: 10000,
  });
  assert.deepEqual(parseQMetryAppLink("https://example.atlassian.net/browse/PROJ-1"), { appPath: null, projectId: null });
});

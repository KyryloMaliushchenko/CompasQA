import { strict as assert } from "node:assert";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { automationStates, readApproved, refusal, writeApproved } from "./automationApproval.js";
import { validateProjectProfile } from "./projects.js";

const approved = { "PROJ-TC-2": { by: "owner", at: "2026-12-07T10:00:00.000Z" } };

test("a case in progress is proposed until the owner approves it; automated wins over both", () => {
  assert.deepEqual(automationStates(["PROJ-TC-1", "PROJ-TC-2"], ["PROJ-TC-3"], approved), {
    "PROJ-TC-1": "proposed",
    "PROJ-TC-2": "approved",
    "PROJ-TC-3": "automated",
  });
});

test("anyone may propose and withdraw; only the owner approves or declines", () => {
  assert.equal(refusal("propose", null, false), null);
  assert.equal(refusal("withdraw", "proposed", false), null);
  assert.equal(refusal("approve", "proposed", false), "only the suite's owner decides");
  assert.equal(refusal("decline", "proposed", false), "only the suite's owner decides");
  assert.equal(refusal("approve", "proposed", true), null);
  assert.equal(refusal("decline", "approved", true), null);
});

test("an approved case can be withdrawn only by the owner, and an automated one by nobody", () => {
  assert.equal(refusal("withdraw", "approved", false), "the owner has approved it");
  assert.equal(refusal("withdraw", "approved", true), null);
  for (const action of ["propose", "withdraw", "approve", "decline", "mark-automated"] as const) {
    assert.equal(refusal(action, "automated", true), "it is already automated");
  }
});

test("only the owner marks a case automated, and only one they approved", () => {
  assert.equal(refusal("mark-automated", "approved", true), null);
  assert.equal(refusal("mark-automated", "approved", false), "only the suite's owner decides");
  assert.equal(refusal("mark-automated", "proposed", true), "it has not been approved");
  assert.equal(refusal("mark-automated", null, true), "it has not been proposed");
});

test("nothing is approved twice, proposed twice or withdrawn when it was never proposed", () => {
  assert.equal(refusal("approve", "approved", true), "it is already approved");
  assert.equal(refusal("approve", null, true), "it has not been proposed");
  assert.equal(refusal("propose", "proposed", false), "it is already proposed");
  assert.equal(refusal("withdraw", null, false), "it has not been proposed");
});

test("the approvals file round-trips, sorted by key, and ignores malformed entries", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "approved-")), "approved.json");
  assert.deepEqual(readApproved(file), {});
  writeApproved({ "PROJ-TC-10": approved["PROJ-TC-2"]!, "PROJ-TC-9": approved["PROJ-TC-2"]! }, file);
  assert.deepEqual(Object.keys(readApproved(file)), ["PROJ-TC-9", "PROJ-TC-10"]);
  fs.writeFileSync(file, JSON.stringify({ approved: { "PROJ-TC-1": { by: 1 }, "PROJ-TC-2": approved["PROJ-TC-2"] } }));
  assert.deepEqual(Object.keys(readApproved(file)), ["PROJ-TC-2"]);
});

const profile = (automation: unknown, values: Record<string, number> = { "In progress": 1, Automated: 2, "No automation": 3 }) => ({
  version: 1,
  key: "PROJ",
  name: "Shop",
  site: "https://example.atlassian.net",
  jira: { fields: { acceptanceCriteria: null, releaseNotes: null, mvpPriority: null, sprint: null } },
  qmetry: {
    projectId: 1,
    appPath: "x",
    priority: {},
    initialStatus: null,
    fields: { type: null, automated: { id: "qcf_1", values }, testingLevel: null, regressionTestCase: null },
  },
  confluenceSpaces: [],
  api: null,
  automation,
});

test("an automation block needs an owner, a name and the three field values it moves cases through", () => {
  const problems = (value: unknown, values?: Record<string, number>) =>
    validateProjectProfile(profile(value, values), "PROJ").filter((problem) => problem.startsWith("automation"));
  assert.deepEqual(problems({ owner: "712020:abc", ownerName: "Ana" }), []);
  assert.deepEqual(problems(null), []);
  assert.deepEqual(problems({ owner: "", ownerName: "Ana" }), ["automation.owner must be a non-empty string"]);
  assert.deepEqual(problems({ owner: "x", ownerName: "y" }, { Automated: 2 }), [
    'automation needs qmetry.fields.automated.values["In progress"]',
    'automation needs qmetry.fields.automated.values["No automation"]',
  ]);
});

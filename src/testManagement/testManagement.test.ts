import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { describeProject, type ProjectProfile } from "../projects.js";
import { NotSupportedError, testManagementFor, testManagementInfo } from "./index.js";

const DEMO = JSON.parse(fs.readFileSync(fileURLToPath(new URL("../testdata/DEMO.json", import.meta.url)), "utf8")) as ProjectProfile;
const WITHOUT = { ...DEMO, qmetry: null } satisfies ProjectProfile;

test("a profile with a qmetry block uses QMetry, and one without uses no tool", () => {
  assert.equal(testManagementInfo(DEMO).kind, "qmetry");
  assert.equal(testManagementInfo(WITHOUT).kind, "none");
  assert.equal(testManagementFor(DEMO).info.kind, "qmetry");
  assert.equal(testManagementFor(WITHOUT).info.kind, "none");
});

test("no tool can do nothing, and says so rather than answering with an empty list", async () => {
  const none = testManagementFor(WITHOUT);
  assert.ok(Object.values(none.info.can).every((can) => can === false));
  await assert.rejects(none.storyCases("DEMO-1"), NotSupportedError);
  await assert.rejects(none.storyRuns("DEMO-1"), /no test management tool/);
});

test("a project's description carries its tool and what can be done with it", () => {
  assert.deepEqual(describeProject(DEMO).testManagement.can, {
    readCases: true,
    createCases: true,
    readRuns: true,
    createCycles: true,
    reportRuns: true,
    automationFlow: true,
  });
  assert.equal(describeProject(WITHOUT).testManagement.label, "no test management tool");
});

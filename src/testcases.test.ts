import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSummary, parseIdList, toQMetryInput, validateAnalysisFile, type AnalysisFile } from "./testcases.js";
import { validateCreateQMetryTestCaseInput } from "./skills/qmetry.js";
import fs from "node:fs";
import { requireQMetry, type ProjectProfile, type QMetryProjectConfig } from "./projects.js";

// The made-up profile the unit tests share (see projects.test.ts).
const demo = requireQMetry(
  JSON.parse(fs.readFileSync(new URL("./testdata/DEMO.json", import.meta.url), "utf8")) as ProjectProfile,
);

const file: AnalysisFile = {
  version: 1,
  ticket: "PROJ-5008",
  kind: "short",
  testCases: [
    {
      id: 1,
      title: "Creation event appears in History",
      type: "Smoke",
      priority: "High",
      preconditions: "",
      steps: [{ action: "Add a variant", expected: "Added" }, { action: "Open History", testData: "P1", expected: "Event listed" }],
      tracesTo: "AC1",
      regression: false,
      automation: "No automation",
    },
  ],
};

test("a valid analysis file has no problems", () => {
  assert.deepEqual(validateAnalysisFile(file), []);
});

test("every problem is reported, not just the first", () => {
  const broken = {
    version: 1,
    ticket: "PROJ-5008",
    kind: "short",
    testCases: [
      { id: 1, title: "…", type: "Positive", priority: "Critical", preconditions: "", tracesTo: "AC1", regression: "yes", automation: "Maybe", steps: [{ action: "Open", expected: "" }] },
      { id: 1, title: "Twin", type: "Positive", priority: "Low", preconditions: "", tracesTo: "AC1", regression: true, automation: "No automation", steps: [] },
    ],
  };
  const problems = validateAnalysisFile(broken).join("\n");
  for (const expected of ["title is empty", "priority must be one of", "regression must be true or false", "automation must be one of", "step 1 expected", "used twice", "has no steps"]) {
    assert.match(problems, new RegExp(expected), expected);
  }
});

test("PROJ mapping sends exactly the ids it sent before profiles existed", () => {
  const input = toQMetryInput(file, file.testCases[0]!, { qmetry: demo, folderId: 7 });
  assert.equal(input.projectId, 10000);
  assert.equal(input.priority, 102); // High
  assert.deepEqual(input.customFields, [
    { id: "qcf_1001", value: 203 }, // Type: Functional
    { id: "qcf_1001", value: 201 }, // Type: Smoke
    { id: "qcf_1002", value: 213 }, // Automated: No automation
    { id: "qcf_1003", value: 221 }, // Testing Level: QA
    { id: "qcf_1004", value: 232 }, // Regression Test Case: NO (the row's decision)
  ]);
  assert.deepEqual(input.linkToIssues, ["PROJ-5008"]);
  assert.equal(input.folderId, 7);
  assert.equal("precondition" in input, false);
  assert.deepEqual(input.steps[1], { stepDetails: "Open History", testData: "P1", expectedResult: "Event listed" });
  assert.deepEqual(validateCreateQMetryTestCaseInput(input, demo), []);
});

test("a project without a field or priority leaves it unset instead of borrowing PROJ's", () => {
  const sparse: QMetryProjectConfig = {
    projectId: 10679,
    appPath: null,
    priorities: { Low: 5 },
    fields: { regressionTestCase: { id: "qcf_9", values: { Yes: 91, No: 92 } } },
  };
  const input = toQMetryInput(file, file.testCases[0]!, { qmetry: sparse });
  assert.equal(input.projectId, 10679);
  assert.equal("priority" in input, false);
  assert.deepEqual(input.customFields, [{ id: "qcf_9", value: 92 }]); // "NO" matches "No"
  assert.deepEqual(validateCreateQMetryTestCaseInput(input, sparse), []);
});

test("the create gate refuses an unlinked case, a step without an expected result, and foreign ids", () => {
  const input = toQMetryInput(file, file.testCases[0]!, { qmetry: demo });
  const problems = validateCreateQMetryTestCaseInput(
    {
      ...input,
      projectId: 10679,
      priority: 1,
      linkToIssues: [],
      steps: [{ stepDetails: "Open", expectedResult: "  " }],
      customFields: [{ id: "qcf_1001", value: 231 }, { id: "qcf_1", value: 1 }],
    },
    demo,
  ).join("\n");
  assert.match(problems, /linkToIssues is empty/);
  assert.match(problems, /expectedResult is empty/);
  assert.match(problems, /not this project's QMetry project/);
  assert.match(problems, /priority 1 is not one of the project's priority ids/);
  assert.match(problems, /231 is not an option of type/);
  assert.match(problems, /"qcf_1", which is not a field/);
});

test("duplicate detection ignores case, punctuation and spacing", () => {
  assert.equal(normalizeSummary("Verify  Variant-Price display!"), normalizeSummary("verify variant price display"));
});

test("row lists are parsed strictly", () => {
  assert.deepEqual(parseIdList("3, 7", "--skip"), [3, 7]);
  assert.throws(() => parseIdList("3,x", "--skip"));
});

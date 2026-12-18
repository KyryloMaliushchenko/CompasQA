import test from "node:test";
import assert from "node:assert/strict";
import { checkAnalysisSections } from "./analysisSections.js";

const SHORT = [
  "Testability",
  "Gaps & Open Questions for BA",
  "Suggested Test Cases",
  "Run Checklist — checks that are not test cases",
];

test("a short analysis with the four sections passes", () => {
  assert.deepEqual(checkAnalysisSections("short", SHORT), []);
});

test("Testability may be left out when there is nothing to flag", () => {
  assert.deepEqual(checkAnalysisSections("short", SHORT.slice(1)), []);
});

test("a section that belongs to the deep review is refused in a short one", () => {
  const problems = checkAnalysisSections("short", [...SHORT, "Negative Scenarios"]);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /"Negative Scenarios" is not a section of a short analysis/);
  assert.match(problems[0]!, /Gaps & Open Questions for BA/);
});

// The regression this whole module exists for: PROJ-5011 was saved as "short" with every
// section of the deep format in it.
test("the deep format saved as short is refused section by section", () => {
  const problems = checkAnalysisSections("short", [
    "Blockers to test design",
    "Testability / Data-Completeness Check",
    "Related Tickets Analyzed",
    "Functional Requirements",
    "Contradictions & Open Questions",
    "Negative Scenarios",
    "Boundary / Edge Cases",
    "Roles and Permissions",
    "API Considerations",
    "Integration Considerations",
    "Non-Functional Considerations",
    "Suggested Test Cases for QMetry",
    "Run Checklist",
    "Recommendations for BA / PM",
  ]);
  assert.equal(problems.filter((problem) => /is not a section/.test(problem)).length, 11);
  assert.ok(problems.some((problem) => /"Gaps & Open Questions for BA" is missing/.test(problem)));
});

test("API Considerations is refused in a deep review too", () => {
  const problems = checkAnalysisSections("deep", [
    "Gaps & Open Questions for BA",
    "API Considerations",
    "Suggested Test Cases",
    "Run Checklist",
  ]);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /"API Considerations" is not a section of a deep analysis/);
});

test("the gaps section is required even when nothing was found", () => {
  const problems = checkAnalysisSections("short", ["Suggested Test Cases", "Run Checklist"]);
  assert.deepEqual(problems, [
    '"Gaps & Open Questions for BA" is missing — a short analysis always prints it, even when the answer is one line',
  ]);
});

// A title the QA pipeline UI cannot count findings in is as good as no section for it.
test("a gaps title that drops \"Open Questions\" is refused with the reason", () => {
  const problems = checkAnalysisSections("short", ["Gaps in the requirements", "Suggested Test Cases", "Run Checklist"]);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /must also say "Gaps & Open Questions for BA"/);
  assert.match(problems[0]!, /analysisStatus/);
});

test("sections printed out of order are reported with the expected order", () => {
  const problems = checkAnalysisSections("short", [
    "Suggested Test Cases",
    "Gaps & Open Questions for BA",
    "Run Checklist",
  ]);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /Gaps & Open Questions for BA → Suggested Test Cases → Run Checklist/);
});

test("one section printed twice is reported once", () => {
  const problems = checkAnalysisSections("questions", [
    "Gaps & Open Questions for BA",
    "Gaps & Open Questions still open",
  ]);
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /appears twice/);
});

test("the questions-only review has no test case table", () => {
  assert.deepEqual(checkAnalysisSections("questions", ["Gaps & Open Questions for BA"]), []);
  assert.equal(checkAnalysisSections("questions", ["Gaps & Open Questions for BA", "Suggested Test Cases"]).length, 1);
});

test("a deep review keeps its descriptive sections, in their order", () => {
  assert.deepEqual(
    checkAnalysisSections("deep", [
      "Testability / Data-Completeness Check",
      "Related Tickets Analyzed",
      "Functional Requirements",
      "Gaps & Open Questions for BA",
      "Negative Scenarios",
      "Boundary / Edge Cases",
      "Roles and Permissions",
      "Integration Considerations",
      "Non-Functional Considerations",
      "Suggested Test Cases for QMetry",
      "Run Checklist",
    ]),
    [],
  );
});

test("an epic review is three sections and no test cases", () => {
  assert.deepEqual(
    checkAnalysisSections("epic", [
      "Stories Reviewed",
      "Contradictions Between Stories",
      "Per-Story Open Questions",
    ]),
    [],
  );
  assert.equal(
    checkAnalysisSections("epic", ["Stories Reviewed", "Contradictions Between Stories", "Recommendations for BA / PM"])
      .length,
    1,
  );
});

// Bold headings are written by hand often enough that they must not fail the check.
test("a bold heading is the same section", () => {
  assert.deepEqual(checkAnalysisSections("questions", ["**Gaps & Open Questions for BA**"]), []);
});

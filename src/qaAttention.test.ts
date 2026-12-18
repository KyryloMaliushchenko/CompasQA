import test from "node:test";
import assert from "node:assert/strict";
import { attentionFor, attentionItems, attentionText, type StoryFacts } from "./qaAttention.js";
import type { RequirementChange } from "./requirementChanges.js";

const story = (key: string, subtasks: { role: "design" | "execute"; category: string | null }[]) => ({
  key,
  summary: `Story ${key}`,
  status: "In Progress",
  statusCategory: "indeterminate" as string | null,
  qaSubtasks: subtasks.map((subtask, index) => ({
    key: `${key}-sub${index}`,
    role: subtask.role,
    status: "In Progress",
    statusCategory: subtask.category,
  })),
});

const analysed = (over: Partial<{ openQuestions: number | null; suggestedTestCases: number | null }> = {}) => ({
  key: "PROJ-1",
  saved: true as const,
  savedAt: "2026-11-01T10:00:00.000Z",
  report: null,
  kind: null,
  openQuestions: 0,
  suggestedTestCases: 12,
  ...over,
});

const change = (over: Partial<RequirementChange> = {}): RequirementChange => ({
  field: "acceptanceCriteria",
  edits: 1,
  lastEditedAt: "2026-11-03T08:00:00.000Z",
  lastEditedBy: "Someone",
  before: "a",
  after: "b",
  formattingOnly: false,
  ...over,
});

const facts = (over: Partial<StoryFacts> = {}): StoryFacts => ({
  story: story("PROJ-1", [{ role: "design", category: "indeterminate" }]),
  analysis: analysed(),
  testCases: { total: 8 },
  changes: null,
  ...over,
});

test("a story being worked on normally raises nothing", () => {
  assert.deepEqual(attentionFor(facts()), []);
});

test("no test cases is not a finding while the test cases are being written", () => {
  // Design in progress, nothing linked yet: that is the work, not a gap.
  const items = attentionFor(facts({ testCases: { total: 0 }, analysis: { key: "PROJ-1", saved: false } }));
  assert.deepEqual(items, []);
});

test("executing with nothing linked is a finding", () => {
  const items = attentionFor(
    facts({ story: story("PROJ-1", [{ role: "execute", category: "indeterminate" }]), testCases: { total: 0 } }),
  );
  assert.deepEqual(items.map((item) => item.kind), ["executing-without-cases"]);
  assert.match(items[0]!.fact, /no test case is linked/);
});

test("executing without a saved analysis is a finding, and the suggested-cases one does not double up", () => {
  const items = attentionFor(
    facts({
      story: story("PROJ-1", [{ role: "execute", category: "indeterminate" }]),
      analysis: { key: "PROJ-1", saved: false },
      testCases: { total: 0 },
    }),
  );
  assert.deepEqual(items.map((item) => item.kind), ["executing-without-cases", "not-analysed"]);
});

test("an analysis whose suggested cases never reached QMetry is a finding", () => {
  const items = attentionFor(facts({ testCases: { total: 0 }, analysis: analysed({ suggestedTestCases: 14 }) }));
  assert.deepEqual(items.map((item) => item.kind), ["cases-not-created"]);
  assert.match(items[0]!.fact, /suggests 14 test cases/);
});

test("a project that keeps no cases in QMetry is never asked about them", () => {
  const items = attentionFor(
    facts({ story: story("PROJ-1", [{ role: "execute", category: "indeterminate" }]), testCases: null }),
  );
  assert.deepEqual(items, []);
});

test("requirements edited after the analysis are reported, with the fields and the count", () => {
  const items = attentionFor(
    facts({ changes: [change({ edits: 2 }), change({ field: "description", edits: 1 })] }),
  );
  assert.deepEqual(items.map((item) => item.kind), ["requirements-changed"]);
  assert.equal(items[0]!.fact, "Acceptance Criteria and Description edited 3 times since the analysis was saved");
});

test("a recolour is not a changed requirement", () => {
  assert.deepEqual(attentionFor(facts({ changes: [change({ formattingOnly: true })] })), []);
});

test("open questions are reported whatever else is true of the story", () => {
  const items = attentionFor(facts({ analysis: analysed({ openQuestions: 3 }) }));
  assert.deepEqual(items.map((item) => item.kind), ["open-questions"]);
  assert.equal(items[0]!.fact, "3 open questions in the analysis");
});

test("the list is ordered by what costs most to miss, then by key", () => {
  const items = attentionItems([
    facts({ story: story("PROJ-9", [{ role: "design", category: "indeterminate" }]), analysis: analysed({ openQuestions: 1 }) }),
    facts({ story: story("PROJ-2", [{ role: "execute", category: "indeterminate" }]), testCases: { total: 0 } }),
    facts({ story: story("PROJ-5", [{ role: "design", category: "indeterminate" }]), changes: [change()] }),
  ]);
  assert.deepEqual(
    items.map((item) => [item.key, item.kind]),
    [
      ["PROJ-5", "requirements-changed"],
      ["PROJ-2", "executing-without-cases"],
      ["PROJ-9", "open-questions"],
    ],
  );
});

test("a story's findings stay together, and the story is placed by its worst one", () => {
  const items = attentionItems([
    // Two findings, the worse of them second in the list of checks.
    facts({ story: story("PROJ-7", [{ role: "design", category: "indeterminate" }]), changes: [change()], analysis: analysed({ openQuestions: 2 }) }),
    facts({ story: story("PROJ-3", [{ role: "execute", category: "indeterminate" }]), testCases: { total: 0 } }),
  ]);
  assert.deepEqual(
    items.map((item) => [item.key, item.kind]),
    [
      ["PROJ-7", "requirements-changed"],
      ["PROJ-7", "open-questions"],
      ["PROJ-3", "executing-without-cases"],
    ],
  );
});

test("nothing waiting says so rather than printing an empty list", () => {
  assert.equal(attentionText([], "PROJ"), "Nothing is waiting on you in PROJ.");
});

test("the text form counts the things and the stories they are spread over", () => {
  const items = attentionItems([
    facts({ story: story("PROJ-2", [{ role: "execute", category: "indeterminate" }]), testCases: { total: 0 }, analysis: analysed({ openQuestions: 2 }) }),
  ]);
  const text = attentionText(items, "PROJ");
  assert.match(text, /^2 things waiting on you in PROJ, across 1 story:/);
  assert.match(text, /PROJ-2 {2}Execution is in progress/);
});

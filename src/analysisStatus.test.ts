import test from "node:test";
import assert from "node:assert/strict";
import { readOpenQuestions, summariseAnalysis } from "./analysisStatus.js";

const report = `## Testability

- [warn] **AC field is empty.**

## Gaps & Open Questions for BA

- **Status vocabulary** — the description says "archived", AC2 says "outdated", and the
  comment of 3 Oct says "removed"
- **Undo window** — AC4 allows undo, nothing says for how long
  - asked in the comments, no answer yet

## Negative Scenarios

- Delete a page that is already deleted
`;

test("counts the open questions, not their wrapped lines or sub-bullets", () => {
  assert.equal(summariseAnalysis(report, null).openQuestions, 2);
});

test("a section that found nothing counts as zero, not as unknown", () => {
  const none = "## Gaps & Open Questions for BA\n\nNone found after a careful review.\n\n## Suggested Test Cases\n\n- x\n";
  assert.equal(summariseAnalysis(none, null).openQuestions, 0);
});

// Reports saved before the format was cut are still in the folder and still have to count.
test("the older section title is still counted", () => {
  const old = "## Contradictions & Open Questions\n\n- **Undo window** — AC4 says nothing\n";
  assert.equal(summariseAnalysis(old, null).openQuestions, 1);
});

test("a report without the section says it does not know", () => {
  assert.equal(summariseAnalysis("## Negative Scenarios\n\n- x\n", null).openQuestions, null);
});

test("kind and suggested test cases come from testcases.json", () => {
  const summary = summariseAnalysis(report, { version: 1, ticket: "PROJ-1", kind: "deep", testCases: [{}, {}, {}] });
  assert.equal(summary.kind, "deep");
  assert.equal(summary.suggestedTestCases, 3);
});

test("a missing or malformed testcases.json gives unknowns, not zeros", () => {
  for (const file of [null, "oops", { kind: "novel", testCases: "many" }]) {
    const summary = summariseAnalysis(report, file);
    assert.equal(summary.kind, null);
    assert.equal(summary.suggestedTestCases, null);
  }
});

test("the questions themselves are read, numbered from one, with their bold lead-in", () => {
  const questions = readOpenQuestions(report)!;
  assert.deepEqual(
    questions.map((question) => [question.id, question.title]),
    [
      [1, "Status vocabulary"],
      [2, "Undo window"],
    ],
  );
});

test("a wrapped line is joined into the sentence, a sub-bullet keeps its own line", () => {
  const [first, second] = readOpenQuestions(report)!;
  assert.equal(
    first!.text,
    '**Status vocabulary** — the description says "archived", AC2 says "outdated", and the comment of 3 Oct says "removed"',
  );
  assert.equal(
    second!.text,
    "**Undo window** — AC4 allows undo, nothing says for how long\n- asked in the comments, no answer yet",
  );
});

test("a finding without a bold lead-in has no title, only text", () => {
  const plain = readOpenQuestions("## Open Questions\n\n- nobody said what happens on a retry\n")!;
  assert.equal(plain[0]!.title, null);
  assert.equal(plain[0]!.text, "nobody said what happens on a retry");
});

// The UI offers "post these questions" only when there are questions; a report that has the
// section and found nothing is not the same as one that never asked.
test("no section reads as null, an empty section as no questions", () => {
  assert.equal(readOpenQuestions("## Negative Scenarios\n\n- x\n"), null);
  assert.deepEqual(readOpenQuestions("## Gaps & Open Questions for BA\n\nNone found.\n"), []);
});

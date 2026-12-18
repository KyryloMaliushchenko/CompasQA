import test from "node:test";
import assert from "node:assert/strict";
import { adfToText } from "./adf.js";
import { alreadyAsked, buildQuestionsComment, selectQuestions } from "./openQuestionsComment.js";
import type { OpenQuestion } from "./analysisStatus.js";

const questions: OpenQuestion[] = [
  { id: 1, title: "Status vocabulary", text: '**Status vocabulary** — "archived" or "outdated"?' },
  { id: 2, title: "Undo window", text: "**Undo window** — AC4 allows undo, nothing says for how long\n- asked in the comments" },
  { id: 3, title: null, text: "nobody said what happens on a retry" },
];

test("no selection means every question, in the order the analysis prints them", () => {
  assert.deepEqual(selectQuestions(questions, null).map((q) => q.id), [1, 2, 3]);
});

test("a selection keeps the analysis' order, not the order the ids were given in", () => {
  assert.deepEqual(selectQuestions(questions, [3, 1]).map((q) => q.id), [1, 3]);
});

// The ids come from an analysis the caller read earlier; it may have been saved again since.
test("an id the analysis does not have is refused, naming it", () => {
  assert.throws(() => selectQuestions(questions, [1, 9]), /there is no 9/);
});

test("a question already in a comment is recognised through its markdown and line breaks", () => {
  const posted = 'Open questions from the QA analysis (1)\nStatus vocabulary — "archived" or "outdated"?';
  assert.equal(alreadyAsked(questions[0]!, [posted]), true);
  assert.equal(alreadyAsked(questions[1]!, [posted]), false);
});

test("an empty question is never counted as already asked", () => {
  assert.equal(alreadyAsked({ id: 1, title: null, text: "" }, ["anything at all"]), false);
});

test("the comment names the story, counts the questions and keeps every word of them", () => {
  const text = adfToText({ type: "doc", content: buildQuestionsComment("PROJ-1", questions) });
  assert.match(text, /Open questions from the QA analysis \(3\)/);
  assert.match(text, /test cases for PROJ-1/);
  for (const question of questions) {
    for (const line of question.text.split("\n")) {
      assert.ok(text.includes(line.replace(/\*\*|[-*]\s+/g, "")), `missing from the comment: ${line}`);
    }
  }
});

// A sub-bullet is a note on its question, not a question of its own.
test("a question's sub-bullets are nested inside its own list item", () => {
  const [, list] = buildQuestionsComment("PROJ-1", [questions[1]!]).slice(1);
  const item = list!.content![0]!;
  assert.equal(item.content!.length, 2);
  assert.equal(item.content![1]!.type, "bulletList");
});

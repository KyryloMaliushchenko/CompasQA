import test from "node:test";
import assert from "node:assert/strict";
import { adfToText, inlineMarkdownToAdf, type AdfNode } from "./adf.js";

const doc = (...content: AdfNode[]): AdfNode => ({ type: "doc", content });
const p = (...content: AdfNode[]): AdfNode => ({ type: "paragraph", content });
const t = (text: string, marks?: AdfNode["marks"]): AdfNode => ({ type: "text", text, ...(marks ? { marks } : {}) });
const li = (...content: AdfNode[]): AdfNode => ({ type: "listItem", content });

test("an embedded image keeps its place and its attachment filename", () => {
  const text = adfToText(
    doc(
      p(t("As shown below:")),
      { type: "mediaSingle", content: [{ type: "media", attrs: { type: "file", alt: "image-1.png", width: 670 } }] },
    ),
  );
  assert.equal(text.trim(), "As shown below:\n[image: image-1.png]");
});

test("mentions, status lozenges, dates and emoji are not dropped", () => {
  const text = adfToText(
    p(
      { type: "mention", attrs: { text: "@Ann" } },
      t(" set it to "),
      { type: "status", attrs: { text: "IN REVIEW" } },
      t(" on "),
      { type: "date", attrs: { timestamp: "1767225600000" } },
      { type: "emoji", attrs: { shortName: ":ok:", text: "👍" } },
    ),
  );
  assert.equal(text.trim(), "@Ann set it to [IN REVIEW] on 2026-01-01👍");
});

test("struck-through text stays visibly struck through", () => {
  assert.equal(adfToText(p(t("old rule", [{ type: "strike" }]))).trim(), "~~old rule~~");
});

test("ordered lists keep their numbering, from the list's own start", () => {
  const list: AdfNode = {
    type: "orderedList",
    attrs: { order: 3 },
    content: [li(p(t("Open history"))), li(p(t("Expand the record")))],
  };
  assert.equal(adfToText(list), "3. Open history\n4. Expand the record\n");
});

test("nested lists are indented under their item", () => {
  const list: AdfNode = {
    type: "bulletList",
    content: [li(p(t("parent")), { type: "bulletList", content: [li(p(t("child")))] })],
  };
  assert.equal(adfToText(list), "- parent\n  - child\n");
});

test("table cells with a pipe do not break the column structure", () => {
  const cell = (type: string, text: string): AdfNode => ({ type, content: [p(t(text))] });
  const table: AdfNode = {
    type: "table",
    content: [
      { type: "tableRow", content: [cell("tableHeader", "Field"), cell("tableHeader", "Values")] },
      { type: "tableRow", content: [cell("tableCell", "status"), cell("tableCell", "A | B")] },
    ],
  };
  assert.equal(adfToText(table).trim(), "Field | Values\n--- | ---\nstatus | A \\| B");
});

test("a code block is fenced and does not glue onto the next paragraph", () => {
  const text = adfToText(doc({ type: "codeBlock", attrs: { language: "json" }, content: [t('{"a":1}')] }, p(t("Next"))));
  assert.equal(text, '```json\n{"a":1}\n```\nNext\n');
});

test("links keep their address, cards keep their URL", () => {
  const text = adfToText(
    p(
      t("see spec", [{ type: "link", attrs: { href: "https://x/spec" } }]),
      t(" and "),
      { type: "inlineCard", attrs: { url: "https://example.atlassian.net/browse/PROJ-1" } },
    ),
  );
  assert.equal(text.trim(), "see spec (https://x/spec) and https://example.atlassian.net/browse/PROJ-1");
});

test("task items show whether they are done; panels show their kind", () => {
  const tasks: AdfNode = {
    type: "taskList",
    content: [
      { type: "taskItem", attrs: { state: "DONE" }, content: [t("design")] },
      { type: "taskItem", attrs: { state: "TODO" }, content: [t("test")] },
    ],
  };
  assert.equal(adfToText(tasks), "[x] design\n[ ] test\n");
  assert.equal(adfToText({ type: "panel", attrs: { panelType: "warning" }, content: [p(t("Careful"))] }), "> [warning] Careful\n");
});

test("an empty field (null) is an empty string", () => {
  assert.equal(adfToText(null), "");
});

test("inline markdown becomes marked ADF text, and plain text stays one node", () => {
  assert.deepEqual(inlineMarkdownToAdf("**Undo window** — AC4 says *nothing* about `retry`"), [
    { type: "text", text: "Undo window", marks: [{ type: "strong" }] },
    { type: "text", text: " — AC4 says " },
    { type: "text", text: "nothing", marks: [{ type: "em" }] },
    { type: "text", text: " about " },
    { type: "text", text: "retry", marks: [{ type: "code" }] },
  ]);
  assert.deepEqual(inlineMarkdownToAdf("just words"), [{ type: "text", text: "just words" }]);
});

// Jira refuses a comment that carries a text node with no text. Stray emphasis markers are left
// as the characters that were written — half-written emphasis is not a reason to drop a word.
test("nothing in means nothing out, and no node is ever empty", () => {
  assert.deepEqual(inlineMarkdownToAdf(""), []);
  for (const input of ["****", "``", "**bold**", "a *b* c", "*", "**unclosed"]) {
    assert.ok(
      inlineMarkdownToAdf(input).every((node) => node.text),
      `an empty text node came out of ${JSON.stringify(input)}`,
    );
  }
  assert.equal(inlineMarkdownToAdf("**unclosed").map((node) => node.text).join(""), "**unclosed");
});

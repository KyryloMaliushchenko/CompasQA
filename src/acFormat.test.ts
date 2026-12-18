import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildNodes,
  criterionParagraph,
  gherkinLine,
  paragraphText,
  plainParagraph,
} from "./acFormat.js";
import type { AdfNode } from "./adf.js";

const strong = (node: AdfNode) => node.marks?.some((mark) => mark.type === "strong") ?? false;

test("gherkinLine bolds the keyword and leaves the rest of the line plain", () => {
  assert.deepEqual(gherkinLine("Then the lock is removed"), [
    { type: "text", text: "Then", marks: [{ type: "strong" }] },
    { type: "text", text: " the lock is removed" },
  ]);
});

test("gherkinLine bolds every keyword the team uses", () => {
  for (const keyword of ["Given", "When", "Then", "And", "But"]) {
    const [first] = gherkinLine(`${keyword} something happens`);
    assert.equal(first!.text, keyword, keyword);
    assert.ok(strong(first!), `${keyword} should be bold`);
  }
});

test("gherkinLine handles a line that is only the keyword, with no trailing empty text node", () => {
  // An empty text node is invalid ADF — Jira rejects the whole document, not just that node.
  assert.deepEqual(gherkinLine("Then"), [{ type: "text", text: "Then", marks: [{ type: "strong" }] }]);
});

test("gherkinLine leaves a line that merely starts with the letters of a keyword alone", () => {
  // "Givens" is not "Given": matching on the prefix alone would bold half a word.
  assert.deepEqual(gherkinLine("Givens are listed below"), [
    { type: "text", text: "Givens are listed below" },
  ]);
  assert.deepEqual(gherkinLine("Andrew opens the template"), [
    { type: "text", text: "Andrew opens the template" },
  ]);
});

test("gherkinLine bolds nothing when the keyword is not at the start", () => {
  assert.deepEqual(gherkinLine("The user is Given access"), [
    { type: "text", text: "The user is Given access" },
  ]);
});

test("gherkinLine leaves a lowercase keyword plain", () => {
  // The team writes them capitalised; a lowercase line is prose, not a Gherkin step.
  assert.deepEqual(gherkinLine("then the lock is removed"), [
    { type: "text", text: "then the lock is removed" },
  ]);
});

test("criterionParagraph is one paragraph: bold heading, then hardBreak-separated steps", () => {
  const paragraph = criterionParagraph({
    heading: "AC1 — Publish button is shown once the product has a price",
    lines: ["Given a product with a price", "Then the Publish button is enabled"],
  });

  assert.equal(paragraph.type, "paragraph");
  const content = paragraph.content!;
  assert.ok(strong(content[0]!), "the heading is bold");
  assert.equal(content[0]!.text, "AC1 — Publish button is shown once the product has a price");

  // heading, break, Given+rest, break, Then+rest
  assert.deepEqual(
    content.map((node) => node.type),
    ["text", "hardBreak", "text", "text", "hardBreak", "text", "text"],
  );
  assert.equal(content.filter((node) => node.type === "hardBreak").length, 2);
});

test("criterionParagraph accepts a criterion with no lines at all", () => {
  const paragraph = criterionParagraph({ heading: "AC1 — title only" });
  assert.deepEqual(paragraph.content, [
    { type: "text", text: "AC1 — title only", marks: [{ type: "strong" }] },
  ]);
});

test("plainParagraph keeps the preamble unbolded and joined by hardBreak", () => {
  const paragraph = plainParagraph(["Drafted from the ticket.", "Proposed, not agreed."]);
  assert.deepEqual(paragraph.content, [
    { type: "text", text: "Drafted from the ticket." },
    { type: "hardBreak" },
    { type: "text", text: "Proposed, not agreed." },
  ]);
});

test("buildNodes emits the preamble first, then one paragraph per criterion", () => {
  const nodes = buildNodes({
    preamble: ["Drafted by QA."],
    criteria: [
      { heading: "AC1 — first", lines: ["Given x"] },
      { heading: "AC2 — second", lines: ["When y"] },
    ],
  });
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0]!.content![0]!.text, "Drafted by QA.");
  assert.ok(!strong(nodes[0]!.content![0]!), "the preamble is not bold");
  assert.equal(nodes[1]!.content![0]!.text, "AC1 — first");
  assert.equal(nodes[2]!.content![0]!.text, "AC2 — second");
});

test("buildNodes omits the preamble paragraph when there is none", () => {
  assert.equal(buildNodes({ criteria: [{ heading: "AC1 — only" }] }).length, 1);
  assert.equal(buildNodes({ preamble: [], criteria: [{ heading: "AC1 — only" }] }).length, 1);
});

test("no built text node is ever empty", () => {
  // Jira rejects a document containing an empty text node, so this holds for every shape.
  const nodes = buildNodes({
    preamble: ["Intro."],
    criteria: [
      { heading: "AC1 — a", lines: ["Then"] },
      { heading: "AC2 — b", lines: ["Given x", "And y", "Plain sentence."] },
    ],
  });
  for (const node of nodes) {
    for (const child of node.content ?? []) {
      if (child.type === "text") assert.ok((child.text ?? "").length > 0, JSON.stringify(child));
    }
  }
});

test("paragraphText renders what --dry-run prints, with breaks as newlines", () => {
  const paragraph = criterionParagraph({
    heading: "AC1 — title",
    lines: ["Given a product", "Then it is published"],
  });
  assert.equal(paragraphText(paragraph), "AC1 — title\nGiven a product\nThen it is published");
});

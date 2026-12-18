import test from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, parseBlocks, renderBlock, renderInline } from "./markdown.js";
import { parseLegacyIndex, renderIndex, renderReport, splitSections, type ReportMeta } from "./render.js";
import type { AnalysisTestCase } from "../testcases.js";

test("raw HTML from a ticket is escaped, never rendered", () => {
  assert.equal(renderInline("<script>alert(1)</script>"), "&lt;script&gt;alert(1)&lt;/script&gt;");
  assert.equal(escapeHtml(`a & "b"`), "a &amp; &quot;b&quot;");
});

test("inline formatting: bold, italic, code (left alone inside), strike and links", () => {
  assert.equal(
    renderInline("**AC1** is *inferred*; `GET /a/{id}*x*` and ~~old~~ [PROJ-1](https://x/browse/PROJ-1)"),
    '<strong>AC1</strong> is <em>inferred</em>; <code>GET /a/{id}*x*</code> and <del>old</del> <a href="https://x/browse/PROJ-1">PROJ-1</a>',
  );
});

test("snake_case identifiers are not mistaken for italics", () => {
  assert.equal(renderInline("x_shop_tenant_id"), "x_shop_tenant_id");
});

test("a javascript: link is neutralised", () => {
  const html = renderInline("[click](javascript:alert(1))");
  assert.ok(html.startsWith('<a href="#">click</a>'), html);
  assert.equal(/href="javascript/i.test(html), false);
});

test("a link hiding its scheme behind a control character is neutralised", () => {
  // Browsers strip leading C0 controls from a URL: this one runs as javascript: when clicked.
  for (const url of ["\u000ejavascript:alert(1)", "\u0000javascript:alert(1)", "java\u0009script:alert(1)"]) {
    const html = renderInline(`[click](${url})`);
    // Either not a link at all, or a link to nowhere: never an href the browser could run.
    assert.doesNotMatch(html, /href="(?!#")/, JSON.stringify(url));
  }
});

test("the renderer's own placeholder characters in a ticket render as nothing, not a crash", () => {
  assert.equal(renderInline("a\u00010\u0001b \u00000\u0000c"), "a0b 0c");
});

test("nested lists and tables parse into blocks", () => {
  const blocks = parseBlocks("- parent\n  - child\n- second\n\n| A | B |\n|---|---|\n| 1 | x \\| y |");
  assert.equal(blocks[0]!.kind, "list");
  assert.equal(renderBlock(blocks[0]!).replace(/\n/g, ""), "<ul><li>parent<ul><li>child</li></ul></li><li>second</li></ul>");
  assert.equal(blocks[1]!.kind, "table");
  assert.match(renderBlock(blocks[1]!), /<td>x \| y<\/td>/);
});

const meta: ReportMeta = {
  key: "PROJ-1",
  summary: "History <tab>",
  issueType: "Story",
  status: "QA In Progress",
  priority: "Highest",
  mvpPriority: null,
  parent: null,
  labels: [],
};

const testCase: AnalysisTestCase = {
  id: 1,
  title: "Event appears",
  type: "Negative",
  priority: "Blocker",
  preconditions: "",
  steps: [{ action: "Open", expected: "Shown" }],
  tracesTo: "AC1",
  regression: true,
  automation: "To be automated",
};

test("a report: sections, contradictions, callouts and the test case table where the marker is", () => {
  const sections = splitSections(
    "Ticket: PROJ-1 — x\n\n## Testability / Data-Completeness Check\n- [warn] **AC empty.** Ask the PO.\n- plain note\n\n" +
      "## Contradictions & Open Questions\n- **Status names** — Publishing vs In progress\n\n" +
      "## Suggested Test Cases for QMetry\n<!-- test-cases -->\n",
  );
  assert.deepEqual(sections.map((section) => section.navLabel), ["Testability", "Contradictions", "Test cases"]);

  const html = renderReport({ meta, kind: "deep", date: "2026-10-02", sections, testCases: [testCase] });
  assert.match(html, /<h1>History &lt;tab&gt;<\/h1>/);
  assert.match(html, /<div class="callout warn"><strong>AC empty\.<\/strong> Ask the PO\.<\/div>/);
  assert.match(html, /<ul>\n<li>plain note<\/li>/);
  assert.match(html, /<div class="contradiction">\s*<span class="tag">Status names<\/span>\s*Publishing vs In progress/);
  assert.match(html, /<span class="badge neg">Negative<\/span>/);
  assert.match(html, /<span class="prio crit">Blocker<\/span>/);
  assert.match(html, /chip strong">Priority: Highest/);
  assert.equal((html.match(/<table>/g) ?? []).length, 1);
});

// The format of every report saved from 2026-10-28: four sections, the findings under a title
// the older reports spelled "Contradictions & Open Questions".
test("the gaps section renders as findings and gets its own nav label", () => {
  const sections = splitSections(
    "## Testability\n- [warn] **AC empty.**\n\n" +
      "## Gaps & Open Questions for BA\n- **Status names** — Publishing vs In progress. Ask the BA which wins.\n\n" +
      "## Suggested Test Cases\n<!-- test-cases -->\n\n## Run Checklist\n- nothing\n",
  );
  assert.deepEqual(sections.map((section) => section.navLabel), [
    "Testability",
    "Gaps & questions",
    "Test cases",
    "Checklist",
  ]);

  const html = renderReport({ meta, kind: "short", date: "2026-10-28", sections, testCases: [testCase] });
  assert.match(html, /<div class="contradiction">\s*<span class="tag">Status names<\/span>\s*Publishing vs In progress/);
  assert.match(html, /<div class="callout warn">/);
  assert.equal((html.match(/<table>/g) ?? []).length, 1);
});

test("without a marker the table gets its own section before the recommendations", () => {
  const sections = splitSections("## Contradictions & Open Questions\n- none\n\n## Recommendations for BA / PM\n- ask\n");
  const html = renderReport({ meta, kind: "short", date: "2026-10-02", sections, testCases: [testCase] });
  assert.ok(html.indexOf('id="testcases"') < html.indexOf('id="recommendations-for-ba-pm"'));
});

test("the hand-written index is read back exactly, so seeding loses no card", () => {
  const cards = [
    { key: "PROJ-2", title: "Prices & history", date: "2026-09-29", href: "PROJ-2.html", chips: [{ text: "Priority: Highest", strong: true }, { text: "Questions only" }] },
  ];
  assert.deepEqual(parseLegacyIndex(renderIndex(cards)), cards);
});

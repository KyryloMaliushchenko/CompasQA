import type { AnalysisKind, AnalysisTestCase } from "../testcases.js";
import { escapeHtml, parseBlocks, renderBlock, renderInline, renderList, type Block, type ListItem } from "./markdown.js";

/**
 * HTML for the user's analyses folder: one page per analysis and the index of all of them.
 *
 * The layout reproduces the first, hand-written reports (header with chips, sticky section
 * nav, numbered sections, `.contradiction` blocks, badges in the test case table) so old and
 * new reports read as one set. Generating it here instead of having the model write ~25 KB of
 * HTML per analysis keeps the set uniform and costs nothing per report.
 */

export interface ReportMeta {
  key: string;
  summary: string;
  issueType: string;
  status: string;
  priority: string | null;
  mvpPriority: string | null;
  parent: { key: string; summary: string } | null;
  labels: string[];
}

export const KIND_SUBTITLE: Record<AnalysisKind, string> = {
  deep: "deep QA analysis",
  short: "short review",
  questions: "questions-only review",
  epic: "epic review",
};

export const KIND_CHIP: Record<AnalysisKind, string> = {
  deep: "Deep review",
  short: "Short review",
  questions: "Questions only",
  epic: "Epic review",
};

// Sections an analysis may print today (src/analysisSections.ts), plus the ones only reports
// saved before the format was cut still carry — those must keep rendering, since the folder holds
// months of them.
const NAV_LABELS: [RegExp, string][] = [
  [/^testability/i, "Testability"],
  [/^related tickets/i, "Related tickets"],
  [/^stories/i, "Stories"],
  [/^functional/i, "Functional reqs"],
  [/^gaps/i, "Gaps & questions"],
  [/^per-story/i, "Per-story questions"],
  [/^negative/i, "Negative"],
  [/^boundary/i, "Boundary"],
  [/^roles/i, "Roles"],
  [/^integration/i, "Integration"],
  [/^non-functional/i, "Non-functional"],
  [/^suggested test cases/i, "Test cases"],
  [/^run checklist/i, "Checklist"],
  // Older reports only.
  [/^blockers/i, "Blockers"],
  [/^contradictions/i, "Contradictions"],
  [/^api/i, "API"],
  [/^recommendations/i, "Recommendations"],
];

export interface Section {
  title: string;
  id: string;
  navLabel: string;
  blocks: Block[];
}

function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "section";
}

/** Splits the analysis markdown into `## ` sections. Anything before the first one (the "Ticket: …" line) is dropped — the header comes from Jira. */
export function splitSections(markdown: string): Section[] {
  const sections: Section[] = [];
  const used = new Set<string>();
  let current: { title: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    let id = slug(current.title);
    while (used.has(id)) id += "-2";
    used.add(id);
    const navLabel =
      NAV_LABELS.find(([pattern]) => pattern.test(current!.title))?.[1] ??
      current.title.split(/\s+/).slice(0, 2).join(" ");
    sections.push({ title: current.title, id, navLabel, blocks: parseBlocks(current.lines.join("\n")) });
  };

  for (const line of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      current = { title: heading[1]!.replace(/\*\*/g, ""), lines: [] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();

  return sections;
}

const CALLOUT = /^\[(warn|info|ok)\]\s*/i;

function renderCallout(item: ListItem): string | null {
  const match = CALLOUT.exec(item.text);
  if (!match) return null;
  const body = renderInline(item.text.slice(match[0].length)) + item.children.map(renderList).join("");
  return `<div class="callout ${match[1]!.toLowerCase()}">${body}</div>`;
}

/** A contradiction bullet: "**Tag** — text" or "**Tag:** text" becomes the block's tag. */
function renderContradiction(item: ListItem): string {
  const tagged = /^\*\*(.+?)\*\*\s*[:—–-]?\s*(.*)$/.exec(item.text);
  const tag = tagged ? `<span class="tag">${renderInline(tagged[1]!.replace(/[:.]$/, ""))}</span>\n      ` : "";
  const body = renderInline(tagged ? tagged[2]! : item.text);
  return `<div class="contradiction">\n      ${tag}${body}${item.children.map(renderList).join("")}\n    </div>`;
}

function renderSectionBlocks(section: Section, testCaseTable: string): string {
  // The findings section, under either title: "Gaps & Open Questions for BA" today,
  // "Contradictions …" in reports saved before the format was cut.
  const isContradictions = /^(gaps|contradictions|per-story)/i.test(section.title);
  const parts: string[] = [];

  for (const block of section.blocks) {
    if (block.kind === "marker") {
      if (block.name === "test-cases") parts.push(testCaseTable);
      continue;
    }

    if (block.kind !== "list") {
      parts.push(renderBlock(block));
      continue;
    }

    // Top-level list items may be callouts ([warn]/[info]/[ok]) or, in the contradictions
    // section, contradiction blocks; other items stay a list.
    let pending: ListItem[] = [];
    const flushPending = () => {
      if (pending.length) parts.push(renderList({ ...block.list, items: pending }));
      pending = [];
    };

    for (const item of block.list.items) {
      const callout = renderCallout(item);
      if (callout) {
        flushPending();
        parts.push(callout);
      } else if (isContradictions) {
        flushPending();
        parts.push(renderContradiction(item));
      } else {
        pending.push(item);
      }
    }
    flushPending();
  }

  return parts.filter(Boolean).join("\n    ");
}

const BADGE_CLASS: [RegExp, string][] = [
  [/^positive|^happy/i, "pos"],
  [/^negative/i, "neg"],
  [/^boundary|^edge/i, "bound"],
  [/^api/i, "api"],
  [/^regression|^smoke/i, "reg"],
  [/^role|^permission|^security/i, "perm"],
];

const PRIORITY_CLASS: Record<string, string> = { Blocker: "crit", High: "high", Medium: "med", Low: "low" };

const numbered = (items: string[]) =>
  items.map((item, index) => `${index + 1}. ${renderInline(item)}`).join("<br>");

export function renderTestCaseTable(testCases: AnalysisTestCase[]): string {
  if (!testCases.length) return "<p>No test cases were proposed.</p>";

  const rows = testCases.map((testCase) => {
    const badge = BADGE_CLASS.find(([pattern]) => pattern.test(testCase.type))?.[1];
    const flags = [`Regression: ${testCase.regression ? "yes" : "no"}`, escapeHtml(testCase.automation)].join("<br>");
    return (
      `<tr><td>${testCase.id}</td><td>${renderInline(testCase.title)}</td>` +
      `<td><span class="badge${badge ? ` ${badge}` : ""}">${escapeHtml(testCase.type)}</span></td>` +
      `<td><span class="prio ${PRIORITY_CLASS[testCase.priority] ?? ""}">${escapeHtml(testCase.priority)}</span></td>` +
      `<td>${renderInline(testCase.preconditions || "—")}</td>` +
      `<td>${numbered(testCase.steps.map((step) => step.action + (step.testData ? ` (data: ${step.testData})` : "")))}</td>` +
      `<td>${numbered(testCase.steps.map((step) => step.expected))}</td>` +
      `<td>${renderInline(testCase.tracesTo)}</td><td>${flags}</td></tr>`
    );
  });

  return (
    `<div class="table-scroll">\n    <table>\n      <thead><tr><th>#</th><th>Title</th><th>Type</th><th>Priority</th>` +
    `<th>Preconditions</th><th>Steps</th><th>Expected Result</th><th>Traces to</th><th>QMetry flags</th></tr></thead>\n      <tbody>\n        ` +
    rows.join("\n        ") +
    `\n      </tbody>\n    </table>\n    </div>`
  );
}

const FONTS =
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">';

const isHighPriority = (priority: string | null) => /^(highest|high|blocker|critical)$/i.test(priority ?? "");

export function renderReport(input: {
  meta: ReportMeta;
  kind: AnalysisKind;
  date: string;
  sections: Section[];
  testCases: AnalysisTestCase[] | null;
}): string {
  const { meta, kind, date } = input;
  const sections = [...input.sections];

  const hasMarker = sections.some((section) =>
    section.blocks.some((block) => block.kind === "marker" && block.name === "test-cases"),
  );

  // The table goes where the marker is; without one, into its own section before the
  // recommendations (the printed order), or at the end.
  if (input.testCases && !hasMarker) {
    const section: Section = {
      title: "Suggested Test Cases for QMetry",
      id: "testcases",
      navLabel: "Test cases",
      blocks: [{ kind: "marker", name: "test-cases" }],
    };
    const recommendations = sections.findIndex((item) => /^recommendations/i.test(item.title));
    sections.splice(recommendations === -1 ? sections.length : recommendations, 0, section);
  }

  const table = input.testCases ? renderTestCaseTable(input.testCases) : "";

  const chips = [
    meta.priority ? `<span class="chip${isHighPriority(meta.priority) ? " strong" : ""}">Priority: ${escapeHtml(meta.priority)}</span>` : "",
    meta.mvpPriority ? `<span class="chip">MVP: ${escapeHtml(meta.mvpPriority)}</span>` : "",
    `<span class="chip">Status: ${escapeHtml(meta.status)}</span>`,
    meta.parent ? `<span class="chip">Parent: ${escapeHtml(meta.parent.key)}</span>` : "",
    ...meta.labels.map((label) => `<span class="chip">Label: ${escapeHtml(label)}</span>`),
  ].filter(Boolean);

  const nav = sections.map((section) => `<a href="#${section.id}">${escapeHtml(section.navLabel)}</a>`);

  const body = sections.map((section, index) => {
    const number = String(index + 1).padStart(2, "0");
    return (
      `  <section id="${section.id}">\n    <h2><span class="num">${number}</span> ${renderInline(section.title)}</h2>\n    ` +
      `${renderSectionBlocks(section, table)}\n  </section>`
    );
  });

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(meta.key)} — ${escapeHtml(meta.summary)} | QA Analysis</title>
<link rel="stylesheet" href="report.css">
${FONTS}
</head>
<body>
<div class="wrap">

  <a class="backlink" href="index.html">&larr; All analyzed tickets</a>

  <header class="top">
    <span class="key">${escapeHtml(meta.key)}</span>
    <h1>${escapeHtml(meta.summary)}</h1>
    <p style="margin-top:6px; color:var(--ink-muted);">${escapeHtml(meta.issueType)} · ${KIND_SUBTITLE[kind]} · analyzed ${escapeHtml(date)}</p>
    <div class="meta-row">
      ${chips.join("\n      ")}
    </div>
  </header>

  <nav class="toc">
    ${nav.join("\n    ")}
  </nav>

${body.join("\n\n")}

  <footer class="note">QA ${KIND_SUBTITLE[kind]} · Jira ticket ${escapeHtml(meta.key)} · saved on this machine only</footer>
</div>
</body>
</html>
`;
}

export interface IndexCard {
  key: string;
  title: string;
  date: string;
  href: string;
  chips: { text: string; strong?: boolean }[];
}

export function cardFor(meta: ReportMeta, kind: AnalysisKind, date: string): IndexCard {
  return {
    key: meta.key,
    title: meta.summary,
    date,
    href: `${meta.key}.html`,
    chips: [
      ...(meta.priority ? [{ text: `Priority: ${meta.priority}`, strong: isHighPriority(meta.priority) }] : []),
      { text: `Status: ${meta.status}` },
      { text: meta.issueType },
      { text: KIND_CHIP[kind] },
    ],
  };
}

const decodeEntities = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** Reads the cards of a hand-written index.html — used once, to seed index.json. */
export function parseLegacyIndex(html: string): IndexCard[] {
  const cards: IndexCard[] = [];
  const cardPattern = /<a class="card" href="([^"]+)">([\s\S]*?)<\/a>/g;

  for (const match of html.matchAll(cardPattern)) {
    const inner = match[2]!;
    const field = (name: string) => decodeEntities(new RegExp(`<span class="${name}">([\\s\\S]*?)</span>`).exec(inner)?.[1]?.trim() ?? "");
    const chips = [...inner.matchAll(/<span class="chip( strong)?">([\s\S]*?)<\/span>/g)].map((chip) => ({
      text: decodeEntities(chip[2]!.trim()),
      ...(chip[1] ? { strong: true } : {}),
    }));
    cards.push({ key: field("key"), title: field("title"), date: field("date"), href: match[1]!, chips });
  }

  return cards;
}

export function renderIndex(cards: IndexCard[]): string {
  const items = cards.map(
    (card) => `    <a class="card" href="${escapeHtml(card.href)}">
      <div class="card-top">
        <span class="key">${escapeHtml(card.key)}</span>
        <span class="title">${escapeHtml(card.title)}</span>
        <span class="date">${escapeHtml(card.date)}</span>
      </div>
      <div class="meta-row">
        ${card.chips.map((chip) => `<span class="chip${chip.strong ? " strong" : ""}">${escapeHtml(chip.text)}</span>`).join("\n        ")}
      </div>
    </a>`,
  );

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Analyzed Tickets</title>
<link rel="stylesheet" href="index.css">
${FONTS}
</head>
<body>
<div class="wrap">
  <h1>Analyzed Tickets</h1>
  <p class="sub">QA analysis reports generated from Jira tickets. Click a ticket to open its full report.</p>

  <div class="list">
${items.join("\n")}
  </div>

  <footer class="note">Cards are added by <code>qa-compass report:save</code> after every /jira-analyze, /jira-analyze-deep and /jira-analyze-epic, newest first.</footer>
</div>
</body>
</html>
`;
}

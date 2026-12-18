import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeHtml, parseBlocks, renderBlock, renderInline, type Block } from "../report/markdown.js";

/**
 * Renders one of the repository's Markdown documents to a single self-contained HTML file —
 * the same look as the analysis reports, with a table of contents and drawn diagrams.
 *
 * The Markdown file stays the source of truth: GitHub renders it, including its ```mermaid
 * diagrams, and this produces the version that is comfortable to read in a browser. The
 * stylesheet is inlined rather than linked, so the file can be opened or sent on its own.
 */

const USAGE = `Usage: qa-compass docs:html <file.md> [out.html]

  qa-compass docs:html COMMANDS.md        writes COMMANDS.html next to it`;

const STYLES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "report");

const FONTS =
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
  '<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">';

/** Loaded from a CDN, so a diagram needs the network once; offline it stays readable as its source. */
const MERMAID =
  '<script type="module">\n' +
  '  import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";\n' +
  '  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;\n' +
  '  mermaid.initialize({ startOnLoad: true, theme: dark ? "dark" : "default", flowchart: { curve: "basis" } });\n' +
  "</script>";

/** A few rules on top of the report stylesheet: this page has no ticket header and its own nav. */
const DOC_CSS = `
.wrap{ max-width: 980px; }
h1{ font-size: 2rem; margin-bottom: 4px; }
/* scroll-margin keeps the sticky table of contents from covering the heading it jumps to. */
h2{ font-size: 1.35rem; margin: 34px 0 10px; padding-top: 14px; border-top: 1px solid var(--border);
  scroll-margin-top: 58px; }
h3{ font-size: 1.05rem; margin: 22px 0 8px; }
.toc{ position: sticky; top: 0; z-index: 2; backdrop-filter: blur(6px); }
pre.mermaid{ background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
  padding: 18px; margin: 18px 0; text-align: center; overflow-x: auto; }
pre.mermaid svg{ max-width: 100%; height: auto; }
table{ font-size: 0.92rem; }
td:first-child, th:first-child{ white-space: nowrap; }
footer.note{ margin-top: 46px; }
`;

function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/`|\*\*|[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function renderBody(blocks: Block[]): { html: string; nav: string[] } {
  const html: string[] = [];
  const nav: string[] = [];

  for (const block of blocks) {
    if (block.kind === "heading" && block.level === 1) continue; // the title is the page header
    if (block.kind === "heading" && block.level === 2) {
      const id = slug(block.text);
      nav.push(`<a href="#${id}">${renderInline(block.text)}</a>`);
      html.push(`<h2 id="${id}">${renderInline(block.text)}</h2>`);
      continue;
    }
    html.push(renderBlock(block, { minHeadingLevel: 1, mermaid: true }));
  }

  return { html: html.join("\n"), nav };
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
  const [source, outArg] = args;

  if (!source) {
    console.error(USAGE);
    process.exit(1);
  }

  const markdown = await fs.readFile(source, "utf8");
  const blocks = parseBlocks(markdown);

  const title =
    blocks.find((block): block is Extract<Block, { kind: "heading" }> => block.kind === "heading" && block.level === 1)
      ?.text ?? path.basename(source, path.extname(source));

  const { html, nav } = renderBody(blocks);
  const css = await fs.readFile(path.join(STYLES, "report.css"), "utf8");
  const usesMermaid = blocks.some((block) => block.kind === "code" && block.lang === "mermaid");

  const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | QA Compass</title>
${FONTS}
<style>
${css}
${DOC_CSS}</style>
</head>
<body>
<div class="wrap">

  <header class="top">
    <h1>${renderInline(title)}</h1>
  </header>

  <nav class="toc">
    ${nav.join("\n    ")}
  </nav>

${html}

  <footer class="note">Generated from ${escapeHtml(path.basename(source))} with <code>qa-compass docs:html</code> — edit the Markdown, not this file.</footer>
</div>
${usesMermaid ? MERMAID : ""}
</body>
</html>
`;

  const out = outArg ?? source.replace(/\.md$/i, "") + ".html";
  await fs.writeFile(out, page, "utf8");
  console.log(`Wrote ${out} (${nav.length} sections${usesMermaid ? ", diagrams drawn by mermaid" : ""})`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

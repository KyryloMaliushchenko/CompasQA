/**
 * A deliberately small Markdown renderer for the analysis reports — the subset the skills
 * write and nothing more: headings, paragraphs, nested `-`/`1.` lists, pipe tables, code
 * fences, quotes, **bold**, *italic*, `code`, ~~strike~~ and links.
 *
 * Everything is HTML-escaped before any formatting is applied: ticket text and API paths are
 * full of angle brackets and braces, and raw HTML in a report must never pass through. The
 * console also serves reports with a script-less sandbox (console/server/src/securityHeaders.ts),
 * for the day something here is missed.
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isSafeUrl(url: string): boolean {
  // A browser drops control characters and spaces before a URL and inside its scheme, so
  // "\u000ejavascript:…" would read here as a relative link and run there as a script.
  if (/[\u0000-\u0020\u007f]/.test(url)) return false;
  return /^(https?:\/\/|mailto:|#)/i.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url);
}

const CODE = "\u0000";
const LINK = "\u0001";

export function renderInline(raw: string, options: { autolink?: boolean } = {}): string {
  // The two placeholder characters below cannot come from a report: a ticket carrying one would
  // otherwise name a code span or a link that was never taken out.
  const text = raw.replace(/[\u0000\u0001]/g, "");
  const codes: string[] = [];
  const links: { label: string; url: string }[] = [];

  // Code spans and links are taken out first, so nothing inside them is formatted.
  let html = text
    .replace(/`([^`]+)`/g, (_, code: string) => `${CODE}${codes.push(code) - 1}${CODE}`)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, url: string) =>
      `${LINK}${links.push({ label, url }) - 1}${LINK}`,
    );

  html = escapeHtml(html)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>")
    .replace(/(^|[^\w*])\*(?!\s)(.+?)(?<!\s)\*(?!\w)/g, "$1<em>$2</em>")
    .replace(/(^|[^\w])_(?!\s)(.+?)(?<!\s)_(?!\w)/g, "$1<em>$2</em>");

  if (options.autolink !== false) {
    html = html.replace(
      /(^|[\s(])(https?:\/\/[^\s<)]+)/g,
      (_, before: string, url: string) => `${before}<a href="${url}">${url}</a>`,
    );
  }

  return html
    .replace(new RegExp(`${LINK}(\\d+)${LINK}`, "g"), (_, index: string) => {
      const link = links[Number(index)]!;
      const href = isSafeUrl(link.url) ? escapeHtml(link.url) : "#";
      return `<a href="${href}">${renderInline(link.label, { autolink: false })}</a>`;
    })
    .replace(new RegExp(`${CODE}(\\d+)${CODE}`, "g"), (_, index: string) =>
      `<code>${escapeHtml(codes[Number(index)]!)}</code>`,
    );
}

export interface ListItem {
  text: string;
  children: ListBlock[];
}

export interface ListBlock {
  ordered: boolean;
  start: number;
  items: ListItem[];
}

export type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "heading"; level: number; text: string }
  | { kind: "list"; list: ListBlock }
  | { kind: "table"; header: string[] | null; rows: string[][] }
  | { kind: "code"; text: string; lang: string | null }
  | { kind: "quote"; text: string }
  | { kind: "rule" }
  | { kind: "marker"; name: string };

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const MARKER = /^<!--\s*([\w-]+)\s*-->$/;

const indentOf = (line: string) => line.length - line.trimStart().length;

function parseList(lines: string[], start: number): { list: ListBlock; next: number } {
  const first = LIST_ITEM.exec(lines[start]!)!;
  const indent = first[1]!.length;
  const ordered = /\d/.test(first[2]!);
  const list: ListBlock = { ordered, start: ordered ? parseInt(first[2]!, 10) : 1, items: [] };
  let i = start;

  while (i < lines.length) {
    const line = lines[i]!;

    if (!line.trim()) {
      // A blank line ends the list unless the next item continues it.
      let j = i + 1;
      while (j < lines.length && !lines[j]!.trim()) j++;
      const next = j < lines.length ? LIST_ITEM.exec(lines[j]!) : null;
      if (next && next[1]!.length >= indent) {
        i = j;
        continue;
      }
      break;
    }

    const match = LIST_ITEM.exec(line);
    const last = list.items[list.items.length - 1];

    if (match && match[1]!.length === indent) {
      list.items.push({ text: match[3]!, children: [] });
      i++;
    } else if (match && match[1]!.length > indent && last) {
      const nested = parseList(lines, i);
      last.children.push(nested.list);
      i = nested.next;
    } else if (!match && indentOf(line) > indent && last) {
      last.text += ` ${line.trim()}`;
      i++;
    } else {
      break;
    }
  }

  return { list, next: i };
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

const isTableSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export function parseBlocks(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const marker = MARKER.exec(trimmed);
    if (marker) {
      blocks.push({ kind: "marker", name: marker[1]! });
      i++;
      continue;
    }

    if (trimmed.startsWith("```")) {
      // The fence's language is kept: the docs renderer turns ```mermaid into a drawn diagram,
      // while a report renders every fence as plain code.
      const lang = trimmed.slice(3).trim().toLowerCase() || null;
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith("```")) body.push(lines[i++]!);
      i++;
      blocks.push({ kind: "code", text: body.join("\n"), lang });
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(trimmed);
    if (heading) {
      blocks.push({ kind: "heading", level: heading[1]!.length, text: heading[2]! });
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }

    if (LIST_ITEM.test(line)) {
      const { list, next } = parseList(lines, i);
      blocks.push({ kind: "list", list });
      i = next;
      continue;
    }

    if (trimmed.startsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) tableLines.push(lines[i++]!);
      const hasHeader = tableLines.length > 1 && isTableSeparator(tableLines[1]!);
      const rows = tableLines.filter((_, index) => !(hasHeader && index === 1)).map(splitRow);
      blocks.push({ kind: "table", header: hasHeader ? rows[0]! : null, rows: hasHeader ? rows.slice(1) : rows });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) quoted.push(lines[i++]!.trim().replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", text: quoted.join(" ") });
      continue;
    }

    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !LIST_ITEM.test(lines[i]!) &&
      !/^(#{1,6}\s|```|\||>)/.test(lines[i]!.trim()) &&
      !MARKER.test(lines[i]!.trim())
    ) {
      paragraph.push(lines[i++]!.trim());
    }
    blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
  }

  return blocks;
}

export function renderList(list: ListBlock): string {
  const tag = list.ordered ? "ol" : "ul";
  const start = list.ordered && list.start !== 1 ? ` start="${list.start}"` : "";
  const items = list.items
    .map((item) => `<li>${renderInline(item.text)}${item.children.map(renderList).join("")}</li>`)
    .join("\n");
  return `<${tag}${start}>\n${items}\n</${tag}>`;
}

export interface RenderOptions {
  /**
   * Analysis reports carry their own h1/h2 in the page header, so their body starts at h3 —
   * the default. A standalone document keeps its own headings and passes 1.
   */
  minHeadingLevel?: number;
  /** Draw ```mermaid fences as diagrams. Only for pages that load mermaid; a report does not. */
  mermaid?: boolean;
}

export function renderBlock(block: Block, options: RenderOptions = {}): string {
  switch (block.kind) {
    case "paragraph":
      return `<p>${renderInline(block.text)}</p>`;
    case "heading": {
      const level = Math.min(Math.max(block.level, options.minHeadingLevel ?? 3), 6);
      return `<h${level}>${renderInline(block.text)}</h${level}>`;
    }
    case "list":
      return renderList(block.list);
    case "table": {
      const head = block.header
        ? `<thead><tr>${block.header.map((cell) => `<th>${renderInline(cell)}</th>`).join("")}</tr></thead>`
        : "";
      const body = block.rows
        .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join("")}</tr>`)
        .join("\n");
      return `<div class="table-scroll"><table>${head}<tbody>\n${body}\n</tbody></table></div>`;
    }
    case "code":
      // mermaid renders the element's text content, so it must not be HTML-escaped into entities
      // that its parser would then read literally — the arrows "-->" are the obvious casualty.
      return options.mermaid && block.lang === "mermaid"
        ? `<pre class="mermaid">${block.text.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre>`
        : `<pre><code>${escapeHtml(block.text)}</code></pre>`;
    case "quote":
      return `<div class="callout info">${renderInline(block.text)}</div>`;
    case "rule":
      return "<hr>";
    case "marker":
      return "";
  }
}

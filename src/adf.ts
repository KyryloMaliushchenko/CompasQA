export interface AdfNode {
  type: string;
  text?: string;
  content?: AdfNode[];
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
}

/**
 * Jira and Confluence Cloud store rich text (description, acceptance criteria,
 * page content, etc.) in ADF format (a node tree), not as a plain string.
 *
 * The rule here is that nothing a reader of the ticket would see may silently disappear:
 * an image becomes `[image: <filename>]` (the filename matches the issue's attachment, so it
 * can be opened on request), a mention keeps the person's name, a status lozenge keeps its
 * text, struck-through text stays visibly struck through — a requirement crossed out in the
 * AC is a requirement that no longer applies, and must not read like a live one.
 */
export function adfToText(node: AdfNode | null | undefined): string {
  if (!node) return "";
  return render(node);
}

const attr = (node: AdfNode, name: string): unknown => node.attrs?.[name];
const attrText = (node: AdfNode, name: string): string => {
  const value = attr(node, name);
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
};

/**
 * Extracts the URL from a plain hyperlink (a link mark on a text node).
 * Without this the text would remain but the address would be lost — and it's usually
 * the address that's needed (links to related tickets, service Swaggers, detail pages).
 */
function linkHref(node: AdfNode): string | null {
  const href = node.marks?.find((mark) => mark.type === "link")?.attrs?.["href"];
  return typeof href === "string" ? href : null;
}

function renderText(node: AdfNode): string {
  let text = node.text ?? "";
  const marks = new Set((node.marks ?? []).map((mark) => mark.type));

  if (marks.has("code")) text = `\`${text}\``;
  if (marks.has("strike")) text = `~~${text}~~`;

  const href = linkHref(node);
  // If the label is already the address, don't duplicate it a second time.
  return href && href !== node.text ? `${text} (${href})` : text;
}

const IMAGE_EXTENSION = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;

function renderMedia(node: AdfNode): string {
  if (attr(node, "type") === "external") {
    return `[image: ${attrText(node, "url")}]`;
  }
  const name = attrText(node, "alt");
  const isImage =
    IMAGE_EXTENSION.test(name) || attr(node, "width") !== undefined || attr(node, "height") !== undefined;
  const kind = isImage ? "image" : "file";
  return name ? `[${kind}: ${name}]` : `[${kind}]`;
}

function renderChildren(node: AdfNode): string {
  return (node.content ?? []).map(render).join("");
}

function renderList(node: AdfNode, ordered: boolean): string {
  const start = ordered ? Number(attr(node, "order") ?? 1) || 1 : 1;

  const items = (node.content ?? []).map((item, index) => {
    const marker = ordered ? `${start + index}. ` : "- ";
    const body = renderChildren(item).replace(/\n+$/, "");
    const [first = "", ...rest] = body.split("\n");
    const pad = " ".repeat(marker.length);
    return [marker + first, ...rest.map((line) => (line ? pad + line : line))].join("\n");
  });

  return `${items.join("\n")}\n`;
}

function renderTaskItem(node: AdfNode): string {
  const done = attr(node, "state") === "DONE";
  return `${done ? "[x]" : "[ ]"} ${renderChildren(node).trim()}\n`;
}

function prefixLines(text: string, prefix: string): string {
  return text
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n") + "\n";
}

function renderTable(node: AdfNode): string {
  const rows = (node.content ?? [])
    .filter((row) => row.type === "tableRow")
    .map((row) =>
      (row.content ?? []).map((cell) =>
        renderChildren(cell).replace(/\n+/g, " ").trim().replace(/\|/g, "\\|"),
      ),
    );
  const firstRow = rows[0];
  if (!firstRow) return "";

  const isHeaderRow = (node.content?.[0]?.content ?? []).some(
    (cell) => cell.type === "tableHeader",
  );
  const lines = rows.map((cells) => cells.join(" | "));
  const separator = isHeaderRow ? [firstRow.map(() => "---").join(" | ")] : [];

  return `\n${[lines[0], ...separator, ...lines.slice(1)].join("\n")}\n`;
}

function render(node: AdfNode): string {
  switch (node.type) {
    case "text":
      return renderText(node);
    case "hardBreak":
      return "\n";
    case "paragraph":
      return `${renderChildren(node)}\n`;
    case "heading": {
      const level = Number(attr(node, "level") ?? 1) || 1;
      return `\n${"#".repeat(level)} ${renderChildren(node)}\n`;
    }
    case "bulletList":
      return renderList(node, false);
    case "orderedList":
      return renderList(node, true);
    case "taskList":
      return renderChildren(node);
    case "taskItem":
      return renderTaskItem(node);
    case "decisionList":
      return renderChildren(node);
    case "decisionItem":
      return `- [decision] ${renderChildren(node).trim()}\n`;
    case "codeBlock": {
      const language = attrText(node, "language");
      return `\`\`\`${language}\n${renderChildren(node).replace(/\n+$/, "")}\n\`\`\`\n`;
    }
    case "blockquote":
      return prefixLines(renderChildren(node), "> ");
    case "panel": {
      const panelType = attrText(node, "panelType") || "info";
      return prefixLines(`[${panelType}] ${renderChildren(node).replace(/^\n+/, "")}`, "> ");
    }
    case "rule":
      return "---\n";
    case "expand":
    case "nestedExpand": {
      const title = attrText(node, "title");
      return `${title ? `▸ ${title}\n` : ""}${renderChildren(node)}`;
    }
    case "table":
      return renderTable(node);
    case "mention": {
      const name = attrText(node, "text").replace(/^@/, "");
      return name ? `@${name}` : "@(someone)";
    }
    case "emoji":
      return attrText(node, "text") || attrText(node, "shortName");
    case "date": {
      const timestamp = Number(attr(node, "timestamp"));
      return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : "";
    }
    case "status":
      return `[${attrText(node, "text")}]`;
    case "media":
    case "mediaInline":
      return renderMedia(node);
    case "mediaSingle":
    case "mediaGroup":
      return `${(node.content ?? []).map(render).join(" ")}\n`;
    // inlineCard/blockCard are a "chip" linking to another ticket/page (e.g. a link to a related ticket
    // inside the description). They have no text content, only attrs.url — without this the URL is lost entirely.
    case "inlineCard":
      return attrText(node, "url");
    case "blockCard":
    case "embedCard":
      return `${attrText(node, "url")}\n`;
    case "extension":
    case "inlineExtension":
    case "bodiedExtension": {
      // Confluence macros (Jira issue lists, includes, TOC...). The content they render is not
      // in the page body, so say a macro was there rather than dropping it without a trace.
      const key = attrText(node, "extensionKey") || "unknown";
      const body = node.type === "bodiedExtension" ? renderChildren(node) : "";
      return `[macro: ${key}]${node.type === "inlineExtension" ? "" : "\n"}${body}`;
    }
    default:
      return renderChildren(node);
  }
}

// `**bold**`, `*italic*` and `` `code` `` — the emphasis the analysis actually uses in its
// findings. Anything else (links, images, nested spans) is left as the characters that were
// written: a question posted to Jira has to read the way the report reads, and inventing a
// fuller Markdown parser here would be a second, worse one next to the renderer in report:save.
const INLINE_MARKDOWN = /\*\*(.+?)\*\*|\*(.+?)\*|`([^`]+)`/g;

/**
 * One line of Markdown as ADF inline nodes, for a comment built out of analysis text.
 * Empty in, empty out — a text node with no text is not valid ADF and Jira rejects the comment.
 */
export function inlineMarkdownToAdf(text: string): AdfNode[] {
  const nodes: AdfNode[] = [];
  let last = 0;
  const push = (value: string, mark?: string) => {
    if (!value) return;
    nodes.push({ type: "text", text: value, ...(mark ? { marks: [{ type: mark }] } : {}) });
  };
  for (const match of text.matchAll(INLINE_MARKDOWN)) {
    const [whole, bold, italic, code] = match;
    push(text.slice(last, match.index));
    if (bold !== undefined) push(bold, "strong");
    else if (italic !== undefined) push(italic, "em");
    else push(code!, "code");
    last = match.index + whole.length;
  }
  push(text.slice(last));
  return nodes;
}

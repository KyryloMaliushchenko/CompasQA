import fs from "node:fs/promises";
import path from "node:path";
import { createJiraIssue, uploadJiraAttachments } from "../skills/jira.js";
import { loadJiraConfig } from "../config.js";
import { adfToText, type AdfNode } from "../adf.js";
import { useProject } from "../projects.js";
import {
  displayBug,
  draftStatus,
  formatDraftStatus,
  validateBugReport,
  type BugInput,
} from "../bugDraft.js";
import { checkRequiredText, containsToken, harSensitiveHeaders } from "../validation.js";

const TEXT_EXTENSIONS = new Set([".har", ".json", ".txt", ".log", ".csv", ".xml"]);

async function checkAttachments(files: string[]): Promise<string[]> {
  const problems: string[] = [];

  for (const file of files) {
    let content: Buffer;
    try {
      content = await fs.readFile(file);
    } catch {
      problems.push(`attachment ${file} cannot be read`);
      continue;
    }

    const extension = path.extname(file).toLowerCase();
    if (!TEXT_EXTENSIONS.has(extension)) continue;

    const text = content.toString("utf8");

    if (extension === ".har") {
      try {
        const headers = harSensitiveHeaders(JSON.parse(text));
        if (headers.length) {
          problems.push(
            `${path.basename(file)} contains ${headers.join(", ")} values — it would publish the session to everyone who can see the ticket. ` +
              'Export it again with DevTools → Network → "Export HAR (sanitized)", or remove those headers.',
          );
          continue;
        }
      } catch {
        problems.push(`${path.basename(file)} is not valid HAR JSON`);
        continue;
      }
    }

    if (containsToken(text)) {
      problems.push(
        `${path.basename(file)} contains what looks like a bearer token or JWT — redact it before attaching.`,
      );
    }
  }

  return problems;
}

const text = (value: string) => ({ type: "text", text: value });
const para = (...content: unknown[]) => ({ type: "paragraph", content });
const heading = (level: number, value: string) => ({
  type: "heading",
  attrs: { level },
  content: [text(value)],
});
const bulletList = (items: string[]) => ({
  type: "bulletList",
  content: items.map((item) => ({ type: "listItem", content: [para(text(item))] })),
});
const orderedList = (items: string[]) => ({
  type: "orderedList",
  content: items.map((item) => ({ type: "listItem", content: [para(text(item))] })),
});

function buildDescription(bug: BugInput, baseUrl: string, attachments: string[]): AdfNode {
  const content: unknown[] = [];

  content.push(heading(3, "Environment"), para(text(bug.environment.trim())));

  if (bug.preconditions?.length) {
    content.push(heading(3, "Preconditions"), bulletList(bug.preconditions));
  }

  content.push(heading(3, "Steps to reproduce"), orderedList(bug.steps));
  content.push(heading(3, "Expected result"), para(text(bug.expected.trim())));
  content.push(heading(3, "Actual result"), para(text(bug.actual.trim())));

  if (bug.reproducibility) {
    content.push(heading(3, "Reproducibility"), para(text(bug.reproducibility)));
  }

  if (bug.isolation?.length) {
    content.push(heading(3, "Already checked"), bulletList(bug.isolation));
  }

  const evidence = [
    ...(bug.evidence ?? []),
    ...(attachments.length ? [`Attached: ${attachments.map((file) => path.basename(file)).join(", ")}`] : []),
  ];
  if (evidence.length) {
    content.push(heading(3, "Evidence"), bulletList(evidence));
  }

  if (bug.severity) {
    content.push(heading(3, "Severity assessment"), para(text(bug.severity)));
  }

  if (bug.relatedIssues?.length) {
    content.push(
      heading(3, "Related"),
      {
        type: "bulletList",
        content: bug.relatedIssues.map((key) => ({
          type: "listItem",
          content: [
            para(
              text(`${key}: `),
              { type: "inlineCard", attrs: { url: `${baseUrl}/browse/${key}` } },
            ),
          ],
        })),
      },
    );
  }

  return { type: "doc", content: content as AdfNode[] };
}

function collectFlagValues(args: string[], flag: string): string[] {
  return args.flatMap((arg, index) => (arg === flag && args[index + 1] ? [args[index + 1]!] : []));
}

async function main() {
  const args = process.argv.slice(2);
  const jsonPath = args.find((arg, index) => !arg.startsWith("--") && args[index - 1] !== "--attach");
  const dryRun = args.includes("--dry-run");
  const attachments = collectFlagValues(args, "--attach");

  if (!jsonPath) {
    console.error(
      "Usage: qa-compass jira:bug <bug.json> [--attach <file>]... [--dry-run]\n" +
        "--dry-run prints the report exactly as it would be filed — or, while facts are still\n" +
        "missing, the draft so far with its [NEEDED: …] holes listed. Nothing is created either way.",
    );
    process.exit(1);
  }

  const bug = JSON.parse(await fs.readFile(jsonPath, "utf8")) as BugInput;

  // Checked before anything else: the project decides the Atlassian site, so a draft that does not
  // name one cannot even be rendered against the right host, let alone filed.
  const projectProblem = checkRequiredText("projectKey", bug.projectKey);
  if (projectProblem) {
    console.error(`The draft names no project: ${projectProblem}`);
    process.exit(1);
  }

  // The project decides the site: links in the report and the filed issue must agree.
  useProject(bug.projectKey);
  const baseUrl = loadJiraConfig().baseUrl;

  if (dryRun) {
    // A draft is previewed before its answers exist, so the preview renders whatever is there and
    // shows the holes as holes. Refusing to print an incomplete draft is what turned the first look
    // at a thin observation into a validation error rather than into something to correct.
    const shown = displayBug(bug);
    const status = draftStatus(shown);

    console.log(
      status.blocking.length
        ? "DRAFT — nothing created. This is the report so far; the holes are marked:\n"
        : "DRY RUN — nothing created. This is the complete report as it would be filed:\n",
    );
    console.log(`Project: ${shown.projectKey} | Type: ${shown.issueType ?? "Bug"} | Priority: ${shown.priorityName ?? "(project default)"}`);
    if (shown.labels?.length) console.log(`Labels: ${shown.labels.join(", ")}`);
    if (attachments.length) console.log(`Attachments: ${attachments.map((file) => path.basename(file)).join(", ")}`);
    console.log(`\nTitle: ${shown.summary.trim()}\n`);
    console.log(adfToText(buildDescription(shown, baseUrl, attachments)).trim());

    const attachmentProblems = await checkAttachments(attachments);
    if (attachmentProblems.length) {
      console.log("\n" + "-".repeat(72));
      console.log("UNSAFE ATTACHMENTS — these would be refused:");
      attachmentProblems.forEach((problem) => console.log(`  - ${problem}`));
    }

    console.log("\n" + "-".repeat(72));
    console.log(formatDraftStatus(status));
    return;
  }

  const problems = [...validateBugReport(bug), ...(await checkAttachments(attachments))];
  if (problems.length) {
    console.error("The bug report is incomplete or unsafe — creation cancelled:");
    problems.forEach((problem) => console.error(`  - ${problem}`));
    console.error(
      "Required fields exist because without them the report comes back with questions. Get the real answer — " +
        "do not fill in a placeholder, and do not delete a [NEEDED: …] marker to get past it.",
    );
    process.exit(1);
  }

  const description = buildDescription(bug, baseUrl, attachments);

  const created = await createJiraIssue({
    projectKey: bug.projectKey,
    issueType: bug.issueType ?? "Bug",
    summary: bug.summary.trim(),
    description,
    ...(bug.priorityName ? { priorityName: bug.priorityName } : {}),
    ...(bug.labels?.length ? { labels: bug.labels } : {}),
    ...(bug.extraFields ? { extraFields: bug.extraFields } : {}),
  });

  console.log(`Created: ${created.key}`);
  console.log(`${baseUrl}/browse/${created.key}`);

  if (attachments.length) {
    try {
      const uploaded = await uploadJiraAttachments(created.key, attachments);
      console.log(`Attached: ${uploaded.join(", ")}`);
    } catch (error) {
      // The ticket exists — it must not be filed again because an upload failed.
      console.error(
        `\nThe ticket WAS created, but attaching files failed: ${error instanceof Error ? error.message : error}\n` +
          `Attach them to ${created.key} by hand; do not file the bug again.`,
      );
      process.exit(1);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import fs from "node:fs/promises";
import { savedAnalysisFile } from "../analysisFiles.js";
import { adfToText, type AdfNode } from "../adf.js";
import { countChecklistItems, extractRunChecklist, type ChecklistGroup } from "../checklist.js";
import { addJiraComment, appendToJiraIssueDescription, getJiraIssue } from "../skills/jira.js";
import { useSingleProject } from "../projects.js";

/**
 * Reports a test cycle created for a story: a comment on the story, and the cycle written into the
 * QA execution sub-task, where the tester will look for what to run.
 *
 * Both writes are skipped when the cycle key is already there, so a re-run never duplicates them —
 * a comment, unlike a field, cannot be rewritten afterwards.
 */

const USAGE = `Usage:
  qa-compass jira:report-cycle <STORY-KEY> <cycle-result.json> [--execution-subtask <KEY>]
                              [--checklist <report.md> | --no-checklist] [--dry-run]

cycle-result.json is what "qa-compass qmetry:create-cycle … --out <file>" wrote.
The run checklist is taken from the story's saved analysis (qa-compass paths analyses) unless --checklist names
another report; it is written into the QA execution sub-task, never into the comment.`;

/** The shape qmetry:create-cycle --out writes. */
interface CycleResult {
  project: string;
  cycle: { id: string; key: string; summary: string; url: string | null };
  testPlan: { key: string; summary: string; url: string | null; created: boolean; linked: boolean } | null;
  linked: string[];
  notLinked: string[];
  /** What the cycle really holds; absent in files written before this was recorded. */
  inCycle?: string[];
  addedByIssueLink?: string[];
  linkedToIssues: string[];
  plannedStartDate: string | null;
  plannedEndDate: string | null;
}

const text = (value: string): AdfNode => ({ type: "text", text: value });

function link(label: string, url: string | null): AdfNode[] {
  return url ? [text(`${label}: `), { type: "inlineCard", attrs: { url } }] : [text(`${label} (no link — the project profile has no QMetry app path)`)];
}

function bullets(items: AdfNode[][]): AdfNode {
  return {
    type: "bulletList",
    content: items.map((content) => ({ type: "listItem", content: [{ type: "paragraph", content }] })),
  };
}

function cycleFacts(result: CycleResult, executionSubtask?: string): AdfNode[][] {
  // The cycle's real contents, which the issue link may have grown beyond what was asked for.
  const total = result.inCycle?.length ?? result.linked.length;
  const added = result.addedByIssueLink ?? [];
  const facts: AdfNode[][] = [
    [
      text(
        `${total} test case(s) in the cycle` +
          (added.length
            ? ` — ${result.linked.length} created for this run, plus ${added.length} already linked to the story` +
              " (QMetry adds those when the cycle is linked to the issue)"
            : ""),
      ),
    ],
  ];
  if (result.notLinked.length) {
    facts.push([text(`NOT in the cycle: ${result.notLinked.join(", ")} — link them in QMetry before the run`)]);
  }
  if (result.plannedStartDate || result.plannedEndDate) {
    facts.push([text(`Planned: ${result.plannedStartDate ?? "—"} … ${result.plannedEndDate ?? "—"}`)]);
  }
  if (executionSubtask) facts.push([text(`To be executed under ${executionSubtask}`)]);
  return facts;
}

/**
 * The two objects the comment exists for, each on its own line with its link: the cycle to run and
 * the plan it belongs to. A reader of the story should not have to open QMetry to find either.
 */
function headline(result: CycleResult): AdfNode[] {
  return [
    {
      type: "paragraph",
      content: link(`Test cycle ${result.cycle.key} — ${result.cycle.summary}`, result.cycle.url),
    },
    {
      type: "paragraph",
      content: result.testPlan
        ? [
            ...link(`Test plan ${result.testPlan.key} — ${result.testPlan.summary}`, result.testPlan.url),
            ...(result.testPlan.linked ? [] : [text(" — the cycle is NOT in it yet")]),
          ]
        : [text("No test plan: this cycle stands on its own.")],
    },
  ];
}

function storyComment(result: CycleResult, executionSubtask?: string): AdfNode[] {
  return [
    {
      type: "heading",
      attrs: { level: 3 },
      content: [text(`Test cycle ${result.cycle.key} created for this story`)],
    },
    ...headline(result),
    bullets(cycleFacts(result, executionSubtask)),
    {
      type: "paragraph",
      content: [text("The cycle holds only this story's test cases. Results are reported here once it has been executed.")],
    },
  ];
}

function subtaskSection(result: CycleResult, storyKey: string, checklist: ChecklistGroup[]): AdfNode[] {
  return [
    { type: "heading", attrs: { level: 3 }, content: [text("Test cycle to execute")] },
    ...headline(result),
    bullets([...cycleFacts(result), [text(`Story: ${storyKey}`)]]),
    ...checklistSection(checklist),
  ];
}

/**
 * The analysis' run checklist: the checks that are deliberately not test cases, so they exist
 * nowhere in QMetry and would be lost if they were not written here. Empty checklists add nothing
 * — a ticket whose cases cover everything is a normal outcome.
 */
function checklistSection(checklist: ChecklistGroup[]): AdfNode[] {
  if (!checklist.length) return [];

  const nodes: AdfNode[] = [
    { type: "heading", attrs: { level: 3 }, content: [text("Checks that are not test cases")] },
  ];
  for (const group of checklist) {
    if (group.title) {
      nodes.push({ type: "paragraph", content: [{ ...text(group.title), marks: [{ type: "strong" }] }] });
    }
    nodes.push(bullets(group.items.map((item) => [text(item)])));
  }
  return nodes;
}

/**
 * The checklist of the story's analysis. Missing is normal — the report folder is personal, so the
 * tester who creates the cycle may not be the one who analysed the ticket — and never an error:
 * the cycle report is the thing being written, the checklist only travels with it.
 */
async function readChecklist(reportPath: string): Promise<ChecklistGroup[]> {
  let markdown: string;
  try {
    markdown = await fs.readFile(reportPath, "utf8");
  } catch {
    console.log(`No analysis at ${reportPath} — the sub-task gets the cycle without a checklist.`);
    return [];
  }

  const checklist = extractRunChecklist(markdown);
  console.log(
    checklist.length
      ? `Checklist: ${countChecklistItems(checklist)} item(s) from ${reportPath}`
      : `${reportPath} has no run checklist — the sub-task gets the cycle alone.`,
  );
  return checklist;
}

async function main() {
  const args = process.argv.slice(2);
  const valueOf = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const positional = args.filter(
    (arg, index) => !arg.startsWith("--") && !["--execution-subtask", "--checklist"].includes(args[index - 1] ?? ""),
  );
  const [storyKey, resultPath] = positional;
  const executionSubtask = valueOf("--execution-subtask");
  const dryRun = args.includes("--dry-run");

  if (!storyKey || !resultPath) {
    console.error(USAGE);
    process.exit(1);
  }

  const result = JSON.parse(await fs.readFile(resultPath, "utf8")) as CycleResult;
  if (!result?.cycle?.key) {
    console.error(`${resultPath} does not look like a cycle result file (no cycle.key).`);
    process.exit(1);
  }

  // One story, one cycle, one project — a key from another project would write to the wrong ticket.
  useSingleProject([storyKey, ...(executionSubtask ? [executionSubtask] : []), result.cycle.key]);

  const checklist =
    args.includes("--no-checklist") || !executionSubtask
      ? []
      : await readChecklist(valueOf("--checklist") ?? savedAnalysisFile(storyKey, "md"));

  const comment = storyComment(result, executionSubtask);
  const section = executionSubtask ? subtaskSection(result, storyKey, checklist) : null;

  if (dryRun) {
    console.log(`--- comment on ${storyKey} ---\n${adfToText({ type: "doc", content: comment })}`);
    if (section) {
      console.log(`--- appended to the description of ${executionSubtask} ---\n${adfToText({ type: "doc", content: section })}`);
    }
    console.log("\nDRY RUN — nothing was written to Jira.");
    return;
  }

  const story = await getJiraIssue(storyKey);
  if (story.comments.some((existing) => existing.text.includes(result.cycle.key))) {
    console.log(`${storyKey} already has a comment mentioning ${result.cycle.key} — not commenting again.`);
  } else {
    const posted = await addJiraComment(storyKey, comment);
    console.log(`Commented on ${storyKey}: ${posted.url}`);
  }

  if (executionSubtask && section) {
    const subtask = await getJiraIssue(executionSubtask);
    if (subtask.description.includes(result.cycle.key)) {
      console.log(`${executionSubtask} already names ${result.cycle.key} — its description was left alone.`);
    } else {
      await appendToJiraIssueDescription(executionSubtask, section);
      console.log(`Added the cycle to the description of ${executionSubtask}.`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

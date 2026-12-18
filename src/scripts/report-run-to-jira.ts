import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { adfToText, type AdfNode } from "../adf.js";
import { addJiraComment, getJiraIssue, uploadJiraAttachments } from "../skills/jira.js";
import { useSingleProject } from "../projects.js";
import { renderRunReport, type RunResults } from "../report/runReport.js";

/**
 * Comments the result of an executed test cycle on the story, and on the QA execution sub-task
 * when one is named.
 *
 * The comment states what the executions say and nothing else: counts per result, the cases that
 * did not pass with the bugs linked to them, and — explicitly — how many cases were never executed.
 * A run with unexecuted cases is never reported as a pass, which is the one thing a reader of the
 * story will take from this comment.
 *
 * Both issues get the same comment and their own copy of the report, built once so the numbers
 * cannot drift apart. The sub-task is where the person who ran the cycle works, and an attachment
 * lives on one issue only — a reader of the sub-task would otherwise have to know to open the
 * story. Each issue is judged on its own: the story may already carry this result while the
 * sub-task does not.
 */

const USAGE = `Usage: qa-compass jira:report-run <STORY-KEY> <results.json> [--execution-subtask <KEY>]
                             [--no-report] [--report-out <dir>] [--dry-run]

results.json is what "qa-compass qmetry:cycle-results <CYCLE-KEY> --out <file>" wrote.
Unless --no-report is given, the HTML test report is rendered and attached beside the comment;
--dry-run writes it locally so it can be read before anything is sent.
--execution-subtask reports the same result on the "[QA] Execute Test cases for …" sub-task too.`;

const text = (value: string): AdfNode => ({ type: "text", text: value });
const strong = (value: string): AdfNode => ({ type: "text", text: value, marks: [{ type: "strong" }] });

/** The one line a re-run compares against: same cycle, same numbers means nothing new to say. */
function headline(results: RunResults): string {
  const counts = results.summary.byResult.map((entry) => `${entry.count} ${entry.name}`).join(", ");
  return `${results.cycle.key}: ${counts} (of ${results.summary.total})`;
}

function comment(results: RunResults, attachedAs: string | null): AdfNode[] {
  const { summary, executions, cycle } = results;
  const notPassed = executions.filter((execution) => execution.result !== "Pass" && execution.result !== "Not Executed");

  const nodes: AdfNode[] = [
    { type: "heading", attrs: { level: 3 }, content: [text(`Test run result — ${cycle.key}`)] },
    {
      type: "paragraph",
      content: [
        text(`${cycle.summary} `),
        ...(cycle.url ? [{ type: "inlineCard" as const, attrs: { url: cycle.url } }] : []),
      ],
    },
    { type: "paragraph", content: [strong(headline(results))] },
  ];

  const executedBy = results.executedBy ?? [];
  if (executedBy.length) {
    // Several people on one cycle is normal; the count says who did how much of it.
    const who =
      executedBy.length === 1
        ? executedBy[0]!.name
        : executedBy.map((entry) => `${entry.name} (${entry.count})`).join(", ");
    const when = summary.executedOn
      ? summary.executedOn.first === summary.executedOn.last
        ? ` on ${summary.executedOn.first}`
        : ` between ${summary.executedOn.first} and ${summary.executedOn.last}`
      : "";
    nodes.push({ type: "paragraph", content: [text(`Executed by ${who}${when}.`)] });
  }

  if (!summary.complete) {
    nodes.push({
      type: "panel",
      attrs: { panelType: "warning" },
      content: [
        {
          type: "paragraph",
          content: [
            text(
              `${summary.notExecuted} of ${summary.total} test case(s) were never executed. ` +
                "This run does not cover them — they are not passes.",
            ),
          ],
        },
      ],
    });
  }

  if (notPassed.length) {
    nodes.push({ type: "paragraph", content: [strong("Did not pass")] });
    nodes.push({
      type: "bulletList",
      content: notPassed.map((execution) => {
        const bugs = summary.defects.filter((defect) => defect.testCaseKeys.includes(execution.key));
        return {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [
                text(`${execution.result} — ${execution.key} ${execution.summary}`),
                ...(bugs.length
                  ? [text(` → ${bugs.map((bug) => `${bug.key} [${bug.status ?? "?"}]`).join(", ")}`)]
                  : [text(" → no bug linked to this execution")]),
              ],
            },
          ],
        };
      }),
    });
  }

  if (summary.defects.length) {
    nodes.push({ type: "paragraph", content: [strong(`Bugs found in this run (${summary.defects.length})`)] });
    nodes.push({
      type: "bulletList",
      content: summary.defects.map((defect) => ({
        type: "listItem",
        content: [
          {
            type: "paragraph",
            content: [text(`${defect.key} [${defect.status ?? "?"}] ${defect.summary} — from ${defect.testCaseKeys.join(", ")}`)],
          },
        ],
      })),
    });
  }

  if (summary.failedWithoutDefect.length) {
    nodes.push({
      type: "paragraph",
      content: [
        text(
          `Failed with no bug linked: ${summary.failedWithoutDefect.join(", ")}. ` +
            "Either the bug is not filed yet, or it is filed but not linked to the execution.",
        ),
      ],
    });
  }

  if (attachedAs) {
    nodes.push({
      type: "paragraph",
      content: [text(`Full report attached to this issue: ${attachedAs} — the result of every case, and the bugs linked to them.`)],
    });
  }

  nodes.push({
    type: "paragraph",
    content: [
      text(
        `Read from QMetry on ${results.readAt.slice(0, 10)}; the cycle's own status there is "${cycle.status ?? "—"}".`,
      ),
    ],
  });

  return nodes;
}

/**
 * Posts the result on one issue: attachment first, so the comment can name a file that is really
 * there. The duplicate check comes before the upload — an attachment is a POST that cannot be taken
 * back, and re-running the command must not grow a pile of identical reports.
 */
async function reportTo(
  issueKey: string,
  results: RunResults,
  reportPath: string | null,
): Promise<void> {
  const issue = await getJiraIssue(issueKey);
  if (issue.comments.some((existing) => existing.text.includes(headline(results)))) {
    console.log(`${issueKey} already reports exactly this result — nothing commented there.`);
    return;
  }
  const earlier = issue.comments.filter((existing) =>
    existing.text.includes(`Test run result — ${results.cycle.key}`),
  );

  // A failed upload is reported and does not stop the comment — the numbers matter more than the file.
  let attachedAs: string | null = null;
  if (reportPath) {
    try {
      const [uploaded] = await uploadJiraAttachments(issueKey, [reportPath]);
      attachedAs = uploaded ?? null;
      console.log(`Attached to ${issueKey}: ${attachedAs}`);
    } catch (error) {
      console.error(`Attaching the report to ${issueKey} failed: ${error instanceof Error ? error.message : error}`);
      console.error(`The file is at ${reportPath} — attach it by hand if you want it there.`);
    }
  }

  const posted = await addJiraComment(issueKey, comment(results, attachedAs));
  console.log(
    `Commented on ${issueKey}: ${posted.url}` +
      (earlier.length ? ` (${earlier.length} earlier report(s) of this cycle stay above it)` : ""),
  );
}

async function main() {
  const args = process.argv.slice(2);
  const VALUE_FLAGS = ["--report-out", "--execution-subtask"];
  const [storyKey, resultsPath] = args.filter(
    (arg, index) => !arg.startsWith("--") && !VALUE_FLAGS.includes(args[index - 1] ?? ""),
  );
  const dryRun = args.includes("--dry-run");
  const noReport = args.includes("--no-report");
  const reportDir = args.includes("--report-out") ? args[args.indexOf("--report-out") + 1]! : os.tmpdir();
  const executionSubtask = args.includes("--execution-subtask")
    ? args[args.indexOf("--execution-subtask") + 1]
    : undefined;
  if (args.includes("--execution-subtask") && (!executionSubtask || executionSubtask.startsWith("--"))) {
    console.error("--execution-subtask needs an issue key.");
    process.exit(1);
  }

  if (!storyKey || !resultsPath) {
    console.error(USAGE);
    process.exit(1);
  }

  const results = JSON.parse(await fs.readFile(resultsPath, "utf8")) as RunResults;
  if (!results?.cycle?.key || !results?.summary) {
    console.error(`${resultsPath} does not look like a cycle results file (no cycle.key / summary).`);
    process.exit(1);
  }
  if (results.summary.total === 0) {
    console.error(`${results.cycle.key} has no test cases — nothing to report.`);
    process.exit(1);
  }

  // One story, one sub-task, one cycle, one project — a key from another project would write to
  // the wrong ticket.
  useSingleProject([storyKey, ...(executionSubtask ? [executionSubtask] : []), results.cycle.key]);

  // The report is written locally first, in the dry run too: a report nobody could read before it
  // was attached would be approved blind.
  let reportPath: string | null = null;
  if (!noReport) {
    reportPath = path.join(reportDir, `${results.cycle.key}-run-report.html`);
    await fs.writeFile(reportPath, renderRunReport(results), "utf8");
    console.log(`Test report: ${reportPath}`);
  }

  const targets = [storyKey, ...(executionSubtask ? [executionSubtask] : [])];

  if (dryRun) {
    const nodes = comment(results, reportPath ? path.basename(reportPath) : null);
    console.log(`--- comment on ${targets.join(" and ")} ---\n${adfToText({ type: "doc", content: nodes })}`);
    if (reportPath) {
      console.log(`\nThe report would be attached to ${targets.join(" and ")}.`);
      console.log("\nDRY RUN — nothing was written to Jira. The report above exists only on this machine.");
    } else {
      console.log("\nDRY RUN — nothing was written to Jira.");
    }
    return;
  }

  // Re-reporting the same numbers would just repeat the comment; reporting new ones is an update.
  // Each target is judged separately: the story may already have the result while the sub-task,
  // added to the command later, does not.
  for (const target of targets) {
    await reportTo(target, results, reportPath);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import { escapeHtml } from "./markdown.js";
import type { CycleRunSummary, QMetryCycleExecution, QMetryExecutionCount } from "../skills/qmetry.js";

/**
 * The HTML test report of an executed cycle — one self-contained file, attached to the story
 * beside the comment that reports the run.
 *
 * QMetry has no API that produces a report document: the only export endpoint
 * (`POST /gadgets/{filterId}/export-report`) needs a filter id copied from its UI by hand and
 * answers 202 with a task to poll on an undocumented route. So the report is rendered here, from
 * the executions and defects that `qmetry:cycle-results` already reads — and it carries QMetry's
 * own per-result counts beside the ones computed from the executions, because a disagreement
 * between the two is exactly the thing a reader needs to see rather than a number picked for them.
 *
 * The file is standalone on purpose (styles inline, no links to the repo's stylesheets): it is
 * uploaded to Jira, where nothing else of this repository exists.
 */

export interface RunResults {
  project: string;
  readAt: string;
  cycle: {
    key: string;
    summary: string;
    folder: string | null;
    status: string | null;
    url: string | null;
  };
  requirements: string[];
  summary: CycleRunSummary;
  /** Account ids resolved to names by qmetry:cycle-results; absent in older files. */
  executedBy?: { name: string; count: number }[];
  /** QMetry's own count per result; absent in files written before it was read. */
  qmetrySummary?: QMetryExecutionCount[];
  executions: QMetryCycleExecution[];
}

const STYLE = `
:root { color-scheme: light }
* { box-sizing: border-box }
body { margin: 0; padding: 40px 32px 64px; background: #f5f3ee; color: #172033;
  font: 15px/1.5 -apple-system, "Segoe UI", Roboto, Arial, sans-serif }
main { max-width: 960px; margin: 0 auto }
h1 { font-size: 26px; margin: 0 0 4px }
h2 { font-size: 18px; margin: 32px 0 12px; padding-bottom: 6px; border-bottom: 1px solid #dedad0 }
p { margin: 8px 0 }
a { color: #b4501c }
.sub { color: #6a707a; margin: 0 0 20px }
.counts { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 }
.count { background: #fcfbf8; border: 1px solid #dedad0; border-radius: 10px; padding: 10px 16px; min-width: 120px }
.count b { display: block; font-size: 24px; line-height: 1.2 }
.pass b { color: #14892c }
.fail b { color: #b4281c }
.none b { color: #8a6d1c }
.warn { background: #fff6e6; border: 1px solid #e0c88a; border-radius: 10px; padding: 12px 16px; margin: 16px 0 }
.bad { background: #fdeceb; border-color: #e0a09a }
table { border-collapse: collapse; width: 100%; margin: 8px 0 }
th, td { border: 1px solid #dedad0; padding: 8px 10px; text-align: left; vertical-align: top }
th { background: #efece4; font-weight: 600 }
td.result { white-space: nowrap; font-weight: 600 }
.r-pass { color: #14892c }
.r-fail { color: #b4281c }
.r-none { color: #8a6d1c }
footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #dedad0; color: #6a707a; font-size: 13px }
`;

function resultClass(result: string): string {
  if (result === "Pass") return "r-pass";
  if (result === "Fail") return "r-fail";
  if (result === "Not Executed") return "r-none";
  return "";
}

function countClass(name: string): string {
  if (name === "Pass") return "pass";
  if (name === "Fail") return "fail";
  if (name === "Not Executed") return "none";
  return "";
}

function link(url: string | null, label: string): string {
  return url ? `<a href="${escapeHtml(url)}">${escapeHtml(label)}</a>` : escapeHtml(label);
}

/**
 * Where QMetry's own summary disagrees with the executions, as sentences. Empty when they agree
 * or when the file predates the summary being read — never a silent reconciliation.
 */
export function compareWithQMetryCounts(results: RunResults): string[] {
  const qmetry = results.qmetrySummary;
  if (!qmetry?.length) return [];

  const ours = new Map(results.summary.byResult.map((entry) => [entry.name, entry.count]));
  const theirs = new Map(qmetry.map((entry) => [entry.result, entry.count]));
  const differences: string[] = [];

  for (const name of new Set([...ours.keys(), ...theirs.keys()])) {
    const mine = ours.get(name) ?? 0;
    const other = theirs.get(name) ?? 0;
    if (mine !== other) {
      differences.push(`${name}: ${mine} from the executions, ${other} in QMetry's own summary`);
    }
  }
  return differences;
}

export function renderRunReport(results: RunResults): string {
  const { cycle, summary, executions } = results;
  const notPassed = executions.filter((execution) => execution.result !== "Pass");
  const differences = compareWithQMetryCounts(results);
  const executedBy = results.executedBy ?? [];

  const when = summary.executedOn
    ? summary.executedOn.first === summary.executedOn.last
      ? ` on ${summary.executedOn.first}`
      : ` between ${summary.executedOn.first} and ${summary.executedOn.last}`
    : "";

  const parts: string[] = [
    `<h1>${escapeHtml(cycle.key)} — ${escapeHtml(cycle.summary)}</h1>`,
    `<p class="sub">Test run report · project ${escapeHtml(results.project)}` +
      (cycle.folder ? ` · folder ${escapeHtml(cycle.folder)}` : "") +
      ` · ${link(cycle.url, "open the cycle in QMetry")}</p>`,
    `<div class="counts">` +
      `<div class="count"><b>${summary.total}</b>test cases</div>` +
      summary.byResult
        .map(
          (entry) =>
            `<div class="count ${countClass(entry.name)}"><b>${entry.count}</b>${escapeHtml(entry.name)}</div>`,
        )
        .join("") +
      `</div>`,
  ];

  if (!summary.complete) {
    parts.push(
      `<p class="warn bad"><b>Not a complete run.</b> ${summary.notExecuted} of ${summary.total} test case(s) were ` +
        `never executed. They are not passes — this report does not cover them.</p>`,
    );
  }

  if (differences.length) {
    parts.push(
      `<p class="warn"><b>QMetry's own summary differs from the executions:</b> ${escapeHtml(differences.join("; "))}. ` +
        `The per-case table below comes from the executions.</p>`,
    );
  }

  if (executedBy.length) {
    const who = executedBy.map((entry) => `${entry.name} (${entry.count})`).join(", ");
    parts.push(`<p>Executed by ${escapeHtml(who)}${escapeHtml(when)}.</p>`);
  }

  parts.push(
    `<p>Covers: ${results.requirements.length ? escapeHtml(results.requirements.join(", ")) : "no Jira issue linked to this cycle"}.</p>`,
  );

  parts.push(`<h2>Result per test case</h2>`);
  parts.push(
    `<table><tr><th>Test case</th><th>Summary</th><th>Result</th><th>Bugs</th></tr>` +
      executions
        .map((execution) => {
          const bugs = summary.defects.filter((defect) => defect.testCaseKeys.includes(execution.key));
          return (
            `<tr><td>${escapeHtml(execution.key)}</td>` +
            `<td>${escapeHtml(execution.summary)}</td>` +
            `<td class="result ${resultClass(execution.result)}">${escapeHtml(execution.result)}</td>` +
            `<td>${bugs.map((bug) => `${escapeHtml(bug.key)} [${escapeHtml(bug.status ?? "?")}]`).join(", ")}</td></tr>`
          );
        })
        .join("") +
      `</table>`,
  );

  if (summary.defects.length) {
    parts.push(`<h2>Bugs linked during the run (${summary.defects.length})</h2>`);
    parts.push(
      `<table><tr><th>Bug</th><th>Status</th><th>Summary</th><th>From</th></tr>` +
        summary.defects
          .map(
            (defect) =>
              `<tr><td>${escapeHtml(defect.key)}</td><td>${escapeHtml(defect.status ?? "?")}</td>` +
              `<td>${escapeHtml(defect.summary)}</td><td>${escapeHtml(defect.testCaseKeys.join(", "))}</td></tr>`,
          )
          .join("") +
        `</table>`,
    );
  } else if (notPassed.length) {
    parts.push(`<h2>Bugs linked during the run</h2><p>None — nothing was linked to these executions.</p>`);
  }

  if (summary.failedWithoutDefect.length) {
    parts.push(
      `<p class="warn bad"><b>Failed with no bug linked:</b> ${escapeHtml(summary.failedWithoutDefect.join(", "))}. ` +
        `Either the bug is not filed yet, or it is filed but not linked to the execution.</p>`,
    );
  }

  parts.push(
    `<footer>Read from QMetry on ${escapeHtml(results.readAt.slice(0, 10))}; the cycle's own status there is ` +
      `"${escapeHtml(cycle.status ?? "—")}", which is set by hand and is not what these numbers come from.</footer>`,
  );

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(cycle.key)} — test run report</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${parts.join("\n")}
</main>
</body>
</html>
`;
}

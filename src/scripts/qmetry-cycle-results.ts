import fs from "node:fs/promises";
import { getJiraUserDisplayName } from "../skills/jira.js";
import { qmetryEntityUrl, requireQMetry, useSingleProject } from "../projects.js";
import { compareWithQMetryCounts } from "../report/runReport.js";
import {
  getQMetryCycleDefects,
  getQMetryCycleExecutionSummary,
  getQMetryCycleExecutions,
  getQMetryCycleRequirementKeys,
  getQMetryTestCycle,
  summariseCycleRun,
} from "../skills/qmetry.js";

/**
 * Reads what a test cycle's execution actually produced: the result per test case, the bugs linked
 * during the run, and the issues the cycle covers. Read-only — it never changes anything in QMetry.
 *
 * The numbers come from the executions themselves rather than from the cycle's status, because a
 * cycle is often left "In Progress" after the run, and "Done" is set by hand.
 */

const USAGE = `Usage: qa-compass qmetry:cycle-results <CYCLE-KEY> [--out results.json]`;

async function main() {
  const args = process.argv.slice(2);
  const cycleKey = args.find((arg) => !arg.startsWith("--") && args[args.indexOf(arg) - 1] !== "--out");
  const outPath = args.includes("--out") ? args[args.indexOf("--out") + 1] : undefined;

  if (!cycleKey) {
    console.error(USAGE);
    process.exit(1);
  }

  const project = useSingleProject([cycleKey]);
  requireQMetry(project);

  const cycle = await getQMetryTestCycle(cycleKey);
  const [executions, defects, requirements, qmetrySummary] = await Promise.all([
    getQMetryCycleExecutions(cycle.id),
    getQMetryCycleDefects(cycle.id),
    getQMetryCycleRequirementKeys(cycle.id),
    // QMetry's own count per result, kept beside ours rather than instead of it: the report states
    // a disagreement between the two instead of quietly preferring one.
    getQMetryCycleExecutionSummary(cycle.id),
  ]);
  const summary = summariseCycleRun(executions, defects);

  // QMetry records the executor as an Atlassian account id; a report needs the person's name.
  const executedBy = await Promise.all(
    summary.executedBy.map(async (entry) => ({
      name: (await getJiraUserDisplayName(entry.accountId)) ?? `(unknown account ${entry.accountId.slice(0, 8)}…)`,
      count: entry.count,
    })),
  );

  const result = {
    project: project.key,
    readAt: new Date().toISOString(),
    cycle: {
      id: cycle.id,
      key: cycle.key,
      summary: cycle.summary,
      folder: cycle.folderName,
      status: cycle.status,
      plannedStartDate: cycle.plannedStartDate,
      plannedEndDate: cycle.plannedEndDate,
      url: qmetryEntityUrl(project, "TestCycleDetail", cycle.id),
    },
    requirements,
    summary,
    qmetrySummary,
    executedBy,
    executions,
    defects,
  };

  console.log(`${cycle.key} — ${cycle.summary}`);
  console.log(`Folder: ${cycle.folderName ?? "—"} | cycle status in QMetry: ${cycle.status ?? "—"}`);
  console.log(`Covers: ${requirements.join(", ") || "no Jira issue linked"}`);
  console.log(
    `\n${summary.total} test case(s): ` +
      summary.byResult.map((entry) => `${entry.count} ${entry.name}`).join(", "),
  );
  const differences = compareWithQMetryCounts({ summary, qmetrySummary } as Parameters<typeof compareWithQMetryCounts>[0]);
  if (differences.length) {
    console.log(`QMetry's own summary differs: ${differences.join("; ")}`);
  }
  console.log(
    summary.complete
      ? "Every case has a result."
      : `NOT a complete run: ${summary.notExecuted} case(s) were never executed — they are not passes.`,
  );
  if (executedBy.length) {
    console.log(
      `Executed by ${executedBy.map((entry) => `${entry.name} (${entry.count})`).join(", ")}` +
        (summary.executedOn
          ? summary.executedOn.first === summary.executedOn.last
            ? ` on ${summary.executedOn.first}`
            : ` between ${summary.executedOn.first} and ${summary.executedOn.last}`
          : ""),
    );
  }

  if (summary.failed || summary.other) {
    console.log("\nNot passed:");
    for (const execution of executions.filter((item) => item.result !== "Pass" && item.result !== "Not Executed")) {
      const bugs = summary.defects.filter((defect) => defect.testCaseKeys.includes(execution.key));
      console.log(
        `  ${execution.result.padEnd(8)} ${execution.key}  ${execution.summary}` +
          (bugs.length ? `  → ${bugs.map((bug) => `${bug.key} (${bug.status ?? "?"})`).join(", ")}` : ""),
      );
    }
  }

  if (summary.failedWithoutDefect.length) {
    console.log(
      `\nFailed with no bug linked in this cycle: ${summary.failedWithoutDefect.join(", ")} — ` +
        "either the bug was never filed, or it was filed without being linked to the execution.",
    );
  }

  if (summary.defects.length) {
    console.log("\nBugs linked during the run:");
    for (const defect of summary.defects) {
      console.log(`  ${defect.key} [${defect.status ?? "?"}] ${defect.summary} (from ${defect.testCaseKeys.join(", ")})`);
    }
  }

  if (outPath) {
    await fs.writeFile(outPath, JSON.stringify(result, null, 2), "utf8");
    console.log(`\nResults: ${outPath}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

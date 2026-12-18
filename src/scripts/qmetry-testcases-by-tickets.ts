import { requireQMetry, useSingleProject } from "../projects.js";
import { getJiraIssue } from "../skills/jira.js";
import {
  findQMetryFolderPathById,
  getQMetryTestCaseFolders,
  searchQMetryTestCases,
  searchQMetryTestCasesByTicket,
  type QMetryFoundTestCase,
} from "../skills/qmetry.js";

/**
 * Statuses that keep a case out of a regression run: "Outdated" is the team's status for a
 * case whose functionality changed or disappeared; the review statuses mark drafts that
 * nobody has approved yet. They are listed, never silently dropped.
 */
const EXCLUDED_STATUSES = new Set(["outdated"]);
const DRAFT_STATUSES = new Set(["pending review", "under review"]);

function statusOf(testCase: QMetryFoundTestCase): string {
  return testCase.status?.name ?? "(no status)";
}

function line(testCase: QMetryFoundTestCase): string {
  const priority = testCase.priority?.name ? `[${testCase.priority.name}]`.padEnd(9) : "".padEnd(9);
  const status = statusOf(testCase);
  const flag = EXCLUDED_STATUSES.has(status.toLowerCase())
    ? "  << OUTDATED"
    : DRAFT_STATUSES.has(status.toLowerCase())
      ? `  << draft (${status})`
      : "";
  return `    ${testCase.key.padEnd(14)} ${priority} ${testCase.summary ?? ""}${flag}`;
}

/** For a ticket without linked cases: what kind of ticket it is, and where its cases might live instead. */
async function zeroCoverageHint(ticketKey: string): Promise<string[]> {
  try {
    const issue = await getJiraIssue(ticketKey);
    const referenced = [
      ...new Set(`${issue.description}\n${issue.acceptanceCriteria}`.match(/\b[A-Z][A-Z0-9]+-\d+\b/g) ?? []),
    ].filter((key) => key !== ticketKey);
    const hints = [`${issue.issueType}, ${issue.status}: ${issue.summary}`];
    if (issue.parent) hints.push(`parent: ${issue.parent.key} — ${issue.parent.summary}`);
    if (referenced.length) hints.push(`tickets referenced in its text: ${referenced.join(", ")}`);
    if (/bug/i.test(issue.issueType)) {
      hints.push("a bug rarely has cases of its own — the regression cases usually belong to the story it came from");
    }
    return hints;
  } catch (error) {
    return [`could not read the ticket from Jira: ${error instanceof Error ? error.message : error}`];
  }
}

async function main() {
  const ticketKeys = process.argv.slice(2).filter((arg) => /^[A-Z][A-Z0-9]+-\d+$/i.test(arg));
  const withSiblings = process.argv.includes("--siblings");
  const regressionOnly = process.argv.includes("--regression-only");

  if (!ticketKeys.length) {
    console.error(
      "Usage: qa-compass qmetry:by-tickets PROJ-5007 PROJ-5002 [--siblings [--regression-only]]\n" +
        "--siblings         additionally shows other cases in the same folders (regression candidates by area)\n" +
        '--regression-only  limits those neighbours to cases marked "Regression Test Case: YES"',
    );
    process.exit(1);
  }

  // The tickets' own QMetry project. Searching PROJ's project for OTHER-28 (a key from another
  // site) returned every PROJ case instead of none, so the project is never assumed.
  const project = useSingleProject(ticketKeys);
  const qmetry = requireQMetry(project);
  const projectId = qmetry.projectId;
  console.log(`Project ${project.key} — QMetry project ${projectId}`);

  // The search cannot return custom fields (it answers 400), but it can filter by them.
  const regressionField = qmetry.fields.regressionTestCase;
  const regressionYes = regressionField
    ? Object.entries(regressionField.values).find(([name]) => name.toLowerCase() === "yes")?.[1]
    : undefined;
  if (regressionOnly && (!regressionField || regressionYes === undefined)) {
    console.error(`--regression-only needs a Regression Test Case field with a YES option; projects/${project.key}.json has none.`);
    process.exit(1);
  }
  const regressionFilter =
    regressionOnly && regressionField
      ? { customFields: [{ id: regressionField.id, value: String(regressionYes) }] }
      : {};

  const tree = await getQMetryTestCaseFolders(projectId);
  const seen = new Map<string, { testCase: QMetryFoundTestCase; tickets: string[] }>();
  const touchedFolders = new Map<number, string>();
  const zeroCoverage: string[] = [];

  for (const ticketKey of ticketKeys) {
    // One ticket at a time, so it stays known which case belongs to which ticket.
    const testCases = await searchQMetryTestCasesByTicket(projectId, ticketKey);
    console.log(`\n=== ${ticketKey} — test cases: ${testCases.length} ===`);

    if (!testCases.length) {
      zeroCoverage.push(ticketKey);
      console.log("  (no linked cases — untested, or the cases exist but were never linked)");
      for (const hint of await zeroCoverageHint(ticketKey)) console.log(`  ${hint}`);
      continue;
    }

    const byFolder = new Map<string, QMetryFoundTestCase[]>();
    for (const testCase of testCases) {
      const folder = testCase.folders?.[0];
      const path = folder
        ? (findQMetryFolderPathById(tree, folder.id) ?? folder.name)
        : "(no folder)";
      if (folder) touchedFolders.set(folder.id, path);
      if (!byFolder.has(path)) byFolder.set(path, []);
      byFolder.get(path)!.push(testCase);

      const entry = seen.get(testCase.key) ?? { testCase, tickets: [] };
      entry.tickets.push(ticketKey);
      seen.set(testCase.key, entry);
    }

    for (const [path, items] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) {
      console.log(`\n  ${path}  (${items.length})`);
      items.forEach((item) => console.log(line(item)));
    }
  }

  if (withSiblings && touchedFolders.size) {
    console.log(`\n\n=== Neighboring cases in affected areas${regressionOnly ? " (Regression Test Case: YES only)" : ""} ===`);
    console.log("(not linked to release tickets, but live in the same folders)\n");

    for (const [folderId, path] of touchedFolders) {
      const siblings = (
        await searchQMetryTestCases(projectId, { folderId, withChild: true, ...regressionFilter })
      ).filter(
        (item) => !seen.has(item.key),
      );
      if (!siblings.length) continue;

      console.log(`  ${path}  (+${siblings.length})`);
      siblings.forEach((item) => console.log(line(item)));
      console.log();
    }
  }

  const unique = [...seen.values()];
  const byStatus = new Map<string, number>();
  for (const { testCase } of unique) byStatus.set(statusOf(testCase), (byStatus.get(statusOf(testCase)) ?? 0) + 1);
  const outdated = unique.filter(({ testCase }) => EXCLUDED_STATUSES.has(statusOf(testCase).toLowerCase()));
  const shared = unique.filter(({ tickets }) => tickets.length > 1);

  console.log(`\n\n=== Summary ===`);
  console.log(`Tickets: ${ticketKeys.length} | unique linked test cases: ${unique.length}`);
  console.log(`By status: ${[...byStatus].map(([status, count]) => `${status} ${count}`).join(", ") || "—"}`);

  if (outdated.length) {
    console.log(`Outdated (${outdated.length}) — do not run; candidates for cleanup: ${outdated.map(({ testCase }) => testCase.key).join(", ")}`);
  }

  if (zeroCoverage.length) {
    console.log(`\nNo linked test cases (${zeroCoverage.length}): ${zeroCoverage.join(", ")}`);
  }

  if (shared.length) {
    console.log(`\nCover multiple tickets at once (${shared.length}):`);
    shared.forEach(({ testCase, tickets }) => console.log(`  ${testCase.key}: ${tickets.join(", ")}`));
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

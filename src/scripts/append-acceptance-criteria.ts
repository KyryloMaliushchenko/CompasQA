import fs from "node:fs/promises";
import { appendToJiraIssueAdfField } from "../skills/jira.js";
import { buildNodes, paragraphText, type AcFileInput } from "../acFormat.js";
import { checkRequiredText } from "../validation.js";

/**
 * Appends acceptance criteria to the issue's Acceptance Criteria field (its id comes from the
 * project's profile; a project without the field is refused).
 *
 * The ADF itself is built by `src/acFormat.ts`, which is where the team's format and its unit
 * tests live. Appends, doesn't overwrite: existing AC is preserved.
 */

async function main() {
  const [issueKey, acJsonPath, dryRunFlag] = process.argv.slice(2);
  const dryRun = [issueKey, acJsonPath, dryRunFlag].includes("--dry-run");

  if (!issueKey || !acJsonPath) {
    console.error(
      "Usage: qa-compass jira:append-ac <ISSUE-KEY> <ac.json> [--dry-run]",
    );
    process.exit(1);
  }

  const input = JSON.parse(await fs.readFile(acJsonPath, "utf8")) as AcFileInput;

  if (!input.criteria || input.criteria.length === 0) {
    console.error("The file has no criteria (the criteria field is empty).");
    process.exit(1);
  }

  const problems = input.criteria.flatMap((criterion, index) => [
    checkRequiredText(`criteria[${index + 1}].heading`, criterion.heading),
    ...(criterion.lines ?? []).map((line, lineIndex) =>
      checkRequiredText(`criteria[${index + 1}].lines[${lineIndex + 1}]`, line),
    ),
  ]).filter((problem): problem is string => problem !== null);

  if (problems.length) {
    console.error("The criteria are incomplete — nothing was written:");
    problems.forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
  }

  const nodes = buildNodes(input);

  if (dryRun) {
    console.log(`--dry-run: nothing was written to ${issueKey}. Text that would have been appended:\n`);
    for (const node of nodes) {
      console.log(paragraphText(node) + "\n");
    }
    return;
  }

  await appendToJiraIssueAdfField(issueKey, "acceptanceCriteria", nodes);

  console.log(
    `Appended ${input.criteria.length} criterion/criteria to the Acceptance Criteria field of ${issueKey}`,
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

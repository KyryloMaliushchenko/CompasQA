import fs from "node:fs/promises";
import { appendToJiraIssueDescription, getJiraIssue } from "../skills/jira.js";
import type { AdfNode } from "../adf.js";
import { qmetryTestCaseUrl, useProject, type ProjectProfile } from "../projects.js";

/** The shape `qmetry:create --out` writes. */
interface CreatedTestCase {
  id: string;
  key: string;
  summary: string;
  versionNo?: number;
  folderPath?: string;
  /** Set when the case exists but its steps or Jira link failed. */
  problem?: string;
}

function buildReport(testCases: CreatedTestCase[], folderPath: string, project: ProjectProfile): AdfNode[] {
  return [
    {
      type: "heading",
      attrs: { level: 3 },
      content: [{ type: "text", text: `Test cases created in QMetry (${testCases.length})` }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: `Folder: ${folderPath}` }],
    },
    {
      type: "bulletList",
      content: testCases.map((testCase) => {
        // Without the QMetry app's path in the profile there is no link, only the key.
        const url = qmetryTestCaseUrl(project, testCase.id, testCase.versionNo ?? 1);
        return {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: `${testCase.key} — ${testCase.summary}${url ? ": " : ""}` },
                ...(url ? [{ type: "inlineCard", attrs: { url } }] : []),
                ...(testCase.problem
                  ? [{ type: "text", text: ` (incomplete: ${testCase.problem})` }]
                  : []),
              ],
            },
          ],
        };
      }),
    },
  ];
}

async function main() {
  const [issueKey, createdJsonPath, folderPathArg] = process.argv.slice(2);

  if (!issueKey || !createdJsonPath) {
    console.error(
      'Usage: qa-compass jira:report-testcases <ISSUE-KEY> <created.json> ["<folder path>"]\n' +
        "The folder path defaults to the one qmetry:create recorded in created.json.",
    );
    process.exit(1);
  }

  const testCases = JSON.parse(await fs.readFile(createdJsonPath, "utf8")) as CreatedTestCase[];

  if (!Array.isArray(testCases) || testCases.length === 0) {
    console.error(`${createdJsonPath} lists no test cases — nothing to report.`);
    process.exit(1);
  }

  const folderPaths = [...new Set(testCases.map((testCase) => testCase.folderPath).filter(Boolean))];
  const folderPath = folderPathArg ?? (folderPaths.length ? folderPaths.join("; ") : "(not recorded)");

  // Appending is not idempotent by itself: a retry would add the same section twice.
  // Report only the cases this ticket's description does not mention yet.
  const issue = await getJiraIssue(issueKey);
  const fresh = testCases.filter((testCase) => !issue.description.includes(testCase.key));

  if (fresh.length === 0) {
    console.log(`All ${testCases.length} test case(s) are already reported on ${issueKey} — nothing appended.`);
    return;
  }

  await appendToJiraIssueDescription(issueKey, buildReport(fresh, folderPath, useProject(issueKey)));

  const skipped = testCases.length - fresh.length;
  console.log(
    `Added ${fresh.length} test case(s) to the description of ${issueKey} (folder: ${folderPath})` +
      (skipped ? `; ${skipped} were already there and were skipped` : ""),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import { automationOf, automationStateOf, readApproved } from "../automationApproval.js";
import { committedWithCase, listSuite, testsForCase } from "../automationSuite.js";
import { qmetryTestCaseUrl, useSingleProject } from "../projects.js";
import {
  getQMetryTestCaseRequirementKeys,
  getQMetryTestCaseSteps,
  getQMetryTestCaseText,
  getQMetryTestCaseVersion,
  searchQMetryTestCases,
} from "../skills/qmetry.js";

/**
 * Everything `/automate-case` needs to write a test for one QMetry case, as JSON — and a refusal,
 * exit 1, for a case the suite's owner has not approved. Read-only.
 *
 *   qa-compass automation:case PROJ-TC-123
 *
 * The refusal is the point of the command. Anybody can propose a case and only the owner decides,
 * so a test is written for an approved case and for no other; the skill stops where this stops,
 * rather than every skill run re-deciding what "approved" means.
 *
 * Besides the case — its steps, description, precondition and the stories it is linked to — it
 * names the tests that already carry the case, and the suite's tests that carry no case at all:
 * an existing test that already checks this is linked, not written a second time.
 */
function refuse(message: string): never {
  console.error(message);
  process.exit(1);
}

async function main() {
  const key = (process.argv[2] ?? "").trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9]+-TC-[0-9]+$/.test(key)) refuse("Usage: qa-compass automation:case PROJ-TC-123");

  const project = useSingleProject([key]);
  const automation = automationOf(project);
  if (!automation) refuse(`Project ${project.key} has no automation suite: there is nothing to write a test into.`);

  const approved = readApproved();
  const state = await automationStateOf(automation, key, approved);
  const suite = listSuite();
  const carrying = testsForCase(suite, key).map((test) => ({ ...test, committed: committedWithCase(test.file, key) }));

  if (state === "automated") {
    refuse(
      `${key} is already automated${carrying.length ? ` — ${carrying.map((test) => `${test.file}:${test.line}`).join(", ")}` : ""}. ` +
        "Changing what an automated case's test checks is a change to that test, not a new one.",
    );
  }
  if (state !== "approved") {
    refuse(
      `${key} is not approved for automation (${state === "proposed" ? "proposed, waiting for the owner" : "not proposed"}). ` +
        `A test is written only for a case ${automation.ownerName} approved: propose it from the console's test case list, and the owner decides.`,
    );
  }

  const [row] = (await searchQMetryTestCases(automation.projectId, { key }, "summary,priority,status,folders")).filter(
    (testCase) => testCase.key.toUpperCase() === key,
  );
  if (!row?.version) refuse(`${key} was not found in QMetry.`);
  const versionNo = row.version.versionNo;
  const [version, text, steps, stories] = await Promise.all([
    getQMetryTestCaseVersion(automation.projectId, row.id, versionNo),
    getQMetryTestCaseText(automation.projectId, row.id, versionNo),
    getQMetryTestCaseSteps(automation.projectId, row.id, versionNo),
    getQMetryTestCaseRequirementKeys(row.id, versionNo),
  ]);

  console.log(
    JSON.stringify(
      {
        key,
        summary: row.summary ?? version.summary,
        priority: version.priority?.name ?? null,
        status: version.status?.name ?? null,
        folder: row.folders?.map((folder) => folder.name).join(" / ") || null,
        url: qmetryTestCaseUrl(project, row.id, versionNo),
        approved: { by: automation.ownerName, at: approved[key]!.at },
        // Jira wiki markup, as QMetry stores it.
        description: text.description,
        precondition: text.precondition,
        steps: steps.map((step) => ({
          step: step.seqNo,
          action: step.stepDetails,
          data: step.testData || null,
          expected: step.expectedResult || null,
        })),
        stories,
        // Tests that already name this case — in a commit, or only in the working tree so far.
        tests: carrying,
        // The suite's tests that name no case: one of them may already check what this case says.
        unlinked: suite.filter((test) => test.cases.length === 0).map(({ file, line, title }) => ({ file, line, title })),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

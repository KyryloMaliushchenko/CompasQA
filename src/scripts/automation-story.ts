import { automationOf, automationStates, readApproved } from "../automationApproval.js";
import { currentAtlassianAccountId } from "../config.js";
import { useProject } from "../projects.js";
import { searchQMetryTestCasesByOption } from "../skills/qmetry.js";

/**
 * Where a story's test cases stand in the automation flow, as JSON — for QA Compass's console,
 * which draws the "Automate" checkbox beside each case. Read-only: two filtered QMetry searches
 * (the story's cases "In progress", and "Automated") and the local approvals file.
 *
 * `enabled` is false where the project has no automation suite; the console then shows no
 * checkbox. `isOwner` says whether the person whose token this is decides — the console shows
 * the owner's queue only to them, and `automation:set` refuses their actions to anyone else.
 */
async function main() {
  const key = process.argv[2]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error("Usage: qa-compass automation:story PROJ-5005");
    process.exit(1);
  }

  const project = useProject(key);
  const automation = automationOf(project);
  if (!automation) {
    console.log(JSON.stringify({ key, enabled: false }, null, 2));
    return;
  }

  const story = { requirementJQL: `key = '${key}'` };
  const [inProgress, automated] = await Promise.all([
    searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, automation.inProgress, story, "summary"),
    searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, automation.automated, story, "summary"),
  ]);
  const keys = (found: { key: string }[]) => found.map((testCase) => testCase.key.toUpperCase());

  console.log(
    JSON.stringify(
      {
        key,
        enabled: true,
        isOwner: currentAtlassianAccountId() === automation.owner,
        ownerName: automation.ownerName,
        cases: automationStates(keys(inProgress), keys(automated), readApproved()),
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

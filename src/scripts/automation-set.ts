import { automationOf, automationStateOf, readApproved, refusal, writeApproved, type AutomationAction } from "../automationApproval.js";
import { committedWithCase, listSuite, testsForCase, type SuiteTest } from "../automationSuite.js";
import { currentAtlassianAccountId } from "../config.js";
import { useSingleProject } from "../projects.js";
import { resolveQMetryTestCaseKeys, searchQMetryTestCasesByOption, updateQMetryTestCase } from "../skills/qmetry.js";

/**
 * Moves test cases through the automation flow. WRITES: QMetry's "Automated" field for propose,
 * withdraw, decline and mark-automated; the local approvals file for approve and decline.
 *
 *   propose         anyone       → "In progress": proposed, waiting for the owner
 *   withdraw        anyone       → "No automation" (an approved case: the owner only)
 *   approve         owner only   → recorded in automation/approved.json; QMetry stays "In progress"
 *   decline         owner only   → "No automation", and out of the approvals file
 *   mark-automated  owner only   → "Automated" — for an approved case that a committed test of the
 *                                  suite names in its `case` annotation, and for no other
 *
 * Each case is checked before it is touched (`refusal`), and every QMetry write is read back
 * through the same filtered search that reads the field — the update answers 204 for a field it
 * ignored, so the status code proves nothing. A refused or unconfirmed case is reported and the
 * run exits 1, after doing the rest.
 */
const ACTIONS: AutomationAction[] = ["propose", "withdraw", "approve", "decline", "mark-automated"];

const DONE: Record<AutomationAction, string> = {
  propose: "proposed",
  withdraw: "withdrawn",
  approve: "approved",
  decline: "declined",
  "mark-automated": "marked automated",
};

async function main() {
  const [action, ...rest] = process.argv.slice(2);
  const keys = rest.map((key) => key.toUpperCase());
  if (!ACTIONS.includes(action as AutomationAction) || keys.length === 0 || keys.some((key) => !/^[A-Z][A-Z0-9]+-TC-[0-9]+$/.test(key))) {
    console.error(`Usage: qa-compass automation:set <${ACTIONS.join("|")}> PROJ-TC-1 [PROJ-TC-2 …]`);
    process.exit(1);
  }
  const act = action as AutomationAction;

  const project = useSingleProject(keys);
  const automation = automationOf(project);
  if (!automation) {
    console.error(`Project ${project.key} has no automation suite: add an "automation" block to projects/${project.key}.json.`);
    process.exit(1);
  }
  const me = currentAtlassianAccountId();
  const isOwner = me === automation.owner;
  const approved = readApproved();
  const { found, missing } = await resolveQMetryTestCaseKeys(automation.projectId, keys);
  let failed = missing.length > 0;
  for (const key of missing) console.log(`${key}: not found in QMetry`);

  // Read once, and only for the one action that needs it: listing loads every spec.
  const suite: SuiteTest[] = act === "mark-automated" ? listSuite() : [];

  const target =
    act === "propose"
      ? automation.inProgress
      : act === "approve"
        ? null
        : act === "mark-automated"
          ? automation.automated
          : automation.noAutomation;
  for (const testCase of found) {
    const key = testCase.key.toUpperCase();
    const why = refusal(act, await automationStateOf(automation, key, approved), isOwner);
    if (why) {
      console.log(`${key}: not ${DONE[act]} — ${why}`);
      failed = true;
      continue;
    }

    let covered: SuiteTest[] = [];
    if (act === "mark-automated") {
      const named = testsForCase(suite, key);
      covered = named.filter((test) => committedWithCase(test.file, key));
      if (covered.length === 0) {
        console.log(
          `${key}: not marked automated — ${
            named.length > 0
              ? `${named.map((test) => `${test.file}:${test.line}`).join(", ")} names it, but not in a commit yet; commit it first`
              : `no test of the suite names it; add annotation: { type: "case", description: "${key}" } to the test that covers it, and commit`
          }`,
        );
        failed = true;
        continue;
      }
    }

    if (target !== null) {
      await updateQMetryTestCase(automation.projectId, testCase.id, testCase.versionNo, {
        customFields: [{ id: automation.fieldId, value: target }],
      });
      const stored = await searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, target, { key }, "summary");
      if (!stored.some((row) => row.key.toUpperCase() === key)) {
        console.log(`${key}: QMetry accepted the change but does not show it — nothing confirmed`);
        failed = true;
        continue;
      }
    }

    if (act === "approve") approved[key] = { by: me, at: new Date().toISOString() };
    if (act === "decline" || act === "withdraw") delete approved[key];
    const by = covered.length > 0 ? ` (${covered.map((test) => `${test.file}:${test.line}`).join(", ")})` : "";
    console.log(`${key}: ${DONE[act]} — ${testCase.summary}${by}`);
  }

  // The approvals file changes for approve, decline and withdraw only. An automated case keeps its
  // entry: who approved it stays on record, and "Automated" in QMetry already outranks it.
  if (act === "approve" || act === "decline" || act === "withdraw") writeApproved(approved);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

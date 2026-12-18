import { requireQMetry, useSingleProject } from "../projects.js";
import {
  getQMetryCycleTestCaseKeys,
  getQMetryTestCycle,
  resolveQMetryTestCaseKeys,
  unlinkTestCasesFromQMetryCycle,
} from "../skills/qmetry.js";

/**
 * Removes test cases from a test cycle — typically the ones QMetry added by itself when the cycle
 * was linked to an issue (it pulls in every case already linked to that issue).
 *
 * Nothing is deleted: the test cases stay in QMetry and can be linked back. Even so, this changes
 * a cycle the team sees, so it refuses anything it is not sure about: a key that is not in the
 * cycle stops the run, emptying the cycle completely is refused, and the cycle is read back
 * afterwards to prove that exactly the named cases left it.
 */

const USAGE = `Usage: qa-compass qmetry:cycle-unlink <CYCLE-KEY> <TC-KEY> [TC-KEY ...] [--dry-run]`;

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const [cycleKey, ...caseKeys] = args.filter((arg) => !arg.startsWith("--"));

  if (!cycleKey || caseKeys.length === 0) {
    console.error(USAGE);
    process.exit(1);
  }

  const project = useSingleProject([cycleKey, ...caseKeys]);
  const projectId = requireQMetry(project).projectId;

  const cycle = await getQMetryTestCycle(cycleKey);
  const before = await getQMetryCycleTestCaseKeys(cycle.id);
  const wanted = [...new Set(caseKeys.map((key) => key.toUpperCase()))];

  const notInCycle = wanted.filter((key) => !before.includes(key));
  if (notInCycle.length) {
    console.error(`Not in ${cycle.key}: ${notInCycle.join(", ")}. Nothing was unlinked — check the keys.`);
    process.exit(1);
  }

  const remaining = before.filter((key) => !wanted.includes(key));
  if (remaining.length === 0) {
    console.error(
      `That would empty ${cycle.key} (${before.length} case(s)). Refusing — delete the cycle in QMetry if that is what you want.`,
    );
    process.exit(1);
  }

  console.log(`${cycle.key} — ${cycle.summary}`);
  console.log(`Holds ${before.length} case(s); unlinking ${wanted.length}, leaving ${remaining.length}:`);
  remaining.forEach((key) => console.log(`  keep   ${key}`));
  wanted.forEach((key) => console.log(`  remove ${key}`));

  if (dryRun) {
    console.log("\nDRY RUN — nothing was changed.");
    return;
  }

  // The endpoint names its cases by id and version, like the link call — a key filter is ignored.
  const { found, missing } = await resolveQMetryTestCaseKeys(projectId, wanted);
  if (missing.length) {
    console.error(`Could not resolve: ${missing.join(", ")}. Nothing was unlinked.`);
    process.exit(1);
  }
  await unlinkTestCasesFromQMetryCycle(cycle.id, found);

  // The endpoint answers 2xx whatever its filter matched, so the cycle decides what really happened.
  const after = await getQMetryCycleTestCaseKeys(cycle.id);
  const stillThere = wanted.filter((key) => after.includes(key));
  const lost = remaining.filter((key) => !after.includes(key));

  console.log(`\n${cycle.key} now holds ${after.length} case(s): ${after.join(", ") || "none"}`);
  if (stillThere.length) console.error(`Still in the cycle: ${stillThere.join(", ")} — the unlink did not apply to them.`);
  if (lost.length) {
    console.error(
      `REMOVED BY MISTAKE: ${lost.join(", ")} were not meant to go. Link them back with:\n` +
        `  qa-compass qmetry:create-cycle <file with only those keys> --into ${cycle.key}`,
    );
  }
  if (stillThere.length || lost.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

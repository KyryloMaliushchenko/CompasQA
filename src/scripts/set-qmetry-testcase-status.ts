import fs from "node:fs/promises";
import { requireQMetry, useProjectArg, useSingleProject } from "../projects.js";
import {
  applyQMetryTestCaseStatus,
  resolveQMetryTestCaseStatus,
  type QMetryTestCaseCreated,
} from "../skills/qmetry.js";

/**
 * Sets the status on test cases in QMetry.
 *
 * Accepts either the file written by `qmetry:create --out` (it already has id + versionNo), or
 * a list of ids manually. The status name is resolved to an ID via the project's API, not from
 * hardcoded constants — the IDs differ on another project.
 */

interface TargetTestCase {
  id: string;
  versionNo: number;
  key?: string;
}

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const statusIndex = args.indexOf("--status");
  const fileIndex = args.indexOf("--file");
  const projectIndex = args.indexOf("--project");
  const versionIndex = args.indexOf("--version");

  const consumed = new Set<number>();
  for (const index of [statusIndex, fileIndex, projectIndex, versionIndex]) {
    if (index !== -1) {
      consumed.add(index);
      consumed.add(index + 1);
    }
  }

  return {
    status: statusIndex === -1 ? null : args[statusIndex + 1],
    file: fileIndex === -1 ? null : args[fileIndex + 1],
    projectKey: projectIndex === -1 ? null : (args[projectIndex + 1] ?? null),
    versionNo: versionIndex === -1 ? 1 : Number(args[versionIndex + 1]),
    ids: args.filter((arg, index) => !consumed.has(index) && !arg.startsWith("--")),
  };
}

async function main() {
  const { status, file, projectKey, versionNo, ids } = parseArgs(process.argv);

  if (!status) {
    console.error(
      'Usage: qa-compass qmetry:set-status --status "Done" (--file created.json | <id> [<id> ...] --project <KEY>) [--version 1]\n' +
        "With --file the project is read from the test case keys (PROJ-TC-… → PROJ).",
    );
    process.exit(1);
  }

  const created = file ? (JSON.parse(await fs.readFile(file, "utf8")) as QMetryTestCaseCreated[]) : [];
  const keys = created.map((item) => item.key).filter(Boolean);
  if (!projectKey && !keys.length) {
    console.error("Bare ids carry no project: pass --project <KEY> (e.g. --project PROJ).");
    process.exit(1);
  }
  const project = projectKey ? useProjectArg(projectKey) : useSingleProject(keys);
  const projectId = requireQMetry(project).projectId;

  let match;
  try {
    match = await resolveQMetryTestCaseStatus(projectId, status);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }

  const targets: TargetTestCase[] = created.map((item) => ({
    id: item.id,
    versionNo: item.versionNo,
    key: item.key,
  }));

  targets.push(...ids.map((id) => ({ id, versionNo })));

  if (targets.length === 0) {
    console.error("No test cases specified: pass --file <created.json> or a list of ids.");
    process.exit(1);
  }

  console.log(
    `Status "${match.name}" (${match.id}) -> ${targets.length} test case(s), project ${project.key} (QMetry ${projectId})\n`,
  );

  let applied = 0;
  for (const target of targets) {
    // QMetry silently ignores unknown fields, so 204 proves nothing — the helper reads the case back.
    const result = await applyQMetryTestCaseStatus(projectId, target, match.id);
    if (result.ok) applied += 1;
    console.log(
      `${result.ok ? "OK  " : "FAIL"} ${result.key} — status per read-back: ${result.status ?? "not set"}`,
    );
  }

  console.log(`\nConfirmed applied: ${applied} of ${targets.length}`);
  if (applied !== targets.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

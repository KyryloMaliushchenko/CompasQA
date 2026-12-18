import { defaultProjectKey, requireQMetry, useProjectArg, type ProjectProfile } from "../projects.js";
import {
  getQMetryTestCaseFolders,
  findQMetryFolderPathById,
  findQMetryFolderByPath,
  parseQMetryFolderUrl,
  searchQMetryTestCases,
  type QMetryFoundTestCase,
} from "../skills/qmetry.js";

/**
 * Test cases in a folder, grouped by sub-folder, with their status and priority.
 *
 * Exists because selecting a regression scope needs to read a whole functional area, which
 * neither `qmetry:by-tickets` (ticket-driven) nor `qmetry:folders` (folder names only) can do.
 *
 * The field list is explicit: a bare search returns only `id`/`key`/`version`, and QMetry
 * silently drops field names it does not know — `owner`, `createdDate` and `automationStatus`
 * all come back missing rather than as an error, so they are not requested here.
 */
const FIELDS = "summary,priority,folders,status,labels,components";

type FoundTestCase = QMetryFoundTestCase;

function usage(): never {
  console.error(
    'Usage: qa-compass qmetry:cases <folderId | folder-url | "Folder / Path"> [--project KEY] [--no-children]\n' +
      "\n" +
      "  qa-compass qmetry:cases 1234\n" +
      '  qa-compass qmetry:cases "QA / Payments" --project PROJ\n' +
      "  qa-compass qmetry:cases https://.../folderId=1234\n" +
      "\n" +
      "A folder link names its project; otherwise --project, else JIRA_PROJECT_KEY.\n" +
      "--no-children lists the folder itself without its sub-folders.",
  );
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  const projectIndex = args.indexOf("--project");
  const projectArg = projectIndex === -1 ? undefined : args[projectIndex + 1];
  const target = args.find((arg, index) => !arg.startsWith("--") && index !== projectIndex + 1);
  if (!target) usage();

  const link = target.includes("://") ? parseQMetryFolderUrl(target) : null;
  const project: ProjectProfile = useProjectArg(
    projectArg ?? link?.projectKey ?? (link ? String(link.projectId) : defaultProjectKey()),
  );
  const projectId = requireQMetry(project).projectId;

  const withChild = !args.includes("--no-children");
  const tree = await getQMetryTestCaseFolders(projectId);

  let folderId: number;
  if (/^\d+$/.test(target)) {
    folderId = Number(target);
  } else if (link) {
    folderId = link.folderId;
  } else {
    const folder = findQMetryFolderByPath(tree, target);
    if (!folder) {
      console.error(`Folder not found by path in ${project.key}: "${target}"`);
      console.error(`Browse the tree with: qa-compass qmetry:folders ${project.key} --match "text"`);
      process.exit(1);
    }
    folderId = folder.id;
  }

  const rootPath = findQMetryFolderPathById(tree, folderId);
  if (!rootPath) {
    console.error(`Folder ${folderId} is not in ${project.key}'s QMetry project ${projectId} — is it another project's folder?`);
    process.exit(1);
  }
  // Paginated: without it a large area would silently truncate at a hundred cases.
  const cases = await searchQMetryTestCases(projectId, { folderId, withChild }, FIELDS);

  console.log(
    `\n=== ${rootPath} — ${cases.length} test case(s)` +
      `${withChild ? ", including sub-folders" : ""} ===`,
  );

  if (!cases.length) {
    console.log("  (empty)");
    return;
  }

  const byFolder = new Map<string, FoundTestCase[]>();
  for (const testCase of cases) {
    const folder = testCase.folders?.[0];
    const path = folder
      ? (findQMetryFolderPathById(tree, folder.id) ?? folder.name)
      : "(no folder)";
    if (!byFolder.has(path)) byFolder.set(path, []);
    byFolder.get(path)!.push(testCase);
  }

  for (const [path, items] of [...byFolder].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`\n  ${path}  (${items.length})`);
    for (const item of items) {
      const status = `[${item.status?.name ?? "?"}]`.padEnd(17);
      const priority = `[${item.priority?.name ?? "-"}]`.padEnd(10);
      const labels = item.labels?.length
        ? `  {${item.labels.map((l) => l.name).join(", ")}}`
        : "";
      console.log(`    ${item.key.padEnd(14)} ${status} ${priority} ${item.summary ?? ""}${labels}`);
    }
  }

  // Status and priority counts: the quickest way to see how much of an area is
  // outdated or still under review before proposing it as a regression scope.
  const tally = (pick: (c: FoundTestCase) => string | undefined): string =>
    [...cases.reduce((map, c) => {
      const key = pick(c) ?? "(none)";
      return map.set(key, (map.get(key) ?? 0) + 1);
    }, new Map<string, number>())]
      .sort(([, a], [, b]) => b - a)
      .map(([name, count]) => `${name}: ${count}`)
      .join(", ");

  console.log(`\n=== Summary ===`);
  console.log(`  by status   — ${tally((c) => c.status?.name)}`);
  console.log(`  by priority — ${tally((c) => c.priority?.name)}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? `Error: ${error.message}` : error);
  process.exit(1);
});

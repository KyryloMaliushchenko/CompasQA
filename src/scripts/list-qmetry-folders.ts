import { defaultProjectKey, requireQMetry, useProjectArg } from "../projects.js";
import { getQMetryFolders, type QMetryFolder, type QMetryFolderKind } from "../skills/qmetry.js";

interface Options {
  match: string | null;
  maxDepth: number;
}

/** One folder as both halves of what a caller needs: the id to write with, the path to read. */
interface FlatFolder {
  id: number;
  path: string;
}

/**
 * Walks the folder tree into a flat list.
 *
 * Depth is limited by default: a large project's tree can hold over a thousand folders, ten levels deep,
 * and a full printout takes up more context than the entire project's documentation. Almost always
 * what's needed is not the whole list but a specific branch — that's what the filter is for.
 */
function collectTree(nodes: QMetryFolder[], parentPath: string[], options: Options): FlatFolder[] {
  const found: FlatFolder[] = [];

  for (const node of nodes) {
    const path = [...parentPath, node.name];
    const children = node.children ?? [];

    if (options.match) {
      // Depth isn't limited when matching: the branch could be at any level.
      if (node.name.toLowerCase().includes(options.match)) {
        found.push({ id: node.id, path: path.join(" / ") });
      }
      found.push(...collectTree(children, path, options));
      continue;
    }

    if (path.length > options.maxDepth) continue;

    found.push({ id: node.id, path: path.join(" / ") });
    found.push(...collectTree(children, path, options));
  }

  return found;
}

function countAll(nodes: QMetryFolder[]): number {
  return nodes.reduce((total, node) => total + 1 + countAll(node.children ?? []), 0);
}

async function main() {
  const args = process.argv.slice(2);
  const projectArg = args.find(
    (arg, index) => !arg.startsWith("--") && !["--depth", "--match", "--kind"].includes(args[index - 1] ?? ""),
  );

  if (args.includes("--help")) {
    console.error(
      "Usage: qa-compass qmetry:folders [PROJECT_KEY | QMETRY_PROJECT_ID] [--match \"text\"] [--depth N]\n" +
        "  the project defaults to JIRA_PROJECT_KEY\n" +
        "  --match  show only folders whose name contains the text (across the whole tree)\n" +
        "  --depth  maximum depth without a filter (default 2)\n" +
        "  --kind   which tree: case (default), cycle or plan — each has its own, separate folders\n" +
        "  --json   the same selection as JSON ({ id, path }), for programs such as the QA pipeline UI",
    );
    process.exit(1);
  }

  const kindArg = args.includes("--kind") ? args[args.indexOf("--kind") + 1] : "case";
  const kinds: Record<string, QMetryFolderKind> = { case: "testcase", cycle: "testcycle", plan: "testplan" };
  const kind = kinds[String(kindArg)];
  if (!kind) {
    console.error(`--kind must be one of: ${Object.keys(kinds).join(", ")}`);
    process.exit(1);
  }

  const asJson = args.includes("--json");
  const project = useProjectArg(projectArg ?? defaultProjectKey());
  const projectId = requireQMetry(project).projectId;

  const matchIndex = args.indexOf("--match");
  const depthIndex = args.indexOf("--depth");

  const options: Options = {
    match: matchIndex === -1 ? null : (args[matchIndex + 1]?.toLowerCase() ?? null),
    maxDepth: depthIndex === -1 ? 2 : Number(args[depthIndex + 1] ?? 2),
  };

  const tree = await getQMetryFolders(projectId, kind);
  const total = countAll(tree);
  const folders = collectTree(tree, [], options);

  // Nothing but the JSON goes to stdout in --json mode: a header line would make it unparseable.
  if (asJson) {
    console.log(JSON.stringify({ project: project.key, projectId, kind: kindArg, total, folders }, null, 2));
    return;
  }

  console.log(`Project ${project.key} — QMetry project ${projectId} — ${kindArg} folders\n`);
  for (const folder of folders) {
    console.log(`${String(folder.id).padEnd(10)} ${folder.path}`);
  }

  console.log();
  if (options.match) {
    console.log(`Found ${folders.length} of ${total} folders matching "${options.match}".`);
  } else {
    console.log(
      `Showing ${folders.length} of ${total} folders (depth up to ${options.maxDepth}). ` +
        `For deeper levels: --depth N or --match "text".`,
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

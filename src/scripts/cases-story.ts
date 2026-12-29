import { useProject } from "../projects.js";
import { testManagementFor } from "../testManagement/index.js";

/**
 * The test cases linked to one story in the project's test management tool, as JSON — for programs
 * such as the console, where qmetry:by-tickets prints a report for people. Read-only. A project
 * whose tool cannot be asked (or that has none) is refused with the reason, never answered with an
 * empty list, which would read as "no coverage".
 */
async function main() {
  const storyKey = process.argv[2]?.toUpperCase();
  if (!storyKey || !/^[A-Z][A-Z0-9]+-\d+$/.test(storyKey)) {
    console.error("Usage: qa-compass cases:story PROJ-123");
    process.exit(1);
  }
  const tool = testManagementFor(useProject(storyKey));
  const testCases = await tool.storyCases(storyKey);
  // A tool read from CSV exports answers as of its last import, and says so beside the answer.
  const imported = tool.info.imported ? { imported: tool.info.imported } : {};
  console.log(JSON.stringify({ key: storyKey, tool: tool.info.kind, ...imported, testCases }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

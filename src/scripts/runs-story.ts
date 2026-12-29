import { useProject } from "../projects.js";
import { testManagementFor } from "../testManagement/index.js";

/**
 * Where one story's test cases were run, as JSON — every cycle holding any of them, the results of
 * the story's own cases there, the bugs linked to those executions and the retest queue. For
 * programs such as the console. Read-only; in QMetry it costs a request per test case.
 */
async function main() {
  const storyKey = process.argv[2]?.toUpperCase();
  if (!storyKey || !/^[A-Z][A-Z0-9]+-\d+$/.test(storyKey)) {
    console.error("Usage: qa-compass runs:story PROJ-123");
    process.exit(1);
  }
  const tool = testManagementFor(useProject(storyKey));
  const runs = await tool.storyRuns(storyKey);
  // A tool read from CSV exports answers as of its last import, and says so beside the answer.
  const imported = tool.info.imported ? { imported: tool.info.imported } : {};
  console.log(JSON.stringify({ key: storyKey, tool: tool.info.kind, ...imported, ...runs }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

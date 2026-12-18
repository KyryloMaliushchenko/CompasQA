import { readAnalysisStatus } from "../analysisFiles.js";
import { mapLimited } from "../mapLimited.js";
import { groupMyQaStories } from "../myQaStories.js";
import { defaultProjectKey, useProject } from "../projects.js";
import { testManagementFor } from "../testManagement/index.js";
import { searchMyOpenSubtasks } from "../skills/jira.js";

/**
 * The stories the viewer has open QA sub-tasks on, as JSON — each with its QA sub-tasks, the saved
 * analysis and how many test cases are linked, by status. The overview of the QA pipeline UI; where
 * each story's cases ran is left to the story's own card, since that costs a request per case.
 * Read-only.
 */
const CONCURRENCY = 6;

function countBy<T>(items: T[], keyOf: (item: T) => string): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1);
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

async function main() {
  const projectKey = (process.argv[2] ?? defaultProjectKey()).toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) {
    console.error("Usage: qa-compass qa:my-stories [PROJECT_KEY]");
    process.exit(1);
  }

  const project = useProject(projectKey);
  if (!project.qaSubtasks) {
    console.error(
      `${project.key} keeps no QA sub-tasks (qaSubtasks is null in projects/${project.key}.json), so there is no QA work to list.`,
    );
    process.exit(1);
  }

  const { subtasks, truncated } = await searchMyOpenSubtasks(project.key, project.qaSubtasks.issueType);
  const stories = groupMyQaStories(subtasks, project.qaSubtasks.summaries);
  const tool = testManagementFor(project);

  const rows = await mapLimited(stories, CONCURRENCY, async (story) => {
    const [analysis, testCases] = await Promise.all([
      readAnalysisStatus(story.key),
      tool.info.can.readCases ? tool.storyCases(story.key, { folders: false }) : null,
    ]);
    return {
      ...story,
      analysis,
      // null: the project's tool cannot be asked (or it has none); { total: 0 }: it was, and nothing is linked yet.
      testCases: testCases && {
        total: testCases.length,
        byStatus: countBy(testCases, (testCase) => testCase.status ?? "(no status)"),
      },
    };
  });

  console.log(JSON.stringify({ project: project.key, truncated, stories: rows }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

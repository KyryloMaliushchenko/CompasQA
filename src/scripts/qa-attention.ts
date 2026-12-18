import { readAnalysisStatus } from "../analysisFiles.js";
import { mapLimited } from "../mapLimited.js";
import { groupMyQaStories } from "../myQaStories.js";
import { defaultProjectKey, useProject } from "../projects.js";
import { testManagementFor } from "../testManagement/index.js";
import { attentionItems, attentionText, type StoryFacts } from "../qaAttention.js";
import { requirementChangesSince } from "../requirementChanges.js";
import { getJiraChangelog, searchMyOpenSubtasks } from "../skills/jira.js";

/**
 * What of the viewer's own QA work is unfinished, as JSON — the stories `qa:my-stories` lists,
 * plus the findings `src/qaAttention.ts` derives from them. Read-only.
 *
 * It is a superset of `qa:my-stories` on purpose: the UI draws both the list and the findings,
 * and two commands would sweep Jira and QMetry twice for the same rows. `--text` prints the
 * findings as lines instead, for a terminal or a scheduled run, where there is no page.
 *
 * Runs are left out for the same reason `qa:my-stories` leaves them out: they cost a QMetry
 * request per test case, and a morning sweep of six stories would be hundreds of them.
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
  const args = process.argv.slice(2);
  const asText = args.includes("--text");
  const projectKey = (args.find((arg) => !arg.startsWith("--")) ?? defaultProjectKey()).toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(projectKey)) {
    console.error("Usage: qa-compass qa:attention [PROJECT_KEY] [--text]");
    process.exit(1);
  }

  const project = useProject(projectKey);
  if (!project.qaSubtasks) {
    console.error(
      `${project.key} keeps no QA sub-tasks (qaSubtasks is null in projects/${project.key}.json), so there is no QA work to look at.`,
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
    // One changelog read, and only where there is a moment to measure from: without a saved
    // analysis "changed since" has no since, and the story is reported for having no analysis.
    const changes = analysis.saved
      ? requirementChangesSince(
          await getJiraChangelog(story.key),
          {
            summary: "summary",
            description: "description",
            acceptanceCriteria: project.jira.fields.acceptanceCriteria,
          },
          analysis.savedAt,
        )
      : null;
    return {
      ...story,
      analysis,
      // null: the project has no QMetry; { total: 0 }: it has, and nothing is linked yet.
      testCases: testCases && {
        total: testCases.length,
        byStatus: countBy(testCases, (testCase) => testCase.status ?? "(no status)"),
      },
      changes,
    };
  });

  const items = attentionItems(
    rows.map(
      (row): StoryFacts => ({
        story: row,
        analysis: row.analysis,
        testCases: row.testCases,
        changes: row.changes,
      }),
    ),
  );

  if (asText) {
    console.log(attentionText(items, project.key));
    if (truncated) console.log("(More QA sub-tasks matched than one page of Jira results holds; the list is incomplete.)");
    return;
  }

  console.log(
    JSON.stringify(
      {
        project: project.key,
        checkedAt: new Date().toISOString(),
        truncated,
        items,
        // The same rows qa:my-stories prints, so the page draws its list from this one read.
        stories: rows.map(({ changes: _changes, ...row }) => row),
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

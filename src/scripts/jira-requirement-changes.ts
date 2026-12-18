import { useProject } from "../projects.js";
import { requirementChangesSince } from "../requirementChanges.js";
import { getJiraChangelog } from "../skills/jira.js";

/**
 * How a story's summary, description and acceptance criteria changed after a moment, as JSON —
 * for programs such as the QA pipeline UI, which passes the time its saved analysis was written
 * and says when the requirements moved on since. Read-only: one changelog read from Jira.
 *
 * For each field edited after --since: how many edits, the last one's time and author, and the
 * text then and now with colour markup stripped — plus whether the edits changed formatting only.
 */
async function main() {
  const args = process.argv.slice(2);
  const key = args[0]?.toUpperCase();
  const sinceIndex = args.indexOf("--since");
  const since = sinceIndex === -1 ? null : (args[sinceIndex + 1] ?? "");
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key) || (since !== null && Number.isNaN(Date.parse(since)))) {
    console.error("Usage: qa-compass jira:requirement-changes PROJ-5005 [--since 2026-10-28T09:00:00Z]");
    process.exit(1);
  }

  const project = useProject(key);
  const changes = requirementChangesSince(
    await getJiraChangelog(key),
    { summary: "summary", description: "description", acceptanceCriteria: project.jira.fields.acceptanceCriteria },
    since,
  );
  console.log(JSON.stringify({ key, since, changes }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

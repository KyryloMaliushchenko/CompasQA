import { adfToText, type AdfNode } from "../adf.js";
import { useProject } from "../projects.js";
import { fetchJiraIssueRaw, getJiraChangelog } from "../skills/jira.js";
import { storyTimeline } from "../storyTimeline.js";

/**
 * A story's life in Jira, newest first, as JSON — created, status moves, assignees, requirement
 * edits (one per sitting), fix version and sprint, and comment excerpts. For programs such as the
 * QA pipeline UI, which shows it on the card and marks what is new since the viewer last looked.
 * Read-only: the issue and its changelog. Author names only — never an email address.
 */
async function main() {
  const key = process.argv[2]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error("Usage: qa-compass jira:history PROJ-5005");
    process.exit(1);
  }

  const project = useProject(key);
  const [raw, histories] = await Promise.all([fetchJiraIssueRaw(key), getJiraChangelog(key)]);
  const fields = (raw as {
    fields: {
      created: string;
      creator?: { displayName?: string } | null;
      comment?: { comments?: { created: string; author?: { displayName?: string }; body: AdfNode | null }[] };
    };
  }).fields;

  const events = storyTimeline({
    created: fields.created,
    creator: fields.creator?.displayName ?? null,
    histories,
    comments: (fields.comment?.comments ?? []).map((comment) => ({
      created: comment.created,
      author: comment.author?.displayName ?? null,
      text: adfToText(comment.body),
    })),
    fieldIds: {
      summary: "summary",
      description: "description",
      acceptanceCriteria: project.jira.fields.acceptanceCriteria,
      sprint: project.jira.fields.sprint,
    },
  });
  console.log(JSON.stringify({ key, events }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

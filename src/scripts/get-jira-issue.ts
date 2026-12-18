import { getJiraIssue } from "../skills/jira.js";

async function main() {
  const issueKey = process.argv[2];

  if (!issueKey) {
    console.error("Usage: qa-compass jira:issue PROJ-123");
    process.exit(1);
  }

  const issue = await getJiraIssue(issueKey);
  console.log(JSON.stringify(issue, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

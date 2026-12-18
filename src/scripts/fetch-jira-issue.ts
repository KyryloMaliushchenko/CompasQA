import { fetchJiraIssueRaw } from "../skills/jira.js";
import { ProjectNotConfiguredError, useDefaultSite, useProject } from "../projects.js";

async function main() {
  const issueKey = process.argv[2];

  if (!issueKey) {
    console.error("Usage: qa-compass jira:fetch PROJ-123");
    process.exit(1);
  }

  // A debugging command, so it also works before the project has a profile — on the default
  // site, and it says so, since that may be the wrong site for this key.
  try {
    useProject(issueKey);
  } catch (error) {
    if (!(error instanceof ProjectNotConfiguredError)) throw error;
    console.error(`(no profile for ${error.projectKey} — reading from ${useDefaultSite()})`);
  }

  const issue = await fetchJiraIssueRaw(issueKey);
  console.log(JSON.stringify(issue, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

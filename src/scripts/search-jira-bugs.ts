import { searchJiraIssues } from "../skills/jira.js";
import { defaultProjectKey } from "../projects.js";

function friendlyDate(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}

async function main() {
  const query = process.argv[2];
  const projectKey = process.argv[3] ?? defaultProjectKey();

  if (!query) {
    console.error(
      'Usage: qa-compass jira:search-bugs "place order stuck on spinner" [PROJECT_KEY]\n' +
        "Use distinctive phrases from the failure (control name, error text), not generic\n" +
        'words like "checkout" or "error" — those match too broadly to be useful.',
    );
    process.exit(1);
  }

  const { results, isLast } = await searchJiraIssues(query, { projectKey, issueTypes: ["Bug"] });

  console.log(`"${query}" in ${projectKey} Bugs — shown: ${results.length}${isLast ? "" : " (more exist)"}`);
  if (!isLast) {
    console.log("(more matches exist beyond this page — narrow the wording to more distinctive terms)");
  }
  console.log();

  results.forEach((result, index) => {
    console.log(`[${index + 1}] ${result.key} — ${result.summary}`);
    console.log(
      `    status: ${result.status} | priority: ${result.priority ?? "—"} | opened: ${friendlyDate(result.created)}`,
    );
    console.log(`    ${result.url}`);
    console.log();
  });

  if (results.length === 0) {
    console.log("No existing bug matched this query.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

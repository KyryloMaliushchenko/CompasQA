import { getJiraIssueChildren } from "../skills/jira.js";

/** Direct children of an issue — the stories of an epic — for reviewing siblings together. */
async function main() {
  const args = process.argv.slice(2);
  const issueKey = args.find((arg) => /^[A-Z][A-Z0-9]+-\d+$/i.test(arg));
  const matchIndex = args.indexOf("--match");
  const match = matchIndex === -1 ? undefined : args[matchIndex + 1];

  if (!issueKey) {
    console.error('Usage: qa-compass jira:children <EPIC-KEY> [--match "words in the summary"]');
    process.exit(1);
  }

  const { results, isLast } = await getJiraIssueChildren(issueKey, match ? { match } : {});

  console.log(
    `${issueKey} — children${match ? ` matching "${match}"` : ""}: ${results.length}` +
      (isLast ? "" : " (more exist — narrow with --match)") +
      "\n",
  );
  for (const child of results) {
    console.log(`${child.key.padEnd(11)} ${child.issueType.padEnd(10)} ${child.status.padEnd(16)} ${child.summary}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

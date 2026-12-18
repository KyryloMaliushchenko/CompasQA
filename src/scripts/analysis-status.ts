import { readAnalysisStatus } from "../analysisFiles.js";

/**
 * Whether a story has a saved analysis in the user's analyses folder and what it amounts to, as JSON —
 * for programs such as the QA pipeline UI. Read-only, and it touches neither Jira nor QMetry.
 */
async function main() {
  const key = process.argv[2]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error("Usage: qa-compass analysis:status PROJ-5005");
    process.exit(1);
  }
  console.log(JSON.stringify(await readAnalysisStatus(key), null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

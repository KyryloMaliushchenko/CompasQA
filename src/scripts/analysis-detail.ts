import { readAnalysisDetail } from "../analysisFiles.js";

/**
 * A story's saved analysis in full, as JSON — the status of `analysis:status` plus the open
 * questions and the suggested test cases themselves, for programs such as the QA pipeline UI,
 * which lets the viewer tick them. Read-only, and it touches neither Jira nor QMetry.
 *
 * It is a second command rather than more fields on `analysis:status` because `qa:my-stories`
 * summarises every one of the viewer's stories: carrying every question and every test case of
 * each would be paid for on a screen that shows neither.
 */
async function main() {
  const key = process.argv[2]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error("Usage: qa-compass analysis:detail PROJ-5005");
    process.exit(1);
  }
  console.log(JSON.stringify(await readAnalysisDetail(key), null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

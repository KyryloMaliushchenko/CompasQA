import { compassPaths } from "../home.js";
import { readAnalysisDetail } from "../analysisFiles.js";
import { alreadyAsked, buildQuestionsComment, selectQuestions } from "../openQuestionsComment.js";
import { addJiraComment, getJiraIssue } from "../skills/jira.js";
import { parseIdList } from "../testcases.js";

/**
 * Comments the open questions of a story's saved analysis on the story itself, so the people who
 * can answer them see them where the work is — otherwise they sit in the user's analyses folder, which is
 * personal and which nobody else can open.
 *
 * Two things it deliberately does not do:
 * - it takes no question text from the caller, only ids, and reads the words from the saved
 *   analysis itself. The QA pipeline UI calls this, and a web page must not be able to put
 *   arbitrary text into a comment on a real ticket under the agent token's name;
 * - it mentions nobody. Who should answer is a judgement about a team, not about a report —
 *   the person posting picks that reader and pings them.
 *
 * A question whose words are already in one of the issue's recent comments is skipped, because
 * re-analysing a story renumbers its questions and the same ask would otherwise come back.
 */

const USAGE = `Usage: qa-compass jira:report-questions <STORY-KEY> [--only 1,2,3] [--dry-run]

  --only     post only these questions, by the id analysis:detail gives them (default: all)
  --dry-run  print what would be posted — comment nothing`;

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index === -1 ? undefined : args[index + 1];
}

async function main() {
  const args = process.argv.slice(2);
  const key = args[0]?.toUpperCase();
  if (!key || !/^[A-Z][A-Z0-9]+-\d+$/.test(key)) {
    console.error(USAGE);
    process.exit(1);
  }
  const dryRun = args.includes("--dry-run");
  const onlyArg = argValue(args, "--only");
  const only = onlyArg === undefined ? null : parseIdList(onlyArg, "--only");

  const analysis = await readAnalysisDetail(key);
  if (!analysis.saved) throw new Error(`${key} has no saved analysis in ${compassPaths().analyses}.`);
  if (analysis.questions === null) {
    throw new Error(`The saved analysis of ${key} has no open questions section to post from.`);
  }

  const wanted = selectQuestions(analysis.questions, only);
  if (!wanted.length) throw new Error("Nothing to post: the selection is empty.");

  // The last comments of the issue, so the same question is not asked twice.
  const issue = await getJiraIssue(key);
  const commentTexts = issue.comments.map((comment) => comment.text);
  const skipped = wanted.filter((question) => alreadyAsked(question, commentTexts));
  const posting = wanted.filter((question) => !skipped.includes(question));

  const result = {
    key,
    dryRun,
    posted: posting.map((question) => question.id),
    skipped: skipped.map((question) => ({ id: question.id, reason: "already asked in a comment" })),
    url: null as string | null,
  };

  if (!posting.length) {
    console.log(JSON.stringify({ ...result, reason: "every selected question was asked already" }, null, 2));
    return;
  }
  if (!dryRun) {
    result.url = (await addJiraComment(key, buildQuestionsComment(key, posting))).url;
  }
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

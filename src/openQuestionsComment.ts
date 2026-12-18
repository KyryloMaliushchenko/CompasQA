/**
 * Turning the open questions of a saved analysis into one Jira comment — which of them to post,
 * which were asked already, and what the comment looks like.
 *
 * Pure, so that `jira:report-questions` and the QA pipeline UI behind it cannot disagree about
 * what "question 3" means: the caller names ids, this resolves them against the analysis it just
 * read. The text of a question is never taken from the caller, only its number — a comment on a
 * real ticket must say what the analysis says, not what a web page sent.
 */
import { inlineMarkdownToAdf, type AdfNode } from "./adf.js";
import type { OpenQuestion } from "./analysisStatus.js";

/** The heading every such comment carries, and what a reader of the ticket sees first. */
const HEADING = "Open questions from the QA analysis";

/**
 * The questions the caller asked for, in the order the analysis prints them. An unknown id is an
 * error rather than a silent omission: ids come from an analysis that may have been saved again
 * since the caller read it, and posting "questions 1 and 3" of a different list is worse than
 * posting nothing.
 */
export function selectQuestions(questions: OpenQuestion[], only: number[] | null): OpenQuestion[] {
  if (only === null) return questions;
  const unknown = only.filter((id) => !questions.some((question) => question.id === id));
  if (unknown.length) {
    throw new Error(
      `The analysis has ${questions.length} open question(s); there is no ${unknown.join(", ")}. ` +
        "Read it again — it may have been saved since.",
    );
  }
  return questions.filter((question) => only.includes(question.id));
}

/** Emphasis markers and line breaks dropped, whitespace collapsed — how Jira renders the text. */
function plain(text: string): string {
  return text
    .replace(/\*\*|[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Whether one of the issue's existing comments already carries this question. Re-analysing a
 * story renumbers its questions, so the same question can come back with a different id; what
 * stops a ticket collecting the same ask twice is its text, not its number.
 */
export function alreadyAsked(question: OpenQuestion, commentTexts: string[]): boolean {
  const asked = plain(question.text);
  return asked.length > 0 && commentTexts.some((comment) => plain(comment).includes(asked));
}

/** One question as a list item: its own line first, any sub-bullets nested under it. */
function questionItem(question: OpenQuestion): AdfNode {
  const [first, ...rest] = question.text.split("\n");
  const content: AdfNode[] = [{ type: "paragraph", content: inlineMarkdownToAdf(first ?? "") }];
  if (rest.length) {
    content.push({
      type: "bulletList",
      content: rest.map((line) => ({
        type: "listItem",
        content: [{ type: "paragraph", content: inlineMarkdownToAdf(line.replace(/^[-*]\s+/, "")) }],
      })),
    });
  }
  return { type: "listItem", content };
}

/**
 * The comment itself. It says where the questions came from and nothing about who should answer:
 * the person posting it picks that reader and pings them, which is a judgement no analysis makes.
 */
export function buildQuestionsComment(storyKey: string, questions: OpenQuestion[]): AdfNode[] {
  return [
    {
      type: "heading",
      attrs: { level: 3 },
      content: [{ type: "text", text: `${HEADING} (${questions.length})` }],
    },
    {
      type: "paragraph",
      content: [
        {
          type: "text",
          text:
            `Raised while designing the test cases for ${storyKey}. ` +
            "Each one blocks a test case that cannot state its expected result until it is answered.",
        },
      ],
    },
    { type: "bulletList", content: questions.map(questionItem) },
  ];
}

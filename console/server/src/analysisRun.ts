import { startClaude, type ClaudeRun } from "./claudeRun.ts";
import { analysesAccess } from "./compassFolder.ts";

// Exactly what the analysis skills need, granted per run — the headless CLI ignores the agent's
// settings.json, which would grant far more anyway. figma:fetch and jira:attachment are left out
// on purpose: the skills must ask before using them, and nobody can answer here. Both skills
// declare the same tools, so one list covers them; `Read` also lets /jira-analyze read the method
// out of the deep skill, which is where it lives.
const ALLOWED_TOOLS = [
  "Skill(jira-analyze)",
  "Skill(jira-analyze-deep)",
  "Bash(qa-compass jira:issue *)",
  "Bash(qa-compass qmetry:by-tickets *)",
  "Bash(qa-compass report:save *)",
  "Read",
  analysesAccess().edit,
];

/**
 * The reviews the page may start, and the prompt each one is. The prompt is built from this
 * table and never from what the browser sent: the page names a kind, the server knows the words.
 *
 * They are three *reviews*, not three skills — "questions" is /jira-analyze's questions-only
 * mode, and it saves no testcases.json, so the card shows no suggested cases after one.
 */
const REVIEWS = {
  standard: { prompt: (key: string) => `/jira-analyze ${key}`, label: "standard review" },
  questions: { prompt: (key: string) => `/jira-analyze ${key} questions`, label: "questions-only review" },
  deep: { prompt: (key: string) => `/jira-analyze-deep ${key}`, label: "deep review" },
} as const;

export type ReviewKind = keyof typeof REVIEWS;

export function isReviewKind(value: unknown): value is ReviewKind {
  return typeof value === "string" && value in REVIEWS;
}

/**
 * Starts a review of one story. It goes through the same runner as the skills, so that "one at a
 * time" covers both: either would otherwise spend the viewer's Claude limits while the other ran.
 *
 * The answer text is thrown away (`savesFiles`): what a review produces is
 * `<KEY>.md` and its testcases.json in the user's analyses folder, which the card re-reads afterwards.
 */
export function startAnalysis(key: string, review: ReviewKind): ClaudeRun {
  return startClaude({
    id: `review:${review}`,
    label: REVIEWS[review].label,
    subject: key,
    prompt: REVIEWS[review].prompt(key),
    tools: ALLOWED_TOOLS,
    savesFiles: true,
    describeStep,
  });
}

function describeStep(tool: string, input: { command?: unknown }): string | null {
  const command = typeof input.command === "string" ? input.command : "";
  if (tool === "Skill") return "Starting the analysis";
  if (command.includes("jira:issue")) return "Reading the ticket";
  if (command.includes("qmetry:by-tickets")) return "Checking existing QMetry coverage";
  if (command.includes("report:save")) return "Saving the report";
  if (tool === "Write" || tool === "Edit") return "Writing the analysis";
  if (tool === "Read") return "Reading the analysis method";
  return null;
}

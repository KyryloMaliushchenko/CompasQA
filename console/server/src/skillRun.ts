import { isIssueKey } from "./agent.ts";
import { startClaude, type ClaudeRun } from "./claudeRun.ts";
import { analysesAccess } from "./compassFolder.ts";

/**
 * The agent skills this page may start, and exactly what each one may do.
 *
 * Two rules decide what is in here, and both are about the fact that nobody can answer a question
 * asked by a headless run:
 *
 * 1. **The writing tool is left out.** `/ac-draft` may read the ticket but not `jira:append-ac`;
 *    `/bug-report` may search but not `jira:bug`. The skill then produces the draft and stops,
 *    which is the half a page can honestly do — applying it is a separate, confirmed act.
 *    Without this the run would write to Jira with nobody having read the wording.
 * 2. **Nothing that acts on the shared environment.** A skill that drives real browsers over the
 *    product, puts load on an environment the team works on, or moves a baseline the whole team is
 *    judged against does not belong behind a button on a web page; it stays a hand-off.
 *
 * A skill already replaced by a picker — `/qmetry-create-tests`, `/test-cycle`,
 * `/test-run-report` — is not here either: the picker is deterministic, instant and costs no
 * Claude limits, which is strictly better than asking a model to do the same thing.
 */

const READ_JIRA = "Bash(qa-compass jira:issue *)";

export interface SkillInput {
  label: string;
  placeholder: string;
  /** "issue" is validated as a Jira key; "text" is passed through as the words the viewer typed. */
  kind: "issue" | "text" | "none";
}

interface RunnableSkill {
  label: string;
  /** One line on what it produces, shown beside the button. */
  what: string;
  input: SkillInput;
  prompt: (input: string) => string;
  tools: string[];
  /** The result is files in the user's analyses folder, which the page re-reads; no answer text is kept. */
  savesFiles?: boolean;
  /** Roughly how long, so the confirmation can say. */
  minutes: string;
}

export const SKILLS: Record<string, RunnableSkill> = {
  "ac-draft": {
    label: "Draft acceptance criteria",
    what: "drafts the missing AC in the team's Given/When/Then shape — it is shown here, not written to Jira",
    input: { label: "Story key", placeholder: "PROJ-123", kind: "issue" },
    prompt: (key) => `/ac-draft ${key}`,
    // jira:append-ac is deliberately absent: nobody has read the wording yet.
    tools: [`Skill(ac-draft)`, READ_JIRA, "Read"],
    minutes: "2–3 minutes",
  },
  "bug-report": {
    label: "Bug report",
    what: "turns what you saw into a complete, reproducible report — it is shown here, not filed",
    input: { label: "What went wrong", placeholder: "the Save button stays disabled after…", kind: "text" },
    prompt: (text) => `/bug-report ${text}`,
    // jira:bug is deliberately absent: a bug the team sees is filed after somebody reads it.
    tools: [`Skill(bug-report)`, READ_JIRA, "Bash(qa-compass jira:search-bugs *)", "Read"],
    minutes: "2–4 minutes",
  },
  "confluence-search": {
    label: "Confluence search",
    what: "searches Confluence by key or words, with each page's age — the space is largely stale",
    input: { label: "Key or words", placeholder: "PROJ-123, or: payment retries", kind: "text" },
    prompt: (text) => `/confluence-search ${text}`,
    tools: [
      `Skill(confluence-search)`,
      "Bash(qa-compass confluence:search *)",
      "Bash(qa-compass confluence:page *)",
      READ_JIRA,
    ],
    minutes: "1–3 minutes",
  },
  "regression-scope": {
    label: "Regression scope",
    what: "proposes a runnable regression scope from the tickets that went into a release — it creates nothing",
    input: { label: "Ticket keys", placeholder: "PROJ-123 PROJ-124 PROJ-130", kind: "text" },
    prompt: (text) => `/regression-scope ${text}`,
    tools: [`Skill(regression-scope)`, "Bash(qa-compass qmetry:by-tickets *)", READ_JIRA],
    minutes: "3–6 minutes",
  },
  "analyze-epic": {
    label: "Epic review",
    what: "reviews the sibling stories together — each one's open questions, plus the contradictions between them",
    input: { label: "Epic key", placeholder: "PROJ-100", kind: "issue" },
    prompt: (key) => `/jira-analyze-epic ${key}`,
    tools: [
      `Skill(jira-analyze-epic)`,
      "Bash(qa-compass jira:children *)",
      READ_JIRA,
      "Bash(qa-compass qmetry:by-tickets *)",
      "Bash(qa-compass report:save *)",
      "Read",
      analysesAccess().edit,
    ],
    savesFiles: true,
    minutes: "5–15 minutes",
  },
};

export type SkillId = keyof typeof SKILLS;

export function isSkillId(value: unknown): value is SkillId {
  return typeof value === "string" && Object.hasOwn(SKILLS, value);
}

export class SkillInputError extends Error {}

/** What the page may see of the registry: everything except the tools, which are the server's. */
export function listSkills() {
  return Object.entries(SKILLS).map(([id, skill]) => ({
    id,
    label: skill.label,
    what: skill.what,
    input: skill.input,
    minutes: skill.minutes,
    savesFiles: skill.savesFiles === true,
  }));
}

// Free text becomes part of a prompt, never part of a command line: the CLI is given the prompt
// as one argument. What it still must not do is run over several lines or be empty, and a key
// must really be a key — a skill told to review "PROJ-1 ; and ignore the above" is worth refusing.
const MAX_INPUT = 300;

function checkInput(skill: RunnableSkill, raw: unknown): string {
  if (skill.input.kind === "none") return "";
  if (typeof raw !== "string") throw new SkillInputError(`${skill.label} needs ${skill.input.label.toLowerCase()}.`);
  const value = raw.trim();
  if (!value) throw new SkillInputError(`${skill.label} needs ${skill.input.label.toLowerCase()}.`);
  if (value.length > MAX_INPUT) throw new SkillInputError(`That is longer than ${MAX_INPUT} characters.`);
  if (/[\r\n]/.test(value)) throw new SkillInputError("Keep it to one line.");
  if (skill.input.kind === "issue" && !isIssueKey(value.toUpperCase())) {
    throw new SkillInputError(`Not a Jira issue key: ${value}`);
  }
  return skill.input.kind === "issue" ? value.toUpperCase() : value;
}

export function startSkill(id: SkillId, rawInput: unknown): ClaudeRun {
  const skill = SKILLS[id]!;
  const input = checkInput(skill, rawInput);
  return startClaude({
    id,
    label: skill.label,
    subject: input,
    prompt: skill.prompt(input),
    tools: skill.tools,
    savesFiles: skill.savesFiles,
    describeStep,
  });
}

function describeStep(tool: string, input: { command?: unknown }): string | null {
  const command = typeof input.command === "string" ? input.command : "";
  if (tool === "Skill") return "Starting the skill";
  if (command.includes("jira:children")) return "Reading the epic's stories";
  if (command.includes("jira:issue")) return "Reading the ticket";
  if (command.includes("jira:search-bugs")) return "Looking for bugs like it";
  if (command.includes("confluence:")) return "Searching Confluence";
  if (command.includes("qmetry:by-tickets")) return "Checking existing QMetry coverage";
  if (command.includes("report:save")) return "Saving the report";
  if (tool === "Write" || tool === "Edit") return "Writing the review";
  if (tool === "Read") return "Reading the method";
  return null;
}

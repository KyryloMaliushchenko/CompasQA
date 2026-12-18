import { isIssueKey } from "./agent.ts";
import { startClaude, type ClaudeRun } from "./claudeRun.ts";

/**
 * A question a tester types about the story in front of them, answered by Claude Code.
 *
 * The page states facts and refuses to judge — the pipeline derives states and gives no advice,
 * the run report makes the viewer look rather than deciding for them, and the requirement-changes
 * stage never says "re-run the analysis" because whether a reworded line changes a test is the
 * tester's call. That stays true. This is the other half of it: where the page has deliberately
 * not judged, the viewer can **ask**, and what comes back arrives marked as an answer from Claude,
 * with its cost, never as something the page counted.
 *
 * Three things keep it inside the rules the rest of the server follows:
 *
 * 1. **The question is content, not control.** The prompt below is the server's, fixed, and so is
 *    the tool list; the viewer's words go in as the question, exactly as `/bug-report` takes what
 *    the tester saw. The browser never decides *what* runs — which is what "the prompt is never
 *    built from what the browser sent" is protecting.
 * 2. **It can only read.** Not one write command is in the list, so there is nothing a headless
 *    run would need a person to approve. That is the whole reason a skill run has its writing
 *    tool removed, applied here from the start rather than as a subtraction.
 * 3. **One turn is one run.** It goes through the same single lock, the same cockpit, the same
 *    Stop as a review, and the process exits when the answer does. A chat window that held the
 *    lock while somebody typed would block every other run on the machine.
 *
 * A follow-up resumes the CLI's own session, so the thread is a conversation rather than a row of
 * unrelated questions — and the same session id is what the page hands to the terminal when the
 * answer ends in something only Claude Code may do.
 */

export class AskInputError extends Error {}

/**
 * Everything the question may reach, and it is all reading.
 *
 * `jira:issue` and `analysis:detail` are the story and its saved review; the two QMetry reads are
 * the cases and the cycles they ran in; `jira:history` is what moved since.
 * `Read` lets it open a saved report in the user's analyses folder (added to the run by claudeRun). `jira:search-bugs` finds whether
 * a failure already has a bug somewhere — the one lookup that stops a duplicate being filed.
 *
 * `jira:children` was added by the first real question asked here: on an epic, "where do I start"
 * is answered by its stories, and the run said so itself rather than guessing — "I could not list
 * the children because that command needed an approval this session cannot give". A read a
 * question plainly needs belongs in this list; what never does is anything that writes.
 */
const ASK_TOOLS = [
  "Bash(qa-compass jira:issue *)",
  "Bash(qa-compass jira:children *)",
  "Bash(qa-compass jira:history *)",
  "Bash(qa-compass jira:search-bugs *)",
  "Bash(qa-compass analysis:detail *)",
  "Bash(qa-compass cases:story *)",
  "Bash(qa-compass runs:story *)",
  "Bash(qa-compass qmetry:cycle-results *)",
  "Read",
];

// Long enough for a real question with a case key and what was seen; short enough that nobody
// pastes a log into it and pays for reading it back.
const MAX_QUESTION = 600;
// A thread is a session's worth of thinking, not a transcript of the week.
const MAX_TURNS = 20;
// Threads cost nothing but memory, and the memory is a server somebody leaves running for days.
const MAX_THREADS = 12;

export interface AskTurn {
  question: string;
  /** What Claude answered. Null while the run is going, and on a run that failed or was stopped. */
  answer: string | null;
  error: string | null;
  at: string;
}

export interface AskThread {
  issueKey: string;
  /** The CLI session the next question resumes, and the one the terminal hand-off continues. */
  sessionId: string | null;
  turns: AskTurn[];
}

const threads = new Map<string, AskThread>();

export function askThread(issueKey: string): AskThread {
  return threads.get(issueKey) ?? { issueKey, sessionId: null, turns: [] };
}

/**
 * The first question of a thread carries the briefing; the rest are just the question, because
 * the session already holds everything said before it. Repeating the briefing each turn would
 * pay for it again and tell Claude things it has in front of it.
 */
function brief(issueKey: string, question: string): string {
  return [
    `A tester is looking at ${issueKey} in QA Compass and asks:`,
    "",
    question,
    "",
    "Answer them where they are: they are testing this story, the card in front of them already",
    "shows its status, sub-tasks, test cases, cycles and bugs, and what they want is what to do.",
    "",
    "Read before answering — do not guess what Jira or the test management tool holds:",
    `  qa-compass jira:issue ${issueKey}`,
    `  qa-compass analysis:detail ${issueKey}`,
    `  qa-compass cases:story ${issueKey}`,
    `  qa-compass runs:story ${issueKey}`,
    `  qa-compass jira:history ${issueKey}`,
    "Read only what the question needs: runs:story costs a request per test case. A project with no test management tool has no cases or runs to read: cases:story says so.",
    "",
    "You can only read. Nothing here can write to Jira or QMetry, and you must not pretend",
    "otherwise. Where the next step is a write, name it and leave it to them — the console has",
    "its own buttons for creating QA sub-tasks, creating test cases, commenting open questions,",
    "creating a cycle and reporting a run.",
    "",
    "Answer in a few short steps. Be concrete, skip the preamble, and do not restate what they",
    "can see. Where you are unsure, say what you would check instead of guessing. Where the",
    "answer is a judgement rather than a fact, say so — they are the one who decides.",
    "",
    "It is read in a narrow panel: plain sentences and short bullet lists, **bold** and `code`",
    "where they help, and no headings, tables or fenced blocks — the panel renders that much and",
    "nothing else, so anything further arrives as its own punctuation.",
  ].join("\n");
}

function checkQuestion(raw: unknown): string {
  if (typeof raw !== "string") throw new AskInputError("Type a question first.");
  // A pasted column of keys or a wrapped sentence is one question, not several lines of prompt.
  const question = raw.replace(/\s+/g, " ").trim();
  if (!question) throw new AskInputError("Type a question first.");
  if (question.length > MAX_QUESTION) {
    throw new AskInputError(`That is longer than ${MAX_QUESTION} characters — ask it shorter.`);
  }
  return question;
}

export function startAsk(rawKey: string, rawQuestion: unknown): ClaudeRun {
  const issueKey = rawKey.toUpperCase();
  if (!isIssueKey(issueKey)) throw new AskInputError(`Not a Jira issue key: ${rawKey}`);
  const question = checkQuestion(rawQuestion);

  const thread = threads.get(issueKey) ?? { issueKey, sessionId: null, turns: [] };
  const resume = thread.sessionId;
  const turn: AskTurn = { question, answer: null, error: null, at: new Date().toISOString() };

  const run = startClaude({
    id: "ask",
    label: "Question",
    subject: issueKey,
    prompt: resume ? question : brief(issueKey, question),
    tools: ASK_TOOLS,
    resume,
    describeStep,
    onFinish: (finished) => {
      turn.answer = finished.output?.trim() || null;
      turn.error = finished.error ?? null;
      // A resume that was refused never reaches an init event, so the session it was given is
      // gone from the CLI's own store: drop it rather than failing the same way for ever.
      thread.sessionId = finished.sessionId ?? (finished.state === "failed" ? null : thread.sessionId);
    },
  });

  // Only once the run has actually started — a 409 or a missing CLI must not leave a question in
  // the thread that nobody ever asked.
  thread.turns.push(turn);
  if (thread.turns.length > MAX_TURNS) thread.turns.splice(0, thread.turns.length - MAX_TURNS);
  threads.delete(issueKey);
  threads.set(issueKey, thread);
  for (const stale of [...threads.keys()].slice(0, Math.max(0, threads.size - MAX_THREADS))) {
    threads.delete(stale);
  }
  return run;
}

/** What the page shows while it waits, instead of a tool name. */
function describeStep(tool: string, input: { command?: unknown }): string | null {
  const command = typeof input.command === "string" ? input.command : "";
  if (command.includes("jira:issue")) return "Reading the story";
  if (command.includes("jira:children")) return "Reading the stories under it";
  if (command.includes("jira:history")) return "Reading what changed";
  if (command.includes("jira:search-bugs")) return "Looking for bugs like it";
  if (command.includes("analysis:detail")) return "Reading the saved analysis";
  if (command.includes("cases:story")) return "Reading the test cases";
  if (command.includes("runs:story")) return "Reading the cycles and their results";
  if (command.includes("qmetry:cycle-results")) return "Reading the cycle";
  if (tool === "Read") return "Reading the report";
  return null;
}

/**
 * What a run result means, whatever the tool calls it. QMetry writes "Pass", another tool "PASSED",
 * and a team may add results of its own. A result is shown as the tool wrote it: a tester looks
 * for that word in the tool. Counting, colouring and every verdict go by its outcome instead.
 */
export type ResultOutcome = "pass" | "fail" | "blocked" | "not-run" | "other";

export interface ResultVocabulary {
  /** The tool's name for a case that sits in a cycle and has no result yet. */
  readonly notRun: string;
  /**
   * The outcome of one result name. A name the tool's vocabulary does not know is "other". It
   * counts as run, because somebody set it, and it is never taken for a pass.
   */
  outcome(name: string): ResultOutcome;
}

export function resultVocabulary(notRun: string, known: Record<string, Exclude<ResultOutcome, "other">>): ResultVocabulary {
  const outcomes = new Map<string, ResultOutcome>(Object.entries(known));
  outcomes.set(notRun, "not-run");
  return { notRun, outcome: (name) => outcomes.get(name) ?? "other" };
}

/**
 * QMetry's built-in results. Any other name is "other": an in-progress result, or one a project
 * added. So a case still being worked on never makes a story look done.
 */
export const QMETRY_RESULTS = resultVocabulary("Not Executed", { Pass: "pass", Fail: "fail", Blocked: "blocked" });

/** The outcome of each name, for a report that a page reads without knowing the tool. */
export function outcomesOf(names: Iterable<string>, vocabulary: ResultVocabulary): Record<string, ResultOutcome> {
  const outcomes: Record<string, ResultOutcome> = {};
  for (const name of names) outcomes[name] = vocabulary.outcome(name);
  return outcomes;
}

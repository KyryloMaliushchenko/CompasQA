/**
 * Where a story's test cases were run: every cycle that holds any of them, with the results of the
 * story's own cases only — a release cycle holds hundreds of other cases. Pure: the adapter reads
 * the tool, this only adds up. A "cycle" is whatever the tool groups runs in.
 *
 * A result is kept under the tool's own name, and judged by the outcome the tool's vocabulary
 * gives it (`src/testManagement/results.ts`), never by the name.
 */
import type { ResultOutcome, ResultVocabulary } from "./testManagement/results.js";

/** One cycle that holds a case, and the case's result there. */
export interface CaseCycle {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  /** The case's result in that cycle; null when it was never executed there. */
  executionResult: string | null;
}

export interface StoryRunCycle {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  /** How many of the story's test cases this cycle holds. */
  cases: number;
  /** Results of those cases, most frequent first; a case without a result has the tool's not-run name. */
  byResult: { name: string; count: number }[];
}

export interface StoryRuns {
  /** Cycles holding the most of the story's cases first. */
  cycles: StoryRunCycle[];
  /** The story's cases that are in no cycle at all. */
  neverRun: string[];
  /**
   * How many of the story's cases have a result in at least one cycle, each case counted once.
   * Adding up the cycles counts a case run in two of them twice. The cycles carry no execution
   * dates here, so this says what was run, not what its latest result is.
   */
  casesExecuted: number;
  /** The outcome of every result name above, and of every name in a retest entry. */
  outcomes: Record<string, ResultOutcome>;
}

/** Each case's result per cycle. A case in one cycle twice counts once, by the result it has. */
function resultsByCase(
  caseCycles: { testCaseKey: string; cycles: CaseCycle[] }[],
  vocabulary: ResultVocabulary,
): Map<string, Map<string, string>> {
  const results = new Map<string, Map<string, string>>();
  for (const { testCaseKey, cycles } of caseCycles) {
    const byCycle = results.get(testCaseKey) ?? new Map<string, string>();
    for (const cycle of cycles) {
      const result = cycle.executionResult ?? vocabulary.notRun;
      const before = byCycle.get(cycle.key);
      if (before === undefined || vocabulary.outcome(before) === "not-run") byCycle.set(cycle.key, result);
    }
    results.set(testCaseKey, byCycle);
  }
  return results;
}

export function summariseStoryRuns(
  caseCycles: { testCaseKey: string; cycles: CaseCycle[] }[],
  vocabulary: ResultVocabulary,
): StoryRuns {
  const results = resultsByCase(caseCycles, vocabulary);
  const about = new Map<string, CaseCycle>();
  for (const { cycles } of caseCycles) for (const cycle of cycles) if (!about.has(cycle.key)) about.set(cycle.key, cycle);

  const neverRun: string[] = [];
  let casesExecuted = 0;
  const perCycle = new Map<string, string[]>();
  const outcomes: Record<string, ResultOutcome> = {};
  for (const [testCaseKey, byCycle] of results) {
    if (byCycle.size === 0) neverRun.push(testCaseKey);
    let executed = false;
    for (const [cycleKey, result] of byCycle) {
      outcomes[result] = vocabulary.outcome(result);
      if (outcomes[result] !== "not-run") executed = true;
      perCycle.set(cycleKey, [...(perCycle.get(cycleKey) ?? []), result]);
    }
    if (executed) casesExecuted += 1;
  }

  const cycles = [...perCycle].map(([key, caseResults]) => {
    const cycle = about.get(key)!;
    const counts = new Map<string, number>();
    for (const result of caseResults) counts.set(result, (counts.get(result) ?? 0) + 1);
    return {
      id: cycle.id,
      key: cycle.key,
      summary: cycle.summary,
      status: cycle.status,
      cases: caseResults.length,
      byResult: [...counts]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
  });
  cycles.sort((a, b) => b.cases - a.cases || a.key.localeCompare(b.key));
  return { cycles, neverRun, casesExecuted, outcomes };
}

/** A bug linked to the story's executions, with Jira's word on whether it is finished. */
export interface StoryBug {
  key: string;
  status: string | null;
  /** Jira's status category: "done" for Closed, Cancelled, QA Done… whatever the workflow calls it. */
  statusCategory: string | null;
  /** Each execution it was linked to: the case, and the cycle that execution belongs to. */
  links: { cycle: string; testCaseKey: string }[];
}

export interface RetestEntry {
  bug: string;
  bugStatus: string | null;
  testCaseKey: string;
  /** The cycle where the bug was linked, and the result the case still has there. */
  cycle: string;
  result: string;
  /** The case's results in its other cycles — a pass there may be the retest, or may predate the bug. */
  elsewhere: { cycle: string; result: string }[];
}

/**
 * Executions whose bug Jira calls finished while the case still fails where the bug was found.
 *
 * Facts, not a verdict: the cycles carry no execution dates here, so a pass in another cycle cannot
 * be told apart from one that came before the bug — it is listed beside the entry for the reader to
 * weigh rather than used to drop it. A cancelled bug lands here too, and should: the case is still
 * red, and somebody has to decide whether the case or the bug was wrong. Only a fail or a blocked
 * result is red: a result the vocabulary does not know is not a failure either.
 */
export function retestQueue(
  caseCycles: { testCaseKey: string; cycles: CaseCycle[] }[],
  bugs: StoryBug[],
  vocabulary: ResultVocabulary,
): RetestEntry[] {
  const results = resultsByCase(caseCycles, vocabulary);
  const queue: RetestEntry[] = [];
  for (const bug of bugs) {
    if (bug.statusCategory !== "done") continue;
    for (const link of bug.links) {
      const byCycle = results.get(link.testCaseKey);
      const result = byCycle?.get(link.cycle);
      if (!byCycle || result === undefined) continue;
      const outcome = vocabulary.outcome(result);
      if (outcome !== "fail" && outcome !== "blocked") continue;
      queue.push({
        bug: bug.key,
        bugStatus: bug.status,
        testCaseKey: link.testCaseKey,
        cycle: link.cycle,
        result,
        elsewhere: [...byCycle]
          .filter(([cycle]) => cycle !== link.cycle)
          .map(([cycle, other]) => ({ cycle, result: other })),
      });
    }
  }
  return queue.sort((a, b) => a.bug.localeCompare(b.bug) || a.testCaseKey.localeCompare(b.testCaseKey));
}

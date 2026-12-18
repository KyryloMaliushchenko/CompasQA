/**
 * Where a story's test cases were run: every test cycle that holds any of them, with the results of
 * the story's own cases only — a release cycle holds hundreds of other cases. Pure: the command
 * reads QMetry, this only adds up.
 */
import type { QMetryTestCaseCycle } from "./skills/qmetry.js";

export const NOT_EXECUTED = "Not Executed";

export interface StoryRunCycle {
  id: string;
  key: string;
  summary: string;
  status: string | null;
  /** How many of the story's test cases this cycle holds. */
  cases: number;
  /** Results of those cases, most frequent first; a case without a result is "Not Executed". */
  byResult: { name: string; count: number }[];
}

export interface StoryRuns {
  /** Cycles holding the most of the story's cases first. */
  cycles: StoryRunCycle[];
  /** The story's cases that are in no cycle at all. */
  neverRun: string[];
  /**
   * How many of the story's cases have a result in at least one cycle, each case counted once.
   * Adding up the cycles counts a case run in two of them twice. QMetry gives no execution dates
   * here, so this says what was run, not what its latest result is.
   */
  casesExecuted: number;
}

export function summariseStoryRuns(
  caseCycles: { testCaseKey: string; cycles: QMetryTestCaseCycle[] }[],
): StoryRuns {
  const byCycle = new Map<string, { cycle: QMetryTestCaseCycle; results: Map<string, string> }>();
  const neverRun: string[] = [];
  const executed = new Set<string>();

  for (const { testCaseKey, cycles } of caseCycles) {
    if (cycles.length === 0) neverRun.push(testCaseKey);
    if (cycles.some((cycle) => (cycle.executionResult ?? NOT_EXECUTED) !== NOT_EXECUTED)) executed.add(testCaseKey);
    for (const cycle of cycles) {
      const entry = byCycle.get(cycle.key) ?? { cycle, results: new Map<string, string>() };
      // A case can sit in one cycle twice (two versions); it counts once, by the result it has.
      const result = cycle.executionResult ?? NOT_EXECUTED;
      if (!entry.results.has(testCaseKey) || entry.results.get(testCaseKey) === NOT_EXECUTED) {
        entry.results.set(testCaseKey, result);
      }
      byCycle.set(cycle.key, entry);
    }
  }

  const cycles = [...byCycle.values()].map(({ cycle, results }) => {
    const counts = new Map<string, number>();
    for (const result of results.values()) counts.set(result, (counts.get(result) ?? 0) + 1);
    return {
      id: cycle.id,
      key: cycle.key,
      summary: cycle.summary,
      status: cycle.status,
      cases: results.size,
      byResult: [...counts]
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    };
  });
  cycles.sort((a, b) => b.cases - a.cases || a.key.localeCompare(b.key));
  return { cycles, neverRun, casesExecuted: executed.size };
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
  /** The case's results in its other cycles — a Pass there may be the retest, or may predate the bug. */
  elsewhere: { cycle: string; result: string }[];
}

const FAILING = new Set(["Fail", "Blocked"]);

/**
 * Executions whose bug Jira calls finished while the case still fails where the bug was found.
 *
 * Facts, not a verdict: QMetry gives no execution dates here, so a Pass in another cycle cannot be
 * told apart from one that came before the bug — it is listed beside the entry for the reader to
 * weigh rather than used to drop it. A cancelled bug lands here too, and should: the case is still
 * red, and somebody has to decide whether the case or the bug was wrong.
 */
export function retestQueue(
  caseCycles: { testCaseKey: string; cycles: QMetryTestCaseCycle[] }[],
  bugs: StoryBug[],
): RetestEntry[] {
  // A case in one cycle twice counts by the result it has, as in summariseStoryRuns.
  const results = new Map<string, Map<string, string>>();
  for (const { testCaseKey, cycles } of caseCycles) {
    const byCycle = new Map<string, string>();
    for (const cycle of cycles) {
      const result = cycle.executionResult ?? NOT_EXECUTED;
      if (!byCycle.has(cycle.key) || byCycle.get(cycle.key) === NOT_EXECUTED) byCycle.set(cycle.key, result);
    }
    results.set(testCaseKey, byCycle);
  }

  const queue: RetestEntry[] = [];
  for (const bug of bugs) {
    if (bug.statusCategory !== "done") continue;
    for (const link of bug.links) {
      const byCycle = results.get(link.testCaseKey);
      const result = byCycle?.get(link.cycle);
      if (!byCycle || !result || !FAILING.has(result)) continue;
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

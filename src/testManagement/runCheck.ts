/**
 * Runs `tool:check` against an adapter: reads the cases and the runs of a real story and checks
 * that what came back is something QA Compass can show. The adapter, the stories to try and the
 * explanation of a failure are passed in, so this runs as well against a fake as against a tool.
 */
import { NotSupportedError, type CapabilityName, type StoryCase, type StoryRunsReport, type TestManagementAdapter } from "./types.js";
import { READ_CAPABILITIES, type CapabilityCheck, type ToolCheck } from "./check.js";

export interface CheckInput {
  adapter: TestManagementAdapter;
  project: string;
  /** Stories to read, in order, until one has test cases linked. */
  stories: string[];
  /** A failure in words a person can act on. */
  explain: (error: unknown) => string;
  now?: () => Date;
}

const STORY_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

/** What is wrong with the cases as read, so as not to show them; empty when nothing is. */
export function problemsWithCases(cases: StoryCase[]): string[] {
  const problems: string[] = [];
  cases.forEach((testCase, index) => {
    const which = `case ${index + 1}`;
    if (typeof testCase.key !== "string" || !testCase.key.trim()) problems.push(`${which} has no key`);
    if (typeof testCase.summary !== "string" || !testCase.summary.trim()) problems.push(`${which} has no summary`);
    if (testCase.url !== null && !/^https?:\/\//.test(String(testCase.url))) problems.push(`${which} has a link that is not one`);
  });
  const keys = cases.map((testCase) => testCase.key);
  if (new Set(keys).size !== keys.length) problems.push("the same case is listed twice");
  return problems;
}

/** What is wrong with the runs as read; the counts must add up and every result must mean something. */
export function problemsWithRuns(runs: StoryRunsReport, casesRead: number): string[] {
  const problems: string[] = [];
  if (runs.testCases !== casesRead) problems.push(`it counted ${runs.testCases} test cases where ${casesRead} were read`);
  for (const cycle of runs.cycles) {
    if (!cycle.key) problems.push("a cycle has no key");
    const counted = cycle.byResult.reduce((sum, result) => sum + result.count, 0);
    if (counted !== cycle.cases) problems.push(`${cycle.key || "a cycle"} holds ${cycle.cases} cases but has ${counted} results`);
    for (const result of cycle.byResult) {
      if (!Object.hasOwn(runs.outcomes, result.name)) problems.push(`the result "${result.name}" has no outcome`);
    }
  }
  if (runs.casesExecuted > runs.testCases) problems.push("more cases were run than the story has");
  return problems;
}

export async function runToolCheck(input: CheckInput): Promise<ToolCheck> {
  const { adapter } = input;
  const capabilities: CapabilityCheck[] = [];
  const add = (capability: CapabilityName, outcome: CapabilityCheck["outcome"], detail: string) =>
    capabilities.push({ capability, outcome, detail });

  // Reading the cases: the first story that has any is the one the runs are read on too.
  let story: string | null = null;
  let cases: StoryCase[] = [];
  const stories = input.stories.filter((key) => STORY_KEY.test(key));
  if (!adapter.info.can.readCases) {
    add("readCases", "skipped", `QA Compass does not read test cases from ${adapter.info.label}.`);
  } else if (stories.length === 0) {
    add("readCases", "skipped", "No story to read was found in the project.");
  } else {
    let failure: string | null = null;
    for (const key of stories) {
      try {
        const read = await adapter.storyCases(key);
        if (read.length > 0) {
          story = key;
          cases = read;
          break;
        }
      } catch (error) {
        failure = error instanceof NotSupportedError ? error.message : input.explain(error);
        break;
      }
    }
    if (failure) {
      add("readCases", "failed", failure);
    } else if (!story) {
      add(
        "readCases",
        "skipped",
        `${adapter.info.label} answered for ${stories.join(", ")}, but none has test cases linked, so nothing was read to check. ` +
          "Run it again with --story and a story that has some.",
      );
    } else {
      const problems = problemsWithCases(cases);
      add(
        "readCases",
        problems.length ? "failed" : "passed",
        problems.length
          ? `${cases.length} cases of ${story} were read, but ${problems.join("; ")}.`
          : `${cases.length} test cases of ${story} were read.`,
      );
    }
  }

  // Reading the runs, on the story whose cases were just read.
  if (!adapter.info.can.readRuns) {
    add("readRuns", "skipped", `QA Compass does not read test runs from ${adapter.info.label}.`);
  } else if (!story || capabilities.some((entry) => entry.capability === "readCases" && entry.outcome === "failed")) {
    add("readRuns", "skipped", "Runs are read on a story whose test cases were read, and there was none.");
  } else {
    try {
      const runs = await adapter.storyRuns(story);
      const problems = problemsWithRuns(runs, cases.length);
      if (problems.length) {
        add("readRuns", "failed", `The runs of ${story} were read, but ${problems.join("; ")}.`);
      } else if (runs.cycles.length === 0) {
        add(
          "readRuns",
          "skipped",
          `${adapter.info.label} answered, but no cycle holds the cases of ${story}, so no result was read to check. ` +
            "Run it again with --story and a story whose cases have run.",
        );
      } else {
        const results = runs.cycles.reduce((sum, cycle) => sum + cycle.cases, 0);
        add("readRuns", "passed", `${runs.cycles.length} cycles with ${results} results for ${story} were read.`);
      }
    } catch (error) {
      add("readRuns", "failed", error instanceof NotSupportedError ? error.message : input.explain(error));
    }
  }

  // A write cannot be proven by reading. A verified tool offers what it declares and reads every
  // write back as it happens; an experimental one does not write at all.
  for (const [name, declared] of Object.entries(adapter.info.can) as [CapabilityName, boolean][]) {
    if (READ_CAPABILITIES.includes(name) || !declared) continue;
    add(
      name,
      "skipped",
      adapter.info.maturity === "verified"
        ? "Not tried: a write is not checked by reading. It is offered, and read back each time it runs."
        : `Not offered: ${adapter.info.label} support is experimental, and reads only.`,
    );
  }

  return {
    version: 1,
    project: input.project,
    tool: adapter.info.kind,
    checkedAt: (input.now?.() ?? new Date()).toISOString(),
    story,
    capabilities,
  };
}

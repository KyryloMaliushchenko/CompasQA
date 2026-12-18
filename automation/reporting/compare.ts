import type { RunDelta, RunRecord, TestRecord } from "./types.js";

const byId = (record: RunRecord): Map<string, TestRecord> =>
  new Map(record.tests.map((test) => [test.id, test]));

/**
 * What changed since the last run — the part of the report worth reading first.
 *
 * The same reasoning as the accessibility and performance baselines: a full list of results is
 * noise once a suite is big enough, and the only question a reader actually has in the morning
 * is "what is different today". A test that has been failing for a week is not news; one that
 * failed for the first time last night is.
 */
/**
 * Whether an earlier run may be the baseline for this one.
 *
 * Working on a single test with `--grep` is the normal way to write one, and the full run that
 * follows must not report every test the filter left out as newly added. The other direction is
 * harmless: a test missing from the current run is simply not compared.
 */
export function canBeBaseline(candidate: RunRecord, currentIsFiltered: boolean): boolean {
  return currentIsFiltered || candidate.filtered !== true;
}

export function computeDelta(current: RunRecord, previous: RunRecord | null): RunDelta {
  if (!previous) {
    return { previous: null, newFailures: [], fixed: [], newlyFlaky: [], added: [] };
  }

  const before = byId(previous);

  const newFailures: TestRecord[] = [];
  const fixed: TestRecord[] = [];
  const newlyFlaky: TestRecord[] = [];
  const added: TestRecord[] = [];

  for (const test of current.tests) {
    const old = before.get(test.id);
    if (!old) {
      added.push(test);
      continue;
    }
    if (test.status === "failed" && old.status !== "failed") newFailures.push(test);
    if (test.status === "passed" && (old.status === "failed" || old.status === "flaky")) fixed.push(test);
    if (test.status === "flaky" && old.status !== "flaky") newlyFlaky.push(test);
  }

  // A test that used to fail and has since disappeared is deliberately not counted as fixed: it
  // was deleted or renamed, and calling that an improvement would report removed coverage as
  // progress. It shows up instead as a drop in `total`.
  return { previous: previous.startedAt, newFailures, fixed, newlyFlaky, added };
}

import { mapLimited } from "../mapLimited.js";
import { qmetryEntityUrl, qmetryTestCaseUrl, requireQMetry, type ProjectProfile } from "../projects.js";
import { getJiraIssueState } from "../skills/jira.js";
import {
  findQMetryFolderPathById,
  getQMetryCycleDefects,
  getQMetryTestCaseCycles,
  getQMetryTestCaseFolders,
  searchQMetryTestCasesByTicket,
} from "../skills/qmetry.js";
import { retestQueue, summariseStoryRuns } from "../storyRuns.js";
import { QMETRY_INFO } from "./info.js";
import { QMETRY_RESULTS } from "./results.js";
import type { StoryCase, StoryRunBug, StoryRunsReport, TestManagementAdapter } from "./types.js";

/**
 * QMetry Test Management for Jira (Cloud). Everything QA Compass does with test management was
 * first built here, so it can do all of it; the QMetry-only commands (folders, cycles, plans,
 * statuses, the automation field) still call src/skills/qmetry.ts directly.
 */
// QMetry cannot find a cycle by ticket, so runs are found from the cases, one request each; a few
// at a time keeps a 140-case story to seconds without flooding the API.
const CONCURRENCY = 6;

export function qmetryAdapter(profile: ProjectProfile): TestManagementAdapter {
  const qmetry = requireQMetry(profile);

  async function storyCases(storyKey: string, options: { folders?: boolean } = {}): Promise<StoryCase[]> {
    const testCases = await searchQMetryTestCasesByTicket(qmetry.projectId, storyKey);
    // The folder tree can be large (over a thousand folders), so it is read only when a case needs a path.
    const wantFolders = options.folders !== false && testCases.some((testCase) => testCase.folders?.length);
    const tree = wantFolders ? await getQMetryTestCaseFolders(qmetry.projectId) : [];
    return testCases.map((testCase) => {
      const folder = testCase.folders?.[0];
      return {
        key: testCase.key,
        summary: testCase.summary ?? "",
        status: testCase.status?.name ?? null,
        priority: testCase.priority?.name ?? null,
        folder: folder ? ((wantFolders && findQMetryFolderPathById(tree, folder.id)) || folder.name) : null,
        url: testCase.version ? qmetryTestCaseUrl(profile, testCase.id, testCase.version.versionNo) : null,
      };
    });
  }

  async function storyRuns(storyKey: string): Promise<StoryRunsReport> {
    const testCases = await searchQMetryTestCasesByTicket(qmetry.projectId, storyKey);
    const caseCycles = await mapLimited(testCases, CONCURRENCY, async (testCase) => ({
      testCaseKey: testCase.key.toUpperCase(),
      cycles: await getQMetryTestCaseCycles(testCase.id),
    }));
    const runs = summariseStoryRuns(caseCycles, QMETRY_RESULTS);

    // A release cycle carries bugs of every story in it; only those linked to this story's cases count.
    const storyCaseKeys = new Set(caseCycles.map(({ testCaseKey }) => testCaseKey));
    const bugs = new Map<string, StoryRunBug & { links: { cycle: string; testCaseKey: string }[] }>();
    const defectsPerCycle = await mapLimited(runs.cycles, CONCURRENCY, (cycle) => getQMetryCycleDefects(cycle.id));
    runs.cycles.forEach((cycle, index) => {
      for (const defect of defectsPerCycle[index]!) {
        if (!storyCaseKeys.has(defect.testCaseKey)) continue;
        const bug = bugs.get(defect.key) ?? {
          key: defect.key,
          summary: defect.summary,
          status: defect.status,
          statusCategory: null,
          cycles: [],
          testCaseKeys: [],
          links: [],
        };
        if (!bug.cycles.includes(cycle.key)) bug.cycles.push(cycle.key);
        if (!bug.testCaseKeys.includes(defect.testCaseKey)) bug.testCaseKeys.push(defect.testCaseKey);
        // The pair, kept: which case the bug was found on *in which cycle* is what a retest needs,
        // and the two lists above lose it.
        bug.links.push({ cycle: cycle.key, testCaseKey: defect.testCaseKey });
        bugs.set(defect.key, bug);
      }
    });

    // Whether a bug is finished is Jira's call, by status category — no list of status names would
    // keep up with the workflows. A bug that cannot be read stays without a category, and so out of
    // the retest queue rather than in it.
    const states = await mapLimited([...bugs.values()], CONCURRENCY, (bug) => getJiraIssueState(bug.key).catch(() => null));
    const storyBugs = [...bugs.values()].map((bug, index) => ({
      ...bug,
      status: states[index]?.status || bug.status,
      statusCategory: states[index]?.statusCategory ?? null,
    }));

    return {
      testCases: testCases.length,
      cycles: runs.cycles.map(({ id, ...cycle }) => ({ ...cycle, url: qmetryEntityUrl(profile, "TestCycleDetail", id) })),
      neverRun: runs.neverRun,
      casesExecuted: runs.casesExecuted,
      bugs: storyBugs.map(({ links: _links, ...bug }) => bug),
      retest: retestQueue(caseCycles, storyBugs, QMETRY_RESULTS),
      outcomes: runs.outcomes,
    };
  }

  return { info: QMETRY_INFO, storyCases, storyRuns };
}

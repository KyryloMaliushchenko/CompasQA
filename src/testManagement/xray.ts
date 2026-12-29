import { normalizeSiteUrl } from "../config.js";
import { requireXray, type ProjectProfile } from "../projects.js";
import { getJiraIssueBrief, searchAllJiraIssues } from "../skills/jira.js";
import { getXrayTestFolders, getXrayTestRuns } from "../skills/xray.js";
import { retestQueue, summariseStoryRuns } from "../storyRuns.js";
import { readLinkedBugs } from "./bugs.js";
import { XRAY_INFO } from "./info.js";
import { XRAY_RESULTS, caseCyclesFromRuns, coverageJql, defectLinks, folderPath } from "./xrayMapping.js";
import type { StoryCase, StoryRunsReport, TestManagementAdapter } from "./types.js";

/**
 * Xray Cloud, experimental: built from Xray's documentation by people without an Xray site, so it
 * reads only, and only what `tool:check` has passed on this computer (index.ts gates it).
 *
 * An Xray test is a Jira issue, so Jira answers what Jira holds — which tests cover the story, their
 * summaries, statuses, priorities — and Xray what only Xray knows: the folder a test is filed in,
 * and the runs. A Test Execution is what Xray groups runs in, so it stands where QMetry's cycle does.
 */
export function xrayAdapter(profile: ProjectProfile): TestManagementAdapter {
  const xray = requireXray(profile);
  const site = normalizeSiteUrl(profile.site);
  const browse = (key: string) => `${site}/browse/${key}`;

  const linkedTests = (storyKey: string) => searchAllJiraIssues(coverageJql(storyKey, xray), `Jira API (tests of ${storyKey})`);

  async function storyCases(storyKey: string, options: { folders?: boolean } = {}): Promise<StoryCase[]> {
    const tests = await linkedTests(storyKey);
    // Only Xray knows the folders. A list of stories needs none, and asks Xray nothing.
    const wantFolders = options.folders !== false && tests.length > 0;
    const folders = wantFolders ? await getXrayTestFolders(xray.region, tests.map((test) => test.id)) : new Map();
    if (wantFolders && !tests.some((test) => folders.has(test.id))) {
      // Every issue Jira found should be a test Xray knows. None of them is: the link or the issue
      // type names something else here, and the list would be coverage that is not coverage.
      throw new Error(
        `Xray API (tests) knows none of the ${tests.length} issues linked to ${storyKey} as "${xray.coverageLink}" as a test. ` +
          `Check xray.coverageLink and xray.testIssueType in the ${profile.key} profile.`,
      );
    }
    return tests.map((test) => ({
      key: test.key,
      summary: test.summary,
      status: test.status,
      priority: test.priority,
      folder: folderPath(folders.get(test.id)),
      url: browse(test.key),
    }));
  }

  async function storyRuns(storyKey: string): Promise<StoryRunsReport> {
    const tests = await linkedTests(storyKey);
    const runs = tests.length ? await getXrayTestRuns(xray.region, tests.map((test) => test.id)) : [];
    const caseCycles = caseCyclesFromRuns(tests, runs);
    const summary = summariseStoryRuns(caseCycles, XRAY_RESULTS);

    // Whether a bug is finished is Jira's call, by status category. A bug that cannot be read keeps
    // no category, and so stays out of the retest queue rather than in it.
    const bugs = await readLinkedBugs(defectLinks(tests, runs), getJiraIssueBrief);

    return {
      testCases: tests.length,
      cycles: summary.cycles.map(({ id: _id, ...cycle }) => ({ ...cycle, url: cycle.key ? browse(cycle.key) : null })),
      neverRun: summary.neverRun,
      casesExecuted: summary.casesExecuted,
      bugs: bugs.map(({ links: _links, ...bug }) => bug),
      retest: retestQueue(caseCycles, bugs, XRAY_RESULTS),
      outcomes: summary.outcomes,
    };
  }

  return { info: XRAY_INFO, storyCases, storyRuns };
}

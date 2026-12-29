import { requireCsv, type ProjectProfile } from "../projects.js";
import { getJiraIssueBrief } from "../skills/jira.js";
import { retestQueue, summariseStoryRuns, type CaseCycle } from "../storyRuns.js";
import { readLinkedBugs, type DefectLink } from "./bugs.js";
import { csvResults, type CsvImport, type ImportedCase } from "./csvImport.js";
import { readCsvImport } from "./importStore.js";
import { csvInfo, infoAfterImport } from "./info.js";
import type { StoryCase, StoryRunsReport, TestManagementAdapter } from "./types.js";

/**
 * A tool QA Compass cannot ask, read from its CSV exports: `cases:import` reads them into
 * `<home>/imports/<KEY>.json`, and this answers from that file. It asks nothing of the tool, so
 * it can be wrong only in one way the import cannot catch: the exports can be old. Its info says
 * when they were read, and every command that prints its answers prints that too.
 *
 * A story's coverage is the cases whose stories column names it. Its runs are the imported results
 * of those cases; a run is named as the export names it, so it has no link. Bugs are what the
 * results name: a Jira key is read from Jira, anything else is shown as written.
 */
const JIRA_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export function csvAdapter(profile: ProjectProfile): TestManagementAdapter {
  const csv = requireCsv(profile);
  const data = readCsvImport(profile.key);
  const info = infoAfterImport(csvInfo(csv), data);
  const vocabulary = csvResults(csv.results);
  const from = csv.tool ?? "your test management tool";

  function imported(): CsvImport {
    if (data) return data;
    throw new Error(
      `Nothing of ${profile.key} has been imported on this computer yet. Export its test cases from ${from} as CSV, ` +
        `then run: qa-compass cases:import ${profile.key} <cases.csv> [--runs <results.csv>]`,
    );
  }

  const casesOf = (storyKey: string): ImportedCase[] =>
    imported().testCases.filter((testCase) => testCase.stories.includes(storyKey.toUpperCase()));

  async function storyCases(storyKey: string): Promise<StoryCase[]> {
    return casesOf(storyKey).map(({ stories: _stories, ...testCase }) => testCase);
  }

  async function storyRuns(storyKey: string): Promise<StoryRunsReport> {
    const source = imported();
    if (!source.results) {
      throw new Error(
        `The last import of ${profile.key} (${source.importedAt}) had no results export, so nothing is known here about its runs. ` +
          `Import one with: qa-compass cases:import ${profile.key} <cases.csv> --runs <results.csv>`,
      );
    }
    const cases = casesOf(storyKey);
    // A result names its case as the results export wrote it; the cases export may differ in case.
    const caseKey = new Map(cases.map((testCase) => [testCase.key.toUpperCase(), testCase.key]));
    const results = source.results.filter((result) => caseKey.has(result.case.toUpperCase()));

    const caseCycles = cases.map((testCase) => ({
      testCaseKey: testCase.key,
      cycles: results
        .filter((result) => result.case.toUpperCase() === testCase.key.toUpperCase())
        .map((result): CaseCycle => ({ id: result.run, key: result.run, summary: result.run, status: null, executionResult: result.result })),
    }));
    const summary = summariseStoryRuns(caseCycles, vocabulary);

    const links: DefectLink[] = results.flatMap((result) =>
      result.defects.map((defect) => ({ defect, cycle: result.run, testCaseKey: caseKey.get(result.case.toUpperCase())! })),
    );
    // Only a Jira key is asked about: a bare number from another tracker would be read as some
    // Jira issue's id and answered about the wrong bug.
    const bugs = await readLinkedBugs(links, getJiraIssueBrief, (reference) => JIRA_KEY.test(reference));

    return {
      testCases: cases.length,
      cycles: summary.cycles.map(({ id: _id, ...cycle }) => ({ ...cycle, url: null })),
      neverRun: summary.neverRun,
      casesExecuted: summary.casesExecuted,
      bugs: bugs.map(({ links: _links, ...bug }) => bug),
      retest: retestQueue(caseCycles, bugs, vocabulary),
      outcomes: summary.outcomes,
    };
  }

  return { info, storyCases, storyRuns };
}

import { automationOf, readApproved } from "../automationApproval.js";
import { committedWithCase, listSuite, testsForCase, type SuiteTest } from "../automationSuite.js";
import { currentAtlassianAccountId } from "../config.js";
import { listProjects, qmetryTestCaseUrl, useProject } from "../projects.js";
import { searchQMetryTestCasesByOption } from "../skills/qmetry.js";

/**
 * The automation owner's queue, as JSON: every case proposed for automation and not yet decided,
 * and every case approved and not yet automated — across the projects this person owns the suite
 * of. Read-only.
 *
 * For anyone else it answers `{ "owner": false }` and asks QMetry nothing: the queue is the
 * owner's to read, and the console shows it to nobody else. That is a matter of what is shown,
 * not of secrecy — the proposals are a QMetry field any tester can see on the case itself.
 */
async function main() {
  // One Atlassian site per process (useAtlassianSite refuses a second), and the account id is a
  // per-site variable — so the site is chosen first, from the first project with a suite, and
  // the queue covers the owned projects on it. Often that is one project.
  const withSuite = listProjects().filter((project) => project.automation);
  if (withSuite.length > 0) useProject(withSuite[0]!.key);
  const me = withSuite.length > 0 ? currentAtlassianAccountId() : null;
  const owned = withSuite.filter((project) => project.automation?.owner === me && project.site === withSuite[0]!.site);
  if (owned.length === 0) {
    console.log(JSON.stringify({ owner: false, projects: [] }, null, 2));
    return;
  }

  const approved = readApproved();
  // Which approved case a test already names — read from the suite's code, once, and only when
  // there is an approval to look for. A suite that does not load is said, not fatal: the queue
  // is still worth reading without it.
  let suite: SuiteTest[] | null = null;
  let suiteError: string | null = null;
  const testsOf = (key: string) => {
    if (suite === null && suiteError === null) {
      try {
        suite = listSuite();
      } catch (error) {
        suiteError = error instanceof Error ? error.message : String(error);
      }
    }
    return suite === null
      ? undefined
      : testsForCase(suite, key).map(({ file, line, title }) => ({ file, line, title, committed: committedWithCase(file, key) }));
  };
  const projects = [];
  for (const profile of owned) {
    const project = useProject(profile.key);
    const automation = automationOf(project);
    if (!automation) continue;
    const [inProgress, automated] = await Promise.all([
      searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, automation.inProgress),
      searchQMetryTestCasesByOption(automation.projectId, automation.fieldId, automation.automated, {}, "summary"),
    ]);
    const done = new Set(automated.map((testCase) => testCase.key.toUpperCase()));
    const row = (testCase: (typeof inProgress)[number]) => ({
      key: testCase.key.toUpperCase(),
      summary: testCase.summary ?? "",
      priority: testCase.priority?.name ?? null,
      folder: testCase.folders?.map((folder) => folder.name).join(" / ") || null,
      url: testCase.version ? qmetryTestCaseUrl(project, testCase.id, testCase.version.versionNo) : null,
    });
    projects.push({
      key: project.key,
      ownerName: automation.ownerName,
      // Proposed: in progress in QMetry, with no decision in the approvals file yet.
      proposed: inProgress.filter((testCase) => !approved[testCase.key.toUpperCase()]).map(row),
      // Approved and still waiting for a test — what the owner owes the suite — with the tests
      // that already name it, if any: a committed one is what `mark-automated` needs.
      approved: inProgress
        .filter((testCase) => approved[testCase.key.toUpperCase()] && !done.has(testCase.key.toUpperCase()))
        .map((testCase) => {
          const key = testCase.key.toUpperCase();
          const tests = testsOf(key);
          return { ...row(testCase), approvedAt: approved[key]!.at, ...(tests ? { tests } : {}) };
        }),
    });
  }

  console.log(JSON.stringify({ owner: true, projects, ...(suiteError ? { suiteError } : {}) }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { loadJiraConfig } from "../config.js";
import {
  PRIORITY_NAMES,
  requireQMetry,
  qmetryEntityUrl,
  useSingleProject,
  type PriorityName,
  type ProjectProfile,
} from "../projects.js";
import { getJiraIssueReleaseFields } from "../skills/jira.js";
import {
  describeReleaseFields,
  EMPTY_RELEASE_FIELDS,
  hasReleaseFields,
  mergeReleaseFields,
  missingReleaseFields,
  releaseFieldsNotApplied,
  releaseFieldsToQMetry,
  type ReleaseFields,
} from "../releaseFields.js";
import {
  addQMetryTestPlanReleaseFields,
  createQMetryTestCycle,
  createQMetryTestPlan,
  findQMetryTestPlanBySummary,
  getQMetryCycleRequirementKeys,
  getQMetryCycleTestCaseKeys,
  getQMetryPlanCycleKeys,
  getQMetryTestCycle,
  getQMetryTestPlan,
  linkQMetryCycleToIssues,
  linkTestCasesToQMetryCycle,
  linkTestCyclesToQMetryPlan,
  resolveQMetryTestCaseKeys,
  toQMetryDate,
} from "../skills/qmetry.js";
import { checkRequiredText, JIRA_KEY_PATTERN } from "../validation.js";

/**
 * Creates a QMetry test cycle from a list of test case keys — one story's cases, or one tier of a
 * /regression-scope proposal — optionally inside a test plan and linked to the Jira issues it covers.
 *
 * Every key is resolved before anything is created; a key that does not resolve stops the run,
 * because a cycle silently missing cases is worse than no cycle. Everything created is then read
 * back: linking cases answers 200 "with warning" on partial success, linking a cycle to a plan
 * answers 204 whatever it matched, and linking requirements answers 2xx even when its JQL matched
 * nothing. What the run really produced is written to --out as it goes.
 */

const USAGE = `Usage:
  qa-compass qmetry:create-cycle <cycle.json> [--no-plan] [--dry-run] [--out result.json]
  qa-compass qmetry:create-cycle <cycle.json> --into <cycle key> [--dry-run]   add the cases to an existing cycle

cycle.json: { "summary": "…", "description": "…", "testCaseKeys": ["PROJ-TC-1", …],
              "priority": "High",
              "plannedStartDate": "2026-10-05", "plannedEndDate": "2026-10-09",
              "folderId": 123,
              "testPlan": { "summary": "…", "description": "…", "folderId": 123 },  // or { "key": "PROJ-TP-7" }
              "linkToIssues": ["PROJ-5010", "PROJ-5012"] }`;

interface CycleFile {
  summary: string;
  description?: string;
  testCaseKeys: string[];
  /** Blocker | High | Medium | Low — mapped to the project's own priority id. */
  priority?: PriorityName;
  plannedStartDate?: string;
  plannedEndDate?: string;
  folderId?: number;
  /** A new plan to create for this cycle, or an existing one to link it into. */
  testPlan?: { key?: string; summary?: string; description?: string; folderId?: number };
  /** The Jira issues this cycle covers — typically the story and its QA execution sub-task. */
  linkToIssues?: string[];
}

function validate(file: CycleFile): string[] {
  const problems: string[] = [];
  const summaryProblem = checkRequiredText("summary", file.summary);
  if (summaryProblem) problems.push(summaryProblem);

  if (!Array.isArray(file.testCaseKeys) || file.testCaseKeys.length === 0) {
    problems.push("testCaseKeys is empty");
  } else {
    const bad = file.testCaseKeys.filter((key) => !/^[A-Z][A-Z0-9]+-TC-\d+$/i.test(String(key)));
    if (bad.length) problems.push(`not test case keys: ${bad.join(", ")}`);
  }

  for (const field of ["plannedStartDate", "plannedEndDate"] as const) {
    const value = file[field];
    if (value !== undefined) {
      try {
        toQMetryDate(value);
      } catch (error) {
        problems.push(`${field}: ${(error as Error).message}`);
      }
    }
  }
  if (file.plannedStartDate && file.plannedEndDate && file.plannedStartDate > file.plannedEndDate) {
    problems.push("plannedStartDate is after plannedEndDate");
  }

  if (file.priority !== undefined && !PRIORITY_NAMES.includes(file.priority)) {
    problems.push(`priority must be one of ${PRIORITY_NAMES.join(", ")} (got ${JSON.stringify(file.priority)})`);
  }

  if (file.testPlan) {
    const { key, summary } = file.testPlan;
    if (key && summary) problems.push("testPlan has both a key and a summary — link into an existing plan, or create one");
    if (!key && !summary) problems.push("testPlan needs either a key (existing plan) or a summary (new plan)");
    if (key && !/^[A-Z][A-Z0-9]+-TP-\d+$/i.test(key)) problems.push(`testPlan.key "${key}" is not a test plan key`);
    if (summary) {
      const problem = checkRequiredText("testPlan.summary", summary);
      if (problem) problems.push(problem);
    }
  }

  if (file.linkToIssues !== undefined) {
    if (!Array.isArray(file.linkToIssues) || file.linkToIssues.length === 0) {
      problems.push("linkToIssues is present but empty — remove it, or name the issues this cycle covers");
    } else {
      const bad = file.linkToIssues.filter((key) => !JIRA_KEY_PATTERN.test(String(key).toUpperCase()));
      if (bad.length) problems.push(`not Jira issue keys: ${bad.join(", ")}`);
    }
  }

  return problems;
}

async function main() {
  const args = process.argv.slice(2);
  const valueOf = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const file = args.find((arg, index) => !arg.startsWith("--") && !["--into", "--out"].includes(args[index - 1] ?? ""));
  const dryRun = args.includes("--dry-run");
  const noPlan = args.includes("--no-plan");
  const intoKey = valueOf("--into");
  const outPath = valueOf("--out") ?? path.join(os.tmpdir(), `qmetry-cycle-${Date.now()}.json`);

  if (!file) {
    console.error(USAGE);
    process.exit(1);
  }

  const input = JSON.parse(await fs.readFile(file, "utf8")) as CycleFile;
  const problems = validate(input);
  if (problems.length) {
    console.error("The cycle file is incomplete — nothing was created:");
    problems.forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
  }

  // A cycle linked to issues covers a story, and a story's runs belong in a test plan — it is
  // what holds the first run, the re-test and the UAT run together, and what the Jira comment
  // reports beside the cycle. Refused rather than invented: the plan's folder is the user's choice.
  if (!intoKey && !noPlan && !input.testPlan && input.linkToIssues?.length) {
    console.error(
      `This cycle is linked to ${input.linkToIssues.join(", ")}, so it covers a story and belongs in a test plan.`,
    );
    console.error(
      'Add "testPlan": { "summary": "…", "folderId": … } — a plan that already carries that summary is reused, ' +
        'not duplicated — or "testPlan": { "key": "PROJ-TP-7" } to link into a named one. ' +
        "Pass --no-plan for a run that really should have none.",
    );
    process.exit(1);
  }

  const keys = [...new Set(input.testCaseKeys.map((key) => key.toUpperCase()))];
  // PROJ-TC-… keys name their project; a cycle lives in exactly one. The issues it is linked to
  // must belong to the same project, or the link would silently match nothing.
  const project = useSingleProject([...keys, ...(input.linkToIssues ?? []), ...(input.testPlan?.key ? [input.testPlan.key] : [])]);
  const qmetry = requireQMetry(project);
  const projectId = qmetry.projectId;

  const priorityId = input.priority === undefined ? undefined : qmetry.priorities[input.priority];
  if (input.priority !== undefined && priorityId === undefined) {
    console.error(`Project ${project.key} has no QMetry priority "${input.priority}" in its profile — nothing was created.`);
    process.exit(1);
  }
  // The cycle and its plan carry the same fix version and sprint as the story they cover. A tier
  // of a regression scope names no issue, so there is nothing to copy — said, not invented.
  const releaseFields = await readReleaseFields(input.linkToIssues ?? []);

  const description = describeCycle(input);
  const { found, missing } = await resolveQMetryTestCaseKeys(projectId, keys);

  if (missing.length) {
    console.error(`These test case keys do not exist in project ${projectId} (or are archived): ${missing.join(", ")}`);
    console.error("Nothing was created. Fix or remove them — a cycle silently missing cases would look complete.");
    process.exit(1);
  }

  console.log(`${intoKey ? `Add to ${intoKey}` : `New cycle "${input.summary}"`}: ${found.length} test case(s)`);
  if (input.priority && !intoKey) console.log(`Priority: ${input.priority} (id ${priorityId})`);
  if (input.plannedStartDate || input.plannedEndDate) {
    console.log(`Planned: ${input.plannedStartDate ?? "—"} … ${input.plannedEndDate ?? "—"}`);
  }
  if (input.testPlan && !intoKey) {
    if (input.testPlan.key) {
      console.log(`Test plan: link into the existing ${input.testPlan.key}`);
    } else {
      // A plan that already carries this summary is the story's plan from an earlier run: reuse it
      // rather than grow a second plan with the same name. The lookup is read-only, so the dry run
      // can say which of the two will happen.
      const existing = await findQMetryTestPlanBySummary(projectId, input.testPlan.summary!.trim());
      console.log(
        existing
          ? `Test plan: link into ${existing.key}, which already carries this summary`
          : `Test plan: create "${input.testPlan.summary}"`,
      );
    }
  }
  if (input.linkToIssues?.length) console.log(`Linked to: ${input.linkToIssues.join(", ")}`);
  if (input.linkToIssues?.length) {
    const missingFields = missingReleaseFields(releaseFields, {
      sprintFieldConfigured: project.jira.fields.sprint !== null,
    });
    console.log(
      `From the issue(s): ${describeReleaseFields(releaseFields)}` +
        (intoKey
          ? "  <- left alone: --into adds cases to a cycle that already exists"
          : missingFields.length
            ? `  <- not carried over: ${missingFields.join("; ")}`
            : ""),
    );
  }
  if (description !== input.description) {
    console.log(`The description gains the issue link(s): ${description!.split("\n").pop()}`);
  }

  if (dryRun) {
    console.log("\nDRY RUN — nothing created.");
    found.forEach((testCase) => console.log(`  ${testCase.key.padEnd(14)} v${testCase.versionNo}  ${testCase.summary}`));
    return;
  }

  let cycle: { id: string; key: string };
  if (intoKey) {
    const existing = await getQMetryTestCycle(intoKey);
    cycle = { id: existing.id, key: existing.key };
  } else {
    cycle = await createQMetryTestCycle({
      projectId,
      summary: input.summary.trim(),
      ...(description ? { description } : {}),
      ...(priorityId === undefined ? {} : { priority: priorityId }),
      ...(input.plannedStartDate ? { plannedStartDate: toQMetryDate(input.plannedStartDate) } : {}),
      ...(input.plannedEndDate ? { plannedEndDate: toQMetryDate(input.plannedEndDate) } : {}),
      ...(input.folderId !== undefined ? { folderId: input.folderId } : {}),
      ...releaseFieldsToQMetry(releaseFields),
    });
    console.log(`Created test cycle ${cycle.key}`);
  }

  const result = {
    project: project.key,
    cycle: { ...cycle, summary: input.summary.trim(), url: qmetryEntityUrl(project, "TestCycleDetail", cycle.id) },
    testPlan: null as null | { id: string; key: string; summary: string; url: string | null; created: boolean; linked: boolean },
    priority: null as null | { requested: string; applied: string | null },
    /** What was copied off the issues, and what the cycle and its plan really carry afterwards. */
    releaseFields: null as null | {
      requested: string;
      cycle: string;
      testPlan: string | null;
      notApplied: string[];
    },
    requested: found.map((testCase) => testCase.key),
    linked: [] as string[],
    notLinked: [] as string[],
    /** Everything the cycle really holds at the end of the run — not only what was asked for. */
    inCycle: [] as string[],
    /** Cases QMetry put in the cycle by itself when it was linked to an issue. */
    addedByIssueLink: [] as string[],
    linkedToIssues: [] as string[],
    notLinkedToIssues: [] as string[],
    plannedStartDate: input.plannedStartDate ?? null,
    plannedEndDate: input.plannedEndDate ?? null,
  };
  const persist = () => fs.writeFile(outPath, JSON.stringify(result, null, 2), "utf8");
  await persist();

  // One read-back covers both: QMetry accepts a create body carrying fields it then drops, so
  // neither the priority nor the fix version/sprint is proven by the 201 alone.
  if (!intoKey && (input.priority || hasReleaseFields(releaseFields))) {
    const created = await getQMetryTestCycle(cycle.key);

    if (input.priority) {
      result.priority = { requested: input.priority, applied: created.priority };
      console.log(
        created.priority === input.priority
          ? `Priority ${input.priority} (verified)`
          : `Priority NOT applied: asked for ${input.priority}, the cycle has ${created.priority ?? "none"}`,
      );
    }

    if (hasReleaseFields(releaseFields)) {
      const notApplied = releaseFieldsNotApplied(releaseFields, created.releaseFields);
      result.releaseFields = {
        requested: describeReleaseFields(releaseFields),
        cycle: describeReleaseFields(created.releaseFields),
        testPlan: null,
        notApplied: notApplied.map((item) => `${cycle.key}: ${item}`),
      };
      console.log(
        notApplied.length
          ? `Fix version / sprint NOT applied to ${cycle.key}: ${notApplied.join(", ")}`
          : `Fix version / sprint on ${cycle.key}: ${describeReleaseFields(created.releaseFields)} (verified)`,
      );
    }
    await persist();
  }

  try {
    await linkTestCasesToQMetryCycle(cycle.id, found);
  } catch (error) {
    console.error(`Linking failed: ${error instanceof Error ? error.message : error}`);
  }

  const linked = await getQMetryCycleTestCaseKeys(cycle.id);
  result.linked = found.map((testCase) => testCase.key).filter((key) => linked.includes(key.toUpperCase()));
  result.notLinked = found.map((testCase) => testCase.key).filter((key) => !linked.includes(key.toUpperCase()));
  await persist();
  console.log(`Linked and verified: ${result.linked.length} of ${found.length}`);

  if (input.linkToIssues?.length) {
    await linkCycleToIssues(cycle.id, input.linkToIssues, result);
    await persist();
  }

  // Linking the cycle to an issue makes QMetry pull in every test case linked to that issue
  // (the same thing POST /testcycles/{id}/testcases/sync does). So what the cycle holds is read
  // again *after* the issue link — the count before it is not what the team will see.
  const requested = new Set(found.map((testCase) => testCase.key.toUpperCase()));
  result.inCycle = await getQMetryCycleTestCaseKeys(cycle.id);
  result.addedByIssueLink = result.inCycle.filter((key) => !requested.has(key));
  await persist();

  if (result.addedByIssueLink.length) {
    console.warn(
      `\nThe cycle now holds ${result.inCycle.length} test case(s), not the ${result.linked.length} requested: ` +
        `linking it to ${result.linkedToIssues.join(", ")} added ${result.addedByIssueLink.length} case(s) already ` +
        `linked to that issue — ${result.addedByIssueLink.join(", ")}.\n` +
        `Keep them (the cycle is then the story's full coverage), or remove them in QMetry. ` +
        `Reports built from this file state the real contents.`,
    );
  }

  if (input.testPlan && !intoKey) {
    await attachToTestPlan(input.testPlan, projectId, project, cycle, result, releaseFields);
    await persist();
  }

  // The user asked to be told when there was nothing to copy, rather than have it filled in.
  if (!intoKey && input.linkToIssues?.length && !hasReleaseFields(releaseFields)) {
    const also = result.testPlan ? ` and ${result.testPlan.key}` : "";
    console.log(
      `\n${input.linkToIssues.join(", ")} carries neither a fix version nor a sprint, so ${cycle.key}${also} ` +
        "carries none either. Set them on the issue if the run should be findable by release or sprint.",
    );
  }

  console.log(`Result: ${outPath}`);

  if (result.notLinked.length) {
    console.error(
      `\nNOT linked: ${result.notLinked.join(", ")}. The cycle ${cycle.key} exists — do not create it again; ` +
        `re-run with --into ${cycle.key} for just these keys.`,
    );
    process.exit(1);
  }
  if (result.notLinkedToIssues.length) {
    console.error(`\nNOT linked to: ${result.notLinkedToIssues.join(", ")} — link them in QMetry, or re-run the link.`);
    process.exit(1);
  }
  if (result.testPlan && !result.testPlan.linked) {
    console.error(`\nThe test plan ${result.testPlan.key} exists but ${cycle.key} is not in it — link it in QMetry.`);
    process.exit(1);
  }
  // A value that was sent and did not land is a failure; a value the issue never had is not.
  if (result.releaseFields?.notApplied.length) {
    console.error(
      `\nFix version / sprint NOT applied: ${result.releaseFields.notApplied.join(", ")}. ` +
        "Everything else is in place — set the field in QMetry.",
    );
    process.exit(1);
  }
}

/**
 * The fix version(s) and sprint of the issues the cycle covers, as one set.
 *
 * Read from Jira rather than taken from the cycle file: the values are the story's, and a file
 * written by hand would be one more place for them to go stale. A cycle that names no issue —
 * a tier of a regression scope — has nothing to copy, which is a fact and not a failure.
 */
async function readReleaseFields(issueKeys: string[]): Promise<ReleaseFields> {
  if (!issueKeys.length) return EMPTY_RELEASE_FIELDS;

  const perIssue: { ticket: string; fields: ReleaseFields }[] = [];
  for (const key of issueKeys) {
    perIssue.push({ ticket: key.toUpperCase(), fields: await getJiraIssueReleaseFields(key) });
  }

  const merged = mergeReleaseFields(perIssue);
  merged.notes.forEach((note) => console.warn(`Fix version / sprint: ${note}`));
  return merged.fields;
}

/**
 * The cycle's description with a link to each issue it covers. QMetry keeps the issue link on a
 * separate tab, and the person who opens a cycle to run it sees the description first — "which
 * story is this?" should not need a second click. Appended only when it is not already there, so
 * re-using a description never doubles the line.
 */
function describeCycle(input: CycleFile): string | undefined {
  const issues = input.linkToIssues ?? [];
  if (!issues.length) return input.description;

  const baseUrl = loadJiraConfig().baseUrl;
  const links = issues.map((key) => `${baseUrl}/browse/${key.toUpperCase()}`);
  const existing = input.description ?? "";
  const missing = links.filter((link) => !existing.includes(link));
  if (!missing.length) return input.description;

  return [existing.trim(), `Jira: ${missing.join(", ")}`].filter(Boolean).join("\n\n");
}

/** Links the cycle to the issues it covers and reads the link back. */
async function linkCycleToIssues(
  cycleId: string,
  issueKeys: string[],
  result: { linkedToIssues: string[]; notLinkedToIssues: string[] },
): Promise<void> {
  try {
    await linkQMetryCycleToIssues(cycleId, issueKeys);
  } catch (error) {
    console.error(`Linking to issues failed: ${error instanceof Error ? error.message : error}`);
  }
  const requirements = await getQMetryCycleRequirementKeys(cycleId);
  result.linkedToIssues = issueKeys.filter((key) => requirements.includes(key.toUpperCase()));
  result.notLinkedToIssues = issueKeys.filter((key) => !requirements.includes(key.toUpperCase()));
  console.log(`Linked to issues and verified: ${result.linkedToIssues.join(", ") || "none"}`);
}

/**
 * Links the cycle into its test plan: the plan named by key, the one that already carries the
 * summary (a repeat run of the same story), or a newly created one. A failure here never
 * invalidates the cycle, which already exists — it is reported so it can be repaired by hand.
 */
async function attachToTestPlan(
  testPlan: NonNullable<CycleFile["testPlan"]>,
  projectId: number,
  project: ProjectProfile,
  cycle: { id: string; key: string },
  result: {
    testPlan: null | { id: string; key: string; summary: string; url: string | null; created: boolean; linked: boolean };
    releaseFields: null | { requested: string; cycle: string; testPlan: string | null; notApplied: string[] };
  },
  releaseFields: ReleaseFields,
): Promise<void> {
  let plan: { id: string; key: string; summary: string };
  let created = false;

  // A plan already carrying this summary is the story's plan from an earlier run. Two plans with
  // one name is what the team reads as a bug in the tooling, and nothing links them together
  // afterwards — so the cycle goes into that one instead.
  const sameSummary = testPlan.key ? null : await findQMetryTestPlanBySummary(projectId, testPlan.summary!.trim());

  if (testPlan.key) {
    plan = await getQMetryTestPlan(testPlan.key);
  } else if (sameSummary) {
    plan = sameSummary;
    console.log(`Test plan ${plan.key} already carries this summary — linking the cycle into it`);
  } else {
    const fresh = await createQMetryTestPlan({
      projectId,
      summary: testPlan.summary!.trim(),
      ...(testPlan.description ? { description: testPlan.description } : {}),
      ...(testPlan.folderId !== undefined ? { folderId: testPlan.folderId } : {}),
      ...releaseFieldsToQMetry(releaseFields),
    });
    plan = { ...fresh, summary: testPlan.summary!.trim() };
    created = true;
    console.log(`Created test plan ${plan.key}`);
  }

  result.testPlan = {
    ...plan,
    url: qmetryEntityUrl(project, "TestPlanDetail", plan.id),
    created,
    linked: false,
  };

  try {
    await linkTestCyclesToQMetryPlan(plan.id, [cycle.key]);
  } catch (error) {
    console.error(`Linking the cycle to ${plan.key} failed: ${error instanceof Error ? error.message : error}`);
  }
  const cycles = await getQMetryPlanCycleKeys(plan.id);
  result.testPlan.linked = cycles.includes(cycle.key.toUpperCase());
  console.log(
    result.testPlan.linked
      ? `Test plan ${plan.key} contains ${cycle.key} (verified)`
      : `Test plan ${plan.key} does NOT contain ${cycle.key}`,
  );

  if (hasReleaseFields(releaseFields)) await carryReleaseFieldsToPlan(plan, created, releaseFields, result);
}

/**
 * Puts the story's fix version and sprint on the plan, and proves it.
 *
 * A plan created by this run already has them from its create body; the interesting case is the
 * one a story's **second** run meets — the plan its first run created, or a plan made before this
 * existed. Then the values are **filled in only where the plan has none**: a plan already
 * carrying a different fix version was set by somebody on purpose, and a run that is adding a
 * re-test cycle is not the thing that should quietly change a release. That case is reported
 * instead, with both values, so the person can decide.
 */
async function carryReleaseFieldsToPlan(
  plan: { id: string; key: string; summary: string },
  created: boolean,
  releaseFields: ReleaseFields,
  result: { releaseFields: null | { requested: string; cycle: string; testPlan: string | null; notApplied: string[] } },
): Promise<void> {
  const before = created ? null : await getQMetryTestPlan(plan.key);

  if (before && hasReleaseFields(before.releaseFields)) {
    const differs = releaseFieldsNotApplied(releaseFields, before.releaseFields);
    console.log(
      differs.length
        ? `Test plan ${plan.key} already carries ${describeReleaseFields(before.releaseFields)} — left as it is; ` +
            `the issues say ${describeReleaseFields(releaseFields)}. Change it in QMetry if the plan should follow the story.`
        : `Fix version / sprint on ${plan.key}: ${describeReleaseFields(before.releaseFields)} (already there)`,
    );
    if (result.releaseFields) result.releaseFields.testPlan = describeReleaseFields(before.releaseFields);
    return;
  }

  if (before) {
    await addQMetryTestPlanReleaseFields(plan.id, before.summary, releaseFieldsToQMetry(releaseFields));
  }

  const after = await getQMetryTestPlan(plan.key);

  // The plan PUT requires `summary` even when `fieldsInRequest` limits it to these two fields, so
  // the rest of the plan is compared before and after. If the API ever stops honouring that scope,
  // this says which field it overwrote instead of leaving it to be noticed weeks later.
  if (before) {
    const changed = (["summary", "description", "folderName", "status"] as const).filter(
      (field) => before[field] !== after[field],
    );
    if (changed.length) {
      console.error(
        `Writing the fix version to ${plan.key} also changed ${changed.join(", ")} — restore it in QMetry. ` +
          `Before: ${JSON.stringify(Object.fromEntries(changed.map((f) => [f, before[f]])))}`,
      );
    }
  }

  const notApplied = releaseFieldsNotApplied(releaseFields, after.releaseFields);
  if (result.releaseFields) {
    result.releaseFields.testPlan = describeReleaseFields(after.releaseFields);
    result.releaseFields.notApplied.push(...notApplied.map((item) => `${plan.key}: ${item}`));
  }
  console.log(
    notApplied.length
      ? `Fix version / sprint NOT applied to ${plan.key}: ${notApplied.join(", ")}`
      : `Fix version / sprint on ${plan.key}: ${describeReleaseFields(after.releaseFields)} (verified)`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { testCasesFileFrom } from "../analysisFiles.js";
import {
  qmetryTestCaseUrl,
  requireQMetry,
  useProject,
  useSingleProject,
  type ProjectProfile,
  type QMetryProjectConfig,
} from "../projects.js";
import { getJiraIssueReleaseFields } from "../skills/jira.js";
import {
  describeReleaseFields,
  hasReleaseFields,
  mergeReleaseFields,
  missingReleaseFields,
  releaseFieldsNotApplied,
  releaseFieldsToQMetry,
  type ReleaseFields,
} from "../releaseFields.js";
import {
  applyQMetryTestCaseStatus,
  createQMetryTestCase,
  describeQMetryCustomFields,
  getQMetryTestCaseReleaseFieldsByTicket,
  ensureQMetryFolderPath,
  findQMetryFolderByPath,
  findQMetryFolderPathById,
  getQMetryTestCaseFolders,
  QMetryPartialCreateError,
  resolveQMetryTestCaseStatus,
  searchQMetryTestCasesByTicket,
  validateCreateQMetryTestCaseInput,
  type CreateQMetryTestCaseInput,
  type QMetryFolder,
  type QMetryTestCaseCreated,
} from "../skills/qmetry.js";
import {
  normalizeSummary,
  parseIdList,
  toQMetryInput,
  validateAnalysisFile,
  type AnalysisFile,
} from "../testcases.js";

/**
 * Creates QMetry test cases, either from an analysis file
 * (`--from <KEY>`, the ticket's saved `<KEY>.testcases.json`, or `--from <path>`) or from a JSON of
 * QMetry-shaped entries.
 * The QMetry project and its field ids come from the ticket's project profile.
 *
 * What this script guarantees matters more than its happy path:
 * - nothing is created unless every entry is valid — validated up front, not half-way through;
 * - nothing is created if a case with the same summary is already linked to the ticket,
 *   unless --allow-duplicates;
 * - every case that exists in QMetry afterwards is written to --out, even when the run fails
 *   half-way: a case that was created but not recorded is one a retry would create twice;
 * - a case whose steps or Jira link failed is reported as partial — repair it, don't re-create it;
 * - every case that was created is left in the project's review status (profile
 *   `qmetry.defaultCaseStatus`), because nobody has read it yet.
 */

const USAGE = `Usage:
  qa-compass qmetry:create --from <KEY | testcases.json> [--folder-id <id> | --folder-path "<path>"]
                           [--only 1,2 | --skip 3,7] [--out created.json] [--dry-run] [--allow-duplicates]
                           [--create-folders] [--status "<name>" | --no-status]
  qa-compass qmetry:create <entries.json> [--out created.json] [--dry-run] [--allow-duplicates]
                           [--create-folders] [--status "<name>" | --no-status]

  --dry-run           validate, check folders and duplicates, print the plan — create nothing
  --create-folders    create missing segments of a folder path (otherwise a missing segment is an error)
  --allow-duplicates  create even when a case with the same summary is already linked to the ticket
  --status            the status every created case is set to, instead of the profile's
                      qmetry.defaultCaseStatus (PROJ: "Pending Review")
  --no-status         leave the cases at QMetry's own default status`;

/**
 * An entry of the raw JSON form: `customFields` carry the project's own ids, `projectId` may be
 * left out (it comes from the profile), `folderPath` is resolved to a folderId before creation.
 */
type TestCaseFileEntry = Omit<CreateQMetryTestCaseInput, "projectId"> & { projectId?: number; folderPath?: string };

interface PlannedCase {
  /** The analysis table's row number, when created from an analysis file. */
  row?: number;
  input: CreateQMetryTestCaseInput;
  folderPath?: string;
  /** What was copied off the ticket — kept for the read-back, which is what proves it applied. */
  releaseFields?: ReleaseFields;
}

export interface CreatedRecord extends QMetryTestCaseCreated {
  row?: number;
  folderPath?: string;
  /** Link to the case in the QMetry app, when the profile knows the app's path. */
  url?: string;
  /** Set when the case exists but its steps or link failed — it needs repair. */
  problem?: string;
  /** The status the case carries in QMetry, as read back after it was set. */
  status?: string;
  /** The fix version(s) and sprint the case carries in QMetry, as read back after creation. */
  fixVersions?: string[];
  sprint?: string | null;
}

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`${flag} needs a value`);
  }
  return value;
}

const VALUE_FLAGS = ["--from", "--folder-id", "--folder-path", "--only", "--skip", "--out", "--status"];

function positionalArgs(args: string[]): string[] {
  return args.filter(
    (arg, index) => !arg.startsWith("--") && !VALUE_FLAGS.includes(args[index - 1] ?? ""),
  );
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

function planFromAnalysis(
  file: AnalysisFile,
  args: string[],
  folderId: number | undefined,
  qmetry: QMetryProjectConfig,
): PlannedCase[] {
  const only = argValue(args, "--only");
  const skip = argValue(args, "--skip");

  if (only && skip) throw new Error("Use either --only or --skip, not both.");

  const known = new Set(file.testCases.map((testCase) => testCase.id));
  const selected = only ? parseIdList(only, "--only") : skip ? parseIdList(skip, "--skip") : [];
  const unknown = selected.filter((id) => !known.has(id));
  if (unknown.length) {
    throw new Error(`No test case with number ${unknown.join(", ")} in ${file.ticket}'s analysis.`);
  }

  return file.testCases
    .filter((testCase) => (only ? selected.includes(testCase.id) : !selected.includes(testCase.id)))
    .map((testCase) => ({
      row: testCase.id,
      input: toQMetryInput(file, testCase, {
        qmetry,
        ...(folderId !== undefined ? { folderId } : {}),
      }),
    }));
}

async function resolveFolders(
  plan: PlannedCase[],
  folderPaths: Map<PlannedCase, string>,
  options: { createMissing: boolean; dryRun: boolean },
): Promise<void> {
  const trees = new Map<number, QMetryFolder[]>();
  const tree = async (projectId: number) => {
    if (!trees.has(projectId)) trees.set(projectId, await getQMetryTestCaseFolders(projectId));
    return trees.get(projectId)!;
  };

  for (const entry of plan) {
    const { projectId } = entry.input;
    const wantedPath = folderPaths.get(entry);

    if (entry.input.folderId !== undefined) {
      const found = findQMetryFolderPathById(await tree(projectId), entry.input.folderId);
      if (!found) {
        throw new Error(
          `Folder ${entry.input.folderId} does not exist in project ${projectId} — was the URL copied from another project?`,
        );
      }
      entry.folderPath = found;
      continue;
    }

    if (!wantedPath) {
      entry.folderPath = "(project root)";
      continue;
    }

    const existing = findQMetryFolderByPath(await tree(projectId), wantedPath);
    if (existing) {
      entry.input.folderId = existing.id;
      entry.folderPath = findQMetryFolderPathById(await tree(projectId), existing.id) ?? wantedPath;
      continue;
    }

    if (options.dryRun) {
      if (!options.createMissing) {
        throw new Error(
          `Folder path "${wantedPath}" does not exist. Check it for a typo, or pass --create-folders.`,
        );
      }
      entry.folderPath = `${wantedPath} (missing segments would be created)`;
      continue;
    }

    entry.input.folderId = await ensureQMetryFolderPath(projectId, wantedPath, {
      createMissing: options.createMissing,
    });
    trees.delete(projectId); // the tree changed
    entry.folderPath = wantedPath;
    console.log(`Folder "${wantedPath}" -> folderId ${entry.input.folderId}`);
  }
}

/**
 * Carries the ticket's fix version(s) and sprint onto every case designed from it.
 *
 * Only what the ticket really has: a ticket without a fix version produces cases without one,
 * said out loud rather than filled in with a guess. On this project that is the common case —
 * the release is often decided after the cases are written — and the person running the command
 * is the one who can go and set it on the ticket.
 *
 * Returns the lines to print, de-duplicated: every case of one story shares the same values.
 */
async function applyReleaseFields(
  plan: PlannedCase[],
  sprintFieldConfigured: boolean,
): Promise<string[]> {
  const byTicket = new Map<string, ReleaseFields>();
  const messages: string[] = [];

  const tickets = [
    ...new Set(plan.flatMap((entry) => entry.input.linkToIssues.map((key) => key.toUpperCase()))),
  ];
  for (const ticket of tickets) {
    const fields = await getJiraIssueReleaseFields(ticket);
    byTicket.set(ticket, fields);
    const missing = missingReleaseFields(fields, { sprintFieldConfigured });
    messages.push(
      `${ticket}: ${describeReleaseFields(fields)}` +
        (missing.length ? `  <- not carried over: ${missing.join("; ")}` : ""),
    );
  }

  const notes = new Set<string>();
  for (const entry of plan) {
    const merged = mergeReleaseFields(
      entry.input.linkToIssues.map((key) => ({
        ticket: key.toUpperCase(),
        fields: byTicket.get(key.toUpperCase()) ?? { fixVersions: [], sprint: null },
      })),
    );
    merged.notes.forEach((note) => notes.add(note));
    entry.releaseFields = merged.fields;
    Object.assign(entry.input, releaseFieldsToQMetry(merged.fields));
  }

  return [...messages, ...notes];
}

/** Cases already linked to the same ticket with the same (normalised) summary. */
async function findDuplicates(plan: PlannedCase[]): Promise<string[]> {
  const existingByTicket = new Map<string, Map<string, string>>();
  const duplicates: string[] = [];

  for (const entry of plan) {
    for (const ticket of entry.input.linkToIssues) {
      if (!existingByTicket.has(ticket)) {
        const found = await searchQMetryTestCasesByTicket(entry.input.projectId, ticket);
        existingByTicket.set(
          ticket,
          new Map(found.map((testCase) => [normalizeSummary(testCase.summary ?? ""), testCase.key])),
        );
      }
      const match = existingByTicket.get(ticket)!.get(normalizeSummary(entry.input.summary));
      if (match) {
        duplicates.push(`${entry.row ? `#${entry.row} ` : ""}"${entry.input.summary}" — already ${match} on ${ticket}`);
      }
    }
  }

  return duplicates;
}

function describePlanned(entry: PlannedCase, index: number, total: number, qmetry: QMetryProjectConfig): string {
  const { input } = entry;
  const row = entry.row ? `#${entry.row}` : `${index + 1}/${total}`;
  const priority =
    Object.entries(qmetry.priorities).find(([, id]) => id === input.priority)?.[0] ??
    (input.priority === undefined ? "project default" : String(input.priority));
  return (
    `${row.padEnd(5)} ${input.summary}\n` +
    `        priority: ${priority} | ${describeQMetryCustomFields(input.customFields, qmetry)}\n` +
    `        steps: ${input.steps.length} | link: ${input.linkToIssues.join(", ")} | folder: ${entry.folderPath}\n` +
    `        ${entry.releaseFields ? describeReleaseFields(entry.releaseFields) : "fix version: — | sprint: —"}`
  );
}

async function main() {
  const args = process.argv.slice(2);
  const fromArg = argValue(args, "--from");
  const fromPath = fromArg === undefined ? undefined : testCasesFileFrom(fromArg);
  const [rawPath] = positionalArgs(args);
  const dryRun = args.includes("--dry-run");
  const createMissing = args.includes("--create-folders");
  const allowDuplicates = args.includes("--allow-duplicates");
  const statusArg = argValue(args, "--status");
  const noStatus = args.includes("--no-status");
  if (statusArg && noStatus) throw new Error("Use either --status or --no-status, not both.");
  const outPath =
    argValue(args, "--out") ?? path.join(os.tmpdir(), `qmetry-created-${Date.now()}.json`);

  if (!fromPath && !rawPath) {
    console.error(USAGE);
    process.exit(1);
  }

  const folderIdArg = argValue(args, "--folder-id");
  const folderPathArg = argValue(args, "--folder-path");
  const folderId = folderIdArg === undefined ? undefined : Number(folderIdArg);
  if (folderId !== undefined && !Number.isInteger(folderId)) {
    throw new Error(`--folder-id expects a number (got "${folderIdArg}")`);
  }

  let plan: PlannedCase[];
  let project: ProjectProfile;
  const folderPaths = new Map<PlannedCase, string>();

  if (fromPath) {
    const file = await readJson(fromPath);
    const problems = validateAnalysisFile(file);
    if (problems.length) {
      console.error(`${fromPath} is not a valid analysis file — nothing was created:`);
      problems.forEach((problem) => console.error(`  - ${problem}`));
      process.exit(1);
    }
    project = useProject((file as AnalysisFile).ticket);
    plan = planFromAnalysis(file as AnalysisFile, args, folderId, requireQMetry(project));
    if (folderPathArg) plan.forEach((entry) => folderPaths.set(entry, folderPathArg));
  } else {
    const parsed = (await readJson(rawPath!)) as TestCaseFileEntry | TestCaseFileEntry[];
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    const linked = entries.flatMap((entry) => (Array.isArray(entry.linkToIssues) ? entry.linkToIssues : []));
    if (!linked.length) {
      console.error("No entry has linkToIssues — every test case must be linked to the story it was designed from. Nothing was created.");
      process.exit(1);
    }
    project = useSingleProject(linked);
    const { projectId } = requireQMetry(project);
    plan = entries.map(({ folderPath, ...input }) => {
      const entry: PlannedCase = { input: { ...input, projectId: input.projectId ?? projectId } };
      if (folderPath) folderPaths.set(entry, folderPath);
      return entry;
    });
  }
  const qmetry = requireQMetry(project);

  // A case this tool creates has been read by nobody, so it starts in the project's review status
  // rather than at QMetry's default — the team moves it to Done once it has been reviewed.
  const wantedStatus = noStatus ? null : (statusArg ?? qmetry.defaultCaseStatus ?? null);

  if (!plan.length) {
    console.error("Nothing to create: the selection is empty.");
    process.exit(1);
  }

  // 1. Validate everything before creating anything.
  const invalid = plan.flatMap((entry, index) =>
    validateCreateQMetryTestCaseInput(entry.input, qmetry).map(
      (problem) => `${entry.row ? `#${entry.row}` : `entry ${index + 1}`}: ${problem}`,
    ),
  );
  if (invalid.length) {
    console.error("The input is incomplete — nothing was created:");
    invalid.forEach((problem) => console.error(`  - ${problem}`));
    process.exit(1);
  }

  // 2. The fix version and sprint of the ticket the cases were designed from.
  const releaseMessages = await applyReleaseFields(plan, project.jira.fields.sprint !== null);
  console.log("\nFix version / sprint carried over from the ticket:");
  releaseMessages.forEach((line) => console.log(`  ${line}`));

  // 3. Folders (read-only in --dry-run).
  await resolveFolders(plan, folderPaths, { createMissing, dryRun });

  // 4. Duplicates of cases already linked to the ticket.
  const duplicates = await findDuplicates(plan);
  if (duplicates.length) {
    console.error(`Already linked to the ticket with the same summary (${duplicates.length}):`);
    duplicates.forEach((line) => console.error(`  - ${line}`));
    if (!allowDuplicates && !dryRun) {
      console.error("Nothing was created. Exclude those rows, or pass --allow-duplicates if they are intentional.");
      process.exit(1);
    }
  }

  if (dryRun) {
    console.log(
      `DRY RUN — nothing created. ${plan.length} test case(s) would be created in ${project.key} ` +
        `(QMetry project ${qmetry.projectId}):\n`,
    );
    plan.forEach((entry, index) => console.log(describePlanned(entry, index, plan.length, qmetry)));
    console.log(
      wantedStatus
        ? `\nStatus of every created case: "${wantedStatus}"`
        : "\nStatus: left at QMetry's own default.",
    );
    return;
  }

  // 5. Create, recording each case the moment it exists.
  const records: CreatedRecord[] = [];
  const failed: { label: string; input: CreateQMetryTestCaseInput; error: string }[] = [];

  // Which plan entry produced which record: a raw entries file has no row numbers, so matching
  // them back by row would pair every record with the first entry.
  const plannedOf = new Map<CreatedRecord, PlannedCase>();

  const persist = () => fs.writeFile(outPath, JSON.stringify(records, null, 2), "utf8");

  for (const [index, entry] of plan.entries()) {
    const label = entry.row ? `#${entry.row}` : `${index + 1}/${plan.length}`;
    const context = {
      ...(entry.row !== undefined ? { row: entry.row } : {}),
      ...(entry.folderPath !== undefined ? { folderPath: entry.folderPath } : {}),
    };

    const linkOf = (created: QMetryTestCaseCreated) => {
      const url = qmetryTestCaseUrl(project, created.id, created.versionNo ?? 1);
      return url ? { url } : {};
    };

    try {
      const created = await createQMetryTestCase(entry.input);
      const record = { ...created, ...context, ...linkOf(created) };
      records.push(record);
      plannedOf.set(record, entry);
      console.log(`OK       ${label.padEnd(6)} ${created.key}  ${created.summary}`);
    } catch (error) {
      if (error instanceof QMetryPartialCreateError) {
        const record = { ...error.created, ...context, ...linkOf(error.created), problem: error.message };
        records.push(record);
        plannedOf.set(record, entry);
        console.log(`PARTIAL  ${label.padEnd(6)} ${error.message}`);
      } else {
        const message = error instanceof Error ? error.message : String(error);
        failed.push({ label, input: entry.input, error: message });
        console.log(`FAILED   ${label.padEnd(6)} "${entry.input.summary}" — ${message}`);
      }
    }

    await persist();
  }

  // 6. Status, once every case exists. Partial cases get it too: they are in QMetry and will be
  // repaired rather than re-created, so leaving them in another status would misrepresent them.
  let statusNotApplied: string[] = [];
  if (wantedStatus && records.length) {
    try {
      const status = await resolveQMetryTestCaseStatus(qmetry.projectId, wantedStatus);
      console.log(`\nStatus "${status.name}" (${status.id}) -> ${records.length} case(s)`);

      for (const record of records) {
        const applied = await applyQMetryTestCaseStatus(qmetry.projectId, record, status.id);
        if (applied.status) record.status = applied.status;
        if (!applied.ok) statusNotApplied.push(applied.key);
        console.log(
          `${applied.ok ? "OK  " : "FAIL"} ${applied.key} — status per read-back: ${applied.status ?? "not set"}`,
        );
      }
      await persist();
    } catch (error) {
      statusNotApplied = records.map((record) => record.key);
      console.error(`\nSetting the status failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  // 7. Prove the fix version and sprint really landed. QMetry answers 2xx to a create whose
  // body carries a field it then drops, so the only evidence is reading the cases back — once
  // per ticket, which covers every case created from it.
  const releaseNotApplied: string[] = [];
  const wantedRelease = plan.find((entry) => entry.releaseFields && hasReleaseFields(entry.releaseFields));
  if (wantedRelease && records.length) {
    const tickets = [
      ...new Set(plan.flatMap((entry) => entry.input.linkToIssues.map((key) => key.toUpperCase()))),
    ];
    const actual = new Map<string, ReleaseFields>();
    for (const ticket of tickets) {
      for (const [key, fields] of await getQMetryTestCaseReleaseFieldsByTicket(qmetry.projectId, ticket)) {
        actual.set(key, fields);
      }
    }

    console.log("\nFix version / sprint per read-back:");
    for (const record of records) {
      const wanted = plannedOf.get(record)?.releaseFields;
      const read = actual.get(record.key.toUpperCase());
      if (!read) {
        console.log(`  ?    ${record.key} — could not be read back`);
        continue;
      }
      record.fixVersions = read.fixVersions.map((version) => version.name);
      record.sprint = read.sprint?.name ?? null;
      const missing = wanted ? releaseFieldsNotApplied(wanted, read) : [];
      if (missing.length) releaseNotApplied.push(`${record.key} (${missing.join(", ")})`);
      console.log(`  ${missing.length ? "FAIL" : "OK  "} ${record.key} — ${describeReleaseFields(read)}`);
    }
    await persist();
  }

  const partial = records.filter((record) => record.problem);
  console.log(
    `\nCreated: ${records.length - partial.length} | partial: ${partial.length} | not created: ${failed.length}`,
  );
  console.log(`Every case that now exists in QMetry is listed in: ${outPath}`);

  if (statusNotApplied.length) {
    // The cases themselves are fine — only their status is not the one that was asked for.
    console.log(
      `\nStatus "${wantedStatus}" is NOT set on ${statusNotApplied.length} case(s): ${statusNotApplied.join(", ")}.\n` +
        "They exist and are complete — do not re-create them. Set it with:\n" +
        `  qa-compass qmetry:set-status --status "${wantedStatus}" --file ${outPath}`,
    );
  }

  // The user asked to be told, not to have it quietly filled in: a case with no fix version is
  // invisible to a release-based regression selection, and only the ticket can fix that.
  const emptyRelease = [
    ...new Set(
      plan
        .filter((entry) => entry.releaseFields && !hasReleaseFields(entry.releaseFields))
        .flatMap((entry) => entry.input.linkToIssues.map((key) => key.toUpperCase())),
    ),
  ];
  if (emptyRelease.length && records.length) {
    console.log(
      `\n${emptyRelease.join(", ")} carries neither a fix version nor a sprint, so the created cases carry none ` +
        "either. Set them on the ticket if the cases should be findable by release or sprint.",
    );
  }

  if (releaseNotApplied.length) {
    console.log(
      `\nFix version / sprint is NOT on ${releaseNotApplied.length} case(s): ${releaseNotApplied.join(", ")}.\n` +
        "The cases themselves are fine — set the field in QMetry, or check the ids in the project's profile.",
    );
  }

  if (partial.length) {
    console.log(
      "\nPartial cases EXIST in QMetry — do not re-create them. Add the missing steps or link to them " +
        "(or ask the user whether to archive them).",
    );
  }

  if (failed.length) {
    const failedPath = outPath.replace(/\.json$/i, "") + ".failed.json";
    await fs.writeFile(failedPath, JSON.stringify(failed, null, 2), "utf8");
    const rows = failed.map((item) => item.label).join(", ");
    console.log(`\nNot created: ${rows}. Their inputs and errors: ${failedPath}`);
    if (fromPath) {
      const ids = plan.filter((entry) => failed.some((item) => item.input === entry.input)).map((entry) => entry.row);
      console.log(`After fixing the cause, re-run only them with: --only ${ids.join(",")}`);
    }
  }

  // An empty fix version is a fact about the ticket, not a failure, so it does not fail the run;
  // a value that was sent and did not land is a failure, like a status that did not apply.
  if (partial.length || failed.length || statusNotApplied.length || releaseNotApplied.length) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

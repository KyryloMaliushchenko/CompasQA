import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_CSV_BYTES } from "../../../src/csv.ts";
import { COLUMN_FIELDS, RESULT_OUTCOMES } from "../../../src/testManagement/csvImport.ts";

/**
 * CSV exports sent from the setup page, turned into the files and arguments `cases:import` takes.
 * The page reads each file's bytes and sends them as base64, so the agent sees exactly what the
 * tool exported — its own reading decides the encoding and refuses the ones it cannot read, which a
 * browser decoding text first would hide.
 *
 * The files go to a folder of their own in the system's temp folder, readable by this account only,
 * and are deleted when the command has run. Only the import, which the agent writes into the QA
 * Compass folder, outlives the request.
 */

/** At most this many results files in one import: one per run is common, a hundred is not a run. */
export const MAX_RUN_FILES = 20;
/** All files of one upload together. The agent refuses any one file over MAX_CSV_BYTES as well. */
export const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;
/** The request body: the files in base64 (a third larger) and a little JSON around them. */
export const UPLOAD_BODY_LIMIT = `${Math.ceil((MAX_UPLOAD_BYTES * 4) / 3 / 1024 / 1024) + 1}mb`;

export class UploadInputError extends Error {}

export interface StagedUpload {
  args: string[];
  /** Deletes the staged files. Safe to call twice. */
  cleanup: () => void;
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

/**
 * The name a file keeps: what the person chose, without any folder, and without characters that
 * mean something to a file system. It is shown back to them, and a results file without a run
 * column names its run after it.
 */
export function safeFileName(value: unknown): string {
  const name = text(value, 200)
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f<>:"|?*]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 120);
  if (!name) throw new UploadInputError("A file has no name.");
  return name;
}

function decode(value: unknown, name: string): Buffer {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new UploadInputError(`${name} did not arrive whole. Choose it again.`);
  }
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > MAX_CSV_BYTES) {
    throw new UploadInputError(`${name} is ${Math.ceil(bytes.length / 1024 / 1024)} MB; QA Compass reads exports of up to ${MAX_CSV_BYTES / 1024 / 1024} MB.`);
  }
  return bytes;
}

/**
 * Checks the page's request and writes its files where `cases:import` can read them. Everything a
 * person can type here becomes an argument the agent checks again, and the command starts without
 * a shell, so no value can become a command; a value that could read as a flag of its own is
 * refused rather than passed on.
 */
export function stageUpload(body: Record<string, unknown>): StagedUpload {
  const project = text(body["project"], 20).toUpperCase();
  if (!/^[A-Z][A-Z0-9]+$/.test(project)) throw new UploadInputError("A project key is letters and digits, such as PROJ.");

  const casesFile = body["cases"] as { name?: unknown; data?: unknown } | undefined;
  if (!casesFile || typeof casesFile !== "object") throw new UploadInputError("Choose the CSV export of the test cases.");
  const runFiles = body["runs"] ?? [];
  if (!Array.isArray(runFiles)) throw new UploadInputError("The results files did not arrive as a list.");
  if (runFiles.length > MAX_RUN_FILES) throw new UploadInputError(`Choose at most ${MAX_RUN_FILES} results files at once.`);

  const files = [casesFile, ...(runFiles as { name?: unknown; data?: unknown }[])].map((file) => {
    const name = safeFileName(file?.name);
    return { name, bytes: decode(file?.data, name) };
  });
  const runNames = files.slice(1).map((file) => file.name.toLowerCase());
  if (new Set(runNames).size !== runNames.length) {
    throw new UploadInputError("Two results files have the same name; a file without a run column names its run after the file.");
  }
  const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
  if (total > MAX_UPLOAD_BYTES) throw new UploadInputError(`These files are ${Math.ceil(total / 1024 / 1024)} MB together; import them in parts.`);

  const flags: string[] = [];
  const columns = body["columns"] ?? {};
  if (typeof columns !== "object" || columns === null || Array.isArray(columns)) throw new UploadInputError("The columns did not arrive as a list.");
  for (const [field, header] of Object.entries(columns)) {
    if (!(COLUMN_FIELDS as readonly string[]).includes(field)) throw new UploadInputError(`${field} is not a field QA Compass reads.`);
    if (header !== null && (typeof header !== "string" || header.length > 200 || /[\r\n]/.test(header))) {
      throw new UploadInputError(`The column chosen for ${field} is not a column name.`);
    }
    flags.push("--column", `${field}=${header ?? ""}`);
  }
  const results = body["results"] ?? {};
  if (typeof results !== "object" || results === null || Array.isArray(results)) throw new UploadInputError("The results did not arrive as a list.");
  for (const [word, outcome] of Object.entries(results)) {
    if (!word.trim() || word.length > 100 || word.startsWith("--") || /[\r\n=]/.test(word) || !(RESULT_OUTCOMES as readonly unknown[]).includes(outcome)) {
      throw new UploadInputError(`"${word.slice(0, 40)}" cannot be given an outcome.`);
    }
    flags.push("--result", `${word}=${outcome as string}`);
  }
  const tool = text(body["tool"], 61);
  if (tool) {
    if (tool.length > 60 || tool.startsWith("--")) throw new UploadInputError("The tool's name is a name, such as TestRail.");
    flags.push("--tool", tool);
  }
  if (body["dryRun"] !== false) flags.push("--dry-run");

  // Cases and results in folders of their own: an export called results.csv of each kind is fine.
  const folder = mkdtempSync(join(tmpdir(), "qa-compass-csv-"));
  const cleanup = () => rmSync(folder, { recursive: true, force: true });
  try {
    const paths = files.map((file, index) => {
      const into = join(folder, index === 0 ? "cases" : "runs");
      mkdirSync(into, { recursive: true, mode: 0o700 });
      const path = join(into, file.name);
      writeFileSync(path, file.bytes, { mode: 0o600 });
      return path;
    });
    const [cases, ...runs] = paths;
    return { args: [project, cases!, ...runs.flatMap((path) => ["--runs", path]), ...flags, "--json"], cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

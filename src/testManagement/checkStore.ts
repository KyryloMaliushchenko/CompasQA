import fs from "node:fs";
import path from "node:path";
import { compassPaths } from "../home.js";
import { infoAfterCheck, parseToolCheck, type ToolCheck } from "./check.js";
import { readCsvImport } from "./importStore.js";
import { infoAfterImport } from "./info.js";
import type { TestManagementInfo } from "./types.js";

/** Where a project's last `tool:check` is kept. The file holds results, never a credential. */
export function toolCheckFile(projectKey: string): string {
  return path.join(compassPaths().checks, `${projectKey.toUpperCase()}.json`);
}

/** The project's last check on this computer; null when there is none or the file is not one. */
export function readToolCheck(projectKey: string): ToolCheck | null {
  try {
    const check = parseToolCheck(JSON.parse(fs.readFileSync(toolCheckFile(projectKey), "utf8")));
    return check && check.project === projectKey.toUpperCase() ? check : null;
  } catch {
    return null;
  }
}

export function saveToolCheck(check: ToolCheck): string {
  const file = toolCheckFile(check.project);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Renamed into place: a reader never sees half a file.
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(check, null, 2)}\n`, "utf8");
  fs.renameSync(temporary, file);
  return file;
}

/**
 * The tool as this computer may use it: a verified one as declared, an experimental one as checked,
 * one read from CSV exports as imported here.
 */
export function usableInfo(info: TestManagementInfo, projectKey: string): TestManagementInfo {
  if (info.kind === "csv") return infoAfterImport(info, readCsvImport(projectKey));
  return info.maturity === "experimental" ? infoAfterCheck(info, readToolCheck(projectKey)) : info;
}

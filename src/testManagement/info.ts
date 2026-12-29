import type { CsvImport } from "./csvImport.js";
import type { TestManagementInfo } from "./types.js";

/**
 * What each tool can do, and which one a profile names. Apart from the adapters so that projects.ts
 * can describe a project without importing them — they import projects.ts themselves.
 */
export const QMETRY_INFO: TestManagementInfo = {
  kind: "qmetry",
  label: "QMetry",
  maturity: "verified",
  can: { readCases: true, createCases: true, readRuns: true, createCycles: true, reportRuns: true, automationFlow: true },
};

/**
 * Xray Cloud, built from its documentation by people without an Xray site to try it on. It reads a
 * story's cases and runs, and only once `tool:check` has done both with real data on this computer.
 */
export const XRAY_INFO: TestManagementInfo = {
  kind: "xray",
  label: "Xray",
  maturity: "experimental",
  can: { readCases: true, createCases: false, readRuns: true, createCycles: false, reportRuns: false, automationFlow: false },
};

/**
 * A tool QA Compass cannot ask, read from its CSV exports (cases:import). Nothing outside the
 * computer is asked, and the reading is QA Compass's own, so it is verified; what it cannot
 * know is whether the exports are current, which is why every answer carries when they were read.
 * Runs are declared when the profile says how to read them, and offered when this computer has them.
 */
export function csvInfo(csv: { tool: string | null; columns: Partial<Record<string, string | null>> }): TestManagementInfo {
  return {
    kind: "csv",
    label: csv.tool ? `${csv.tool} (imported from CSV)` : "imported CSV files",
    maturity: "verified",
    can: {
      readCases: true,
      createCases: false,
      readRuns: typeof csv.columns["case"] === "string" && typeof csv.columns["result"] === "string",
      createCycles: false,
      reportRuns: false,
      automationFlow: false,
    },
  };
}

/** The CSV tool as this computer has it: what was imported here and when, or null for nothing yet. */
export function infoAfterImport(info: TestManagementInfo, data: Pick<CsvImport, "importedAt" | "files" | "results"> | null): TestManagementInfo {
  if (!data) return { ...info, imported: null };
  const runs = data.results !== null;
  return {
    ...info,
    can: { ...info.can, readRuns: runs },
    imported: { at: data.importedAt, files: [data.files.cases, ...data.files.runs], runs },
  };
}

export const NONE_INFO: TestManagementInfo = {
  kind: "none",
  label: "no test management tool",
  maturity: "verified",
  can: { readCases: false, createCases: false, readRuns: false, createCycles: false, reportRuns: false, automationFlow: false },
};

/**
 * Which tool a project keeps its test cases in: the profile has a block for the tool it uses
 * (`qmetry`, `xray` or `csv`; a profile is refused with two), and none for a project that keeps them nowhere.
 */
export function testManagementInfo(profile: {
  qmetry?: unknown;
  xray?: unknown;
  csv?: { tool: string | null; columns: Partial<Record<string, string | null>> } | null;
}): TestManagementInfo {
  if (profile.qmetry) return QMETRY_INFO;
  if (profile.xray) return XRAY_INFO;
  return profile.csv ? csvInfo(profile.csv) : NONE_INFO;
}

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

export const NONE_INFO: TestManagementInfo = {
  kind: "none",
  label: "no test management tool",
  maturity: "verified",
  can: { readCases: false, createCases: false, readRuns: false, createCycles: false, reportRuns: false, automationFlow: false },
};

/**
 * Which tool a project keeps its test cases in: the profile has a block for the tool it uses
 * (`qmetry` or `xray`; a profile is refused with both), and none for a project that keeps them nowhere.
 */
export function testManagementInfo(profile: { qmetry?: unknown; xray?: unknown }): TestManagementInfo {
  if (profile.qmetry) return QMETRY_INFO;
  return profile.xray ? XRAY_INFO : NONE_INFO;
}

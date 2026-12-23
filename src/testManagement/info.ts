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

export const NONE_INFO: TestManagementInfo = {
  kind: "none",
  label: "no test management tool",
  maturity: "verified",
  can: { readCases: false, createCases: false, readRuns: false, createCycles: false, reportRuns: false, automationFlow: false },
};

/**
 * Which tool a project keeps its test cases in: the profile has a block for the tool it uses
 * (`qmetry` today), and none for a project that keeps them nowhere.
 */
export function testManagementInfo(profile: { qmetry?: unknown }): TestManagementInfo {
  return profile.qmetry ? QMETRY_INFO : NONE_INFO;
}

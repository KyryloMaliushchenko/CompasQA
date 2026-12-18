import type { ProjectProfile } from "../projects.js";
import { NONE_INFO } from "./info.js";
import { NotSupportedError, type TestManagementAdapter } from "./types.js";

/**
 * A project that keeps its test cases in no tool. Analyses and the cases they suggest stay on this
 * computer, and can be exported as CSV for whatever the team imports them into. Nothing is read:
 * "no test cases linked" would be a false statement about coverage, so asking is refused instead.
 */
export function noneAdapter(_profile: ProjectProfile): TestManagementAdapter {
  return {
    info: NONE_INFO,
    storyCases: () => Promise.reject(new NotSupportedError(NONE_INFO, "linked test case")),
    storyRuns: () => Promise.reject(new NotSupportedError(NONE_INFO, "test run")),
  };
}

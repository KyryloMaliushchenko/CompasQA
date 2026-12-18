import type { ProjectProfile } from "../projects.js";
import { noneAdapter } from "./none.js";
import { qmetryAdapter } from "./qmetry.js";
import type { TestManagementAdapter } from "./types.js";

export * from "./types.js";
export { testManagementInfo } from "./info.js";

/** The project's tool, ready to be asked. */
export function testManagementFor(profile: ProjectProfile): TestManagementAdapter {
  return profile.qmetry ? qmetryAdapter(profile) : noneAdapter(profile);
}

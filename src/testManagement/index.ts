import type { ProjectProfile } from "../projects.js";
import { gatedAdapter } from "./check.js";
import { readToolCheck } from "./checkStore.js";
import { noneAdapter } from "./none.js";
import { qmetryAdapter } from "./qmetry.js";
import { xrayAdapter } from "./xray.js";
import type { TestManagementAdapter } from "./types.js";

export * from "./types.js";
export { testManagementInfo } from "./info.js";

/** The project's tool as its adapter declares it, before any check — what `tool:check` tries. */
export function declaredTestManagement(profile: ProjectProfile): TestManagementAdapter {
  if (profile.qmetry) return qmetryAdapter(profile);
  return profile.xray ? xrayAdapter(profile) : noneAdapter(profile);
}

/**
 * The project's tool, ready to be asked. An experimental tool answers only what `tool:check` has
 * passed on this computer; anything else is refused with the command that would switch it on.
 */
export function testManagementFor(profile: ProjectProfile): TestManagementAdapter {
  const adapter = declaredTestManagement(profile);
  if (adapter.info.maturity !== "experimental") return adapter;
  return gatedAdapter(adapter, readToolCheck(profile.key), profile.key);
}

import { createRequire } from "node:module";
import path from "node:path";

/**
 * A file of a dependency, found the way Node finds a module from `fromDir`: in that folder's own
 * node_modules, or in a parent's — where npm hoists it when QA Compass is installed into a project
 * instead of cloned. Never `<fromDir>/node_modules/<name>/…` spelled out, which only a clone has.
 * Null when the dependency is not installed.
 */
export function dependencyFile(fromDir: string, specifier: string): string | null {
  try {
    return createRequire(path.join(fromDir, "package.json")).resolve(specifier);
  } catch {
    return null;
  }
}

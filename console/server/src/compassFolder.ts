import { mkdirSync } from "node:fs";
import { compassPaths, loadCompassEnv } from "../../../src/home.ts";

/**
 * The user's QA Compass folder, resolved by the agent's own src/home.ts so the console and every
 * agent command can never disagree about where the .env, the profiles or the analyses are.
 */
export { loadCompassEnv };

export const folders = compassPaths();

/**
 * A folder as Claude Code's permission rules spell an absolute path: `//` and the path in POSIX
 * form — `//c/Users/x/.qa-compass` for `C:\Users\x\.qa-compass`, `//home/x/.qa-compass` for
 * `/home/x/.qa-compass`. A single leading slash would mean "relative to the working directory",
 * and a backslash form is never matched, because Windows paths are normalised before matching.
 */
export function permissionPath(folder: string, platform: NodeJS.Platform = process.platform): string {
  const trimmed = folder.replace(/[\\/]+$/, "");
  if (platform === "win32") {
    const drive = /^([A-Za-z]):[\\/](.*)$/.exec(trimmed);
    if (!drive) throw new Error(`Not a drive path, so no permission rule can name it: ${folder}`);
    return `//${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, "/")}`;
  }
  if (!trimmed.startsWith("/")) throw new Error(`Not an absolute path: ${folder}`);
  return `/${trimmed}`;
}

/**
 * What a headless Claude Code run needs to save an analysis outside its working directory: the
 * folder added as a working directory (an Edit allow rule pre-approves nothing outside one) and an
 * Edit rule for it — Edit, because a Write(path) rule is never matched; Edit covers both tools.
 */
export function analysesAccess(): { addDir: string; edit: string } {
  mkdirSync(folders.analyses, { recursive: true });
  return { addDir: folders.analyses, edit: `Edit(${permissionPath(folders.analyses)}/**)` };
}

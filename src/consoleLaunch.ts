import fs from "node:fs";
import path from "node:path";

/**
 * The pure half of `qa-compass console`: whether the page needs building, and how this OS opens a
 * URL in the user's browser. The script (src/scripts/console.ts) does the rest.
 */

/** What the built page is made from: a change to any of these means dist/ is stale. */
const PAGE_SOURCES = ["src", "public", "index.html", "vite.config.ts", "package.json"];

/** The newest modification time under the page's sources, in ms; 0 when none exist (a packaged install). */
export function newestSourceTime(webDir: string): number {
  let newest = 0;
  const visit = (target: string) => {
    let stat: fs.Stats;
    try {
      stat = fs.statSync(target);
    } catch {
      return;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(target)) visit(path.join(target, entry));
    } else {
      newest = Math.max(newest, stat.mtimeMs);
    }
  };
  for (const source of PAGE_SOURCES) visit(path.join(webDir, source));
  return newest;
}

export type BuildDecision =
  | { build: false; reason: "fresh" | "no sources" }
  | { build: true; reason: "missing" | "stale" };

/**
 * Build when there is no page, or when a source is newer than it. An install that ships the built
 * page without its sources (a package) never builds — it has nothing to build from.
 */
export function buildDecision(builtAt: number | null, sourcesAt: number): BuildDecision {
  if (builtAt === null) return { build: true, reason: "missing" };
  if (sourcesAt === 0) return { build: false, reason: "no sources" };
  return sourcesAt > builtAt ? { build: true, reason: "stale" } : { build: false, reason: "fresh" };
}

/**
 * The program and arguments that open a file or URL with its default program — for the console,
 * the page that hands the browser its key. On Windows that is explorer.exe rather than cmd's
 * `start`: cmd parses its command line, so a profile folder named `Tom&Jerry` would run `Jerry`.
 */
export function browserCommand(platform: NodeJS.Platform, target: string): { command: string; args: string[] } {
  if (platform === "win32") return { command: "explorer.exe", args: [target] };
  if (platform === "darwin") return { command: "open", args: [target] };
  return { command: "xdg-open", args: [target] };
}

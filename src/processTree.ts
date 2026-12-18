import { execFileSync } from "node:child_process";

/**
 * Stopping a process together with everything it started, on any OS. Playwright's workers and
 * browsers, and the commands a Claude Code run starts, outlive their parent when only the parent is
 * killed — so "stop" always means the whole tree.
 *
 * - Windows: `taskkill /T /F` walks the tree by parent id. No shell, just an executable.
 * - macOS / Linux: the tree is a process group, which exists only if the root was spawned with
 *   `detached: true` (`treeSpawnOptions()`); the group is signalled as a whole with a negative pid.
 *   A root spawned otherwise is signalled alone.
 *
 * A process that is already gone is not an error: stopping something that has finished is done.
 */

/** Spawn options that make a child the root of a tree killProcessTree can take down. */
export function treeSpawnOptions(platform: NodeJS.Platform = process.platform): { detached: boolean } {
  // On Windows `detached` would open a console window of its own and changes nothing taskkill needs.
  return { detached: platform !== "win32" };
}

export function killProcessTree(pid: number, platform: NodeJS.Platform = process.platform): void {
  if (platform === "win32") {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    } catch {
      // Exit code 128: no such process — it had already finished.
    }
    return;
  }
  try {
    process.kill(-pid, "SIGTERM");
  } catch {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // ESRCH: already gone.
    }
  }
}

/** Whether a process with this id is still running (signal 0 only checks; it sends nothing). */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists but belongs to someone else — still running.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

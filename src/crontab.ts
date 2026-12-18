import { execFileSync } from "node:child_process";

/**
 * The user's crontab on macOS and Linux, read and written whole through the `crontab` command —
 * the only supported way to change it. What goes into it is decided in nightlyCron.ts.
 */

/** The current crontab; "" when the user has none, which `crontab -l` reports as a failure. */
export function readCrontab(): string {
  try {
    return execFileSync("crontab", ["-l"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & { status?: number; stderr?: string | Buffer };
    if (failure.code === "ENOENT") {
      throw new Error("cron is not installed here (there is no crontab command), so the nightly run cannot be scheduled.");
    }
    const stderr = String(failure.stderr ?? "");
    if (/no crontab/i.test(stderr)) return "";
    throw new Error(`crontab -l failed: ${stderr.split("\n")[0] || failure.message}`);
  }
}

export function writeCrontab(text: string): void {
  try {
    execFileSync("crontab", ["-"], { input: text, stdio: ["pipe", "pipe", "pipe"] });
  } catch (error) {
    const stderr = String((error as { stderr?: string | Buffer }).stderr ?? "").trim();
    throw new Error(`crontab refused the change: ${stderr.split("\n")[0] || "no reason given"}`);
  }
}

/** Whether this machine has cron at all. */
export function cronAvailable(): boolean {
  try {
    readCrontab();
    return true;
  } catch {
    return false;
  }
}

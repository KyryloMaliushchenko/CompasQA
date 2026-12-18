import { killProcessTree } from "../processTree.js";
import fs from "node:fs";
import { clearRunner, LIVE_FILE, readLive, readRunner, suiteOwnership } from "../automationRunner.js";

/**
 * Stops the run `automation:run` started — now or nightly — with every process under it: the
 * suite, its browser, the reporter. WRITES nothing anywhere else; it is the brake of a command
 * that does.
 *
 * Nothing of a stopped run is published: the reporter never reaches its end, so there is no run
 * record, and a half-run must not stand in the last seven as if it were a night's result. Test data
 * a test had created and not yet deleted stays on the environment, named as the suite
 * names its data, and the next full run does not touch it.
 *
 * A run started from a terminal (`qa-compass ui`) is not stopped from here: it belongs to that
 * terminal, where Ctrl+C stops it.
 */
function main() {
  const owner = suiteOwnership();
  if (!owner.isOwner) {
    console.error(`Only the suite's owner${owner.ownerName ? ` (${owner.ownerName})` : ""} stops a run from here.`);
    process.exit(1);
  }
  const runner = readRunner();
  if (!runner) {
    if (readLive()) {
      console.error("The run going now was started from a terminal (qa-compass ui) — stop it there with Ctrl+C.");
      process.exit(1);
    }
    clearRunner();
    console.log("Nothing is running.");
    return;
  }
  // The whole tree — Playwright's workers and browsers outlive their parent otherwise. The run was
  // spawned detached, so on macOS and Linux it leads a process group of its own.
  killProcessTree(runner.pid);
  clearRunner();
  fs.rmSync(LIVE_FILE, { force: true });
  console.log(`Stopped the run on ${new URL(runner.baseUrl).host} that started at ${new Date(runner.startedAt).toLocaleTimeString()}. Nothing of it is published.`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  process.exit(1);
}

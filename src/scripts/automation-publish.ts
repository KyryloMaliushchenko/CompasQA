import { latestRun, publishRun } from "../automationPublish.js";

/**
 * Shares the latest automation run: a compact copy (no traces) goes onto the `automation-results`
 * branch of this repository, which keeps the last seven, and every tester's console reads it from
 * there. WRITES — it pushes. `automation:run` does the same after a run it started.
 *
 * A partial run (`--grep`, or only some spec files) is refused unless asked for with --include-partial: the console shows
 * the last seven runs as the suite's, and a run of one test among them would read as a suite that
 * lost the rest overnight.
 */
function main() {
  const includePartial = process.argv.includes("--include-partial");
  const latest = latestRun();
  if (!latest) {
    console.error("No finished run in automation/runs — run the suite first (qa-compass ui).");
    process.exit(1);
  }
  if (latest.run.filtered && !includePartial) {
    console.error(`The latest run (${latest.name}) is a partial run (--grep, or only some spec files); not published. Pass --include-partial to publish it anyway.`);
    process.exit(1);
  }
  console.log(publishRun(latest.name, latest.run));
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message.split("\n")[0] : error);
  process.exit(1);
}

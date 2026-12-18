import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { clearRunner, PLAYWRIGHT_CLI, readRunner, REPO, RUNS_DIR, runInProgress, startedBy, suiteTarget, writeRunner } from "../automationRunner.js";
import { parseReport, specProblem, SUITE_CONFIG, tryOutcome, type TryReport } from "../automationSuite.js";

/**
 * Runs one spec of the UI suite several times in a row with retries off — the README's "run a
 * new test three times before committing it", made a command so it is the same three runs every
 * time. WRITES on the environment the way the suite does: it signs in and creates
 * and deletes its test data there.
 *
 *   qa-compass automation:try automation/e2e/templates/rename.spec.ts --env <url> [--repeat 3]
 *
 * Retries are off because a try exists to find a flaky test: with one retry a test that fails
 * every other time reads green. It publishes nothing and is not one of the suite's runs — its
 * report goes under automation/runs/try/, never runs/<stamp>/, so it never appears in the
 * console's strip — and it holds the same one-run-at-a-time lock as a whole run, because it
 * shares the browser session and the environment's data with one.
 *
 * Exit 0 only when every test passed every time. A skip proves nothing, so a try whose test was
 * skipped (a feature flag off, a login that failed) is "unproven", exit 1.
 */
const KEEP_TRIES = 10;
const MAX_REPEAT = 10;

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function refuse(message: string): never {
  console.error(message);
  process.exit(1);
}

function stampOf(date: Date): string {
  const pad = (value: number): string => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function pruneTries(dir: string): void {
  const tries = fs.readdirSync(dir).sort().reverse();
  for (const name of tries.slice(KEEP_TRIES)) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

async function main() {
  const flagValues = new Set(["--env", "--repeat"].map(argument).filter(Boolean));
  const given = process.argv.slice(2).find((arg) => !arg.startsWith("--") && !flagValues.has(arg));
  if (!given) refuse("Usage: qa-compass automation:try automation/e2e/<area>/<file>.spec.ts --env <url> [--repeat 3]");
  const problem = specProblem(given);
  if (problem) refuse(problem);
  const spec = given.split(path.sep).join("/").replace(/^[.][/]/, "");

  const repeat = Number(argument("--repeat") ?? 3);
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > MAX_REPEAT) refuse(`--repeat takes a whole number from 1 to ${MAX_REPEAT}.`);

  const wanted = argument("--env");
  if (!wanted) refuse("Name the environment: --env <url>. A try never falls back to .env — the environment is the one thing to say out loud.");
  const target = suiteTarget(wanted);
  if ("refusal" in target) refuse(target.refusal);

  const busy = runInProgress();
  if (busy) {
    refuse(`A run is already going on ${new URL(busy.baseUrl).host}, started ${startedBy(busy.trigger)} at ${new Date(busy.startedAt).toLocaleTimeString()}.`);
  }

  const startedAt = new Date();
  const triesDir = path.join(RUNS_DIR, "try");
  const out = path.join(triesDir, stampOf(startedAt));
  fs.mkdirSync(out, { recursive: true });
  writeRunner({ pid: process.pid, baseUrl: target.baseUrl, startedAt: startedAt.toISOString(), trigger: "try" });

  console.log(`Trying ${spec} ${repeat} time${repeat === 1 ? "" : "s"} on ${target.baseUrl}, retries off.\n`);
  const resultFile = path.join(out, "result.json");
  const code = await new Promise<number>((resolve) => {
    const child = spawn(
      process.execPath,
      [
        PLAYWRIGHT_CLI,
        "test",
        "--config",
        SUITE_CONFIG,
        spec,
        `--repeat-each=${repeat}`,
        "--retries=0",
        // Its own reporters, not the suite's: a try writes no run.json and no live file.
        "--reporter=list,json,html",
        // Its own artifacts, or the next whole run's reporter would sweep this try's traces into
        // that run's folder.
        `--output=${path.join(out, "artifacts")}`,
      ],
      {
        cwd: REPO,
        env: {
          ...process.env,
          APP_BASE_URL: target.baseUrl,
          PLAYWRIGHT_JSON_OUTPUT_FILE: resultFile,
          PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(out, "report"),
          PLAYWRIGHT_HTML_OPEN: "never",
        },
        stdio: ["ignore", "inherit", "inherit"],
        windowsHide: true,
      },
    );
    child.on("error", () => resolve(1));
    child.on("exit", (exitCode) => resolve(exitCode ?? 1));
  });
  if (readRunner()?.pid === process.pid) clearRunner();
  pruneTries(triesDir);

  if (!fs.existsSync(resultFile)) refuse(`\nPlaywright wrote no result (exit ${code}) — see the output above.`);
  const outcome = tryOutcome(parseReport<TryReport>(fs.readFileSync(resultFile, "utf8")));

  const lines = [``, `Tried ${spec} ${repeat}× on ${target.baseUrl}:`];
  if (outcome.setupError) lines.push(`  Nothing was checked: the login setup failed — ${outcome.setupError}`);
  for (const test of outcome.tests) {
    // A check mark only for a test that passed every one of its repeats — never for "0 of 0".
    const mark = test.failed > 0 ? "✗" : test.passed > 0 && test.skipped === 0 && test.notRun === 0 ? "✓" : "–";
    const cases = test.cases.length ? ` [${test.cases.join(", ")}]` : " [no case]";
    const total = test.passed + test.failed + test.skipped + test.notRun;
    const extra = [test.skipped > 0 ? `skipped ${test.skipped}` : "", test.notRun > 0 ? `did not run ${test.notRun}` : ""].filter(Boolean);
    lines.push(`  ${mark} ${test.passed}/${total} passed${extra.length ? `, ${extra.join(", ")}` : ""}  ${test.title}${cases}`);
    if (test.firstError) lines.push(`      first failure: ${test.firstError}`);
  }
  lines.push(
    "",
    outcome.verdict === "stable"
      ? `Stable: every test passed all ${repeat} times.`
      : outcome.verdict === "unstable"
        ? "Not stable: do not commit it as it is. Read the failure before changing the test — a test is never loosened until it passes."
        : "Not proven: nothing failed, but something did not run here (skipped, or the login failed). A skip says nothing about the test.",
    `Report: ${path.relative(REPO, path.join(out, "report", "index.html")).split(path.sep).join("/")}`,
  );
  console.log(lines.join("\n"));
  process.exit(outcome.verdict === "stable" ? 0 : 1);
}

main().catch((error) => {
  if (readRunner()?.pid === process.pid) clearRunner();
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

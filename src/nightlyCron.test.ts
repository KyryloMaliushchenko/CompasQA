import test from "node:test";
import assert from "node:assert/strict";
import { CRON_MARKER, EXIT_MARK, cronLine, cronTaskStatus, lastCronExit, nextDailyRun, nightlyCronTime, shellQuote, withNightly, withoutNightly } from "./nightlyCron.js";

const INPUT = {
  at: "06:05",
  node: "/usr/local/bin/node",
  tsxCli: "/home/qa/qa-compass/node_modules/tsx/dist/cli.mjs",
  script: "/home/qa/qa-compass/src/scripts/automation-run.ts",
  workingDirectory: "/home/qa/qa compass",
  log: "/home/qa/qa compass/automation/runs/nightly-cron.log",
  env: { PATH: "/usr/bin:/bin", QA_COMPASS_HOME: "/home/qa/it's mine" },
};

test("a value is quoted so a space or a quote in a path never splits or ends it", () => {
  assert.equal(shellQuote("/a b"), "'/a b'");
  assert.equal(shellQuote("it's"), `'it'\\''s'`);
});

test("the line runs the nightly run at the given minute and hour, from the tool's folder, marked", () => {
  const line = cronLine(INPUT);
  assert.ok(line.startsWith("5 6 * * * cd '/home/qa/qa compass' && "), line);
  assert.ok(line.includes(`PATH='/usr/bin:/bin' QA_COMPASS_HOME='/home/qa/it'\\''s mine' `), line);
  assert.ok(line.includes(`'/usr/local/bin/node' '${INPUT.tsxCli}' '${INPUT.script}' --nightly`), line);
  const log = "'/home/qa/qa compass/automation/runs/nightly-cron.log'";
  assert.ok(line.endsWith(`>> ${log} 2>&1; echo "${EXIT_MARK} $?" >> ${log} ${CRON_MARKER}`), line);
});

test("a variable name that is not a plain name is never written into the line", () => {
  const line = cronLine({ ...INPUT, env: { "BAD;rm -rf ~": "x", PATH: "/bin" } });
  assert.ok(!line.includes("rm -rf"), line);
});

test("adding replaces an earlier line of ours and leaves every other line as it was", () => {
  const theirs = "MAILTO=me@example.com\n0 1 * * * backup.sh\n";
  const once = withNightly(theirs, cronLine(INPUT));
  const twice = withNightly(once, cronLine({ ...INPUT, at: "07:30" }));
  assert.equal(twice.split("\n").filter((line) => line.includes(CRON_MARKER)).length, 1);
  assert.ok(twice.startsWith(theirs), twice);
  assert.equal(nightlyCronTime(twice), "07:30");
});

test("removing takes out our line only, and an empty crontab stays empty", () => {
  const theirs = "0 1 * * * backup.sh\n";
  assert.equal(withoutNightly(withNightly(theirs, cronLine(INPUT))), theirs);
  assert.equal(withoutNightly(""), "");
  assert.equal(withoutNightly(withNightly("", cronLine(INPUT))), "");
});

test("the time is read back from our line, and a commented-out line is not a schedule", () => {
  assert.equal(nightlyCronTime(withNightly("", cronLine(INPUT))), "06:05");
  assert.equal(nightlyCronTime("0 1 * * * backup.sh\n"), null);
  assert.equal(nightlyCronTime(`# 5 6 * * * old ${CRON_MARKER}\n`), null);
});

test("the next run is later today, or tomorrow once today's time has passed", () => {
  const morning = new Date(2026, 11, 17, 5, 0);
  assert.deepEqual(nextDailyRun("06:05", morning), new Date(2026, 11, 17, 6, 5));
  const noon = new Date(2026, 11, 17, 12, 0);
  assert.deepEqual(nextDailyRun("06:05", noon), new Date(2026, 11, 18, 6, 5));
  assert.deepEqual(nextDailyRun("12:00", noon), new Date(2026, 11, 18, 12, 0));
});

test("a path with % is refused rather than handed to cron, which would cut the line there", () => {
  assert.throws(() => cronLine({ ...INPUT, workingDirectory: "/home/qa/100%" }), /%/);
});

test("how the last run ended is read from the exit line written after it", () => {
  assert.equal(lastCronExit(""), null);
  assert.equal(lastCronExit(`Running…\n${EXIT_MARK} 1\nRunning…\n${EXIT_MARK} 0\n`), 0);
  assert.equal(lastCronExit(`${EXIT_MARK} 0\nRunning…\n${EXIT_MARK} 2\n`), 2);
});

test("the cron status reads the last run's end from the log, and a run that never ended as a failure", () => {
  const crontab = withNightly("", cronLine(INPUT));
  const now = new Date(2026, 11, 17, 9, 0);
  const written = new Date(2026, 11, 17, 6, 40);
  const base = { crontab, logWrittenAt: written, nightlyRunning: false, now };

  assert.equal(cronTaskStatus({ ...base, crontab: "0 1 * * * backup.sh\n" , log: null }), null);
  assert.equal(cronTaskStatus({ ...base, log: null, logWrittenAt: null })?.outcome, "never");
  assert.equal(cronTaskStatus({ ...base, log: "" })?.outcome, "never");

  const ok = cronTaskStatus({ ...base, log: `run output\n${EXIT_MARK} 0\n` });
  assert.deepEqual(ok, { state: "Ready", nextRun: new Date(2026, 11, 18, 6, 5).toISOString(), lastRun: written.toISOString(), lastResult: 0, outcome: "ok" });

  assert.equal(cronTaskStatus({ ...base, log: `${EXIT_MARK} 0\nout\n${EXIT_MARK} 1\n` })?.outcome, "failed");
  const cut = cronTaskStatus({ ...base, log: `${EXIT_MARK} 0\nthe next run, cut off\n` });
  assert.equal(cut?.outcome, "failed");
  assert.equal(cut?.lastResult, null);
  assert.equal(cronTaskStatus({ ...base, log: `${EXIT_MARK} 0\nnow running\n`, nightlyRunning: true })?.outcome, "running");
});

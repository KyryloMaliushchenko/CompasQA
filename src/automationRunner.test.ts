import { strict as assert } from "node:assert";
import test from "node:test";
import { nightlyTaskXml, parseTime, suiteTarget, taskOutcome } from "./automationRunner.js";

const PRODUCTION = ["app.example.com"];

test("a run goes to the origin of whatever link it is given", () => {
  assert.deepEqual(suiteTarget("https://test.example.com/items?x=1", PRODUCTION), { baseUrl: "https://test.example.com" });
  assert.deepEqual(suiteTarget(" https://staging.example.com/login ", PRODUCTION), { baseUrl: "https://staging.example.com" });
});

test("production is refused, and so is anything that is not a web address", () => {
  const production = suiteTarget("https://APP.example.com:443/login", PRODUCTION);
  assert.ok("refusal" in production && /production/.test(production.refusal));
  assert.ok("refusal" in suiteTarget("not a link", PRODUCTION));
  assert.ok("refusal" in suiteTarget("file:///C:/Windows", PRODUCTION));
});

test("with no production hosts listed, every run is refused rather than guessed about", () => {
  const unknown = suiteTarget("https://test.example.com", null);
  assert.ok("refusal" in unknown && /PRODUCTION_HOSTS/.test(unknown.refusal));
});

test("a time of day is HH:MM on a 24-hour clock", () => {
  assert.equal(parseTime("06:00"), "06:00");
  assert.equal(parseTime(" 23:59 "), "23:59");
  for (const wrong of ["6:00", "24:00", "06:60", "06:00 PM", "", "06:00; del"]) assert.equal(parseTime(wrong), null, wrong);
});

test("the nightly task wakes the machine, never catches up a missed morning, and runs one at a time", () => {
  const xml = nightlyTaskXml({
    at: "06:00",
    // Forward slashes keep the assertion readable; what is tested is the quoting and the escaping.
    node: "C:/Program Files/nodejs/node.exe",
    tsxCli: "C:/agent & co/node_modules/tsx/dist/cli.mjs",
    script: "C:/agent & co/src/scripts/automation-run.ts",
    workingDirectory: "C:/agent & co",
  });
  assert.match(xml, /<StartBoundary>2026-01-01T06:00:00<\/StartBoundary>/);
  assert.match(xml, /<WakeToRun>true<\/WakeToRun>/);
  assert.match(xml, /<StartWhenAvailable>false<\/StartWhenAvailable>/);
  assert.match(xml, /<MultipleInstancesPolicy>IgnoreNew<\/MultipleInstancesPolicy>/);
  assert.match(xml, /<LogonType>InteractiveToken<\/LogonType>/);
  // Paths are quoted inside the arguments and escaped for XML.
  assert.ok(
    xml.includes(
      "<Arguments>&quot;C:/agent &amp; co/node_modules/tsx/dist/cli.mjs&quot; &quot;C:/agent &amp; co/src/scripts/automation-run.ts&quot; --nightly</Arguments>",
    ),
  );
  assert.ok(xml.includes("<Command>C:/Program Files/nodejs/node.exe</Command>"));
  assert.ok(xml.includes("<WorkingDirectory>C:/agent &amp; co</WorkingDirectory>"));
});

test("Task Scheduler's result codes are read as what they mean", () => {
  assert.equal(taskOutcome(267011, null), "never");
  assert.equal(taskOutcome(0, null), "never");
  assert.equal(taskOutcome(267009, "2026-12-14T06:00:00+02:00"), "running");
  assert.equal(taskOutcome(0, "2026-12-14T06:00:00+02:00"), "ok");
  assert.equal(taskOutcome(1, "2026-12-14T06:00:00+02:00"), "failed");
});

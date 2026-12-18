import { strict as assert } from "node:assert";
import test from "node:test";
import { namesCase, specProblem, suiteTests, testsForCase, tryOutcome, type SuiteListing, type TryReport } from "./automationSuite.js";

// The shape `playwright test --list --reporter=json` prints: one suite per file, describe blocks
// as child suites, and each test once per project and repeat.
const listing: SuiteListing = {
  suites: [
    {
      title: "setup/auth.setup.ts",
      specs: [{ title: "log in as the mock user", file: "setup/auth.setup.ts", line: 9, tests: [{ annotations: [] }] }],
    },
    {
      title: "e2e/templates/rename.spec.ts",
      suites: [
        {
          title: "rename",
          specs: [
            {
              title: "survives a reload",
              file: "e2e/templates/rename.spec.ts",
              line: 12,
              tests: [
                {
                  annotations: [
                    { type: "case", description: " proj-tc-101 " },
                    { type: "case", description: "PROJ-TC-102" },
                    { type: "case", description: "not a key" },
                    { type: "issue", description: "PROJ-TC-999" },
                  ],
                },
              ],
            },
            // The same test again, as --repeat-each lists it.
            { title: "survives a reload", file: "e2e/templates/rename.spec.ts", line: 12, tests: [{ annotations: [{ type: "case", description: "PROJ-TC-101" }] }] },
          ],
        },
      ],
      specs: [{ title: "lists templates", file: "e2e/templates/rename.spec.ts", line: 40, tests: [{}] }],
    },
  ],
};

test("the listing becomes one entry per check, with the cases its annotations name", () => {
  const tests = suiteTests(listing);
  assert.deepEqual(tests, [
    { file: "automation/e2e/templates/rename.spec.ts", line: 40, title: "lists templates", cases: [] },
    { file: "automation/e2e/templates/rename.spec.ts", line: 12, title: "rename › survives a reload", cases: ["PROJ-TC-101", "PROJ-TC-102"] },
  ]);
  assert.deepEqual(testsForCase(tests, "proj-tc-102").map((entry) => entry.line), [12]);
  assert.deepEqual(testsForCase(tests, "PROJ-TC-10"), []);
});

test("a case is named only as a whole string literal", () => {
  const source = `test("x", { annotation: { type: "case", description: "PROJ-TC-12" } }, …)`;
  assert.equal(namesCase(source, "PROJ-TC-12"), true);
  assert.equal(namesCase(source, "PROJ-TC-1"), false);
  assert.equal(namesCase("description: 'PROJ-TC-7'", "proj-tc-7"), true);
  assert.equal(namesCase("// covers PROJ-TC-7 one day", "PROJ-TC-7"), false);
});

test("only a spec of the suite can be tried", () => {
  const exists = () => true;
  assert.equal(specProblem("automation/e2e/templates/list.spec.ts", exists), null);
  assert.equal(specProblem("./automation/e2e/templates/list.spec.ts", exists), null);
  assert.match(specProblem("automation/e2e/_template.spec.ts", exists)!, /ignored/);
  assert.match(specProblem("automation/e2e/templates/list.ts", exists)!, /not a spec/);
  assert.match(specProblem("automation/e2e/../../src/x.spec.ts", exists)!, /not under/);
  assert.match(specProblem("src/x.spec.ts", exists)!, /not under/);
  assert.match(specProblem("automation/e2e/templates/gone.spec.ts", () => false)!, /does not exist/);
});

const spec = (title: string, statuses: string[], error?: string) => ({
  title,
  file: "e2e/templates/rename.spec.ts",
  line: 12,
  tests: [{ annotations: [{ type: "case", description: "PROJ-TC-101" }], results: statuses.map((status) => ({ status, ...(status === "failed" && error ? { error: { message: error } } : {}) })) }],
});
const report = (specs: ReturnType<typeof spec>[], setup = "passed"): TryReport => ({
  suites: [
    { title: "setup/auth.setup.ts", specs: [{ title: "log in", file: "setup/auth.setup.ts", line: 1, tests: [{ results: [{ status: setup, error: { message: "Error: no mock login form" } }] }] }] },
    { title: "e2e/templates/rename.spec.ts", specs },
  ],
});

test("a try is stable only when every repeat of every test passed", () => {
  const outcome = tryOutcome(report([spec("a", ["passed"]), spec("a", ["passed"]), spec("a", ["passed"])]));
  assert.equal(outcome.verdict, "stable");
  assert.deepEqual(outcome.tests, [
    { title: "a", file: "automation/e2e/templates/rename.spec.ts", line: 12, cases: ["PROJ-TC-101"], passed: 3, failed: 0, skipped: 0, notRun: 0 },
  ]);
});

test("one failed repeat makes it unstable, and the first failure is kept", () => {
  const outcome = tryOutcome(report([spec("a", ["passed"]), spec("a", ["failed"], "Error: Timeout 15000ms exceeded.\n  at x"), spec("a", ["passed"])]));
  assert.equal(outcome.verdict, "unstable");
  assert.equal(outcome.tests[0]!.failed, 1);
  assert.equal(outcome.tests[0]!.firstError, "Error: Timeout 15000ms exceeded.");
});

test("a skip, or a login that failed, proves nothing", () => {
  assert.equal(tryOutcome(report([spec("a", ["skipped"]), spec("a", ["skipped"])])).verdict, "unproven");
  const blocked = tryOutcome(report([spec("a", ["skipped"])], "failed"));
  assert.equal(blocked.verdict, "unproven");
  assert.equal(blocked.setupError, "Error: no mock login form");
  assert.equal(tryOutcome({ suites: [] }).verdict, "unproven");
});

test("a repeat that never started is counted as not run, not as a pass", () => {
  // What Playwright writes for a test whose setup dependency failed: the test, with no results.
  const outcome = tryOutcome(report([spec("a", []), spec("a", [])], "failed"));
  assert.equal(outcome.tests[0]!.notRun, 2);
  assert.equal(outcome.tests[0]!.passed, 0);
  assert.equal(outcome.verdict, "unproven");
});

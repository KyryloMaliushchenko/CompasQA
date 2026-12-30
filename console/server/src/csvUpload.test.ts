import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MAX_CSV_BYTES } from "../../../src/csv.ts";
import { safeFileName, stageUpload, UPLOAD_BODY_LIMIT, MAX_UPLOAD_BYTES, UploadInputError } from "./csvUpload.ts";

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const CASES = { name: "cases.csv", data: base64("ID,Title,References\nC1,Pay,SHOP-1\n") };
const RESULTS = { name: "results.csv", data: base64("Case ID,Status\nC1,Passed\n") };

test("a file keeps the name it was chosen by, without folders or characters a file system reads", () => {
  assert.equal(safeFileName("Sprint 14 smoke.csv"), "Sprint 14 smoke.csv");
  assert.equal(safeFileName("C:\\Users\\me\\exports\\cases.csv"), "cases.csv");
  assert.equal(safeFileName("../../.ssh/id_rsa"), "id_rsa");
  assert.equal(safeFileName('run "a"|b?.csv'), "run _a__b_.csv");
  assert.throws(() => safeFileName("..."), UploadInputError);
  assert.throws(() => safeFileName(""), UploadInputError);
  assert.throws(() => safeFileName(".."), UploadInputError);
});

test("an upload is staged as files and arguments for cases:import, and cleaned up", () => {
  const staged = stageUpload({
    project: "shop",
    cases: CASES,
    runs: [RESULTS],
    columns: { stories: "References", folder: null },
    results: { Retest: "fail" },
    tool: "TestRail",
  });
  try {
    const [project, casesPath, ...rest] = staged.args;
    assert.equal(project, "SHOP");
    assert.ok(casesPath!.endsWith("cases.csv"));
    assert.equal(readFileSync(casesPath!, "utf8"), "ID,Title,References\nC1,Pay,SHOP-1\n");
    const runsPath = rest[rest.indexOf("--runs") + 1]!;
    assert.notEqual(runsPath, casesPath);
    assert.equal(readFileSync(runsPath, "utf8"), "Case ID,Status\nC1,Passed\n");
    assert.deepEqual(rest.slice(2), [
      "--column",
      "stories=References",
      "--column",
      "folder=",
      "--result",
      "Retest=fail",
      "--tool",
      "TestRail",
      "--dry-run",
      "--json",
    ]);
    staged.cleanup();
    assert.ok(!existsSync(casesPath!), "the staged files are gone");
    staged.cleanup();
  } finally {
    staged.cleanup();
  }
});

test("an import is a preview unless the page says otherwise", () => {
  const staged = stageUpload({ project: "SHOP", cases: CASES, dryRun: false });
  staged.cleanup();
  assert.ok(!staged.args.includes("--dry-run"));
  const preview = stageUpload({ project: "SHOP", cases: CASES });
  preview.cleanup();
  assert.ok(preview.args.includes("--dry-run"));
});

test("what the page sends is checked before any file is written", () => {
  const refused = (body: Record<string, unknown>, message: RegExp) => assert.throws(() => stageUpload(body), message);
  refused({ project: "shop-1", cases: CASES }, /A project key is letters and digits/);
  refused({ project: "SHOP" }, /Choose the CSV export of the test cases/);
  refused({ project: "SHOP", cases: { name: "cases.csv", data: "not base64!" } }, /cases\.csv did not arrive whole/);
  refused({ project: "SHOP", cases: CASES, runs: [RESULTS, { ...RESULTS }] }, /Two results files have the same name/);
  refused({ project: "SHOP", cases: CASES, runs: Array.from({ length: 21 }, (_, index) => ({ ...RESULTS, name: `r${index}.csv` })) }, /at most 20/);
  refused({ project: "SHOP", cases: CASES, columns: { colour: "Red" } }, /colour is not a field/);
  refused({ project: "SHOP", cases: CASES, columns: { key: "ID\n--json" } }, /not a column name/);
  refused({ project: "SHOP", cases: CASES, results: { "--json": "fail" } }, /cannot be given an outcome/);
  refused({ project: "SHOP", cases: CASES, results: { Retest: "maybe" } }, /cannot be given an outcome/);
  refused({ project: "SHOP", cases: CASES, tool: "--dry-run" }, /The tool's name is a name/);
});

test("the size limits match what the agent reads, with room for base64", () => {
  assert.ok(MAX_UPLOAD_BYTES >= MAX_CSV_BYTES);
  assert.ok(parseInt(UPLOAD_BODY_LIMIT, 10) * 1024 * 1024 >= (MAX_UPLOAD_BYTES * 4) / 3);
});

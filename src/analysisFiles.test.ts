import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { savedAnalysisFile, testCasesFileFrom } from "./analysisFiles.js";
import { compassPaths } from "./home.js";

test("a saved analysis lives in the user's analyses folder, under the upper-cased key", () => {
  assert.equal(savedAnalysisFile("proj-12", "md"), path.join(compassPaths().analyses, "PROJ-12.md"));
  assert.equal(savedAnalysisFile("PROJ-12", "testcases.json"), path.join(compassPaths().analyses, "PROJ-12.testcases.json"));
});

test("--from takes a ticket key for its saved test cases, and anything else as a path", () => {
  assert.equal(testCasesFileFrom("PROJ-12"), savedAnalysisFile("PROJ-12", "testcases.json"));
  assert.equal(testCasesFileFrom("cases.json"), "cases.json");
  assert.equal(testCasesFileFrom("./PROJ-12.testcases.json"), "./PROJ-12.testcases.json");
  // A test case key is not a story: it is never resolved to a saved analysis.
  assert.equal(testCasesFileFrom("PROJ-TC-12"), "PROJ-TC-12");
});

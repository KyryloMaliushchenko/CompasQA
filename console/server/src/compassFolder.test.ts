import test from "node:test";
import assert from "node:assert/strict";
import { permissionPath } from "./compassFolder.ts";

test("a Windows folder is named the way Claude Code normalises it before matching", () => {
  assert.equal(permissionPath("C:\\Users\\x\\.qa-compass\\analyses", "win32"), "//c/Users/x/.qa-compass/analyses");
  assert.equal(permissionPath("D:/data/qa\\", "win32"), "//d/data/qa");
});

test("a POSIX folder gets the second slash that makes it absolute rather than relative", () => {
  assert.equal(permissionPath("/home/x/.qa-compass/analyses", "linux"), "//home/x/.qa-compass/analyses");
  assert.equal(permissionPath("/Users/x/.qa-compass/", "darwin"), "//Users/x/.qa-compass");
});

test("a path no rule can name is refused rather than turned into a rule that matches nothing", () => {
  assert.throws(() => permissionPath("\\\\server\\share\\qa", "win32"));
  assert.throws(() => permissionPath("relative/qa", "linux"));
});

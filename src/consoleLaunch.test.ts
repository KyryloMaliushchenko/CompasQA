import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { browserCommand, buildDecision, newestSourceTime } from "./consoleLaunch.js";

test("the page is built when it is missing or older than a source, and never without sources", () => {
  assert.deepEqual(buildDecision(null, 0), { build: true, reason: "missing" });
  assert.deepEqual(buildDecision(null, 5), { build: true, reason: "missing" });
  assert.deepEqual(buildDecision(10, 20), { build: true, reason: "stale" });
  assert.deepEqual(buildDecision(20, 10), { build: false, reason: "fresh" });
  assert.deepEqual(buildDecision(20, 0), { build: false, reason: "no sources" });
});

test("the newest source counts, however deep, and a missing source is not an error", () => {
  const web = fs.mkdtempSync(path.join(os.tmpdir(), "qa-compass-web-"));
  try {
    assert.equal(newestSourceTime(web), 0);
    fs.mkdirSync(path.join(web, "src", "deep"), { recursive: true });
    fs.writeFileSync(path.join(web, "src", "deep", "a.tsx"), "x");
    const when = new Date("2030-01-01T00:00:00Z");
    fs.utimesSync(path.join(web, "src", "deep", "a.tsx"), when, when);
    fs.writeFileSync(path.join(web, "index.html"), "x");
    assert.equal(newestSourceTime(web), when.getTime());
  } finally {
    fs.rmSync(web, { recursive: true, force: true });
  }
});

test("each OS opens the file or URL with its own opener, never through a shell", () => {
  // cmd's start would parse the path: a profile folder with an & in its name would run the rest.
  assert.deepEqual(browserCommand("win32", "C:\\Users\\Tom&Jerry\\.qa-compass\\console-open.html"), {
    command: "explorer.exe",
    args: ["C:\\Users\\Tom&Jerry\\.qa-compass\\console-open.html"],
  });
  assert.deepEqual(browserCommand("darwin", "http://x"), { command: "open", args: ["http://x"] });
  assert.deepEqual(browserCommand("linux", "http://x"), { command: "xdg-open", args: ["http://x"] });
});

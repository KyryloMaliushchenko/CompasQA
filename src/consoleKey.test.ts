import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isConsoleKey, openPageHtml, readOrCreateConsoleKey, sessionLink, writeOpenPage } from "./consoleKey.js";

function tempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "qa-compass-key-"));
}

test("the key is created once, kept across starts, and owner-only where the OS has modes", () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, "nested", "console.key");
    const key = readOrCreateConsoleKey(file);
    assert.ok(isConsoleKey(key), key);
    assert.equal(readOrCreateConsoleKey(file), key);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a file that holds no key is replaced by a new key, never used as one", () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, "console.key");
    fs.writeFileSync(file, "short\n");
    const key = readOrCreateConsoleKey(file);
    assert.ok(isConsoleKey(key));
    assert.notEqual(key, "short");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the link carries the key to the session route; the open page posts it, escaped, off the URL", () => {
  const key = "a".repeat(43);
  assert.equal(sessionLink("http://127.0.0.1:3101/", key), `http://127.0.0.1:3101/api/session?key=${key}`);
  const html = openPageHtml("http://127.0.0.1:3101/", 'k"<x>');
  assert.match(html, /<form method="post" action="http:\/\/127\.0\.0\.1:3101\/api\/session">/);
  assert.match(html, /name="key" value="k&quot;&lt;x&gt;"/);
  assert.doesNotMatch(html, /\?key=/);
  assert.match(html, /name="referrer" content="no-referrer"/);
});

test("the open page is rewritten each time and readable by its owner alone", () => {
  const dir = tempDir();
  try {
    const file = path.join(dir, "console-open.html");
    writeOpenPage(file, "http://127.0.0.1:3101", "one");
    writeOpenPage(file, "http://127.0.0.1:3101", "two");
    assert.match(fs.readFileSync(file, "utf8"), /value="two"/);
    if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "dotenv";
import { envValue, setEnvValues } from "./envFile.js";

const FILE = `# Jira
# Base URL without trailing slash
JIRA_BASE_URL=
JIRA_EMAIL=old@example.com

# --- Figma ---
# FIGMA_API_TOKEN=
OTHER=keep me
`;

test("a value is changed where it stands, and every other line is left as it was", () => {
  const out = setEnvValues(FILE, { JIRA_BASE_URL: "https://example.atlassian.net", JIRA_EMAIL: "me@example.com" });
  assert.equal(
    out,
    FILE.replace("JIRA_BASE_URL=\n", "JIRA_BASE_URL=https://example.atlassian.net\n").replace("old@example.com", "me@example.com"),
  );
});

test("a variable that is only a commented example is written just below it", () => {
  const out = setEnvValues(FILE, { FIGMA_API_TOKEN: "figd_abc" });
  assert.ok(out.includes("# FIGMA_API_TOKEN=\nFIGMA_API_TOKEN=figd_abc\nOTHER=keep me\n"), out);
});

test("a variable the file does not mention is added at the end, and an empty file gets one line", () => {
  assert.ok(setEnvValues(FILE, { JIRA_PROJECT_KEY: "PROJ" }).endsWith("OTHER=keep me\nJIRA_PROJECT_KEY=PROJ\n"));
  assert.equal(setEnvValues("", { JIRA_PROJECT_KEY: "PROJ" }), "JIRA_PROJECT_KEY=PROJ\n");
});

test("null removes every definition, and keeps the commented example", () => {
  const twice = `${FILE}JIRA_EMAIL=again@example.com\n`;
  const out = setEnvValues(twice, { JIRA_EMAIL: null, FIGMA_API_TOKEN: null });
  assert.ok(!/^JIRA_EMAIL=/m.test(out), out);
  assert.ok(out.includes("# FIGMA_API_TOKEN=\n"), out);
});

test("a later definition of the same variable is removed, since dotenv would read that one", () => {
  const out = setEnvValues("A=1\nB=2\nA=3\n", { A: "9" });
  assert.equal(out, "A=9\nB=2\n");
  assert.equal(parse(out).A, "9");
});

test("Windows line endings are read, and the file is written with plain ones", () => {
  const out = setEnvValues("A=1\r\nB=2\r\n", { B: "3" });
  assert.equal(out, "A=1\nB=3\n");
});

test("what is written reads back as the same value, whatever it holds", () => {
  for (const value of ["plain", "ATATT3x/abc+def==", "has space", "a#b", "it's", 'say "hi"', "C:\\Users\\me\\claude.exe", "https://x.example/?a=1&b=2", ""]) {
    const parsed = parse(setEnvValues("", { VALUE: value }));
    assert.equal(parsed.VALUE, value, value);
  }
});

test("a name that is not a plain variable name, or a value over several lines, is refused", () => {
  assert.throws(() => setEnvValues("", { "BAD NAME": "x" }));
  assert.throws(() => setEnvValues("", { lower: "x" }));
  assert.throws(() => envValue("two\nlines"));
});

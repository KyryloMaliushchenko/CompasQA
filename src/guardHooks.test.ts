import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The two PreToolUse hooks, run as Claude Code runs them: the tool call as JSON on stdin, a
// decision (or nothing) on stdout.

const HOOKS = fileURLToPath(new URL("../.claude/hooks/", import.meta.url));
const HOME = path.join(os.tmpdir(), "qa-compass-hook-home");

function decision(hook: string, toolInput: Record<string, unknown>): string | null {
  const out = execFileSync(process.execPath, [path.join(HOOKS, hook)], {
    input: JSON.stringify({ tool_input: toolInput }),
    env: { ...process.env, QA_COMPASS_HOME: HOME },
    encoding: "utf8",
  });
  if (!out.trim()) return null;
  const parsed = JSON.parse(out) as { hookSpecificOutput: { permissionDecision: string } };
  return parsed.hookSpecificOutput.permissionDecision;
}

test("the command guard asks before a write and stays silent on a read", () => {
  assert.equal(decision("guard-commands.mjs", { command: "qa-compass jira:bug draft.json" }), "ask");
  assert.equal(decision("guard-commands.mjs", { command: "qa-compass jira:bug draft.json --dry-run" }), null);
  assert.equal(decision("guard-commands.mjs", { command: "qa-compass jira:issue PROJ-1" }), null);
});

test("the secrets guard asks before a .env file is opened or searched, wherever it is", () => {
  assert.equal(decision("guard-secrets.mjs", { file_path: path.join(HOME, ".env") }), "ask");
  assert.equal(decision("guard-secrets.mjs", { file_path: "C:\\work\\shop\\.env.local" }), "ask");
  assert.equal(decision("guard-secrets.mjs", { pattern: "TOKEN", path: path.join(HOME, ".env") }), "ask");
  // The folder that keeps .env, searched as a whole.
  assert.equal(decision("guard-secrets.mjs", { pattern: "TOKEN", path: HOME }), "ask");
  assert.equal(decision("guard-secrets.mjs", { pattern: "TOKEN", glob: "**/.env*" }), "ask");
});

test("the secrets guard leaves everything else alone", () => {
  assert.equal(decision("guard-secrets.mjs", { file_path: path.join(HOME, "analyses", "PROJ-1.md") }), null);
  assert.equal(decision("guard-secrets.mjs", { file_path: "/repo/.env.example" }), null);
  // Grep's pattern is a search in the text: code that reads process.env is not a token file.
  assert.equal(decision("guard-secrets.mjs", { pattern: "process\\.env", path: "/repo/src" }), null);
  assert.equal(decision("guard-secrets.mjs", { file_path: "/repo/src/environment.ts" }), null);
});

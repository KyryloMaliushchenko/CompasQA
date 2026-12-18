import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { allCommands, helpText, suggestions } from "./cli.js";
import { SCRIPT_COMMANDS } from "./commands.js";

const SCRIPTS_DIR = fileURLToPath(new URL("./scripts/", import.meta.url));

test("every script is a command and every command has its script", () => {
  const files = fs.readdirSync(SCRIPTS_DIR).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
  const named = Object.values(SCRIPT_COMMANDS) as string[];
  assert.deepEqual([...files].sort(), [...new Set(named)].sort(), "src/scripts/ and SCRIPT_COMMANDS disagree");
  assert.equal(new Set(named).size, named.length, "two commands run the same script");
});

test("help lists every command", () => {
  const help = helpText();
  for (const command of allCommands()) assert.ok(help.includes(command), command);
});

test("a typo is answered with the command it was meant to be", () => {
  assert.equal(suggestions("jira:isue")[0], "jira:issue");
  assert.equal(suggestions("qmetry:folder")[0], "qmetry:folder");
  assert.ok(suggestions("cycle").every((command) => command.includes("cycle")));
  assert.ok(suggestions("cycle").length > 1);
  assert.deepEqual(suggestions("zzz"), []);
});

import test from "node:test";
import assert from "node:assert/strict";
import { SCRIPT_COMMANDS } from "../../../src/commands.ts";
import { READ_ONLY_COMMANDS } from "./agent.ts";
import { SETUP_COMMANDS } from "./onboarding.ts";
import { WRITE_COMMANDS } from "./writes.ts";

// The console runs scripts by path, so a list that named the wrong file — or a command the agent
// no longer has — would run something other than what its name promises.
test("every command the console may run is the agent's command of that name", () => {
  for (const [name, script] of Object.entries({ ...READ_ONLY_COMMANDS, ...WRITE_COMMANDS, ...SETUP_COMMANDS })) {
    assert.ok(Object.hasOwn(SCRIPT_COMMANDS, name), `${name} is not an agent command`);
    assert.equal(script, `src/scripts/${SCRIPT_COMMANDS[name as keyof typeof SCRIPT_COMMANDS]}`, name);
  }
});

test("no command is both read-only and a write", () => {
  const both = Object.keys(READ_ONLY_COMMANDS).filter((name) => Object.hasOwn(WRITE_COMMANDS, name));
  assert.deepEqual(both, []);
});

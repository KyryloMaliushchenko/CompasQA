import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { isRunning, killProcessTree, treeSpawnOptions } from "./processTree.js";

// A real tree on whatever OS runs the tests: a parent that starts a child of its own and prints the
// child's pid. Killing the parent alone would leave the child running — the case this exists for.
const PARENT = `
const { spawn } = require("node:child_process");
const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
console.log(child.pid);
setInterval(() => {}, 1000);
`;

async function waitFor(condition: () => boolean, ms = 10_000): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (condition()) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return condition();
}

test("killing the tree stops the process and the one it started", async () => {
  const parent = spawn(process.execPath, ["-e", PARENT], { stdio: ["ignore", "pipe", "ignore"], ...treeSpawnOptions() });
  const childPid = await new Promise<number>((resolve, reject) => {
    parent.stdout.once("data", (chunk: Buffer) => resolve(Number(String(chunk).trim())));
    parent.once("error", reject);
  });
  assert.ok(parent.pid && isRunning(parent.pid) && isRunning(childPid), "the tree did not start");

  killProcessTree(parent.pid);

  assert.ok(await waitFor(() => !isRunning(childPid)), "the child outlived the kill");
  assert.ok(await waitFor(() => !isRunning(parent.pid!)), "the parent outlived the kill");
});

test("stopping a process that has already finished is not an error", () => {
  assert.doesNotThrow(() => killProcessTree(2_147_000_000));
  assert.equal(isRunning(2_147_000_000), false);
});

test("only POSIX needs its own process group to take a tree down", () => {
  assert.deepEqual(treeSpawnOptions("win32"), { detached: false });
  assert.deepEqual(treeSpawnOptions("linux"), { detached: true });
  assert.deepEqual(treeSpawnOptions("darwin"), { detached: true });
});

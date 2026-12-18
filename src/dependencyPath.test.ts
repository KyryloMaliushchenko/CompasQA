import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { dependencyFile } from "./dependencyPath.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

test("a dependency's file is found through its exports, not a spelled-out path", () => {
  const cli = dependencyFile(ROOT, "tsx/cli");
  assert.ok(cli && fs.existsSync(cli), `tsx/cli resolved to ${cli}`);
});

test("a dependency hoisted into a parent's node_modules is still found", () => {
  // The shape of `npm install qa-compass` in a project: the package's own folder has no
  // node_modules, and its dependencies sit one level up, beside it.
  // Its real path: Node resolves a module to one, and macOS's temp folder sits behind a symlink
  // (/var → /private/var), so the path mkdtemp gives would never equal what was resolved.
  const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "qa-compass-hoist-")));
  try {
    const installed = path.join(project, "node_modules", "qa-compass");
    const hoisted = path.join(project, "node_modules", "some-dep");
    fs.mkdirSync(installed, { recursive: true });
    fs.mkdirSync(hoisted, { recursive: true });
    fs.writeFileSync(path.join(installed, "package.json"), "{}");
    fs.writeFileSync(path.join(hoisted, "package.json"), JSON.stringify({ name: "some-dep", exports: { "./cli": "./cli.mjs" } }));
    fs.writeFileSync(path.join(hoisted, "cli.mjs"), "");
    assert.equal(dependencyFile(installed, "some-dep/cli"), path.join(hoisted, "cli.mjs"));
  } finally {
    fs.rmSync(project, { recursive: true, force: true });
  }
});

test("a dependency that is not installed is null, not a path that does not exist", () => {
  assert.equal(dependencyFile(ROOT, "qa-compass-no-such-package/cli"), null);
});

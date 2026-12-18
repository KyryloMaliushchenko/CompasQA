import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// The Claude Code plugin is this repository's root: .claude-plugin/ describes it, and its skills
// and guard hook are the ones a clone uses. These checks keep the two ways in from drifting apart.

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SKILLS = path.join(ROOT, ".claude", "skills");

function readJson(relative: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relative), "utf8")) as Record<string, unknown>;
}

interface HookEntry {
  matcher: string;
  hooks: { type: string; command: string }[];
}
type HooksFile = { hooks: { PreToolUse: HookEntry[] } };

test("the plugin carries the package's name, version and license", () => {
  const pkg = readJson("package.json");
  const plugin = readJson(".claude-plugin/plugin.json");
  assert.equal(plugin["name"], pkg["name"]);
  assert.equal(plugin["version"], pkg["version"], "bump .claude-plugin/plugin.json with package.json");
  assert.equal(plugin["license"], pkg["license"]);
});

test("the marketplace offers the plugin from this repository's root, versioned by plugin.json alone", () => {
  const marketplace = readJson(".claude-plugin/marketplace.json") as { plugins: Record<string, unknown>[] };
  const entry = marketplace.plugins.find((plugin) => plugin["name"] === "qa-compass");
  assert.ok(entry, "marketplace.json lists qa-compass");
  assert.equal(entry["source"], "./");
  // Two versions make `claude plugin validate` warn, and plugin.json's wins anyway.
  assert.equal(entry["version"], undefined);
});

test("every path plugin.json names starts with ./ and exists", () => {
  const plugin = readJson(".claude-plugin/plugin.json");
  const paths = [...(plugin["skills"] as string[]), plugin["hooks"] as string];
  for (const relative of paths) {
    assert.match(relative, /^\.\//, `${relative} must start with ./`);
    assert.ok(fs.existsSync(path.join(ROOT, relative)), `${relative} exists`);
  }
});

test("the plugin runs the project's guard hooks, each on the same tools", () => {
  const plugin = (readJson(".claude-plugin/hooks.json") as unknown as HooksFile).hooks.PreToolUse;
  const project = (readJson(".claude/settings.json") as { hooks: HooksFile["hooks"] }).hooks.PreToolUse;
  const script = (command: string, variable: string) => {
    const match = command.match(new RegExp(`^node "\\$\\{?${variable}\\}?/(.+)"$`));
    assert.ok(match, `unexpected hook command: ${command}`);
    return match[1]!;
  };
  const describe = (entries: HookEntry[], variable: string) =>
    entries.map((entry) => `${entry.matcher} → ${script(entry.hooks[0]!.command, variable)}`);
  const fromPlugin = describe(plugin, "CLAUDE_PLUGIN_ROOT");
  assert.deepEqual(fromPlugin, describe(project, "CLAUDE_PROJECT_DIR"));
  for (const line of fromPlugin) {
    const file = line.split(" → ")[1]!;
    assert.ok(fs.existsSync(path.join(ROOT, file)), `${file} exists`);
  }
});

test("a skill names another skill's file by its own directory, never by a path in the project", () => {
  // Installed as a plugin, the skills are not under the user's project: `.claude/skills/…` would
  // point at nothing there, while ${CLAUDE_SKILL_DIR} is substituted in both cases.
  for (const skill of fs.readdirSync(SKILLS)) {
    const text = fs.readFileSync(path.join(SKILLS, skill, "SKILL.md"), "utf8");
    assert.doesNotMatch(text, /\.claude\/skills\//, `${skill}/SKILL.md names a project path`);
    for (const [, other] of text.matchAll(/\$\{CLAUDE_SKILL_DIR\}\/\.\.\/([\w-]+)\/SKILL\.md/g)) {
      assert.ok(fs.existsSync(path.join(SKILLS, other!, "SKILL.md")), `${skill} refers to a skill that does not exist: ${other}`);
    }
  }
});

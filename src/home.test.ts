import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { compassHome, compassPaths, withoutFileVariables } from "./home.js";

const HOME = path.resolve("/users/someone");
const homedir = () => HOME;

test("the data folder is ~/.qa-compass unless QA_COMPASS_HOME moves it", () => {
  assert.equal(compassHome({}, homedir), path.join(HOME, ".qa-compass"));
  assert.equal(compassHome({ QA_COMPASS_HOME: "   " }, homedir), path.join(HOME, ".qa-compass"));
  assert.equal(compassHome({ QA_COMPASS_HOME: path.resolve("/data/qa") }, homedir), path.resolve("/data/qa"));
});

test("a ~ in QA_COMPASS_HOME is the home directory, since nothing but a shell expands it", () => {
  assert.equal(compassHome({ QA_COMPASS_HOME: "~/qa-work" }, homedir), path.join(HOME, "qa-work"));
  assert.equal(compassHome({ QA_COMPASS_HOME: "~\\qa-work" }, homedir), path.join(HOME, "qa-work"));
  assert.equal(compassHome({ QA_COMPASS_HOME: "~" }, homedir), HOME);
});

test("everything a user owns is inside the one folder", () => {
  const home = path.join(HOME, ".qa-compass");
  const paths = compassPaths(home);
  for (const [name, value] of Object.entries(paths)) {
    if (name === "home") continue;
    assert.equal(path.dirname(value), home, name);
  }
  assert.equal(path.basename(paths.env), ".env");
});

test("a Claude Code run gets no token from the .env, and keeps what Claude itself reads", () => {
  const env = {
    Path: "C:\\Windows",
    JIRA_API_TOKEN: "from the file",
    ACME_JIRA_API_TOKEN: "from the file",
    QMETRY_API_KEY: "from the file",
    JIRA_BASE_URL: "https://example.atlassian.net",
    FIGMA_API_TOKEN: "from the shell",
    ANTHROPIC_API_KEY: "Claude's own",
    CLAUDE_CONFIG_DIR: "Claude's own",
    HTTPS_PROXY: "http://proxy.example.com:8080",
  };
  const kept = withoutFileVariables(env, new Set(["Path", "FIGMA_API_TOKEN"]));
  assert.deepEqual(Object.keys(kept).sort(), ["ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "FIGMA_API_TOKEN", "HTTPS_PROXY", "Path"]);
  assert.equal(kept["FIGMA_API_TOKEN"], "from the shell", "set outside the file: a command may depend on it");
});

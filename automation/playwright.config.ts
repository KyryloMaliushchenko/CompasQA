// Loads the user's .env from their QA Compass folder (src/home.ts) — Playwright reads no .env on its own.
// Deliberately NOT importing src/config.ts (src/home.ts holds no credentials): this suite reads its own APP_* variables and must
// depend on none of the integrations' credentials, so a missing Jira token can never stop a run.
import { loadCompassEnv } from "../src/home.js";
import process from "node:process";
import { defineConfig } from "@playwright/test";
import { authStateFile } from "./setup/auth-state.js";

loadCompassEnv();

// `||`, not `??` — dotenv turns a present-but-empty `APP_BASE_URL=` line into an empty string,
// which `??` would pass straight through as the base URL.
// No default: a suite that quietly falls back to some environment runs against the wrong one.
// automation:run and automation:try set it from the environment they were given.
const baseURL = (process.env["APP_BASE_URL"]?.trim() ?? "").replace(/[/]+$/, "");

const isCI = Boolean(process.env["CI"]);

export default defineConfig({
  testDir: ".",
  // Only the specs here: the setup project declares its own testMatch, and a project override
  // replaces this one. Listing setup files here too made the login run once per project.
  testMatch: ["e2e/**/*.spec.ts"],
  // _template.spec.ts is a copy-me example, not a check: it must never appear in a run report.
  testIgnore: ["**/_*.spec.ts"],

  // The environments are shared with the team. Parallel workers creating and deleting content
  // would interfere with someone's manual testing, so the suite stays single-threaded until
  // every test provably owns its data.
  workers: 1,
  fullyParallel: false,

  // One retry even locally — not to hide failures, but to detect them: the reporter records a
  // test that passed on retry as FLAKY, never as green. Without a retry the two are
  // indistinguishable, and a flaky test quietly trains everyone to ignore red.
  retries: isCI ? 2 : 1,

  // Generous by default: many applications render client-side behind a login, and some views are slow.
  timeout: 60_000,
  expect: { timeout: 10_000 },

  // Everything a run produces lives under runs/, which is gitignored as one unit.
  outputDir: "runs/_artifacts",

  reporter: [
    ["list"],
    ["./reporting/reporter.ts"],
    ["html", { open: "never", outputFolder: "runs/_playwright" }],
  ],

  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    navigationTimeout: 60_000,
    actionTimeout: 15_000,
  },

  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "chromium",
      // The session file is keyed by host, so switching APP_BASE_URL never replays another
      // environment's token. See setup/auth-state.ts for why that matters.
      use: { browserName: "chromium", storageState: authStateFile(baseURL) },
      dependencies: ["setup"],
    },
  ],
});

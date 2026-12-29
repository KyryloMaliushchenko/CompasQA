import fs from "node:fs";
import { compassPaths } from "../home.js";
import { loadProject, PROJECTS_DIR } from "../projects.js";
import { setupStatus, type ProfileSummary } from "../setup.js";
import { usableInfo } from "../testManagement/checkStore.js";
import { testManagementInfo } from "../testManagement/index.js";

/**
 * Read-only JSON: what of QA Compass is set up on this machine — the Jira connection, the project
 * profiles, the optional services — for the console's setup page and for a person wondering why a
 * command refuses. Reads local files only: no service is asked, so it costs nothing and never
 * prints a token, only whether one is set. `setup:check` is what asks the services.
 */

function profiles(): { profiles: ProfileSummary[]; broken: { file: string; problem: string }[] } {
  const files = fs.existsSync(PROJECTS_DIR) ? fs.readdirSync(PROJECTS_DIR).filter((file) => /^[A-Z][A-Z0-9]+\.json$/.test(file)) : [];
  const found: ProfileSummary[] = [];
  const broken: { file: string; problem: string }[] = [];
  for (const file of files) {
    try {
      const profile = loadProject(file.slice(0, -5));
      const tool = testManagementInfo(profile);
      const here = usableInfo(tool, profile.key);
      found.push({
        key: profile.key,
        name: profile.name,
        site: profile.site,
        testManagement: tool.kind,
        // What an experimental tool still holds back until tool:check passes it on this computer.
        awaitingCheck: here.awaitingCheck ?? [],
        ...(tool.kind === "csv" ? { imported: here.imported ?? null } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      broken.push({ file, problem: message.split("\n").slice(1).join(" ").replace(/\s+-\s+/g, " ").trim() || message });
    }
  }
  return { profiles: found, broken };
}

const paths = compassPaths();
const found = profiles();
console.log(
  JSON.stringify(
    setupStatus({
      env: process.env,
      home: paths.home,
      envFile: paths.env,
      envFileExists: fs.existsSync(paths.env),
      profiles: found.profiles,
      brokenProfiles: found.broken,
    }),
    null,
    2,
  ),
);

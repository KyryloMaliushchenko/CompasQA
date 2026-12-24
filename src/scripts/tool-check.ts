import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError, observeJsonResponses } from "../http.js";
import { projectKeyOf, useProject } from "../projects.js";
import { explainCheckFailure } from "../setup.js";
import { searchJiraByJql } from "../skills/jira.js";
import { collectShapes, infoAfterCheck, safePath, shapeOf, type ShapeEntry } from "../testManagement/check.js";
import { saveToolCheck } from "../testManagement/checkStore.js";
import { declaredTestManagement } from "../testManagement/index.js";
import { runToolCheck } from "../testManagement/runCheck.js";

/**
 * What QA Compass can really do with a project's test management tool, found by doing it with
 * your own key on your own site — read-only: it reads one story's test cases and runs and checks
 * that what came back adds up. The result is kept on this computer (`qa-compass paths checks`):
 * a tool QA Compass supports as experimental reads only what a check has passed here.
 *
 *   qa-compass tool:check PROJ                       tries the five most recently updated stories
 *   qa-compass tool:check PROJ --story PROJ-123      tries that story
 *   qa-compass tool:check PROJ --shapes report.json  also writes the shape of every answer:
 *                                                    field names and types, not one value
 *
 * A failed check is an answer, not an error: it prints the JSON and exits 0, as setup:check does.
 */

const USAGE = "Usage: qa-compass tool:check <PROJECT_KEY> [--story <STORY-KEY>] [--shapes <file>]";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(USAGE);
  return value;
}

function agentVersion(): string {
  try {
    return (JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

/** Jira or the tool, from the label every request carries ("Jira API (search) returned 401 …"). */
function explain(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/^Missing required environment variable/.test(message)) return message;
  const status = error instanceof HttpError ? error.status : null;
  if (/^Jira\b/.test(message)) return explainCheckFailure("jira", status, message);
  if (/^QMetry\b/.test(message)) return explainCheckFailure("qmetry", status, message);
  if (/^Xray\b/.test(message)) return explainCheckFailure("xray", status, message);
  return message.split("\n")[0] ?? message;
}

async function main() {
  const args = process.argv.slice(2);
  const target = args[0];
  if (!target || target.startsWith("--")) throw new Error(USAGE);
  const project = projectKeyOf(target);
  const storyOption = option(args, "--story")?.toUpperCase();
  if (storyOption && projectKeyOf(storyOption) !== project) throw new Error(`${storyOption} is not a story of ${project}.`);
  const shapesFile = option(args, "--shapes");

  const profile = useProject(project);
  const adapter = declaredTestManagement(profile);
  if (adapter.info.kind === "none") {
    console.log(JSON.stringify({ project, tool: "none", problem: `${project} keeps its test cases in no test management tool, so there is nothing to check.` }, null, 2));
    return;
  }

  const shapes: ShapeEntry[] = [];
  if (shapesFile) observeJsonResponses((method, url, body) => shapes.push({ method, path: safePath(url), shape: shapeOf(body) }));

  let stories: string[];
  if (storyOption) {
    stories = [storyOption];
  } else {
    try {
      // The project key is checked above, so it is safe inside the query.
      const found = await searchJiraByJql(`project = "${project}" AND issuetype not in subTaskIssueTypes() ORDER BY updated DESC`, 5);
      stories = found.results.map((issue) => issue.key);
    } catch (error) {
      observeJsonResponses(null);
      console.log(JSON.stringify({ project, tool: adapter.info.kind, problem: `Jira could not list the project's stories: ${explain(error)}` }, null, 2));
      return;
    }
  }

  const check = await runToolCheck({ adapter, project, stories, explain });
  observeJsonResponses(null);
  const saved = saveToolCheck(check);

  let shapesWritten: string | null = null;
  if (shapesFile) {
    // Nothing of the site goes in: no host, no keys or ids, no story, no detail text — only what
    // each kind of request answered, as field names and types, and which checks passed.
    const report = {
      what: "The shape of what a test management tool answered QA Compass: field names and types, no values.",
      tool: check.tool,
      maturity: adapter.info.maturity,
      agentVersion: agentVersion(),
      checkedAt: check.checkedAt.slice(0, 10),
      outcomes: Object.fromEntries(check.capabilities.map((entry) => [entry.capability, entry.outcome])),
      answers: collectShapes(shapes),
    };
    shapesWritten = path.resolve(shapesFile);
    fs.writeFileSync(shapesWritten, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  const usable = infoAfterCheck(adapter.info, check);
  console.log(
    JSON.stringify(
      {
        project,
        tool: check.tool,
        label: adapter.info.label,
        maturity: adapter.info.maturity,
        story: check.story,
        capabilities: check.capabilities,
        offered: usable.can,
        // The tool as this computer may now use it — what a page shows in place of the one it had.
        testManagement: usable,
        ...(adapter.info.maturity === "verified" && check.capabilities.some((entry) => entry.outcome === "failed")
          ? {
              note:
                `${adapter.info.label} support is verified, so what failed here stays offered and shows the same error where it is used. ` +
                "Fix what the detail says, then check again.",
            }
          : {}),
        saved,
        ...(shapesWritten ? { shapes: shapesWritten, shapesNote: "Read it before you share it: it should hold field names and types only." } : {}),
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

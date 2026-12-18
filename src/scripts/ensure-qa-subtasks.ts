import { currentAtlassianAccountId } from "../config.js";
import {
  assignJiraIssue,
  createJiraIssue,
  getJiraIssue,
  getJiraIssueState,
  transitionJiraIssue,
} from "../skills/jira.js";
import {
  findQaSubtask,
  qaSubtaskRefusal,
  renderQaSubtaskSummary,
  QA_SUBTASK_ROLES,
  type QaSubtaskRole,
} from "../qaSubtasks.js";
import { useProject } from "../projects.js";

/**
 * The story's two QA sub-tasks — design and execution — created, assigned and moved into the
 * project's in-progress status, and the design one moved on once its test cases exist.
 *
 * Everything here is idempotent on purpose: a sub-task that already exists is reused and never
 * duplicated (a second "[QA] Design Test Cases for …" on one story is exactly the mess this is
 * meant to prevent), an assignee who is somebody else is left alone, and a status that already
 * matches is not transitioned. So a re-run after a half-finished one repairs rather than repeats.
 */

interface Outcome {
  role: QaSubtaskRole;
  key: string;
  summary: string;
  created: boolean;
  assigned: "assigned" | "already yours" | "left with its assignee" | "not changed";
  assigneeName: string | null;
  status: string | null;
  statusMove: "moved" | "already there" | "not changed" | "failed";
  statusError?: string;
}

function usage(): never {
  console.error(
    "Usage: qa-compass jira:qa-subtasks <STORY-KEY> [--design-done] [--dry-run]\n\n" +
      "  (no flag)       create the missing QA sub-tasks, assign them to you and move both to the\n" +
      "                  project's in-progress status\n" +
      "  --design-done   move the design sub-task to the project's done status (after its test\n" +
      "                  cases have been created); creates nothing\n" +
      "  --dry-run       print what would happen and write nothing",
  );
  process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  const storyKey = args.find((arg) => !arg.startsWith("--"));
  const dryRun = args.includes("--dry-run");
  const designDone = args.includes("--design-done");

  const unknown = args.filter((arg) => arg.startsWith("--") && !["--dry-run", "--design-done"].includes(arg));
  if (!storyKey || unknown.length) {
    if (unknown.length) console.error(`Unknown option(s): ${unknown.join(", ")}\n`);
    usage();
  }

  const project = useProject(storyKey);
  const convention = project.qaSubtasks ?? null;
  if (!convention) {
    console.error(
      `Project ${project.key} has no QA sub-task convention in projects/${project.key}.json.\n` +
        "Add a \"qaSubtasks\" block (issueType, summaries.design, summaries.execute, inProgressStatus,\n" +
        "doneStatus) naming the titles and statuses this team really uses — this command will not\n" +
        "invent them, and another project's titles would only have to be cleaned up by hand.",
    );
    process.exit(1);
  }

  const story = await getJiraIssue(storyKey);
  const refusal = qaSubtaskRefusal(story);
  if (refusal) {
    console.error(refusal);
    process.exit(1);
  }

  console.log(`${story.key} — ${story.summary}`);
  console.log(`Project ${project.key} | sub-task type "${convention.issueType}"`);

  // --design-done is the second half of the flow: the design sub-task exists by then, and the
  // only thing left is to say its work is delivered.
  if (designDone) {
    const existing = findQaSubtask(story.subtasks, convention.summaries.design);
    if (!existing) {
      console.error(
        `No sub-task on ${story.key} starts with "${convention.summaries.design.replace("{summary}", "…")}".\n` +
          `Run: qa-compass jira:qa-subtasks ${story.key}`,
      );
      process.exit(1);
    }
    if (!convention.doneStatus) {
      console.error(`projects/${project.key}.json sets qaSubtasks.doneStatus to null — nothing to move to.`);
      process.exit(1);
    }

    if (dryRun) {
      const state = await getJiraIssueState(existing.key);
      console.log(
        `\nDRY RUN — nothing written.\n` +
          `  ${existing.key} — ${existing.summary}\n` +
          `  status "${state.status}" -> "${convention.doneStatus}"`,
      );
      return;
    }

    const moved = await transitionJiraIssue(existing.key, convention.doneStatus);
    console.log(`\n${existing.key}: ${moved === "moved" ? `moved to "${convention.doneStatus}"` : `already "${convention.doneStatus}"`}`);
    return;
  }

  const accountId = currentAtlassianAccountId();
  const outcomes: Outcome[] = [];

  for (const role of QA_SUBTASK_ROLES) {
    const template = convention.summaries[role];
    const wanted = renderQaSubtaskSummary(template, story.summary);
    const existing = findQaSubtask(story.subtasks, template);

    if (dryRun) {
      outcomes.push({
        role,
        key: existing?.key ?? "(new)",
        summary: existing?.summary ?? wanted,
        created: !existing,
        assigned: existing ? "not changed" : "assigned",
        assigneeName: null,
        status: convention.inProgressStatus,
        statusMove: "not changed",
      });
      continue;
    }

    let key = existing?.key;
    let summary = existing?.summary ?? wanted;
    const created = !existing;

    if (!key) {
      const issue = await createJiraIssue({
        projectKey: project.key,
        issueType: convention.issueType,
        summary: wanted,
        description: { type: "doc", content: [] },
        parentKey: story.key,
        assigneeAccountId: accountId,
      });
      key = issue.key;
      summary = wanted;
      console.log(`Created ${key} — ${summary}`);
    }

    // An existing sub-task may already belong to a colleague; taking it off them is not this
    // command's call. Only an unassigned one is picked up.
    const state = await getJiraIssueState(key);
    let assigned: Outcome["assigned"];
    if (state.assigneeAccountId === accountId) {
      assigned = created ? "assigned" : "already yours";
    } else if (state.assigneeAccountId) {
      assigned = "left with its assignee";
    } else {
      await assignJiraIssue(key, accountId);
      assigned = "assigned";
    }

    let statusMove: Outcome["statusMove"] = "not changed";
    let statusError: string | undefined;
    if (convention.inProgressStatus) {
      try {
        statusMove = await transitionJiraIssue(key, convention.inProgressStatus);
      } catch (error) {
        // The sub-task exists by now; a workflow that refuses the move is worth reporting
        // precisely, not worth undoing the creation over.
        statusMove = "failed";
        statusError = error instanceof Error ? error.message : String(error);
      }
    }

    const after = await getJiraIssueState(key);
    outcomes.push({
      role,
      key,
      summary,
      created,
      assigned,
      assigneeName: after.assigneeName,
      status: after.status,
      statusMove,
      ...(statusError ? { statusError } : {}),
    });
  }

  if (dryRun) {
    console.log("\nDRY RUN — nothing written. Would ensure:");
    for (const outcome of outcomes) {
      console.log(
        `  ${outcome.created ? "create" : `keep ${outcome.key}`}: ${outcome.summary}\n` +
          `    assignee: ${outcome.created ? "you" : "unchanged unless unassigned"}` +
          (convention.inProgressStatus ? ` | status -> "${convention.inProgressStatus}"` : " | status unchanged"),
      );
    }
    return;
  }

  console.log("");
  for (const outcome of outcomes) {
    console.log(`${outcome.key} — ${outcome.summary}`);
    console.log(
      `  ${outcome.created ? "created" : "already existed"} | assignee: ${outcome.assigneeName ?? "unassigned"} (${outcome.assigned})` +
        ` | status: ${outcome.status}${outcome.statusMove === "moved" ? " (moved)" : outcome.statusMove === "already there" ? " (already)" : ""}`,
    );
    if (outcome.statusError) console.log(`  status not moved: ${outcome.statusError}`);
  }

  const failed = outcomes.filter((outcome) => outcome.statusMove === "failed");
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

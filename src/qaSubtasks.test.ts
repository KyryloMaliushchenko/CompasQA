import { strict as assert } from "node:assert";
import test from "node:test";
import {
  JIRA_SUMMARY_MAX,
  findQaSubtask,
  qaSubtaskPrefix,
  qaSubtaskPrefixConflict,
  qaSubtaskRefusal,
  qaSubtaskRole,
  renderQaSubtaskSummary,
} from "./qaSubtasks.js";
import { validateProjectProfile } from "./projects.js";

const DESIGN = "[QA] Design Test Cases for {summary}";
const EXECUTE = "[QA] Execute Test Cases for {summary}";

test("renders the story summary into the template", () => {
  assert.equal(
    renderQaSubtaskSummary(DESIGN, "As a Store Manager, I want to publish price changes"),
    "[QA] Design Test Cases for As a Store Manager, I want to publish price changes",
  );
});

test("trims the story summary before rendering", () => {
  assert.equal(renderQaSubtaskSummary(DESIGN, "  Publish price changes \n"), "[QA] Design Test Cases for Publish price changes");
});

test("cuts a title Jira would reject, keeping the prefix intact", () => {
  const long = "A".repeat(400);
  const rendered = renderQaSubtaskSummary(DESIGN, long);

  assert.equal(rendered.length, JIRA_SUMMARY_MAX);
  assert.ok(rendered.startsWith("[QA] Design Test Cases for "), "the prefix is what finds the sub-task again");
  assert.ok(rendered.endsWith("…"), "a cut title says it was cut");
});

test("a title that only just fits is not cut", () => {
  const story = "B".repeat(JIRA_SUMMARY_MAX - "[QA] Design Test Cases for ".length);
  const rendered = renderQaSubtaskSummary(DESIGN, story);

  assert.equal(rendered.length, JIRA_SUMMARY_MAX);
  assert.ok(!rendered.endsWith("…"));
});

test("the prefix is the text before the placeholder", () => {
  assert.equal(qaSubtaskPrefix(DESIGN), "[QA] Design Test Cases for");
  assert.equal(qaSubtaskPrefix("no placeholder here"), "no placeholder here");
});

test("finds an existing sub-task whatever the story summary has become", () => {
  const subtasks = [
    { key: "PROJ-5013", summary: "[FE] Implement publishing of price changes" },
    { key: "PROJ-5014", summary: "[QA] Design Test Cases for an older wording of the story" },
    { key: "PROJ-5015", summary: "[QA] Execute Test Cases for an older wording of the story" },
  ];

  assert.equal(findQaSubtask(subtasks, DESIGN)?.key, "PROJ-5014");
  assert.equal(findQaSubtask(subtasks, EXECUTE)?.key, "PROJ-5015");
});

test("matches the convention case-insensitively — the titles are typed by hand", () => {
  const subtasks = [{ key: "PROJ-1", summary: "[qa] execute test cases for Something" }];
  assert.equal(findQaSubtask(subtasks, EXECUTE)?.key, "PROJ-1");
});

test("a story with only an implementation sub-task matches neither role", () => {
  const subtasks = [{ key: "PROJ-5013", summary: "[FE] Implement publishing of price changes" }];

  assert.equal(findQaSubtask(subtasks, DESIGN), undefined);
  assert.equal(findQaSubtask(subtasks, EXECUTE), undefined);
});

test("templates that cannot tell the two sub-tasks apart are rejected", () => {
  assert.equal(qaSubtaskPrefixConflict({ design: DESIGN, execute: EXECUTE }), null);
  assert.ok(qaSubtaskPrefixConflict({ design: "[QA] {summary}", execute: "[QA] {summary}" }));
  assert.ok(
    qaSubtaskPrefixConflict({ design: "[QA] Test {summary}", execute: "[QA] Test Cases {summary}" }),
    "one prefix starting with the other would match both roles",
  );
  assert.ok(qaSubtaskPrefixConflict({ design: "{summary}", execute: EXECUTE }), "no prefix, nothing to find");
});

/** The profile is the only place these titles live, so a typo in it must not pass silently. */
function profileWith(qaSubtasks: unknown): unknown {
  return {
    version: 1,
    key: "DEMO",
    name: "Demo",
    site: "https://example.atlassian.net",
    jira: { fields: { acceptanceCriteria: null, releaseNotes: null, mvpPriority: null, sprint: null } },
    qmetry: null,
    confluenceSpaces: [],
    qaSubtasks,
  };
}

test("a valid qaSubtasks block passes, and so does null or an absent one", () => {
  const valid = {
    issueType: "Sub-task",
    summaries: { design: DESIGN, execute: EXECUTE },
    inProgressStatus: "In Progress",
    doneStatus: "Done",
  };

  assert.deepEqual(validateProjectProfile(profileWith(valid), "DEMO"), []);
  assert.deepEqual(validateProjectProfile(profileWith(null), "DEMO"), []);

  const absent = profileWith(null) as Record<string, unknown>;
  delete absent["qaSubtasks"];
  assert.deepEqual(validateProjectProfile(absent, "DEMO"), []);
});

test("a template without {summary}, an unknown key and a bad status are all reported", () => {
  const problems = validateProjectProfile(
    profileWith({
      issueType: "Sub-task",
      summaries: { design: "[QA] Design Test Cases", execute: EXECUTE },
      inProgressStatus: "In Progress",
      doneStatus: "Done",
      assignee: "me",
    }),
    "DEMO",
  );

  assert.ok(problems.some((problem) => problem.includes("summaries.design")));
  assert.ok(problems.some((problem) => problem.includes("qaSubtasks.assignee")));
});

test("a null status is allowed — it means leave the status alone", () => {
  const problems = validateProjectProfile(
    profileWith({
      issueType: "Sub-task",
      summaries: { design: DESIGN, execute: EXECUTE },
      inProgressStatus: null,
      doneStatus: null,
    }),
    "DEMO",
  );

  assert.deepEqual(problems, []);
});

const CONVENTION = { design: DESIGN, execute: EXECUTE };

test("tells the design and the execute sub-task apart by their title", () => {
  assert.equal(qaSubtaskRole("[QA] Design Test Cases for Publish price changes", CONVENTION), "design");
  assert.equal(qaSubtaskRole("[QA] Execute Test Cases for Publish price changes", CONVENTION), "execute");
});

test("recognises a QA sub-task whatever the case of its title", () => {
  assert.equal(qaSubtaskRole("[QA] Design Test cases for Publish price changes", CONVENTION), "design");
});

test("gives no QA role to the story's other sub-tasks", () => {
  assert.equal(qaSubtaskRole("[FE] Implement changes on the frontend side", CONVENTION), null);
});

test("a story, task or bug can carry QA sub-tasks", () => {
  assert.equal(qaSubtaskRefusal({ key: "PROJ-1", issueType: "Story", issueTypeLevel: 0 }), null);
  assert.equal(qaSubtaskRefusal({ key: "PROJ-1", issueType: "Bug", issueTypeLevel: 0 }), null);
});

test("a sub-task is refused by its level, whatever its type is called", () => {
  assert.match(qaSubtaskRefusal({ key: "PROJ-2", issueType: "Subtask", issueTypeLevel: -1 }) ?? "", /itself a Subtask/);
  assert.match(qaSubtaskRefusal({ key: "PROJ-2", issueType: "QA Task", issueTypeLevel: -1 }) ?? "", /itself a QA Task/);
});

test("an epic is refused: QA sub-tasks belong on the stories under it", () => {
  assert.match(qaSubtaskRefusal({ key: "PROJ-3", issueType: "Epic", issueTypeLevel: 1 }) ?? "", /stories under it/);
  assert.match(qaSubtaskRefusal({ key: "PROJ-3", issueType: "Initiative", issueTypeLevel: 2 }) ?? "", /stories under it/);
});

test("without a level, a sub-task is still recognised by its name, and anything else passes", () => {
  assert.match(qaSubtaskRefusal({ key: "PROJ-4", issueType: "Sub-task", issueTypeLevel: null }) ?? "", /itself/);
  assert.match(qaSubtaskRefusal({ key: "PROJ-4", issueType: "Subtask", issueTypeLevel: null }) ?? "", /itself/);
  assert.equal(qaSubtaskRefusal({ key: "PROJ-4", issueType: "Epic", issueTypeLevel: null }), null);
});

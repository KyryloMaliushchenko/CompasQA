import test from "node:test";
import assert from "node:assert/strict";
import { groupMyQaStories } from "./myQaStories.js";
import type { JiraOpenSubtask } from "./skills/jira.js";

const CONVENTION = {
  design: "[QA] Design Test Cases for {summary}",
  execute: "[QA] Execute Test Cases for {summary}",
};

const story = (key: string) => ({ key, summary: `Story ${key}`, status: "In Progress", statusCategory: "indeterminate" });

const subtask = (key: string, summary: string, parent: string | null): JiraOpenSubtask => ({
  key,
  summary,
  status: "In Progress",
  statusCategory: "indeterminate",
  parent: parent ? story(parent) : null,
});

test("groups my QA sub-tasks under their story", () => {
  const stories = groupMyQaStories(
    [
      subtask("PROJ-2", "[QA] Design Test Cases for Story PROJ-1", "PROJ-1"),
      subtask("PROJ-3", "[QA] Execute Test Cases for Story PROJ-1", "PROJ-1"),
    ],
    CONVENTION,
  );
  assert.equal(stories.length, 1);
  assert.equal(stories[0]!.key, "PROJ-1");
  assert.deepEqual(
    stories[0]!.qaSubtasks.map((qa) => [qa.key, qa.role]),
    [
      ["PROJ-2", "design"],
      ["PROJ-3", "execute"],
    ],
  );
});

test("ignores sub-tasks that are not QA ones, such as [FE] / [BE]", () => {
  const stories = groupMyQaStories([subtask("PROJ-2", "[FE] Implement changes on the frontend side", "PROJ-1")], CONVENTION);
  assert.deepEqual(stories, []);
});

test("a sub-task without a parent is skipped, not invented a story", () => {
  const stories = groupMyQaStories([subtask("PROJ-2", "[QA] Design Test Cases for something", null)], CONVENTION);
  assert.deepEqual(stories, []);
});

test("design comes before execute within a story", () => {
  const stories = groupMyQaStories(
    [
      subtask("PROJ-3", "[QA] Execute Test Cases for Story PROJ-1", "PROJ-1"),
      subtask("PROJ-2", "[QA] Design Test Cases for Story PROJ-1", "PROJ-1"),
    ],
    CONVENTION,
  );
  assert.deepEqual(
    stories[0]!.qaSubtasks.map((qa) => qa.role),
    ["design", "execute"],
  );
});

test("stories keep the order Jira returned them in", () => {
  const stories = groupMyQaStories(
    [
      subtask("PROJ-12", "[QA] Design Test Cases for Story PROJ-11", "PROJ-11"),
      subtask("PROJ-2", "[QA] Design Test Cases for Story PROJ-1", "PROJ-1"),
      subtask("PROJ-13", "[QA] Execute Test Cases for Story PROJ-11", "PROJ-11"),
    ],
    CONVENTION,
  );
  assert.deepEqual(
    stories.map((item) => item.key),
    ["PROJ-11", "PROJ-1"],
  );
});

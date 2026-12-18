import test from "node:test";
import assert from "node:assert/strict";
import { displayBug, draftStatus, formatDraftStatus, validateBugReport, type BugInput } from "./bugDraft.js";

const complete: BugInput = {
  projectKey: "PROJ",
  summary: "Publish stays disabled on a product page after saving changes",
  environment: "staging, 2026-10-29, Chrome 131, Admin",
  steps: ["Open Product Page id 4f21", "Change the title and press Save"],
  expected: "Publish becomes enabled once there are unpublished changes (AC-12 of PROJ-5008)",
  actual: "Publish stays disabled; GET /products/4f21 returns canPublish: true",
};

test("a complete report has nothing blocking it", () => {
  assert.deepEqual(validateBugReport(complete), []);
  assert.deepEqual(draftStatus(complete).blocking, []);
});

test("a thin observation still renders as a whole report, with its holes visible", () => {
  const thin = { projectKey: "PROJ", actual: "the Publish button is disabled on a product page" } as BugInput;
  const shown = displayBug(thin);

  assert.equal(shown.actual, thin.actual, "what the reporter did say is kept");
  assert.match(shown.summary, /^\[NEEDED: /);
  assert.match(shown.environment, /^\[NEEDED: /);
  assert.match(shown.expected, /^\[NEEDED: /);
  assert.equal(shown.steps.length, 1);
  assert.match(shown.steps[0]!, /^\[NEEDED: /);

  // Four holes, and each one names what it wants rather than just being empty.
  const status = draftStatus(shown);
  assert.deepEqual(
    status.blocking.map((hole) => hole.field).sort(),
    ["environment", "expected", "steps[1]", "summary"],
  );
  assert.ok(status.blocking.every((hole) => hole.note.length > 0));
});

test("a marker is found inside a sentence, not only as the whole value", () => {
  const bug: BugInput = {
    ...complete,
    steps: ["Open Product Page [NEEDED: which page id?]", "Press Save"],
  };

  assert.deepEqual(draftStatus(bug).blocking, [
    {
      field: "steps[1]",
      kind: "NEEDED",
      note: "which page id?",
      value: "Open Product Page [NEEDED: which page id?]",
    },
  ]);
  assert.match(validateBugReport(bug).join("\n"), /steps\[1\] still asks: which page id\?/);
});

test("assumptions and unverified facts are reported but do not block filing", () => {
  const bug: BugInput = {
    ...complete,
    environment: "staging, Chrome 131 [ASSUMED: from .env, confirm]",
    isolation: ["another browser [UNVERIFIED]"],
  };

  const status = draftStatus(bug);
  assert.deepEqual(status.blocking, []);
  assert.deepEqual(status.assumed, [
    { field: "environment", kind: "ASSUMED", note: "from .env, confirm", value: bug.environment },
  ]);
  // A bare [UNVERIFIED] carries no note, so the hole keeps the sentence it sits in to report with.
  assert.deepEqual(status.unverified, [
    { field: "isolation[1]", kind: "UNVERIFIED", note: "", value: "another browser [UNVERIFIED]" },
  ]);
  assert.ok(formatDraftStatus(status).includes("isolation[1]: another browser [UNVERIFIED]"));
  assert.deepEqual(validateBugReport(bug), [], "an approved assumption is filed as it reads");
});

test("a question left in an optional field blocks filing too", () => {
  const bug: BugInput = { ...complete, reproducibility: "[NEEDED: how many of how many attempts?]" };
  assert.match(validateBugReport(bug).join("\n"), /reproducibility still asks: how many of how many attempts\?/);
});

test("the status block says what blocks the draft and what it assumed", () => {
  const text = formatDraftStatus(
    draftStatus({
      ...complete,
      expected: "[NEEDED: where does this expectation come from?]",
      severity: "Medium [ASSUMED: workaround exists]",
    }),
  );

  assert.match(text, /BLOCKS FILING — 1 unanswered/);
  assert.match(text, /expected: where does this expectation come from\?/);
  assert.match(text, /Assumed, correct if wrong — 1/);
  assert.match(text, /do not delete a marker/i);
});

test("a draft with every answer in says so", () => {
  assert.match(formatDraftStatus(draftStatus(complete)), /Nothing unanswered/);
});

test("a hand-written question is not replaced by the canned one", () => {
  const bug = {
    projectKey: "PROJ",
    actual: "Publish is disabled",
    expected: "[NEEDED: a ticket's AC, or did it work before?]",
  } as BugInput;

  assert.equal(displayBug(bug).expected, bug.expected);
  assert.deepEqual(
    draftStatus(displayBug(bug)).blocking.map((hole) => hole.note),
    ["what fails, where, under what condition", "which environment, build or date, browser/client, user role", "a ticket's AC, or did it work before?", "the steps that trigger it, with the specific data used"],
  );
});

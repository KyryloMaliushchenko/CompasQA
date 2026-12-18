import { strict as assert } from "node:assert";
import test from "node:test";
import { normaliseRequirementText, requirementChangesSince, type ChangelogHistory } from "./requirementChanges.js";

const FIELDS = { summary: "summary", description: "description", acceptanceCriteria: "customfield_10100" };

const edit = (created: string, fieldId: string, from: string, to: string, author = "Maryna"): ChangelogHistory => ({
  created,
  author,
  items: [{ fieldId, from, to }],
});

test("colour markup and trailing spaces are not a change of words", () => {
  assert.equal(normaliseRequirementText("{color:#ff991f}*Case 1*{color}  \r\nGiven a template"), "*Case 1*\nGiven a template");
});

test("the net change spans every edit after the moment, whatever came in between", () => {
  const changes = requirementChangesSince(
    [
      edit("2026-05-01T10:00:00.000-0400", "customfield_10100", "", "AC1: old"),
      edit("2026-05-06T10:00:00.000-0400", "customfield_10100", "AC1: old", "AC1: middle"),
      edit("2026-05-07T10:00:00.000-0400", "customfield_10100", "AC1: middle", "AC1: new", "Robert"),
    ],
    FIELDS,
    "2026-05-05T00:00:00.000Z",
  );
  assert.equal(changes.length, 1);
  assert.equal(changes[0]!.field, "acceptanceCriteria");
  assert.equal(changes[0]!.edits, 2);
  assert.equal(changes[0]!.before, "AC1: old");
  assert.equal(changes[0]!.after, "AC1: new");
  assert.equal(changes[0]!.lastEditedBy, "Robert");
  assert.equal(changes[0]!.formattingOnly, false);
});

test("a field recoloured and nothing else is reported as formatting only", () => {
  const [change] = requirementChangesSince(
    [edit("2026-05-07T10:00:00.000-0400", "description", "Summary text", "{color:#bf2600}Summary text{color}")],
    FIELDS,
    "2026-05-05T00:00:00.000Z",
  );
  assert.equal(change!.formattingOnly, true);
});

test("edits before the moment, and fields nobody touched, are absent", () => {
  const changes = requirementChangesSince(
    [
      edit("2026-05-01T10:00:00.000-0400", "summary", "a", "b"),
      { created: "2026-05-08T10:00:00.000-0400", author: null, items: [{ fieldId: "status", from: "To Do", to: "Done" }] },
    ],
    FIELDS,
    "2026-05-05T00:00:00.000Z",
  );
  assert.deepEqual(changes, []);
});

test("a project without an AC field only reports summary and description", () => {
  const changes = requirementChangesSince(
    [edit("2026-05-07T10:00:00.000-0400", "customfield_10100", "a", "b")],
    { ...FIELDS, acceptanceCriteria: null },
    null,
  );
  assert.deepEqual(changes, []);
});

test("histories are read in time order even when Jira returns them otherwise", () => {
  const [change] = requirementChangesSince(
    [
      edit("2026-05-09T10:00:00.000-0400", "summary", "two", "three"),
      edit("2026-05-08T10:00:00.000-0400", "summary", "one", "two"),
    ],
    FIELDS,
    null,
  );
  assert.equal(change!.before, "one");
  assert.equal(change!.after, "three");
});

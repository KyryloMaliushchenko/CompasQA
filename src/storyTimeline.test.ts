import { strict as assert } from "node:assert";
import test from "node:test";
import { storyTimeline, type TimelineInput } from "./storyTimeline.js";

const FIELDS = { summary: "summary", description: "description", acceptanceCriteria: "customfield_10100", sprint: "customfield_10020" };

const base = (over: Partial<TimelineInput> = {}): TimelineInput => ({
  created: "2026-05-01T09:00:00.000-0400",
  creator: "Maryna",
  histories: [],
  comments: [],
  fieldIds: FIELDS,
  ...over,
});

const change = (created: string, fieldId: string, from: string | null, to: string | null, author = "Maryna") => ({
  created,
  author,
  items: [{ fieldId, from, to }],
});

test("the story starts with its creation and lists newest first", () => {
  const events = storyTimeline(
    base({
      histories: [change("2026-05-03T09:00:00.000-0400", "status", "Submitted", "Ready for QA")],
      comments: [{ created: "2026-05-04T09:00:00.000-0400", author: "Ana", text: "Question  about\nAC2" }],
    }),
  );
  assert.deepEqual(
    events.map((event) => event.kind),
    ["comment", "status", "created"],
  );
  assert.equal(events[0]!.kind === "comment" && events[0]!.text, "Question about AC2");
  assert.deepEqual(events[1], { at: "2026-05-03T09:00:00.000-0400", by: "Maryna", kind: "status", from: "Submitted", to: "Ready for QA" });
});

test("edits of one field by one person within an hour are one sitting", () => {
  const events = storyTimeline(
    base({
      histories: [
        change("2026-05-06T10:00:00.000-0400", "description", "a", "b"),
        change("2026-05-06T10:20:00.000-0400", "description", "b", "c"),
        change("2026-05-06T10:50:00.000-0400", "description", "c", "d"),
        change("2026-05-06T13:00:00.000-0400", "description", "d", "e"),
        change("2026-05-06T13:05:00.000-0400", "description", "e", "f", "Robert"),
      ],
    }),
  );
  const edits = events.filter((event) => event.kind === "edited");
  assert.deepEqual(
    edits.map((event) => event.kind === "edited" && [event.by, event.edits, event.at]),
    [
      ["Robert", 1, "2026-05-06T13:05:00.000-0400"],
      ["Maryna", 1, "2026-05-06T13:00:00.000-0400"],
      ["Maryna", 3, "2026-05-06T10:50:00.000-0400"],
    ],
  );
});

test("assignee, fix version and sprint are kept; fields a tester does not read are not", () => {
  const events = storyTimeline(
    base({
      histories: [
        change("2026-05-02T09:00:00.000-0400", "assignee", null, "Ana"),
        change("2026-05-02T09:01:00.000-0400", "fixVersions", null, "Shop 2.0"),
        change("2026-05-02T09:02:00.000-0400", "customfield_10020", null, "Sprint 42"),
        change("2026-05-02T09:03:00.000-0400", "labels", null, "frontend"),
        change("2026-05-02T09:04:00.000-0400", "customfield_10100", "", "AC1 — …"),
      ],
    }),
  );
  assert.deepEqual(
    events.map((event) => (event.kind === "planned" || event.kind === "edited" ? `${event.kind}:${event.field}` : event.kind)),
    ["edited:acceptanceCriteria", "planned:sprint", "planned:fixVersion", "assignee", "created"],
  );
});

test("a sprint change says which sprint moved, not the whole list Jira logs", () => {
  const events = storyTimeline(
    base({
      histories: [
        change("2026-07-29T07:14:00.000-0400", "customfield_10020", "Sprint 23", "Sprint 23, Sprint 24"),
        change("2026-08-04T06:12:00.000-0400", "customfield_10020", "Sprint 23, Sprint 24", "Sprint 23, Sprint 27"),
        change("2026-08-05T06:12:00.000-0400", "fixVersions", "Shop 2.0", null),
      ],
    }),
  );
  const planned = events.filter((event) => event.kind === "planned").map((event) => event.kind === "planned" && [event.field, event.added, event.removed]);
  assert.deepEqual(planned, [
    ["fixVersion", [], ["Shop 2.0"]],
    ["sprint", ["Sprint 27"], ["Sprint 24"]],
    ["sprint", ["Sprint 24"], []],
  ]);
});

test("a long comment is cut to an excerpt", () => {
  const [event] = storyTimeline(base({ comments: [{ created: "2026-05-04T09:00:00.000-0400", author: null, text: "x".repeat(400) }] }));
  assert.equal(event!.kind === "comment" && event!.text.length, 181);
});

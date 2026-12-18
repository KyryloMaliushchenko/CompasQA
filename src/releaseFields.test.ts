import assert from "node:assert/strict";
import { test } from "node:test";
import {
  describeReleaseFields,
  hasReleaseFields,
  mergeReleaseFields,
  missingReleaseFields,
  parseFixVersions,
  parseQMetryReleaseFields,
  pickSprint,
  releaseFieldsNotApplied,
  releaseFieldsToQMetry,
  type ReleaseFields,
} from "./releaseFields.js";

const fields = (partial: Partial<ReleaseFields>): ReleaseFields => ({
  fixVersions: [],
  sprint: null,
  ...partial,
});

test("parseFixVersions turns Jira's string ids into the numbers QMetry wants", () => {
  const parsed = parseFixVersions([
    { id: "20106", name: "Shop 2.1.0", released: false },
    { id: "21418", name: "Shop 2.2.0" },
  ]);
  assert.deepEqual(parsed, [
    { id: 20106, name: "Shop 2.1.0" },
    { id: 21418, name: "Shop 2.2.0" },
  ]);
});

test("parseFixVersions reads an absent or empty field as nothing to carry over", () => {
  assert.deepEqual(parseFixVersions(undefined), []);
  assert.deepEqual(parseFixVersions(null), []);
  assert.deepEqual(parseFixVersions([]), []);
});

test("parseFixVersions drops an entry without a usable id rather than inventing one", () => {
  const parsed = parseFixVersions([{ name: "Shop 2.1.0" }, { id: "not-a-number" }, { id: "20106" }]);
  assert.deepEqual(parsed, [{ id: 20106, name: "20106" }]);
});

test("pickSprint takes the active sprint, not the first one the story sat in", () => {
  const sprint = pickSprint([
    { id: 9146, name: "Shop Sprint 30", state: "closed" },
    { id: 9155, name: "Shop Sprint 31", state: "active" },
  ]);
  assert.deepEqual(sprint, { id: 9155, name: "Shop Sprint 31" });
});

test("pickSprint falls back to the last sprint when none is active", () => {
  // A story finished inside the sprint: by the time the cases are created it is closed.
  const sprint = pickSprint([
    { id: 9146, name: "Shop Sprint 30", state: "closed" },
    { id: 9155, name: "Shop Sprint 31", state: "closed" },
  ]);
  assert.deepEqual(sprint, { id: 9155, name: "Shop Sprint 31" });
});

test("pickSprint prefers the active sprint even when a future one was added after it", () => {
  const sprint = pickSprint([
    { id: 9155, name: "Shop Sprint 31", state: "active" },
    { id: 9160, name: "Shop Sprint 32", state: "future" },
  ]);
  assert.deepEqual(sprint, { id: 9155, name: "Shop Sprint 31" });
});

test("pickSprint reads an unset Sprint field as no sprint", () => {
  assert.equal(pickSprint(null), null);
  assert.equal(pickSprint(undefined), null);
  assert.equal(pickSprint([]), null);
});

test("mergeReleaseFields unions fix versions across linked tickets without repeating one", () => {
  const merged = mergeReleaseFields([
    { ticket: "PROJ-5017", fields: fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] }) },
    {
      ticket: "PROJ-5018",
      fields: fields({
        fixVersions: [
          { id: 20106, name: "Shop 2.1.0" },
          { id: 21418, name: "Shop 2.2.0" },
        ],
      }),
    },
  ]);
  assert.deepEqual(merged.fields.fixVersions, [
    { id: 20106, name: "Shop 2.1.0" },
    { id: 21418, name: "Shop 2.2.0" },
  ]);
  assert.deepEqual(merged.notes, []);
});

test("mergeReleaseFields keeps the sprint when the linked tickets agree", () => {
  const sprint = { id: 9146, name: "Shop Sprint 30" };
  const merged = mergeReleaseFields([
    { ticket: "PROJ-5017", fields: fields({ sprint }) },
    { ticket: "PROJ-5018", fields: fields({ sprint }) },
  ]);
  assert.deepEqual(merged.fields.sprint, sprint);
  assert.deepEqual(merged.notes, []);
});

test("mergeReleaseFields leaves the sprint unset — and says so — when the tickets disagree", () => {
  // QMetry holds one sprint id. Picking either ticket's would be a guess presented as a fact.
  const merged = mergeReleaseFields([
    { ticket: "PROJ-5017", fields: fields({ sprint: { id: 9146, name: "Shop Sprint 30" } }) },
    { ticket: "PROJ-5018", fields: fields({ sprint: { id: 9155, name: "Shop Sprint 31" } }) },
  ]);
  assert.equal(merged.fields.sprint, null);
  assert.equal(merged.notes.length, 1);
  assert.match(merged.notes[0]!, /different sprints/);
  assert.match(merged.notes[0]!, /Shop Sprint 30 \(PROJ-5017\)/);
  assert.match(merged.notes[0]!, /Shop Sprint 31 \(PROJ-5018\)/);
});

test("mergeReleaseFields takes the one ticket that has a sprint when the other has none", () => {
  const merged = mergeReleaseFields([
    { ticket: "PROJ-5017", fields: fields({ sprint: { id: 9146, name: "Shop Sprint 30" } }) },
    { ticket: "PROJ-5018", fields: fields({}) },
  ]);
  assert.deepEqual(merged.fields.sprint, { id: 9146, name: "Shop Sprint 30" });
  assert.deepEqual(merged.notes, []);
});

test("releaseFieldsToQMetry sends only ids", () => {
  const body = releaseFieldsToQMetry(
    fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }], sprint: { id: 9146, name: "Shop Sprint 30" } }),
  );
  assert.deepEqual(body, { fixVersions: [20106], sprint: 9146 });
});

test("releaseFieldsToQMetry omits an empty field instead of clearing it", () => {
  // Sending [] or null would wipe a value a human set in QMetry; absent leaves it alone.
  assert.deepEqual(releaseFieldsToQMetry(fields({})), {});
  assert.deepEqual(
    releaseFieldsToQMetry(fields({ sprint: { id: 9146, name: "Shop Sprint 30" } })),
    { sprint: 9146 },
  );
  assert.deepEqual(
    releaseFieldsToQMetry(fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] })),
    { fixVersions: [20106] },
  );
});

test("hasReleaseFields is false only when the ticket carries neither", () => {
  assert.equal(hasReleaseFields(fields({})), false);
  assert.equal(hasReleaseFields(fields({ sprint: { id: 9146, name: "Shop Sprint 30" } })), true);
  assert.equal(hasReleaseFields(fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] })), true);
});

test("missingReleaseFields names what the ticket does not carry", () => {
  assert.deepEqual(missingReleaseFields(fields({})), [
    "no fix version on the ticket",
    "no sprint on the ticket",
  ]);
  assert.deepEqual(
    missingReleaseFields(fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] })),
    ["no sprint on the ticket"],
  );
  assert.deepEqual(
    missingReleaseFields(
      fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }], sprint: { id: 9146, name: "Shop Sprint 30" } }),
    ),
    [],
  );
});

test("describeReleaseFields marks an empty field rather than printing a blank", () => {
  assert.equal(describeReleaseFields(fields({})), "fix version: — | sprint: —");
  assert.equal(
    describeReleaseFields(
      fields({
        fixVersions: [
          { id: 20106, name: "Shop 2.1.0" },
          { id: 21418, name: "Shop 2.2.0" },
        ],
        sprint: { id: 9146, name: "Shop Sprint 30" },
      }),
    ),
    "fix version: Shop 2.1.0, Shop 2.2.0 | sprint: Shop Sprint 30",
  );
});

test("parseQMetryReleaseFields reads the shape QMetry returns", () => {
  const parsed = parseQMetryReleaseFields({
    key: "PROJ-TC-5005",
    fixVersions: [{ name: "Shop 2.1.0", id: 20106 }],
    sprint: { id: 9146, name: "Shop Sprint 30" },
  });
  assert.deepEqual(parsed, {
    fixVersions: [{ id: 20106, name: "Shop 2.1.0" }],
    sprint: { id: 9146, name: "Shop Sprint 30" },
  });
});

test("parseQMetryReleaseFields reads an unset field as empty, not as a failure", () => {
  // This is what every PROJ cycle answers today: the keys are present and null.
  assert.deepEqual(parseQMetryReleaseFields({ key: "PROJ-TR-501", fixVersions: null, sprint: null }), {
    fixVersions: [],
    sprint: null,
  });
  assert.deepEqual(parseQMetryReleaseFields({}), { fixVersions: [], sprint: null });
  assert.deepEqual(parseQMetryReleaseFields(null), { fixVersions: [], sprint: null });
});

test("parseQMetryReleaseFields handles the sprint shapes the spec does not document", () => {
  assert.deepEqual(parseQMetryReleaseFields({ sprint: { id: 9146, sprintName: "Shop Sprint 30" } }).sprint, {
    id: 9146,
    name: "Shop Sprint 30",
  });
  assert.deepEqual(parseQMetryReleaseFields({ sprint: 9146 }).sprint, { id: 9146, name: "9146" });
});

test("releaseFieldsNotApplied is empty when everything was stored", () => {
  const wanted = fields({
    fixVersions: [{ id: 20106, name: "Shop 2.1.0" }],
    sprint: { id: 9146, name: "Shop Sprint 30" },
  });
  assert.deepEqual(releaseFieldsNotApplied(wanted, wanted), []);
});

test("releaseFieldsNotApplied catches a field QMetry silently dropped", () => {
  // The whole point of the read-back: the create answered 2xx either way.
  const wanted = fields({
    fixVersions: [{ id: 20106, name: "Shop 2.1.0" }],
    sprint: { id: 9146, name: "Shop Sprint 30" },
  });
  assert.deepEqual(releaseFieldsNotApplied(wanted, fields({})), [
    "fix version Shop 2.1.0",
    "sprint Shop Sprint 30",
  ]);
  assert.deepEqual(
    releaseFieldsNotApplied(wanted, fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] })),
    ["sprint Shop Sprint 30"],
  );
});

test("releaseFieldsNotApplied ignores extra values QMetry already had", () => {
  // A human may have added another fix version; that is not this run's business.
  const wanted = fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }] });
  const actual = fields({
    fixVersions: [
      { id: 20106, name: "Shop 2.1.0" },
      { id: 21418, name: "Shop 2.2.0" },
    ],
    sprint: { id: 9146, name: "Shop Sprint 30" },
  });
  assert.deepEqual(releaseFieldsNotApplied(wanted, actual), []);
});

test("missingReleaseFields points at the profile, not the ticket, when the Sprint field is unconfigured", () => {
  // Saying the ticket has no sprint would send the reader to look at the ticket, where the sprint
  // may well be sitting — the project profile is what does not know the field's id.
  const [, sprintProblem] = missingReleaseFields(fields({}), { sprintFieldConfigured: false });
  assert.match(sprintProblem!, /no Sprint field in the project profile/);

  // Configured but empty on the ticket stays the plain message.
  assert.deepEqual(missingReleaseFields(fields({}), { sprintFieldConfigured: true }), [
    "no fix version on the ticket",
    "no sprint on the ticket",
  ]);
});

test("missingReleaseFields reports the unconfigured sprint even when the ticket has one", () => {
  // The value was read from a field the profile does not have, so it cannot have come from there.
  const problems = missingReleaseFields(
    fields({ fixVersions: [{ id: 20106, name: "Shop 2.1.0" }], sprint: { id: 9146, name: "S30" } }),
    { sprintFieldConfigured: false },
  );
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /no Sprint field in the project profile/);
});

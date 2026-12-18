import test from "node:test";
import assert from "node:assert/strict";
import { countChecklistItems, extractRunChecklist } from "./checklist.js";

const report = `## Contradictions & Open Questions

- **Status vocabulary** — the description says "archived", AC2 says "outdated"

## Run Checklist — checks that are not test cases

**Before the run**

- Confirm the Product Page build on staging contains the deletion endpoint — every case
  below goes through DELETE /productPages/{id}/sections/{sectionId} (shop)
- Seed a product whose variant has an older price — AC3's "price pending" record cannot be
  produced on a freshly created product

**Around the change**

- Check the audit log recorded the deletions — no case asserts it, the UI never shows it

**Worth poking**

- Delete two sections of one product page in quick succession — the change counter is
  computed per section and the AC never says what concurrent deletions do

## Recommendations for BA / PM

- Ask the BA which vocabulary wins
`;

test("the checklist is read group by group, wrapped items joined", () => {
  const groups = extractRunChecklist(report);

  assert.deepEqual(
    groups.map((group) => group.title),
    ["Before the run", "Around the change", "Worth poking"],
  );
  assert.equal(countChecklistItems(groups), 4);
  assert.equal(
    groups[0]!.items[0],
    "Confirm the Product Page build on staging contains the deletion endpoint — every case below goes through DELETE /productPages/{id}/sections/{sectionId} (shop)",
  );
  // The section ends at the next `## ` heading, so the BA recommendation is not an item.
  assert.equal(groups[2]!.items.length, 1);
});

test("an empty checklist is not an error, and neither is a report without one", () => {
  const empty = "## Run Checklist — checks that are not test cases\n\nNothing beyond the test cases below.\n";
  assert.deepEqual(extractRunChecklist(empty), []);
  assert.deepEqual(extractRunChecklist("## Functional Requirements\n\n- A thing\n"), []);
  assert.equal(countChecklistItems([]), 0);
});

test("items written without a group, or with checkboxes, are still read", () => {
  const groups = extractRunChecklist("## Run Checklist\n\n- [ ] Turn the flag on — AC1\n* [x] Seed data — AC2\n");

  assert.deepEqual(groups, [{ title: "", items: ["Turn the flag on — AC1", "Seed data — AC2"] }]);
});

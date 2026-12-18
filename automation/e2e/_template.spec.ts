import { expect, test } from "@playwright/test";

/**
 * A starting point for a new test. Copy it, do not import it — files starting with `_` never run.
 *
 * The `case` annotation is the only link between a test and a QMetry test case: the console and
 * `automation:set mark-automated` read it from the code (`playwright test --list`), never guess it
 * from a title. Name every case the test checks; anything that is not a case key is ignored.
 */
test.skip(
  "example — copy this file, do not extend it",
  { annotation: { type: "case", description: "PROJ-TC-123" } },
  async ({ page, request }) => {
    // 1. Skip honestly when the feature is switched off on this environment, rather than failing
    //    where it was never supposed to work: test.skip(condition, "why").

    // 2. Prepare data through the API. Reaching the thing under test by clicking is how a suite
    //    becomes too slow to run and too fragile to trust.
    const home = await request.get("/");
    expect(home.ok()).toBe(true);

    // 3. Click only what is actually being verified.
    await page.goto("/");

    // 4. Assert after a reload wherever the test is about something being saved. "The element
    //    appeared" and "the change was persisted" are different claims, and only the second one is
    //    usually what the ticket promised.
    await page.reload();
    await expect(page.locator("body")).toBeVisible();
  },
);

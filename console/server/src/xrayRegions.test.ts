import test from "node:test";
import assert from "node:assert/strict";
import { XRAY_REGIONS as AGENT } from "../../../src/testManagement/xrayMapping.ts";
import { XRAY_REGIONS as PAGE } from "../../web/src/xrayRegions.ts";

// The page offers a region by name and the agent turns the name into a host: a region the page
// names that the agent lacks would be refused, and a host the page shows that is not the one used
// would tell the person something untrue about where their key goes.
test("the setup page offers exactly the agent's Xray regions, each with the host it is", () => {
  assert.deepEqual(Object.keys(PAGE).sort(), Object.keys(AGENT).sort());
  for (const [name, host] of Object.entries(AGENT)) {
    assert.ok(PAGE[name as keyof typeof PAGE].includes(`(${new URL(host).host})`), name);
  }
});

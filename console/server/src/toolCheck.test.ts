import test from "node:test";
import assert from "node:assert/strict";
import { checkTool, SetupInputError } from "./onboarding.ts";

// Refused before anything runs: the check is started with an argument list, and what goes in it is
// a project key and, at most, one story of that project — never a flag such as --shapes, which
// would write a file at a path the request chose.
test("a check is asked for a project key, and only for a story of that project", async () => {
  await assert.rejects(checkTool({ project: "not a key" }), SetupInputError);
  await assert.rejects(checkTool({ project: "SHOP", story: "OTHER-1" }), /OTHER-1 is not a story of SHOP/);
  await assert.rejects(checkTool({ project: "SHOP", story: "SHOP-1 --shapes out.json" }), SetupInputError);
  await assert.rejects(checkTool({ project: "SHOP", story: "SHOPPING-1" }), /not a story of SHOP/);
});

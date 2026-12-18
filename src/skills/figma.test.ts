import test from "node:test";
import assert from "node:assert/strict";
import { parseFigmaUrl } from "./figma.js";

test("design links: the dash in node-id becomes the API's colon", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123/Shop?node-id=1203-4567&t=x"), {
    fileKey: "AbC123",
    nodeId: "1203:4567",
  });
});

test("older links with an encoded colon, and /file/ links", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/file/AbC123/Shop?node-id=12%3A34"), { fileKey: "AbC123", nodeId: "12:34" });
});

test("prototype and FigJam links point at a file too", () => {
  assert.equal(parseFigmaUrl("https://www.figma.com/proto/Pro7/Flow?node-id=1-2").fileKey, "Pro7");
  assert.equal(parseFigmaUrl("https://www.figma.com/board/Brd9/Map?node-id=3-4").fileKey, "Brd9");
});

test("a branch link renders from the branch", () => {
  assert.equal(parseFigmaUrl("https://www.figma.com/design/Main1/branch/Br2/Shop?node-id=5-6").fileKey, "Br2");
});

test("a link without a node is rejected with a clear message", () => {
  assert.throws(() => parseFigmaUrl("https://www.figma.com/design/AbC123/Shop"), /node-id/);
});

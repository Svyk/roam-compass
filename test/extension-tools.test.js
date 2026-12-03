import assert from "node:assert/strict";
import test from "node:test";

import {
  createCompassExtensionTools,
  EXTENSION_TOOLS_KEY,
  installCompassExtensionTools,
} from "../src/extension-tools.js";

test("Compass extension tool resolves uid or page_title and returns neighborhood", () => {
  const api = {
    neighborhood: (uid) => (
      uid === "pg-1"
        ? { center: { uid: "pg-1", title: "Alpha" }, north: [], south: [] }
        : { center: { uid, title: uid }, nodes: [], missing: true }
    ),
  };
  const roam = {
    data: {
      q: (_query, title) => (title === "Alpha" ? "pg-1" : null),
    },
  };
  const reg = createCompassExtensionTools({ api, roam });
  const tool = reg.tools[0];
  assert.equal(tool.name, "compass_get_neighborhood");
  assert.equal(tool.readOnly, true);

  assert.equal(tool.execute({ uid: "pg-1" }).ok, true);
  assert.equal(tool.execute({ uid: "does-not-exist" }).ok, false);
  assert.equal(tool.execute({ page_title: "Alpha" }).uid, "pg-1");
  assert.equal(tool.execute({ page_title: "Missing" }).ok, false);
  assert.equal(tool.execute({}).ok, false);

  const win = {};
  const remove = installCompassExtensionTools(win, reg);
  assert.equal(win.RoamExtensionTools[EXTENSION_TOOLS_KEY], reg);
  remove();
  assert.equal(win.RoamExtensionTools[EXTENSION_TOOLS_KEY], undefined);
});

test("Compass extension tools carry Tool Hub description, guide, keywords and examples", () => {
  const reg = createCompassExtensionTools({ api: {}, roam: {} });
  assert.ok(reg.description.length > 0 && reg.description.length <= 220);
  assert.ok(reg.guide.length > 0 && reg.guide.length <= 900, `guide is ${reg.guide.length} chars`);
  assert.match(reg.guide, /compass_get_neighborhood/);
  assert.match(reg.guide, /read-only/);
  for (const list of [reg.keywords, reg.examples]) {
    assert.ok(Array.isArray(list) && list.length > 0);
    assert.equal(new Set(list).size, list.length, "no duplicates");
  }
  assert.ok(reg.keywords.length <= 24);
  for (const keyword of reg.keywords) assert.ok(keyword === keyword.toLowerCase() && keyword.length <= 48, keyword);
  for (const word of ["compass", "neighborhood", "neighbors", "connected", "related", "graph", "links"]) {
    assert.ok(reg.keywords.includes(word), word);
  }
  assert.ok(reg.examples.length <= 12);
  for (const example of reg.examples) assert.ok(example.length <= 120, example);
  assert.ok(reg.examples.includes("show me the neighbors of this page"));
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createLifecycle } from "../src/lifecycle.js";
import { CROSS_PULL } from "../src/model/batch7.js";
import { CHILD_PRESENCE_PULL, createHost, DRAWING_ON_PAGE_PULL } from "../src/host.js";
import { DEFAULTS, readCompassSettings } from "../src/settings.js";

function install(data) {
  globalThis.roamAlphaAPI = {
    graph: { name: "test" },
    util: { generateUID: () => "gen-uid" },
    data,
  };
}

test("childCounts fills missing uids with 0 using pull_many and :limit 1", () => {
  const seen = [];
  install({
    pull_many: (pattern, refs) => {
      seen.push([pattern, refs]);
      return [
        { ":block/uid": "a", ":block/children": [{ ":block/uid": "c1" }] },
        null,
      ];
    },
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    assert.deepEqual(host.childCounts(["a", "b"]), { a: 1, b: 0 });
    assert.equal(seen.length, 1);
    assert.equal(seen[0][0], CHILD_PRESENCE_PULL);
    assert.match(seen[0][0], /\(:block\/children :limit 1\)/);
    assert.deepEqual(seen[0][1], [[":block/uid", "a"], [":block/uid", "b"]]);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("childCounts returns {} when pull_many throws", () => {
  install({
    pull_many: () => { throw new Error("boom"); },
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    assert.deepEqual(host.childCounts(["a"]), {});
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("crossRows pulls CROSS_PULL over lookup refs and returns direct-child reference pairs", () => {
  const seen = [];
  install({
    pull_many: (pattern, refs) => {
      seen.push([pattern, refs]);
      return [
        {
          ":block/uid": "a",
          ":block/children": [
            { ":block/refs": [{ ":block/uid": "b" }] },
          ],
        },
        { ":block/uid": "b" },
      ];
    },
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    assert.deepEqual(host.crossRows(["a", "b"]), [["a", "b"]]);
    assert.equal(seen.length, 1);
    assert.equal(seen[0][0], CROSS_PULL);
    assert.deepEqual(seen[0][1], [[":block/uid", "a"], [":block/uid", "b"]]);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("findDrawingBlock skips a region and returns the drawing via pull", () => {
  let qCalls = 0;
  install({
    q: () => {
      qCalls += 1;
      return [];
    },
    pull: (pattern, ref) => {
      assert.equal(pattern, DRAWING_ON_PAGE_PULL);
      assert.deepEqual(ref, [":node/title", "Drawings/T"]);
      return {
        ":block/children": [
          { ":block/uid": "region-1", ":block/string": "{{[[plexus-region]] frame", ":block/order": 0 },
          { ":block/uid": "draw-1", ":block/string": "{{[[excalidraw]]}}", ":block/order": 1 },
        ],
      };
    },
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    assert.equal(host.findDrawingBlock("T"), "draw-1");
    assert.equal(qCalls, 0);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("findDrawingBlock returns null for a normal block", () => {
  install({
    pull: () => ({
      ":block/children": [
        { ":block/uid": "note-1", ":block/string": "just a note", ":block/order": 0 },
      ],
    }),
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    assert.equal(host.findDrawingBlock("T"), null);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("writeAttribute creates Child:: on the center", async () => {
  const calls = [];
  const children = [];
  install({
    pull: () => ({ ":block/uid": "center", ":node/title": "Center", ":block/children": children }),
    q: () => [],
    block: {
      create: async (args) => {
        calls.push(args);
        children.push({
          ":block/uid": "created-1",
          ":block/string": args.block.string,
          ":block/order": children.length,
          ":block/refs": [{ ":block/uid": "p-draw", ":node/title": "Drawings/T" }],
        });
      },
      update: async () => { throw new Error("no update"); },
    },
  });
  const lifecycle = createLifecycle();
  const host = createHost({ lifecycle });
  try {
    const result = await host.writeAttribute({ centerUid: "center", attribute: "Child", title: "Drawings/T" });
    assert.deepEqual(result, { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].location["parent-uid"], "center");
    assert.equal(calls[0].location.order, "last");
    assert.equal(calls[0].block.string, "Child:: [[Drawings/T]]");
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("writeAttribute appends a ref onto the existing attribute", async () => {
  const calls = [];
  const attr = {
    ":block/uid": "attr",
    ":block/string": "Parent:: [[Other]]",
    ":block/order": 0,
    ":block/refs": [{ ":block/uid": "p-other", ":node/title": "Other" }],
  };
  install({
    pull: (_pattern, ref) => {
      if (ref.includes('"attr"')) return attr;
      return { ":block/uid": "center", ":node/title": "Center", ":block/children": [attr] };
    },
    block: {
      update: async (args) => {
        calls.push(args);
        attr[":block/string"] = args.block.string;
        attr[":block/refs"].push({ ":block/uid": "p-up", ":node/title": "Up" });
      },
      create: async () => { throw new Error("no create"); },
    },
  });
  const lifecycle = createLifecycle();
  const host = createHost({ lifecycle });
  try {
    const result = await host.writeAttribute({ centerUid: "center", attribute: "Parent", title: "Up" });
    assert.equal(result.ok, true);
    assert.equal(calls[0].block.uid, "attr");
    assert.equal(calls[0].block.string, "Parent:: [[Other]] [[Up]]");
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("writeAttribute refuses a bracket in the title", async () => {
  let created = 0;
  install({
    pull: () => ({ ":block/children": [] }),
    block: {
      create: async () => { created += 1; },
      update: async () => { created += 1; },
    },
  });
  const host = createHost({ lifecycle: createLifecycle() });
  try {
    const result = await host.writeAttribute({ centerUid: "center", attribute: "Parent", title: "Bad]" });
    assert.deepEqual(result, { ok: false, reason: "title" });
    assert.equal(created, 0);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("cross links default off", () => {
  assert.equal(DEFAULTS["compass-cross-links"], false);
  assert.equal(readCompassSettings({ settings: { get: () => undefined } }).crossLinks, false);
});

test("overlay send path does not open a drawing", () => {
  const overlay = readFileSync(new URL("../src/view/overlay.js", import.meta.url), "utf8");
  const addFeature = readFileSync(new URL("../src/view/features/add.js", import.meta.url), "utf8");
  for (const phrase of ["Send to drawing", "Start writing", "Empty page", "This needs the Roam Plexus extension.", "Open a drawing first", "dropSubgraph"]) {
    assert.equal(overlay.includes(phrase), true, phrase);
  }
  assert.equal(addFeature.includes("Create drawing"), true, "Create drawing");
  const at = overlay.indexOf("async function sendToDrawing");
  assert.equal(at > 0, true);
  const slice = overlay.slice(at, at + 900);
  assert.equal(slice.includes("whenOpen"), false);
  assert.equal(slice.includes(".open("), false);
});

test("attribute planning stays out of move()", () => {
  const host = readFileSync(new URL("../src/host.js", import.meta.url), "utf8");
  assert.equal(host.includes("planAttributeWrite"), true);
  const start = host.indexOf("function move(");
  const end = host.indexOf("function childCounts(");
  assert.equal(host.slice(start, end).includes("planAttributeWrite"), false);
});

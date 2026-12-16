import assert from "node:assert/strict";
import test from "node:test";

import {
  adjacentDayUids,
  ALIAS_PULL,
  aliasFromBlock,
  CENTER_PULL,
  CHILD_PRESENCE_PULL,
  createHost,
  DRAWING_REF_PULL,
  entityOf,
  normalizeCenter,
  normalizeIn,
  normalizeMentions,
  normalizeOut,
  normalizeOutline,
  OUTLINE_PULL,
  topicRefUid,
  WATCH_DETAIL_BACKLINK_CAP,
} from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import { buildNeighborhood } from "../src/model/neighborhood.js";

const rawPage = (uid, title) => ({ ":block/uid": uid, ":node/title": title });

test("normalizeOut keeps attribute, source block, values, and nested labels", () => {
  const [harc] = normalizeOut([{
    ":block/uid": "h1",
    ":harc/a": [{ ":node/title": "Owner" }],
    ":harc/v": [rawPage("jane", "Jane")],
    ":harc/a-source": [{
      ":block/uid": "s1",
      ":block/string": "Owner:: [[Jane]]",
      ":block/order": 2,
      ":block/_children": [{ ":block/uid": "page" }],
      ":block/children": [{ ":block/uid": "l1", ":block/string": "Role:: Lead", ":block/order": 0 }],
    }],
    ":harc/_e": [{ ":harc/a": [{ ":node/title": "Role" }], ":harc/v": [{ ":block/uid": "v-x", ":harc/v-string": "Lead" }] }],
  }]);
  assert.deepEqual(harc, {
    uid: "h1",
    attribute: "Owner",
    source: {
      uid: "s1",
      string: "Owner:: [[Jane]]",
      order: 2,
      parentUid: "page",
      children: [{ uid: "l1", string: "Role:: Lead", order: 0 }],
    },
    values: [{ uid: "jane", title: "Jane" }],
    labels: [{ attribute: "Role", text: "Lead" }],
  });
  const [text] = normalizeOut([{ ":harc/a": { ":node/title": "Status" }, ":harc/v": [{ ":block/uid": "v-h", ":harc/v-string": "Active" }] }]);
  assert.deepEqual(text.values, [{ uid: "v-h", text: "Active" }]);
});

test("normalizeIn drops harc-on-harc entities that are neither page nor block", () => {
  const harcs = normalizeIn([
    { ":harc/a": [{ ":node/title": "Owner" }], ":harc/e": [rawPage("apollo", "Apollo")], ":harc/v-source": [{ ":block/uid": "v1" }] },
    { ":harc/a": [{ ":node/title": "Role" }], ":harc/e": [{ ":block/uid": "h9" }] },
  ]);
  assert.equal(harcs.length, 2);
  assert.deepEqual(harcs[0].entity, { uid: "apollo", title: "Apollo" });
  assert.deepEqual(harcs[0].valueSourceUids, ["v1"]);
  const hood = buildNeighborhood({ center: { uid: "c", kind: "page", title: "C" }, in: harcs });
  assert.deepEqual(hood.nodes.map((node) => node.uid), ["apollo"]);
});

test("normalizeMentions needs a page and caps the list", () => {
  const list = normalizeMentions([
    { ":block/uid": "b", ":block/string": "x [[C]]", ":block/page": rawPage("p", "P"), ":block/refs": [rawPage("c", "C")] },
    { ":block/uid": "a", ":block/string": "no page" },
  ]);
  assert.deepEqual(list, [{ uid: "b", string: "x [[C]]", page: { uid: "p", title: "P" }, refs: [{ uid: "c", title: "C" }] }]);
  assert.equal(normalizeMentions(Array.from({ length: 5 }, (_, i) => ({
    ":block/uid": `m${i}`, ":block/string": "", ":block/page": rawPage("p", "P"),
  })), 3).length, 3);
});

test("normalizeOutline sorts children by order at every depth", () => {
  const outline = normalizeOutline({
    ":block/children": [
      { ":block/uid": "b", ":block/string": "second", ":block/order": 1 },
      {
        ":block/uid": "a",
        ":block/string": "first",
        ":block/order": 0,
        ":block/children": [
          { ":block/uid": "a2", ":block/string": "a two", ":block/order": 1 },
          { ":block/uid": "a1", ":block/string": "a one", ":block/order": 0, ":block/refs": [rawPage("j", "J")] },
        ],
      },
    ],
  });
  assert.deepEqual(outline.map((item) => item.uid), ["a", "b"]);
  assert.deepEqual(outline[0].children.map((item) => item.uid), ["a1", "a2"]);
  assert.deepEqual(outline[0].children[0].refs, [{ uid: "j", title: "J" }]);
});

test("normalizeCenter reads a block's page, parent, and siblings", () => {
  const center = normalizeCenter({
    ":block/string": "me",
    ":block/page": rawPage("pg", "Page"),
    ":block/_children": [{
      ":block/uid": "par",
      ":block/string": "parent",
      ":block/children": [
        { ":block/uid": "me", ":block/string": "me", ":block/order": 0 },
        { ":block/uid": "sib", ":block/string": "sib", ":block/order": 1 },
      ],
    }],
    ":block/refs": [rawPage("topic", "Topic"), rawPage("excal", "excalidraw"), { ":block/uid": "blk", ":block/string": "note" }],
  }, "me");
  assert.equal(center.kind, "block");
  assert.deepEqual(center.refs.map((ref) => ref.uid), ["topic", "excal", "blk"]);
  assert.deepEqual(center.page, { uid: "pg", title: "Page" });
  assert.deepEqual(center.parent, { uid: "par", string: "parent" });
  assert.deepEqual(center.siblings, [{ uid: "sib", string: "sib", order: 1 }]);
});

test("adjacentDayUids crosses month and leap-day boundaries", () => {
  assert.deepEqual(adjacentDayUids("09-28-2026"), { previous: "09-27-2026", next: "09-29-2026" });
  assert.deepEqual(adjacentDayUids("03-01-2024"), { previous: "02-29-2024", next: "03-02-2024" });
  assert.equal(adjacentDayUids("abc"), null);
});

function fakeRoam({ pulls, q, windows = [] }) {
  const calls = [];
  globalThis.roamAlphaAPI = {
    graph: { name: "test" },
    util: { generateUID: () => "gen-uid", dateToPageUid: () => "09-28-2026" },
    ui: {
      mainWindow: { getOpenPageOrBlockUid: async () => null },
      rightSidebar: {
        getWindows: () => windows,
        addWindow: async (args) => { calls.push(["add", args.window["block-uid"]]); },
        removeWindow: async (args) => { calls.push(["remove", args.window["block-uid"]]); },
      },
    },
    data: {
      pull: (pattern, entity) => pulls(pattern, entity),
      q: (...args) => (typeof q === "function" ? q(...args) : []),
      addPullWatch: (pattern) => calls.push(["watch", pattern]),
      removePullWatch: (pattern) => calls.push(["unwatch", pattern]),
      block: {
        update: async (args) => { calls.push(["update", args.block.uid, args.block.string]); },
        create: async (args) => { calls.push(["create", args.location["parent-uid"], args.location.order, args.block.uid, args.block.string]); },
        move: async (args) => { calls.push(["move", args.block.uid, args.location["parent-uid"], args.location.order]); },
        delete: async (args) => { calls.push(["delete", args.block.uid]); },
      },
    },
  };
  return calls;
}

test("snapshot of a daily note with only nested links still has a neighborhood", async () => {
  fakeRoam({
    pulls(pattern, entity) {
      if (pattern === CENTER_PULL) return { ":block/uid": "09-28-2026", ":node/title": "September 28th, 2026" };
      if (pattern === OUTLINE_PULL) {
        return {
          ":block/children": [{
            ":block/uid": "b1",
            ":block/string": "Standup",
            ":block/order": 0,
            ":block/children": [{
              ":block/uid": "b2",
              ":block/string": "Ask [[Jane]] about [[Apollo]]",
              ":block/order": 0,
              ":block/refs": [rawPage("jane", "Jane"), rawPage("apollo", "Apollo")],
            }],
          }],
        };
      }
      if (pattern === CHILD_PRESENCE_PULL && entity.includes("09-27-2026")) {
        return { ":block/uid": "09-27-2026", ":block/children": [{ ":block/uid": "prev-child" }] };
      }
      if (entity.includes("09-27-2026")) return rawPage("09-27-2026", "September 27th, 2026");
      return null;
    },
    q() {
      return [];
    },
  });
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    assert.equal(await host.openPageUid(), "09-28-2026");
    const snap = host.snapshot("09-28-2026", {});
    const hood = buildNeighborhood(snap, {});
    assert.deepEqual(
      Object.fromEntries(hood.nodes.map((node) => [node.title, node.zone])),
      { Apollo: "south", Jane: "south", "September 27th, 2026": "west" },
    );
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("move plans against a fresh pull and applies the ops in order", async () => {
  const blocks = new Map([
    ["page", { ":block/uid": "page", ":node/title": "Page" }],
    ["src", {
      ":block/uid": "src",
      ":block/string": "Owner::",
      ":block/order": 1,
      ":block/_children": [{ ":block/uid": "page" }],
      ":block/children": [
        { ":block/uid": "v1", ":block/string": "[[Jane]]", ":block/order": 0, ":block/refs": [{ ":block/uid": "jane", ":node/title": "Jane" }] },
        { ":block/uid": "v2", ":block/string": "[[Bob]]", ":block/order": 1, ":block/refs": [{ ":block/uid": "bob", ":node/title": "Bob" }] },
      ],
    }],
  ]);
  const calls = fakeRoam({
    pulls: (_pattern, ref) => {
      const uid = /:block\/uid "([^"]+)"/.exec(ref)?.[1];
      return blocks.get(uid) ?? null;
    },
  });
  const origCreate = globalThis.roamAlphaAPI.data.block.create;
  const origMove = globalThis.roamAlphaAPI.data.block.move;
  globalThis.roamAlphaAPI.data.block.create = async (args) => {
    await origCreate(args);
    blocks.set(args.block.uid, {
      ":block/uid": args.block.uid,
      ":block/string": args.block.string,
      ":block/order": args.location.order,
      ":block/_children": [{ ":block/uid": args.location["parent-uid"] }],
      ":block/children": [],
    });
  };
  globalThis.roamAlphaAPI.data.block.move = async (args) => {
    await origMove(args);
    const src = blocks.get("src");
    const moved = src[":block/children"].find((c) => c[":block/uid"] === args.block.uid);
    src[":block/children"] = src[":block/children"].filter((c) => c[":block/uid"] !== args.block.uid);
    const dest = blocks.get(args.location["parent-uid"]);
    if (dest && moved) dest[":block/children"].push(moved);
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    const stale = await host.move({ sourceUid: "src", fromAttribute: "Owner", toAttribute: "Parent", value: { uid: "jane", title: "Jane" }, expectedString: "Owner:: old" });
    assert.deepEqual(stale, { ok: false, reason: "changed" });
    const result = await host.move({ sourceUid: "src", fromAttribute: "Owner", toAttribute: "Parent", value: { uid: "jane", title: "Jane" }, expectedString: "Owner::" });
    assert.equal(result.ok, true);
    assert.deepEqual(calls, [
      ["create", "page", 2, "gen-uid", "Parent::"],
      ["move", "v1", "gen-uid", 0],
    ]);
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("the sidecar removes only a sidebar window Compass opened", async () => {
  const windows = [{ type: "outline", "page-uid": "mine" }];
  const calls = fakeRoam({ pulls: () => null, windows });
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    await host.syncSidecar("mine", true);
    await host.syncSidecar("other", true);
    await host.syncSidecar("third", true);
    await host.syncSidecar("third", false);
    assert.deepEqual(calls, [["add", "other"], ["remove", "other"], ["add", "third"], ["remove", "third"]]);
    await host.syncSidecar("fourth", true);
    host.releaseSidecar();
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
  assert.deepEqual(calls.at(-1), ["add", "fourth"]);
});

test("watch registers both patterns and unwatch removes them", async () => {
  const calls = fakeRoam({ pulls: () => null });
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    host.watch("c", () => {});
    host.watch("d", () => {});
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
  assert.deepEqual(calls.map(([name]) => name), ["watch", "watch", "unwatch", "unwatch", "watch", "watch", "unwatch", "unwatch"]);
});

test("watch on a hub page leaves the children and parent of each backlink out of the pull", async () => {
  const backlinks = (count) => Array.from({ length: count }, (_, i) => ({ ":block/uid": `b${i}`, ":block/string": `see [[Hub]] ${i}` }));
  const detail = "{:block/_refs [:block/uid :block/string {:block/children";
  const watched = async (count) => {
    const calls = fakeRoam({
      pulls(pattern) {
        if (pattern === CENTER_PULL) return { ":block/uid": "hub", ":node/title": "Hub", ":block/_refs": backlinks(count) };
        return null;
      },
    });
    const lifecycle = createLifecycle();
    try {
      const host = createHost({ lifecycle });
      host.snapshot("hub", {});
      host.watch("hub", () => {});
      host.watch("other", () => {});
    } finally {
      await lifecycle.dispose();
      delete globalThis.roamAlphaAPI;
    }
    return calls.filter(([name]) => name === "watch").map(([, pattern]) => pattern);
  };

  const small = await watched(WATCH_DETAIL_BACKLINK_CAP);
  assert.equal(small.length, 4);
  assert.ok(small[0].includes(detail), "at the cap the center watch still follows backlink children");

  const hub = await watched(WATCH_DETAIL_BACKLINK_CAP + 1);
  assert.equal(hub.length, 4);
  assert.ok(!hub[0].includes(detail), "past the cap the center watch keeps to the backlinks");
  assert.ok(hub[0].includes("{:block/_refs [:block/uid :block/string]}"));
  assert.equal(hub[1], small[1], "the outline watch does not change");
  assert.ok(hub[2].includes(detail), "a page that was not just read as a hub gets the full watch");
});

test("topicRefUid keeps block refs and drops the excalidraw syntax page", () => {
  assert.equal(topicRefUid({ uid: "topic", title: "Topic" }), "topic");
  assert.equal(topicRefUid({ uid: "blk", string: "note" }), "blk");
  assert.equal(topicRefUid({ uid: "ex", title: "excalidraw" }), null);
  assert.equal(topicRefUid(null), null);
});

test("drawingRows groups shared refs and drops the centre via pull_many", async () => {
  let qCalls = 0;
  let seenPattern = null;
  let seenRefs = null;
  globalThis.roamAlphaAPI = {
    data: {
      q() {
        qCalls += 1;
        return [];
      },
      pull_many(pattern, refs) {
        seenPattern = pattern;
        seenRefs = refs;
        return refs.map(([, uid]) => {
          if (uid === "centre") {
            return {
              ":block/uid": "centre",
              ":block/_refs": [
                { ":block/uid": "draw-a", ":block/string": "{{[[excalidraw]]}} [[centre]]", ":edit/time": 10 },
                { ":block/uid": "plain-note", ":block/string": "plain mention of [[centre]]", ":edit/time": 50 },
              ],
            };
          }
          if (uid === "other") {
            return {
              ":block/uid": "other",
              ":block/_refs": [
                { ":block/uid": "draw-a", ":block/string": "{{[[excalidraw]]}} [[other]]", ":edit/time": 30 },
                { ":block/uid": "centre", ":block/string": "{{[[excalidraw]]}} [[other]]", ":edit/time": 99 },
                { ":block/uid": "draw-b", ":block/string": "{{excalidraw}} [[other]]", ":edit/time": 5 },
              ],
            };
          }
          return null;
        });
      },
    },
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    const rows = host.drawingRows("centre", ["other", "centre"]);
    assert.equal(qCalls, 0);
    assert.equal(seenPattern, DRAWING_REF_PULL);
    assert.deepEqual(seenRefs, [[":block/uid", "centre"], [":block/uid", "other"]]);
    assert.equal(rows.find((row) => row.uid === "centre"), undefined);
    assert.equal(rows.find((row) => row.uid === "plain-note"), undefined);
    const first = rows.find((row) => row.uid === "draw-a");
    assert.deepEqual([...first.refs].sort(), ["centre", "other"]);
    assert.equal(first.editTime, 30);
    assert.equal(first.title, "draw-a");
    assert.equal(rows.find((row) => row.uid === "draw-b").editTime, 5);
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("mainUid stays null when the main window has no page", async () => {
  globalThis.roamAlphaAPI = {
    util: { dateToPageUid: () => "today-uid" },
    ui: { mainWindow: { getOpenPageOrBlockUid: async () => null } },
  };
  try {
    const { mainUid } = await import("../src/host.js");
    assert.equal(await mainUid(), null);
  } finally {
    delete globalThis.roamAlphaAPI;
  }
});

test("entityOf keeps editTime and createTime from a page pull node", () => {
  assert.deepEqual(entityOf({
    ":block/uid": "p",
    ":node/title": "Page",
    ":edit/time": 12,
    ":create/time": 3,
  }), { uid: "p", title: "Page", editTime: 12, createTime: 3 });
  assert.deepEqual(entityOf({
    ":block/uid": "b",
    ":block/string": "note",
    ":block/order": 1,
    ":edit/time": 9,
    ":create/time": 4,
  }), { uid: "b", string: "note", order: 1, editTime: 9, createTime: 4 });
  assert.deepEqual(entityOf({
    ":block/uid": "plain",
    ":node/title": "Plain",
    ":edit/time": "12",
    ":create/time": Number.NaN,
  }), { uid: "plain", title: "Plain" });
});

test("snapshot reads Name:: for a page linked from the outline via pull_many", async () => {
  let asked = null;
  let askedPattern = null;
  fakeRoam({
    pulls(pattern) {
      if (pattern === CENTER_PULL) return { ":block/uid": "center", ":node/title": "Center" };
      if (pattern === OUTLINE_PULL) {
        return {
          ":block/children": [{
            ":block/uid": "b1",
            ":block/string": "[[Other]]",
            ":block/order": 0,
            ":block/refs": [rawPage("other", "Other")],
          }],
        };
      }
      return null;
    },
  });
  globalThis.roamAlphaAPI.data.pull_many = (pattern, refs) => {
    if (pattern === ALIAS_PULL) {
      askedPattern = pattern;
      asked = refs.map(([, uid]) => uid);
      return refs.map(([, uid]) => (
        uid === "other"
          ? { ":block/uid": "other", ":block/children": [{ ":block/string": "Name:: AliasLabel", ":block/order": 0 }] }
          : null
      ));
    }
    return refs.map(() => null);
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    const snap = host.snapshot("center", {});
    assert.equal(askedPattern, ALIAS_PULL);
    assert.ok(Array.isArray(asked) && asked.includes("other"));
    assert.equal(snap.aliases.other, "AliasLabel");
    const node = buildNeighborhood(snap, {}).nodes.find((item) => item.uid === "other");
    assert.equal(node.alias, "AliasLabel");
    assert.equal(node.title, "Other");
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("aliasFromBlock keeps a Name tail and drops every other block", () => {
  assert.equal(aliasFromBlock("Name:: Hello"), "Hello");
  assert.equal(aliasFromBlock("Aliases:: Hello"), "");
  assert.equal(aliasFromBlock("  [[Name]]:: [[Wide]]"), "Wide");
  assert.equal(aliasFromBlock("See Name:: buried after words"), "");
});

test("recents returns pages and a drawing title", async () => {
  let queries = 0;
  let pulls = 0;
  globalThis.roamAlphaAPI = {
    data: {
      q(query) {
        queries += 1;
        if (query.includes("excalidraw")) return [["d1", 40]];
        return [
          ["p1", "Alpha", 20, 10],
          ["p2", "Beta", 30, 5],
        ];
      },
      pull(pattern) {
        pulls += 1;
        assert.equal(pattern, "[:block/string]");
        return { ":block/string": "short note" };
      },
    },
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    assert.deepEqual(host.recents(), {
      pages: [
        { uid: "p1", title: "Alpha", editTime: 20, createTime: 10 },
        { uid: "p2", title: "Beta", editTime: 30, createTime: 5 },
      ],
      drawings: [{ uid: "d1", editTime: 40, title: "Drawing" }],
    });
    host.recents();
    assert.equal(queries, 4);
    assert.equal(pulls, 2);
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

test("snapshot when q throws still returns a snap whose aliases is {}", async () => {
  fakeRoam({
    pulls(pattern) {
      if (pattern === CENTER_PULL) return { ":block/uid": "page-uid", ":node/title": "Page" };
      return null;
    },
  });
  globalThis.roamAlphaAPI.data.q = () => {
    throw new Error("query down");
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle });
    const snap = host.snapshot("page-uid", {});
    assert.equal(snap.center.title, "Page");
    assert.deepEqual(snap.aliases, {});
  } finally {
    await lifecycle.dispose();
    delete globalThis.roamAlphaAPI;
  }
});

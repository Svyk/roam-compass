import assert from "node:assert/strict";
import test from "node:test";

import { BACKLINK_COUNT_QUERY, createHost, OUTLINE_PULL } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import { backlinkCapInfo } from "../src/model/busy.js";
import { buildNeighborhood, modelSettings } from "../src/model/neighborhood.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function recordPullMany(host) {
  const calls = [];
  const original = host.roamApi.data.pull_many;
  host.roamApi.data.pull_many = (pattern, eids) => {
    calls.push({ pattern, uids: eids.map((eid) => eid[1]) });
    return original(pattern, eids);
  };
  return calls;
}

function noteHeavyGraph() {
  const graph = createGraph(new Date(2026, 11, 15));
  const hub = graph.addPage("Quarry Hub", { uid: "p-hub" });
  graph.addPage("Marsh Pier", { uid: "p-pier" });
  const day = graph.addPage("Notes Day One", { uid: "p-day" });
  for (let i = 0; i < 400; i += 1) {
    const holder = graph.addBlock(day, "[[Quarry Hub]]", { uid: `h-plain-${i}` });
    graph.addBlock(day, `plain note ${i}`, { parentUid: holder });
  }
  for (let i = 0; i < 3; i += 1) {
    const holder = graph.addBlock(day, "[[Quarry Hub]]", { uid: `h-attr-${i}` });
    graph.addBlock(day, `Friend:: [[Marsh Pier]] ${i}`, { parentUid: holder });
  }
  return { graph, hub };
}

test("pageAttributes reads whole subtrees only for single-reference holders that carry an attribute", () => {
  const { graph } = noteHeavyGraph();
  const host = createFakeHost(graph, { harcs: false });
  const calls = recordPullMany(host);
  const attrs = host.pageAttributes(["p-hub"]);
  const outline = calls.filter((call) => call.pattern === OUTLINE_PULL);
  const outlineUids = outline.flatMap((call) => call.uids).sort();
  assert.deepEqual(outlineUids, ["h-attr-0", "h-attr-1", "h-attr-2"]);
  assert.equal(attrs["p-hub"].friend.values.length, 3);
  assert.ok(calls.length <= 3, `pull_many calls: ${calls.length}`);
});

test("the center read pulls subtrees only for attribute-carrying holders", () => {
  const { graph } = noteHeavyGraph();
  const host = createFakeHost(graph, { harcs: false });
  const calls = recordPullMany(host);
  const snap = host.snapshot("p-hub", modelSettings({}));
  const outlineUids = calls.filter((call) => call.pattern === OUTLINE_PULL).flatMap((call) => call.uids);
  assert.ok(outlineUids.length <= 4, `outline uids: ${outlineUids.length}`);
  for (const uid of ["h-attr-0", "h-attr-1", "h-attr-2"]) assert.ok(outlineUids.includes(uid));
  assert.ok(snap);
});

test("a parent page's peer read pulls subtrees only for attribute-carrying holders", () => {
  const { graph } = noteHeavyGraph();
  const dock = graph.addPage("Dock Yard", { uid: "p-dock" });
  graph.addBlock(dock, "Parent:: [[Quarry Hub]]");
  const host = createFakeHost(graph, { harcs: false });
  const calls = recordPullMany(host);
  host.snapshot("p-dock", modelSettings({}));
  const holderUids = calls.filter((call) => call.pattern === OUTLINE_PULL).flatMap((call) => call.uids).filter((uid) => uid.startsWith("h-"));
  assert.deepEqual(holderUids.sort(), ["h-attr-0", "h-attr-1", "h-attr-2"]);
});

function zoneCounts(hood) {
  const out = {};
  for (const zone of ["north", "south", "west", "east"]) out[zone] = (hood.allByZone[zone] ?? []).length;
  return out;
}

function incomingShapesGraph() {
  const graph = createGraph(new Date(2026, 11, 15));
  graph.addPage("Tide Pool", { uid: "p-tide" });
  graph.addPage("Reef Owner", { uid: "p-reef" });
  graph.addPage("Cove Owner", { uid: "p-cove" });
  const shore = graph.addPage("Shore Page", { uid: "p-shore" });
  const day = graph.addPage("Day Log One", { uid: "p-daylog" });
  const holder = graph.addBlock(day, "[[Reef Owner]]", { uid: "b-holder" });
  graph.addBlock(day, "Friend:: [[Tide Pool]]", { parentUid: holder, uid: "b-holder-attr" });
  const meta = graph.addBlock(shore, "roam/meta::", { uid: "b-meta" });
  graph.addBlock(shore, "Friend:: [[Tide Pool]]", { parentUid: meta, uid: "b-meta-attr" });
  const coveHolder = graph.addBlock(day, "[[Cove Owner]]", { uid: "b-cove-holder" });
  const bare = graph.addBlock(day, "Friend::", { parentUid: coveHolder, uid: "b-bare" });
  graph.addBlock(day, "[[Tide Pool]]", { parentUid: bare, uid: "b-bare-value" });
  const note = graph.addBlock(day, "Trip notes", { uid: "b-note" });
  const bareNote = graph.addBlock(day, "Friend::", { parentUid: note, uid: "b-bare-note" });
  graph.addBlock(day, "[[Tide Pool]]", { parentUid: bareNote, uid: "b-bare-note-value" });
  return graph;
}

test("hover counts match the neighborhood for incoming relations written under a holder, a meta block or a bare attribute", () => {
  for (const harcs of [false, true]) {
    for (const blocks of [false, true]) {
      const host = createFakeHost(incomingShapesGraph(), { harcs });
      const settings = modelSettings({ blocks });
      const hood = buildNeighborhood(host.snapshot("p-tide", settings), settings);
      assert.deepEqual(host.neighborCounts("p-tide", settings), zoneCounts(hood), `harcs=${harcs} blocks=${blocks}`);
    }
  }
});

function hoverHarness() {
  const handlers = new Map();
  const reads = [];
  const nodeEl = {
    isConnected: true,
    dataset: { uid: "p-other", kind: "page" },
    classList: { contains: () => false },
    querySelector: () => null,
    append() {},
    remove() {},
  };
  const stage = {};
  const root = { classList: { remove() {}, add() {} } };
  const ctx = {
    dom: { root, stage },
    el: () => ({ dataset: {}, append() {}, setAttribute() {}, classList: { add() {} } }),
    lifecycle: { event: (target, type, fn) => handlers.set(`${target === stage ? "stage" : "root"}:${type}`, fn) },
    later: (fn) => { fn(); return null; },
    cancel: () => null,
    host: { neighborCounts: (uid) => { reads.push(uid); return { north: 0, south: 0, west: 0, east: 0 }; } },
    state: { settings: { model: {} }, nodeEls: new Map([["p-other", nodeEl]]), hood: null },
    render() {},
    rebuild() {},
  };
  const hover = () => handlers.get("stage:pointerover")({ target: { closest: () => nodeEl } });
  return { ctx, reads, hover };
}

test("the hover count cache is dropped on every data reload and on close", async () => {
  const { createBusy } = await import("../src/view/features/busy.js");
  const { ctx, reads, hover } = hoverHarness();
  const busy = createBusy(ctx);
  busy.onSettings({ model: {} });
  hover();
  assert.equal(reads.length, 1);
  busy.onSettings({ model: {} });
  hover();
  assert.equal(reads.length, 2, "a reload reads the counts again");
  hover();
  assert.equal(reads.length, 2, "the same hover without a reload still uses the cache");
  busy.onClose();
  hover();
  assert.equal(reads.length, 3, "close drops the cache");
});

test("the cached backlink total of the center is dropped when its watch fires", async () => {
  let total = 2500;
  let watchCallback = null;
  const api = {
    graph: { name: "hub-test" },
    data: {
      pull(pattern) {
        const refs = Array.from({ length: 1000 }, (_, i) => ({
          ":block/uid": `ref-${i}`,
          ":block/string": "Mention [[Hub Page]]",
          ":block/page": { ":block/uid": `pg-${i % 10}`, ":node/title": `Page ${i % 10}` },
        }));
        if (pattern.includes(":block/_refs")) return { ":block/uid": "p-hub", ":node/title": "Hub Page", ":block/_refs": refs };
        return { ":block/uid": "p-hub", ":node/title": "Hub Page", ":block/children": [] };
      },
      pull_many: () => [],
      q: (query) => (query === BACKLINK_COUNT_QUERY ? total : []),
      addPullWatch(_pattern, _entity, callback) { watchCallback = callback; },
      removePullWatch() {},
    },
    ui: {},
  };
  const lifecycle = createLifecycle();
  const host = createHost({ lifecycle, api });
  try {
    host.watch("p-hub", () => {});
    assert.equal(host.snapshot("p-hub", modelSettings({})).backlinkTotal, 2500);
    total = 2600;
    assert.equal(host.snapshot("p-hub", modelSettings({})).backlinkTotal, 2500, "no watch yet: the cached total stands");
    watchCallback();
    assert.equal(host.snapshot("p-hub", modelSettings({})).backlinkTotal, 2600);
  } finally {
    await lifecycle.dispose();
  }
});

test("a capped center marks every side that can take incoming links, and says so when the total is unknown", () => {
  const hood = { allByZone: { north: [], south: [{ uid: "s1", zone: "south", evidence: [{ kind: "typed", direction: "out" }] }], west: [], east: [], siblings: [] } };
  const known = backlinkCapInfo({ backlinkCount: 1000, backlinkTotal: 2500 }, hood, 1000);
  assert.deepEqual([...known.sides].sort(), ["east", "north", "siblings", "south", "west"]);
  for (const backlinkTotal of [null, undefined, 0, NaN]) {
    const unknown = backlinkCapInfo({ backlinkCount: 1000, backlinkTotal }, hood, 1000);
    assert.equal(unknown?.text, "Showing the first 1,000 links to this page", `total ${String(backlinkTotal)}`);
    assert.deepEqual([...unknown.sides].sort(), ["east", "north", "siblings", "south", "west"]);
  }
  assert.equal(backlinkCapInfo({ backlinkCount: 1000, backlinkTotal: 1000 }, hood, 1000), null);
  assert.equal(backlinkCapInfo({ backlinkCount: 999, backlinkTotal: null }, hood, 1000), null);
});

test("a neighbor moved to the board side leaves its old side's list", () => {
  const snap = {
    center: { uid: "c-center", kind: "page", title: "Center Page" },
    outline: [{ uid: "b1", string: "see [[Board Page]]", refs: [{ uid: "p-board", title: "Board Page" }] }],
    out: [], in: [], mentions: [],
  };
  const hood = buildNeighborhood(snap, {}, { boards: [{ uid: "p-board", title: "Board Page", kind: "page" }] });
  assert.deepEqual(hood.allByZone.south.map((node) => node.uid), []);
  assert.deepEqual(hood.allByZone.west.map((node) => node.uid), ["p-board"]);
  assert.equal(hood.nodes.find((node) => node.uid === "p-board").zone, "west");
});

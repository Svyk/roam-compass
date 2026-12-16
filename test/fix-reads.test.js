import assert from "node:assert/strict";
import test from "node:test";

import { OUTLINE_PULL } from "../src/host.js";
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

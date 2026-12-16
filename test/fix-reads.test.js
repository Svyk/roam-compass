import assert from "node:assert/strict";
import test from "node:test";

import { OUTLINE_PULL } from "../src/host.js";
import { modelSettings } from "../src/model/neighborhood.js";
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

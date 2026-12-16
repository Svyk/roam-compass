import assert from "node:assert/strict";
import test from "node:test";

import { INCOMING_ATTR_PULL, OUTLINE_PULL } from "../src/host.js";
import { buildNeighborhood, modelSettings } from "../src/model/neighborhood.js";
import { createFakeHost, createFakeRoamApi, createGraph } from "./harness/fixture.js";

const NOW = 1_760_000_000_000;

function bigGraph(count) {
  const graph = createGraph();
  const hubUid = graph.addPage("Wide Hub", { uid: "p-wide-hub" });
  const hub = graph.pages.find((page) => page.uid === hubUid);
  const children = [];
  for (let i = 0; i < count; i += 1) {
    const num = String(i + 1).padStart(4, "0");
    graph.pages.push({
      uid: `p-wide-${num}`,
      title: `Wide Item ${num}`,
      editTime: NOW,
      createTime: NOW,
      children: [],
    });
    children.push({ uid: `b-wide-${num}`, string: `[[Wide Item ${num}]]`, order: i, editTime: NOW, createTime: NOW, children: [] });
  }
  hub.children = [{ uid: "b-wide-attr", string: "Child::", order: 0, editTime: NOW, createTime: NOW, children }];
  graph._notify?.();
  return { graph, hubUid };
}

test("a block with 1,500 children yields 1,500 neighbors through host.snapshot", () => {
  const { graph, hubUid } = bigGraph(1500);
  const host = createFakeHost(graph);
  const settings = modelSettings({});
  const snap = host.snapshot(hubUid, settings);
  const hood = buildNeighborhood(snap, settings);
  assert.equal(hood.overflow.south.total, 1500);
});

test("the outline and incoming attribute pulls lift Roam's 1,000 child cap", () => {
  assert.match(OUTLINE_PULL, /\{\(:block\/children :limit nil\) \.\.\.\}/);
  assert.match(INCOMING_ATTR_PULL, /\{\(:block\/children :limit nil\) \[/);
  const { graph } = bigGraph(1500);
  const api = createFakeRoamApi(graph, { harcs: false });
  const eid = '[:block/uid "b-wide-attr"]';
  const capped = api.data.pull("[:block/uid {:block/children ...}]", eid);
  assert.equal(capped[":block/children"].length, 1000, "a plain recursive read keeps Roam's cap");
  const full = api.data.pull("[:block/uid {(:block/children :limit nil) ...}]", eid);
  assert.equal(full[":block/children"].length, 1500, "limit nil with recursion returns every child");
  assert.throws(() => api.data.pull("[:block/uid {(:block/children :limit 5) ...}]", eid));
});

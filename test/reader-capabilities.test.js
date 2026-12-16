import assert from "node:assert/strict";
import { test } from "node:test";

import { modelSettings } from "../src/model/neighborhood.js";
import { createCalendar } from "../src/view/features/calendar.js";
import { createPeek } from "../src/view/features/peek.js";
import { createStaticHost } from "../src/viewer/static-host.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function pack() {
  const page = (uid, title) => ({ uid, title, childCount: 1, outline: [] });
  return {
    version: 1,
    hasText: false,
    pages: [page("a", "Alpha"), page("b", "Beta"), page("c", "Gamma"), page("d", "Delta")],
    relations: [
      { from: "a", to: "b", kind: "typed", attribute: "Child" },
      { from: "a", to: "b", kind: "typed", attribute: "child" },
      { from: "a", to: "c", kind: "link" },
      { from: "b", to: "c", kind: "typed", attribute: "Friend" },
      { from: "c", to: "c", kind: "link" },
      { from: "a", to: "missing", kind: "typed", attribute: "Child" },
    ],
    pins: [],
    settings: {},
  };
}

test("the static host answers visible relations from the pack and from nothing else", () => {
  const host = createStaticHost(pack());
  const rows = host.visibleRelations(["a", "b", "c", "missing"]);
  assert.deepEqual(rows, [
    { source: "a", target: "b", kind: "typed", attribute: "Child" },
    { source: "a", target: "c", kind: "link", attribute: null },
    { source: "b", target: "c", kind: "typed", attribute: "Friend" },
  ]);
  assert.deepEqual(host.visibleRelations(["a", "d"]), [], "two pages with no relation between them");
  assert.deepEqual(host.visibleRelations(["a"]), [], "one shown page has nothing to relate");
  assert.deepEqual(host.visibleRelations(null), []);
});

test("the static host counts neighbors per side from the packed pages", () => {
  const host = createStaticHost(pack());
  const settings = modelSettings({});
  assert.deepEqual(host.neighborCounts("b", settings), { north: 1, south: 0, west: 1, east: 0 });
  assert.deepEqual(host.neighborCounts("d", settings), { north: 0, south: 0, west: 0, east: 0 });
  assert.deepEqual(host.neighborCounts("nope", settings), { north: 0, south: 0, west: 0, east: 0 });
  assert.equal(host.snapshot("a", settings).backlinkTotal, undefined, "the pack carries no backlink total to show");
});

test("the static host has every capability off and no write or mount function", () => {
  const host = createStaticHost(pack());
  assert.equal(Object.isFrozen(host.can), true);
  assert.deepEqual(Object.values(host.can).filter(Boolean), []);
  for (const name of [
    "renamePage", "mountPage", "mountBlock", "unmount", "canMount", "writeAttribute", "undoAttributeWrite",
    "typeUsage", "attributeInfo", "applyPlan", "createPage", "move",
  ]) {
    assert.equal(host[name], undefined, `${name} is absent`);
  }
});

test("peek is offered only when host.can.mount allows it, whatever else the host reports", () => {
  const roamLike = { can: { mount: true }, canMount: () => true };
  assert.equal(createPeek({ host: roamLike })?.name, "peek");
  assert.equal(createPeek({ host: { can: { mount: false }, canMount: () => true } }), null, "can.mount false wins over a working mount");
  assert.equal(createPeek({ host: { can: { mount: true }, canMount: () => false } }), null, "no mount support means no peek");
});

test("the calendar link items need host.can.write as well as the add feature", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph);
  const snap = host.snapshot("03-18-2026", modelSettings({}));
  const opened = [];
  const make = (can) => createCalendar({
    host: can ? { ...host, can } : host,
    features: { get: (name) => (name === "add" ? { open: (payload) => opened.push(payload) } : null) },
    state: {
      current: "03-18-2026",
      snapshot: snap,
      hood: { center: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" } },
      settings: { calendar: true, weekStart: "monday" },
    },
    titleOf: () => "March 18th, 2026",
  });
  assert.equal(make(null).nodeMenu("03-18-2026", undefined).length, 2, "a writable host offers both links");
  assert.deepEqual(make({ write: false }).nodeMenu("03-18-2026", undefined), [], "a read-only host offers none");
});

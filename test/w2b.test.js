import assert from "node:assert/strict";
import test from "node:test";

import {
  STACK_HEADER_H,
  STACK_NOTE_H,
  backlinkCapInfo,
  backlinkSides,
  filterSideNodes,
  firstWordOwners,
  formatHubTotal,
  neighborCountsFromPull,
  stackDimensions,
  stackHeaderText,
} from "../src/model/busy.js";
import { filterByKeyword, formatCount, matchesKeyword, stackSummary } from "../src/model/count.js";
import { LAYOUT_PIPELINE, cardMetrics, layoutFromSettings } from "../src/model/layout.js";
import { buildNeighborhood } from "../src/model/neighborhood.js";
import { readStylesFromSettings } from "../src/model/types.js";

test("formatCount groups thousands and floors bad input to zero", () => {
  assert.equal(formatCount(34772), "34,772");
  assert.equal(formatCount(1000), "1,000");
  assert.equal(formatCount(12), "12");
  assert.equal(formatCount(-3), "0");
  assert.equal(formatCount("x"), "0");
  assert.equal(formatCount(null), "0");
});

test("one keyword match covers title, alias and label, ignoring case and blanks", () => {
  const node = { title: "Alpha Page", alias: "Beta", label: "Challenger" };
  assert.equal(matchesKeyword(node, "alpha"), true);
  assert.equal(matchesKeyword(node, "BETA"), true);
  assert.equal(matchesKeyword(node, "chall"), true);
  assert.equal(matchesKeyword(node, "zeta"), false);
  assert.equal(matchesKeyword(node, "   "), true);
  assert.equal(matchesKeyword(null, "a"), false);
  const list = [node, { title: "Other" }];
  assert.equal(filterByKeyword(list, "").length, 2);
  assert.deepEqual(filterByKeyword(list, "oth").map((n) => n.title), ["Other"]);
  assert.deepEqual(filterSideNodes(list, "oth"), filterByKeyword(list, "oth"));
});

test("stackSummary reads the same on sides and categories", () => {
  assert.equal(stackSummary({ shown: 12, total: 87 }), "12 of 87");
  assert.equal(stackSummary({ shown: 200, total: 87 }), "87 of 87");
  assert.equal(stackSummary({ total: 1500, matched: 4, filtering: true }), "4 of 1,500 match");
  assert.equal(stackHeaderText({ capacity: 12, total: 87 }), "12 of 87");
  assert.equal(stackHeaderText({ capacity: 12, total: 87, filteredTotal: 4, filtering: true }), "4 of 87 match");
});

const COMBOS = [];
for (const density of ["compact", "regular", "roomy"]) {
  for (const wrapLabels of [false, true]) {
    for (const nodeWidth of [180, 240]) COMBOS.push({ density, wrapLabels, nodeWidth });
  }
}

test("stackDimensions uses the same cards and columns as the layout for every density, width and wrap", () => {
  for (const layout of COMBOS) {
    const cards = cardMetrics(layout);
    for (const side of ["north", "south"]) {
      const dims = stackDimensions(side, { maxPerZone: 12, layout });
      assert.equal(dims.cardW, cards.node.w, `${side} card width ${JSON.stringify(layout)}`);
      assert.equal(dims.cardH, cards.node.h);
      assert.equal(dims.colGap, cards.colGap);
      assert.equal(dims.gap, cards.rowGap);
      assert.equal(dims.cols, side === "north" ? cards.norm.northColumns : cards.norm.southColumns);
    }
    const sib = stackDimensions("siblings", { maxPerZone: 12, layout });
    assert.equal(sib.cardW, cards.sibling.w);
    assert.equal(sib.cardH, cards.sibling.h);
    assert.equal(sib.gap, cards.siblingGap);
  }
});

test("layout columns reach the stack and a side size overrides only its own side", () => {
  const layout = { northColumns: 2, southColumns: 5 };
  assert.equal(stackDimensions("north", { layout }).cols, 2);
  assert.equal(stackDimensions("south", { layout }).cols, 5);
  const sideSizes = { sides: { north: 4 } };
  assert.equal(stackDimensions("north", { layout, sideSizes }).cols, 4);
  assert.equal(stackDimensions("south", { layout, sideSizes }).cols, 5);
  assert.equal(stackDimensions("west", { layout, sideSizes: { sides: { west: 6 } } }).visRows, 6);
  assert.equal(stackDimensions("east", { layout, sideSizes: { sides: { west: 6 } } }).visRows, stackDimensions("east", { layout }).visRows);
});

test("stack dimensions grow with density and a note line adds height", () => {
  const compact = stackDimensions("south", { layout: { density: "compact" } });
  const roomy = stackDimensions("south", { layout: { density: "roomy" } });
  assert.ok(roomy.cardH >= compact.cardH && roomy.frameH > compact.frameH);
  const plain = stackDimensions("south", {});
  const noted = stackDimensions("south", { note: true });
  assert.equal(noted.headerH, STACK_HEADER_H + STACK_NOTE_H);
  assert.equal(noted.frameH - plain.frameH, STACK_NOTE_H);
});

test("the pipeline is documented in order and layoutFromSettings normalizes the panel keys", () => {
  assert.deepEqual([...LAYOUT_PIPELINE], ["defaults", "layout-options", "card-metrics", "side-sizes", "visibility", "stacks", "layout"]);
  const layout = layoutFromSettings({ layoutDensity: "roomy", layoutNorthColumns: 9, layoutNodeWidth: 50, layoutWrap: true });
  assert.equal(layout.density, "roomy");
  assert.equal(layout.northColumns, 6);
  assert.equal(layout.nodeWidth, 120);
  assert.equal(layout.wrapLabels, true);
  assert.deepEqual(layoutFromSettings(undefined), layoutFromSettings({}));
});

function snapshotWith(extra) {
  return {
    center: { uid: "c", kind: "page", title: "Center" },
    outline: [], out: [], in: [], mentions: [], namespace: null, days: null, peers: [],
    ...extra,
  };
}

const mention = (uid, title) => ({ uid: `m-${uid}`, string: "See [[Center]]", page: { uid, title }, refs: [{ uid: "c", title: "Center" }] });

test("a hidden uid never reaches nodes, zones or overflow", () => {
  const snap = snapshotWith({ mentions: [mention("p-a", "Alpha"), mention("p-b", "Beta"), mention("p-c", "Gamma")] });
  const all = buildNeighborhood(snap, {}, {});
  assert.deepEqual(all.nodes.map((n) => n.uid).sort(), ["p-a", "p-b", "p-c"]);
  const some = buildNeighborhood(snap, {}, { hidden: new Set(["p-b"]) });
  assert.deepEqual(some.nodes.map((n) => n.uid).sort(), ["p-a", "p-c"]);
  for (const list of Object.values(some.allByZone)) assert.equal(list.some((n) => n.uid === "p-b"), false);
  const asArray = buildNeighborhood(snap, {}, { hidden: ["p-b"] });
  assert.deepEqual(asArray.nodes.map((n) => n.uid), some.nodes.map((n) => n.uid));
});

test("neighborCountsFromPull leaves a hidden neighbor out of the counts", () => {
  const pulled = {
    ":block/_refs": [
      { ":block/uid": "m1", ":block/page": { ":block/uid": "p-a", ":node/title": "Alpha" }, ":block/string": "[[Center]]" },
      { ":block/uid": "m2", ":block/page": { ":block/uid": "p-b", ":node/title": "Beta" }, ":block/string": "[[Center]]" },
    ],
  };
  const full = neighborCountsFromPull(pulled, "c", {}, null);
  const hidden = neighborCountsFromPull(pulled, "c", {}, new Set(["p-b"]));
  const sum = (counts) => counts.north + counts.south + counts.west + counts.east;
  assert.equal(sum(full), 2);
  assert.equal(sum(hidden), 1);
});

test("firstWordOwners names the first card of each distinct edge word", () => {
  const nodes = [
    { uid: "a", label: "Child" },
    { uid: "b", label: "Child" },
    { uid: "c", label: "Part" },
    { uid: "d", label: "" },
    { uid: "e", label: "Part" },
  ];
  assert.deepEqual([...firstWordOwners(nodes)], ["a", "c"]);
  assert.equal(firstWordOwners(null).size, 0);
});

test("hub cap info appears only when the pull hit the cap and the total is known", () => {
  const hood = {
    allByZone: {
      north: [{ uid: "n1", zone: "north", evidence: [{ kind: "mention" }] }],
      south: [{ uid: "s1", zone: "south", evidence: [{ kind: "typed", direction: "out" }] }],
      west: [{ uid: "w1", zone: "west", evidence: [{ kind: "typed", direction: "in" }] }],
    },
  };
  assert.deepEqual([...backlinkSides(hood)].sort(), ["north", "west"]);
  const info = backlinkCapInfo({ backlinkCount: 1000, backlinkTotal: 34772 }, hood, 1000);
  assert.equal(info.text, "Showing 1,000 of 34,772 links to this page");
  assert.equal(info.text, formatHubTotal(1000, 34772));
  assert.deepEqual([...info.sides].sort(), ["east", "north", "siblings", "south", "west"]);
  assert.equal(backlinkCapInfo({ backlinkCount: 999, backlinkTotal: 34772 }, hood, 1000), null);
  assert.equal(backlinkCapInfo({ backlinkCount: 1000, backlinkTotal: 1000 }, hood, 1000), null);
  assert.equal(backlinkCapInfo(null, hood, 1000), null);
});

test("readStylesFromSettings is the one reader of the type styles", () => {
  const styles = readStylesFromSettings({ typeStyles: { version: 1, types: { Person: { color: "#123456" } } } });
  assert.ok(styles && typeof styles === "object");
  assert.deepEqual(readStylesFromSettings(undefined), readStylesFromSettings({}));
});

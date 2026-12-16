import assert from "node:assert/strict";
import test from "node:test";

import { CROSS_PULL, ZONE_ATTR, crossEdges, hiddenUids, isEmptyPage, linkableTitle, planAttributeWrite, planZoneCreate, urlGroups } from "../src/model/batch7.js";

test("all chips on returns []", () => {
  const nodes = [
    { uid: "p", kind: "page", title: "Page" },
    { uid: "b", kind: "block", title: "Note", string: "hello" },
    { uid: "d", kind: "block", title: "Sketch", string: "{{[[excalidraw]]}}" },
    { uid: "r", kind: "block", title: "Frame", string: "{{[[plexus-region]]: x}}" },
  ];
  assert.deepEqual(hiddenUids(nodes), []);
  assert.deepEqual(hiddenUids(nodes, { pages: true, blocks: true, drawings: true, regions: true, keyword: "   " }), []);
});

test("turning pages off hides a page and keeps a drawing", () => {
  assert.deepEqual(hiddenUids([
    { uid: "p", kind: "page", title: "Page", string: "hello" },
    { uid: "d", kind: "block", title: "Sketch", string: "  {{[[excalidraw]]}} notes" },
    { uid: "b", kind: "block", title: "Note", string: "plain" },
  ], { pages: false }), ["p"]);
});

test("group nodes pass kind filters while keyword still applies to their title", () => {
  const group = { uid: "group:south:type:Task", kind: "group", title: "Tasks" };
  assert.deepEqual(
    hiddenUids([group], { pages: false, blocks: false, drawings: false, regions: false }),
    [],
  );
  assert.deepEqual(hiddenUids([group], { keyword: "task" }), []);
  assert.deepEqual(hiddenUids([group], { keyword: "project" }), ["group:south:type:Task"]);
});

test("keyword hides a miss", () => {
  assert.deepEqual(hiddenUids([
    { uid: "hit", kind: "page", title: "Apollo launch" },
    { uid: "by-alias", kind: "block", title: "Note", alias: "Apollo", string: "plain" },
    { uid: "miss", kind: "page", title: "Zeus", alias: "Hera", string: "apollo in the body" },
  ], { keyword: " apollo " }), ["miss"]);
});

test("a region is not a drawing", () => {
  const nodes = [
    { uid: "d1", kind: "block", string: "{{[[excalidraw]]}}", title: "A" },
    { uid: "d2", kind: "block", string: "  {{excalidraw}} tail", title: "B" },
    { uid: "r", kind: "block", string: "{{[[plexus-region]] excalidraw}} Frame", title: "C" },
    { uid: "b", kind: "block", string: "see {{[[excalidraw]]}}", title: "D" },
  ];
  assert.deepEqual(hiddenUids(nodes, { drawings: false }), ["d1", "d2"]);
  assert.deepEqual(hiddenUids(nodes, { regions: false }), ["r"]);
  assert.deepEqual(hiddenUids(nodes, { blocks: false }), ["b"]);
});

test("url caps and www", () => {
  assert.deepEqual(urlGroups([
    "https://WWW.Example.com/a https://example.com/b https://example.com/c https://example.com/d https://example.com/e",
    "http://www.Other.org/1 http://other.org/2 http://Other.org/3 http://other.org/4 http://other.org/5",
    "https://third.test/x",
    "https://fourth.test/y",
    "https://fifth.test/z",
  ]), [
    { host: "example.com", urls: ["https://WWW.Example.com/a", "https://example.com/b", "https://example.com/c", "https://example.com/d"] },
    { host: "other.org", urls: ["http://www.Other.org/1", "http://other.org/2", "http://Other.org/3", "http://other.org/4"] },
    { host: "third.test", urls: ["https://third.test/x"] },
    { host: "fourth.test", urls: ["https://fourth.test/y"] },
  ]);
});

test("a markdown url stops at )", () => {
  assert.deepEqual(urlGroups(["see [docs](https://www.Docs.Example/guide) and (http://example.com/a)b"]), [
    { host: "docs.example", urls: ["https://www.Docs.Example/guide"] },
    { host: "example.com", urls: ["http://example.com/a"] },
  ]);
});

test("crossEdges drops outsiders, a self pair, and stops at 40", () => {
  assert.deepEqual(crossEdges([
    ["a", "b"],
    ["a", "z"],
    ["a", "a"],
    ["b", "a"],
    ["a", "b"],
    ["only"],
    ["a", "b", "c"],
    null,
    ["c", "b"],
  ], ["a", "b", "c"]), [
    { source: "a", target: "b" },
    { source: "b", target: "a" },
    { source: "c", target: "b" },
  ]);

  const rows = [["a", "a"], ["out", "a"]];
  const ids = ["a"];
  for (let i = 0; i < 41; i += 1) {
    rows.push(["a", `n${i}`]);
    ids.push(`n${i}`);
  }
  const edges = crossEdges(rows, ids);
  assert.equal(edges.length, 40);
  assert.deepEqual(edges[0], { source: "a", target: "n0" });
  assert.deepEqual(edges[39], { source: "a", target: "n39" });
});

test("CROSS_PULL fetches direct-child refs via pull_many without a list-input query", () => {
  assert.match(CROSS_PULL, /:block\/uid/);
  assert.match(CROSS_PULL, /:block\/children/);
  assert.match(CROSS_PULL, /:block\/refs/);
  assert.equal(CROSS_PULL.includes(":in"), false);
  assert.equal(CROSS_PULL.includes("...]"), false);
});

test("isEmptyPage is only a page with no children", () => {
  assert.equal(isEmptyPage("page", 0), true);
  assert.equal(isEmptyPage("block", 0), false);
  assert.equal(isEmptyPage("page", 1), false);
  assert.equal(isEmptyPage("page", "0"), false);
});

test("ZONE_ATTR names the four sides", () => {
  assert.deepEqual(ZONE_ATTR, { north: "Parent", south: "Child", west: "Friend", east: "Challenger" });
  assert.equal(Object.isFrozen(ZONE_ATTR), true);
});

test("planZoneCreate reuses and does not ask to create when a drawing uid is present", () => {
  assert.deepEqual(planZoneCreate({ existingDrawingUid: "draw-9" }), { create: false, drawingUid: "draw-9" });
  assert.deepEqual(planZoneCreate({ existingDrawingUid: "" }), { create: true, drawingUid: null });
  assert.deepEqual(planZoneCreate({ existingDrawingUid: null }), { create: true, drawingUid: null });
  assert.deepEqual(planZoneCreate({}), { create: true, drawingUid: null });
});

test("planAttributeWrite creates, appends, skips a present ref, handles every block shape, and refuses bad inputs", () => {
  assert.deepEqual(planAttributeWrite({ attribute: "Parent", title: "Up", existing: null }).ops, [
    { op: "create", string: "Parent:: [[Up]]" },
  ]);
  // Row 1: refs-only tail appends inline.
  assert.deepEqual(planAttributeWrite({
    attribute: "Child",
    title: "Down",
    existing: { uid: "b1", string: "  Child:: [[Other]]  " },
  }).ops, [
    { op: "update", uid: "b1", string: "Child:: [[Other]] [[Down]]" },
  ]);
  const present = planAttributeWrite({
    attribute: "Friend",
    title: "Sam",
    existing: { uid: "b2", string: "Friend:: [[Other]] [[Sam]]" },
  });
  assert.deepEqual(present.ops, []);
  assert.equal(present.reason, "have");

  // Row 2: blank tail with value children adds a child block last (and skips duplicates).
  assert.deepEqual(planAttributeWrite({
    attribute: "Owner",
    title: "Bob",
    existing: {
      uid: "b-bare",
      string: "Owner::",
      children: [
        { uid: "c1", string: "[[Jane]]", order: 0 },
        { uid: "l1", string: "Role:: Lead", order: 1 },
      ],
    },
  }).ops, [
    { op: "create", parentUid: "b-bare", order: "last", string: "[[Bob]]" },
  ]);
  assert.equal(planAttributeWrite({
    attribute: "Owner",
    title: "Jane",
    existing: {
      uid: "b-bare",
      string: "Owner:: #.tag",
      children: [{ uid: "c1", string: "[[Jane]]", order: 0 }],
    },
  }).reason, "have");

  // Row 3: blank tail with no value children (even with label children) writes inline.
  assert.deepEqual(planAttributeWrite({
    attribute: "Owner",
    title: "Jane",
    existing: {
      uid: "b-empty",
      string: "Owner::",
      children: [{ uid: "l1", string: "Role:: Lead", order: 0 }],
    },
  }).ops, [
    { op: "update", uid: "b-empty", string: "Owner:: [[Jane]]" },
  ]);

  // Row 4: text tail leaves that block alone and creates a new Name:: [[Page]] right after it.
  assert.deepEqual(planAttributeWrite({
    attribute: "Owner",
    title: "Jane",
    existing: { uid: "b-text", string: "Owner:: see notes", parentUid: "p-alpha", order: 3 },
  }).ops, [
    { op: "create", parentUid: "p-alpha", order: 4, string: "Owner:: [[Jane]]" },
  ]);

  // Refusals: bad titles, missing attribute, read-only, forbidden.
  const bracket = planAttributeWrite({ attribute: "Parent", title: "Bad]", existing: { uid: "b3", string: "Parent::" } });
  assert.deepEqual(bracket.ops, []);
  assert.equal(bracket.reason, "title");
  assert.equal(planAttributeWrite({ attribute: "Parent", title: "[Bad", existing: null }).reason, "title");
  assert.equal(planAttributeWrite({ attribute: "Parent", title: "   ", existing: null }).reason, "title");
  assert.equal(planAttributeWrite({ attribute: "Parent", title: "Line\nBreak", existing: null }).reason, "title");
  assert.deepEqual(planAttributeWrite({ title: "Up", existing: null }), { ops: [], reason: "attribute" });
  assert.equal(planAttributeWrite({ attribute: "BT_attrProject", title: "Up", existing: null }).reason, "read-only");
  assert.equal(planAttributeWrite({ attribute: "Aliases", title: "Up", existing: null }).reason, "read-only");
  assert.equal(planAttributeWrite({ attribute: "roam/meta", title: "Up", existing: null }).reason, "read-only");
  assert.equal(planAttributeWrite({ attribute: "Parent", title: "Bad :harc/v", existing: null }).reason, "forbidden");
});

test("linkableTitle rejects blank strings, brackets, and line breaks", () => {
  assert.equal(linkableTitle("Normal Title"), true);
  assert.equal(linkableTitle("Drawings/System Map"), true);
  assert.equal(linkableTitle(""), false);
  assert.equal(linkableTitle("   "), false);
  assert.equal(linkableTitle("[Draft]"), false);
  assert.equal(linkableTitle("foo]bar"), false);
  assert.equal(linkableTitle("a\nb"), false);
  assert.equal(linkableTitle("a\rb"), false);
  assert.equal(linkableTitle(null), false);
});

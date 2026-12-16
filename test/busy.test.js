import assert from "node:assert/strict";
import test from "node:test";

import { BACKLINK_COUNT_QUERY, BACKLINK_PULL_CAP, createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import {
  DEFAULT_HIDDEN_HERE_JSON,
  DEFAULT_SIDE_SIZES_JSON,
  HIDDEN_HERE_CENTER_CAP,
  HIDDEN_HERE_UID_CAP,
  addHiddenHere,
  clearHiddenHere,
  edgeColorPrecedence,
  filterSideNodes,
  formatHubTotal,
  hiddenUidsForCenter,
  neighborCountsFromPull,
  parseHiddenHere,
  parseSideSizes,
  removeHiddenHere,
  resetSideSize,
  serializeHiddenHere,
  serializeSideSizes,
  setSideSize,
  stackDimensions,
  stackHeaderText,
  visibleWindow,
} from "../src/model/busy.js";
import { factsFor } from "../src/model/facts.js";
import { layout } from "../src/model/layout.js";
import { evaluateLenses, validateLens } from "../src/model/lens.js";
import { buildNeighborhood, modelSettings } from "../src/model/neighborhood.js";
import { readCompassSettings } from "../src/settings.js";
import { createFakeHost, createFakeRoamApi, createGraph } from "./harness/fixture.js";

const page = (uid, title, extra) => ({ uid, title, ...extra });

function snap(overrides = {}) {
  return {
    center: { uid: "c", kind: "page", title: "Center" },
    outline: [],
    out: [],
    in: [],
    mentions: [],
    namespace: null,
    days: null,
    peers: [],
    ...overrides,
  };
}

function block(uid, string, refs = [], children = []) {
  return { uid, string, order: 0, refs, children };
}

function source(uid, string, children = [], parentUid = "c", order = 0) {
  return { uid, string, order, parentUid, children };
}

test("visibility switches filter in the model per switch: links, mentions, siblings, emptyPages, blocks, drawings, boards, doneTasks", () => {
  const base = snap({
    outline: [
      block("b-link", "See [[Plain Target]]", [page("p-plain", "Plain Target")]),
      block("b-empty-link", "See [[Blank Page]]", [page("p-blank", "Blank Page")]),
      block("b-blk-link", "Ref ((blk-neighbor))", [{ uid: "blk-neighbor", string: "Plain block" }]),
      block("b-draw-link", "Ref ((draw-1))", [{ uid: "draw-1", string: "{{[[excalidraw]]}} Sketch" }]),
    ],
    out: [
      { uid: "h-parent", attribute: "Parent", source: source("s-p", "Parent:: [[Up]]"), values: [page("p-up", "Up")], labels: [] },
    ],
    in: [
      {
        uid: "h-done",
        attribute: "Child",
        entity: { uid: "blk-done", string: "{{[[DONE]]}} Finished task" },
        source: source("s-done", "Child:: [[Center]]", [], "blk-done"),
        valueSourceUids: [],
        labels: [],
      },
      {
        uid: "h-todo",
        attribute: "Child",
        entity: { uid: "blk-todo", string: "{{[[TODO]]}} Open task" },
        source: source("s-todo", "Child:: [[Center]]", [], "blk-todo"),
        valueSourceUids: [],
        labels: [],
      },
    ],
    mentions: [
      { uid: "m1", string: "Mentions [[Center]] and [[Co Peer]]", page: page("p-mention", "Mentioner"), refs: [page("c", "Center"), page("p-copeer", "Co Peer")] },
    ],
    peers: [{
      parentUid: "p-up",
      incoming: [{ attribute: "Parent", entity: page("p-sib", "Sibling Page") }],
      outgoing: [],
    }],
  });
  const emptyCounts = { "p-plain": 2, "p-blank": 0, "p-up": 1, "p-mention": 1, "p-sib": 1, "p-copeer": 1 };
  const boards = [{ uid: "board-1", title: "Board One", kind: "page" }];
  const uids = (settings) => new Set(buildNeighborhood(base, settings, { emptyCounts, boards }).nodes.map((n) => n.uid));

  // Defaults: everything on except doneTasks.
  const def = uids({});
  assert.equal(def.has("p-plain"), true);
  assert.equal(def.has("p-mention"), true);
  assert.equal(def.has("p-sib"), true);
  assert.equal(def.has("p-blank"), true);
  assert.equal(def.has("blk-neighbor"), true);
  assert.equal(def.has("blk-todo"), true);
  assert.equal(def.has("draw-1"), true);
  assert.equal(def.has("board-1"), true);
  assert.equal(def.has("blk-done"), false);

  // Plain links off: hides outgoing plain links, keeps mentions!
  const noLinks = uids({ links: false });
  assert.equal(noLinks.has("p-plain"), false);
  assert.equal(noLinks.has("p-mention"), true);

  // Mentions off: hides incoming mentions (and co-mention siblings), keeps outgoing plain links!
  const noMentions = uids({ mentions: false });
  assert.equal(noMentions.has("p-mention"), false);
  assert.equal(noMentions.has("p-plain"), true);

  // Siblings off: hides siblings only.
  const noSibs = uids({ siblings: false });
  assert.equal(noSibs.has("p-sib"), false);
  assert.equal(noSibs.has("p-copeer"), false);
  assert.equal(noSibs.has("p-up"), true);

  // Empty pages off: removes pages with child count 0 in the model.
  const noEmpty = uids({ emptyPages: false });
  assert.equal(noEmpty.has("p-blank"), false);
  assert.equal(noEmpty.has("p-plain"), true);

  // Blocks off: removes non-drawing blocks, keeps drawings and pages!
  const noBlocks = uids({ blocks: false });
  assert.equal(noBlocks.has("blk-neighbor"), false);
  assert.equal(noBlocks.has("blk-todo"), false);
  assert.equal(noBlocks.has("draw-1"), true);
  assert.equal(noBlocks.has("p-plain"), true);

  // Drawings off: removes drawing blocks, keeps regular blocks!
  const noDrawings = uids({ drawings: false });
  assert.equal(noDrawings.has("draw-1"), false);
  assert.equal(noDrawings.has("blk-neighbor"), true);

  // Boards off: omits board extras.
  const noBoards = uids({ boards: false });
  assert.equal(noBoards.has("board-1"), false);

  // Done tasks on: includes completed tasks.
  const withDone = uids({ doneTasks: true });
  assert.equal(withDone.has("blk-done"), true);
});

test("compass-links-side places plain links on children (south) or friends (west)", () => {
  const s = snap({
    outline: [block("b1", "See [[Beta]]", [page("p-beta", "Beta")])],
  });
  const asChildren = buildNeighborhood(s, { linksSide: "children" });
  assert.equal(asChildren.nodes.find((n) => n.uid === "p-beta")?.zone, "south");

  const asFriends = buildNeighborhood(s, { linksSide: "friends" });
  assert.equal(asFriends.nodes.find((n) => n.uid === "p-beta")?.zone, "west");
  assert.equal(asFriends.nodes.find((n) => n.uid === "p-beta")?.role, "friend");

  // Typed relations still beat plain links regardless of linksSide.
  const typedBeat = buildNeighborhood(snap({
    outline: [block("b1", "See [[Beta]]", [page("p-beta", "Beta")])],
    out: [{ uid: "h1", attribute: "Parent", source: source("s1", "Parent:: [[Beta]]"), values: [page("p-beta", "Beta")], labels: [] }],
  }), { linksSide: "friends" });
  assert.equal(typedBeat.nodes.find((n) => n.uid === "p-beta")?.zone, "north");
});

test("compass-side-sizes validates JSON, clamps bounds, sets and resets safely", () => {
  assert.deepEqual(parseSideSizes(DEFAULT_SIDE_SIZES_JSON), { version: 1, sides: {} });
  assert.deepEqual(parseSideSizes("not-json"), { version: 1, sides: {} });
  assert.deepEqual(parseSideSizes('{"version":2,"sides":{"south":5}}'), { version: 1, sides: {} });
  assert.deepEqual(parseSideSizes('{"version":1,"sides":{"south":99,"north":0,"west":1,"east":50,"bogus":4}}'), {
    version: 1,
    sides: { south: 8, north: 1, west: 2, east: 30 },
  });

  const updated = setSideSize(DEFAULT_SIDE_SIZES_JSON, "south", 6);
  assert.equal(updated.sides.south, 6);
  assert.deepEqual(parseSideSizes(serializeSideSizes(updated)), updated);
  const reset = resetSideSize(updated, "south");
  assert.deepEqual(reset, { version: 1, sides: {} });
});

test("compass-hidden-here validates JSON and enforces 200-center (oldest dropped) and 500-uid caps", () => {
  assert.deepEqual(parseHiddenHere(DEFAULT_HIDDEN_HERE_JSON), { version: 1, centers: {} });
  assert.deepEqual(parseHiddenHere("{broken"), { version: 1, centers: {} });
  assert.deepEqual(parseHiddenHere('{"version":9,"centers":{"a":["b"]}}'), { version: 1, centers: {} });

  // Add, deduplicate, ignore self-hide, remove, clear
  let state = parseHiddenHere(DEFAULT_HIDDEN_HERE_JSON);
  state = addHiddenHere(state, "c1", "n1");
  state = addHiddenHere(state, "c1", "n2");
  state = addHiddenHere(state, "c1", "n1");
  state = addHiddenHere(state, "c1", "c1");
  assert.deepEqual(hiddenUidsForCenter(state, "c1"), ["n1", "n2"]);
  assert.deepEqual(hiddenUidsForCenter(state, "c2"), []);

  state = removeHiddenHere(state, "c1", "n1");
  assert.deepEqual(hiddenUidsForCenter(state, "c1"), ["n2"]);
  state = clearHiddenHere(state, "c1");
  assert.deepEqual(hiddenUidsForCenter(state, "c1"), []);

  // 200-center cap drops oldest centers
  let manyCenters = parseHiddenHere(DEFAULT_HIDDEN_HERE_JSON);
  for (let i = 0; i < HIDDEN_HERE_CENTER_CAP + 15; i += 1) {
    manyCenters = addHiddenHere(manyCenters, `center-${i}`, `n-${i}`);
  }
  const keys = Object.keys(manyCenters.centers);
  assert.equal(keys.length, HIDDEN_HERE_CENTER_CAP);
  assert.equal("center-0" in manyCenters.centers, false);
  assert.equal("center-14" in manyCenters.centers, false);
  assert.equal("center-15" in manyCenters.centers, true);
  assert.equal(`center-${HIDDEN_HERE_CENTER_CAP + 14}` in manyCenters.centers, true);

  // 500-uid-per-center cap
  const rawBig = {
    version: 1,
    centers: {
      hub: Array.from({ length: HIDDEN_HERE_UID_CAP + 40 }, (_, idx) => `u-${idx}`),
    },
  };
  const parsedBig = parseHiddenHere(JSON.stringify(rawBig));
  assert.equal(parsedBig.centers.hub.length, HIDDEN_HERE_UID_CAP);
  assert.equal(parseHiddenHere(serializeHiddenHere(parsedBig)).centers.hub.length, HIDDEN_HERE_UID_CAP);
});

test("windowing bounds DOM count on 3,000 items, filters title/alias/label, and formats headers", () => {
  const dims = stackDimensions("south", { maxPerZone: 12 });
  assert.equal(dims.cols, 4);
  assert.equal(dims.visRows, 3);
  assert.equal(dims.capacity, 12);

  const w0 = visibleWindow({ total: 3000, cols: dims.cols, viewportH: dims.viewportH, cardH: dims.cardH, gap: dims.gap, scrollTop: 0 });
  assert.equal(w0.startIndex, 0);
  assert.ok(w0.endIndex - w0.startIndex <= 24, `windowed count bounded (got ${w0.endIndex - w0.startIndex})`);

  const wMid = visibleWindow({ total: 3000, cols: dims.cols, viewportH: dims.viewportH, cardH: dims.cardH, gap: dims.gap, scrollTop: 5000 });
  assert.ok(wMid.startIndex > 400);
  assert.ok(wMid.endIndex - wMid.startIndex <= 28, `mid-scroll window bounded (got ${wMid.endIndex - wMid.startIndex})`);

  assert.equal(stackHeaderText({ capacity: 12, total: 87, filtering: false }), "12 of 87");
  assert.equal(stackHeaderText({ capacity: 12, total: 87, filteredTotal: 4, filtering: true }), "4 of 87 match");

  const sample = [
    { uid: "1", title: "Alpha Spec", alias: "", label: "Child" },
    { uid: "2", title: "Beta Plan", alias: "Launch Pad", label: "Owner" },
    { uid: "3", title: "Gamma", alias: "", label: "Reviewer" },
  ];
  assert.deepEqual(filterSideNodes(sample, "alpha").map((n) => n.uid), ["1"]);
  assert.deepEqual(filterSideNodes(sample, "launch").map((n) => n.uid), ["2"]);
  assert.deepEqual(filterSideNodes(sample, "REVIEW").map((n) => n.uid), ["3"]);
});

test("layout reserves non-overlapping stack frames and places overflow chips outside them", () => {
  const southSpec = stackDimensions("south", { maxPerZone: 12 });
  const westSpec = stackDimensions("west", { maxPerZone: 12 });
  const geo = layout(
    {
      center: { title: "Busy Hub", badges: [] },
      nodes: [{ uid: "p1", zone: "north" }],
      overflow: { south: { shown: 12, total: 3000 }, west: { shown: 12, total: 300 } },
    },
    { stacks: { south: southSpec, west: westSpec } },
  );
  assert.ok(geo.stacks.south);
  assert.ok(geo.stacks.west);
  assert.ok(geo.stacks.west.right < geo.stacks.south.left, "west stack sits clear of south stack");
  const southChip = geo.chips.find((c) => c.zone === "south");
  assert.ok(southChip && southChip.y > geo.stacks.south.bottom, "south Show all chip sits below south stack");
});

test("edge color precedence: relationship Style lens > word hue > side hue; node Style lens does not color edges", () => {
  // Precedence function
  assert.deepEqual(
    edgeColorPrecedence({ side: "south", wordHue: "purple", lensEdge: "#ea580c" }),
    { source: "lens", hue: "", value: "#ea580c" },
  );
  assert.deepEqual(
    edgeColorPrecedence({ side: "south", wordHue: "purple", lensEdge: "red" }),
    { source: "lens", hue: "red", value: "var(--compass-hue-red)" },
  );
  assert.deepEqual(
    edgeColorPrecedence({ side: "south", wordHue: "purple", lensEdge: "" }),
    { source: "word", hue: "purple", value: "var(--compass-hue-purple)" },
  );
  // Word color rejects free hex and falls back to side hue
  assert.deepEqual(
    edgeColorPrecedence({ side: "west", wordHue: "#ff00ff", lensEdge: "" }),
    { source: "side", hue: "", side: "west", value: "var(--compass-side-west)" },
  );

  // evaluateLenses: relationship-scoped Style lens populates edgeStyles; node-scoped Style lens does not!
  const relLens = validateLens({
    id: "rel-orange",
    name: "Highlight challengers",
    enabled: true,
    scope: "relationship",
    effect: "style",
    match: { all: [{ field: "role", op: "is", value: "challenger" }] },
    style: { border: "orange" },
  });
  assert.equal(relLens.ok, true);
  const nodeLens = validateLens({
    id: "node-red",
    name: "Style tasks",
    enabled: true,
    scope: "node",
    effect: "style",
    match: { all: [{ field: "type", op: "is", value: "Task" }] },
    style: { border: "#dc2626" },
  });
  assert.equal(nodeLens.ok, true);

  const facts = factsFor(
    [
      { uid: "n-chal", kind: "page", title: "Risk", role: "challenger", zone: "east", style: "typed", label: "Challenger" },
      { uid: "n-task", kind: "page", title: "Task One", role: "child", zone: "south", style: "typed", label: "Child" },
    ],
    { "n-task": { type: { name: "Type", values: [{ text: "Task" }] } } },
  );
  const evalResult = evaluateLenses([relLens.lens, nodeLens.lens], facts);
  assert.equal(evalResult.edgeStyles.get("n-chal")?.color, "orange");
  assert.equal(evalResult.edgeStyles.has("n-task"), false, "node-scoped Style lens must not color edges");
  assert.equal(evalResult.styles.get("n-task")?.border, "#dc2626", "node-scoped Style lens still colors nodes");
});

test("host.neighborCounts uses exactly 1 pull call, 0 queries, and agrees across harcs modes", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  for (const harcs of [false, true]) {
    const host = createFakeHost(graph, { harcs });
    host.roamApi.resetCounts();
    const counts = host.neighborCounts("p-alpha", modelSettings({}));
    assert.equal(host.roamApi.counts.pull, 1, `harcs=${harcs}: exactly 1 pull`);
    assert.equal(host.roamApi.counts.pull_many, 0, `harcs=${harcs}: 0 pull_many`);
    assert.equal(host.roamApi.counts.q, 0, `harcs=${harcs}: 0 queries`);
    assert.ok(counts.north >= 1, `harcs=${harcs}: parents counted (${counts.north})`);
    assert.ok(counts.south >= 5, `harcs=${harcs}: children counted (${counts.south})`);
    assert.ok(counts.west >= 2, `harcs=${harcs}: friends/prev counted (${counts.west})`);
    assert.ok(counts.east >= 2, `harcs=${harcs}: challengers/next counted (${counts.east})`);
  }

  // Empty node returns zeros
  assert.deepEqual(neighborCountsFromPull(null, "missing"), { north: 0, south: 0, west: 0, east: 0 });
});

test("honest hub totals: count query does not run below 1,000, runs once at 1,000, and caches for session", () => {
  assert.equal(formatHubTotal(1000, 34772), "Showing 1,000 of 34,772 links to this page");
  assert.equal(formatHubTotal(1000, 1000), "");
  assert.equal(formatHubTotal(999, 999), "");

  function makeMockApi(backlinkLen, totalCount) {
    const queries = [];
    const api = {
      graph: { name: "hub-test" },
      data: {
        pull(pattern, eid) {
          if (pattern.includes(":block/_refs")) {
            const refs = Array.from({ length: backlinkLen }, (_, i) => ({
              ":block/uid": `ref-${i}`,
              ":block/string": "Mention [[Hub]]",
              ":block/page": { ":block/uid": `pg-${i % 10}`, ":node/title": `Page ${i % 10}` },
            }));
            return { ":block/uid": "p-hub", ":node/title": "Hub", ":block/_refs": refs };
          }
          return { ":block/uid": "p-hub", ":node/title": "Hub", ":block/children": [] };
        },
        pull_many: () => [],
        q(query, ...args) {
          queries.push([query, ...args]);
          if (query === BACKLINK_COUNT_QUERY) return totalCount;
          return [];
        },
        addPullWatch() {},
        removePullWatch() {},
      },
      ui: {},
    };
    return { api, queries };
  }

  // Below 1,000 (999): count query must NOT run.
  const below = makeMockApi(BACKLINK_PULL_CAP - 1, 999);
  const hostBelow = createHost({ lifecycle: createLifecycle(), api: below.api });
  const snapBelow = hostBelow.snapshot("p-hub", modelSettings({}));
  assert.equal(snapBelow.backlinkCount, 999);
  assert.equal(snapBelow.backlinkTotal, null);
  assert.equal(below.queries.filter(([q]) => q === BACKLINK_COUNT_QUERY).length, 0);

  // At exactly 1,000: count query runs ONCE and is cached for the session.
  const atCap = makeMockApi(BACKLINK_PULL_CAP, 34772);
  const hostCap = createHost({ lifecycle: createLifecycle(), api: atCap.api });
  const snap1 = hostCap.snapshot("p-hub", modelSettings({}));
  assert.equal(snap1.backlinkCount, 1000);
  assert.equal(snap1.backlinkTotal, 34772);
  assert.equal(atCap.queries.filter(([q]) => q === BACKLINK_COUNT_QUERY).length, 1);

  // Second snapshot of same hub uses cache -> still 1 query total!
  const snap2 = hostCap.snapshot("p-hub", modelSettings({}));
  assert.equal(snap2.backlinkTotal, 34772);
  assert.equal(atCap.queries.filter(([q]) => q === BACKLINK_COUNT_QUERY).length, 1);
});

test("host.childCounts uses pull_many with (:block/children :limit 1) and zero datalog queries", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph, { harcs: false });
  host.roamApi.resetCounts();
  const res = host.childCounts(["p-alpha", "p-empty"]);
  assert.equal(host.roamApi.counts.q, 0, "no datalog list query");
  assert.equal(host.roamApi.counts.pull_many, 1, "one pull_many batch");
  assert.equal(res["p-alpha"], 1, "limited to 1 child");
  assert.equal(res["p-empty"], 0, "empty page reports 0");
});

test("readCompassSettings reads new switches, linksSide, sideSizes, and hiddenHere with safe fallbacks", () => {
  const bad = new Map([
    ["compass-mentions", ""],
    ["compass-empty-pages", null],
    ["compass-blocks", undefined],
    ["compass-links-side", "up"],
    ["compass-side-sizes", "{bad"],
    ["compass-hidden-here", "[]"],
  ]);
  const s = readCompassSettings({ settings: { get: (k) => bad.get(k) ?? null } });
  assert.equal(s.mentions, true);
  assert.equal(s.emptyPages, true);
  assert.equal(s.blocks, true);
  assert.equal(s.linksSide, "children");
  assert.equal(s.model.linksSide, "children");
  assert.deepEqual(s.sideSizes, { version: 1, sides: {} });
  assert.deepEqual(s.hiddenHere, { version: 1, centers: {} });
});

test("createFakeRoamApi supports BACKLINK_COUNT_QUERY and (:block/children :limit 1)", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const api = createFakeRoamApi(graph, { harcs: false });
  const count = api.data.q(BACKLINK_COUNT_QUERY, "p-alpha");
  assert.ok(Number.isFinite(count) && count >= 2, `expected backlink count >= 2 (got ${count})`);
});

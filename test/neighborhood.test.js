import assert from "node:assert/strict";
import test from "node:test";

import { buildNeighborhood, createPlexusOpener, drawingLinkEdges, isDrawingLike, plexusKind, plexusOpenPlan, plexusRegionLabels, roleOf, modelSettings, typedParentUids } from "../src/model/neighborhood.js";
import { normalizeCenter, normalizeMentions, normalizeOut, normalizeOutline } from "../src/host.js";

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

function zones(hood) {
  return Object.fromEntries(hood.nodes.map((node) => [node.uid, node.zone]));
}

test("a daily note shows links from nested bullets and the days around it", () => {
  const hood = buildNeighborhood(snap({
    center: { uid: "09-28-2026", kind: "page", title: "September 28th, 2026" },
    outline: [
      block("b1", "Standup about [[Apollo]]", [page("apollo", "Apollo")], [
        block("b2", "Jane will ship it", [], [
          block("b3", "Ask [[Jane]] on Monday", [page("jane", "Jane")]),
        ]),
      ]),
    ],
    days: { previous: page("09-27-2026", "September 27th, 2026"), next: page("09-29-2026", "September 29th, 2026") },
  }));
  assert.deepEqual(zones(hood), {
    apollo: "south",
    jane: "south",
    "09-27-2026": "west",
    "09-29-2026": "east",
  });
  const jane = hood.nodes.find((node) => node.uid === "jane");
  assert.equal(jane.style, "link");
  assert.equal(jane.writable, null);
  assert.equal(jane.evidence[0].sourceUid, "b3");
});

test("linked references sit north; a link both ways sits west", () => {
  const hood = buildNeighborhood(snap({
    outline: [block("b1", "See [[Mutual]]", [page("m", "Mutual")])],
    mentions: [
      { uid: "x1", string: "Read [[Center]]", page: page("reader", "Reader"), refs: [page("c", "Center")] },
      { uid: "x2", string: "[[Center]] again", page: page("m", "Mutual"), refs: [page("c", "Center")] },
    ],
  }));
  assert.equal(zones(hood).reader, "north");
  assert.equal(zones(hood).m, "west");
});

test("an unlisted attribute reads like a link: value south, entity north", () => {
  const out = buildNeighborhood(snap({
    outline: [block("s1", "Owner:: [[Jane]]", [page("owner", "Owner"), page("jane", "Jane")])],
    out: [{ uid: "h1", attribute: "Owner", source: source("s1", "Owner:: [[Jane]]"), values: [page("jane", "Jane")], labels: [] }],
  }));
  assert.deepEqual(zones(out), { jane: "south" });
  const jane = out.nodes[0];
  assert.equal(jane.style, "typed");
  assert.equal(jane.label, "Owner");
  assert.equal(jane.writable.direction, "out");
  assert.equal(jane.writable.sourceString, "Owner:: [[Jane]]");
  assert.ok(jane.evidence.every((item) => item.kind === "typed"));

  const inbound = buildNeighborhood(snap({
    in: [{ uid: "h2", attribute: "Owner", entity: page("apollo", "Apollo"), source: source("s2", "Owner:: [[Center]]", [], "apollo"), valueSourceUids: ["s2"], labels: [] }],
    mentions: [{ uid: "s2", string: "Owner:: [[Center]]", page: page("apollo", "Apollo"), refs: [page("c", "Center")] }],
  }));
  assert.deepEqual(zones(inbound), { apollo: "north" });
  assert.equal(inbound.nodes[0].style, "typed");
  assert.equal(inbound.nodes[0].writable.direction, "in");
});

test("settings move attributes between sides, with the right inverse", () => {
  const settings = { friend: "Owner", challenger: "Opposes", previous: "Previous", next: "Next" };
  const harc = (attribute, value) => ({ uid: `h-${attribute}`, attribute, source: source(`s-${attribute}`, `${attribute}:: [[${value.title}]]`), values: [value], labels: [] });
  const inHarc = (attribute, entity) => ({ uid: `i-${attribute}`, attribute, entity, source: source(`t-${attribute}`, `${attribute}:: [[Center]]`, [], entity.uid), valueSourceUids: [], labels: [] });
  const out = buildNeighborhood(snap({
    out: [harc("Owner", page("a", "A")), harc("Opposes", page("b", "B")), harc("Previous", page("p", "P")), harc("Next", page("n", "N"))],
  }), settings);
  assert.deepEqual(zones(out), { a: "west", b: "east", p: "west", n: "east" });
  const inbound = buildNeighborhood(snap({
    in: [inHarc("Owner", page("a", "A")), inHarc("Opposes", page("b", "B")), inHarc("Previous", page("p", "P")), inHarc("Next", page("n", "N"))],
  }), settings);
  assert.deepEqual(zones(inbound), { a: "west", b: "east", p: "east", n: "west" });
});

test("Parent:: puts the value north and the entity that names us south", () => {
  const hood = buildNeighborhood(snap({
    out: [{ uid: "h1", attribute: "Parent", source: source("s1", "Parent:: [[Up]]"), values: [page("up", "Up")], labels: [] }],
    in: [{ uid: "h2", attribute: "Part of", entity: page("kid", "Kid"), source: source("s2", "Part of:: [[Center]]", [], "kid"), valueSourceUids: [], labels: [] }],
  }));
  assert.deepEqual(zones(hood), { up: "north", kid: "south" });
});

test("BT_attr* edges show up but are never writable", () => {
  const todo = { uid: "todo", string: "{{[[TODO]]}} ship it" };
  const project = buildNeighborhood(snap({
    in: [{ uid: "h1", attribute: "BT_attrProject", entity: todo, source: source("bt1", "BT_attrProject:: [[Center]]", [], "todo"), valueSourceUids: [], labels: [] }],
  }));
  assert.equal(project.nodes[0].zone, "south");
  assert.equal(project.nodes[0].kind, "block");
  assert.equal(project.nodes[0].title, "ship it");
  assert.equal(project.nodes[0].task, "todo");
  assert.equal(project.nodes[0].writable, null);

  const daily = buildNeighborhood(snap({
    center: { uid: "09-28-2026", kind: "page", title: "September 28th, 2026" },
    in: [{ uid: "h2", attribute: "BT_attrDue", entity: todo, source: source("bt2", "BT_attrDue:: [[September 28th, 2026]]", [], "todo"), valueSourceUids: [], labels: [] }],
  }));
  assert.equal(daily.nodes[0].zone, "north");
  assert.equal(daily.nodes[0].writable, null);
});

test("hidden attributes are left out; text values become badges", () => {
  const hood = buildNeighborhood(snap({
    out: [
      { uid: "h1", attribute: "Hidden", source: source("s1", "Hidden:: [[Secret]]"), values: [page("secret", "Secret")], labels: [] },
      { uid: "h2", attribute: "Status", source: source("s2", "Status:: Active"), values: [{ uid: "v-h2", text: "Active" }], labels: [] },
    ],
  }));
  assert.deepEqual(hood.nodes, []);
  assert.deepEqual(hood.center.badges, [{ attribute: "Status", text: "Active" }]);
  const quiet = buildNeighborhood(snap({
    out: [{ uid: "h2", attribute: "Status", source: source("s2", "Status:: Active"), values: [{ uid: "v-h2", text: "Active" }], labels: [] }],
  }), { badges: false });
  assert.deepEqual(quiet.center.badges, []);
});

test("attributes nested under a relation label its edge", () => {
  const hood = buildNeighborhood(snap({
    out: [{ uid: "h1", attribute: "Owner", source: source("s1", "Owner:: [[Jane]]"), values: [page("jane", "Jane")], labels: [{ attribute: "Role", text: "Lead" }] }],
  }));
  assert.equal(hood.nodes[0].label, "Owner · Role: Lead");
});

test("typed beats plain links, listed beats unlisted, and a two-way claim goes west", () => {
  const hood = buildNeighborhood(snap({
    outline: [block("b1", "Talk to [[Jane]] and [[Apollo]]", [page("jane", "Jane"), page("apollo", "Apollo")])],
    out: [
      { uid: "h1", attribute: "Parent", source: source("s1", "Parent:: [[Jane]]"), values: [page("jane", "Jane")], labels: [] },
      { uid: "h2", attribute: "Owner", source: source("s2", "Owner:: [[Jane]]"), values: [page("jane", "Jane")], labels: [] },
      { uid: "h3", attribute: "Works on", source: source("s3", "Works on:: [[Apollo]]"), values: [page("apollo", "Apollo")], labels: [] },
    ],
    in: [{ uid: "h4", attribute: "Owner", entity: page("apollo", "Apollo"), source: source("s4", "Owner:: [[Center]]", [], "apollo"), valueSourceUids: [], labels: [] }],
  }));
  assert.equal(zones(hood).jane, "north");
  assert.equal(zones(hood).apollo, "west");
  assert.equal(hood.nodes.find((node) => node.uid === "apollo").writable, null);
});

test("attribute names, macro names, and class tags are not links", () => {
  const hood = buildNeighborhood(snap({
    outline: [
      block("b1", "{{[[TODO]]}} call [[Jane]] #.urgent", [page("todo", "TODO"), page("jane", "Jane"), page("urgent", ".urgent")]),
      block("b2", "Status:: Active", [page("status", "Status")]),
      block("b3", "Notes:: met [[Bob]] today", [page("notes", "Notes"), page("bob", "Bob")]),
    ],
  }));
  assert.deepEqual(zones(hood), { jane: "south", bob: "south" });
});

test("values listed as children of a bare attribute are typed, not links", () => {
  const children = [{ uid: "v1", string: "[[urgent]]", order: 0 }, { uid: "v2", string: "[[backend]]", order: 1 }];
  const hood = buildNeighborhood(snap({
    outline: [block("s1", "Tags::", [page("tags", "Tags")], [
      block("v1", "[[urgent]]", [page("u", "urgent")]),
      block("v2", "[[backend]]", [page("b", "backend")]),
    ])],
    out: [{ uid: "h1", attribute: "Tags", source: source("s1", "Tags::", children), values: [page("u", "urgent"), page("b", "backend")], labels: [] }],
  }));
  assert.deepEqual(zones(hood), { b: "south", u: "south" });
  assert.ok(hood.nodes.every((node) => node.evidence.every((item) => item.kind === "typed")));
});

test("a block that makes an inbound harc is not also a linked reference", () => {
  const hood = buildNeighborhood(snap({
    in: [{ uid: "h1", attribute: "Owner", entity: page("apollo", "Apollo"), source: source("s1", "Owner::", [], "apollo"), valueSourceUids: ["v1"], labels: [] }],
    mentions: [{ uid: "v1", string: "[[Center]]", page: page("apollo", "Apollo"), refs: [page("c", "Center")] }],
  }));
  assert.equal(hood.nodes.length, 1);
  assert.ok(hood.nodes[0].evidence.every((item) => item.kind === "typed"));
});

test("siblings come from shared parents", () => {
  const hood = buildNeighborhood(snap({
    out: [{ uid: "h1", attribute: "Parent", source: source("s1", "Parent:: [[Up]]"), values: [page("up", "Up")], labels: [] }],
    mentions: [{ uid: "m1", string: "Met [[Center]] and [[Jane]]", page: page("d", "Daily"), refs: [page("c", "Center"), page("jane", "Jane")] }],
    peers: [{
      parentUid: "up",
      incoming: [{ attribute: "Parent", entity: page("s", "Sib") }, { attribute: "Owner", entity: page("x", "Not a sibling") }],
      outgoing: [{ attribute: "Child", value: page("t", "Other") }, { attribute: "Friend", value: page("f", "Friend of up") }],
    }],
  }));
  const siblings = hood.nodes.filter((node) => node.zone === "siblings");
  assert.deepEqual(siblings.map((node) => [node.uid, node.via]).sort(), [["jane", "d"], ["s", "up"], ["t", "up"]]);
  const off = buildNeighborhood(snap({
    mentions: [{ uid: "m1", string: "Met [[Center]] and [[Jane]]", page: page("d", "Daily"), refs: [page("c", "Center"), page("jane", "Jane")] }],
  }), { siblings: false });
  assert.deepEqual(zones(off), { d: "north" });
});

test("each side keeps its limit and reports what it holds back", () => {
  const mentions = Array.from({ length: 15 }, (_, index) => ({
    uid: `m${index}`,
    string: "[[Center]]",
    page: page(`p${String(index).padStart(2, "0")}`, `Page ${String(index).padStart(2, "0")}`),
    refs: [page("c", "Center")],
  }));
  const hood = buildNeighborhood(snap({ mentions }), { maxPerZone: 12 });
  assert.equal(hood.nodes.length, 12);
  assert.deepEqual(hood.overflow, { north: { shown: 12, total: 15 } });
  assert.equal(hood.nodes[0].title, "Page 00");
  const all = buildNeighborhood(snap({ mentions }), { maxPerZone: 12 }, { expanded: new Set(["north"]) });
  assert.equal(all.nodes.length, 15);
  assert.deepEqual(all.overflow, { north: { shown: 15, total: 15 } });
});

test("two south links sort by the model and copy alias and times", () => {
  const links = (alpha, bravo, extra = {}) => snap({
    outline: [block("b1", "See [[Alpha]] and [[Bravo]]", [alpha, bravo])],
    ...extra,
  });
  const titles = (hood) => hood.nodes.map((node) => node.title);

  const plain = buildNeighborhood(links(page("a", "Alpha"), page("b", "Bravo")));
  assert.deepEqual(titles(plain), ["Alpha", "Bravo"]);
  assert.equal(plain.center.title, "Center");
  assert.equal(plain.settings.sort, "connections");

  const edited = buildNeighborhood(links(
    page("a", "Alpha", { editTime: 10 }),
    page("b", "Bravo", { editTime: 20 }),
  ), { sort: "edited" });
  assert.deepEqual(titles(edited), ["Bravo", "Alpha"]);
  assert.equal(edited.nodes.find((node) => node.uid === "b").editTime, 20);
  assert.equal(edited.nodes.find((node) => node.uid === "a").editTime, 10);
  assert.equal(edited.nodes.find((node) => node.uid === "a").createTime, 0);
  assert.equal(edited.center.title, "Center");

  const named = buildNeighborhood(links(
    page("a", "Alpha", { nameAlias: "Zed" }),
    page("b", "Bravo"),
  ), { sort: "name" });
  assert.deepEqual(titles(named), ["Bravo", "Alpha"]);
  assert.equal(named.nodes.find((node) => node.uid === "a").alias, "Zed");
  assert.equal(named.center.title, "Center");

  const nope = buildNeighborhood(links(
    page("a", "Alpha", { editTime: 10, nameAlias: "Zed" }),
    page("b", "Bravo", { editTime: 20 }),
  ), { sort: "nope" });
  assert.deepEqual(titles(nope), ["Alpha", "Bravo"]);
  assert.equal(nope.settings.sort, "connections");
  assert.equal(nope.center.title, "Center");

  const fromSource = buildNeighborhood(links(
    page("a", "Alpha"),
    page("b", "Bravo"),
    { aliases: { a: "From source" } },
  ));
  assert.equal(fromSource.nodes.find((node) => node.uid === "a").alias, "From source");
});

test("a block center sits under its page and parent block, with sibling blocks", () => {
  const hood = buildNeighborhood(snap({
    center: {
      uid: "blk",
      kind: "block",
      string: "Do [[X]] **today**",
      page: page("pg", "Project"),
      parent: { uid: "par", string: "Tasks" },
      siblings: [{ uid: "sib", string: "Another task", order: 1 }],
    },
  }));
  assert.equal(hood.center.title, "Do X today");
  assert.deepEqual(zones(hood), { par: "north", pg: "north", sib: "siblings" });
  assert.equal(hood.nodes.find((node) => node.uid === "sib").via, "par");
});

test("namespaces give a parent, children, and siblings", () => {
  const hood = buildNeighborhood(snap({
    center: { uid: "c", kind: "page", title: "Projects/Apollo" },
    namespace: {
      parent: page("projects", "Projects"),
      children: [page("apollo-docs", "Projects/Apollo/Docs")],
      siblings: [page("gemini", "Projects/Gemini")],
    },
  }));
  assert.deepEqual(zones(hood), { projects: "north", "apollo-docs": "south", gemini: "siblings" });
});

test("roleOf is case-insensitive and hidden wins", () => {
  const settings = modelSettings({ hidden: "Owner" });
  assert.deepEqual(roleOf("part of", settings), { role: "parent", explicit: true });
  assert.equal(roleOf("owner", settings), null);
  assert.deepEqual(roleOf("Mood", settings), { role: "child", explicit: false });
});

test("typedParentUids lists pages reached through parent edges", () => {
  const uids = typedParentUids(snap({
    out: [{ uid: "h1", attribute: "Parent", source: null, values: [page("up", "Up"), { uid: "v", text: "x" }], labels: [] }],
    in: [{ uid: "h2", attribute: "Child", entity: page("mom", "Mom"), source: null, valueSourceUids: [], labels: [] }],
  }), {});
  assert.deepEqual(uids, ["up", "mom"]);
});

test("the outline rows carry depth and child counts", () => {
  const hood = buildNeighborhood(snap({
    outline: [block("a", "Top", [], [block("b", "Nested", [])]), block("c2", "Second", [])],
  }));
  assert.deepEqual(hood.outline.map((row) => [row.uid, row.depth, row.childCount, row.parentUid]), [
    ["a", 0, 1, null],
    ["b", 1, 0, "a"],
    ["c2", 0, 0, null],
  ]);
  assert.equal(hood.outlineIndex.get("b").parentUid, "a");
});

test("isDrawingLike matches Excalidraw and Plexus region macros only", () => {
  assert.equal(isDrawingLike({ string: "{{[[excalidraw]]}}" }), true);
  assert.equal(isDrawingLike({ string: "{{excalidraw}}" }), true);
  assert.equal(isDrawingLike({ string: "  {{[[plexus-region]]: abc}}" }), true);
  assert.equal(isDrawingLike({ string: "see {{[[excalidraw]]}}" }), false);
  assert.equal(isDrawingLike({ string: "plain" }), false);
  assert.equal(isDrawingLike({ title: "Page" }), false);
  assert.equal(isDrawingLike(null), false);
});

test("sibling nodes keep their block string so drawings and regions are drawing-like", () => {
  const hood = buildNeighborhood(snap({
    center: {
      uid: "r1",
      kind: "block",
      string: "{{[[plexus-region]]: abc}}",
      page: page("pg", "Drawing"),
      parent: { uid: "par", string: "{{[[plexus-regions]]}}" },
      siblings: [
        { uid: "d1", string: "{{[[excalidraw]]}}", order: 1 },
        { uid: "r2", string: "{{[[plexus-region]]: def}} Filler", order: 2 },
      ],
    },
  }));
  const d1 = hood.nodes.find((n) => n.uid === "d1");
  const r2 = hood.nodes.find((n) => n.uid === "r2");
  assert.equal(d1.zone, "siblings");
  assert.equal(isDrawingLike(d1), true);
  assert.equal(isDrawingLike(r2), true);
});

test("region center and drawing/region outline rows show stripped titles", () => {
  const hood = buildNeighborhood(snap({
    center: {
      uid: "r1",
      kind: "block",
      string: "{{[[plexus-region]]: k=imgrect d=abc i=0 f=0.1,0.2,0.3,0.4}} Image region",
      page: page("pg", "Drawing"),
      parent: null,
      siblings: [],
    },
    outline: [
      block("o1", "{{[[excalidraw]]}} {{-: Text elements in drawing: a ; b }}"),
      block("o2", "{{[[plexus-region]]: k=area d=x ids=a}} Tail"),
    ],
  }));
  assert.equal(hood.center.title, "Image region");
  const texts = hood.outline.map((r) => r.text);
  assert.deepEqual(texts, ["Drawing: a", "Tail"]);
});

test("regionLabel resolver names region nodes, outline rows and the centre; falls back to the stripped caption", () => {
  const calls = [];
  const labels = { r2: "Tail rotor · area", o2: "Outline label", r1: "Centre label" };
  const snapshot = () => snap({
    center: {
      uid: "r1",
      kind: "block",
      string: "{{[[plexus-region]]: k=area d=abc ids=a}}",
      page: page("pg", "Drawing"),
      parent: null,
      siblings: [
        { uid: "r2", string: "{{[[plexus-region]]: k=area d=abc ids=b}}", order: 1 },
        { uid: "r3", string: "{{[[plexus-region]]: k=area d=abc ids=c}} Kept", order: 2 },
      ],
    },
    outline: [block("o2", "{{[[plexus-region]]: k=area d=x ids=a}} Tail")],
  });
  const hood = buildNeighborhood(snapshot(), {}, {
    regionLabel: (uid, string) => { calls.push(uid); return uid === "r3" ? "" : labels[uid] ?? null; },
  });
  assert.equal(hood.center.title, "Centre label");
  assert.equal(hood.nodes.find((n) => n.uid === "r2").title, "Tail rotor · area");
  assert.equal(hood.nodes.find((n) => n.uid === "r3").title, "Kept");
  assert.equal(hood.outline[0].text, "Outline label");
  const thrown = buildNeighborhood(snapshot(), {}, { regionLabel: () => { throw new Error("boom"); } });
  assert.equal(thrown.center.title, "Region");
  assert.equal(thrown.nodes.find((n) => n.uid === "r2").title, "Region");
  const capped = buildNeighborhood(snapshot(), {}, { regionLabel: () => "x".repeat(200) });
  assert.equal(capped.outline[0].text.length, 72);
});

test("plexusRegionLabels: loaded gives labels, unloaded and v2 entries give none, one call per owner", () => {
  const str = "{{[[plexus-region]]: k=area d=abc ids=a}}";
  let calls = 0;
  const api = { regionsOf: (owner) => { calls += 1; return [{ uid: "r1", kind: "area", caption: "", label: "Wing · area" }, { uid: "r2", kind: "area", caption: "" }]; } };
  const resolve = plexusRegionLabels(api);
  assert.equal(resolve("r1", str), "Wing · area");
  assert.equal(resolve("r2", str), null);
  assert.equal(resolve("r9", str), null);
  assert.equal(calls, 1);
  assert.equal(plexusRegionLabels(undefined), null);
  assert.equal(plexusRegionLabels({}), null);
  const boom = plexusRegionLabels({ regionsOf: () => { throw new Error("x"); } });
  assert.equal(boom("r1", str), null);
  const hood = buildNeighborhood(snap({ center: { uid: "r1", kind: "block", string: str, page: page("pg", "D"), parent: null, siblings: [] } }), {}, { regionLabel: plexusRegionLabels(undefined) });
  assert.equal(hood.center.title, "Region");
});

test("plexusKind separates regions from drawings", () => {
  assert.equal(plexusKind({ string: "{{[[plexus-region]]: abc}}" }), "region");
  assert.equal(plexusKind({ string: " {{[[excalidraw]]}}" }), "drawing");
  assert.equal(plexusKind({ string: "plain" }), null);
  assert.equal(plexusKind(null), null);
});

test("outline rows and a block centre carry their plexus kind", () => {
  const hood = buildNeighborhood(snap({
    center: { uid: "c", kind: "block", string: "{{[[plexus-region]]: r}}", page: page("p", "P") },
    outline: [{ uid: "a", string: "{{[[excalidraw]]}}" }, { uid: "b", string: "text" }],
  }), modelSettings({}));
  assert.equal(hood.center.plexus, "region");
  assert.deepEqual(hood.outline.map((row) => row.plexus), ["drawing", null]);
});

test("plexusOpenPlan closes for regions and main-window opens only", () => {
  const api = { apiVersion: 2, open() {} };
  assert.deepEqual(plexusOpenPlan(api, "region", true), { closeFirst: true });
  assert.deepEqual(plexusOpenPlan(api, "region", false), { closeFirst: true });
  assert.deepEqual(plexusOpenPlan(api, "drawing", true), { closeFirst: false });
  assert.deepEqual(plexusOpenPlan(api, "drawing", false), { closeFirst: true });
  assert.equal(plexusOpenPlan(api, null, true), null);
  assert.equal(plexusOpenPlan(null, "region", true), null);
  assert.equal(plexusOpenPlan({ apiVersion: 1, open() {} }, "region", true), null);
  assert.equal(plexusOpenPlan({ apiVersion: 3 }, "region", true), null);
});

function openerRig({ plexus, kind = "region" } = {}) {
  const log = [];
  const errors = [];
  const orig = console.error;
  console.error = (...a) => errors.push(a);
  const host = {
    openInSidebar: async (uid, k) => { log.push(["host:sidebar", uid, k]); },
    openInMain: async (uid, k) => { log.push(["host:main", uid, k]); },
  };
  const opener = createPlexusOpener({ plexus: () => plexus?.(log), close: () => log.push(["close"]), host, plexusKindOf: () => kind, nodeKind: () => "block" });
  return { log, errors, opener, restore: () => { console.error = orig; } };
}
const fakePlexus = (open) => (log) => ({ apiVersion: 4, open: (uid, o) => { log.push(["open", uid, o]); return open(); } });

test("opener: a region in the sidebar closes the overlay before RoamPlexus.open", async () => {
  const r = openerRig({ plexus: fakePlexus(async () => {}) });
  try {
    await r.opener.openSidebar("u1");
    assert.deepEqual(r.log, [["close"], ["open", "u1", { sidebar: true }]]);
  } finally { r.restore(); }
});

test("opener: a drawing in the sidebar keeps the overlay open", async () => {
  const r = openerRig({ plexus: fakePlexus(async () => {}), kind: "drawing" });
  try {
    await r.opener.openSidebar("u1");
    assert.deepEqual(r.log, [["open", "u1", { sidebar: true }]]);
    await r.opener.openMain("u1");
    assert.deepEqual(r.log.slice(1), [["close"], ["open", "u1", { sidebar: false }]]);
  } finally { r.restore(); }
});

test("opener: without Plexus the host opens, and main closes the overlay once", async () => {
  const r = openerRig({ plexus: undefined });
  try {
    await r.opener.openSidebar("u1");
    await r.opener.openMain("u1");
    assert.deepEqual(r.log, [["host:sidebar", "u1", "block"], ["close"], ["host:main", "u1", "block"]]);
  } finally { r.restore(); }
});

test("opener: a synchronous throw from open falls back to the host", async () => {
  const r = openerRig({ plexus: fakePlexus(() => { throw new Error("boom"); }) });
  try {
    await r.opener.openSidebar("u1");
    assert.deepEqual(r.log.at(-1), ["host:sidebar", "u1", "block"]);
    assert.equal(r.errors.length, 1);
    await r.opener.openMain("u2");
    assert.deepEqual(r.log.at(-1), ["host:main", "u2", "block"]);
  } finally { r.restore(); }
});

test("drawingLinkEdges drops empty uids, keeps the first text, and caps at 50", () => {
  assert.deepEqual(drawingLinkEdges([
    { uid: "", text: "drop" },
    { uid: "   ", text: "blank" },
    null,
    { text: "missing" },
    { uid: null, text: "null" },
    { uid: 12, text: "number" },
    { uid: "a", text: "first", extra: "no" },
    { uid: "a", text: "second" },
    { uid: "b", text: "bee" },
    { uid: "  c  ", text: "see" },
  ]), [
    { uid: "a", text: "first" },
    { uid: "b", text: "bee" },
    { uid: "  c  ", text: "see" },
  ]);
  assert.deepEqual(drawingLinkEdges([{ uid: "a", text: "" }, { uid: "a", text: "later" }]), [{ uid: "a", text: "" }]);
  assert.deepEqual(drawingLinkEdges([{ uid: "a" }]), [{ uid: "a", text: "" }]);
  const many = [{ uid: "a", text: "kept" }];
  for (let i = 0; i < 80; i += 1) many.push({ uid: "a", text: "later" }, { uid: `u${i}`, text: `t${i}` }, { uid: "", text: "x" });
  const edges = drawingLinkEdges(many);
  assert.equal(edges.length, 50);
  assert.deepEqual(edges[0], { uid: "a", text: "kept" });
  assert.deepEqual(edges[49], { uid: "u48", text: "t48" });
  assert.equal(edges.some((edge) => edge.uid === "u49"), false);
  assert.deepEqual(drawingLinkEdges(null), []);
  assert.deepEqual(drawingLinkEdges(undefined), []);
  assert.deepEqual(drawingLinkEdges(), []);
  assert.deepEqual(drawingLinkEdges({ uid: "a", text: "no" }), []);
});

test("opener: a rejected open is logged only, with no host fallback", async () => {
  const r = openerRig({ plexus: fakePlexus(() => Promise.reject(new Error("nope"))) });
  try {
    await r.opener.openSidebar("u1");
    assert.equal(r.log.some((e) => String(e[0]).startsWith("host:")), false);
    assert.equal(r.errors.length, 1);
    assert.equal(r.errors[0][0], "[compass] open");
  } finally { r.restore(); }
});

test("modelSettings builds ontology pairs, keeps plain role lists unchanged, and stays idempotent", () => {
  const defaults = modelSettings({});
  assert.deepEqual(defaults.lists.parent, [
    "Parent", "Up", "Part of", "Is a", "Type", "Category", "Project", "BT_attrProject",
  ]);
  assert.deepEqual(defaults.lists.child, ["Child", "Has part", "Contains"]);
  assert.equal(defaults.pairs.get("parent"), "Child");
  assert.equal(defaults.pairs.get("child"), "Parent");
  assert.equal(defaults.pairs.get("previous"), "Next");
  assert.equal(defaults.pairs.get("next"), "Previous");

  const paired = modelSettings({ parent: "Guide|Explains, Parent", child: "Child, Has part" });
  assert.deepEqual(paired.lists.parent, ["Guide", "Parent"]);
  assert.deepEqual(paired.lists.child, ["Child", "Has part", "Explains"]);
  assert.equal(paired.pairs.get("guide"), "Explains");
  assert.equal(paired.pairs.get("explains"), "Guide");
  assert.deepEqual(roleOf("explains", paired), { role: "child", explicit: true });

  const again = modelSettings(paired);
  assert.deepEqual(again.lists, paired.lists);
  assert.deepEqual([...again.pairs], [...paired.pairs]);
});

test("paired fields flip incoming captions and edge labels while preserving raw evidence attributes", () => {
  const settings = { parent: "Guide|Explains, Parent" };

  const fromAuthor = buildNeighborhood(snap({
    center: { uid: "t2", kind: "page", title: "Task Two" },
    out: [{
      uid: "h-out",
      attribute: "Guide",
      source: source("s-guide", "Guide:: [[Programs]]", [], "t2"),
      values: [page("prog", "Programs")],
      labels: [],
    }],
  }), settings);
  const programs = fromAuthor.nodes.find((node) => node.uid === "prog");
  assert.equal(programs.zone, "north");
  assert.equal(programs.label, "Guide");
  assert.equal(programs.evidence[0].attribute, "Guide");
  assert.equal(programs.evidence[0].caption, "Guide");

  const fromTarget = buildNeighborhood(snap({
    center: { uid: "prog", kind: "page", title: "Programs" },
    in: [{
      uid: "h-in",
      attribute: "Guide",
      entity: page("t2", "Task Two"),
      source: source("s-guide", "Guide:: [[Programs]]", [], "t2"),
      valueSourceUids: ["s-guide"],
      labels: [{ attribute: "Scope", text: "Core" }],
    }],
  }), settings);
  const taskTwo = fromTarget.nodes.find((node) => node.uid === "t2");
  assert.equal(taskTwo.zone, "south");
  assert.equal(taskTwo.label, "Explains · Scope: Core");
  assert.equal(taskTwo.evidence[0].attribute, "Guide");
  assert.equal(taskTwo.evidence[0].caption, "Explains");
  assert.equal(taskTwo.writable.attribute, "Guide");
  assert.equal(taskTwo.writable.caption, "Explains");

  const builtins = buildNeighborhood(snap({
    in: [
      {
        uid: "h-par",
        attribute: "Parent",
        entity: page("kid", "Subproject"),
        source: source("s-par", "Parent:: [[Center]]", [], "kid"),
        valueSourceUids: [],
        labels: [],
      },
      {
        uid: "h-prev",
        attribute: "Previous",
        entity: page("step2", "Step Two"),
        source: source("s-prev", "Previous:: [[Center]]", [], "step2"),
        valueSourceUids: [],
        labels: [],
      },
    ],
  }));
  const sub = builtins.nodes.find((node) => node.uid === "kid");
  const step = builtins.nodes.find((node) => node.uid === "step2");
  assert.equal(sub.zone, "south");
  assert.equal(sub.label, "Child");
  assert.equal(sub.evidence[0].attribute, "Parent");
  assert.equal(step.zone, "east");
  assert.equal(step.label, "Next");
  assert.equal(step.evidence[0].attribute, "Previous");
});

test("referenced and linked blocks resolve two levels of reference text through host normalization and buildNeighborhood", () => {
  const b3Pulled = { ":block/uid": "b3", ":block/string": "Leaf" };
  const b2Pulled = { ":block/uid": "b2", ":block/string": "Task ((b3))", ":block/refs": [b3Pulled] };
  const b1Pulled = { ":block/uid": "b1", ":block/string": "Slot ((b2))", ":block/refs": [b2Pulled] };

  // 1. Outline block `See ((b1))` -> neighbor b1 resolves two levels of its own refs to `Slot Task Leaf`.
  const outline = normalizeOutline({
    ":block/children": [{
      ":block/uid": "o1",
      ":block/string": "See ((b1))",
      ":block/order": 0,
      ":block/refs": [b1Pulled],
    }],
  });
  const outlineHood = buildNeighborhood(snap({ outline }));
  const outlineB1 = outlineHood.nodes.find((node) => node.uid === "b1");
  assert.equal(outlineB1?.title, "Slot Task Leaf");

  // 2. Center block `See ((b1))` carries b1 -> b2 -> b3 through normalizeCenter into refMap so neighbor b1 reads `Slot Task Leaf`
  // even when the neighbor path itself only carried a shallow b1 entity.
  const center = normalizeCenter({
    ":block/uid": "c0",
    ":block/string": "See ((b1))",
    ":block/page": { ":block/uid": "pg", ":node/title": "Page" },
    ":block/_children": [{ ":block/uid": "pg", ":node/title": "Page" }],
    ":block/refs": [b1Pulled],
  }, "c0");
  const centerHood = buildNeighborhood(snap({
    center,
    mentions: [{
      uid: "co1",
      string: "Co ((c0)) ((b1))",
      page: page("p-co", "Co Page"),
      refs: [{ uid: "c0", string: "See ((b1))" }, { uid: "b1", string: "Slot ((b2))" }],
    }],
  }));
  const centerB1 = centerHood.nodes.find((node) => node.uid === "b1");
  assert.equal(centerB1?.title, "Slot Task Leaf");

  // 3. Linked-reference block `Meeting ((b1))` with b1 = `Slot ((b2))`, b2 = `Task`:
  // :block/_refs pulls one nested level below b1, so co-mentioned sibling b1 resolves to `Slot Task`
  // and `m1` itself (when labelled via the snapshot's refMap) resolves two levels to `Meeting Slot Task`.
  const mentions = normalizeMentions([{
    ":block/uid": "m1",
    ":block/string": "Meeting ((b1)) [[Center]]",
    ":block/page": { ":block/uid": "p-notes", ":node/title": "Notes" },
    ":block/refs": [
      { ":block/uid": "c", ":node/title": "Center" },
      {
        ":block/uid": "b1",
        ":block/string": "Slot ((b2))",
        ":block/refs": [{ ":block/uid": "b2", ":block/string": "Task" }],
      },
    ],
  }]);
  const mentionHood = buildNeighborhood(snap({
    mentions,
    outline: [block("o-ref-m1", "Ref ((m1))", [{ uid: "m1", string: "Meeting ((b1))" }])],
  }));
  const mentionB1 = mentionHood.nodes.find((node) => node.uid === "b1");
  const mentionM1 = mentionHood.nodes.find((node) => node.uid === "m1");
  assert.equal(mentionB1?.title, "Slot Task");
  assert.equal(mentionM1?.title, "Meeting Slot Task");
});

test("center attribute badge does not expand its own source block reference", () => {
  const hood = buildNeighborhood(snap({
    out: [{
      uid: "h-self",
      attribute: "Status",
      source: source("b-self", "Status:: Loop ((b-self))"),
      values: [{ uid: "v-self", text: "Loop ((b-self))" }],
      labels: [],
    }],
  }));
  assert.deepEqual(hood.center.badges, [{ attribute: "Status", text: "Loop (( ))" }]);
});

test("center badge resolves inline block references from an attribute block outside the center outline", () => {
  const out = normalizeOut([{
    ":block/uid": "h-ext",
    ":harc/a": [{ ":node/title": "Status" }],
    ":harc/a-source": [{
      ":block/uid": "b-daily-status",
      ":block/string": "Status:: Waiting on ((b1))",
      ":block/order": 0,
      ":block/_children": [{ ":block/uid": "b-daily-alpha" }],
      ":block/refs": [{ ":block/uid": "b1", ":block/string": "Subtask B" }],
    }],
    ":harc/v": [{ ":block/uid": "v-ext", ":harc/v-string": "Waiting on ((b1))" }],
    ":harc/_e": [],
  }]);
  const hood = buildNeighborhood(snap({
    center: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    outline: [],
    out,
  }));
  assert.deepEqual(hood.center.badges, [{
    attribute: "Status",
    text: "Waiting on Subtask B",
    parts: [
      { text: "Waiting on " },
      { text: "Subtask B", ref: true },
    ],
  }]);
});

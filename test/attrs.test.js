import assert from "node:assert/strict";
import test from "node:test";

import { CENTER_PULL, createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import {
  deriveAssertions,
  deriveBlockAssertion,
  deriveEntityAssertions,
  isProxyAttribute,
  resolveEntity,
  singleRefTarget,
  stripClassTags,
} from "../src/model/attrs.js";
import { modelSettings } from "../src/model/neighborhood.js";
import { createFakeHost, createFakeRoamApi, createGraph } from "./harness/fixture.js";

// ---- Part 1: Pure attribute derivation rules (one test per rule, failing if removed) ----

test("rule: attribute block syntax and one-level-deep attribute name resolution", () => {
  const page = { uid: "p1", title: "Page" };
  const target = { uid: "p-val", title: "Target" };
  const nestedAttr = {
    uid: "b-nested",
    string: "[[hello [[world]]]]:: [[Target]]",
    order: 0,
    parent: page,
    refs: [
      { uid: "p-hw", title: "hello [[world]]" },
      { uid: "p-w", title: "world" },
      target,
    ],
    children: [],
  };
  const assertion = deriveBlockAssertion(nestedAttr);
  assert.ok(assertion);
  assert.equal(assertion.attribute, "hello [[world]]");
  assert.notEqual(assertion.attribute, "world");
  assert.deepEqual(assertion.values, [{ uid: "p-val", title: "Target" }]);

  // Plain text and macro-prefixed blocks are not attribute blocks.
  assert.equal(deriveBlockAssertion({ uid: "b-plain", string: "Just a note", parent: page }), null);
  assert.equal(deriveBlockAssertion({ uid: "b-macro", string: "{{[[TODO]]}} Owner:: [[Target]]", parent: page }), null);
});

test("rule: normal parent is the entity, keeping entitySources", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const block = { uid: "b-status", string: "Status:: Active", order: 0, parent: page, children: [] };
  const onPage = deriveBlockAssertion(block);
  assert.deepEqual(onPage.entity, { uid: "p-apollo", title: "Project Apollo" });
  assert.deepEqual(onPage.entitySources, ["p-apollo"]);

  const parentBlock = { uid: "b-note", string: "Meeting notes", order: 0, parent: page };
  const onBlock = deriveBlockAssertion({ uid: "b-s2", string: "Status:: Draft", order: 0, parent: parentBlock, children: [] });
  assert.deepEqual(onBlock.entity, { uid: "b-note", string: "Meeting notes" });
  assert.deepEqual(onBlock.entitySources, ["b-note"]);
});

test("rule: single-reference parent proxies entity while preserving e-source, ignoring class tags", () => {
  const apollo = { uid: "p-apollo", title: "Project Apollo" };
  const refParent = {
    uid: "b-daily-ref",
    string: "[[Project Apollo]] #.daily #[[.accent]]",
    order: 0,
    refs: [apollo, { uid: "p-cls", title: ".daily" }],
  };
  const attr = { uid: "b-status", string: "Status:: Active", order: 0, parent: refParent, children: [] };
  const assertion = deriveBlockAssertion(attr);
  assert.deepEqual(assertion.entity, { uid: "p-apollo", title: "Project Apollo" });
  assert.deepEqual(assertion.entitySources, ["b-daily-ref"]);
  assert.equal(assertion.source.parentUid, "b-daily-ref");

  // Single block-ref parent proxies to the referenced block.
  const targetBlk = { uid: "b-target", string: "Target bullet" };
  const blkRefParent = { uid: "b-ref-blk", string: "((b-target))", refs: [targetBlk] };
  assert.deepEqual(singleRefTarget(blkRefParent), { uid: "b-target", string: "Target bullet" });

  // Two refs or ref + text must NOT proxy.
  const twoRefParent = {
    uid: "b-two",
    string: "[[Project Apollo]] [[Other]]",
    refs: [apollo, { uid: "p-other", title: "Other" }],
  };
  assert.equal(singleRefTarget(twoRefParent), null);
  assert.deepEqual(deriveBlockAssertion({ uid: "b-a2", string: "Status:: Active", parent: twoRefParent }).entity.uid, "b-two");

  const textRefParent = { uid: "b-txt", string: "About [[Project Apollo]]", refs: [apollo] };
  assert.equal(singleRefTarget(textRefParent), null);
});

test("rule: roam/meta:: is always a pass-through and ignores its inline tail", () => {
  const page = {
    uid: "p-apollo",
    title: "Project Apollo",
    children: [
      {
        uid: "b-meta",
        string: "roam/meta:: [[Ignored]] some annotation",
        order: 0,
        refs: [{ uid: "p-ign", title: "Ignored" }],
        children: [
          { uid: "b-status", string: "Status:: Active", order: 0, children: [] },
        ],
      },
    ],
  };
  const assertions = deriveAssertions(page);
  assert.equal(assertions.length, 1);
  assert.equal(assertions[0].attribute, "Status");
  assert.deepEqual(assertions[0].entity, { uid: "p-apollo", title: "Project Apollo" });
  assert.deepEqual(assertions[0].entitySources, ["b-meta", "p-apollo"]);
  assert.equal(isProxyAttribute("roam/meta"), true);
});

test("rule: :attr/proxy pages act as pass-throughs and pass-throughs can nest", () => {
  const page = {
    uid: "p-apollo",
    title: "Project Apollo",
    children: [
      {
        uid: "b-meta",
        string: "roam/meta::",
        order: 0,
        children: [
          {
            uid: "b-custom",
            string: "CustomProxy:: ignored tail",
            order: 0,
            children: [
              { uid: "b-prio", string: "Priority:: High", order: 0, children: [] },
            ],
          },
        ],
      },
    ],
  };
  const withProxy = deriveEntityAssertions(page, { proxyNames: new Set(["CustomProxy"]) });
  assert.equal(withProxy.length, 1);
  assert.equal(withProxy[0].attribute, "Priority");
  assert.deepEqual(withProxy[0].entity, { uid: "p-apollo", title: "Project Apollo" });
  assert.deepEqual(withProxy[0].entitySources, ["b-custom", "b-meta", "p-apollo"]);

  // Without CustomProxy in proxyNames, CustomProxy:: becomes a regular assertion and Priority:: becomes a label on it.
  const withoutProxy = deriveEntityAssertions(page);
  assert.equal(withoutProxy.length, 1);
  assert.equal(withoutProxy[0].attribute, "CustomProxy");
  assert.deepEqual(withoutProxy[0].labels, [{ attribute: "Priority", text: "High" }]);
});

test("rule: non-blank refs-only tail claims all referenced values and ignores non-attribute children", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const jane = { uid: "p-jane", title: "Jane" };
  const bob = { uid: "p-bob", title: "Bob" };
  const childPage = { uid: "p-ignored", title: "Ignored" };
  const block = {
    uid: "b-owner",
    string: "Owner:: [[Jane]] [[Bob]] #.team",
    order: 0,
    parent: page,
    refs: [jane, bob, { uid: "p-cls", title: ".team" }],
    children: [
      { uid: "b-sub", string: "[[Ignored]]", order: 0, refs: [childPage] },
    ],
  };
  const assertion = deriveBlockAssertion(block);
  assert.deepEqual(assertion.values, [jane, bob]);
  assert.deepEqual(assertion.valueSourceUids, ["b-owner"]);
});

test("rule: non-blank text tail creates one owned text value with class tags stripped and ignores non-attribute children", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const block = {
    uid: "b-status",
    string: "Status:: #.draft Active #[[.two words]] now",
    order: 0,
    parent: page,
    children: [
      { uid: "b-sub", string: "Sub-bullet not a value", order: 0 },
    ],
  };
  const assertion = deriveBlockAssertion(block);
  assert.deepEqual(assertion.values, [{ uid: "v-h-b-status", text: "Active now" }]);
  assert.deepEqual(assertion.valueSourceUids, ["b-status"]);
  assert.equal(stripClassTags(" Active #.draft "), "Active");
});

test("rule: blank or class-tag-only tail reads refs-only children (including multi-ref) and plain-text child blocks", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const a = { uid: "p-a", title: "Alpha" };
  const b = { uid: "p-b", title: "Beta" };
  const block = {
    uid: "b-tags",
    string: "Tags:: #.hidden",
    order: 0,
    parent: page,
    children: [
      { uid: "c-two", string: "[[Alpha]] [[Beta]] #.cls", order: 0, refs: [a, b] },
      { uid: "c-plain", string: "Plain text child", order: 1, refs: [] },
      { uid: "c-mixed", string: "See [[Alpha]] for context", order: 2, refs: [a] },
    ],
  };
  const assertion = deriveBlockAssertion(block);
  assert.deepEqual(assertion.values, [
    a,
    b,
    { uid: "c-plain", string: "Plain text child" },
    { uid: "c-mixed", string: "See [[Alpha]] for context", refs: [{ uid: "p-a" }] },
  ]);
  assert.deepEqual(assertion.valueSourceUids, ["c-two", "c-plain", "c-mixed"]);
});

test("rule: attribute children are never values and become labels on the relationship regardless of tail", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const jane = { uid: "p-jane", title: "Jane" };
  const lead = { uid: "p-lead", title: "Lead" };

  // Bare tail with value child + label child
  const bare = deriveBlockAssertion({
    uid: "b-bare",
    string: "Owner::",
    order: 0,
    parent: page,
    children: [
      { uid: "c-val", string: "[[Jane]]", order: 0, refs: [jane] },
      { uid: "c-lbl", string: "Role:: [[Lead]]", order: 1, refs: [lead] },
    ],
  });
  assert.deepEqual(bare.values, [jane]);
  assert.deepEqual(bare.labels, [{ attribute: "Role", text: "Lead" }]);

  // Text tail with label child nested inside roam/meta::
  const textWithLabel = deriveBlockAssertion({
    uid: "b-txt",
    string: "Summary:: Brief note",
    order: 1,
    parent: page,
    children: [
      { uid: "c-plain", string: "Sub note", order: 0 },
      {
        uid: "c-meta",
        string: "roam/meta::",
        order: 1,
        children: [{ uid: "c-since", string: "Since:: 2026", order: 0 }],
      },
    ],
  });
  assert.deepEqual(textWithLabel.values, [{ uid: "v-h-b-txt", text: "Brief note" }]);
  assert.deepEqual(textWithLabel.labels, [{ attribute: "Since", text: "2026" }]);

  // Standalone derivation of a nested attribute points :harc/e at the parent harc.
  const nested = deriveBlockAssertion({
    uid: "c-lbl",
    string: "Role:: [[Lead]]",
    order: 1,
    refs: [lead],
    parent: { uid: "b-bare", string: "Owner::", parent: page },
  });
  assert.equal(nested.isHarcEntity, true);
  assert.deepEqual(nested.entity, { uid: "h-b-bare" });
  assert.deepEqual(nested.entitySources, ["b-bare"]);
});

test("rule: empty attribute still exists with no values", () => {
  const page = { uid: "p-apollo", title: "Project Apollo" };
  const empty = deriveBlockAssertion({ uid: "b-empty", string: "EmptyAttr::", order: 0, parent: page, children: [] });
  assert.ok(empty);
  assert.equal(empty.attribute, "EmptyAttr");
  assert.deepEqual(empty.values, []);
  assert.deepEqual(empty.valueSourceUids, []);
  assert.deepEqual(empty.labels, []);
});

test("rule: resolveEntity walks pass-through under single-reference parent", () => {
  const apollo = { uid: "p-apollo", title: "Project Apollo" };
  const refBlock = { uid: "b-ref", string: "[[Project Apollo]]", refs: [apollo] };
  const metaBlock = { uid: "b-meta", string: "roam/meta::", parent: refBlock };
  const resolved = resolveEntity(metaBlock);
  assert.deepEqual(resolved.entity, apollo);
  assert.deepEqual(resolved.entitySources, ["b-meta", "b-ref"]);
});

// ---- Part 4: Differential test (harcs mode vs no-harcs mode on entire fixture graph) ----

test("differential: fixture graph snapshots match identically with harcs and without harcs for every page and block", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const noHarcHost = createFakeHost(graph, { harcs: false });
  const harcHost = createFakeHost(graph, { harcs: true });
  const settings = modelSettings({});

  // Confirm no-harcs mode genuinely returns no :harc/* keys and empty :harc queries.
  const rawPull = noHarcHost.roamApi.data.pull(CENTER_PULL, '[:block/uid "p-alpha"]');
  assert.equal(":harc/_e" in rawPull, false);
  assert.equal(":harc/_v" in rawPull, false);
  assert.deepEqual(noHarcHost.roamApi.data.q("[:find (count ?h) . :where [?h :harc/a _]]"), []);

  const harcPull = harcHost.roamApi.data.pull(CENTER_PULL, '[:block/uid "p-alpha"]');
  assert.ok(Array.isArray(harcPull[":harc/_e"]) && harcPull[":harc/_e"].length > 0);
  assert.ok(harcHost.roamApi.data.q("[:find (count ?h) . :where [?h :harc/a _]]") > 0);

  // Every single page in the fixture graph must match identically.
  for (const page of graph.pages) {
    const snapNoHarcs = noHarcHost.snapshot(page.uid, settings);
    const snapHarcs = harcHost.snapshot(page.uid, settings);
    assert.deepEqual(
      snapNoHarcs,
      snapHarcs,
      `snapshot mismatch for page ${page.uid} (${page.title})`,
    );
  }

  // Several blocks covering plain-text value children, single-ref parents, labels, and block-ref targets.
  const blockUids = [
    "b-meta-plain",
    "b-meta-owner",
    "b-meta-tagged",
    "b-meta-summary",
    "b-log-ref",
    "b-log-blk-ref",
    "b-alpha-c1",
    "b-alpha-owner",
    "b-sb-1",
    "b-sb-2",
    "b-tb-parent",
    "b-tb-slot",
  ];
  for (const uid of blockUids) {
    const snapNoHarcs = noHarcHost.snapshot(uid, settings);
    const snapHarcs = harcHost.snapshot(uid, settings);
    assert.deepEqual(snapNoHarcs, snapHarcs, `snapshot mismatch for block ${uid}`);
  }

  // Spot-check key derived assertions on Meta Demo and its plain-text value child.
  const metaSnap = noHarcHost.snapshot("p-meta-demo", settings);
  const byAttr = Object.fromEntries(metaSnap.out.map((item) => [item.attribute, item]));
  assert.deepEqual(byAttr.Status.values, [{ uid: "v-h-b-meta-status", text: "Active" }]);
  assert.deepEqual(byAttr.Priority.values, [{ uid: "v-h-b-meta-priority", text: "High" }]);
  assert.deepEqual(byAttr.Owner.values.map((v) => v.title), ["Bob", "Tag Alpha"]);
  assert.deepEqual(byAttr.Owner.labels, [{ attribute: "Role", text: "Lead" }]);
  assert.deepEqual(byAttr.EmptyAttr.values, []);
  assert.deepEqual(byAttr.Tagged.values.map((v) => v.title ?? v.string), ["Plain note value", "Tag Alpha", "Tag Beta"]);
  assert.deepEqual(byAttr.Tagged.labels, [{ attribute: "Note", text: "Nested label" }]);
  assert.deepEqual(byAttr.Summary.values, [{ uid: "v-h-b-meta-summary", text: "Brief text" }]);
  assert.deepEqual(byAttr.Summary.labels, [{ attribute: "Author", text: "Bob" }]);
  assert.deepEqual(byAttr["hello [[world]]"].values.map((v) => v.title), ["Tag Alpha"]);
  assert.deepEqual(byAttr.Reviewer.values.map((v) => v.title), ["Bob"]);

  const plainSnap = noHarcHost.snapshot("b-meta-plain", settings);
  assert.ok(plainSnap.in.some((item) => item.attribute === "Tagged" && item.entity.uid === "p-meta-demo"));
  assert.ok(plainSnap.out.some((item) => item.attribute === "Checked" && item.values[0]?.text === "Yes"));

  // Differential check for pageAttributes across all pages.
  const allPageUids = graph.pages.map((p) => p.uid);
  assert.deepEqual(noHarcHost.pageAttributes(allPageUids), harcHost.pageAttributes(allPageUids));

  // Differential check for attributeBlock (direct, roam/meta, :attr/proxy, single-ref parent).
  for (const [pageUid, attr] of [
    ["p-alpha", "child"],
    ["p-meta-demo", "status"],
    ["p-meta-demo", "priority"],
    ["p-meta-demo", "reviewer"],
  ]) {
    const a = noHarcHost.attributeBlock(pageUid, attr);
    const b = harcHost.attributeBlock(pageUid, attr);
    assert.ok(a, `expected attributeBlock(${pageUid}, ${attr}) to be found`);
    assert.deepEqual(a, b, `attributeBlock mismatch for ${pageUid} ${attr}`);
  }
});

// ---- Part 2: Partial harcs merging ----

test("merging: uses harc when present for a block and derives for blocks without harcs", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const fullHarcApi = createFakeRoamApi(graph, { harcs: true });
  const partialApi = {
    ...fullHarcApi,
    data: {
      ...fullHarcApi.data,
      pull(pattern, eid) {
        const res = fullHarcApi.data.pull(pattern, eid);
        if (res && Array.isArray(res[":harc/_e"])) {
          // Keep harc ONLY for b-alpha-parent (and give it a distinctive harc uid to prove the harc won),
          // drop all other harcs so they must be derived.
          res[":harc/_e"] = res[":harc/_e"]
            .filter((h) => h[":harc/a-source"]?.[0]?.[":block/uid"] === "b-alpha-parent")
            .map((h) => ({ ...h, ":block/uid": "real-harc-parent" }));
        }
        if (res && Array.isArray(res[":harc/_v"])) {
          res[":harc/_v"] = [];
        }
        return res;
      },
    },
  };

  const host = createHost({ lifecycle: createLifecycle(), api: partialApi });
  const snap = host.snapshot("p-alpha", modelSettings({}));
  const parent = snap.out.find((item) => item.source?.uid === "b-alpha-parent");
  const friend = snap.out.find((item) => item.source?.uid === "b-alpha-friend");
  assert.ok(parent);
  assert.ok(friend);
  // Harc won for b-alpha-parent (only once, not duplicated!).
  assert.equal(parent.uid, "real-harc-parent");
  assert.equal(snap.out.filter((item) => item.source?.uid === "b-alpha-parent").length, 1);
  // Derived filled in b-alpha-friend (which had no harc).
  assert.equal(friend.uid, "h-b-alpha-friend");
  assert.deepEqual(friend.values.map((v) => v.title), ["Project Beta"]);
});

// ---- Part 2: Hub-page call-count test (3,000 backlinks) ----

test("performance: 3,000-backlink hub page keeps API call count constant and bounded", () => {
  function measureHub(backlinkCount, kind) {
    const graph = createGraph(new Date(2026, 11, 15));
    const hubUid = graph.addPage("Hub Page", { uid: "p-hub" });
    const bulkChildren = [];
    for (let i = 0; i < backlinkCount; i += 1) {
      if (kind === "prose") {
        bulkChildren.push({
          uid: `b-bulk-${i}`,
          string: `Discussed [[Hub Page]] in note ${i}`,
          order: i,
          editTime: 1_700_000_000_000,
          createTime: 1_700_000_000_000,
          children: [],
        });
      } else {
        bulkChildren.push({
          uid: `b-bulk-${i}`,
          string: i % 2 === 0 ? "Parent:: [[Hub Page]]" : "[[Hub Page]]",
          order: i,
          editTime: 1_700_000_000_000,
          createTime: 1_700_000_000_000,
          children: [],
        });
      }
    }
    graph.pages.push({
      uid: "p-bulk",
      title: "Bulk Notes",
      editTime: 1_700_000_000_000,
      createTime: 1_700_000_000_000,
      children: bulkChildren,
    });
    const host = createFakeHost(graph, { harcs: false });
    host.roamApi.resetCounts();
    const snap = host.snapshot(hubUid, modelSettings({}));
    return { counts: { ...host.roamApi.counts }, snap };
  }

  const prose30 = measureHub(30, "prose");
  const prose3000 = measureHub(3000, "prose");
  assert.equal(prose3000.counts.pull, prose30.counts.pull, "prose pull count must not grow with backlinks");
  assert.equal(prose3000.counts.pull_many, prose30.counts.pull_many, "prose pull_many count must not grow with backlinks");
  assert.equal(prose30.counts.q, 2, "prose hub runs only proxy and namespace scalar queries");
  assert.equal(prose3000.counts.q, prose30.counts.q + 1, "prose q count grows only by the one backlink count query at the 1,000 cap");
  assert.equal(prose3000.counts.pull, 2, "prose hub runs center and outline pulls only");
  assert.equal(prose3000.counts.pull_many, 1, "prose mentions trigger only the alias pull_many and zero candidate pull_many calls");

  const ref30 = measureHub(30, "refs");
  const ref3000 = measureHub(3000, "refs");
  assert.equal(ref3000.counts.pull, ref30.counts.pull, "ref/attr pull count must not grow with backlinks");
  assert.equal(ref3000.counts.pull_many, ref30.counts.pull_many, "ref/attr pull_many count must not grow with backlinks");
  assert.equal(ref30.counts.q, 2, "ref/attr hub runs only proxy and namespace scalar queries");
  assert.equal(ref3000.counts.q, ref30.counts.q + 1, "ref/attr q count grows only by the one backlink count query at the 1,000 cap");
  assert.equal(ref3000.counts.pull, 2, "ref/attr hub runs center and outline pulls only");
  assert.equal(ref3000.counts.pull_many, 4, "ref/attr hub uses 4 bounded pull_many calls (candidates, incoming attrs, parents, aliases)");
  assert.ok(ref3000.snap.in.length > 0 && ref3000.snap.in.length <= 500, "incoming derived assertions are capped");
});

// ---- Part 3: Shape-aware writes, roam/meta creation, and post-write read-back check ----

test("writes: host.writeAttribute handles all 4 rows of the write table, roam/meta::, and single-ref parents", async () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph, { harcs: false });
  const settings = modelSettings({});

  // Row 1: refs-only tail -> append inline.
  const r1 = await host.writeAttribute({ centerUid: "p-alpha", attribute: "Friend", title: "Bob" });
  assert.deepEqual(r1, { ok: true });
  const alphaPage = graph.pages.find((p) => p.uid === "p-alpha");
  assert.equal(alphaPage.children.find((b) => b.uid === "b-alpha-friend").string, "Friend:: [[Project Beta]] [[Bob]]");

  // Row 2: blank tail with value children -> add a child block last, keeping existing children as values!
  const r2 = await host.writeAttribute({ centerUid: "p-alpha", attribute: "Child", title: "Bob" });
  assert.deepEqual(r2, { ok: true });
  const childBlk = alphaPage.children.find((b) => b.uid === "b-alpha-child");
  assert.equal(childBlk.string, "Child::");
  assert.deepEqual(childBlk.children.map((c) => c.string), ["[[Task One]]", "[[Task Two]]", "[[Task Three]]", "[[Bob]]"]);
  const alphaSnap = host.snapshot("p-alpha", settings);
  const childOut = alphaSnap.out.find((a) => a.attribute === "Child");
  assert.deepEqual(childOut.values.map((v) => v.title), ["Task One", "Task Two", "Task Three", "Bob"]);

  // Row 3: blank tail with no value children -> write inline.
  const r3 = await host.writeAttribute({ centerUid: "p-meta-demo", attribute: "emptyattr", title: "Bob" });
  assert.deepEqual(r3, { ok: true });
  const metaPage = graph.pages.find((p) => p.uid === "p-meta-demo");
  assert.equal(metaPage.children.find((b) => b.uid === "b-meta-empty").string, "EmptyAttr:: [[Bob]]");

  // Row 4: text tail -> leave untouched and create a new block right after it.
  const r4 = await host.writeAttribute({ centerUid: "p-meta-demo", attribute: "Summary", title: "Bob" });
  assert.deepEqual(r4, { ok: true });
  const summaryIdx = metaPage.children.findIndex((b) => b.uid === "b-meta-summary");
  assert.equal(metaPage.children[summaryIdx].string, "Summary:: Brief text #.tag");
  assert.equal(metaPage.children[summaryIdx + 1].string, "Summary:: [[Bob]]");

  // New attribute when page has roam/meta:: -> creates inside roam/meta::!
  const r5 = await host.writeAttribute({ centerUid: "p-meta-demo", attribute: "Sponsor", title: "Jane" });
  assert.deepEqual(r5, { ok: true });
  const metaWrap = metaPage.children.find((b) => b.uid === "b-meta-wrap");
  assert.ok(metaWrap.children.some((c) => c.string === "Sponsor:: [[Jane]]"));

  // Existing attribute reached via single-ref parent -> found case-insensitively and updated in place!
  const r6 = await host.writeAttribute({ centerUid: "p-meta-demo", attribute: "reviewer", title: "Jane" });
  assert.deepEqual(r6, { ok: true });
  const logPage = graph.pages.find((p) => p.uid === "p-meta-log");
  assert.equal(logPage.children[0].children[0].string, "Reviewer:: [[Bob]] [[Jane]]");
});

test("read-back check: returns unverified when add, move, unlink, or flip does not read back as intended", async () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const baseApi = createFakeRoamApi(graph, { harcs: false });
  // A sabotage API whose block write methods succeed silently without mutating the graph.
  const silentApi = {
    ...baseApi,
    data: {
      ...baseApi.data,
      block: {
        async create() {},
        async update() {},
        async move() {},
        async delete() {},
      },
    },
  };
  const host = createHost({ lifecycle: createLifecycle(), api: silentApi });

  // 1. Add does not read back
  const badAdd = await host.writeAttribute({ centerUid: "p-alpha", attribute: "Friend", title: "Bob" });
  assert.deepEqual(badAdd, { ok: false, reason: "unverified" });

  // 2. Move does not read back
  const badMove = await host.move({
    sourceUid: "b-alpha-friend",
    fromAttribute: "Friend",
    toAttribute: "Parent",
    value: { uid: "p-beta", title: "Project Beta" },
    expectedString: "Friend:: [[Project Beta]]",
  });
  assert.deepEqual(badMove, { ok: false, reason: "unverified" });

  // 3. Unlink does not read back
  const badUnlink = await host.applyPlan({
    lockUid: "b-alpha-friend",
    guards: [{ uid: "b-alpha-friend", string: "Friend:: [[Project Beta]]" }],
    ops: [{ op: "delete", uid: "b-alpha-friend" }],
    verify: {
      kind: "unlink",
      sourceUid: "b-alpha-friend",
      attribute: "Friend",
      value: { uid: "p-beta", title: "Project Beta" },
    },
  });
  assert.deepEqual(badUnlink, { ok: false, reason: "unverified" });

  // 4. Flip owner does not read back
  const badFlip = await host.applyPlan({
    lockUid: "b-alpha-parent",
    guards: [{ uid: "b-alpha-parent", string: "Parent:: [[Programs]]" }],
    ops: [
      { op: "create", parentUid: "p-programs", order: "last", string: "Child:: [[Project Alpha]]" },
      { op: "delete", uid: "b-alpha-parent" },
    ],
    verify: {
      kind: "flip",
      sourceUid: "b-alpha-parent",
      attribute: "Parent",
      value: { uid: "p-programs", title: "Programs" },
      targetOwnerUid: "p-programs",
      inverse: "Child",
      owner: { uid: "p-alpha", title: "Project Alpha" },
    },
  });
  assert.deepEqual(badFlip, { ok: false, reason: "unverified" });
});

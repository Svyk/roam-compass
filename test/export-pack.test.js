import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import {
  MAX_PACK_BYTES,
  MAX_PACK_PAGES,
  NOT_INCLUDED,
  PACK_VERSION,
  READER_CSP,
  assembleHtml,
  buildPack,
  canExportWizard,
  createExportWizardState,
  exportFilename,
  extractGraphFromSnapshots,
  reduceExportWizard,
  reviewSummary,
  scrubText,
} from "../src/model/export-pack.js";
import { BUILTIN_PRESETS, classify } from "../src/model/facets.js";
import { factsFor } from "../src/model/facts.js";
import { buildTree } from "../src/model/mindmap.js";
import { buildNeighborhood, modelSettings } from "../src/model/neighborhood.js";
import { DEFAULTS, readCompassSettings } from "../src/settings.js";
import { createStaticHost } from "../src/viewer/static-host.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function defaultSettings() {
  return readCompassSettings({
    settings: {
      get: (id) => DEFAULTS[id],
    },
  });
}

test("buildPack produces versioned pack with pages, inter-exported relations, settings, pins, and reader options", () => {
  const pack = buildPack({
    pages: [
      {
        uid: "p-1",
        title: "Hub Page",
        kind: "page",
        type: "Project",
        childCount: 3,
        attrs: {
          status: { name: "Status", values: [{ text: "Active" }] },
          secret: { name: "Secret", values: [{ text: "Do not export" }] },
          bt_attrdue: { name: "BT_attrDue", values: [{ text: "2026-12-20" }] },
        },
        outline: [{ uid: "b-1", string: "Work with [[Child Page]]", order: 0 }],
      },
      {
        uid: "p-2",
        title: "Child Page",
        kind: "page",
        type: "Task",
        childCount: 0,
      },
    ],
    relations: [
      { kind: "typed", from: "p-1", to: "p-2", attribute: "Child", labels: [{ attribute: "Role", text: "Lead" }] },
      { kind: "link", from: "p-1", to: "p-2" },
    ],
    settings: defaultSettings(),
    options: {
      title: "Team Map",
      startUid: "p-1",
      startView: "mindmap",
      theme: "dark",
      includeText: false,
      allowedAttributes: ["Status"],
      pins: [{ uid: "p-1", title: "Hub Page" }],
    },
  });

  assert.equal(pack.version, PACK_VERSION);
  assert.deepEqual(pack.reader, {
    title: "Team Map",
    startUid: "p-1",
    startView: "mindmap",
    theme: "dark",
  });
  assert.equal(pack.hasText, false);
  assert.equal(pack.pages.length, 2);
  assert.equal(pack.pages[0].type, "Project");
  assert.equal(pack.pages[0].outline, undefined);
  assert.deepEqual(Object.keys(pack.pages[0].attrs), ["status"]);
  assert.equal(pack.pages[0].attrs.status.values[0].text, "Active");
  assert.equal(pack.relations.length, 2);
  assert.deepEqual(pack.pins, [{ uid: "p-1", title: "Hub Page" }]);
  const serialized = JSON.stringify(pack);
  assert.equal(serialized.includes("Do not export"), false);
  assert.equal(serialized.includes("BT_attrDue"), false);
  assert.equal(serialized.includes("2026-12-20"), false);
});

test("exclusion rule: excluded page title and uid are absent everywhere in serialized pack and dropped links are counted", () => {
  const excludedTitle = "Confidential Vault";
  const excludedUid = "uid-secret-999";
  const excludedBlockUid = "blk-secret-888";
  const otherExcluded1 = "Private Ledger";
  const otherExcluded2 = "Unshared Draft";

  const pack = buildPack({
    pages: [
      {
        uid: "p-pub",
        title: "Public Overview",
        kind: "page",
        type: "Project",
        alias: `Overview for [[${excludedTitle}]]`,
        childCount: 5,
        attrs: {
          notes: { name: "Notes", values: [{ text: `Depends on [[${excludedTitle}]] and ((${excludedBlockUid}))` }] },
          owner: { name: "Owner", values: [{ uid: excludedUid, title: excludedTitle }] },
          bt_attrproject: { name: "BT_attrProject", values: [{ text: excludedTitle }] },
        },
        outline: [
          { uid: "b-pub-1", string: `Linked [[${excludedTitle}]] and #[[${excludedTitle}]] and #${excludedTitle.replace(/\s+/g, "")}`, order: 0 },
          { uid: "b-pub-2", string: `Ref ((${excludedBlockUid})) and ((${excludedUid})) plus [[Public Detail]]`, order: 1 },
          { uid: "b-pub-3", string: `Code \`[[${excludedTitle}]]\` and raw ${excludedTitle}`, order: 2 },
        ],
      },
      {
        uid: "p-detail",
        title: "Public Detail",
        kind: "page",
        type: excludedTitle,
        typeUid: excludedUid,
        childCount: 1,
      },
      {
        uid: excludedUid,
        title: excludedTitle,
        included: false,
        kind: "page",
        outline: [{ uid: excludedBlockUid, string: "Top secret block", order: 0 }],
      },
      {
        uid: "uid-ex-1",
        title: otherExcluded1,
        included: false,
      },
      {
        uid: "uid-ex-2",
        title: otherExcluded2,
        included: false,
      },
    ],
    relations: [
      // Typed relation between included pages whose label mentions the excluded page
      {
        kind: "typed",
        from: "p-pub",
        to: "p-detail",
        attribute: "Child",
        labels: [
          { attribute: "Via", text: excludedTitle },
          { attribute: "Note", text: `See [[${excludedTitle}]] (${excludedUid})` },
        ],
        sourceUid: "b-pub-1",
      },
      // Outgoing typed relation to excluded page 1
      { kind: "typed", from: "p-pub", to: excludedUid, toTitle: excludedTitle, attribute: "Friend" },
      // Incoming typed relation from excluded page 2
      { kind: "typed", from: "uid-ex-1", to: "p-pub", fromTitle: otherExcluded1, attribute: "Parent" },
      // Plain link to excluded page 3
      { kind: "link", from: "p-pub", to: "uid-ex-2", toTitle: otherExcluded2 },
      // Co-mention mixing included and excluded
      { kind: "co-mention", pageUid: "p-pub", sourceUid: "b-pub-2", targets: ["p-detail", excludedUid] },
    ],
    settings: {
      ...defaultSettings(),
      lenses: [
        {
          id: "l1",
          name: `Filter ${excludedTitle}`,
          enabled: true,
          scope: "node",
          effect: "hide",
          match: { all: [{ field: "title", op: "is", value: excludedTitle }] },
        },
      ],
    },
    options: {
      title: `Map of ${excludedTitle}`,
      startUid: "p-pub",
      includeText: true,
      allowedAttributes: ["Notes", "Owner", "Name"],
      pins: [
        { uid: "p-pub", title: "Public Overview" },
        { uid: excludedUid, title: excludedTitle },
      ],
      excludedBlocks: [excludedBlockUid],
    },
  });

  const serialized = JSON.stringify(pack);
  // A type that points at an unticked page keeps its name as plain text: Review shows it as the type tag.
  const detail = pack.pages.find((p) => p.uid === "p-detail");
  assert.equal(detail.type, excludedTitle);
  const withoutType = JSON.stringify({ ...pack, pages: pack.pages.map((p) => ({ ...p, type: undefined })) });
  assert.equal(withoutType.includes(excludedTitle), false, "excluded page title must not appear anywhere in pack but as a type");
  assert.equal(serialized.includes(excludedUid), false, "excluded page uid must not appear anywhere in pack");
  assert.equal(serialized.includes(excludedBlockUid), false, "excluded block uid must not appear anywhere in pack");
  assert.equal(serialized.includes(otherExcluded1), false, "other excluded title 1 must not appear");
  assert.equal(serialized.includes(otherExcluded2), false, "other excluded title 2 must not appear");

  // References in kept text are replaced with "(not included)" while kept links survive.
  const pubPage = pack.pages.find((p) => p.uid === "p-pub");
  assert.ok(pubPage.outline[0].string.includes(NOT_INCLUDED));
  assert.ok(pubPage.outline[1].string.includes(NOT_INCLUDED));
  assert.ok(pubPage.outline[1].string.includes("[[Public Detail]]"));
  assert.equal(pubPage.excludedLinks, 3, "counts 3 dropped links to excluded pages");

  // Excluded pin is dropped.
  assert.deepEqual(pack.pins, [{ uid: "p-pub", title: "Public Overview" }]);
  // The type of p-detail names an unticked page: only its name stays, as plain text.
  assert.equal(pack.pages.find((p) => p.uid === "p-detail").typeUid, undefined);
});

test("scrubText preserves kept [[Included]] references even when an excluded title is a substring", () => {
  const result = scrubText("See [[Project Alpha]] and [[Alpha]] today", {
    includedTitles: new Set(["Project Alpha"]),
    excludedTitles: new Set(["Alpha"]),
  });
  assert.equal(result, "See [[Project Alpha]] and (not included) today");
});

test("attribute allow-list excludes unlisted attributes and BT_attr* unless explicitly listed", () => {
  const basePages = [
    {
      uid: "p-1",
      title: "Page One",
      attrs: {
        status: { name: "Status", values: [{ text: "Open" }] },
        bt_attrdue: { name: "BT_attrDue", values: [{ text: "March 27th, 2026" }] },
        bt_attrpriority: { name: "BT_attrPriority", values: [{ text: "High" }] },
      },
      outline: [
        { uid: "b-1", string: "Status:: Open", order: 0 },
        { uid: "b-2", string: "BT_attrDue:: March 27th, 2026", order: 1 },
        { uid: "b-3", string: "Regular note", order: 2 },
      ],
    },
  ];

  // Empty allow-list: no attribute values exported, BT_attr* excluded from both attrs and text.
  const emptyPack = buildPack({
    pages: basePages,
    options: { includeText: true, allowedAttributes: [] },
  });
  assert.equal(emptyPack.pages[0].attrs, undefined);
  const emptyJson = JSON.stringify(emptyPack);
  assert.equal(emptyJson.includes("March 27th, 2026"), false);
  assert.equal(emptyJson.includes("BT_attrDue"), false);
  assert.equal(emptyJson.includes("Open"), false);
  assert.equal(emptyJson.includes("Regular note"), true);

  // Explicit allow-list with BT_attrDue: only listed attributes are exported.
  const listedPack = buildPack({
    pages: basePages,
    options: { includeText: true, allowedAttributes: ["BT_attrDue"] },
  });
  assert.deepEqual(Object.keys(listedPack.pages[0].attrs), ["bt_attrdue"]);
  assert.equal(listedPack.pages[0].attrs.bt_attrdue.values[0].text, "March 27th, 2026");
  assert.equal(listedPack.pages[0].attrs.status, undefined);
  assert.equal(listedPack.pages[0].attrs.bt_attrpriority, undefined);
});

test("size guard refuses above 5,000 pages or above 20 MB with plain messages", () => {
  const tooMany = Array.from({ length: MAX_PACK_PAGES + 1 }, (_, i) => ({
    uid: `p-${i}`,
    title: `Page ${i}`,
  }));
  assert.throws(
    () => buildPack({ pages: tooMany }),
    (err) => err?.code === "PACK_TOO_MANY_PAGES" && /5,000-page limit/i.test(err.message),
  );

  // Build > 20 MB payload using 25 pages of ~900 KB text each.
  const bigChunk = "x".repeat(900_000);
  const hugePages = Array.from({ length: 25 }, (_, i) => ({
    uid: `big-${i}`,
    title: `Big Page ${i}`,
    outline: [{ uid: `b-${i}`, string: bigChunk, order: 0 }],
  }));
  assert.throws(
    () => buildPack({ pages: hugePages, options: { includeText: true } }),
    (err) => err?.code === "PACK_TOO_LARGE" && /20 MB limit/i.test(err.message),
  );
  assert.equal(MAX_PACK_BYTES, 20 * 1024 * 1024);
});

test("assembleHtml emits CSP, title, noscript list, escaped data block, and zero external URLs", async () => {
  const pack = buildPack({
    pages: [
      {
        uid: "p-1",
        title: "Alpha <Test> & Co",
        outline: [
          { uid: "b-1", string: "Watch out: </script><script>alert(1)</script> and https://example.com/page-text", order: 0 },
        ],
      },
      {
        uid: "p-2",
        title: "Beta Page",
      },
    ],
    options: {
      title: "Map <One>",
      startUid: "p-1",
      includeText: true,
    },
  });

  const [viewerJs, viewerCss] = await Promise.all([
    readFile(new URL("../viewer.js", import.meta.url), "utf8"),
    readFile(new URL("../viewer.css", import.meta.url), "utf8"),
  ]);

  const html = assembleHtml({ pack, viewerJs, viewerCss });

  assert.ok(html.includes(`<meta http-equiv="Content-Security-Policy" content="${READER_CSP}">`), "CSP meta tag present");
  assert.ok(html.includes("<title>Map &lt;One&gt;</title>"), "HTML-escaped title present");
  assert.ok(html.includes("<noscript>"), "noscript block present");
  assert.ok(html.includes("<li>Alpha &lt;Test&gt; &amp; Co</li>"), "noscript lists escaped titles");
  assert.ok(html.includes("<li>Beta Page</li>"), "noscript lists all exported titles");

  // Extract the JSON data block and confirm no raw </script> or unescaped '<' appears inside.
  const dataMatch = /<script id="compass-pack" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(dataMatch, "data script block present");
  const dataPayload = dataMatch[1];
  assert.equal(dataPayload.includes("</script>"), false, "no </script> inside data block");
  assert.equal(dataPayload.includes("<"), false, "all < escaped inside data block");
  const parsed = JSON.parse(dataPayload);
  assert.equal(parsed.pages[0].outline[0].string.includes("</script>"), true, "round-trips original string safely");

  // Outside exported page text (strip the JSON data block), zero http:// or https:// URLs exist
  // (other than the standard W3C SVG XML namespace identifier required by document.createElementNS).
  const withoutDataBlock = html.replace(dataMatch[0], "");
  const urls = withoutDataBlock.match(/https?:\/\/[^\s"'<>)]+/gi) ?? [];
  const externalUrls = urls.filter((u) => u !== "http://www.w3.org/2000/svg");
  assert.deepEqual(externalUrls, [], `unexpected URLs outside exported page text: ${externalUrls.join(", ")}`);
  assert.equal(exportFilename("Team Map: Q4 / 2026"), "team-map-q4-2026.html");
});

test("review gate: Export stays disabled until step 3 is shown and re-disables when step 1 or 2 changes", () => {
  let state = createExportWizardState({ startUid: "p-1", startTitle: "Alpha" });
  state = reduceExportWizard(state, {
    type: "set-candidates",
    candidates: [
      { uid: "p-1", title: "Alpha", type: "Project", isDaily: false, mentionOnly: false },
      { uid: "p-2", title: "Mentioned", type: "", isDaily: false, mentionOnly: true },
      { uid: "03-18-2026", title: "March 18th, 2026", type: "", isDaily: true, mentionOnly: false },
    ],
    attributes: ["Status", "BT_attrDue"],
  });

  // Step 1 and Step 2: Export must remain disabled before Review is shown.
  assert.equal(canExportWizard(state), false, "disabled on step 1");
  state = reduceExportWizard(state, { type: "set-step", step: 2 });
  assert.equal(canExportWizard(state), false, "disabled on step 2");
  state = reduceExportWizard(state, { type: "set-step", step: 5 });
  assert.equal(canExportWizard(state), false, "still disabled if skipping straight to step 5");

  // Visiting step 3 (Review) enables Export and computes counts & warnings.
  state = reduceExportWizard(state, { type: "set-step", step: 3 });
  assert.equal(state.reviewSeen, true);
  assert.equal(canExportWizard(state), true, "enabled after Review is shown");
  let summary = reviewSummary(state);
  assert.equal(summary.totalSelected, 2, "daily page excluded while includeDaily is off");
  assert.equal(summary.mentionOnlySelected, 1);
  assert.ok(summary.warnings.some((w) => /mention/i.test(w)));

  // Changing step 2 (includeText) re-disables Export until Review is shown again.
  state = reduceExportWizard(state, { type: "set-include-text", value: true });
  assert.equal(state.reviewSeen, false);
  assert.equal(canExportWizard(state), false, "re-disabled when step 2 changes");

  // Re-visiting Review re-enables; changing step 1 re-disables.
  state = reduceExportWizard(state, { type: "set-step", step: 3 });
  assert.equal(canExportWizard(state), true);
  state = reduceExportWizard(state, { type: "set-scope", scope: "steps" });
  assert.equal(canExportWizard(state), false, "re-disabled when step 1 changes");

  // Enabling daily pages warns in Review.
  state = reduceExportWizard(state, { type: "set-include-daily", value: true });
  state = reduceExportWizard(state, { type: "set-step", step: 3 });
  summary = reviewSummary(state);
  assert.equal(summary.dailySelected, 1);
  assert.ok(summary.warnings.some((w) => /daily page/i.test(w)));

  // Unchecking all pages disables Export even when reviewSeen is true.
  state = reduceExportWizard(state, {
    type: "set-pages-checked",
    uids: ["p-1", "p-2", "03-18-2026"],
    checked: false,
  });
  assert.equal(canExportWizard(state), false);
});

test("capability object: live host enables all capabilities, static host disables all and omits write/sidebar methods", () => {
  const lifecycle = createLifecycle();
  const live = createHost({ lifecycle, api: { data: { pull: () => null, q: () => [] } } });
  assert.deepEqual(live.can, {
    write: true,
    sidebar: true,
    mount: true,
    boards: true,
    drawings: true,
    scan: true,
    export: true,
  });

  const staticHost = createStaticHost(buildPack({ pages: [{ uid: "p-1", title: "One" }] }));
  assert.deepEqual(staticHost.can, {
    write: false,
    sidebar: false,
    mount: false,
    boards: false,
    drawings: false,
    scan: false,
    export: false,
  });
  for (const forbidden of [
    "move",
    "writeAttribute",
    "applyPlan",
    "createPage",
    "insertRelationWord",
    "setBlockFocus",
    "openInSidebar",
    "openInMain",
    "syncSidecar",
    "releaseSidecar",
    "closeSidecar",
    "watch",
    "unwatch",
    "attributeUsage",
    "blockContextMenu",
  ]) {
    assert.equal(staticHost[forbidden], undefined, `static host must not expose ${forbidden}`);
  }
});

test("static host parity: Compass neighborhood, Mind Map, and Facets match live-host fixture for the same pages", () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const liveHost = createFakeHost(graph, { lifecycle });
  const settings = defaultSettings();
  const model = modelSettings(settings.model);

  // Export all pages from the fixture graph's Project Alpha subgraph (all pages in graph).
  const pageUids = graph.pages.map((p) => p.uid);
  const snapshots = new Map();
  for (const uid of pageUids) {
    snapshots.set(uid, liveHost.snapshot(uid, model));
  }
  const attrs = liveHost.pageAttributes(pageUids);
  const extracted = extractGraphFromSnapshots({ snapshots, pageAttributes: attrs, settings });

  const pack = buildPack({
    pages: extracted.pages,
    relations: extracted.relations,
    settings,
    options: {
      startUid: "p-alpha",
      includeText: false,
      includeDaily: true,
      allowedAttributes: ["Status", "Type", "Name", "Role"],
      excludedPages: extracted.excludedPages,
    },
  });
  const staticHost = createStaticHost(pack);

  // 1. Neighborhood parity on Project Alpha (p-alpha) and on a daily note (03-18-2026).
  for (const centerUid of ["p-alpha", "p-task-1", "03-18-2026", "p-month-2026-03"]) {
    const liveHood = buildNeighborhood(liveHost.snapshot(centerUid, model), model);
    const staticHood = buildNeighborhood(staticHost.snapshot(centerUid, model), model);

    assert.equal(staticHood.center.uid, liveHood.center.uid, `${centerUid} center uid`);
    assert.equal(staticHood.center.title, liveHood.center.title, `${centerUid} center title`);
    assert.deepEqual(
      staticHood.center.badges.map((b) => `${b.attribute}:${b.text}`).sort(),
      liveHood.center.badges.map((b) => `${b.attribute}:${b.text}`).sort(),
      `${centerUid} center badges match`,
    );

    const summarize = (hood) => hood.nodes
      .filter((n) => n.kind === "page")
      .map((n) => ({
        uid: n.uid,
        title: n.title,
        zone: n.zone,
        role: n.role,
        style: n.style,
        label: n.label,
      }))
      .sort((a, b) => a.uid.localeCompare(b.uid));

    assert.deepEqual(summarize(staticHood), summarize(liveHood), `${centerUid} neighborhood nodes match`);
  }

  // 2. Mind Map parity from Project Alpha (2 generations deep).
  const buildMindMap = (host) => {
    const rootHood = buildNeighborhood(host.snapshot("p-alpha", model), model);
    const childrenOf = (uid) => {
      const snap = host.snapshot(uid, model);
      return buildNeighborhood(snap, model).nodes.filter((n) => n.zone === "south" && n.kind === "page");
    };
    const tree = buildTree({
      root: rootHood.center,
      parents: rootHood.nodes.filter((n) => n.zone === "north" && n.kind === "page"),
      childrenOf,
      generations: 2,
    });
    const flatten = (node) => ({
      uid: node.uid,
      title: node.title,
      status: node.status,
      children: (node.children ?? []).map(flatten),
    });
    return {
      parents: tree.parents.map((p) => p.uid).sort(),
      root: flatten(tree.root),
    };
  };
  assert.deepEqual(buildMindMap(staticHost), buildMindMap(liveHost), "Mind Map tree matches between live and static host");

  // 3. Facets parity for all three built-in presets (Local roles, By type, Status board).
  const runFacets = (host) => {
    const hood = buildNeighborhood(host.snapshot("p-alpha", model), model);
    const pageNodes = hood.nodes.filter((n) => n.kind === "page");
    const attrMap = host.pageAttributes(pageNodes.map((n) => n.uid));
    const counts = host.childCounts(pageNodes.map((n) => n.uid));
    const emptyUids = new Set(pageNodes.filter((n) => (counts[n.uid] ?? 0) === 0).map((n) => n.uid));
    const facts = factsFor(pageNodes, attrMap, { typeAttribute: "Type", emptyUids });
    const out = {};
    for (const preset of BUILTIN_PRESETS) {
      const res = classify(pageNodes, facts, preset);
      out[preset.id] = {
        categories: res.categories.map((c) => ({ id: c.id, uids: [...c.uids].sort() })),
        unassigned: [...res.unassigned].sort(),
        conflicting: [...res.conflicting].sort(),
      };
    }
    return out;
  };
  assert.deepEqual(runFacets(staticHost), runFacets(liveHost), "Facets classifications match for all presets");
});

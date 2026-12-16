import assert from "node:assert/strict";
import { test } from "node:test";

import {
  assembleHtml,
  buildPack,
  extractGraphFromSnapshots,
} from "../src/model/export-pack.js";

const UPLOAD = "https://firebasestorage.googleapis.com/v0/b/zqxbucket.appspot.com/o/imgs%2Fapp%2FZQXGRAPH%2Fshot.png?alt=media&token=ZQXTOKENVALUE";

function block(uid, string, children) {
  return { uid, string, ...(children ? { children } : {}) };
}

function fixture() {
  const alphaOutline = [
    block("o-plain", `Plain note about [[Beta ZQXKEEPB]] and [[ZQXEXCLUDED]] ![shot](${UPLOAD}) bare ${UPLOAD}`),
    block("o-hidden", "ZQXHIDDENATTR:: [[Beta ZQXKEEPB]]", [block("o-hidden-child", "ZQXHIDDENCHILD text")]),
    block("o-unticked", "ZQXUNTICKED:: ZQXUNTICKEDVALUE"),
    block("o-ticked", "ZQXTICKED:: ZQXTICKEDVALUE"),
    block("o-bt", "BT_attrDue:: January 5th, 2027"),
  ];
  const snapshots = new Map([
    ["pa", {
      center: { uid: "pa", title: "Alpha ZQXKEEPA", kind: "page" },
      out: [
        {
          attribute: "ZQXOWNS",
          source: block("o-owns", "ZQXOWNS:: [[Beta ZQXKEEPB]]"),
          values: [{ uid: "pb", title: "Beta ZQXKEEPB" }],
          labels: [],
        },
        {
          attribute: "ZQXHIDDENATTR",
          source: block("o-hidden", "ZQXHIDDENATTR:: [[Beta ZQXKEEPB]]"),
          values: [{ uid: "pb", title: "Beta ZQXKEEPB" }, { text: "ZQXHIDDENVALUE" }],
          labels: [],
        },
        {
          attribute: "Friend",
          source: block("o-friend", "Friend:: [[ZQXEXCLUDED]]"),
          values: [{ uid: "pzqxexcluded", title: "ZQXEXCLUDED" }],
          labels: [],
        },
      ],
      in: [],
      outline: alphaOutline,
      mentions: [],
    }],
    ["pb", {
      center: { uid: "pb", title: "Beta ZQXKEEPB", kind: "page" },
      out: [], in: [], outline: [block("o-b", "Beta body")], mentions: [],
    }],
    ["pzqxexcluded", {
      center: { uid: "pzqxexcluded", title: "ZQXEXCLUDED", kind: "page" },
      out: [], in: [], outline: [block("o-x", "Excluded body")], mentions: [],
    }],
  ]);
  const pageAttributes = {
    pa: {
      type: { name: "Type", values: [{ text: "ZQXUSEDTYPE" }] },
      zqxunticked: { name: "ZQXUNTICKED", values: [{ text: "ZQXUNTICKEDVALUE" }] },
      zqxticked: { name: "ZQXTICKED", values: [{ text: "ZQXTICKEDVALUE" }] },
      zqxhiddenattr: { name: "ZQXHIDDENATTR", values: [{ text: "ZQXHIDDENVALUE" }] },
      bt_attrdue: { name: "BT_attrDue", values: [{ text: "January 5th, 2027" }] },
    },
  };
  const settings = {
    typeAttribute: "Type",
    model: {
      parent: "Parent, ZQXUNUSEDWORD",
      child: "Child, ZQXOWNS",
      hidden: "Hidden, ZQXHIDDENATTR",
      words: JSON.stringify({
        version: 1,
        words: {
          zqxowns: { name: "ZQXOWNS", label: "", description: "ZQXOWNSDESC", color: "", relation: true },
          zqxunusedword: { name: "ZQXUNUSEDWORD", label: "", description: "ZQXUNUSEDDESC", color: "", relation: true },
        },
      }),
    },
    typeStyles: JSON.stringify({ version: 1, types: { zqxusedtype: { hue: "blue" }, zqxunusedtype: { hue: "orange" } } }),
    lenses: [{
      id: "zqxlens", name: "ZQXLENSNAME", enabled: true, scope: "node", effect: "hide",
      match: { all: [{ field: "title", op: "is", value: "ZQXUNVISITED" }, { field: "attr", op: "has", value: "ZQXLENSFILTER" }] },
    }],
    facetsPreset: "zqxpreset",
    facetsPresets: [{
      id: "zqxpreset",
      name: "ZQXPRESETNAME",
      source: "attribute",
      attribute: "ZQXPRESETATTR",
      categories: "auto",
      sizes: { ZQXSIZECATEGORY: 3 },
      flow: { ordered: true, captions: ["ZQXFLOWCAPTION"] },
    }],
    zqxUnknownKey: "ZQXUNKNOWNVALUE",
    zqxTitleKey: "ZQXUNVISITED",
    pins: [{ uid: "pa", title: "ZQXPINSETTINGTITLE" }],
    trail: [{ uid: "pa", title: "ZQXTRAILTITLE" }],
    hiddenHere: {
      version: 1,
      centers: {
        pa: ["pb", "pzqxexcluded", "zqx-ghost-uid"],
        pzqxexcluded: ["pa"],
        "zqx-ghost-center": ["pa", "pb"],
      },
    },
    mentions: false,
    emptyPages: false,
    blocks: false,
    linksSide: "friends",
    sideSizes: { version: 1, sides: { north: 5, west: 9, zqxside: 4 } },
    trailStrip: false,
    layoutDensity: "roomy",
    layoutNorthColumns: "5",
    layoutSouthColumns: 6,
    layoutNodeWidth: "9999",
    layoutWrap: true,
    layoutEdges: "straight",
  };
  return { snapshots, pageAttributes, settings };
}

function exportHtml(mutate) {
  const { snapshots, pageAttributes, settings } = fixture();
  if (mutate) mutate({ snapshots, pageAttributes, settings });
  const graph = extractGraphFromSnapshots({ snapshots, pageAttributes, settings });
  const pack = buildPack({
    pages: graph.pages.map((p) => ({ ...p, included: p.uid !== "pzqxexcluded" })),
    relations: graph.relations,
    settings,
    options: {
      title: `Map ${UPLOAD}`,
      startUid: "pa",
      includeText: true,
      includeDaily: true,
      allowedAttributes: ["ZQXTICKED"],
      pins: [{ uid: "pa", title: "Alpha ZQXKEEPA" }, { uid: "pzqxexcluded", title: "ZQXEXCLUDED" }],
      excludedPages: graph.excludedPages,
    },
  });
  const html = assembleHtml({ pack, viewerJs: "/*viewer*/", viewerCss: "/*css*/" });
  return { html, graph, pack };
}

const ABSENT = {
  "excluded title": "ZQXEXCLUDED",
  "excluded uid": "pzqxexcluded",
  "hidden-here uid of a page that was never visited": "zqx-ghost-uid",
  "hidden-here center that was never visited": "zqx-ghost-center",
  "preset category size": "ZQXSIZECATEGORY",
  "preset flow caption": "ZQXFLOWCAPTION",
  "pins setting title": "ZQXPINSETTINGTITLE",
  "trail title": "ZQXTRAILTITLE",
  "unknown side in side sizes": "zqxside",
  "unvisited title named by a user lens": "ZQXUNVISITED",
  "lens name": "ZQXLENSNAME",
  "lens filter text": "ZQXLENSFILTER",
  "user preset name": "ZQXPRESETNAME",
  "user preset attribute": "ZQXPRESETATTR",
  "unused word": "ZQXUNUSEDWORD",
  "unused word description": "ZQXUNUSEDDESC",
  "Hidden attribute name": "ZQXHIDDENATTR",
  "Hidden attribute value": "ZQXHIDDENVALUE",
  "Hidden attribute child block": "ZQXHIDDENCHILD",
  "unused type name": "ZQXUNUSEDTYPE",
  "unticked attribute name": "ZQXUNTICKED:",
  "unticked attribute value": "ZQXUNTICKEDVALUE",
  "upload host": "firebasestorage",
  "upload token": "token=",
  "upload token value": "ZQXTOKENVALUE",
  "upload graph name": "ZQXGRAPH",
  "task attribute": "BT_attr",
  "task attribute value": "January 5th, 2027",
  "unknown settings key": "zqxUnknownKey",
  "unknown settings value": "ZQXUNKNOWNVALUE",
};

test("the final HTML holds none of the unticked, hidden or user-made content", () => {
  const { html } = exportHtml();
  for (const [label, needle] of Object.entries(ABSENT)) {
    assert.equal(html.includes(needle), false, `${label} (${needle}) must not be in the file`);
  }
  assert.equal(/zqxunticked/i.test(html), false, "unticked attribute name in any case");
});

test("the final HTML still holds what the user picked", () => {
  const { html, pack } = exportHtml();
  for (const needle of ["Alpha ZQXKEEPA", "Beta ZQXKEEPB", "ZQXUSEDTYPE", "ZQXTICKEDVALUE", "ZQXOWNS", "ZQXOWNSDESC", "(file not included)", "Plain note about", "Friend"]) {
    assert.ok(html.includes(needle), `${needle} must be in the file`);
  }
  assert.deepEqual(pack.relations.map((r) => `${r.kind}:${r.attribute ?? ""}`).sort(), ["typed:ZQXOWNS"]);
  assert.equal(pack.settings.child.includes("ZQXOWNS"), true);
  assert.equal(pack.settings.parent.includes("ZQXUNUSEDWORD"), false);
  assert.equal(pack.settings.hidden, "Hidden");
  assert.deepEqual(pack.settings.lenses, []);
  assert.deepEqual(pack.settings.facetsPresets, []);
  assert.equal(pack.settings.facetsPreset, "roles");
  assert.deepEqual(Object.keys(pack.settings.typeStyles.types), ["zqxusedtype"]);
  assert.deepEqual(Object.keys(pack.settings.words.words), ["zqxowns"]);
});

test("a hidden relation is not counted as a link to a page that is not included", () => {
  const { pack } = exportHtml();
  const alpha = pack.pages.find((p) => p.uid === "pa");
  // Only the Friend relation counts; the relation on the Hidden list does not.
  assert.equal(alpha.excludedLinks, 1);
  const hiddenToExcluded = exportHtml(({ snapshots }) => {
    snapshots.get("pa").out.push({
      attribute: "ZQXHIDDENATTR",
      source: block("o-h2", "ZQXHIDDENATTR:: [[ZQXEXCLUDED]]"),
      values: [{ uid: "pzqxexcluded", title: "ZQXEXCLUDED" }],
      labels: [],
    });
  });
  assert.equal(hiddenToExcluded.pack.pages.find((p) => p.uid === "pa").excludedLinks, 1);
});

test("the panel is not offered an attribute that is on the Hidden list", () => {
  const { graph } = exportHtml();
  assert.equal(graph.attributes.some((a) => a.toLowerCase() === "zqxhiddenattr"), false);
  assert.equal(graph.attributes.includes("ZQXUNTICKED"), true);
});

test("each fix bites: the leak returns when its input is un-hidden", () => {
  const hiddenOff = exportHtml(({ settings }) => { settings.model.hidden = "Hidden"; }).html;
  assert.ok(hiddenOff.includes("ZQXHIDDENATTR"), "with the Hidden list emptied the attribute is exported");
  const defaultLens = exportHtml(({ settings }) => { delete settings.lenses; }).html;
  assert.equal(defaultLens.includes("ZQXLENSNAME"), false);
});

test("an upload link in any exported string is replaced, including markdown images and the reader title", () => {
  const { pack } = exportHtml();
  assert.equal(pack.reader.title, "Map (file not included)");
  const alpha = pack.pages.find((p) => p.uid === "pa");
  assert.equal(alpha.outline[0].string.includes("firebasestorage"), false);
  assert.equal((alpha.outline[0].string.match(/\(file not included\)/g) ?? []).length, 2);
});

test("display switches and layout numbers are exported, clamped, and hidden-here keeps only pairs between exported pages", () => {
  const { pack, html } = exportHtml();
  const exported = pack.settings;
  assert.deepEqual(exported.hiddenHere, { version: 1, centers: { pa: ["pb"] } });
  assert.equal(exported.mentions, false);
  assert.equal(exported.emptyPages, false);
  assert.equal(exported.blocks, false);
  assert.equal(exported.linksSide, "friends");
  assert.deepEqual(exported.sideSizes, { version: 1, sides: { north: 5, west: 9 } });
  assert.equal(exported.trailStrip, false);
  assert.equal(exported.layoutDensity, "roomy");
  assert.equal(exported.layoutNorthColumns, 5);
  assert.equal(exported.layoutSouthColumns, 6);
  assert.equal(exported.layoutNodeWidth, 300, "node width is clamped to the layout range");
  assert.equal(exported.layoutWrap, true);
  assert.equal(exported.layoutEdges, "straight");
  assert.ok(html.includes('"hiddenHere"'));
});

test("a hidden-here list that only names excluded or unknown pages exports an empty list", () => {
  const { pack } = exportHtml(({ settings }) => {
    settings.hiddenHere = { version: 1, centers: { pzqxexcluded: ["pa"], pa: ["pzqxexcluded", "zqx-ghost-uid"] } };
  });
  assert.deepEqual(pack.settings.hiddenHere, { version: 1, centers: {} });
});

test("a user-written setting that holds page titles or typed text has no way into the pack", () => {
  const { pack } = exportHtml();
  const keys = Object.keys(pack.settings);
  for (const banned of ["pins", "trail", "zqxUnknownKey", "zqxTitleKey"]) {
    assert.equal(keys.includes(banned), false, `${banned} is not an exported setting`);
  }
  assert.deepEqual(pack.settings.lenses, []);
  assert.deepEqual(pack.settings.facetsPresets, []);
});

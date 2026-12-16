import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { edgeTooltipText } from "../src/model/types.js";
import { createLifecycle } from "../src/lifecycle.js";
import { initializeSettings, DEFAULTS } from "../src/settings.js";
import { createWords } from "../src/view/features/words.js";
import { createCalendar } from "../src/view/features/calendar.js";
import { createDrawings } from "../src/view/features/drawings.js";
import { createKeys } from "../src/view/features/keys.js";
import { createPeek } from "../src/view/features/peek.js";
import { createBusy } from "../src/view/features/busy.js";
import { createFeatures } from "../src/view/features.js";
import { layerOfFeature } from "../src/model/escape.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";
import { makeTinyDom } from "./harness/tiny-dom.js";

function makeExtensionApi() {
  const values = new Map(Object.entries({ ...DEFAULTS }));
  return {
    settings: {
      canSet: true,
      get: (id) => (values.has(id) ? values.get(id) : null),
      set: async (id, value) => { values.set(id, value); },
    },
  };
}

async function withDom(run) {
  const { doc } = makeTinyDom();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    await run(doc);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

async function makeWordsCtx(doc, hostOverrides = {}) {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const host = Object.assign(Object.create(createFakeHost(graph, { lifecycle })), hostOverrides);
  const extensionAPI = makeExtensionApi();
  await initializeSettings(extensionAPI);
  const root = doc.createElement("div");
  const stage = doc.createElement("div");
  root.append(stage);
  doc.body.append(root);
  const ctx = {
    extensionAPI,
    lifecycle,
    host,
    dom: { root, stage },
    state: { settings: null, nodeEls: new Map() },
    el: (tag, cls, text) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    },
    button: (cls, text, label) => {
      const n = doc.createElement("button");
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      if (label) n.setAttribute("aria-label", label);
      return n;
    },
    guard: (fn) => fn,
    hideFloating() {},
    placeFloating() {},
    setStatus() {},
    saveSetting: async (id, val) => extensionAPI.settings.set(id, val),
    load() {},
  };
  return { ctx, lifecycle, root };
}

// A1
test("Relation words lets Tab, Enter and Space reach a focused control and still swallows other keys", async () => {
  await withDom(async (doc) => {
    const { ctx, lifecycle } = await makeWordsCtx(doc);
    const words = createWords(ctx);
    assert.equal(words.onKey({ key: "a" }), false, "closed panel: no key is taken");
    words.open();
    for (const key of ["Tab", "Enter", " "]) {
      assert.equal(words.onKey({ key }), false, `${JSON.stringify(key)} reaches the focused control`);
    }
    for (const key of ["a", "ArrowLeft", "Backspace"]) {
      assert.equal(words.onKey({ key }), true, `${key} is kept off the map`);
    }
    await lifecycle.dispose();
  });
});

// B15
test("a running Relation words scan is cancelled when the extension unloads", async () => {
  await withDom(async (doc) => {
    let signal = null;
    const { ctx, lifecycle } = await makeWordsCtx(doc, {
      attributeUsage: ({ signal: s } = {}) => {
        signal = s;
        return new Promise(() => {});
      },
    });
    const words = createWords(ctx);
    words.open();
    const scanBtn = ctx.dom.root.querySelector(".compass-words-scan");
    scanBtn.dispatchEvent({ type: "click" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.ok(signal, "the scan started");
    assert.equal(signal.aborted, false);
    await lifecycle.dispose();
    assert.equal(signal.aborted, true, "unload aborts the scan");
  });
});

// A8
test("the calendar lets Enter and Space press a focused button", async () => {
  await withDom(async (doc) => {
    const graph = createGraph(new Date(2026, 11, 15));
    const lifecycle = createLifecycle();
    const host = createFakeHost(graph, { lifecycle });
    const root = doc.createElement("div");
    doc.body.append(root);
    const mk = (tag) => doc.createElement(tag);
    const cal = createCalendar({
      host,
      lifecycle,
      dom: { root, pinRow: mk("div"), bar: mk("div"), stage: mk("div") },
      el: (tag, cls, text) => {
        const n = mk(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
      },
      button: (cls, text, label) => {
        const n = mk("button");
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        if (label) n.setAttribute("aria-label", label);
        return n;
      },
      placeFloating: (el) => { el.hidden = false; },
      hideFloating: () => {},
      features: { get: () => null },
      state: {
        current: "03-18-2026",
        hood: { center: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" } },
        settings: { calendar: true, weekStart: "monday", weekFormat: "YYYY-[W]WW", monthFormat: "MMMM YYYY" },
      },
    });
    cal.open("03-18-2026");
    assert.equal(cal.isOpen(), true);
    for (const key of ["Tab", "Enter", " "]) assert.equal(cal.onKey({ key }), false, key);
    assert.equal(cal.onKey({ key: "ArrowLeft" }), true);
    await lifecycle.dispose();
  });
});

// A7
test("keys.onKey ignores keys that come from inside a Compass panel or dialog", () => {
  let backs = 0;
  const keys = createKeys({ goBack: () => { backs += 1; }, state: { current: "x" } });
  const inside = { closest: (sel) => (sel.includes(".compass-panel") ? {} : null) };
  const outside = { closest: () => null };
  assert.equal(keys.onKey({ key: "Backspace", target: inside }), false);
  assert.equal(backs, 0, "Backspace inside a panel does not go back");
  assert.equal(keys.onKey({ key: "Backspace", target: outside }), true);
  assert.equal(backs, 1);
});

// A5
test("the peek card ranks as an Escape layer only while focus is inside it", () => {
  const doc = makeTinyDom().doc;
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const root = doc.createElement("div");
    doc.body.append(root);
    const peek = createPeek({
      host: { can: { mount: true }, canMount: () => true },
      dom: { root },
      el: (tag, cls) => { const n = doc.createElement(tag); if (cls) n.className = cls; return n; },
    });
    assert.equal(typeof peek.escapeLayer, "function", "peek names its own layer");
    assert.notEqual(layerOfFeature(peek), "peek", "focus outside the card: the card is not first in line");
    assert.notEqual(layerOfFeature(peek), "popover");
    const features = createFeatures();
    let cardOpen = true;
    let popOpen = true;
    features.add({
      name: "peek",
      escapeLayer: () => layerOfFeature(peek),
      onEscape() { if (!cardOpen) return false; cardOpen = false; return true; },
    });
    features.add({ name: "add", onEscape() { if (!popOpen) return false; popOpen = false; return true; } });
    features.escape({ key: "Escape" });
    assert.equal(popOpen, false, "the popover closes first");
    assert.equal(cardOpen, true, "the card stays");
    features.escape({ key: "Escape" });
    assert.equal(cardOpen, false);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

// A2
test("a drawing on the page that is hidden here stays off the map", () => {
  const doc = makeTinyDom().doc;
  const prevDoc = globalThis.document;
  const prevApi = globalThis.RoamPlexus;
  globalThis.document = doc;
  globalThis.RoamPlexus = {
    create() {},
    whenOpen() {},
    build() {},
    drawingsOn: () => ["d-one", "d-two"],
  };
  try {
    const root = doc.createElement("div");
    let hidden = new Set();
    const drawings = createDrawings({
      dom: { root },
      el: (tag, cls) => { const n = doc.createElement(tag); if (cls) n.className = cls; return n; },
      host: { blockStrings: () => ({ "d-one": "{{roam/render: ((plexus)) one}}", "d-two": "{{roam/render: ((plexus)) two}}" }) },
      state: { settings: { drawings: true }, hood: null },
      hiddenHere: () => hidden,
    });
    const hood = { center: { uid: "p-centre", kind: "page", title: "Centre" }, nodes: [] };
    assert.deepEqual(drawings.transformHood(hood).nodes.map((n) => n.uid), ["d-one", "d-two"]);
    hidden = new Set(["d-one"]);
    assert.deepEqual(drawings.transformHood(hood).nodes.map((n) => n.uid), ["d-two"], "Hide here removes the drawing node");
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevApi === undefined) delete globalThis.RoamPlexus;
    else globalThis.RoamPlexus = prevApi;
  }
});

// A11
function guideTexts(can, standalone) {
  const doc = makeTinyDom().doc;
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const root = doc.createElement("div");
    if (standalone) root.className = "compass-standalone";
    const stage = doc.createElement("div");
    root.append(stage);
    doc.body.append(root);
    const lifecycle = createLifecycle();
    createKeys({
      lifecycle,
      host: { can },
      dom: { root, stage },
      state: {},
      el: (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; },
      button: (cls, text, label) => { const n = doc.createElement("button"); if (cls) n.className = cls; if (text != null) n.textContent = text; if (label) n.setAttribute("aria-label", label); return n; },
    });
    return {
      lines: root.querySelectorAll(".compass-help-guide-item").map((n) => n.textContent),
      rows: root.querySelectorAll(".compass-help-row").map((n) => n.children.map((c) => c.textContent).join(" ")),
    };
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

test("the guide and the shortcut list in the exported reader show only what works there", () => {
  const reader = guideTexts({ write: false, sidebar: false, mount: false, boards: false, drawings: false, scan: false, export: false }, true);
  const all = [...reader.lines, ...reader.rows].join("\n");
  for (const word of ["sidebar", "main window", "Peek", "Pin", "Add a related", "Drag", "+ on a side", "closes Compass", "Esc closes", "close Compass"]) {
    assert.equal(all.includes(word), false, `reader text has no "${word}"`);
  }
  assert.ok(reader.lines.length >= 3, "the map lines stay");
  const roam = guideTexts({ write: true, sidebar: true, mount: true }, false);
  const roamAll = [...roam.lines, ...roam.rows].join("\n");
  for (const word of ["sidebar", "Peek", "Pin", "Add a related", "Drag", "Esc closes Compass"]) {
    assert.equal(roamAll.includes(word), true, `the Roam guide keeps "${word}"`);
  }
  assert.ok(roam.rows.some((row) => row.includes("Alt+Enter")), "the shortcut list has Alt+Enter");
});

// A12
test("edge tooltips write counts with the shared format", () => {
  const group = { kind: "group", title: "Tasks", count: 1200 };
  assert.equal(edgeTooltipText(group), "Tasks · 1,200 pages");
  const evidence = Array.from({ length: 1200 }, (_, i) => ({ kind: "typed", attribute: "Owner", sourceUid: `s${i}`, direction: "out" }));
  assert.equal(edgeTooltipText({ style: "typed", title: "Beta", evidence }, { centerTitle: "Alpha" }), "Owner · declared on Alpha · 1,200 blocks");
});

test("the Relation words uses column writes counts with the shared format", async () => {
  await withDom(async (doc) => {
    const { ctx, lifecycle } = await makeWordsCtx(doc, {
      attributeUsage: async () => [{ name: "Owner", uses: 1200 }],
    });
    const words = createWords(ctx);
    words.open();
    ctx.dom.root.querySelector(".compass-words-scan").dispatchEvent({ type: "click" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const cells = ctx.dom.root.querySelectorAll(".compass-words-col-uses").map((n) => n.textContent);
    assert.ok(cells.includes("1,200"), `a 1,200 cell is shown (got ${JSON.stringify(cells)})`);
    await lifecycle.dispose();
  });
});

test("every count a feature writes with String() goes through formatCount", () => {
  const read = (file) => readFileSync(new URL(`../src/view/features/${file}`, import.meta.url), "utf8");
  assert.doesNotMatch(read("words.js"), /String\((row\.uses|word\.uses \?\? 0)\)/, "words.js uses counts");
  assert.doesNotMatch(read("layout-options.js"), /String\(node\.count\)/, "group count");
  assert.doesNotMatch(read("mindmap.js"), /String\(count\)/, "chevron count");
  assert.doesNotMatch(read("lenses.js"), /String\(count\)/, "hidden badge");
  assert.doesNotMatch(read("lenses.js"), /\(\$\{count\} hidden\)/, "hidden title");
});

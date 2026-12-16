import assert from "node:assert/strict";
import test from "node:test";

import { ATTRIBUTE_USAGE_QUERY, TYPE_BLOCKS_QUERY, createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import { DEFAULTS, initializeSettings } from "../src/settings.js";
import { createWordPicker } from "../src/view/word-picker.js";
import { createWords } from "../src/view/features/words.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function makeTinyDom() {
  const tracked = [];
  let activeElement = null;

  class Node {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.className = "";
      this.textContent = "";
      this.value = "";
      this.hidden = false;
      this.disabled = false;
      this.children = [];
      this.parentNode = null;
      this.dataset = {};
      this.attrs = {};
      this.style = {
        props: {},
        setProperty(k, v) { this.props[k] = String(v); },
      };
      this._listeners = new Map();
      this.classList = {
        add: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) cur.add(n);
          this.className = [...cur].join(" ");
        },
        remove: (...names) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          for (const n of names) cur.delete(n);
          this.className = [...cur].join(" ");
        },
        toggle: (name, force) => {
          const cur = new Set(this.className.split(/\s+/).filter(Boolean));
          const has = cur.has(name);
          const next = force === undefined ? !has : Boolean(force);
          if (next) cur.add(name);
          else cur.delete(name);
          this.className = [...cur].join(" ");
          return next;
        },
        contains: (name) => this.className.split(/\s+/).filter(Boolean).includes(name),
      };
    }
    get isConnected() {
      let cursor = this;
      while (cursor) {
        if (cursor === body) return true;
        cursor = cursor.parentNode;
      }
      return false;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        n.parentNode = this;
        this.children.push(n);
      }
    }
    replaceChildren(...nodes) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      this.append(...nodes);
    }
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    }
    contains(other) {
      if (other === this) return true;
      return this.children.some((child) => child.contains(other));
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k] ?? null; }
    getBoundingClientRect() { return { left: 100, top: 100, right: 300, bottom: 130, width: 200, height: 30 }; }
    focus() { activeElement = this; }
    select() {}
    scrollIntoView() {}
    matches(sel) {
      if (sel.startsWith(".")) return this.classList.contains(sel.slice(1));
      if (sel.includes(".")) {
        const [tag, cls] = sel.split(".");
        return (!tag || this.tagName === tag.toUpperCase()) && this.classList.contains(cls);
      }
      return this.tagName === sel.toUpperCase();
    }
    closest(sel) {
      let cursor = this;
      while (cursor) {
        if (cursor.matches(sel)) return cursor;
        cursor = cursor.parentNode;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children) {
          if (child.matches(sel)) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
    addEventListener(type, fn, opts) {
      tracked.push({ op: "add", target: this, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      list.push({ fn, opts });
      this._listeners.set(type, list);
    }
    removeEventListener(type, fn, opts) {
      tracked.push({ op: "remove", target: this, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      this._listeners.set(type, list.filter((entry) => entry.fn !== fn));
    }
    dispatchEvent(event) {
      const ev = {
        target: this,
        preventDefault() {},
        stopPropagation() {},
        ...event,
      };
      let cursor = this;
      while (cursor) {
        for (const entry of [...(cursor._listeners.get(ev.type) ?? [])]) {
          entry.fn(ev);
        }
        if (ev.bubbles === false) break;
        cursor = cursor.parentNode;
      }
      if (ev.bubbles !== false) {
        for (const entry of [...(doc._listeners.get(ev.type) ?? [])]) {
          entry.fn(ev);
        }
      }
    }
  }

  const body = new Node("body");
  const doc = {
    body,
    documentElement: new Node("html"),
    _listeners: new Map(),
    get activeElement() { return activeElement; },
    createElement: (tag) => new Node(tag),
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn, opts) {
      tracked.push({ op: "add", target: doc, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      list.push({ fn, opts });
      this._listeners.set(type, list);
    },
    removeEventListener(type, fn, opts) {
      tracked.push({ op: "remove", target: doc, type, fn, opts });
      const list = this._listeners.get(type) ?? [];
      this._listeners.set(type, list.filter((entry) => entry.fn !== fn));
    },
  };

  function liveListenerCount(targetFilter = null) {
    let count = 0;
    const countNode = (node) => {
      if (!targetFilter || targetFilter === node) {
        for (const list of node._listeners.values()) count += list.length;
      }
      for (const child of node.children ?? []) countNode(child);
    };
    if (!targetFilter || targetFilter === doc) {
      for (const list of doc._listeners.values()) count += list.length;
    }
    countNode(body);
    return count;
  }

  return { doc, body, tracked, liveListenerCount };
}

function makeExtensionApi(overrides = {}) {
  const values = new Map(Object.entries({ ...DEFAULTS, ...overrides }));
  return {
    settings: {
      canSet: true,
      get: (id) => (values.has(id) ? values.get(id) : null),
      set: async (id, value) => { values.set(id, value); },
    },
  };
}

test("ATTRIBUTE_USAGE_QUERY avoids :harc, :entity/attrs, and :attrs/lookup", () => {
  assert.equal(ATTRIBUTE_USAGE_QUERY.includes(":harc"), false);
  assert.equal(ATTRIBUTE_USAGE_QUERY.includes(":entity/attrs"), false);
  assert.equal(ATTRIBUTE_USAGE_QUERY.includes(":attrs/lookup"), false);
  assert.equal(ATTRIBUTE_USAGE_QUERY.includes(":block/refs"), true);
  assert.equal(ATTRIBUTE_USAGE_QUERY.includes("starts-with?"), true);
});

test("host.attributeUsage uses async.q when present, falls back to setTimeout + q, and cancels via AbortSignal", async () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const fakeHost = createFakeHost(graph, { lifecycle });

  // 1. Fixture graph returns usage counts including unassigned attributes and single-use ones.
  const rows = await fakeHost.attributeUsage();
  const byName = new Map(rows.map((r) => [r.name, r.uses]));
  assert.ok(byName.get("Owner") >= 2, "Owner usage counted");
  assert.ok(byName.get("Status") >= 2, "Status usage counted");
  assert.equal(byName.get("Priority"), 1, "Priority is used once");
  assert.equal(byName.get("Reviewer"), 1, "Reviewer is used once");

  // 2. Fallback to sync data.q via setTimeout when data.async is absent.
  let syncCalls = 0;
  let ranSynchronously = true;
  const syncHost = createHost({
    lifecycle: createLifecycle(),
    api: {
      data: {
        pull: () => null,
        q: (query) => {
          syncCalls += 1;
          assert.equal(query, ATTRIBUTE_USAGE_QUERY);
          return [["Owner", 4], ["Rare", 1]];
        },
      },
    },
  });
  const pending = syncHost.attributeUsage();
  assert.equal(syncCalls, 0, "sync fallback defers via setTimeout so the click paints first");
  ranSynchronously = false;
  const fallbackRows = await pending;
  assert.equal(ranSynchronously, false);
  assert.equal(syncCalls, 1);
  assert.deepEqual(fallbackRows, [{ name: "Owner", uses: 4 }, { name: "Rare", uses: 1 }]);

  // 3. AbortSignal cancels before sync timer fires without running query.
  let cancelledCalls = 0;
  const cancelHost = createHost({
    lifecycle: createLifecycle(),
    api: {
      data: {
        pull: () => null,
        q: () => {
          cancelledCalls += 1;
          return [["Owner", 4]];
        },
      },
    },
  });
  const controller = new AbortController();
  const cancelledPromise = cancelHost.attributeUsage({ signal: controller.signal });
  controller.abort();
  await assert.rejects(cancelledPromise, (err) => err?.name === "AbortError");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cancelledCalls, 0, "aborted sync scan never runs data.q");

  await lifecycle.dispose();
});

test("opening Compass and opening the Relation words panel run zero usage scans until Scan graph is clicked", async () => {
  const { doc } = makeTinyDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const graph = createGraph();
    const lifecycle = createLifecycle();
    const host = createFakeHost(graph, { lifecycle });
    const extensionAPI = makeExtensionApi();
    await initializeSettings(extensionAPI);

    const root = doc.createElement("div");
    const stage = doc.createElement("div");
    root.append(stage);
    doc.body.append(root);

    let loadCount = 0;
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
      load: () => { loadCount += 1; },
    };

    const words = createWords(ctx);
    host.roamApi.resetCounts();

    // Open Compass snapshot + open Relation words panel -> zero usage queries!
    host.snapshot("p-alpha");
    const qAfterOpen = host.roamApi.counts.q;
    const usageCallsBefore = host.calls.filter(([name]) => name === "attributeUsage").length;
    assert.equal(usageCallsBefore, 0);

    words.open();
    assert.equal(words.isOpen(), true);
    assert.equal(host.roamApi.counts.q, qAfterOpen, "opening Relation words runs zero Roam q queries");
    assert.equal(host.calls.filter(([name]) => name === "attributeUsage").length, 0, "no attributeUsage call on open");

    // Clicking Scan graph triggers exactly one usage scan.
    const scanBtn = root.querySelector(".compass-words-scan");
    assert.ok(scanBtn);
    scanBtn.dispatchEvent({ type: "click" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(host.calls.filter(([name]) => name === "attributeUsage").length, 1);
    assert.equal(host.roamApi.counts.q, qAfterOpen + 1);
    assert.equal(loadCount, 0);

    // describe(name) returns word metadata including scanned unassigned words.
    const owner = words.describe("owner");
    assert.equal(owner?.name, "Owner");
    assert.equal(owner?.side, "unassigned");
    assert.equal(words.describe("nonexistent-xyz"), null);

    await lifecycle.dispose();
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test("host.insertRelationWord handles empty block, non-empty block, Shift+Enter existing/roam/meta/last, and read-only refusal", async () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });

  // 1. Empty block -> updates in place and focuses with cursor at end.
  const emptyUid = graph.addBlock("p-alpha", "");
  const resEmpty = await host.insertRelationWord({ mode: "block", word: "Friend", blockUid: emptyUid, windowId: "w1" });
  assert.equal(resEmpty.ok, true);
  assert.equal(resEmpty.action, "updated");
  assert.equal(host.blockInfo(emptyUid)?.string, "Friend:: ");
  assert.deepEqual(host.roamApi.ui.getLastFocusCall(), {
    location: { "block-uid": emptyUid, "window-id": "w1" },
    selection: { start: "Friend:: ".length, end: "Friend:: ".length },
  });

  // 2. Non-empty block -> adds child block last and focuses it.
  const taskUid = graph.addBlock("p-alpha", "Ship release");
  graph.addBlock("p-alpha", "First child", { parentUid: taskUid });
  const resChild = await host.insertRelationWord({ mode: "block", word: "Owner", blockUid: taskUid, windowId: "w1" });
  assert.equal(resChild.ok, true);
  assert.equal(resChild.action, "created-child");
  const taskSource = host.sourceBlock(taskUid);
  assert.equal(taskSource.children.length, 2);
  assert.equal(taskSource.children[1].uid, resChild.uid);
  assert.equal(taskSource.children[1].string, "Owner:: ");
  assert.deepEqual(host.roamApi.ui.getLastFocusCall(), {
    location: { "block-uid": resChild.uid, "window-id": "w1" },
    selection: { start: "Owner:: ".length, end: "Owner:: ".length },
  });

  // 3. Shift+Enter when page already has attribute inside roam/meta:: (case-insensitive) -> focuses existing block.
  const resMetaExisting = await host.insertRelationWord({
    mode: "page",
    word: "status",
    blockUid: "b-meta-summary",
    windowId: "w2",
  });
  assert.equal(resMetaExisting.ok, true);
  assert.equal(resMetaExisting.action, "focused-existing");
  assert.equal(resMetaExisting.uid, "b-meta-status");
  assert.deepEqual(host.roamApi.ui.getLastFocusCall(), {
    location: { "block-uid": "b-meta-status", "window-id": "w2" },
    selection: { start: "Status:: Active #.draft".length, end: "Status:: Active #.draft".length },
  });

  // 4. Shift+Enter when page has roam/meta:: but not that attribute -> creates inside roam/meta::.
  const resMetaNew = await host.insertRelationWord({
    mode: "page",
    word: "Friend",
    blockUid: "b-meta-summary",
    windowId: "w2",
  });
  assert.equal(resMetaNew.ok, true);
  assert.equal(resMetaNew.action, "created-page");
  assert.equal(resMetaNew.parentUid, "b-meta-wrap");
  assert.equal(host.blockInfo(resMetaNew.uid)?.string, "Friend:: ");

  // 5. Shift+Enter when page has no roam/meta:: and no attribute -> creates last on page.
  const plainPageUid = graph.addPage("Plain Note");
  const b1 = graph.addBlock(plainPageUid, "Some prose");
  const resPlainNew = await host.insertRelationWord({
    mode: "page",
    word: "Parent",
    blockUid: b1,
    windowId: "w3",
  });
  assert.equal(resPlainNew.ok, true);
  assert.equal(resPlainNew.action, "created-page");
  assert.equal(resPlainNew.parentUid, plainPageUid);
  assert.equal(host.blockInfo(resPlainNew.uid)?.string, "Parent:: ");

  // 6. Read-only attributes are refused.
  const resRO = await host.insertRelationWord({ mode: "block", word: "BT_attrProject", blockUid: taskUid });
  assert.equal(resRO.ok, false);
  assert.equal(resRO.reason, "read-only");

  await lifecycle.dispose();
});

test("word picker adds zero listeners while closed, removes all on close and on unload, and works with Compass closed", async () => {
  const { doc, liveListenerCount } = makeTinyDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const graph = createGraph();
    const lifecycle = createLifecycle();
    const host = createFakeHost(graph, { lifecycle });
    const extensionAPI = makeExtensionApi();

    const picker = createWordPicker({ extensionAPI, host, lifecycle });

    // 1. Before opening: zero DOM nodes and zero listeners anywhere.
    assert.equal(liveListenerCount(), 0, "picker adds zero listeners before opening");
    assert.equal(doc.querySelector(".compass-word-picker"), null);

    // 2. With no focused block: shows toast, does not open picker, adds zero listeners.
    assert.equal(picker.open(), false);
    assert.equal(picker.isOpen(), false);
    assert.ok(doc.querySelector(".compass-roam-toast"), "shows toast when no block is focused");
    assert.equal(liveListenerCount(), 0, "still zero listeners when no block is focused");

    // 3. Focus a block (with Compass never opened), open picker -> works, excludes read-only words.
    const emptyUid = graph.addBlock("p-alpha", "");
    host.roamApi.ui.setFocusedBlock(emptyUid, "main-win");
    assert.equal(picker.open(), true);
    assert.equal(picker.isOpen(), true);
    const pickerNode = doc.querySelector(".compass-word-picker");
    assert.ok(pickerNode, "picker mounts in document.body");
    assert.ok(liveListenerCount() > 0, "listeners active while open");
    const renderedWords = pickerNode.querySelectorAll(".compass-wp-item").map((el) => el.dataset.word);
    assert.equal(renderedWords.includes("BT_attrProject"), false, "read-only words never offered in picker");
    assert.equal(renderedWords.includes("Parent"), true);

    // 4. Press Escape -> closes picker, removes EVERY listener and DOM node, returns focus to block.
    pickerNode.dispatchEvent({ type: "keydown", key: "Escape" });
    assert.equal(picker.isOpen(), false);
    assert.equal(doc.querySelector(".compass-word-picker"), null);
    assert.equal(liveListenerCount(), 0, "every listener removed after close");
    assert.equal(host.roamApi.ui.getLastFocusCall()?.location?.["block-uid"], emptyUid);

    // 5. Open again, unload while open -> lifecycle.dispose removes picker, toast, and every listener.
    assert.equal(picker.open(), true);
    assert.ok(doc.querySelector(".compass-word-picker"));
    await lifecycle.dispose();
    assert.equal(picker.isOpen(), false);
    assert.equal(doc.querySelector(".compass-word-picker"), null);
    assert.equal(doc.querySelector(".compass-roam-toast"), null);
    assert.equal(liveListenerCount(), 0, "every listener removed on unload");
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test("TYPE_BLOCKS_QUERY avoids :harc, :entity/attrs, :attrs/lookup, and list inputs", () => {
  assert.equal(TYPE_BLOCKS_QUERY.includes(":harc"), false);
  assert.equal(TYPE_BLOCKS_QUERY.includes(":entity/attrs"), false);
  assert.equal(TYPE_BLOCKS_QUERY.includes(":attrs/lookup"), false);
  assert.equal(TYPE_BLOCKS_QUERY.includes("..."), false);
  assert.equal(TYPE_BLOCKS_QUERY.includes(":in $ ?attr"), true);
});

test("host.typeUsage counts type values across the graph and cancels via AbortSignal", async () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });

  const rows = await host.typeUsage("Type");
  const byName = new Map(rows.map((r) => [r.name, r.uses]));
  assert.equal(byName.get("Task"), 3);
  assert.equal(byName.get("Project"), 3);
  assert.equal(byName.get("Source"), 2);

  // AbortSignal cancels before sync timer fires.
  let cancelledCalls = 0;
  const cancelHost = createHost({
    lifecycle: createLifecycle(),
    api: {
      data: {
        pull: () => null,
        q: () => {
          cancelledCalls += 1;
          return [];
        },
      },
    },
  });
  const controller = new AbortController();
  const pending = cancelHost.typeUsage("Type", { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (err) => err?.name === "AbortError");
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(cancelledCalls, 0);

  await lifecycle.dispose();
});

test("undoAttributeWrite refuses to delete a created block that gained a child", async () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });
  const page = graph.addPage("Child Guard Page");
  const created = await host.writeAttribute({
    centerUid: page,
    attribute: "Type",
    title: "Person",
    form: "ref",
    replaceSingle: true,
  });
  assert.equal(created.ok, true);
  assert.equal(created.undo?.op, "create");
  const childUid = graph.addBlock(page, "note typed after the write", { parentUid: created.undo.uid });

  const deletes = [];
  const realDelete = host.roamApi.data.block.delete;
  host.roamApi.data.block.delete = async (arg) => {
    deletes.push(arg);
    return realDelete(arg);
  };

  const undone = await host.undoAttributeWrite(created.undo);
  assert.equal(undone.ok, false);
  assert.equal(undone.reason, "changed");
  assert.equal(deletes.length, 0);
  assert.equal(host.blockInfo(created.undo.uid)?.string, "Type:: [[Person]]");
  assert.equal(host.blockInfo(childUid)?.string, "note typed after the write");

  await lifecycle.dispose();
});

test("host.writeAttribute with replaceSingle & form writes text/ref, replaces single, adds on multi-value, and undoAttributeWrite restores exact previous text", async () => {
  const graph = createGraph();
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });

  // 1. Page with single Type:: Project (text form) -> replaces in place with text form; Undo restores exact previous string.
  const beforeStr = host.blockInfo("b-alpha-type")?.string;
  assert.equal(beforeStr, "Type:: Project");
  const replaced = await host.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Type",
    title: "Area",
    form: "text",
    replaceSingle: true,
  });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.action, "replaced");
  assert.equal(replaced.count, 1);
  assert.equal(host.blockInfo("b-alpha-type")?.string, "Type:: Area");
  assert.equal(replaced.undo?.previousString, "Type:: Project");

  const undoneReplace = await host.undoAttributeWrite(replaced.undo);
  assert.equal(undoneReplace.ok, true);
  assert.equal(host.blockInfo("b-alpha-type")?.string, "Type:: Project");

  // 2. Page with no Type:: -> creates with page ref when form === "ref"; Undo deletes the newly created block.
  const blankPage = graph.addPage("Untyped Page");
  const created = await host.writeAttribute({
    centerUid: blankPage,
    attribute: "Type",
    title: "Person",
    form: "ref",
    replaceSingle: true,
  });
  assert.equal(created.ok, true);
  assert.equal(created.action, "created");
  assert.equal(created.count, 1);
  assert.equal(created.undo?.op, "create");
  assert.equal(host.blockInfo(created.undo.uid)?.string, "Type:: [[Person]]");

  const undoneCreate = await host.undoAttributeWrite(created.undo);
  assert.equal(undoneCreate.ok, true);
  assert.equal(host.blockInfo(created.undo.uid), null);

  // 3. Page with two existing Type:: values -> adds rather than replacing and reports count 3; Undo restores exact 2-value string.
  const multiPage = graph.addPage("Multi Typed");
  const multiBlk = graph.addBlock(multiPage, "Type:: [[Project]] [[Area]]");
  const added = await host.writeAttribute({
    centerUid: multiPage,
    attribute: "Type",
    title: "Goal",
    form: "ref",
    replaceSingle: true,
  });
  assert.equal(added.ok, true);
  assert.equal(added.action, "added");
  assert.equal(added.count, 3);
  assert.equal(host.blockInfo(multiBlk)?.string, "Type:: [[Project]] [[Area]] [[Goal]]");

  // 4. Undo refuses cleanly if the block was modified externally since write.
  await host.roamApi.data.block.update({ block: { uid: multiBlk, string: "Type:: [[Changed]]" } });
  const staleUndo = await host.undoAttributeWrite(added.undo);
  assert.equal(staleUndo.ok, false);
  assert.equal(staleUndo.reason, "changed");
  assert.equal(host.blockInfo(multiBlk)?.string, "Type:: [[Changed]]");

  // 5. Same multi-type add behavior holds with harcs: true.
  const harcLifecycle = createLifecycle();
  const harcGraph = createGraph();
  const harcMulti = harcGraph.addPage("Harc Multi");
  const hm1 = harcGraph.addBlock(harcMulti, "Type:: Project");
  const hm2 = harcGraph.addBlock(harcMulti, "Type:: Area");
  const harcHost = createFakeHost(harcGraph, { lifecycle: harcLifecycle, harcs: true });
  const harcAdd = await harcHost.writeAttribute({
    centerUid: harcMulti,
    attribute: "Type",
    title: "Milestone",
    form: "text",
    replaceSingle: true,
  });
  assert.equal(harcAdd.ok, true);
  assert.equal(harcAdd.action, "added");
  assert.equal(harcAdd.count, 3);
  assert.equal(harcHost.blockInfo(hm1)?.string, "Type:: Project");
  assert.equal(harcHost.blockInfo(hm2)?.string, "Type:: Area");
  await harcLifecycle.dispose();

  await lifecycle.dispose();
});

test("words Set type chooses write form (ref vs text) from sessionAttrs and defaults to ref with no evidence", async () => {
  const { doc } = makeTinyDom();
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    async function runSetTypeWithSession(sessionMap) {
      const lifecycle = createLifecycle();
      const extensionAPI = makeExtensionApi();
      await initializeSettings(extensionAPI);
      const root = doc.createElement("div");
      const stage = doc.createElement("div");
      root.append(stage);
      doc.body.append(root);

      const writes = [];
      const ctx = {
        extensionAPI,
        lifecycle,
        host: {
          async writeAttribute(req) {
            writes.push(req);
            return { ok: true, action: "created", count: 1, undo: { op: "create", uid: "u-new", writtenString: "Type:: x" } };
          },
          async undoAttributeWrite() { return { ok: true }; },
        },
        dom: { root, stage },
        state: {
          settings: { typeAttribute: "Type", typeStyles: { version: 1, types: {} } },
          hood: { center: { uid: "p-target", kind: "page", title: "Target" }, nodes: [] },
          nodeEls: new Map(),
        },
        sessionAttrs: () => sessionMap,
        titleOf: () => "Target",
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

      const words = createWords(ctx);
      const menu = words.nodeMenu("p-target", { uid: "p-target", kind: "page", title: "Target" });
      const setTypeEntry = menu.find((m) => m.title === "Set type…");
      assert.ok(setTypeEntry, "nodeMenu exposes Set type… for page nodes");
      setTypeEntry.run();
      const input = root.querySelector(".compass-set-type-input");
      input.value = "Book";
      input.dispatchEvent({ type: "input" });
      const newBtn = root.querySelector(".compass-set-type-new");
      newBtn.dispatchEvent({ type: "click" });
      await new Promise((r) => setTimeout(r, 10));
      await lifecycle.dispose();
      return writes[0];
    }

    // 1. No evidence -> defaults to page ref.
    const noEv = await runSetTypeWithSession(new Map());
    assert.equal(noEv?.form, "ref");
    assert.equal(noEv?.replaceSingle, true);

    // 2. Majority text -> writes text form.
    const textEv = await runSetTypeWithSession(new Map([
      ["p1", { type: { name: "Type", values: [{ text: "Project" }] } }],
      ["p2", { type: { name: "Type", values: [{ text: "Task" }] } }],
    ]));
    assert.equal(textEv?.form, "text");

    // 3. Majority ref -> writes ref form.
    const refEv = await runSetTypeWithSession(new Map([
      ["p1", { type: { name: "Type", values: [{ uid: "u1", title: "Project" }] } }],
      ["p2", { type: { name: "Type", values: [{ uid: "u2", title: "Task" }] } }],
      ["p3", { type: { name: "Type", values: [{ text: "Note" }] } }],
    ]));
    assert.equal(refEv?.form, "ref");
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

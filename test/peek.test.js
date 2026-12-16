import assert from "node:assert/strict";
import test from "node:test";

import { createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import {
  PEEK_DEFAULT_HEIGHT,
  PEEK_DEFAULT_WIDTH,
  PEEK_MARGIN,
  PEEK_MIN_HEIGHT,
  PEEK_MIN_WIDTH,
  canRenameNode,
  clampBounds,
  clampDrag,
  clampResize,
  isEditorElement,
  isInsidePeek,
  isPeekableNode,
  linkTextForNode,
  peekKeyDisposition,
  placePeek,
  renameReasonMessage,
} from "../src/model/peek.js";
import { mountOverlay } from "../src/view/overlay.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function rectsOverlap(a, b) {
  const aRight = a.x + a.w;
  const aBottom = a.y + a.h;
  const bRight = b.right ?? (b.left + b.width);
  const bBottom = b.bottom ?? (b.top + b.height);
  return a.x < bRight && aRight > b.left && a.y < bBottom && aBottom > b.top;
}

function insideBounds(rect, bounds, margin = PEEK_MARGIN) {
  assert.ok(rect.x >= margin, `x ${rect.x} >= ${margin}`);
  assert.ok(rect.y >= margin, `y ${rect.y} >= ${margin}`);
  assert.ok(rect.x + rect.w <= bounds.width - margin, `right ${rect.x + rect.w} <= ${bounds.width - margin}`);
  assert.ok(rect.y + rect.h <= bounds.height - margin, `bottom ${rect.y + rect.h} <= ${bounds.height - margin}`);
  assert.ok(rect.w <= bounds.width - 2 * margin, `width ${rect.w} <= ${bounds.width - 2 * margin}`);
  assert.ok(rect.h <= bounds.height - 2 * margin, `height ${rect.h} <= ${bounds.height - 2 * margin}`);
}

test("placePeek places beside anchor on side with more room, never overlaps anchor, and respects max size", () => {
  const bounds = { width: 1440, height: 900 };

  const leftAnchor = { left: 120, top: 380, right: 320, bottom: 420, width: 200, height: 40 };
  const onRight = placePeek({ anchor: leftAnchor, bounds });
  assert.equal(onRight.side, "right");
  assert.equal(onRight.w, PEEK_DEFAULT_WIDTH);
  assert.equal(onRight.h, PEEK_DEFAULT_HEIGHT);
  assert.equal(rectsOverlap(onRight, leftAnchor), false);
  insideBounds(onRight, bounds);

  const rightAnchor = { left: 1080, top: 380, right: 1280, bottom: 420, width: 200, height: 40 };
  const onLeft = placePeek({ anchor: rightAnchor, bounds });
  assert.equal(onLeft.side, "left");
  assert.equal(rectsOverlap(onLeft, rightAnchor), false);
  insideBounds(onLeft, bounds);

  const centerWideBounds = { width: 620, height: 820 };
  const centerAnchor = { left: 170, top: 100, right: 450, bottom: 160, width: 280, height: 60 };
  const below = placePeek({ anchor: centerAnchor, bounds: centerWideBounds });
  assert.equal(below.side, "bottom");
  assert.equal(rectsOverlap(below, centerAnchor), false);
  insideBounds(below, centerWideBounds);

  // Tight overlay where card must shrink to fit overlay minus 24 px without covering anchor.
  const tightBounds = { width: 520, height: 460 };
  const midAnchor = { left: 160, top: 200, right: 360, bottom: 250, width: 200, height: 50 };
  const tight = placePeek({ anchor: midAnchor, bounds: tightBounds });
  assert.equal(rectsOverlap(tight, midAnchor), false);
  insideBounds(tight, tightBounds);
});

test("clampDrag keeps card fully inside overlay at every edge", () => {
  const bounds = { width: 1000, height: 700 };
  const base = { x: 200, y: 150, w: 420, h: 480 };

  const topLeft = clampDrag(base, -900, -900, bounds);
  assert.equal(topLeft.x, PEEK_MARGIN);
  assert.equal(topLeft.y, PEEK_MARGIN);
  insideBounds(topLeft, bounds);

  const bottomRight = clampDrag(base, 2000, 2000, bounds);
  assert.equal(bottomRight.x, bounds.width - PEEK_MARGIN - base.w);
  assert.equal(bottomRight.y, bounds.height - PEEK_MARGIN - base.h);
  insideBounds(bottomRight, bounds);
});

test("clampResize enforces minimum 280x200 and overlay-minus-24 bounds", () => {
  const bounds = { width: 900, height: 650 };
  const base = { x: 100, y: 80, w: 420, h: 400 };

  const tooSmall = clampResize(base, -500, -500, bounds);
  assert.equal(tooSmall.w, PEEK_MIN_WIDTH);
  assert.equal(tooSmall.h, PEEK_MIN_HEIGHT);
  assert.equal(tooSmall.x, base.x);
  assert.equal(tooSmall.y, base.y);

  const tooBig = clampResize(base, 1500, 1500, bounds);
  assert.equal(tooBig.x + tooBig.w, bounds.width - PEEK_MARGIN);
  assert.equal(tooBig.y + tooBig.h, bounds.height - PEEK_MARGIN);
  insideBounds(tooBig, bounds);
});

test("clampBounds shrinks and shifts card when overlay bounds shrink", () => {
  const original = { x: 800, y: 400, w: 420, h: 480 };
  const shrunk = clampBounds(original, { width: 360, height: 280 });
  assert.equal(shrunk.w, 336);
  assert.equal(shrunk.h, 256);
  assert.equal(shrunk.x, PEEK_MARGIN);
  assert.equal(shrunk.y, PEEK_MARGIN);
  insideBounds(shrunk, { width: 360, height: 280 });
});

test("peekKeyDisposition guards every key inside peek and enforces two-step Escape for editors", () => {
  const card = {
    tagName: "DIV",
    hidden: false,
    children: [],
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === card) return true;
        cur = cur.parentElement ?? null;
      }
      return false;
    },
  };
  const headerBtn = { tagName: "BUTTON", parentElement: card };
  const textarea = { tagName: "TEXTAREA", parentElement: card };
  const editable = { tagName: "DIV", isContentEditable: true, attrs: { contenteditable: "true" }, parentElement: card };
  const nestedSpan = { tagName: "SPAN", parentElement: editable };
  const outsideStage = { tagName: "DIV", parentElement: null };

  assert.equal(isEditorElement(textarea, card), true);
  assert.equal(isEditorElement(editable, card), true);
  assert.equal(isEditorElement(nestedSpan, card), true);
  assert.equal(isEditorElement(headerBtn, card), false);
  assert.equal(isInsidePeek(nestedSpan, card), true);
  assert.equal(isInsidePeek(outsideStage, card), false);

  assert.equal(peekKeyDisposition({ event: { key: "a", target: outsideStage }, peekEl: card }), "outside");

  for (const key of ["a", "ArrowLeft", "ArrowDown", "Enter", "Backspace", "Tab", " ", "/", "?", ".", "0"]) {
    assert.equal(
      peekKeyDisposition({ event: { key, target: textarea }, peekEl: card, activeElement: textarea }),
      "pass",
      `${key} inside textarea passes to Roam`,
    );
    assert.equal(
      peekKeyDisposition({ event: { key, target: nestedSpan }, peekEl: card, activeElement: editable }),
      "pass",
      `${key} inside contenteditable passes to Roam`,
    );
    assert.equal(
      peekKeyDisposition({ event: { key, target: card }, peekEl: card, activeElement: card }),
      "pass",
      `${key} on card itself passes`,
    );
  }

  // Ctrl+ArrowUp inside card passes.
  assert.equal(
    peekKeyDisposition({
      event: { key: "ArrowUp", ctrlKey: true, target: textarea },
      peekEl: card,
      activeElement: textarea,
    }),
    "pass",
  );

  // Escape when defaultPrevented is true passes (Roam consumed it).
  assert.equal(
    peekKeyDisposition({
      event: { key: "Escape", defaultPrevented: true, target: card },
      peekEl: card,
      activeElement: card,
    }),
    "pass",
  );

  // First Escape in textarea or contenteditable passes to Roam (even if Roam synchronously blurred focus).
  assert.equal(
    peekKeyDisposition({
      event: { key: "Escape", defaultPrevented: false, target: textarea },
      peekEl: card,
      activeElement: card,
    }),
    "pass",
  );
  assert.equal(
    peekKeyDisposition({
      event: { key: "Escape", defaultPrevented: false, target: nestedSpan },
      peekEl: card,
      activeElement: editable,
    }),
    "pass",
  );

  // Second Escape (focus on card or non-editor header button, defaultPrevented false) closes peek only.
  assert.equal(
    peekKeyDisposition({
      event: { key: "Escape", defaultPrevented: false, target: card },
      peekEl: card,
      activeElement: card,
    }),
    "close-peek",
  );
  assert.equal(
    peekKeyDisposition({
      event: { key: "Escape", defaultPrevented: false, target: headerBtn },
      peekEl: card,
      activeElement: headerBtn,
    }),
    "close-peek",
  );

  // Hidden card returns "outside".
  card.hidden = true;
  assert.equal(peekKeyDisposition({ event: { key: "a", target: textarea }, peekEl: card }), "outside");
});

test("isPeekableNode, canRenameNode, linkTextForNode, and renameReasonMessage handle every kind", () => {
  assert.equal(isPeekableNode({ uid: "p1", kind: "page", title: "Page" }), true);
  assert.equal(isPeekableNode({ uid: "b1", kind: "block", title: "Block" }), true);
  assert.equal(isPeekableNode({ uid: "g1", kind: "group", title: "Tasks" }), false);
  assert.equal(isPeekableNode({ uid: "bd1", kind: "page", style: "board", title: "Board" }), false);
  assert.equal(isPeekableNode({ uid: "d1", kind: "block", plexus: "drawing", title: "Drawing" }), false);
  assert.equal(isPeekableNode({ uid: "r1", kind: "block", plexus: "region", title: "Region" }), false);
  assert.equal(isPeekableNode({ uid: "d2", kind: "block", string: "{{[[excalidraw]]}}" }), false);

  assert.equal(canRenameNode({ uid: "p1", kind: "page", title: "Project Alpha" }), true);
  assert.equal(canRenameNode({ uid: "p-bt", kind: "page", title: "BT_attrDue" }), false);
  assert.equal(canRenameNode({ uid: "p-al", kind: "page", title: "Aliases" }), false);
  assert.equal(canRenameNode({ uid: "p-rj", kind: "page", title: "roam/js" }), false);
  assert.equal(canRenameNode({ uid: "03-18-2026", kind: "page", title: "March 18th, 2026" }), false);
  assert.equal(canRenameNode({ uid: "bd1", kind: "page", style: "board", title: "My Board" }), false);
  assert.equal(canRenameNode({ uid: "cd1", kind: "page", style: "card", title: "My Card" }), false);
  assert.equal(canRenameNode({ uid: "b1", kind: "block", title: "Block" }), false);

  assert.equal(linkTextForNode({ uid: "p1", kind: "page", title: "Project Alpha" }), "[[Project Alpha]]");
  assert.equal(linkTextForNode({ uid: "b1", kind: "block", title: "Some block" }), "((b1))");
  assert.equal(renameReasonMessage("exists"), "A page with that name exists");
  assert.equal(renameReasonMessage("reserved"), "This page belongs to Roam or another extension.");
});

test("host mount wrappers validate availability, pass exact options, and never throw", async () => {
  const lifecycle = createLifecycle();
  const seen = [];
  let failSync = false;
  let failAsync = false;

  const incompleteApi = { ui: { components: { renderPage() {}, renderBlock() {} } } };
  const incompleteHost = createHost({ lifecycle, api: incompleteApi });
  assert.equal(incompleteHost.canMount(), false);
  assert.deepEqual(await incompleteHost.mountPage({}, "p1"), { ok: false, reason: "unavailable" });
  assert.deepEqual(await incompleteHost.mountBlock({}, "b1"), { ok: false, reason: "unavailable" });
  assert.deepEqual(await incompleteHost.unmount({}), { ok: false, reason: "unavailable" });

  const api = {
    ui: {
      components: {
        renderPage(opts) {
          seen.push(["renderPage", opts]);
          if (failSync) throw new Error("sync boom");
          if (failAsync) return Promise.reject(new Error("async boom"));
          return Promise.resolve();
        },
        renderBlock(opts) {
          seen.push(["renderBlock", opts]);
          if (failSync) throw new Error("sync boom");
          return Promise.resolve();
        },
        unmountNode(opts) {
          seen.push(["unmountNode", opts]);
          if (failSync) throw new Error("unmount boom");
          return Promise.resolve();
        },
      },
    },
  };

  const host = createHost({ lifecycle, api });
  const el = { id: "slot" };
  assert.equal(host.canMount(), true);
  assert.deepEqual(await host.mountPage(el, "p-1"), { ok: true });
  assert.deepEqual(seen[0], ["renderPage", { uid: "p-1", el, "hide-mentions?": true }]);
  assert.deepEqual(await host.mountBlock(el, "b-1"), { ok: true });
  assert.deepEqual(seen[1], ["renderBlock", { uid: "b-1", el, "zoom-path?": true }]);
  assert.deepEqual(await host.unmount(el), { ok: true });
  assert.deepEqual(seen[2], ["unmountNode", { el }]);

  const origErr = console.error;
  console.error = () => {};
  try {
    failSync = true;
    const r1 = await host.mountPage(el, "p-1");
    assert.equal(r1.ok, false);
    assert.equal(r1.reason, "sync boom");
    const r2 = await host.mountBlock(el, "b-1");
    assert.equal(r2.ok, false);
    const r3 = await host.unmount(el);
    assert.equal(r3.ok, false);

    failSync = false;
    failAsync = true;
    const r4 = await host.mountPage(el, "p-1");
    assert.equal(r4.ok, false);
    assert.equal(r4.reason, "async boom");
  } finally {
    console.error = origErr;
    await lifecycle.dispose();
  }
});

test("host.renamePage refuses empty, existing, daily, reserved, and unverified renames, and renames valid pages", async () => {
  const lifecycle = createLifecycle();
  const graph = createGraph();
  const host = createFakeHost(graph, { lifecycle });

  const reservedBtUid = graph.addPage("BT_attrDue", { uid: "p-bt-due" });
  const reservedAliasesUid = graph.addPage("Aliases", { uid: "p-aliases" });
  const reservedRoamUid = graph.addPage("roam/js", { uid: "p-roam-js" });

  let updateCalls = 0;
  const origUpdate = host.roamApi.data.page.update;
  host.roamApi.data.page.update = async (args) => {
    updateCalls += 1;
    return origUpdate(args);
  };

  try {
    assert.deepEqual(await host.renamePage("p-alpha", "   "), { ok: false, reason: "empty" });
    assert.deepEqual(await host.renamePage("03-18-2026", "Not A Daily"), { ok: false, reason: "daily" });
    assert.deepEqual(await host.renamePage("p-alpha", "Project Beta"), { ok: false, reason: "exists" });

    // Refuses reserved current titles with zero writes.
    assert.deepEqual(await host.renamePage(reservedBtUid, "Ordinary Name"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage(reservedAliasesUid, "Ordinary Name"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage(reservedRoamUid, "Ordinary Name"), { ok: false, reason: "reserved" });

    // Refuses renaming an ordinary page into a reserved name (even before exists check) with zero writes.
    assert.deepEqual(await host.renamePage("p-beta", "BT_attrDue"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage("p-beta", "BT_attrCustom"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage("p-beta", "Aliases"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage("p-beta", "roam/js"), { ok: false, reason: "reserved" });
    assert.deepEqual(await host.renamePage("p-beta", "roam/css"), { ok: false, reason: "reserved" });
    assert.equal(updateCalls, 0, "refused renames must make zero page.update write calls");

    const okRes = await host.renamePage("p-beta", "Project Beta Renamed");
    assert.deepEqual(okRes, { ok: true, title: "Project Beta Renamed" });
    assert.equal(host.pageByTitle("Project Beta Renamed")?.uid, "p-beta");
    // Fixture rewrites [[Project Beta]] references like Roam does.
    const alpha = graph.pages.find((p) => p.uid === "p-alpha");
    const friendBlk = alpha.children.find((b) => b.uid === "b-alpha-friend");
    assert.equal(friendBlk.string, "Friend:: [[Project Beta Renamed]]");

    // Simulate Roam ignoring a rename so read-back catches it.
    host.roamApi.data.page.update = async () => {};
    const unverified = await host.renamePage("p-kickoff", "Kickoff Two");
    assert.equal(unverified.ok, false);
    assert.equal(unverified.reason, "unverified");
  } finally {
    await lifecycle.dispose();
  }
});

// ---- Minimal DOM test harness for mount/unmount balance, listener hygiene, and overlay guard ----

function classNames(node) {
  return new Set(String(node.className || "").split(/\s+/).filter(Boolean));
}

function matchesOne(node, selector) {
  let rest = selector;
  if (!rest.startsWith(".") && !rest.startsWith("[")) {
    const tag = rest.split(/[.[\\]/)[0];
    if (tag && node.tag !== tag) return false;
    rest = rest.slice(tag.length);
  }
  while (rest.startsWith(".")) {
    const body = rest.slice(1);
    const next = body.search(/[.[\\]/);
    const name = next === -1 ? body : body.slice(0, next);
    if (!classNames(node).has(name)) return false;
    rest = next === -1 ? "" : body.slice(next);
  }
  if (rest === '[contenteditable="true"]') {
    return node.attrs?.contenteditable === "true" || node.contentEditable === "true";
  }
  if (rest.startsWith("[data-uid")) {
    const eq = /^\[data-uid="([^"]*)"\]/.exec(rest);
    if (eq) return node.dataset?.uid === eq[1];
    return node.dataset?.uid != null && String(node.dataset.uid) !== "";
  }
  return rest === "";
}

function matches(node, selector) {
  return String(selector || "").split(",").some((part) => matchesOne(node, part.trim()));
}

function listen(target) {
  const map = new Map();
  target._listeners = map;
  target.addEventListener = (type, fn) => {
    const list = map.get(type) ?? [];
    list.push(fn);
    map.set(type, list);
  };
  target.removeEventListener = (type, fn) => {
    const list = map.get(type);
    if (!list) return;
    const index = list.indexOf(fn);
    if (index >= 0) list.splice(index, 1);
  };
  target.dispatchEvent = (event) => {
    const currentEvent = event ?? {};
    if (!currentEvent.target) currentEvent.target = target;
    let stopped = false;
    const origPrevent = currentEvent.preventDefault;
    currentEvent.defaultPrevented = Boolean(currentEvent.defaultPrevented);
    currentEvent.preventDefault = () => {
      currentEvent.defaultPrevented = true;
      origPrevent?.();
    };
    currentEvent.stopPropagation = () => { stopped = true; };
    let current = target;
    while (current) {
      for (const fn of [...(current._listeners?.get(currentEvent.type) ?? [])]) fn(currentEvent);
      if (stopped) break;
      current = current.parentElement ?? null;
    }
    return !currentEvent.defaultPrevented;
  };
}

function makeFakeDom() {
  function make(tag) {
    const node = {
      tag,
      tagName: tag.toUpperCase(),
      className: "",
      children: [],
      dataset: {},
      attrs: {},
      style: { setProperty(k, v) { this[k] = v; } },
      hidden: false,
      value: "",
      textContent: "",
      parentElement: null,
      parentNode: null,
      offsetWidth: 200,
      offsetHeight: 120,
      get childElementCount() { return node.children.length; },
      getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 }),
      matches: (selector) => matches(node, selector),
      focus() {
        if (doc.activeElement === node) return;
        doc.activeElement = node;
        node.dispatchEvent({ type: "focusin", preventDefault() {}, stopPropagation() {} });
      },
      blur() {
        if (doc.activeElement === node) doc.activeElement = doc.body;
      },
      select() {},
      setAttribute(name, value) {
        node.attrs[name] = String(value);
        if (name === "class") node.className = String(value);
        if (name === "contenteditable") node.isContentEditable = value === "" || value === "true";
      },
      getAttribute: (name) => node.attrs[name] ?? null,
      removeAttribute(name) { delete node.attrs[name]; },
      classList: {
        contains: (name) => classNames(node).has(name),
        add: (...names) => {
          const set = classNames(node);
          for (const n of names) set.add(n);
          node.className = [...set].join(" ");
        },
        remove: (...names) => {
          const drop = new Set(names);
          node.className = [...classNames(node)].filter((n) => !drop.has(n)).join(" ");
        },
        toggle: (name, force) => {
          const next = force === undefined ? !classNames(node).has(name) : Boolean(force);
          if (next) node.classList.add(name);
          else node.classList.remove(name);
          return next;
        },
      },
      append(...kids) {
        for (const kid of kids) {
          if (!kid || typeof kid !== "object") continue;
          if (kid?.parentElement) kid.remove();
          kid.parentElement = node;
          kid.parentNode = node;
          node.children.push(kid);
        }
      },
      prepend(...kids) {
        for (const kid of [...kids].reverse()) node.append(kid);
        const moved = kids.filter(Boolean);
        node.children = [...moved, ...node.children.filter((kid) => !moved.includes(kid))];
      },
      insertBefore(newChild, refChild) {
        if (newChild?.parentElement) newChild.remove();
        newChild.parentElement = node;
        newChild.parentNode = node;
        const idx = node.children.indexOf(refChild);
        if (idx < 0) node.children.push(newChild);
        else node.children.splice(idx, 0, newChild);
        return newChild;
      },
      replaceChildren(...kids) {
        for (const kid of [...node.children]) kid.remove();
        if (kids.length) node.append(...kids);
      },
      remove() {
        const parent = node.parentElement;
        if (!parent) return;
        parent.children = parent.children.filter((kid) => kid !== node);
        node.parentElement = null;
        node.parentNode = null;
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = (cur) => {
          for (const child of cur.children || []) {
            if (matches(child, selector)) out.push(child);
            walk(child);
          }
        };
        walk(node);
        return out;
      },
      querySelector(selector) { return node.querySelectorAll(selector)[0] ?? null; },
      closest(selector) {
        let cur = node;
        while (cur) {
          if (cur.tag && matches(cur, selector)) return cur;
          cur = cur.parentElement ?? null;
        }
        return null;
      },
      contains(other) {
        let cur = other;
        while (cur) {
          if (cur === node) return true;
          cur = cur.parentElement ?? null;
        }
        return false;
      },
      click() {
        node.dispatchEvent({ type: "click", preventDefault() {}, stopPropagation() {} });
      },
    };
    node.ownerDocument = doc;
    Object.defineProperty(node, "isConnected", {
      get() {
        let cur = node;
        while (cur) {
          if (cur === doc || cur === doc.body || cur === doc.documentElement) return true;
          cur = cur.parentElement ?? null;
        }
        return false;
      },
    });
    listen(node);
    return node;
  }

  let doc;
  doc = make("document");
  const html = make("html");
  const body = make("body");
  doc.append(html);
  html.append(body);
  doc.documentElement = html;
  doc.body = body;
  doc.activeElement = null;
  doc.createElement = (tag) => make(tag);
  doc.createElementNS = (_ns, tag) => make(tag);
  doc.getElementById = () => null;
  return doc;
}

function listenerTotal(target) {
  let n = 0;
  for (const list of target._listeners?.values?.() ?? []) n += list.length;
  return n;
}

test("peek balances mounts and unmounts across open, replace, close, Compass close, and unload, with zero doc/window listeners while closed", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevComputed = globalThis.getComputedStyle;
  const doc = makeFakeDom();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  listen(globalThis);

  const settingsMap = new Map([["compass-guide-seen", true], ["compass-sidecar", false]]);
  const extensionAPI = {
    settings: {
      canSet: true,
      get: (key) => settingsMap.get(key) ?? null,
      set: async (key, value) => { settingsMap.set(key, value); },
    },
  };

  const lifecycle = createLifecycle();
  const graph = createGraph();
  const host = createFakeHost(graph, { lifecycle });

  let unmountWhileConnected = 0;
  const origUnmount = host.roamApi.ui.components.unmountNode;
  host.roamApi.ui.components.unmountNode = async (opts) => {
    assert.equal(opts.el.isConnected, true, "unmountNode must run before element is removed from DOM");
    unmountWhileConnected += 1;
    return origUnmount(opts);
  };

  const overlay = mountOverlay({ extensionAPI, lifecycle, host });
  const counts = host.roamApi.counts;

  try {
    const peek = overlay.features.get("peek");
    assert.ok(peek, "peek registers when host.canMount() is true");
    overlay.focusUid("p-alpha");

    const docBefore = listenerTotal(doc);
    const winBefore = listenerTotal(globalThis);

    // 1. Open page
    await peek.open({ uid: "p-task-1", kind: "page", title: "Task One" });
    assert.equal(peek.isOpen(), true);
    assert.equal(counts.renderPage, 1);
    assert.equal(counts.unmountNode, 0);
    assert.equal(listenerTotal(doc), docBefore, "opening peek adds zero document listeners");
    assert.equal(listenerTotal(globalThis), winBefore, "opening peek adds zero window listeners");

    // Verify key guard blocks features.any('onKey') directly too.
    let probeKeyFired = 0;
    overlay.features.add({
      name: "key-probe",
      onKey() {
        probeKeyFired += 1;
        return true;
      },
    });
    const ta = doc.querySelector(".compass-fake-textarea");
    assert.ok(ta, "fake textarea mounted inside peek body");
    ta.focus();
    const keyEvent = { type: "keydown", key: "t", target: ta };
    doc.dispatchEvent(keyEvent);
    assert.equal(probeKeyFired, 0, "overlay onKey must not fire feature onKey for event inside peek");
    assert.equal(keyEvent.defaultPrevented, false, "defaultPrevented must stay false for keys in peek");
    assert.equal(overlay.features.any("onKey", { key: "t", target: ta }), false, "features.any('onKey') also enforces peek guard");

    // 2. Replace with another page
    await peek.open({ uid: "p-task-2", kind: "page", title: "Task Two" });
    assert.equal(counts.renderPage, 2);
    assert.equal(counts.unmountNode, 1);

    // 3. Replace with block via openBlock
    await peek.openBlock("b-alpha-friend");
    assert.equal(counts.renderBlock, 1);
    assert.equal(counts.unmountNode, 2);

    // 4. Explicit close
    await peek.close();
    assert.equal(peek.isOpen(), false);
    assert.equal(counts.unmountNode, 3);
    assert.equal(listenerTotal(doc), docBefore, "closing peek leaves zero extra document listeners");
    assert.equal(listenerTotal(globalThis), winBefore, "closing peek leaves zero extra window listeners");

    // 5. Open and close Compass (with Keep open enabled)
    await peek.open({ uid: "p-task-1", kind: "page", title: "Task One" });
    doc.querySelector(".compass-peek-pin").click();
    assert.equal(counts.renderPage, 3);
    assert.equal(counts.unmountNode, 3);
    overlay.ctx.close();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(peek.isOpen(), false);
    assert.equal(counts.unmountNode, 4);

    // 6. Reopen and unload extension (lifecycle.dispose)
    overlay.focusUid("p-alpha");
    await peek.open({ uid: "p-task-3", kind: "page", title: "Task Three" });
    assert.equal(counts.renderPage, 4);
    assert.equal(counts.unmountNode, 4);
    await lifecycle.dispose();

    const totalMounts = counts.renderPage + counts.renderBlock;
    assert.equal(totalMounts, 5);
    assert.equal(counts.unmountNode, 5, "mounts and unmounts must balance across open, replace, close, Compass close, and unload");
    assert.equal(unmountWhileConnected, 5, "every unmount ran while element was still connected");
  } finally {
    await lifecycle.dispose();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevComputed === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevComputed;
    delete globalThis._listeners;
  }
});

test("when host.canMount() is false peek registers nothing and all peek entry points stay hidden", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevComputed = globalThis.getComputedStyle;
  const doc = makeFakeDom();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  listen(globalThis);

  const settingsMap = new Map([["compass-guide-seen", true], ["compass-sidecar", false]]);
  const extensionAPI = {
    settings: {
      canSet: true,
      get: (key) => settingsMap.get(key) ?? null,
      set: async (key, value) => { settingsMap.set(key, value); },
    },
  };

  const lifecycle = createLifecycle();
  const graph = createGraph();
  const host = createFakeHost(graph, { lifecycle });
  delete host.roamApi.ui.components;
  assert.equal(host.canMount(), false);

  const overlay = mountOverlay({ extensionAPI, lifecycle, host });
  try {
    assert.equal(overlay.features.get("peek"), null);
    overlay.focusUid("p-alpha");
    const centerPeekBtn = doc.querySelector(".compass-center-peek");
    assert.ok(centerPeekBtn);
    assert.equal(centerPeekBtn.hidden, true, "center Peek button stays hidden when host.canMount() is false");

    overlay.ctx.showMenu("p-task-1", 10, 10);
    const items = doc.querySelectorAll(".compass-menu-item").map((el) => el.textContent);
    assert.equal(items.includes("Peek"), false, "node menu hides Peek when host.canMount() is false");
    assert.equal(items.includes("Copy link"), true, "Copy link still appears");
    assert.equal(items.includes("Rename…"), true, "Rename… still appears");
    assert.equal(items.includes("Wander from here"), true, "Wander from here appears when wander is registered");
    assert.equal(items.some((t) => /delete/i.test(t)), false, "Deleting a page is never offered");
  } finally {
    await lifecycle.dispose();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevComputed === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevComputed;
    delete globalThis._listeners;
  }
});

test("peek input listener debounces refresh at 600 ms and is removed on close", async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevComputed = globalThis.getComputedStyle;
  const doc = makeFakeDom();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  listen(globalThis);

  const settingsMap = new Map([["compass-guide-seen", true], ["compass-sidecar", false]]);
  const extensionAPI = {
    settings: {
      canSet: true,
      get: (key) => settingsMap.get(key) ?? null,
      set: async (key, value) => { settingsMap.set(key, value); },
    },
  };

  const lifecycle = createLifecycle();
  const graph = createGraph();
  const host = createFakeHost(graph, { lifecycle });
  const overlay = mountOverlay({ extensionAPI, lifecycle, host });

  try {
    overlay.focusUid("p-alpha");
    const peek = overlay.features.get("peek");
    await peek.open({ uid: "p-alpha", kind: "page", title: "Project Alpha" });

    const bodyEl = doc.querySelector(".compass-peek-body");
    assert.equal(bodyEl._listeners.get("input")?.length, 1, "exactly one input listener on card body while open");

    const snapshotsBefore = host.calls.filter(([name]) => name === "snapshot").length;
    bodyEl.dispatchEvent({ type: "input", target: bodyEl });
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(
      host.calls.filter(([name]) => name === "snapshot").length,
      snapshotsBefore,
      "no refresh before 600 ms debounce",
    );
    await new Promise((r) => setTimeout(r, 450));
    assert.equal(
      host.calls.filter(([name]) => name === "snapshot").length,
      snapshotsBefore + 1,
      "map refreshes 600 ms after last input",
    );

    await peek.close();
    assert.equal(bodyEl._listeners.get("input")?.length ?? 0, 0, "input listener removed from body on close");
    const snapshotsAfterClose = host.calls.filter(([name]) => name === "snapshot").length;
    bodyEl.dispatchEvent({ type: "input", target: bodyEl });
    await new Promise((r) => setTimeout(r, 650));
    assert.equal(
      host.calls.filter(([name]) => name === "snapshot").length,
      snapshotsAfterClose,
      "no refresh fires after peek is closed",
    );
  } finally {
    await lifecycle.dispose();
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
    if (prevComputed === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = prevComputed;
    delete globalThis._listeners;
  }
});

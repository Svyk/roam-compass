import assert from "node:assert/strict";
import test from "node:test";

import { showBoardPlan } from "../src/model/boards.js";
import extension from "../src/extension.js";
import { DEFAULTS, readCompassSettings } from "../src/settings.js";

const SETTING_IDS = [
  "compass-north",
  "compass-south",
  "compass-west",
  "compass-east",
  "compass-previous",
  "compass-next",
  "compass-hidden",
  "compass-links-side",
  "compass-links",
  "compass-mentions",
  "compass-siblings",
  "compass-empty-pages",
  "compass-blocks",
  "compass-badges",
  "compass-done-tasks",
  "compass-drawings",
  "compass-boards",
  "compass-related-drawings",
  "compass-cross-links",
  "compass-view",
  "compass-labels",
  "compass-hover-dim",
  "compass-trail-strip",
  "compass-max-zone",
  "compass-sort",
  "compass-group",
  "compass-expanded",
  "compass-type-attribute",
  "compass-filter-reflow",
  "compass-flip",
  "compass-one-sided",
  "compass-layout-density",
  "compass-layout-north-columns",
  "compass-layout-south-columns",
  "compass-layout-node-width",
  "compass-layout-wrap",
  "compass-layout-edges",
  "compass-sidecar",
  "compass-outline",
  "compass-follow",
  "compass-trackpad",
  "compass-pins",
  "compass-pin-today",
  "compass-pin-week",
  "compass-pin-month",
  "compass-calendar",
  "compass-week-start",
  "compass-week-format",
  "compass-month-format",
  "compass-skip-empty-days",
  "compass-on-this-day",
  "compass-mindmap-direction",
  "compass-mindmap-generations",
  "compass-wander-seconds",
];

const SWITCH_IDS = [
  "compass-links",
  "compass-mentions",
  "compass-siblings",
  "compass-empty-pages",
  "compass-blocks",
  "compass-badges",
  "compass-sidecar",
  "compass-outline",
  "compass-drawings",
  "compass-boards",
  "compass-follow",
  "compass-related-drawings",
  "compass-cross-links",
  "compass-filter-reflow",
  "compass-group",
  "compass-expanded",
  "compass-flip",
  "compass-one-sided",
  "compass-trackpad",
  "compass-pin-today",
  "compass-pin-week",
  "compass-pin-month",
  "compass-calendar",
  "compass-skip-empty-days",
  "compass-on-this-day",
  "compass-done-tasks",
  "compass-labels",
  "compass-trail-strip",
  "compass-layout-wrap",
];

const SELECT_ITEMS = {
  "compass-sort": ["connections", "name", "edited", "created"],
  "compass-view": ["compass", "mindmap", "facets"],
  "compass-week-start": ["monday", "sunday"],
  "compass-mindmap-direction": ["right", "left", "balanced"],
  "compass-hover-dim": ["always", "alt", "never"],
  "compass-links-side": ["children", "friends"],
  "compass-layout-density": ["compact", "regular", "roomy"],
  "compass-layout-edges": ["curved", "straight"],
};

function versionHost() {
  return globalThis.window ?? globalThis;
}

function fakeExtensionApi() {
  const values = new Map();
  const calls = [];
  const api = {
    calls,
    commands: [],
    command: null,
    panel: null,
    settings: {
      canSet: true,
      get: (key) => values.get(key) ?? null,
      set: async (key, value) => {
        values.set(key, value);
        calls.push(["setting:set", key, value]);
        return null;
      },
      panel: {
        create: async (config) => {
          calls.push(["panel:create", config.tabTitle]);
          api.panel = config;
          return null;
        },
      },
    },
    ui: {
      commandPalette: {
        addCommand: async (config) => {
          calls.push(["command:add", config.label]);
          api.commands.push(config);
          api.command = config;
          return null;
        },
        removeCommand: async ({ label }) => {
          calls.push(["command:remove", label]);
          return null;
        },
      },
    },
  };
  return api;
}

function installRoam(calls) {
  const menu = {
    command: null,
    addCommand: async (config) => {
      calls.push(["menu:add", config.label]);
      menu.command = config;
      return null;
    },
    removeCommand: async ({ label }) => {
      calls.push(["menu:remove", label]);
      return null;
    },
  };
  globalThis.roamAlphaAPI = {
    graph: { name: "compass-test" },
    ui: {
      blockContextMenu: menu,
      getFocusedBlock: () => null,
      mainWindow: {
        getOpenPageOrBlockUid: async () => null,
        openPage: async () => null,
        openBlock: async () => null,
      },
      rightSidebar: {
        addWindow: async () => null,
        removeWindow: async () => null,
        getWindows: () => [],
      },
    },
    data: {
      pull: () => null,
      q: () => [],
      addPullWatch() {},
      removePullWatch() {},
      block: {
        create: async () => {},
        update: async () => {},
        delete: async () => {},
      },
      page: { create: async () => {} },
    },
  };
  return menu;
}

test("extension exports the Roam lifecycle contract and survives repeated unload", async () => {
  const api = fakeExtensionApi();
  const menu = installRoam(api.calls);
  const lines = [];
  const events = [];
  const originalInfo = console.info;
  const priorDispatch = globalThis.dispatchEvent;
  const priorCustom = globalThis.CustomEvent;
  console.info = (...parts) => {
    lines.push(parts.map(String).join(" "));
  };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type) { this.type = type; }
  };
  globalThis.dispatchEvent = (event) => {
    events.push(event.type);
    return true;
  };
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "test" } });
    const compass = versionHost().RoamCompass;
    assert.equal(typeof compass?.isAvailable, "function");
    assert.equal(compass.isAvailable(), true);
    assert.equal(typeof compass.focus, "function");
    assert.equal(compass.apiVersion, 2);
    assert.equal(compass.version, "test");
    assert.equal(typeof compass.open, "function");
    assert.equal(typeof compass.focusBlock, "function");
    assert.equal(typeof compass.isOpen, "function");
    assert.equal(typeof compass.ontology, "function");
    assert.equal(typeof compass.neighborhood, "function");
    assert.equal(typeof compass.search, "function");
    assert.equal(typeof compass.canvas, "function");
    assert.equal(typeof compass.setView, "function");
    assert.equal(typeof compass.trail, "function");
    assert.equal(typeof compass.commands, "function");
    assert.equal(typeof compass.run, "function");
    assert.equal(compass.isOpen(), false);
    assert.equal(Object.isFrozen(compass), true);
    compass.focus("block-x");
    compass.open("block-x");
    compass.focusBlock("block-y");
    assert.ok(events.includes("roam-compass:ready"));
    assert.equal(typeof cleanup, "function");
    assert.equal(versionHost().__ROAM_COMPASS_VERSION, "test");
    assert.equal(api.settings.get("compass-north"), "Parent, Up, Part of, Is a, Type, Category, Project, BT_attrProject");
    assert.equal(api.settings.get("compass-south"), "Child, Has part, Contains");
    assert.equal(api.settings.get("compass-west"), "Friend, Related, See also");
    assert.equal(api.settings.get("compass-east"), "Challenger, Opposes, Contradicts");
    assert.equal(api.settings.get("compass-previous"), "Previous");
    assert.equal(api.settings.get("compass-next"), "Next");
    assert.equal(api.settings.get("compass-hidden"), "Hidden");
    assert.equal(api.settings.get("compass-links"), true);
    assert.equal(api.settings.get("compass-siblings"), true);
    assert.equal(api.settings.get("compass-badges"), true);
    assert.equal(api.settings.get("compass-sidecar"), true);
    assert.equal(api.settings.get("compass-outline"), false);
    assert.equal(api.settings.get("compass-follow"), false);
    assert.equal(api.settings.get("compass-related-drawings"), true);
    assert.equal(api.settings.get("compass-boards"), true);
    assert.equal(api.settings.get("compass-max-zone"), "12");
    assert.deepEqual(api.settings.get("compass-pins"), []);
    assert.equal(api.settings.get("compass-view"), "compass");
    assert.equal(api.settings.get("compass-facets-preset"), "roles");
    assert.deepEqual(api.settings.get("compass-facets-presets"), []);
    assert.deepEqual(api.settings.get("compass-lenses"), []);
    assert.equal(api.settings.get("compass-pin-today"), true);
    assert.equal(api.settings.get("compass-calendar"), true);
    assert.equal(api.settings.get("compass-skip-empty-days"), true);
    assert.equal(api.settings.get("compass-on-this-day"), true);
    assert.equal(api.settings.get("compass-done-tasks"), false);
    assert.equal(api.settings.get("compass-mindmap-generations"), "2");
    assert.equal(api.settings.get("compass-wander-seconds"), "6");
    assert.equal(api.settings.get("compass-labels"), true);
    assert.equal(api.settings.get("compass-hover-dim"), "always");
    assert.equal(api.settings.get("compass-type-styles"), '{"version":1,"types":{}}');
    assert.equal(api.settings.get("compass-mentions"), true);
    assert.equal(api.settings.get("compass-empty-pages"), true);
    assert.equal(api.settings.get("compass-blocks"), true);
    assert.equal(api.settings.get("compass-links-side"), "children");
    assert.equal(api.settings.get("compass-side-sizes"), '{"version":1,"sides":{}}');
    assert.equal(api.settings.get("compass-hidden-here"), '{"version":1,"centers":{}}');
    assert.equal(api.settings.get("compass-trail-strip"), true);
    assert.equal(api.settings.get("compass-layout-density"), "regular");
    assert.equal(api.settings.get("compass-layout-north-columns"), "3");
    assert.equal(api.settings.get("compass-layout-south-columns"), "4");
    assert.equal(api.settings.get("compass-layout-node-width"), "180");
    assert.equal(api.settings.get("compass-layout-wrap"), false);
    assert.equal(api.settings.get("compass-layout-edges"), "curved");
    assert.equal(api.panel.settings.length, 54);
    assert.deepEqual(api.panel.settings.map((row) => row.id), SETTING_IDS);
    const pairSentence = "Write `Name|Partner` to pair two fields so each end gets its own word.";
    for (const id of ["compass-north", "compass-south", "compass-previous", "compass-next"]) {
      const row = api.panel.settings.find((item) => item.id === id);
      assert.ok(row?.description.endsWith(pairSentence), `${id} ends with Name|Partner sentence`);
    }
    for (const id of ["compass-west", "compass-east"]) {
      const row = api.panel.settings.find((item) => item.id === id);
      assert.equal(row?.description.includes(pairSentence), false);
    }
    for (const row of api.panel.settings) {
      const selectItems = SELECT_ITEMS[row.id];
      const type = selectItems ? "select" : SWITCH_IDS.includes(row.id) ? "switch" : "input";
      assert.equal(row.action.type, type);
      if (selectItems) assert.deepEqual(row.action.items, selectItems);
    }
    await api.panel.settings.find((row) => row.id === "compass-outline").action.onChange({
      target: { checked: true },
    });
    await api.panel.settings.find((row) => row.id === "compass-north").action.onChange({
      target: { value: "Mother" },
    });
    assert.equal(api.settings.get("compass-outline"), true);
    assert.equal(api.settings.get("compass-north"), "Mother");
    for (const command of api.commands) command.callback();
    menu.command.callback({ "block-uid": "block-1" });
    await cleanup();
    assert.equal(versionHost().__ROAM_COMPASS_VERSION, undefined);
    assert.equal(versionHost().RoamCompass, undefined);
    assert.ok(events.includes("roam-compass:unload"));
    await extension.onunload();
    await extension.onunload();
  } finally {
    console.info = originalInfo;
    if (priorDispatch === undefined) delete globalThis.dispatchEvent;
    else globalThis.dispatchEvent = priorDispatch;
    if (priorCustom === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = priorCustom;
    delete globalThis.roamAlphaAPI;
    await extension.onunload();
  }

  const names = api.calls.map(([name]) => name);
  assert.ok(names.indexOf("setting:set") < names.indexOf("panel:create"));
  assert.ok(names.indexOf("panel:create") < names.indexOf("command:add"));
  assert.deepEqual(
    api.calls.filter(([name]) => name === "command:add").map(([, label]) => label),
    [
      "Compass: Open",
      "Compass: Focus page",
      "Compass: Focus block",
      "Compass: Mind Map",
      "Compass: Facets",
      "Compass: Wander",
      "Compass: Insert relation word",
    ],
  );
  assert.equal(api.calls.filter(([name]) => name === "command:remove").length, 7);
  assert.deepEqual(
    api.calls.filter(([name]) => name === "menu:add").map(([, label]) => label),
    ["Compass: Focus block", "Compass: Relation word…"],
  );
  assert.equal(api.calls.filter(([name]) => name === "menu:remove").length, 2);
  assert.equal(api.panel.tabTitle, "Compass");
  assert.ok(lines.includes("[compass] Loaded vtest"));
  assert.ok(lines.includes("[compass] Unloaded"));
});

test("a second load disposes the previous runtime before registering again", async () => {
  const firstApi = fakeExtensionApi();
  const secondApi = fakeExtensionApi();
  const menuCalls = [];
  installRoam(menuCalls);

  try {
    await extension.onload({ extensionAPI: firstApi, extension: { version: "one" } });
    const cleanup = await extension.onload({ extensionAPI: secondApi, extension: { version: "two" } });

    assert.equal(versionHost().__ROAM_COMPASS_VERSION, "two");
    assert.equal(firstApi.calls.filter(([name]) => name === "command:remove").length, 7);
    assert.equal(secondApi.calls.filter(([name]) => name === "command:add").length, 7);
    assert.equal(menuCalls.filter(([name]) => name === "menu:add").length, 4);
    assert.equal(menuCalls.filter(([name]) => name === "menu:remove").length, 2);
    await cleanup();
    assert.equal(versionHost().__ROAM_COMPASS_VERSION, undefined);
  } finally {
    delete globalThis.roamAlphaAPI;
    await extension.onunload();
  }
});

test("unload deletes RoamCompass only while it is still this object", async () => {
  const api = fakeExtensionApi();
  installRoam(api.calls);
  const events = [];
  const priorDispatch = globalThis.dispatchEvent;
  const priorCustom = globalThis.CustomEvent;
  globalThis.CustomEvent = class CustomEvent {
    constructor(type) { this.type = type; }
  };
  globalThis.dispatchEvent = (event) => {
    events.push(event.type);
    return true;
  };
  try {
    const cleanup = await extension.onload({ extensionAPI: api, extension: { version: "foreign" } });
    const foreign = Object.freeze({ apiVersion: 9 });
    versionHost().RoamCompass = foreign;
    await cleanup();
    assert.equal(versionHost().RoamCompass, foreign);
    assert.ok(events.includes("roam-compass:ready"));
    assert.ok(events.includes("roam-compass:unload"));
    delete versionHost().RoamCompass;
  } finally {
    if (priorDispatch === undefined) delete globalThis.dispatchEvent;
    else globalThis.dispatchEvent = priorDispatch;
    if (priorCustom === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = priorCustom;
    delete globalThis.roamAlphaAPI;
    await extension.onunload();
  }
});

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
  if (rest.startsWith("[data-uid]")) {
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
    try {
      if (!currentEvent.target) currentEvent.target = target;
    } catch {
      // A native Event exposes target as a getter.
    }
    let stopped = false;
    const stop = currentEvent.stopPropagation?.bind(currentEvent);
    currentEvent.stopPropagation = () => {
      stopped = true;
      if (typeof stop === "function") stop();
    };
    let current = target;
    while (current) {
      const list = current._listeners?.get(currentEvent.type) ?? [];
      for (const fn of [...list]) fn(currentEvent);
      if (stopped) break;
      current = current.parentElement ?? null;
    }
    return true;
  };
}

function installDocument() {
  function make(tag) {
    const node = {
      tag,
      className: "",
      children: [],
      dataset: {},
      attrs: {},
      style: {},
      hidden: false,
      value: "",
      textContent: "",
      parentElement: null,
      parentNode: null,
      offsetWidth: 240,
      offsetHeight: 160,
      get childElementCount() {
        return node.children.length;
      },
    };
    node.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600,
    });
    node.matches = (selector) => matches(node, selector);
    node.style.setProperty = (name, value) => {
      node.style[name] = value;
    };
    node.classList = {
      contains: (name) => classNames(node).has(name),
      add: (...names) => {
        const set = classNames(node);
        for (const name of names) set.add(name);
        node.className = [...set].join(" ");
      },
      remove: (...names) => {
        const drop = new Set(names);
        node.className = [...classNames(node)].filter((name) => !drop.has(name)).join(" ");
      },
      toggle: (name, force) => {
        const has = classNames(node).has(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) node.classList.add(name);
        else node.classList.remove(name);
        return next;
      },
    };
    node.setAttribute = (name, value) => {
      node.attrs[name] = String(value);
      if (name === "class") node.className = String(value);
    };
    node.getAttribute = (name) => (Object.prototype.hasOwnProperty.call(node.attrs, name) ? node.attrs[name] : null);
    node.removeAttribute = (name) => {
      delete node.attrs[name];
    };
    node.append = (...kids) => {
      for (const kid of kids) {
        if (kid?.parentElement) kid.remove();
        kid.parentElement = node;
        kid.parentNode = node;
        node.children.push(kid);
      }
    };
    node.prepend = (...kids) => {
      for (const kid of [...kids].reverse()) node.append(kid);
      const moved = kids.filter(Boolean);
      node.children = [...moved, ...node.children.filter((kid) => !moved.includes(kid))];
    };
    node.insertBefore = (newChild, refChild) => {
      if (newChild?.parentElement) newChild.remove();
      newChild.parentElement = node;
      newChild.parentNode = node;
      const index = node.children.indexOf(refChild);
      if (index < 0) node.children.push(newChild);
      else node.children.splice(index, 0, newChild);
      return newChild;
    };
    node.replaceChildren = (...kids) => {
      for (const kid of [...node.children]) kid.remove();
      if (kids.length) node.append(...kids);
    };
    node.remove = () => {
      const parent = node.parentElement;
      if (!parent) return;
      parent.children = parent.children.filter((kid) => kid !== node);
      node.parentElement = null;
      node.parentNode = null;
    };
    node.querySelectorAll = (selector) => {
      const out = [];
      const walk = (current) => {
        for (const child of current.children || []) {
          if (matches(child, selector)) out.push(child);
          walk(child);
        }
      };
      walk(node);
      return out;
    };
    node.querySelector = (selector) => node.querySelectorAll(selector)[0] ?? null;
    node.closest = (selector) => {
      let current = node;
      while (current) {
        if (current.tag && matches(current, selector)) return current;
        current = current.parentElement ?? null;
      }
      return null;
    };
    node.contains = (other) => {
      let current = other;
      while (current) {
        if (current === node) return true;
        current = current.parentElement ?? null;
      }
      return false;
    };
    node.focus = () => {
      if (doc.activeElement === node) return;
      doc.activeElement = node;
      node.dispatchEvent({ type: "focus", preventDefault() {}, stopPropagation() {} });
    };
    node.select = () => {};
    node.click = () => node.dispatchEvent({ type: "click", preventDefault() {}, stopPropagation() {} });
    Object.defineProperty(node, "isConnected", {
      get() {
        let current = node;
        while (current) {
          if (current === doc || current === doc.body || current === doc.documentElement) return true;
          current = current.parentElement ?? null;
        }
        return false;
      },
    });
    listen(node);
    return node;
  }

  const doc = make("document");
  const documentElement = make("html");
  const body = make("body");
  doc.append(documentElement);
  documentElement.append(body);
  doc.documentElement = documentElement;
  doc.body = body;
  doc.activeElement = null;
  doc.createElement = (tag) => make(tag);
  doc.createElementNS = (_namespace, tag) => make(tag);
  doc.getElementById = () => null;
  return doc;
}

test("open hides Find a page and Show on board uses the shipped plan", async () => {
  const api = fakeExtensionApi();
  installRoam(api.calls);
  const windows = [];
  globalThis.roamAlphaAPI.ui.rightSidebar.addWindow = async (entry) => {
    windows.push(entry);
    return null;
  };
  globalThis.roamAlphaAPI.data.q = () => [["recent-page", "Recent Page", 10, 1]];
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousComputed = globalThis.getComputedStyle;
  const previousAdd = globalThis.addEventListener;
  const previousRemove = globalThis.removeEventListener;
  const previousDispatch = globalThis.dispatchEvent;
  const doc = installDocument();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  listen(globalThis);
  let boards = [];
  const opened = [];
  globalThis.PlexusDiagram = {
    boardsWith() {
      return boards;
    },
    cardsOf() {
      return [{ uid: "card-node", title: "Card", kind: "page" }];
    },
    open(uid, opts) {
      opened.push([uid, opts]);
    },
  };
  const menuButtons = () => [...doc.querySelectorAll(".compass-menu-item")];
  const buttonText = () => menuButtons().map((item) => item.textContent);
  const fire = (node, type) => node.dispatchEvent({
    type,
    clientX: 12,
    clientY: 16,
    shiftKey: false,
    preventDefault() {},
    stopPropagation() {},
  });
  const clickText = (text) => {
    const item = menuButtons().find((button) => button.textContent === text);
    assert.ok(item, text);
    fire(item, "click");
  };
  try {
    await extension.onload({ extensionAPI: api, extension: { version: "eco-6" } });
    const compass = versionHost().RoamCompass;
    assert.equal(Object.isFrozen(compass), true);
    assert.equal(compass.apiVersion, 2);
    assert.equal(compass.version, "eco-6");
    assert.equal(compass.isOpen(), false);
    const keyListeners = () => ["keydown", "keyup"].map((type) => (
      (doc._listeners?.get(type)?.length ?? 0) + (globalThis._listeners?.get(type)?.length ?? 0)
    ));
    // Baseline: the command-palette chord detector that has been there since 0.5.0 (capture phase, Cmd/Ctrl+P only).
    const idle = keyListeners();
    assert.deepEqual(idle, [1, 1], "closed Compass holds only the command-palette chord detector");
    compass.focus("page-1");
    assert.deepEqual(keyListeners(), idle.map((n) => n + 1), "the overlay adds one keydown and one keyup listener when it opens");
    const results = doc.querySelector(".compass-results");
    const searchInput = doc.querySelector(".compass-search");
    assert.equal(results.hidden, true);
    searchInput.focus();
    assert.equal(results.hidden, false);
    assert.ok(results.children.length > 0);
    compass.open("page-1");
    assert.equal(compass.isOpen(), true);
    assert.equal(results.hidden, true);
    assert.equal(results.children.length, 0);
    compass.focusBlock("block-9");
    const centerNow = () => [...doc.querySelectorAll(".compass-node")].find((node) => node.classList.contains("compass-node-center"));
    assert.equal(centerNow().dataset.uid, "block-9");
    assert.equal(results.hidden, false);
    doc.querySelector(".compass-stage").focus();
    compass.focus("page-1");
    assert.equal(results.hidden, true);
    await api.settings.set("compass-sidecar", false);
    windows.length = 0;
    compass.open("page-a");
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepEqual(windows, []);
    compass.open("page-b", { sidecar: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(windows.length, 1);
    assert.equal(windows[0].window["block-uid"], "page-b");
    boards = [];
    fire(centerNow(), "contextmenu");
    assert.equal(buttonText().includes("Show on board…"), false);
    const one = { uid: "board-1", title: "One", page: "page-1", card: "card-9" };
    const onePlan = showBoardPlan([one]);
    assert.equal(onePlan.mode, "open");
    boards = [one];
    opened.length = 0;
    fire(centerNow(), "contextmenu");
    clickText("Show on board…");
    assert.deepEqual(opened, [[onePlan.board.uid, { card: onePlan.board.card }]]);
    assert.notEqual(onePlan.board.card, onePlan.board.page);
    const many = [
      { uid: "b1", title: "Alpha", page: "page-1", card: "card-9" },
      { uid: "b2", title: "Beta", page: "page-1", card: "card-8" },
    ];
    const manyPlan = showBoardPlan(many);
    assert.equal(manyPlan.mode, "picker");
    boards = many;
    fire(centerNow(), "contextmenu");
    clickText("Show on board…");
    assert.deepEqual(buttonText(), manyPlan.boards.map((board) => board.title));
    opened.length = 0;
    clickText(manyPlan.boards[0].title);
    assert.deepEqual(opened, [[manyPlan.boards[0].uid, { card: manyPlan.boards[0].card }]]);
    assert.notEqual(manyPlan.boards[0].card, manyPlan.boards[0].page);
    boards = [one];
    compass.open("page-1");
    await new Promise((resolve) => setTimeout(resolve, 450));
    const boardNode = [...doc.querySelectorAll(".compass-node")].find((node) => node.dataset.uid === "board-1");
    assert.ok(boardNode);
    fire(boardNode, "click");
    const cardNode = [...doc.querySelectorAll(".compass-node")].find((node) => node.dataset.uid === "card-node");
    assert.ok(cardNode);
    fire(cardNode, "contextmenu");
    assert.equal(buttonText().includes("Open on board"), true);
    assert.equal(buttonText().includes("Show on board…"), true);
    opened.length = 0;
    clickText("Show on board…");
    assert.deepEqual(opened, [[one.uid, { card: one.card }]]);
    doc.dispatchEvent({
      type: "keydown",
      key: "p",
      metaKey: true,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      preventDefault() {},
      stopPropagation() {},
    });
    for (let press = 0; press < 8 && compass.isOpen(); press += 1) {
      doc.dispatchEvent({
        type: "keydown",
        key: "Escape",
        target: doc.body,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        preventDefault() {},
        stopPropagation() {},
      });
    }
    assert.equal(compass.isOpen(), false, "Escape presses peel the layers and then close the overlay");
    assert.deepEqual(keyListeners(), idle, "closing Compass removes the overlay's key listeners again");
    assert.deepEqual(api.commands.map((command) => command.label), [
      "Compass: Open",
      "Compass: Focus page",
      "Compass: Focus block",
      "Compass: Mind Map",
      "Compass: Facets",
      "Compass: Wander",
      "Compass: Insert relation word",
    ]);
  } finally {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await extension.onunload();
    delete globalThis.PlexusDiagram;
    delete globalThis.roamAlphaAPI;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousComputed === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = previousComputed;
    if (previousAdd === undefined) delete globalThis.addEventListener;
    else globalThis.addEventListener = previousAdd;
    if (previousRemove === undefined) delete globalThis.removeEventListener;
    else globalThis.removeEventListener = previousRemove;
    if (previousDispatch === undefined) delete globalThis.dispatchEvent;
    else globalThis.dispatchEvent = previousDispatch;
    delete globalThis._listeners;
  }
});

test("new settings read rules parse JSON arrays, clamp integers, trim strings, and fall back on bad values", () => {
  const defaults = readCompassSettings({ settings: { get: () => null } });
  assert.equal(defaults.view, "compass");
  assert.equal(defaults.facetsPreset, "roles");
  assert.deepEqual(defaults.facetsPresets, []);
  assert.deepEqual(defaults.lenses, []);
  assert.equal(defaults.filterReflow, false);
  assert.equal(defaults.group, false);
  assert.equal(defaults.expanded, false);
  assert.equal(defaults.typeAttribute, "Type");
  assert.equal(defaults.flip, false);
  assert.equal(defaults.oneSided, false);
  assert.equal(defaults.trackpad, false);
  assert.equal(defaults.pinToday, true);
  assert.equal(defaults.pinWeek, false);
  assert.equal(defaults.pinMonth, false);
  assert.equal(defaults.weekFormat, DEFAULTS["compass-week-format"]);
  assert.equal(defaults.monthFormat, DEFAULTS["compass-month-format"]);
  assert.equal(defaults.weekStart, "monday");
  assert.equal(defaults.calendar, true);
  assert.equal(defaults.skipEmptyDays, true);
  assert.equal(defaults.onThisDay, true);
  assert.equal(defaults.doneTasks, false);
  assert.equal(defaults.model.skipEmptyDays, true);
  assert.equal(defaults.model.onThisDay, true);
  assert.equal(defaults.model.doneTasks, false);
  assert.equal(defaults.mindmapDirection, "right");
  assert.equal(defaults.mindmapGenerations, 2);
  assert.equal(defaults.wanderSeconds, 6);

  const bad = new Map([
    ["compass-view", "diagonal"],
    ["compass-facets-preset", "   "],
    ["compass-facets-presets", "{not an array}"],
    ["compass-lenses", "broken-json"],
    ["compass-type-attribute", "   "],
    ["compass-week-format", ""],
    ["compass-month-format", "  "],
    ["compass-week-start", "wednesday"],
    ["compass-mindmap-direction", "up"],
    ["compass-mindmap-generations", "abc"],
    ["compass-wander-seconds", ""],
  ]);
  const fallback = readCompassSettings({ settings: { get: (key) => bad.get(key) } });
  assert.equal(fallback.view, "compass");
  assert.equal(fallback.facetsPreset, "roles");
  assert.deepEqual(fallback.facetsPresets, []);
  assert.deepEqual(fallback.lenses, []);
  assert.equal(fallback.typeAttribute, "Type");
  assert.equal(fallback.weekFormat, "YYYY-[W]WW");
  assert.equal(fallback.monthFormat, "MMMM YYYY");
  assert.equal(fallback.weekStart, "monday");
  assert.equal(fallback.mindmapDirection, "right");
  assert.equal(fallback.mindmapGenerations, 2);
  assert.equal(fallback.wanderSeconds, 6);

  const custom = new Map([
    ["compass-view", "facets"],
    ["compass-facets-preset", "projects"],
    ["compass-facets-presets", JSON.stringify([{ id: "projects", name: "Projects" }])],
    ["compass-lenses", JSON.stringify([{ id: "pages-only" }])],
    ["compass-filter-reflow", "on"],
    ["compass-group", true],
    ["compass-expanded", 1],
    ["compass-type-attribute", "  Category  "],
    ["compass-flip", true],
    ["compass-one-sided", true],
    ["compass-trackpad", true],
    ["compass-pin-today", false],
    ["compass-pin-week", true],
    ["compass-pin-month", true],
    ["compass-week-format", "  GGGG-[W]WW  "],
    ["compass-month-format", "  YYYY-MM  "],
    ["compass-week-start", "sunday"],
    ["compass-mindmap-direction", "balanced"],
    ["compass-mindmap-generations", "99"],
    ["compass-wander-seconds", "1"],
  ]);
  const parsed = readCompassSettings({ settings: { get: (key) => custom.get(key) } });
  assert.equal(parsed.view, "facets");
  assert.equal(parsed.facetsPreset, "projects");
  assert.deepEqual(parsed.facetsPresets, [{ id: "projects", name: "Projects" }]);
  assert.deepEqual(parsed.lenses, [{ id: "pages-only" }]);
  assert.equal(parsed.filterReflow, true);
  assert.equal(parsed.group, true);
  assert.equal(parsed.expanded, true);
  assert.equal(parsed.typeAttribute, "Category");
  assert.equal(parsed.flip, true);
  assert.equal(parsed.oneSided, true);
  assert.equal(parsed.trackpad, true);
  assert.equal(parsed.pinToday, false);
  assert.equal(parsed.pinWeek, true);
  assert.equal(parsed.pinMonth, true);
  assert.equal(parsed.weekFormat, "GGGG-[W]WW");
  assert.equal(parsed.monthFormat, "YYYY-MM");
  assert.equal(parsed.weekStart, "sunday");
  assert.equal(parsed.mindmapDirection, "balanced");
  assert.equal(parsed.mindmapGenerations, 5);
  assert.equal(parsed.wanderSeconds, 3);

  const high = readCompassSettings({
    settings: {
      get: (key) => (key === "compass-mindmap-generations" ? "-2" : key === "compass-wander-seconds" ? 42 : null),
    },
  });
  assert.equal(high.mindmapGenerations, 1);
  assert.equal(high.wanderSeconds, 15);
});

async function withBoardLookups(rowsFor, run, options = {}) {
  const api = fakeExtensionApi();
  installRoam(api.calls);
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
    computed: globalThis.getComputedStyle,
    add: globalThis.addEventListener,
    remove: globalThis.removeEventListener,
    dispatch: globalThis.dispatchEvent,
  };
  const doc = installDocument();
  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  listen(globalThis);
  const counts = { boardsWith: 0, boardsOn: 0 };
  const listeners = new Set();
  globalThis.PlexusDiagram = {
    boardsWith(uid) {
      counts.boardsWith += 1;
      counts.last = uid;
      return rowsFor(uid);
    },
    boardsOn() {
      counts.boardsOn += 1;
      return [];
    },
    cardsOf() {
      return [];
    },
    addEventListener(type, fn) {
      if (type === "change") listeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === "change") listeners.delete(fn);
    },
  };
  if (options.thumbnail) globalThis.PlexusDiagram.thumbnail = options.thumbnail;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nodes = () => [...doc.querySelectorAll(".compass-node")];
  const boardUids = () => nodes().filter((node) => String(node.dataset.uid).startsWith("board-")).map((node) => node.dataset.uid);
  try {
    await extension.onload({ extensionAPI: api, extension: { version: "lookup" } });
    const compass = versionHost().RoamCompass;
    await run({ compass, doc, counts, wait, nodes, boardUids, emitChange: () => { for (const fn of [...listeners]) fn({}); } });
  } finally {
    await wait(0);
    await extension.onunload();
    delete globalThis.PlexusDiagram;
    delete globalThis.roamAlphaAPI;
    for (const [key, name] of [["document", "document"], ["window", "window"], ["computed", "getComputedStyle"], ["add", "addEventListener"], ["remove", "removeEventListener"], ["dispatch", "dispatchEvent"]]) {
      if (previous[key] === undefined) delete globalThis[name];
      else globalThis[name] = previous[key];
    }
    delete globalThis._listeners;
  }
}

test("the map is drawn before the board lookup, which runs once 400 ms later", async () => {
  await withBoardLookups(() => [{ uid: "board-1", title: "One" }, { uid: "board-2", title: "Two" }], async ({ compass, counts, wait, nodes, boardUids }) => {
    compass.open("page-1");
    assert.deepEqual([counts.boardsWith, counts.boardsOn], [0, 0]);
    assert.ok(nodes().length > 0);
    assert.deepEqual(boardUids(), []);
    await wait(300);
    assert.deepEqual([counts.boardsWith, counts.boardsOn], [0, 0]);
    await wait(250);
    assert.deepEqual([counts.boardsWith, counts.boardsOn], [1, 1]);
    assert.deepEqual(boardUids().sort(), ["board-1", "board-2"]);
    const titles = nodes().filter((node) => String(node.dataset.uid).startsWith("board-")).map((node) => node.title).sort();
    assert.deepEqual(titles, ["One \u2014 On board", "Two \u2014 On board"]);
    compass.open("page-1");
    compass.open("page-1");
    await wait(500);
    assert.deepEqual([counts.boardsWith, counts.boardsOn], [1, 1], "a second rebuild of the same center adds no call");
    assert.deepEqual(boardUids().sort(), ["board-1", "board-2"]);
  });
});

test("each center is looked up once, and a center left early is never looked up", async () => {
  const seen = [];
  await withBoardLookups((uid) => { seen.push(uid); return [{ uid: "board-1", title: "One" }]; }, async ({ compass, wait }) => {
    compass.open("page-1");
    await wait(450);
    compass.focus("page-2");
    await wait(450);
    compass.focus("page-1");
    await wait(450);
    assert.deepEqual(seen, ["page-1", "page-2"]);
    compass.focus("page-3");
    await wait(150);
    compass.focus("page-1");
    await wait(550);
    assert.deepEqual(seen, ["page-1", "page-2"], "page-3 was left before 400 ms");
  });
});

test("repeated rebuilds do not postpone the lookup", async () => {
  await withBoardLookups(() => [{ uid: "board-1", title: "One" }], async ({ compass, counts, wait, boardUids }) => {
    compass.open("page-1");
    for (let i = 0; i < 3; i += 1) {
      await wait(100);
      compass.open("page-1");
    }
    await wait(150);
    assert.equal(counts.boardsWith, 1);
    assert.deepEqual(boardUids(), ["board-1"]);
  });
});

test("a diagram change keeps the board nodes and looks up again once", async () => {
  let rows = [{ uid: "board-1", title: "One" }];
  await withBoardLookups(() => rows, async ({ compass, counts, wait, boardUids, emitChange }) => {
    compass.open("page-1");
    await wait(450);
    assert.equal(counts.boardsWith, 1);
    emitChange();
    emitChange();
    await wait(350);
    assert.deepEqual(boardUids(), ["board-1"], "stale rows stay on the map");
    assert.equal(counts.boardsWith, 1);
    await wait(500);
    assert.equal(counts.boardsWith, 2);
    assert.deepEqual(boardUids(), ["board-1"]);
    rows = [{ uid: "board-1", title: "One" }, { uid: "board-2", title: "Two" }];
    emitChange();
    await wait(850);
    assert.equal(counts.boardsWith, 3);
    assert.deepEqual(boardUids().sort(), ["board-1", "board-2"]);
  });
});

test("close empties the board cache; reopening draws first and looks up later", async () => {
  await withBoardLookups(() => [{ uid: "board-1", title: "One" }], async ({ compass, doc, counts, wait, boardUids }) => {
    compass.open("page-1");
    await wait(450);
    assert.equal(counts.boardsWith, 1);
    for (let press = 0; press < 8 && compass.isOpen(); press += 1) {
      doc.dispatchEvent({ type: "keydown", key: "Escape", target: doc.body, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {} });
    }
    assert.equal(compass.isOpen(), false);
    compass.open("page-1");
    assert.deepEqual(boardUids(), []);
    assert.equal(counts.boardsWith, 1);
    await wait(450);
    assert.equal(counts.boardsWith, 2);
    assert.deepEqual(boardUids(), ["board-1"]);
  });
});

function boardThumbs(result = () => new Blob(["x"])) {
  const calls = [];
  let sameTask = true;
  return {
    calls,
    small: () => calls.filter((call) => call.width === 160).map((call) => call.uid),
    large: () => calls.filter((call) => call.width === 480).map((call) => call.uid),
    thumbnail(uid, opts) {
      if (calls.length === 0 || !sameTask) {
        sameTask = true;
        setTimeout(() => { sameTask = false; }, 0);
      }
      calls.push({ uid, width: opts.maxWidth, sameTask });
      return Promise.resolve(result(uid, calls.length));
    },
  };
}

async function withRevokes(run) {
  const revoked = [];
  const created = [];
  const realRevoke = URL.revokeObjectURL;
  const realCreate = URL.createObjectURL;
  URL.revokeObjectURL = (url) => { revoked.push(url); return realRevoke.call(URL, url); };
  URL.createObjectURL = (blob) => { const url = realCreate.call(URL, blob); created.push(url); return url; };
  try {
    await run({ revoked, created });
  } finally {
    URL.revokeObjectURL = realRevoke;
    URL.createObjectURL = realCreate;
  }
}

const rowsByPage = (uid) => (uid === "page-2" ? [{ uid: "board-2", title: "Two" }] : [{ uid: "board-1", title: "One" }, { uid: "board-3", title: "Three" }]);
const thumbOf = (doc, uid) => [...doc.querySelectorAll(".compass-node")].find((node) => node.dataset.uid === uid)?.querySelector(".compass-node-thumb");

test("board thumbnails are asked 250 ms after the board nodes are drawn, in one task", async () => {
  const stub = boardThumbs();
  await withBoardLookups(rowsByPage, async ({ compass, doc, wait, boardUids }) => {
    compass.open("page-1");
    await wait(450);
    assert.deepEqual(boardUids().sort(), ["board-1", "board-3"]);
    assert.equal(stub.calls.length, 0, "no call inside the draw");
    await wait(150);
    assert.equal(stub.calls.length, 0);
    await wait(250);
    assert.deepEqual(stub.small().sort(), ["board-1", "board-3"]);
    assert.ok(stub.calls.every((call) => call.sameTask), "all calls in one task");
    assert.ok(thumbOf(doc, "board-1"));
    assert.ok(thumbOf(doc, "board-3"));
    compass.open("page-1");
    compass.open("page-1");
    assert.ok(thumbOf(doc, "board-1"), "the image is drawn again at once");
    await wait(400);
    assert.equal(stub.calls.length, 2, "a second render adds no call");
    assert.ok(thumbOf(doc, "board-1"));
  }, { thumbnail: stub.thumbnail });
});

test("coming back to a page shows the kept board image in the draw with no call", async () => {
  const stub = boardThumbs();
  await withBoardLookups(rowsByPage, async ({ compass, doc, wait }) => {
    compass.open("page-1");
    await wait(750);
    compass.focus("page-2");
    await wait(750);
    assert.equal(stub.calls.length, 3);
    compass.focus("page-1");
    assert.ok(thumbOf(doc, "board-1"), "image present right after the draw");
    assert.ok(thumbOf(doc, "board-3"));
    await wait(700);
    assert.equal(stub.calls.length, 3);
  }, { thumbnail: stub.thumbnail });
});

test("a board with no image is asked once, and again after a diagram change and a return", async () => {
  const stub = boardThumbs(() => null);
  await withBoardLookups(rowsByPage, async ({ compass, wait, emitChange }) => {
    compass.open("page-1");
    await wait(750);
    assert.equal(stub.calls.length, 2);
    compass.open("page-1");
    await wait(400);
    compass.open("page-1");
    await wait(400);
    assert.equal(stub.calls.length, 2, "a miss is remembered");
    emitChange();
    compass.focus("page-2");
    await wait(1000);
    compass.focus("page-1");
    await wait(1000);
    assert.equal(stub.small().filter((uid) => uid === "board-1").length, 2);
  }, { thumbnail: stub.thumbnail });
});

test("after a diagram change a kept image is refreshed only when its node returns", async () => {
  let version = 0;
  const stub = boardThumbs(() => { version += 1; return new Blob([`v${version}`]); });
  await withBoardLookups(rowsByPage, async ({ compass, doc, wait, emitChange }) => {
    compass.open("page-1");
    await wait(750);
    assert.equal(stub.calls.length, 2);
    const first = thumbOf(doc, "board-1").src;
    emitChange();
    await wait(1200);
    assert.equal(stub.calls.length, 2, "staying on the page adds no call");
    assert.equal(thumbOf(doc, "board-1").src, first);
    compass.focus("page-2");
    await wait(750);
    const before = stub.calls.length;
    compass.focus("page-1");
    assert.equal(thumbOf(doc, "board-1").src, first, "the old image is shown at once");
    await wait(700);
    assert.equal(stub.calls.length, before + 2);
    assert.notEqual(thumbOf(doc, "board-1").src, first, "swapped to the new image");
  }, { thumbnail: stub.thumbnail });
});

test("a board left before the thumbnail delay is never asked", async () => {
  const stub = boardThumbs();
  await withBoardLookups(rowsByPage, async ({ compass, wait }) => {
    compass.open("page-1");
    await wait(450);
    compass.focus("page-2");
    await wait(300);
    assert.deepEqual(stub.small(), []);
    await wait(500);
    assert.deepEqual(stub.small(), ["board-2"]);
  }, { thumbnail: stub.thumbnail });
});

test("close revokes the board images and a reopen asks again after the draw", async () => {
  const stub = boardThumbs();
  await withRevokes(async ({ revoked, created }) => {
    await withBoardLookups(rowsByPage, async ({ compass, doc, wait }) => {
      compass.open("page-1");
      await wait(750);
      assert.equal(stub.calls.length, 2);
      const urls = created.slice();
      assert.equal(urls.length, 2);
      for (let press = 0; press < 8 && compass.isOpen(); press += 1) {
        doc.dispatchEvent({ type: "keydown", key: "Escape", target: doc.body, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {} });
      }
      assert.equal(compass.isOpen(), false);
      for (const url of urls) assert.ok(revoked.includes(url), "image URL revoked on close");
      compass.open("page-1");
      await wait(450);
      assert.ok(!thumbOf(doc, "board-1"), "no image in the reopened draw");
      assert.equal(stub.calls.length, 2);
      await wait(300);
      assert.equal(stub.calls.length, 4);
      assert.ok(thumbOf(doc, "board-1"));
    }, { thumbnail: stub.thumbnail });
  });
});

test("the hover preview of a board is kept until the diagram changes", async () => {
  const stub = boardThumbs();
  await withBoardLookups(rowsByPage, async ({ compass, doc, wait, nodes, emitChange }) => {
    compass.open("page-1");
    await wait(750);
    const over = (node, ctrlKey) => node.dispatchEvent({ type: "pointerover", ctrlKey, metaKey: false, altKey: false, clientX: 12, clientY: 16, shiftKey: false, preventDefault() {}, stopPropagation() {} });
    const board = () => nodes().find((node) => node.dataset.uid === "board-1");
    const other = () => nodes().find((node) => node.dataset.uid === "board-3");
    over(board(), true);
    await wait(30);
    assert.deepEqual(stub.large(), ["board-1"]);
    assert.ok(doc.querySelector(".compass-hover-img"));
    over(other(), false);
    over(board(), true);
    await wait(30);
    assert.deepEqual(stub.large(), ["board-1"], "the second hover reuses the preview");
    assert.ok(doc.querySelector(".compass-hover-img"));
    emitChange();
    over(other(), false);
    over(board(), true);
    await wait(30);
    assert.deepEqual(stub.large(), ["board-1", "board-1"], "asks again after a change");
  }, { thumbnail: stub.thumbnail });
});

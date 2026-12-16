import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { ESCAPE_LAYERS, FEATURE_ESCAPE_LAYER, layerOfFeature, runEscape } from "../src/model/escape.js";
import { createFeatures } from "../src/view/features.js";
import { FEATURES } from "../src/view/features/index.js";

test("the layers run innermost first: gesture, peek, popover, panel, mode", () => {
  assert.deepEqual([...ESCAPE_LAYERS], ["gesture", "peek", "popover", "panel", "mode"]);
});

test("runEscape closes one layer per call, lower layers first, whatever the registration order", () => {
  const open = { mode: true, panel: true, popover: true, peek: true };
  const log = [];
  const entry = (layer) => ({
    id: layer,
    layer,
    close() {
      if (!open[layer]) return false;
      open[layer] = false;
      log.push(layer);
      return true;
    },
  });
  const entries = [entry("mode"), entry("panel"), entry("popover"), entry("peek")];
  for (let press = 0; press < 5; press += 1) runEscape(entries);
  assert.deepEqual(log, ["peek", "popover", "panel", "mode"]);
  assert.equal(runEscape(entries), null, "nothing left: the overlay closes next");
});

test("runEscape keeps registration order inside one layer and stops at the first close", () => {
  const log = [];
  const result = runEscape([
    { id: "a", layer: "popover", close: () => { log.push("a"); return false; } },
    { id: "b", layer: "popover", close: () => { log.push("b"); return true; } },
    { id: "c", layer: "popover", close: () => { log.push("c"); return true; } },
  ]);
  assert.equal(result, "b");
  assert.deepEqual(log, ["a", "b"]);
});

test("runEscape ignores entries without a known layer or a close function", () => {
  assert.equal(runEscape([{ id: "x", layer: "elsewhere", close: () => true }, { id: "y", layer: "peek" }]), null);
  assert.equal(runEscape(null), null);
});

test("every feature file with an Escape hook has a layer, and the table names no feature that does not exist", () => {
  const dir = new URL("../src/view/features/", import.meta.url);
  const withHook = new Set();
  const all = new Set();
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".js") || file === "index.js") continue;
    const text = readFileSync(new URL(file, dir), "utf8");
    const name = /^ {4}name: "([a-z-]+)",/m.exec(text)?.[1];
    if (!name) continue;
    all.add(name);
    if (/\bonEscape\b/.test(text)) withHook.add(name);
  }
  for (const name of withHook) assert.ok(FEATURE_ESCAPE_LAYER[name], `${name} has an Escape layer`);
  for (const [name, layer] of Object.entries(FEATURE_ESCAPE_LAYER)) {
    assert.ok(all.has(name), `${name} is a feature`);
    assert.ok(ESCAPE_LAYERS.includes(layer), `${name} has a known layer`);
  }
  assert.ok(FEATURES.length >= all.size - 1);
});

test("a feature can name its own layer, and a throwing escapeLayer falls back to the table", () => {
  assert.equal(layerOfFeature({ name: "words", escapeLayer: () => "popover" }), "popover");
  assert.equal(layerOfFeature({ name: "words", escapeLayer: () => "bogus" }), "panel");
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.equal(layerOfFeature({ name: "export", escapeLayer() { throw new Error("no"); } }), "panel");
  } finally {
    console.error = originalError;
  }
  assert.equal(layerOfFeature({ name: "unknown-feature" }), "popover");
});

test("features.escape runs peek, then a popover, then a panel, then a mode, one per call", () => {
  const features = createFeatures();
  const state = { wander: true, export: true, add: true, peek: true };
  const mk = (name, key = name) => ({
    name,
    onEscape() {
      if (!state[key]) return false;
      state[key] = false;
      return true;
    },
  });
  // Registered in the opposite of the wanted order.
  features.add(mk("wander"));
  features.add(mk("export"));
  features.add(mk("add"));
  features.add(mk("peek"));
  const order = [];
  for (let press = 0; press < 5; press += 1) {
    const before = { ...state };
    const closed = features.escape({ key: "Escape" });
    if (!closed) {
      order.push("overlay");
      continue;
    }
    order.push(Object.keys(before).find((key) => before[key] && !state[key]));
  }
  assert.deepEqual(order, ["peek", "add", "export", "wander", "overlay"]);
});

test("features.escape puts the overlay's own menu layer before feature popovers but after the peek card", () => {
  const features = createFeatures();
  const log = [];
  features.add({ name: "peek", onEscape() { log.push("peek"); return log.filter((x) => x === "peek").length === 1; } });
  features.add({ name: "add", onEscape() { log.push("add"); return true; } });
  const menu = { id: "menu", layer: "popover", close() { log.push("menu"); return true; } };
  features.escape({}, [menu]);
  features.escape({}, [menu]);
  assert.deepEqual(log, ["peek", "peek", "menu"]);
});

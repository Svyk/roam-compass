import assert from "node:assert/strict";
import { test } from "node:test";

import { BUILTIN_PRESETS, FACET_SCHEMA, formToPreset, presetToForm, validatePreset } from "../src/model/facets.js";
import { assembleHtml, buildPack } from "../src/model/export-pack.js";
import { buildFacetPresetPrompt, parsePastedPresets } from "../src/model/prompt.js";

const PASTED = {
  id: "zqx-pasted",
  name: "Pasted lanes",
  source: "attribute",
  attribute: "Priority",
  layout: "horizontal",
  categories: [
    { id: "high", label: "High", values: ["High"], color: "red" },
    { id: "low", label: "Low", values: ["Low"], color: "blue" },
  ],
  sizes: { high: { w: 320, h: 200 } },
  flow: { ordered: true, captions: ["then"] },
};

test("a preset pasted through Paste keeps sizes and flow and opens in the form model", () => {
  const parsed = parsePastedPresets(`Here you go:\n\`\`\`json\n${JSON.stringify(PASTED)}\n\`\`\``);
  assert.equal(parsed.ok, true, parsed.errors.join("; "));
  const preset = parsed.items[0].item;
  assert.deepEqual(preset.sizes, { high: { w: 320, h: 200 } });
  assert.deepEqual(preset.flow, { ordered: true, captions: ["then"] });
  const back = formToPreset(presetToForm(preset));
  assert.equal(back.ok, true, back.errors?.join("; "));
  assert.deepEqual(back.preset.sizes, preset.sizes);
  assert.deepEqual(back.preset.flow, preset.flow);
});

test("the Facets prompt describes sizes and flow from the schema limits, and every built-in preset round-trips", () => {
  const prompt = buildFacetPresetPrompt({});
  assert.ok(prompt.includes('"sizes"'));
  assert.ok(prompt.includes('"flow"'));
  const { minWidth, maxWidth, minHeight, maxHeight } = FACET_SCHEMA.sizeLimits;
  assert.ok(prompt.includes(`width ${minWidth} to ${maxWidth}, height ${minHeight} to ${maxHeight}`));
  for (const builtin of BUILTIN_PRESETS) {
    const rt = formToPreset(presetToForm(builtin));
    assert.equal(rt.ok, true, `${builtin.id}: ${rt.errors?.join("; ")}`);
    assert.equal(validatePreset(rt.preset).ok, true);
  }
});

test("export keeps user presets out of the file, sizes and flow included", () => {
  const pack = buildPack({
    pages: [{ uid: "pa", title: "Alpha", included: true, kind: "page" }],
    relations: [],
    settings: { facetsPreset: "zqx-pasted", facetsPresets: [PASTED] },
    options: { title: "Map", startUid: "pa", includeText: false, includeDaily: true, allowedAttributes: [], pins: [], excludedPages: [] },
  });
  assert.deepEqual(pack.settings.facetsPresets, []);
  assert.equal(pack.settings.facetsPreset, "roles");
  const html = assembleHtml({ pack, viewerJs: "/*viewer*/", viewerCss: "/*css*/" });
  for (const needle of ["zqx-pasted", "Pasted lanes", '"captions"']) {
    assert.equal(html.includes(needle), false, `${needle} must not be in the file`);
  }
});

test("undo of a created block and the facet noChildren guard share one pull pattern", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../src/host.js", import.meta.url), "utf8");
  assert.equal(source.match(/^const \w+ = "\[:block\/uid :block\/string \{\(:block\/children :limit 1\)/gm)?.length, 1);
  assert.equal(source.match(/CHILD_GUARD_PULL/g)?.length, 3);
});

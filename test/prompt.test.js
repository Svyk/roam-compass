import assert from "node:assert/strict";
import test from "node:test";

import { FACET_SCHEMA, validatePreset } from "../src/model/facets.js";
import { LENS_SCHEMA, validateLens } from "../src/model/lens.js";
import {
  buildFacetPresetPrompt,
  buildLensPrompt,
  detectNameClash,
  extractFirstJson,
  parsePastedLenses,
  parsePastedPresets,
  resolveNameClash,
} from "../src/model/prompt.js";

test("buildLensPrompt generates every field and allowed value directly from LENS_SCHEMA", () => {
  const prompt = buildLensPrompt({
    words: [
      { name: "Parent", side: "parents" },
      { name: "Friend", side: "friends" },
    ],
    types: [{ name: "Project" }, { name: "Task" }],
  });

  // Every schema token must appear in the prompt.
  for (const val of [
    ...LENS_SCHEMA.scopes,
    ...LENS_SCHEMA.effects,
    ...LENS_SCHEMA.matchModes,
    ...LENS_SCHEMA.nodeFields,
    ...LENS_SCHEMA.relationshipFields,
    ...LENS_SCHEMA.operators,
    ...LENS_SCHEMA.styleKeys,
  ]) {
    assert.ok(prompt.includes(`"${val}"`), `lens prompt includes schema token "${val}"`);
  }

  // Includes graph vocabulary (names only) and JSON-only instruction.
  assert.ok(prompt.includes("Parent"));
  assert.ok(prompt.includes("Friend"));
  assert.ok(prompt.includes("Project, Task"));
  assert.ok(prompt.includes("JSON only"));

  // Both worked examples inside the prompt must pass validateLens.
  const fenced = [...prompt.matchAll(/```json\s*([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(fenced.length, 2, "prompt contains two worked lens examples");
  for (const snippet of fenced) {
    const res = validateLens(JSON.parse(snippet));
    assert.equal(res.ok, true, `worked example is valid: ${JSON.stringify(res.errors)}`);
  }

  // Prompt-schema link check: mutating the passed schema changes the generated prompt.
  const customSchema = {
    ...LENS_SCHEMA,
    effects: [...LENS_SCHEMA.effects, "pulse-sentinel"],
    operators: [...LENS_SCHEMA.operators, "near-sentinel"],
  };
  const customPrompt = buildLensPrompt({ schema: customSchema });
  assert.ok(customPrompt.includes('"pulse-sentinel"'));
  assert.ok(customPrompt.includes('"near-sentinel"'));
  assert.equal(prompt.includes('"pulse-sentinel"'), false);
});

test("buildFacetPresetPrompt generates every field and allowed value directly from FACET_SCHEMA", () => {
  const prompt = buildFacetPresetPrompt({
    words: [
      { name: "Child", side: "children" },
      { name: "Challenger", side: "challengers" },
    ],
    types: ["Project", "Source"],
  });

  for (const val of [
    ...FACET_SCHEMA.sources,
    ...FACET_SCHEMA.autoSources,
    ...FACET_SCHEMA.layouts,
    ...FACET_SCHEMA.roles,
    ...FACET_SCHEMA.kinds,
    ...FACET_SCHEMA.ruleFields,
    ...FACET_SCHEMA.ruleOperators,
    ...FACET_SCHEMA.reservedCategoryIds,
    ...FACET_SCHEMA.colors,
  ]) {
    assert.ok(prompt.includes(`"${val}"`), `preset prompt includes schema token "${val}"`);
  }
  assert.ok(prompt.includes(`${FACET_SCHEMA.minCategories} to ${FACET_SCHEMA.maxCategories}`));
  assert.ok(prompt.includes("Child"));
  assert.ok(prompt.includes("Project, Source"));
  assert.ok(prompt.includes("JSON only"));

  // Both worked examples inside the prompt must pass validatePreset.
  const fenced = [...prompt.matchAll(/```json\s*([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(fenced.length, 2, "prompt contains two worked preset examples");
  for (const snippet of fenced) {
    const res = validatePreset(JSON.parse(snippet));
    assert.equal(res.ok, true, `worked example is valid: ${JSON.stringify(res.errors)}`);
  }

  // Prompt-schema link check: passing a modified schema changes the generated prompt.
  const customSchema = {
    ...FACET_SCHEMA,
    layouts: [...FACET_SCHEMA.layouts, "spiral-sentinel"],
    sources: [...FACET_SCHEMA.sources, "tag-sentinel"],
  };
  const customPrompt = buildFacetPresetPrompt({ schema: customSchema });
  assert.ok(customPrompt.includes('"spiral-sentinel"'));
  assert.ok(customPrompt.includes('"tag-sentinel"'));
  assert.equal(prompt.includes('"spiral-sentinel"'), false);
});

test("extractFirstJson extracts plain JSON, fenced JSON, prose-wrapped JSON, and reports invalid input", () => {
  const plain = extractFirstJson('{"a": 1}');
  assert.equal(plain.ok, true);
  assert.deepEqual(plain.value, { a: 1 });

  const fenced = extractFirstJson('Here is your lens:\n```json\n[{"id":"x","text":"brace } inside"}]\n```\nEnjoy!');
  assert.equal(fenced.ok, true);
  assert.deepEqual(fenced.value, [{ id: "x", text: "brace } inside" }]);

  const prose = extractFirstJson('Sure! Try this object: {"id": "ok", "nested": {"k": [1, 2]}} hope that helps.');
  assert.equal(prose.ok, true);
  assert.deepEqual(prose.value, { id: "ok", nested: { k: [1, 2] } });

  assert.equal(extractFirstJson("").ok, false);
  assert.equal(extractFirstJson("just plain words").ok, false);
  assert.equal(extractFirstJson("{not valid json}").ok, false);
});

test("parsePastedLenses previews name, matches, does, and plain-word validation errors", () => {
  const valid = parsePastedLenses(`\`\`\`json
{
  "name": "Active tasks",
  "scope": "node",
  "effect": "style",
  "match": { "all": [{ "field": "type", "op": "is", "value": "Task" }] },
  "style": { "border": "#ea580c" }
}
\`\`\``);
  assert.equal(valid.ok, true);
  assert.equal(valid.items.length, 1);
  assert.equal(valid.items[0].name, "Active tasks");
  assert.ok(valid.items[0].matches.includes('type is "Task"'));
  assert.ok(valid.items[0].does.includes("border #ea580c"));

  const invalid = parsePastedLenses('{"name": "Broken", "effect": "explode", "match": {}}');
  assert.equal(invalid.ok, false);
  assert.equal(invalid.items.length, 1);
  assert.equal(invalid.items[0].ok, false);
  assert.ok(invalid.items[0].errors.length >= 2);
});

test("parsePastedPresets previews name, matches, does, and validation errors", () => {
  const valid = parsePastedPresets(JSON.stringify({
    id: "focus-lanes",
    name: "Focus lanes",
    source: "attribute",
    attribute: "Status",
    layout: "horizontal",
    categories: [
      { id: "open", label: "Open", values: ["Open"], color: "teal" },
      { id: "done", label: "Done", values: ["Done"], color: "green" },
    ],
  }));
  assert.equal(valid.ok, true);
  assert.equal(valid.items[0].name, "Focus lanes");
  assert.ok(valid.items[0].matches.includes("Status::"));
  assert.ok(valid.items[0].does.includes("Horizontal layout"));

  const invalid = parsePastedPresets('{"id":"BAD ID","name":"","source":"bogus"}');
  assert.equal(invalid.ok, false);
  assert.ok(invalid.items[0].errors.length >= 2);
});

test("detectNameClash and resolveNameClash handle Replace and Keep both", () => {
  const existing = [
    { id: "active-tasks", name: "Active tasks", effect: "hide" },
    { id: "sources", name: "Sources", effect: "show" },
  ];
  const incoming = { id: "active-tasks-new", name: "Active Tasks", effect: "style" };

  const clash = detectNameClash(incoming, existing);
  assert.equal(clash?.id, "active-tasks");

  const replaced = resolveNameClash(incoming, existing, "replace");
  assert.equal(replaced.list.length, 2);
  assert.equal(replaced.saved.id, "active-tasks");
  assert.equal(replaced.saved.effect, "style");

  const kept = resolveNameClash(incoming, existing, "keep-both");
  assert.equal(kept.list.length, 3);
  assert.equal(kept.saved.name, "Active Tasks (2)");
  assert.notEqual(kept.saved.id, "active-tasks");
});

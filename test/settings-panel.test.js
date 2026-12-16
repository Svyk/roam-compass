import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULTS, PANEL_GROUPS, SETTING_IDS, STORED_BY_INTERFACE, createSettingsPanel } from "../src/settings.js";

const panel = createSettingsPanel({ extensionAPI: { settings: { get() {}, set() {} } } });

test("every setting id appears once in the panel or in the stored list", () => {
  const ids = panel.settings.map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length, "no duplicate rows");
  const stored = new Set(STORED_BY_INTERFACE);
  for (const id of ids) assert.equal(stored.has(id), false, `${id} is both a row and stored`);
  for (const id of Object.values(SETTING_IDS)) {
    assert.ok(ids.includes(id) || stored.has(id), `${id} is neither a row nor stored`);
  }
  for (const id of STORED_BY_INTERFACE) assert.ok(id in DEFAULTS, `${id} has a default`);
});

test("panel groups cover every row once, in order", () => {
  assert.deepEqual(PANEL_GROUPS.flatMap((group) => group.ids), panel.settings.map((row) => row.id));
});

test("names are sentence case and descriptions are one plain line", () => {
  const jargon = /\b(linksOf|refs?|centre|neighbours|json)\b|\{uid/i;
  for (const row of panel.settings) {
    const words = row.name.split(/\s+/);
    for (const word of words.slice(1)) {
      assert.ok(!/^[A-Z][a-z]+$/.test(word) || ["Mind", "Map", "Wander", "Compass"].includes(word) || /^(Name|Plexus)/.test(word), `${row.id}: "${row.name}" is not sentence case`);
    }
    assert.equal(row.description.includes("\n"), false, `${row.id} description is one line`);
    assert.equal(jargon.test(row.description), false, `${row.id} description has jargon`);
    assert.ok(row.description.endsWith("."), `${row.id} description ends with a period`);
  }
});

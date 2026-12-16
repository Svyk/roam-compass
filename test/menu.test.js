import assert from "node:assert/strict";
import test from "node:test";
import { MENU_GROUPS, MENU_ICONS, arrangeMenu, menuMeta } from "../src/model/menu.js";
import { TYPE_ICONS } from "../src/model/types.js";

const run = () => {};
const titles = (rows) => rows.map((row) => (row.separator ? "|" : row.title));

// The Blueprint icon names checked against the font (the work order's verified list), kept here as the subset the menus may use.
const VERIFIED = new Set([
  "add", "application", "collapse-all", "column-layout", "document-open", "dot", "edit", "expand-all", "eye-off",
  "grid-view", "info-sign", "link", "locate", "map", "move", "new-link", "pin", "send-to-map", "swap-horizontal",
  "tag", "th-disconnect", "unpin", "walk", "direction-right",
]);

test("a node menu is grouped: open, relations, type, hide, copy, then rename and wander, with a rule between groups", () => {
  const rows = arrangeMenu([
    { title: "Wander from here", run },
    { title: "Copy link", run },
    { title: "Hide here", run },
    { title: "Pin", run },
    { title: "Set type…", run },
    { title: "Add relation…", run },
    { title: "Rename…", run },
    { title: "Why is this here?", run },
    { title: "Peek", run },
    { title: "Focus here", run },
  ]);
  assert.deepEqual(titles(rows), [
    "Focus here", "Peek", "Why is this here?", "|",
    "Add relation…", "|",
    "Set type…", "Pin", "|",
    "Hide here", "|",
    "Copy link", "|",
    "Rename…", "Wander from here",
  ]);
});

test("duplicate labels keep the first entry; entries without a title or run are dropped", () => {
  const first = () => "first";
  const rows = arrangeMenu([
    { title: "Hide here", run: first },
    { title: "Hide here", run },
    { title: "", run },
    { title: "No action" },
    null,
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].run, first);
});

test("every entry gets an icon, a known one or the quiet dot, so a menu never mixes icons and none", () => {
  const rows = arrangeMenu([
    { title: "Peek", run },
    { title: "Some feature action", run },
    { title: "Move to Children (Child::)", run },
    { title: "Saved view", run, group: "open", icon: "grid-view" },
  ]);
  for (const row of rows.filter((entry) => !entry.separator)) {
    assert.equal(typeof row.icon, "string");
    assert.ok(row.icon.length > 0, `${row.title} has an icon`);
  }
  assert.equal(rows.find((row) => row.title === "Some feature action").icon, "dot");
  assert.equal(menuMeta("Move to Children (Child::)").group, "relations");
});

test("a feature item can place itself with group, order and icon", () => {
  const rows = arrangeMenu([
    { title: "Late open", run, group: "open", order: 99, icon: "map" },
    { title: "Hide here", run },
    { title: "Early open", run, group: "open", order: 0, icon: "map" },
  ]);
  assert.deepEqual(titles(rows), ["Early open", "Late open", "|", "Hide here"]);
});

test("the edge menu is the same style: why, unlink, hide", () => {
  const rows = arrangeMenu([
    { title: "Hide here", run },
    { title: "Unlink", run },
    { title: "Why is this here?", run },
  ]);
  assert.deepEqual(titles(rows), ["Why is this here?", "|", "Unlink", "|", "Hide here"]);
});

test("menu titles are sentence case and every icon the menus use is on the verified list", () => {
  assert.deepEqual([...MENU_GROUPS], ["open", "relations", "type", "visibility", "copy", "more"]);
  for (const icon of MENU_ICONS) assert.ok(VERIFIED.has(icon), `${icon} is verified`);
  assert.ok(TYPE_ICONS.length > 0);
  for (const title of ["Focus here", "Peek", "Open in sidebar", "Show on board…", "Add relation…", "Unlink", "Set type…", "Hide here", "Copy link", "Rename…", "Wander from here"]) {
    assert.ok(menuMeta(title), `${title} is placed`);
    assert.ok(!/^[A-Z][a-z]*( [A-Z][a-z]+)+/.test(title), `${title} is sentence case`);
  }
});

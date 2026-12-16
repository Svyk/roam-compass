// One order, one icon set and one separator rule for the node menu and the edge menu in every view.
// Features keep returning plain `{ title, run }` items; this table places them.

export const MENU_GROUPS = Object.freeze(["open", "relations", "type", "visibility", "copy", "more"]);

const KNOWN = Object.freeze([
  ["Focus here", "open", 0, "locate"],
  ["Peek", "open", 1, "document-open"],
  ["Open in sidebar", "open", 2, "column-layout"],
  ["Open in main window", "open", 3, "application"],
  ["Open on board", "open", 4, "map"],
  ["Show on board…", "open", 4.5, "map"],
  ["Add to board…", "open", 5, "send-to-map"],
  ["Start writing", "open", 6, "edit"],
  ["Why is this here?", "open", 7, "info-sign"],

  ["Add relation…", "relations", 0, "add"],
  ["Assign side…", "relations", 1, "direction-right"],
  ["Unlink…", "relations", 3, "th-disconnect"],
  ["Unlink", "relations", 3, "th-disconnect"],
  ["Flip owner…", "relations", 4, "swap-horizontal"],
  ["Link to previous day with notes…", "relations", 5, "new-link"],
  ["Link to next day with notes…", "relations", 6, "new-link"],

  ["Set type…", "type", 0, "tag"],
  ["Pin", "type", 1, "pin"],
  ["Unpin", "type", 1, "unpin"],

  ["Hide here", "visibility", 0, "eye-off"],
  ["Unfold group", "visibility", 1, "expand-all"],
  ["Fold group", "visibility", 1, "collapse-all"],

  ["Copy link", "copy", 0, "link"],

  ["Rename…", "more", 0, "edit"],
  ["Wander from here", "more", 1, "walk"],
]);

const BY_TITLE = new Map(KNOWN.map(([title, group, order, icon]) => [title, { group, order, icon }]));

const FALLBACK_ICON = "dot";

export const MENU_ICONS = Object.freeze([...new Set([...KNOWN.map((row) => row[3]), "grid-view", "move", FALLBACK_ICON])]);

export function menuMeta(title) {
  const text = typeof title === "string" ? title : "";
  const known = BY_TITLE.get(text);
  if (known) return known;
  if (text.startsWith("Move to ")) return { group: "relations", order: 2, icon: "move" };
  return null;
}

function usable(entry) {
  return Boolean(entry) && typeof entry.title === "string" && entry.title.length > 0 && typeof entry.run === "function";
}

// Entries: `{ title, run, group?, icon?, order? }` in the order the callers produced them.
// Returns the same entries, each with `group` and `icon`, sorted by group then order (stable), with the
// first of two equal titles kept and a `{ separator: true }` between groups.
export function arrangeMenu(entries) {
  const seen = new Set();
  const rows = [];
  let index = 0;
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!usable(entry) || seen.has(entry.title)) continue;
    seen.add(entry.title);
    const meta = menuMeta(entry.title);
    const group = MENU_GROUPS.includes(entry.group) ? entry.group : meta?.group ?? "relations";
    const order = Number.isFinite(entry.order) ? entry.order : meta?.order ?? 50;
    const icon = typeof entry.icon === "string" && entry.icon ? entry.icon : meta?.icon ?? FALLBACK_ICON;
    rows.push({ ...entry, group, order, icon, index: index += 1 });
  }
  rows.sort((a, b) => MENU_GROUPS.indexOf(a.group) - MENU_GROUPS.indexOf(b.group) || a.order - b.order || a.index - b.index);
  const out = [];
  let previous = null;
  for (const row of rows) {
    if (previous && previous !== row.group) out.push({ separator: true });
    previous = row.group;
    out.push(row);
  }
  return out;
}

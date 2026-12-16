// One Escape chain, innermost first. One press closes one layer.
//   gesture   a drag or resize in progress
//   peek      the peek card
//   popover   a popover, menu, picker, dialog or editor opened from the map
//   panel     a panel: Relation words and Types, export, calendar, Footprints, command palette, guide
//   mode      Zen, full screen, Wander
// When none of them holds anything the overlay itself closes.

export const ESCAPE_LAYERS = Object.freeze(["gesture", "peek", "popover", "panel", "mode"]);

// Layer of each feature's onEscape. A feature whose layer depends on what is open says so itself
// with an `escapeLayer()` method that returns one of the layers above.
export const FEATURE_ESCAPE_LAYER = Object.freeze({
  peek: "peek",
  add: "popover",
  busy: "popover",
  edit: "popover",
  boards: "popover",
  drawings: "popover",
  facets: "popover",
  lenses: "popover",
  layout: "popover",
  pins: "popover",
  mindmap: "popover",
  drop: "popover",
  keys: "popover",
  words: "panel",
  export: "panel",
  calendar: "panel",
  trail: "panel",
  palette: "panel",
  wander: "mode",
  zen: "mode",
});

export function layerOfFeature(feature) {
  if (typeof feature?.escapeLayer === "function") {
    let dynamic = null;
    try {
      dynamic = feature.escapeLayer();
    } catch (error) {
      console.error("[compass] escape layer", feature.name, error);
    }
    if (ESCAPE_LAYERS.includes(dynamic)) return dynamic;
  }
  const fixed = FEATURE_ESCAPE_LAYER[feature?.name];
  return ESCAPE_LAYERS.includes(fixed) ? fixed : "popover";
}

// entries: [{ id, layer, close() }]. `close` returns true when it closed something.
// Entries in a lower layer go first; entries in the same layer keep the order they came in.
export function runEscape(entries) {
  const rows = (Array.isArray(entries) ? entries : [])
    .map((entry, index) => ({ entry, index, rank: ESCAPE_LAYERS.indexOf(entry?.layer) }))
    .filter((row) => row.rank >= 0 && typeof row.entry.close === "function");
  rows.sort((a, b) => a.rank - b.rank || a.index - b.index);
  for (const row of rows) {
    if (row.entry.close() === true) return row.entry.id ?? true;
  }
  return null;
}

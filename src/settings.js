import {
  DEFAULT_HIDDEN_HERE_JSON,
  DEFAULT_SIDE_SIZES_JSON,
  LINKS_SIDE_OPTIONS,
  parseHiddenHere,
  parseSideSizes,
} from "./model/busy.js";
import { DENSITY_OPTIONS, EDGE_STYLES, LAYOUT_DEFAULTS } from "./model/layout.js";
import { MODEL_DEFAULTS } from "./model/neighborhood.js";
import { DEFAULT_TYPE_STYLES_JSON, parseTypeStyles } from "./model/types.js";
import { VIEWS } from "./model/views.js";
import { DEFAULT_WORDS_JSON, parseExtras } from "./model/words.js";

export const SETTING_IDS = Object.freeze({
  north: "compass-north",
  south: "compass-south",
  west: "compass-west",
  east: "compass-east",
  previous: "compass-previous",
  next: "compass-next",
  hidden: "compass-hidden",
  links: "compass-links",
  mentions: "compass-mentions",
  siblings: "compass-siblings",
  emptyPages: "compass-empty-pages",
  blocks: "compass-blocks",
  linksSide: "compass-links-side",
  badges: "compass-badges",
  sidecar: "compass-sidecar",
  outline: "compass-outline",
  maxZone: "compass-max-zone",
  pins: "compass-pins",
  drawings: "compass-drawings",
  boards: "compass-boards",
  follow: "compass-follow",
  relatedDrawings: "compass-related-drawings",
  sort: "compass-sort",
  crossLinks: "compass-cross-links",
  view: "compass-view",
  facetsPreset: "compass-facets-preset",
  facetsPresets: "compass-facets-presets",
  lenses: "compass-lenses",
  filterReflow: "compass-filter-reflow",
  group: "compass-group",
  expanded: "compass-expanded",
  typeAttribute: "compass-type-attribute",
  flip: "compass-flip",
  oneSided: "compass-one-sided",
  trackpad: "compass-trackpad",
  pinToday: "compass-pin-today",
  pinWeek: "compass-pin-week",
  pinMonth: "compass-pin-month",
  weekFormat: "compass-week-format",
  monthFormat: "compass-month-format",
  weekStart: "compass-week-start",
  calendar: "compass-calendar",
  skipEmptyDays: "compass-skip-empty-days",
  onThisDay: "compass-on-this-day",
  doneTasks: "compass-done-tasks",
  mindmapDirection: "compass-mindmap-direction",
  mindmapGenerations: "compass-mindmap-generations",
  wanderSeconds: "compass-wander-seconds",
  guideSeen: "compass-guide-seen",
  typeStyles: "compass-type-styles",
  labels: "compass-labels",
  hoverDim: "compass-hover-dim",
  words: "compass-words",
  sideSizes: "compass-side-sizes",
  hiddenHere: "compass-hidden-here",
  trailStrip: "compass-trail-strip",
  layoutDensity: "compass-layout-density",
  layoutNorthColumns: "compass-layout-north-columns",
  layoutSouthColumns: "compass-layout-south-columns",
  layoutNodeWidth: "compass-layout-node-width",
  layoutWrap: "compass-layout-wrap",
  layoutEdges: "compass-layout-edges",
});

export const DEFAULTS = Object.freeze({
  "compass-north": MODEL_DEFAULTS.parent,
  "compass-south": MODEL_DEFAULTS.child,
  "compass-west": MODEL_DEFAULTS.friend,
  "compass-east": MODEL_DEFAULTS.challenger,
  "compass-previous": MODEL_DEFAULTS.previous,
  "compass-next": MODEL_DEFAULTS.next,
  "compass-hidden": MODEL_DEFAULTS.hidden,
  "compass-links": true,
  "compass-mentions": true,
  "compass-siblings": true,
  "compass-empty-pages": true,
  "compass-blocks": true,
  "compass-links-side": "children",
  "compass-badges": true,
  "compass-sidecar": true,
  "compass-outline": false,
  "compass-max-zone": "12",
  "compass-pins": [],
  "compass-drawings": true,
  "compass-boards": true,
  "compass-follow": false,
  "compass-related-drawings": true,
  "compass-sort": "connections",
  "compass-cross-links": false,
  "compass-view": "compass",
  "compass-facets-preset": "roles",
  "compass-facets-presets": [],
  "compass-lenses": [],
  "compass-filter-reflow": false,
  "compass-group": false,
  "compass-expanded": false,
  "compass-type-attribute": "Type",
  "compass-flip": false,
  "compass-one-sided": false,
  "compass-trackpad": false,
  "compass-pin-today": true,
  "compass-pin-week": false,
  "compass-pin-month": false,
  "compass-week-format": "YYYY-[W]WW",
  "compass-month-format": "MMMM YYYY",
  "compass-week-start": "monday",
  "compass-calendar": true,
  "compass-skip-empty-days": true,
  "compass-on-this-day": true,
  "compass-done-tasks": false,
  "compass-mindmap-direction": "right",
  "compass-mindmap-generations": "2",
  "compass-wander-seconds": "6",
  "compass-guide-seen": false,
  "compass-type-styles": DEFAULT_TYPE_STYLES_JSON,
  "compass-labels": true,
  "compass-hover-dim": "always",
  "compass-words": DEFAULT_WORDS_JSON,
  "compass-side-sizes": DEFAULT_SIDE_SIZES_JSON,
  "compass-hidden-here": DEFAULT_HIDDEN_HERE_JSON,
  "compass-trail-strip": true,
  "compass-layout-density": LAYOUT_DEFAULTS.density,
  "compass-layout-north-columns": String(LAYOUT_DEFAULTS.northColumns),
  "compass-layout-south-columns": String(LAYOUT_DEFAULTS.southColumns),
  "compass-layout-node-width": String(LAYOUT_DEFAULTS.nodeWidth),
  "compass-layout-wrap": LAYOUT_DEFAULTS.wrapLabels,
  "compass-layout-edges": LAYOUT_DEFAULTS.edges,
});

const SWITCHES = new Set([
  SETTING_IDS.links,
  SETTING_IDS.mentions,
  SETTING_IDS.siblings,
  SETTING_IDS.emptyPages,
  SETTING_IDS.blocks,
  SETTING_IDS.badges,
  SETTING_IDS.sidecar,
  SETTING_IDS.outline,
  SETTING_IDS.drawings,
  SETTING_IDS.boards,
  SETTING_IDS.follow,
  SETTING_IDS.relatedDrawings,
  SETTING_IDS.crossLinks,
  SETTING_IDS.filterReflow,
  SETTING_IDS.group,
  SETTING_IDS.expanded,
  SETTING_IDS.flip,
  SETTING_IDS.oneSided,
  SETTING_IDS.trackpad,
  SETTING_IDS.pinToday,
  SETTING_IDS.pinWeek,
  SETTING_IDS.pinMonth,
  SETTING_IDS.labels,
  SETTING_IDS.calendar,
  SETTING_IDS.skipEmptyDays,
  SETTING_IDS.onThisDay,
  SETTING_IDS.doneTasks,
  SETTING_IDS.trailStrip,
  SETTING_IDS.layoutWrap,
]);

const SELECT_ITEMS = Object.freeze({
  [SETTING_IDS.sort]: Object.freeze(["connections", "name", "edited", "created"]),
  [SETTING_IDS.view]: VIEWS,
  [SETTING_IDS.weekStart]: Object.freeze(["monday", "sunday"]),
  [SETTING_IDS.mindmapDirection]: Object.freeze(["right", "left", "balanced"]),
  [SETTING_IDS.hoverDim]: Object.freeze(["always", "alt", "never"]),
  [SETTING_IDS.linksSide]: LINKS_SIDE_OPTIONS,
  [SETTING_IDS.layoutDensity]: DENSITY_OPTIONS,
  [SETTING_IDS.layoutEdges]: EDGE_STYLES,
});

// Depot settings have no group support, so the panel lists rows in this order; each group is one run.
const SETTING_GROUPS = [
  ["Relation words", [
    [SETTING_IDS.north, "Parents (north)", "Attributes whose value sits above the center. The first one is written when you drag a node north. Write `Name|Partner` to pair two fields so each end gets its own word."],
    [SETTING_IDS.south, "Children (south)", "Attributes whose value sits below. Any attribute not listed anywhere also lands here. Write `Name|Partner` to pair two fields so each end gets its own word."],
    [SETTING_IDS.west, "Friends (west)", "Attributes whose value sits to the left, from either end."],
    [SETTING_IDS.east, "Challengers (east)", "Attributes whose value sits to the right, from either end."],
    [SETTING_IDS.previous, "Previous (west)", "The value sits left; seen from the value, this page sits right. Write `Name|Partner` to pair two fields so each end gets its own word."],
    [SETTING_IDS.next, "Next (east)", "The value sits right; seen from the value, this page sits left. Write `Name|Partner` to pair two fields so each end gets its own word."],
    [SETTING_IDS.hidden, "Hidden attributes", "Attributes Compass leaves out of the map."],
    [SETTING_IDS.linksSide, "Plain links side", "Where plain links from the center land: children (south) or friends (west)."],
  ]],
  ["Show on the map", [
    [SETTING_IDS.links, "Plain links", "Show pages linked from the center's text as neighbors."],
    [SETTING_IDS.mentions, "Mentions", "Show pages that link to the center, on the north side."],
    [SETTING_IDS.siblings, "Siblings", "Show the other children of the center's parents."],
    [SETTING_IDS.emptyPages, "Empty pages", "Show linked pages that have no blocks yet."],
    [SETTING_IDS.blocks, "Blocks", "Show block neighbors on the map."],
    [SETTING_IDS.badges, "Text values", "Show Name:: text values on the center card."],
    [SETTING_IDS.doneTasks, "Done tasks", "Show completed task blocks on the map."],
    [SETTING_IDS.drawings, "Drawings", "Show drawing thumbnails on cards, and offer New drawing in search, when Plexus is installed."],
    [SETTING_IDS.boards, "Boards", "Show boards that contain this page, with a thumbnail, when Plexus Diagram is installed."],
    [SETTING_IDS.relatedDrawings, "Related drawings", "List drawings that share links or block references with the center, when Plexus is installed."],
    [SETTING_IDS.crossLinks, "Cross links", "Draw faint lines between neighbors that link to each other."],
  ]],
  ["Layout and views", [
    [SETTING_IDS.view, "Canvas view", "Compass shows directions, Mind Map shows a hierarchy, Facets sorts neighbors into categories."],
    [SETTING_IDS.labels, "Node labels", "Show Name:: labels on nodes instead of page titles."],
    [SETTING_IDS.hoverDim, "Hover dimming", "Dim unrelated nodes while hovering: always, only while Alt or Option is held, or never."],
    [SETTING_IDS.trailStrip, "Trail strip", "Show the session trail along the bottom edge of the overlay."],
    [SETTING_IDS.maxZone, "Nodes per side", "How many nodes a side shows before it offers Show all."],
    [SETTING_IDS.sort, "Sort nodes", "Order inside a side: connections, name, edited, or created."],
    [SETTING_IDS.group, "Group nodes by type", "Fold neighbors of the same type into one group on each side."],
    [SETTING_IDS.expanded, "Expanded view", "Show each neighbor's children one level further."],
    [SETTING_IDS.typeAttribute, "Node type attribute", "The attribute whose value names a page's type, used by grouping, lenses and Facets."],
    [SETTING_IDS.filterReflow, "Reflow when filtering", "Close the gaps when a filter or lens hides nodes. Off keeps every node in place."],
    [SETTING_IDS.flip, "Flip east and west", "Friends and Previous on the right, Challengers and Next on the left. Meanings stay the same."],
    [SETTING_IDS.oneSided, "One-sided layout", "Friends and Challengers share one list on the left."],
    [SETTING_IDS.layoutDensity, "Layout density", "Spacing and card height: compact, regular, or roomy."],
    [SETTING_IDS.layoutNorthColumns, "Parent columns", "Columns in the north grid, 1 to 6."],
    [SETTING_IDS.layoutSouthColumns, "Child columns", "Columns in the south grid, 1 to 8."],
    [SETTING_IDS.layoutNodeWidth, "Node width", "Width of neighbor cards in pixels, 120 to 300."],
    [SETTING_IDS.layoutWrap, "Wrap node labels", "Wrap long node titles onto two lines."],
    [SETTING_IDS.layoutEdges, "Edge style", "Draw edges as smooth curves or straight lines."],
  ]],
  ["Navigation", [
    [SETTING_IDS.sidecar, "Sidecar", "Keep the center open in the right sidebar."],
    [SETTING_IDS.outline, "Outline", "Expand the center into its blocks."],
    [SETTING_IDS.follow, "Follow main window", "Re-center when the main window opens another page. Pinning, typing or navigating in Compass pauses it."],
    [SETTING_IDS.trackpad, "Trackpad navigation", "Scroll pans and pinch zooms. Off keeps scroll-to-zoom."],
    [SETTING_IDS.pins, "Pins", "The pages pinned in the pin row. Use the Pin button instead of editing this."],
  ]],
  ["Calendar and pins", [
    [SETTING_IDS.pinToday, "Pin today", "Keep today's daily note in the pin row."],
    [SETTING_IDS.pinWeek, "Pin this week", "Keep this week's page in the pin row."],
    [SETTING_IDS.pinMonth, "Pin this month", "Keep this month's page in the pin row."],
    [SETTING_IDS.calendar, "Calendar", "Show the calendar button at the start of the pin row."],
    [SETTING_IDS.weekStart, "Week starts on", "Used by the This week pin and the calendar."],
    [SETTING_IDS.weekFormat, "Week page title", "Title pattern of the weekly page, such as YYYY-[W]WW."],
    [SETTING_IDS.monthFormat, "Month page title", "Title pattern of the monthly page, such as MMMM YYYY."],
    [SETTING_IDS.skipEmptyDays, "Skip empty days", "On a daily note, link west and east to the nearest earlier and later days with notes."],
    [SETTING_IDS.onThisDay, "On this day", "On a daily note, show the same date one year earlier as a friend when it has notes."],
  ]],
  ["Mind Map and Wander", [
    [SETTING_IDS.mindmapDirection, "Mind Map direction", "Where the child tree grows."],
    [SETTING_IDS.mindmapGenerations, "Mind Map generations", "How many generations open at first, 1 to 5."],
    [SETTING_IDS.wanderSeconds, "Wander pace", "Seconds per move, 3 to 15."],
  ]],
];

const ROWS = SETTING_GROUPS.flatMap(([, rows]) => rows);

// Kept in settings but edited through the interface, so the panel does not list them.
export const STORED_BY_INTERFACE = Object.freeze([
  SETTING_IDS.facetsPreset,
  SETTING_IDS.facetsPresets,
  SETTING_IDS.lenses,
  SETTING_IDS.guideSeen,
  SETTING_IDS.typeStyles,
  SETTING_IDS.words,
  SETTING_IDS.sideSizes,
  SETTING_IDS.hiddenHere,
]);

export const PANEL_GROUPS = Object.freeze(SETTING_GROUPS.map(([name, rows]) => Object.freeze({ name, ids: Object.freeze(rows.map(([id]) => id)) })));

function readChoice(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function readText(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

function readArray(value) {
  let list = value;
  if (typeof value === "string") {
    try {
      list = JSON.parse(value);
    } catch {
      return [];
    }
  }
  return Array.isArray(list) ? [...list] : [];
}

function readClampedInt(value, min, max, fallback) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(value)));
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return fallback;
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.trunc(parsed)));
  }
  return fallback;
}

function flag(value, fallback) {
  if (value == null || value === "") return fallback;
  if (value === true || value === "on" || value === "true" || value === 1) return true;
  if (value === false || value === "off" || value === "false" || value === 0) return false;
  return Boolean(value);
}

function readPins(value) {
  const list = readArray(value);
  const seen = new Set();
  return list.flatMap((item) => {
    if (!item || typeof item.uid !== "string" || !item.uid || seen.has(item.uid)) return [];
    seen.add(item.uid);
    return [{ uid: item.uid, title: typeof item.title === "string" && item.title ? item.title : item.uid }];
  });
}

function readKey(extensionAPI, id) {
  const value = extensionAPI.settings.get(id);
  return value == null ? DEFAULTS[id] : value;
}

export function readCompassSettings(extensionAPI) {
  if (!extensionAPI?.settings?.get) throw new TypeError("extensionAPI.settings is required");
  const read = (id) => readKey(extensionAPI, id);
  const words = parseExtras(read(SETTING_IDS.words));
  const weekFormat = readText(read(SETTING_IDS.weekFormat), DEFAULTS[SETTING_IDS.weekFormat]);
  const monthFormat = readText(read(SETTING_IDS.monthFormat), DEFAULTS[SETTING_IDS.monthFormat]);
  const weekStart = readChoice(read(SETTING_IDS.weekStart), SELECT_ITEMS[SETTING_IDS.weekStart], "monday");
  const skipEmptyDays = flag(read(SETTING_IDS.skipEmptyDays), true);
  const onThisDay = flag(read(SETTING_IDS.onThisDay), true);
  const doneTasks = flag(read(SETTING_IDS.doneTasks), false);
  const links = flag(read(SETTING_IDS.links), true);
  const mentions = flag(read(SETTING_IDS.mentions), true);
  const siblings = flag(read(SETTING_IDS.siblings), true);
  const emptyPages = flag(read(SETTING_IDS.emptyPages), true);
  const blocks = flag(read(SETTING_IDS.blocks), true);
  const drawings = flag(read(SETTING_IDS.drawings), true);
  const boards = flag(read(SETTING_IDS.boards), true);
  const linksSide = readChoice(read(SETTING_IDS.linksSide), SELECT_ITEMS[SETTING_IDS.linksSide], "children");
  const sideSizes = parseSideSizes(read(SETTING_IDS.sideSizes));
  const hiddenHere = parseHiddenHere(read(SETTING_IDS.hiddenHere));
  return {
    model: {
      parent: read(SETTING_IDS.north),
      child: read(SETTING_IDS.south),
      friend: read(SETTING_IDS.west),
      challenger: read(SETTING_IDS.east),
      previous: read(SETTING_IDS.previous),
      next: read(SETTING_IDS.next),
      hidden: read(SETTING_IDS.hidden),
      words,
      links,
      mentions,
      siblings,
      emptyPages,
      blocks,
      drawings,
      boards,
      linksSide,
      badges: flag(read(SETTING_IDS.badges), true),
      skipEmptyDays,
      onThisDay,
      doneTasks,
      weekFormat,
      monthFormat,
      weekStart,
      maxPerZone: read(SETTING_IDS.maxZone),
      sort: readChoice(read(SETTING_IDS.sort), SELECT_ITEMS[SETTING_IDS.sort], "connections"),
    },
    sidecar: flag(read(SETTING_IDS.sidecar), true),
    outline: flag(read(SETTING_IDS.outline), false),
    links,
    mentions,
    siblings,
    emptyPages,
    blocks,
    drawings,
    boards,
    linksSide,
    sideSizes,
    hiddenHere,
    follow: flag(read(SETTING_IDS.follow), false),
    relatedDrawings: flag(read(SETTING_IDS.relatedDrawings), true),
    pins: readPins(read(SETTING_IDS.pins)),
    crossLinks: flag(read(SETTING_IDS.crossLinks), false),
    view: readChoice(read(SETTING_IDS.view), SELECT_ITEMS[SETTING_IDS.view], "compass"),
    facetsPreset: readText(read(SETTING_IDS.facetsPreset), "roles"),
    facetsPresets: readArray(read(SETTING_IDS.facetsPresets)),
    lenses: readArray(read(SETTING_IDS.lenses)),
    filterReflow: flag(read(SETTING_IDS.filterReflow), false),
    group: flag(read(SETTING_IDS.group), false),
    expanded: flag(read(SETTING_IDS.expanded), false),
    typeAttribute: readText(read(SETTING_IDS.typeAttribute), "Type"),
    flip: flag(read(SETTING_IDS.flip), false),
    oneSided: flag(read(SETTING_IDS.oneSided), false),
    trackpad: flag(read(SETTING_IDS.trackpad), false),
    pinToday: flag(read(SETTING_IDS.pinToday), true),
    pinWeek: flag(read(SETTING_IDS.pinWeek), false),
    pinMonth: flag(read(SETTING_IDS.pinMonth), false),
    weekFormat,
    monthFormat,
    weekStart,
    calendar: flag(read(SETTING_IDS.calendar), true),
    skipEmptyDays,
    onThisDay,
    doneTasks,
    mindmapDirection: readChoice(read(SETTING_IDS.mindmapDirection), SELECT_ITEMS[SETTING_IDS.mindmapDirection], "right"),
    mindmapGenerations: readClampedInt(read(SETTING_IDS.mindmapGenerations), 1, 5, 2),
    wanderSeconds: readClampedInt(read(SETTING_IDS.wanderSeconds), 3, 15, 6),
    guideSeen: flag(read(SETTING_IDS.guideSeen), false),
    typeStyles: parseTypeStyles(read(SETTING_IDS.typeStyles)),
    labels: flag(read(SETTING_IDS.labels), true),
    hoverDim: readChoice(read(SETTING_IDS.hoverDim), SELECT_ITEMS[SETTING_IDS.hoverDim], "always"),
    words,
    trailStrip: flag(read(SETTING_IDS.trailStrip), true),
    layoutDensity: readChoice(read(SETTING_IDS.layoutDensity), DENSITY_OPTIONS, LAYOUT_DEFAULTS.density),
    layoutNorthColumns: readClampedInt(read(SETTING_IDS.layoutNorthColumns), 1, 6, LAYOUT_DEFAULTS.northColumns),
    layoutSouthColumns: readClampedInt(read(SETTING_IDS.layoutSouthColumns), 1, 8, LAYOUT_DEFAULTS.southColumns),
    layoutNodeWidth: readClampedInt(read(SETTING_IDS.layoutNodeWidth), 120, 300, LAYOUT_DEFAULTS.nodeWidth),
    layoutWrap: flag(read(SETTING_IDS.layoutWrap), LAYOUT_DEFAULTS.wrapLabels),
    layoutEdges: readChoice(read(SETTING_IDS.layoutEdges), EDGE_STYLES, LAYOUT_DEFAULTS.edges),
  };
}

export async function writeSetting(extensionAPI, id, value) {
  if (extensionAPI?.settings?.canSet === false || !extensionAPI?.settings?.set) return;
  await extensionAPI.settings.set(id, value);
}

export async function initializeSettings(extensionAPI) {
  if (!extensionAPI?.settings?.get || !extensionAPI.settings.set) {
    throw new TypeError("extensionAPI.settings is required");
  }
  if (extensionAPI.settings.canSet === false) return;
  for (const [id, value] of Object.entries(DEFAULTS)) {
    if (extensionAPI.settings.get(id) == null) await extensionAPI.settings.set(id, value);
  }
}

function settingAction(id, persist) {
  const items = SELECT_ITEMS[id];
  if (items) {
    return {
      type: "select",
      items: [...items],
      onChange: (event) => persist(id, parseInput(id, typeof event === "string" ? event : event?.target?.value)),
    };
  }
  if (SWITCHES.has(id)) {
    return { type: "switch", onChange: (event) => persist(id, Boolean(event?.target?.checked)) };
  }
  return { type: "input", onChange: (event) => persist(id, parseInput(id, event?.target?.value)) };
}

function parseInput(id, raw) {
  if (id !== SETTING_IDS.pins) return raw ?? "";
  const text = String(raw ?? "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Draft text stays a string until it parses.
  }
  return text;
}

export function createSettingsPanel({ extensionAPI, onChange } = {}) {
  const persist = (id, value) => Promise.resolve(writeSetting(extensionAPI, id, value))
    .catch((error) => console.error("[compass] setting", error))
    .then(() => {
      if (typeof onChange === "function") onChange(id, value);
    });
  return {
    tabTitle: "Compass",
    settings: ROWS.map(([id, name, description]) => ({
      id,
      name,
      description,
      action: settingAction(id, persist),
    })),
  };
}

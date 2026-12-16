import { formatCount } from "./count.js";
import { HUES, HUE_SET, isHue } from "./hues.js";
import { isDrawingLike } from "./neighborhood.js";
import { parsePeriodTitle } from "./periodic.js";

export { HUES, isHue };
export const TYPE_HUES = HUES;

const CHROMATIC_HUES = HUES.slice(0, 7);

export const TYPE_ICONS = Object.freeze([
  "document",
  "paragraph",
  "calendar",
  "timeline-events",
  "projects",
  "tick-circle",
  "person",
  "people",
  "book",
  "manual",
  "annotation",
  "citation",
  "lightbulb",
  "tag",
  "bookmark",
  "flag",
  "star",
  "heart",
  "briefcase",
  "office",
  "home",
  "globe",
  "map-marker",
  "compass",
  "code",
  "console",
  "database",
  "cube",
  "layers",
  "diagram-tree",
  "graph",
  "chart",
  "lab-test",
  "learning",
  "chat",
  "envelope",
  "media",
  "film",
  "music",
  "draw",
  "grid-view",
  "folder-close",
  "inbox",
  "time",
  "dollar",
  "shield",
  "wrench",
  "warning-sign",
]);

const ICON_SET = new Set(TYPE_ICONS);

export const DEFAULT_TYPE_STYLES = Object.freeze({
  version: 1,
  types: Object.freeze({}),
});

export const DEFAULT_TYPE_STYLES_JSON = '{"version":1,"types":{}}';

export const BUILTIN_TYPES = Object.freeze([
  Object.freeze({ id: "daily", label: "Daily note", icon: "calendar" }),
  Object.freeze({ id: "week", label: "Week", icon: "timeline-events" }),
  Object.freeze({ id: "month", label: "Month", icon: "timeline-events" }),
  Object.freeze({ id: "year", label: "Year", icon: "timeline-events" }),
  Object.freeze({ id: "block", label: "Block", icon: "paragraph" }),
  Object.freeze({ id: "drawing", label: "Drawing", icon: "draw" }),
  Object.freeze({ id: "board", label: "Board", icon: "grid-view" }),
]);

const FORBIDDEN_STYLE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export function cleanTypeName(name) {
  if (typeof name !== "string") return "";
  const clean = name.trim();
  if (!clean || clean.includes("::") || /[[\]\r\n]/.test(clean)) return "";
  return clean;
}

export function serializeTypeStyles(styles) {
  return JSON.stringify(parseTypeStyles(styles));
}

export function setTypeStyle(raw, typeName, { icon, hue } = {}) {
  const styles = parseTypeStyles(raw);
  const key = String(typeName ?? "").trim().toLowerCase();
  if (!key || FORBIDDEN_STYLE_KEYS.has(key)) return styles;

  const current = styles.types[key] ? { ...styles.types[key] } : {};
  if (icon !== undefined) {
    const cleanIcon = typeof icon === "string" ? icon.trim() : "";
    if (!cleanIcon) delete current.icon;
    else if (ICON_SET.has(cleanIcon)) current.icon = cleanIcon;
  }
  if (hue !== undefined) {
    const cleanHue = typeof hue === "string" ? hue.trim().toLowerCase() : "";
    if (!cleanHue) delete current.hue;
    else if (HUE_SET.has(cleanHue)) current.hue = cleanHue;
  }

  const nextTypes = { ...styles.types };
  if (current.icon || current.hue) nextTypes[key] = current;
  else delete nextTypes[key];
  return { version: 1, types: nextTypes };
}

export function summarizeSessionTypes(sessionPageAttrs, typeAttribute = "Type") {
  const target = String(typeAttribute ?? "Type").trim().toLowerCase();
  const counts = new Map();
  let refCount = 0;
  let textCount = 0;

  if (!target || !sessionPageAttrs) {
    return { types: [], preferredForm: "ref", refCount: 0, textCount: 0 };
  }

  const entries = sessionPageAttrs instanceof Map
    ? sessionPageAttrs.values()
    : Object.values(sessionPageAttrs);

  for (const attrs of entries) {
    if (!attrs || typeof attrs !== "object") continue;
    let entry = attrs[target];
    if (!entry) {
      for (const [rawKey, candidate] of Object.entries(attrs)) {
        if (
          rawKey.trim().toLowerCase() === target
          || (typeof candidate?.name === "string" && candidate.name.trim().toLowerCase() === target)
        ) {
          entry = candidate;
          break;
        }
      }
    }
    const rawValues = Array.isArray(entry?.values) ? entry.values : [];
    const seenOnPage = new Set();
    for (const val of rawValues) {
      if (!val || typeof val !== "object") continue;
      let name = "";
      if (typeof val.title === "string" && val.title.trim()) {
        name = val.title.trim();
        refCount += 1;
      } else if (typeof val.text === "string" && val.text.trim()) {
        name = val.text.trim();
        if (!val.uid) textCount += 1;
      }
      if (!name) continue;
      const key = name.toLowerCase();
      if (seenOnPage.has(key)) continue;
      seenOnPage.add(key);
      const prev = counts.get(key);
      if (prev) prev.uses += 1;
      else counts.set(key, { name, uses: 1 });
    }
  }

  const types = [...counts.values()].sort(
    (a, b) => b.uses - a.uses || a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
  const preferredForm = textCount > refCount ? "text" : "ref";
  return { types, preferredForm, refCount, textCount };
}

export function mergeTypeRows({ sessionTypes = [], scannedTypes = null, savedStyles = DEFAULT_TYPE_STYLES } = {}) {
  const styles = parseTypeStyles(savedStyles);
  const byKey = new Map();

  const source = Array.isArray(scannedTypes) ? scannedTypes : sessionTypes;
  const scanned = Array.isArray(scannedTypes);

  const upsert = (rawName, uses, fromScan) => {
    const name = String(rawName ?? "").trim();
    const key = name.toLowerCase();
    if (!key) return;
    const prev = byKey.get(key);
    if (prev) {
      if (fromScan) prev.uses = uses;
      else if (!prev.fromScan) prev.uses = Math.max(prev.uses ?? 0, uses ?? 0);
      return;
    }
    byKey.set(key, { name, key, uses, fromScan });
  };

  for (const row of Array.isArray(source) ? source : []) {
    if (!row || typeof row.name !== "string") continue;
    const uses = Number.isFinite(row.uses) ? Math.max(0, Math.floor(row.uses)) : 0;
    upsert(row.name, uses, scanned);
  }
  if (scanned) {
    for (const row of Array.isArray(sessionTypes) ? sessionTypes : []) {
      if (!row || typeof row.name !== "string") continue;
      const key = row.name.trim().toLowerCase();
      if (key && !byKey.has(key)) {
        upsert(row.name, Number.isFinite(row.uses) ? Math.max(0, Math.floor(row.uses)) : 0, false);
      }
    }
  }
  for (const key of Object.keys(styles.types)) {
    if (!byKey.has(key)) {
      byKey.set(key, { name: key.charAt(0).toUpperCase() + key.slice(1), key, uses: scanned ? 0 : null, fromScan: false });
    }
  }

  const rows = [...byKey.values()].map((item) => {
    const custom = styles.types[item.key] ?? {};
    return {
      name: item.name,
      key: item.key,
      uses: item.uses,
      icon: custom.icon ?? "",
      hue: custom.hue ?? "",
      effectiveIcon: custom.icon || "document",
      effectiveHue: custom.hue || hashHue(item.name),
      hasCustomStyle: Boolean(custom.icon || custom.hue),
    };
  });

  rows.sort((a, b) => {
    const ua = a.uses ?? -1;
    const ub = b.uses ?? -1;
    if (ua !== ub) return ub - ua;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  return rows;
}

const MONTHS_RE = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
const DAILY_TITLE_RE = new RegExp(`^${MONTHS_RE} (?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th), \\d{4}$`);
const DAILY_UID_RE = /^(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])-\d{4}$/;

export function periodicKind(node, settings = {}) {
  if (!node || typeof node !== "object") return null;
  if (node.kind && node.kind !== "page") return null;
  const title = typeof node.title === "string" ? node.title.trim() : "";
  const uid = typeof node.uid === "string" ? node.uid.trim() : "";

  if (DAILY_TITLE_RE.test(title) || DAILY_UID_RE.test(uid)) return "day";

  if (title) {
    const parsed = parsePeriodTitle(title, settings);
    if (parsed?.kind === "week" || parsed?.kind === "month" || parsed?.kind === "year") {
      return parsed.kind;
    }
  }

  return null;
}

export function parseTypeStyles(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { version: 1, types: {} };
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { version: 1, types: {} };
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { version: 1, types: {} };
  }
  if (parsed.version !== 1) {
    return { version: 1, types: {} };
  }
  const sourceTypes = parsed.types;
  if (!sourceTypes || typeof sourceTypes !== "object" || Array.isArray(sourceTypes)) {
    return { version: 1, types: {} };
  }

  const types = {};
  for (const [rawKey, entry] of Object.entries(sourceTypes)) {
    const key = String(rawKey ?? "").trim().toLowerCase();
    if (!key || !entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const clean = {};
    if (typeof entry.icon === "string") {
      const icon = entry.icon.trim();
      if (ICON_SET.has(icon)) clean.icon = icon;
    }
    if (typeof entry.hue === "string") {
      const hue = entry.hue.trim().toLowerCase();
      if (HUE_SET.has(hue)) clean.hue = hue;
    }
    if (clean.icon || clean.hue) types[key] = clean;
  }
  return { version: 1, types };
}

// The one reader of compass-type-styles: node cards, the Types tab, Facets and the Mind Map all go through it.
export function readStylesFromSettings(settings) {
  if (!settings || typeof settings !== "object") return DEFAULT_TYPE_STYLES;
  const raw = settings.typeStyles ?? settings["compass-type-styles"];
  if (!raw) return DEFAULT_TYPE_STYLES;
  return parseTypeStyles(raw);
}

function normalizedType(node) {
  if (!node || typeof node !== "object") return "";
  const raw = typeof node.type === "string" ? node.type : "";
  return raw.trim().toLowerCase();
}

export function hashHue(typeName) {
  const clean = String(typeName ?? "").trim().toLowerCase();
  if (!clean) return "grey";
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const mixed = (hash ^ (hash >>> 16)) >>> 0;
  return CHROMATIC_HUES[mixed % CHROMATIC_HUES.length];
}

export function iconFor(node, settings = {}) {
  if (!node || typeof node !== "object") return "document";
  const styles = readStylesFromSettings(settings);
  const typeKey = normalizedType(node);

  if (node.kind === "group") {
    const groupType = typeKey || (typeof node.title === "string" ? node.title.trim().toLowerCase() : "");
    if (groupType && styles.types[groupType]?.icon) return styles.types[groupType].icon;
    return "layers";
  }

  if (node.style === "board" || node.group === "board") return "grid-view";
  if (
    node.plexus === "drawing"
    || node.plexus === "region"
    || node.group === "drawing"
    || node.group === "region"
    || isDrawingLike(node)
  ) {
    return "draw";
  }
  if (node.task === "todo") return "square";
  if (node.task === "done") return "tick";
  if (node.kind === "block") return "paragraph";

  if (typeKey && styles.types[typeKey]?.icon) {
    return styles.types[typeKey].icon;
  }

  const period = periodicKind(node, settings);
  if (period === "day") return "calendar";
  if (period === "week" || period === "month" || period === "year") return "timeline-events";

  return "document";
}

const UNTYPED_GROUP_TITLES = new Set(["untyped", "pages", "blocks", "drawings", "regions", "boards"]);

export function hueFor(node, settings = {}) {
  if (!node || typeof node !== "object") return null;
  const styles = readStylesFromSettings(settings);
  let typeKey = normalizedType(node);
  if (!typeKey && node.kind === "group") {
    const rawTitle = typeof node.title === "string" ? node.title.trim().toLowerCase() : "";
    if (rawTitle && !UNTYPED_GROUP_TITLES.has(rawTitle)) typeKey = rawTitle;
  }
  if (!typeKey) return null;
  if (styles.types[typeKey]?.hue) return styles.types[typeKey].hue;
  return hashHue(typeKey);
}

export function edgeSideFor(node) {
  if (!node || typeof node !== "object") return "south";
  if (node.role === "previous" || node.role === "next") return "seq";
  return node.zone || "south";
}

export function edgeTooltipText(node, { centerTitle = "", titleOf = null } = {}) {
  if (!node || typeof node !== "object") return "";
  const evidence = Array.isArray(node.evidence) ? node.evidence : [];
  const typed = evidence.filter((item) => item?.kind === "typed");

  if (node.style === "typed" || (typed.length > 0 && node.style !== "board" && node.style !== "card")) {
    const primary = typed[0];
    const word = primary?.caption || primary?.attribute || node.label || "Relation";
    const owner = primary?.direction === "in"
      ? (node.title || "this page")
      : (centerTitle || "this page");
    const uniqueSources = new Set(typed.map((item) => item.sourceUid).filter(Boolean));
    const count = uniqueSources.size || typed.length || 1;
    const noun = count === 1 ? "block" : "blocks";
    return `${word} · declared on ${owner} · ${formatCount(count)} ${noun}`;
  }

  if (node.style === "link") {
    return `Plain link from ${centerTitle || "this page"}`;
  }
  if (node.style === "mention") {
    return `Plain link from ${node.title || "this page"}`;
  }
  if (node.style === "structural") {
    const note = evidence.find((item) => item?.kind === "structural")?.note;
    if (note === "namespace") return "Namespace";
    if (note === "day") return "Adjacent daily note";
    if (note === "nearest-prev-day") return node.label ? `${node.label} · nearest earlier day with notes` : "Nearest earlier day with notes";
    if (note === "nearest-next-day") return node.label ? `${node.label} · nearest later day with notes` : "Nearest later day with notes";
    if (note === "year-ago") return "Same day one year earlier";
    if (note === "week-of-day") return "Week page for this day";
    if (note === "month-of-day") return "Month page for this day";
    if (note === "year-of-month") return "Year page for this month";
    if (note === "day-in-week") return "Day with notes in this week";
    if (note === "week-in-month") return "Week page in this month";
    if (note === "day-in-month") return "Day with notes in this month";
    if (note === "month-in-year") return "Month page in this year";
    if (note === "page") return "Page of block";
    if (note === "drawing on page") return "Drawing on this page";
    return "Parent block";
  }
  if (node.style === "sibling") {
    const viaTitle = typeof titleOf === "function" && node.via ? titleOf(node.via) : "";
    return viaTitle ? `Sibling via ${viaTitle}` : "Sibling";
  }
  if (node.kind === "group") {
    const count = Number(node.count) || 0;
    return `${node.title} · ${formatCount(count)} ${count === 1 ? "page" : "pages"}`;
  }
  if (node.style === "board" || node.style === "card") {
    return node.label || (node.style === "board" ? "On board" : "Board card");
  }
  return node.label || "";
}

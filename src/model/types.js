import { isDrawingLike } from "./neighborhood.js";

export const TYPE_HUES = Object.freeze([
  "blue",
  "teal",
  "green",
  "amber",
  "orange",
  "red",
  "purple",
  "grey",
]);

const CHROMATIC_HUES = TYPE_HUES.slice(0, 7);
const HUE_SET = new Set(TYPE_HUES);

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

const MONTHS_RE = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
const SHORT_MONTHS_RE = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)";
const DAILY_TITLE_RE = new RegExp(`^${MONTHS_RE} (?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th), \\d{4}$`);
const DAILY_UID_RE = /^(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])-\d{4}$/;
const DEFAULT_WEEK_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;
const DEFAULT_MONTH_RE = new RegExp(`^${MONTHS_RE} \\d{4}$`);
const YEAR_TITLE_RE = /^(?:19|20)\d{2}$/;
const PATTERN_TOKENS = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|WW|W|GGGG|gggg/g;

const patternCache = new Map();

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function patternToRegex(pattern) {
  if (typeof pattern !== "string") return null;
  const trimmed = pattern.trim();
  if (!trimmed) return null;
  if (patternCache.has(trimmed)) return patternCache.get(trimmed);
  let out = "^";
  let last = 0;
  PATTERN_TOKENS.lastIndex = 0;
  let match;
  while ((match = PATTERN_TOKENS.exec(trimmed)) !== null) {
    if (match.index > last) out += escapeRegex(trimmed.slice(last, match.index));
    const [token, literal] = match;
    if (literal !== undefined) {
      out += escapeRegex(literal);
    } else if (token === "YYYY" || token === "GGGG" || token === "gggg") {
      out += "\\d{4}";
    } else if (token === "YY") {
      out += "\\d{2}";
    } else if (token === "MMMM") {
      out += MONTHS_RE;
    } else if (token === "MMM") {
      out += SHORT_MONTHS_RE;
    } else if (token === "MM") {
      out += "(?:0[1-9]|1[0-2])";
    } else if (token === "M") {
      out += "(?:[1-9]|1[0-2])";
    } else if (token === "DD") {
      out += "(?:0[1-9]|[12]\\d|3[01])";
    } else if (token === "Do") {
      out += "(?:[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)";
    } else if (token === "D") {
      out += "(?:[1-9]|[12]\\d|3[01])";
    } else if (token === "WW") {
      out += "(?:0[1-9]|[1-4]\\d|5[0-3])";
    } else if (token === "W") {
      out += "(?:[1-9]|[1-4]\\d|5[0-3])";
    }
    last = match.index + token.length;
  }
  if (last < trimmed.length) out += escapeRegex(trimmed.slice(last));
  out += "$";
  let re = null;
  try {
    re = new RegExp(out);
  } catch {
    re = null;
  }
  if (patternCache.size > 32) patternCache.clear();
  patternCache.set(trimmed, re);
  return re;
}

// Small hook for periodic page detection (replaceable by unit D's parser at integration).
export function periodicKind(node, settings = {}) {
  if (!node || typeof node !== "object") return null;
  if (node.kind && node.kind !== "page") return null;
  const title = typeof node.title === "string" ? node.title.trim() : "";
  const uid = typeof node.uid === "string" ? node.uid.trim() : "";

  if (DAILY_TITLE_RE.test(title) || DAILY_UID_RE.test(uid)) return "day";

  if (title) {
    const weekPattern = settings?.weekFormat ?? settings?.["compass-week-format"];
    const weekRe = weekPattern ? patternToRegex(weekPattern) : null;
    if ((weekRe && weekRe.test(title)) || DEFAULT_WEEK_RE.test(title)) return "week";

    const monthPattern = settings?.monthFormat ?? settings?.["compass-month-format"];
    const monthRe = monthPattern ? patternToRegex(monthPattern) : null;
    if ((monthRe && monthRe.test(title)) || DEFAULT_MONTH_RE.test(title)) return "month";

    if (YEAR_TITLE_RE.test(title)) return "year";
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

function readStylesFromSettings(settings) {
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
    return `${word} · declared on ${owner} · ${count} ${noun}`;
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
    return `${node.title} · ${count} ${count === 1 ? "page" : "pages"}`;
  }
  if (node.style === "board" || node.style === "card") {
    return node.label || (node.style === "board" ? "On board" : "Board card");
  }
  return node.label || "";
}

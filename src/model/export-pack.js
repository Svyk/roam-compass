// Pure interactive export pack builder, scrubber, HTML assembler, and wizard state.
// No roamAlphaAPI calls, no DOM.

import { parseDayUid } from "./calendar.js";
import { LINKS_SIDE_OPTIONS, parseHiddenHere, parseSideSizes } from "./busy.js";
import { typeOf } from "./facts.js";
import { BUILTIN_PRESETS } from "./facets.js";
import { normalizeLayoutOptions } from "./layout.js";
import { linkRefs, MODEL_DEFAULTS } from "./neighborhood.js";
import { parsePeriodTitle } from "./periodic.js";
import { parseAttribute, scanRefs, splitNames, tailShape } from "./text.js";
import { DEFAULT_TYPE_STYLES, parseTypeStyles } from "./types.js";
import { isValidView } from "./views.js";
import { DEFAULT_WORDS_JSON, parseExtras } from "./words.js";

export const PACK_VERSION = 1;
export const MAX_PACK_PAGES = 5000;
export const MAX_PACK_BYTES = 20 * 1024 * 1024;
export const NOT_INCLUDED = "(not included)";
export const READER_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:";

export const ROAM_UPLOAD_HOST = "firebasestorage.googleapis.com";
export const FILE_NOT_INCLUDED = "(file not included)";

const VALID_THEMES = new Set(["auto", "light", "dark"]);
const BT_ATTR_RE = /^bt_attr/i;
const SPECIAL_ATTR_RE = /^(?:bt_attr|aliases$|roam\/)/i;
const ROLE_KEYS = ["parent", "child", "friend", "challenger", "previous", "next"];
const utf8Encoder = new TextEncoder();

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const UPLOAD_HOST_PATTERN = ROAM_UPLOAD_HOST.replace(/\./g, "\\.");
const UPLOAD_MARKDOWN_RE = new RegExp(
  `!?\\[[^\\]]*\\]\\(\\s*(?:https?:\\/\\/)?${UPLOAD_HOST_PATTERN}(?:[^()\\s]|\\([^()\\s]*\\))*(?:\\s+"[^"]*")?\\s*\\)`,
  "gi",
);
const UPLOAD_BARE_RE = new RegExp(`(?:https?:\\/\\/)?${UPLOAD_HOST_PATTERN}[^\\s<>"'\\])}]*`, "gi");
const ROAM_ADDRESS_PATTERN = "(?:https?:\\/\\/)?(?:www\\.)?roamresearch\\.com\\/#\\/(?:app|offline)\\/";
const ROAM_ADDRESS_MARKDOWN_RE = new RegExp(
  `!?\\[[^\\]]*\\]\\(\\s*${ROAM_ADDRESS_PATTERN}(?:[^()\\s]|\\([^()\\s]*\\))*(?:\\s+"[^"]*")?\\s*\\)`,
  "gi",
);
const ROAM_ADDRESS_BARE_RE = new RegExp(`${ROAM_ADDRESS_PATTERN}[^\\s<>"'\\])}]*`, "gi");

// Roam upload links carry the graph name and an access token; a Roam address names the graph and a page.
export function scrubUploadLinks(input) {
  return String(input ?? "")
    .replace(UPLOAD_MARKDOWN_RE, FILE_NOT_INCLUDED)
    .replace(UPLOAD_BARE_RE, FILE_NOT_INCLUDED)
    .replace(ROAM_ADDRESS_MARKDOWN_RE, NOT_INCLUDED)
    .replace(ROAM_ADDRESS_BARE_RE, NOT_INCLUDED);
}

export function utf8ByteLength(text) {
  return utf8Encoder.encode(String(text ?? "")).byteLength;
}

export function isBtAttribute(name) {
  return BT_ATTR_RE.test(String(name ?? "").trim());
}

export function isDailyPageUid(uid) {
  return Boolean(parseDayUid(uid));
}

function normalizeAllowedAttributes(raw) {
  const set = new Set();
  if (!raw) return set;
  const list = raw instanceof Set ? [...raw] : Array.isArray(raw) ? raw : [];
  for (const item of list) {
    const clean = typeof item === "string" ? item.trim().toLowerCase() : "";
    if (clean) set.add(clean);
  }
  return set;
}

export function isAttributeAllowed(name, allowedSet) {
  const key = String(name ?? "").trim().toLowerCase();
  if (!key) return false;
  if (!(allowedSet instanceof Set) || allowedSet.size === 0) return false;
  return allowedSet.has(key);
}

// The user's full Hidden list plus the shipped default, lower-cased.
export function userHiddenSet(settings = {}) {
  const src = settings && typeof settings === "object" ? settings : {};
  const model = src.model && typeof src.model === "object" ? src.model : src;
  const raw = model.hidden ?? src.hidden;
  const set = new Set(splitNames(MODEL_DEFAULTS.hidden).map((n) => n.toLowerCase()));
  if (typeof raw === "string" || Array.isArray(raw)) {
    for (const name of splitNames(raw)) set.add(name.toLowerCase());
  }
  return set;
}

// One rule for relations, labels, page attributes and outline blocks.
function makeAttributeRule({ hiddenSet, allowedAttrs, typeAttrLower }) {
  return (name, { text = false } = {}) => {
    const key = String(name ?? "").trim().toLowerCase();
    if (!key) return false;
    if (key === typeAttrLower) return true;
    if (hiddenSet.has(key)) return false;
    if (SPECIAL_ATTR_RE.test(key) && !allowedAttrs.has(key)) return false;
    if (text && !allowedAttrs.has(key)) return false;
    return true;
  };
}

function scrubGap(gap, sortedTitles, sortedUids) {
  let out = gap;
  if (!out) return out;
  for (const title of sortedTitles) {
    if (!out.includes(title)) continue;
    const escaped = escapeRegExp(title);
    out = out.replace(new RegExp(`#?\\[\\[${escaped}\\]\\]`, "g"), NOT_INCLUDED);
    out = out.replace(new RegExp(escaped, "g"), NOT_INCLUDED);
  }
  for (const uid of sortedUids) {
    if (!out.includes(uid)) continue;
    const escaped = escapeRegExp(uid);
    out = out.replace(new RegExp(`\\(\\(${escaped}\\)\\)`, "g"), NOT_INCLUDED);
    out = out.replace(new RegExp(escaped, "g"), NOT_INCLUDED);
  }
  return out;
}

// scanRefs skips inline code and code blocks; the scrub does not. Tokens found inside code spans.
function codeRefs(text) {
  if (!text.includes("`")) return [];
  const outer = scanRefs(text, { nested: false });
  const found = [];
  let index = 0;
  while (index < text.length) {
    if (text[index] !== "`") { index += 1; continue; }
    const inside = outer.find((token) => token.start < index && index < token.end);
    if (inside) { index = inside.end; continue; }
    const fenced = text.startsWith("```", index);
    const open = fenced ? 3 : 1;
    const close = text.indexOf(fenced ? "```" : "`", index + open);
    const innerEnd = close < 0 ? text.length : close;
    const inner = text.slice(index + open, innerEnd).replace(/`/g, " ");
    for (const token of scanRefs(inner, { nested: false })) {
      found.push({ ...token, start: token.start + index + open, end: token.end + index + open });
    }
    index = close < 0 ? text.length : close + open;
  }
  return found;
}

// Replace references to pages/blocks outside the export with "(not included)".
export function scrubText(input, {
  includedTitles = new Set(),
  includedUids = new Set(),
  excludedTitles = new Set(),
  excludedUids = new Set(),
} = {}) {
  const text = scrubUploadLinks(input);
  if (!text) return "";

  const sortedTitles = [...excludedTitles]
    .filter((t) => typeof t === "string" && t.length > 0 && !includedTitles.has(t))
    .sort((a, b) => b.length - a.length);
  const sortedUids = [...excludedUids]
    .filter((u) => typeof u === "string" && u.length > 0 && !includedUids.has(u))
    .sort((a, b) => b.length - a.length);

  // Split around parsed Roam ref tokens so kept [[Included]] links are never mangled
  // by an excluded page whose title is a substring of an included page's title.
  const tokens = [...scanRefs(text, { nested: false }), ...codeRefs(text)]
    .filter((token) => !token.classTag)
    .sort((a, b) => a.start - b.start);

  let out = "";
  let cursor = 0;
  for (const token of tokens) {
    if (token.start < cursor) continue;
    if (token.start > cursor) {
      out += scrubGap(text.slice(cursor, token.start), sortedTitles, sortedUids);
    }
    const kept = token.type === "page"
      ? includedTitles.has(token.title)
      : includedUids.has(token.uid);
    out += kept ? text.slice(token.start, token.end) : NOT_INCLUDED;
    cursor = token.end;
  }
  if (cursor < text.length) {
    out += scrubGap(text.slice(cursor), sortedTitles, sortedUids);
  }
  return out;
}

export function scrubLabel(input, context) {
  return scrubText(input, context);
}

function collectBlockUids(blocks, set) {
  for (const block of blocks ?? []) {
    if (!block || typeof block !== "object") continue;
    if (typeof block.uid === "string" && block.uid) set.add(block.uid);
    collectBlockUids(block.children, set);
  }
}

// A bare attribute holds its value in child blocks: it is a text value unless every
// value child is a reference to a page (one that is not exported is scrubbed to "(not included)").
function bareValuesAreRefs(block, context) {
  const values = (block.children ?? []).filter((child) => !parseAttribute(child?.string));
  if (!values.length) return false;
  return values.every((child) => {
    const raw = typeof child?.string === "string" ? child.string.trim() : "";
    const token = scanRefs(raw, { nested: false }).filter((t) => !t.classTag);
    return token.length === 1 && token[0].start === 0 && token[0].end === raw.length
      && token[0].type === "page";
  });
}

// A non-exportable attribute block goes with its whole subtree.
function blockExportable(block, context, canExport) {
  const parsed = parseAttribute(typeof block.string === "string" ? block.string : "");
  if (!parsed) return true;
  const shape = tailShape(parsed.tail);
  const text = shape.kind === "text" || (shape.kind === "bare" && !bareValuesAreRefs(block, context));
  return canExport(parsed.name, { text });
}

// Uids of the blocks that survive the scrub, and of those that do not.
function sortBlockUids(blocks, context, canExport, kept, dropped) {
  for (const block of blocks ?? []) {
    if (!block || typeof block !== "object" || typeof block.uid !== "string" || !block.uid) continue;
    if (!blockExportable(block, context, canExport)) {
      collectBlockUids([block], dropped);
      continue;
    }
    kept.add(block.uid);
    sortBlockUids(block.children, context, canExport, kept, dropped);
  }
}

function scrubOutline(blocks, context, canExport) {
  const out = [];
  for (const block of blocks ?? []) {
    if (!block || typeof block !== "object" || typeof block.uid !== "string" || !block.uid) continue;
    const raw = typeof block.string === "string" ? block.string : "";
    if (!blockExportable(block, context, canExport)) continue;
    const scrubbed = scrubText(raw, context);
    const children = scrubOutline(block.children, context, canExport);
    const item = {
      uid: block.uid,
      string: scrubbed,
      order: Number.isFinite(block.order) ? block.order : out.length,
    };
    if (children.length) item.children = children;
    out.push(item);
  }
  return out;
}

function scrubAttrs(rawAttrs, canExport, context, includedUids) {
  const out = {};
  if (!rawAttrs || typeof rawAttrs !== "object") return out;
  for (const [rawKey, entry] of Object.entries(rawAttrs)) {
    const attrName = typeof entry?.name === "string" && entry.name.trim()
      ? entry.name.trim()
      : String(rawKey ?? "").trim();
    if (!attrName) continue;
    const key = attrName.toLowerCase();
    if (!canExport(attrName, { text: true })) continue;
    const rawValues = Array.isArray(entry?.values) ? entry.values : Array.isArray(entry) ? entry : [];
    const values = [];
    for (const val of rawValues) {
      if (typeof val === "string") {
        const cleaned = scrubText(val, context).trim();
        if (cleaned) values.push({ text: cleaned });
        continue;
      }
      if (!val || typeof val !== "object") continue;
      if (typeof val.uid === "string" && val.uid && typeof val.title === "string") {
        // Page reference value: only include if target page is in the export.
        if (includedUids.has(val.uid)) {
          values.push({ uid: val.uid, title: val.title });
        }
        continue;
      }
      if (typeof val.text === "string") {
        const cleaned = scrubText(val.text, context).trim();
        if (cleaned) values.push({ text: cleaned });
      }
    }
    if (values.length) {
      out[key] = { name: attrName, values };
    }
  }
  return out;
}

const SHIPPED_WORDS = parseExtras(DEFAULT_WORDS_JSON).words;
const BUILTIN_PRESET_IDS = new Set(BUILTIN_PRESETS.map((preset) => preset.id));

function entryName(entry) {
  return String(entry ?? "").split("|")[0].trim().toLowerCase();
}

// Allow-list: only keys named here can reach the file, and user-written lists
// are pruned to what the exported pages use.
function normalizeSettings(rawSettings = {}, { relations = [], pages = [] } = {}) {
  const src = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const model = src.model && typeof src.model === "object" ? src.model : src;

  const usedNames = new Set();
  for (const rel of relations) {
    if (rel.kind !== "typed") continue;
    usedNames.add(String(rel.attribute ?? "").trim().toLowerCase());
    for (const label of rel.labels ?? []) usedNames.add(String(label.attribute ?? "").trim().toLowerCase());
  }
  usedNames.delete("");

  const pruneRole = (key) => {
    const val = model[key] ?? src[key];
    const shipped = new Set(splitNames(MODEL_DEFAULTS[key]).map(entryName));
    const list = typeof val === "string" ? val.split(",") : splitNames(MODEL_DEFAULTS[key]);
    const kept = [];
    for (const item of list) {
      const clean = String(item).trim();
      const name = entryName(clean);
      if (!name || !(shipped.has(name) || usedNames.has(name))) continue;
      if (!kept.some((k) => entryName(k) === name)) kept.push(clean);
    }
    return kept.join(", ");
  };

  const userWords = parseExtras(model.words ?? src.words ?? DEFAULT_WORDS_JSON).words;
  const words = {};
  for (const [key, entry] of Object.entries(userWords)) {
    if (usedNames.has(key)) words[key] = entry;
    else if (SHIPPED_WORDS[key]) words[key] = SHIPPED_WORDS[key];
  }

  const pageTypes = new Set(pages.map((p) => String(p.type ?? "").trim().toLowerCase()).filter(Boolean));
  const userStyles = parseTypeStyles(src.typeStyles ?? DEFAULT_TYPE_STYLES).types;
  const shippedStyles = parseTypeStyles(DEFAULT_TYPE_STYLES).types;
  const styleTypes = {};
  for (const [key, entry] of Object.entries(userStyles)) {
    if (pageTypes.has(key)) styleTypes[key] = entry;
    else if (shippedStyles[key]) styleTypes[key] = shippedStyles[key];
  }
  const typeAttribute = pageTypes.size > 0 && typeof src.typeAttribute === "string" && src.typeAttribute.trim()
    ? src.typeAttribute.trim()
    : "Type";

  // Hide here: keep only pairs where the page and the hidden neighbor are both exported pages.
  const exportedUids = new Set(pages.map((p) => p.uid));
  const hiddenCenters = {};
  for (const [centerUid, list] of Object.entries(parseHiddenHere(src.hiddenHere).centers)) {
    if (!exportedUids.has(centerUid)) continue;
    const kept = list.filter((uid) => exportedUids.has(uid));
    if (kept.length) hiddenCenters[centerUid] = kept;
  }

  // Display switches and layout numbers carry no page titles or typed text, so they are exported.
  const layout = normalizeLayoutOptions({
    density: src.layoutDensity,
    northColumns: src.layoutNorthColumns,
    southColumns: src.layoutSouthColumns,
    nodeWidth: src.layoutNodeWidth,
    wrapLabels: src.layoutWrap,
    edges: src.layoutEdges,
  });

  const out = {};
  for (const key of ROLE_KEYS) out[key] = pruneRole(key);
  return {
    ...out,
    hidden: MODEL_DEFAULTS.hidden,
    words: { version: 1, words },
    typeAttribute,
    typeStyles: { version: 1, types: styleTypes },
    links: model.links !== false && src.links !== false,
    mentions: model.mentions !== false && src.mentions !== false,
    emptyPages: model.emptyPages !== false && src.emptyPages !== false,
    blocks: model.blocks !== false && src.blocks !== false,
    linksSide: LINKS_SIDE_OPTIONS.includes(model.linksSide ?? src.linksSide) ? (model.linksSide ?? src.linksSide) : "children",
    sideSizes: parseSideSizes(src.sideSizes),
    hiddenHere: { version: 1, centers: hiddenCenters },
    trailStrip: src.trailStrip !== false,
    layoutDensity: layout.density,
    layoutNorthColumns: layout.northColumns,
    layoutSouthColumns: layout.southColumns,
    layoutNodeWidth: layout.nodeWidth,
    layoutWrap: layout.wrapLabels,
    layoutEdges: layout.edges,
    siblings: model.siblings !== false && src.siblings !== false,
    badges: model.badges !== false && src.badges !== false,
    skipEmptyDays: model.skipEmptyDays !== false && src.skipEmptyDays !== false,
    onThisDay: model.onThisDay !== false && src.onThisDay !== false,
    doneTasks: Boolean(model.doneTasks ?? src.doneTasks ?? false),
    weekFormat: typeof (model.weekFormat ?? src.weekFormat) === "string" && (model.weekFormat ?? src.weekFormat).trim()
      ? (model.weekFormat ?? src.weekFormat).trim()
      : "YYYY-[W]WW",
    monthFormat: typeof (model.monthFormat ?? src.monthFormat) === "string" && (model.monthFormat ?? src.monthFormat).trim()
      ? (model.monthFormat ?? src.monthFormat).trim()
      : "MMMM YYYY",
    weekStart: (model.weekStart ?? src.weekStart) === "sunday" ? "sunday" : "monday",
    maxPerZone: Number.isFinite(Number(model.maxPerZone ?? src.maxPerZone)) && Number(model.maxPerZone ?? src.maxPerZone) >= 1
      ? Math.floor(Number(model.maxPerZone ?? src.maxPerZone))
      : 12,
    sort: ["connections", "name", "edited", "created"].includes(model.sort ?? src.sort)
      ? (model.sort ?? src.sort)
      : "connections",
    labels: src.labels !== false,
    hoverDim: ["always", "alt", "never"].includes(src.hoverDim) ? src.hoverDim : "always",
    flip: Boolean(src.flip),
    oneSided: Boolean(src.oneSided),
    group: Boolean(src.group),
    expanded: Boolean(src.expanded),
    crossLinks: Boolean(src.crossLinks),
    mindmapDirection: ["right", "left", "balanced"].includes(src.mindmapDirection) ? src.mindmapDirection : "right",
    mindmapGenerations: Number.isFinite(Number(src.mindmapGenerations))
      ? Math.max(1, Math.min(5, Math.trunc(Number(src.mindmapGenerations))))
      : 2,
    filterReflow: Boolean(src.filterReflow),
    // Shipped presets only; the reader has its own built-in lenses and presets.
    facetsPreset: BUILTIN_PRESET_IDS.has(src.facetsPreset) ? src.facetsPreset : "roles",
    facetsPresets: [],
    lenses: [],
  };
}

export function buildPack({ pages = [], relations = [], settings = {}, options = {} } = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const includeText = opts.includeText === true;
  const includeDaily = opts.includeDaily !== false;
  const allowedAttrs = normalizeAllowedAttributes(opts.allowedAttributes);
  const typeAttribute = typeof settings?.typeAttribute === "string" && settings.typeAttribute.trim()
    ? settings.typeAttribute.trim()
    : "Type";
  const typeAttrLower = typeAttribute.toLowerCase();
  const canExport = makeAttributeRule({ hiddenSet: userHiddenSet(settings), allowedAttrs, typeAttrLower });

  // Partition pages into included vs excluded.
  const includedRaw = [];
  const excludedTitles = new Set();
  const excludedUids = new Set();

  for (const ex of opts.excludedPages ?? []) {
    if (!ex || typeof ex !== "object") continue;
    if (typeof ex.uid === "string" && ex.uid) excludedUids.add(ex.uid);
    if (typeof ex.title === "string" && ex.title) excludedTitles.add(ex.title);
  }
  for (const bUid of opts.excludedBlocks ?? []) {
    if (typeof bUid === "string" && bUid) excludedUids.add(bUid);
  }

  const seenPageUids = new Set();
  for (const page of pages ?? []) {
    if (!page || typeof page !== "object" || typeof page.uid !== "string" || !page.uid) continue;
    if (seenPageUids.has(page.uid)) continue;
    seenPageUids.add(page.uid);

    const excludedByFlag = page.included === false;
    const excludedByDaily = !includeDaily && isDailyPageUid(page.uid);
    if (excludedByFlag || excludedByDaily) {
      excludedUids.add(page.uid);
      if (typeof page.title === "string" && page.title) excludedTitles.add(page.title);
      collectBlockUids(page.outline ?? page.text, excludedUids);
      continue;
    }
    includedRaw.push(page);
  }

  if (includedRaw.length > MAX_PACK_PAGES) {
    const err = new Error(`Export exceeds the ${MAX_PACK_PAGES.toLocaleString("en-US")}-page limit. Narrow the scope or uncheck pages in Review.`);
    err.code = "PACK_TOO_MANY_PAGES";
    throw err;
  }

  const includedUids = new Set();
  const includedTitles = new Set();
  const includedBlockUids = new Set();
  const droppedBlockUids = new Set();

  for (const page of includedRaw) {
    includedUids.add(page.uid);
    if (typeof page.title === "string" && page.title) includedTitles.add(page.title);
  }
  // Only blocks that survive the scrub count as included.
  for (const page of includedRaw) {
    sortBlockUids(page.outline ?? page.text, { includedTitles }, canExport, includeText ? includedBlockUids : new Set(), droppedBlockUids);
  }

  // Ensure nothing included is accidentally listed as excluded.
  for (const uid of includedUids) excludedUids.delete(uid);
  for (const title of includedTitles) excludedTitles.delete(title);
  for (const bUid of includedBlockUids) excludedUids.delete(bUid);

  const allowedRefUids = new Set([...includedUids, ...includedBlockUids]);
  const scrubContext = {
    includedTitles,
    includedUids: allowedRefUids,
    excludedTitles,
    excludedUids,
  };

  // Track dropped cross-boundary relations per exported page (deduplicated by excluded endpoint).
  const droppedOtherByPage = new Map();
  const markDropped = (exportedUid, otherKey) => {
    if (!includedUids.has(exportedUid)) return;
    let set = droppedOtherByPage.get(exportedUid);
    if (!set) {
      set = new Set();
      droppedOtherByPage.set(exportedUid, set);
    }
    set.add(String(otherKey ?? `unknown-${set.size}`));
  };

  const keptRelations = [];
  const seenRelKeys = new Set();
  const keptCoMentions = [];
  const seenCoKeys = new Set();

  const rawRelations = Array.isArray(relations) ? relations : [];
  for (const rel of rawRelations) {
    if (!rel || typeof rel !== "object") continue;

    if (rel.kind === "co-mention") {
      const pageUid = rel.pageUid;
      if (!includedUids.has(pageUid)) continue;
      const targets = (Array.isArray(rel.targets) ? rel.targets : []).filter((u) => includedUids.has(u));
      if (targets.length < 2) continue;
      if (droppedBlockUids.has(rel.sourceUid)) continue;
      const srcUid = typeof rel.sourceUid === "string" && includedBlockUids.has(rel.sourceUid) ? rel.sourceUid : "";
      const key = `${pageUid}|${srcUid}|${[...targets].sort().join(",")}`;
      if (seenCoKeys.has(key)) continue;
      seenCoKeys.add(key);
      const entry = { pageUid, targets };
      if (srcUid) entry.sourceUid = srcUid;
      keptCoMentions.push(entry);
      continue;
    }

    const from = rel.from;
    const to = rel.to;
    if (typeof from !== "string" || !from || typeof to !== "string" || !to || from === to) continue;

    const fromIn = includedUids.has(from);
    const toIn = includedUids.has(to);
    const isTyped = rel.kind !== "link" && rel.kind !== "mention";
    const relAttribute = typeof rel.attribute === "string" ? rel.attribute.trim() : "";
    // A relation whose attribute may not leave the graph is dropped, and is not counted as a link.
    const barred = isTyped && relAttribute !== "" && !canExport(relAttribute);

    if (!fromIn && !toIn) continue;
    // A link taken from a block that is not exported is not a relation. A typed relation
    // is governed by its attribute rule alone.
    if (!isTyped && droppedBlockUids.has(rel.sourceUid)) continue;
    if (typeof rel.sourceAttribute === "string" && rel.sourceAttribute
      && !canExport(rel.sourceAttribute, { text: rel.sourceKind !== "refs" })) continue;
    if (fromIn && !toIn) {
      if (typeof rel.toTitle === "string" && rel.toTitle && !includedTitles.has(rel.toTitle)) {
        excludedTitles.add(rel.toTitle);
      }
      excludedUids.add(to);
      if (!barred) markDropped(from, to);
      continue;
    }
    if (!fromIn && toIn) {
      if (typeof rel.fromTitle === "string" && rel.fromTitle && !includedTitles.has(rel.fromTitle)) {
        excludedTitles.add(rel.fromTitle);
      }
      excludedUids.add(from);
      if (!barred) markDropped(to, from);
      continue;
    }

    const kind = isTyped ? "typed" : "link";
    if (kind === "typed") {
      const attribute = relAttribute;
      if (!attribute || barred) continue;
      const cleanLabels = [];
      for (const lbl of Array.isArray(rel.labels) ? rel.labels : []) {
        if (!lbl || typeof lbl !== "object") continue;
        const attr = typeof lbl.attribute === "string" ? lbl.attribute.trim() : "";
        if (!attr || !canExport(attr, { text: true })) continue;
        const text = scrubLabel(lbl.text ?? "", scrubContext).trim();
        if (text) cleanLabels.push({ attribute: attr, text });
      }
      const srcUid = typeof rel.sourceUid === "string" && includedBlockUids.has(rel.sourceUid) ? rel.sourceUid : "";
      const key = `typed|${from}|${to}|${attribute.toLowerCase()}|${srcUid}|${cleanLabels.map((l) => `${l.attribute}:${l.text}`).join(";")}`;
      if (seenRelKeys.has(key)) continue;
      seenRelKeys.add(key);
      const outRel = { kind: "typed", from, to, attribute };
      if (cleanLabels.length) outRel.labels = cleanLabels;
      if (srcUid) outRel.sourceUid = srcUid;
      keptRelations.push(outRel);
    } else {
      const srcUid = typeof rel.sourceUid === "string" && includedBlockUids.has(rel.sourceUid) ? rel.sourceUid : "";
      const key = `link|${from}|${to}|${srcUid}`;
      if (seenRelKeys.has(key)) continue;
      seenRelKeys.add(key);
      const outRel = { kind: "link", from, to };
      if (srcUid) outRel.sourceUid = srcUid;
      keptRelations.push(outRel);
    }
  }

  // Build exported pages.
  const exportedPages = [];
  for (const page of includedRaw) {
    const rawAttrs = page.attrs ?? page.attributes ?? {};
    let type = typeof page.type === "string" ? page.type.trim() : "";
    if (!type && rawAttrs) {
      type = typeOf(rawAttrs, typeAttribute);
    }
    if (type) {
      // Never leak an excluded page title via page.type.
      if (page.typeUid && !includedUids.has(page.typeUid)) {
        // Review shows this name as the type tag; nothing else of that page goes in.
        type = type.trim();
      } else if (excludedTitles.has(type)) {
        type = "";
      } else {
        type = scrubText(type, scrubContext).trim();
        if (type === NOT_INCLUDED) type = "";
      }
    }

    const attrs = scrubAttrs(rawAttrs, canExport, scrubContext, includedUids);
    const outPage = {
      uid: page.uid,
      title: typeof page.title === "string" && page.title ? page.title : page.uid,
      kind: page.kind === "block" ? "block" : "page",
    };
    if (type) outPage.type = type;

    if (canExport("name", { text: true })) {
      const rawAlias = typeof page.alias === "string" ? page.alias.trim() : "";
      if (rawAlias) {
        const cleanedAlias = scrubText(rawAlias, scrubContext).trim();
        if (cleanedAlias) outPage.alias = cleanedAlias;
      }
    }

    const rawOutline = Array.isArray(page.outline) ? page.outline : (Array.isArray(page.text) ? page.text : null);
    const childCount = Number.isFinite(page.childCount)
      ? Math.max(0, Math.floor(page.childCount))
      : (rawOutline ? rawOutline.length : (page.hasContent === false ? 0 : 1));
    outPage.childCount = childCount;

    if (Number.isFinite(page.editTime)) outPage.editTime = page.editTime;
    if (Number.isFinite(page.createTime)) outPage.createTime = page.createTime;
    if (Object.keys(attrs).length > 0) outPage.attrs = attrs;

    if (includeText && rawOutline && rawOutline.length > 0) {
      const scrubbedOutline = scrubOutline(rawOutline, scrubContext, canExport);
      if (scrubbedOutline.length > 0) outPage.outline = scrubbedOutline;
    }

    const preExcluded = Number.isFinite(page.excludedLinks) ? Math.max(0, Math.floor(page.excludedLinks)) : 0;
    const droppedCount = (droppedOtherByPage.get(page.uid)?.size ?? 0) + preExcluded;
    if (droppedCount > 0) outPage.excludedLinks = droppedCount;

    exportedPages.push(outPage);
  }

  // Filter pins to only exported pages, using the exported page's title.
  const pageByUid = new Map(exportedPages.map((p) => [p.uid, p]));
  const rawPins = Array.isArray(opts.pins) ? opts.pins : [];
  const pins = [];
  const seenPins = new Set();
  for (const pin of rawPins) {
    const uid = typeof pin === "string" ? pin : pin?.uid;
    if (!uid || !pageByUid.has(uid) || seenPins.has(uid)) continue;
    seenPins.add(uid);
    pins.push({ uid, title: pageByUid.get(uid).title });
  }

  const startUid = typeof opts.startUid === "string" && pageByUid.has(opts.startUid)
    ? opts.startUid
    : (exportedPages[0]?.uid ?? "");
  const startPage = pageByUid.get(startUid);
  const readerTitle = typeof opts.title === "string" && opts.title.trim()
    ? scrubText(opts.title.trim(), scrubContext)
    : (startPage?.title || "Compass map");
  const startView = isValidView(opts.startView) ? opts.startView : "compass";
  const theme = VALID_THEMES.has(opts.theme) ? opts.theme : "auto";

  const normalizedSettings = normalizeSettings(settings, { relations: keptRelations, pages: exportedPages });
  // The week and month patterns are user-typed: they go in only when an exported page needs them.
  const needsPeriodFormats = exportedPages.some((p) => isDailyPageUid(p.uid) || parsePeriodTitle(p.title, { ...settings, ...(settings?.model ?? {}) }));
  if (!needsPeriodFormats) {
    normalizedSettings.weekFormat = "YYYY-[W]WW";
    normalizedSettings.monthFormat = "MMMM YYYY";
  }

  const pack = {
    version: PACK_VERSION,
    reader: {
      title: readerTitle,
      startUid,
      startView,
      theme,
    },
    hasText: includeText,
    pages: exportedPages,
    relations: keptRelations,
    ...(keptCoMentions.length ? { coMentions: keptCoMentions } : {}),
    pins,
    settings: normalizedSettings,
  };

  const bytes = utf8ByteLength(JSON.stringify(pack));
  if (bytes > MAX_PACK_BYTES) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    const err = new Error(`Export is ${mb} MB, above the 20 MB limit. Turn off page text or export fewer pages.`);
    err.code = "PACK_TOO_LARGE";
    throw err;
  }

  return pack;
}

// Extract pages, relations, discovered attributes, and excluded neighbor metadata from host snapshots.
export function extractGraphFromSnapshots({
  snapshots,
  pageAttributes = {},
  settings = {},
  mentionOnlyUids = new Set(),
} = {}) {
  const snapEntries = snapshots instanceof Map
    ? [...snapshots.entries()]
    : Object.entries(snapshots ?? {});
  const collectedUids = new Set(snapEntries.map(([uid]) => uid));
  const typeAttribute = typeof settings?.typeAttribute === "string" && settings.typeAttribute.trim()
    ? settings.typeAttribute.trim()
    : "Type";
  const typeAttrLower = typeAttribute.toLowerCase();
  const hiddenSet = userHiddenSet(settings);
  const isHiddenAttr = (name) => {
    const key = String(name ?? "").trim().toLowerCase();
    return key !== typeAttrLower && hiddenSet.has(key);
  };

  const pages = [];
  const relations = [];
  const excludedMap = new Map();
  const discoveredAttrs = new Map(); // lower -> displayName

  const noteExcluded = (entity) => {
    if (!entity || typeof entity.uid !== "string" || !entity.uid) return;
    if (collectedUids.has(entity.uid)) return;
    const prev = excludedMap.get(entity.uid);
    const title = typeof entity.title === "string" && entity.title ? entity.title : "";
    if (!prev || (!prev.title && title)) {
      excludedMap.set(entity.uid, { uid: entity.uid, title });
    }
  };

  const noteAttr = (name) => {
    const clean = typeof name === "string" ? name.trim() : "";
    if (!clean) return;
    const lower = clean.toLowerCase();
    if (!discoveredAttrs.has(lower)) discoveredAttrs.set(lower, clean);
  };

  const noteLabels = (labels) => {
    for (const label of Array.isArray(labels) ? labels : []) {
      if (typeof label?.attribute === "string" && !isHiddenAttr(label.attribute)) noteAttr(label.attribute);
    }
  };

  const walkBlocks = (blocks, visit) => {
    for (const block of blocks ?? []) {
      if (!block?.uid) continue;
      // A Hidden attribute block and everything under it yields no links.
      const hiddenName = parseAttribute(block.string)?.name;
      if (hiddenName && isHiddenAttr(hiddenName)) continue;
      visit(block);
      walkBlocks(block.children, visit);
    }
  };

  for (const [uid, snap] of snapEntries) {
    if (!snap || snap.missing || !snap.center) continue;
    const center = snap.center;
    const attrs = {};
    const rawPageAttrs = pageAttributes instanceof Map ? pageAttributes.get(uid) : pageAttributes?.[uid];
    if (rawPageAttrs && typeof rawPageAttrs === "object") {
      for (const [k, entry] of Object.entries(rawPageAttrs)) {
        const name = entry?.name || k;
        if (isHiddenAttr(name)) continue;
        noteAttr(name);
        attrs[name.toLowerCase()] = {
          name,
          values: Array.isArray(entry?.values) ? entry.values.map((v) => ({ ...v })) : [],
        };
      }
    }

    // Also inspect outgoing harcs for text attributes and typed relations.
    const typedSources = new Set();
    const typedValueBlocks = new Set();
    for (const harc of snap.out ?? []) {
      if (!harc?.attribute) continue;
      const harcHidden = isHiddenAttr(harc.attribute);
      if (!harcHidden) noteAttr(harc.attribute);
      noteLabels(harc.labels);
      if (harc.source?.uid) typedSources.add(harc.source.uid);
      if (harc.source && tailShape(parseAttribute(harc.source.string)?.tail).kind === "bare") {
        for (const child of harc.source.children ?? []) {
          if (!parseAttribute(child.string)) typedValueBlocks.add(child.uid);
        }
      }
      for (const val of harc.values ?? []) {
        if (val?.uid && (typeof val.title === "string" || typeof val.string === "string")) {
          if (typeof val.title === "string") {
            relations.push({
              kind: "typed",
              from: uid,
              to: val.uid,
              fromTitle: center.title,
              toTitle: val.title,
              attribute: harc.attribute,
              labels: Array.isArray(harc.labels) ? harc.labels : [],
              sourceUid: harc.source?.uid ?? null,
            });
            noteExcluded(val);
          }
        } else if (val?.text != null && !harcHidden) {
          const lower = harc.attribute.toLowerCase();
          if (!attrs[lower]) attrs[lower] = { name: harc.attribute, values: [] };
          const text = String(val.text);
          if (!attrs[lower].values.some((item) => item.text === text)) {
            attrs[lower].values.push({ text });
          }
        }
      }
    }

    // Incoming typed relations.
    const inboundSources = new Set();
    for (const harc of snap.in ?? []) {
      if (!harc?.attribute) continue;
      for (const sUid of [harc.source?.uid, ...(harc.valueSourceUids ?? [])]) {
        if (sUid) inboundSources.add(sUid);
      }
      noteLabels(harc.labels);
      if (harc.entity?.uid && typeof harc.entity.title === "string") {
        relations.push({
          kind: "typed",
          from: harc.entity.uid,
          to: uid,
          fromTitle: harc.entity.title,
          toTitle: center.title,
          attribute: harc.attribute,
          labels: Array.isArray(harc.labels) ? harc.labels : [],
          sourceUid: harc.source?.uid ?? null,
        });
        noteExcluded(harc.entity);
      }
    }

    // Plain forward links & co-mentions from outline.
    walkBlocks(snap.outline, (block) => {
      if (typedValueBlocks.has(block.uid)) return;
      const parsedAttr = parseAttribute(block.string);
      if (parsedAttr && typedSources.has(block.uid) && tailShape(parsedAttr.tail).kind === "refs") return;
      const refs = linkRefs(block).filter((r) => r?.uid && typeof r.title === "string" && r.uid !== uid);
      for (const ref of refs) {
        relations.push({
          kind: "link",
          from: uid,
          to: ref.uid,
          fromTitle: center.title,
          toTitle: ref.title,
          sourceUid: block.uid,
        });
        noteExcluded(ref);
      }
      if (refs.length >= 2) {
        relations.push({
          kind: "co-mention",
          pageUid: uid,
          sourceUid: block.uid,
          targets: refs.map((r) => r.uid),
        });
      }
    });

    // Incoming mentions (backlinks).
    for (const mention of snap.mentions ?? []) {
      if (!mention?.uid || inboundSources.has(mention.uid)) continue;
      if (!mention.page?.uid || mention.page.uid === uid) continue;
      const mentionParsed = parseAttribute(mention.string);
      const mentionAttr = mentionParsed?.name;
      if (mentionAttr && isHiddenAttr(mentionAttr)) {
        noteExcluded(mention.page);
        continue;
      }
      relations.push({
        kind: "link",
        from: mention.page.uid,
        to: uid,
        fromTitle: mention.page.title,
        toTitle: center.title,
        sourceUid: mention.uid,
        ...(mentionAttr ? { sourceAttribute: mentionAttr, sourceKind: tailShape(mentionParsed.tail).kind } : {}),
      });
      noteExcluded(mention.page);
      for (const ref of mention.refs ?? []) noteExcluded(ref);
    }

    // Track excluded namespace / days / peers entities so titles are scrubbed if referenced.
    if (snap.namespace) {
      noteExcluded(snap.namespace.parent);
      for (const p of snap.namespace.children ?? []) noteExcluded(p);
      for (const p of snap.namespace.siblings ?? []) noteExcluded(p);
    }
    if (snap.days) {
      for (const key of ["previous", "next", "previousWithContent", "nextWithContent", "week", "month", "year", "yearAgo"]) {
        noteExcluded(snap.days[key]);
      }
      for (const p of snap.days.days ?? []) noteExcluded(p);
      for (const p of snap.days.weeks ?? []) noteExcluded(p);
      for (const p of snap.days.months ?? []) noteExcluded(p);
    }
    for (const peer of snap.peers ?? []) {
      for (const row of peer?.incoming ?? []) noteExcluded(row?.entity);
      for (const row of peer?.outgoing ?? []) noteExcluded(row?.value);
    }

    // Determine page type and whether it came from a page reference.
    let type = "";
    let typeUid = null;
    const typeEntry = attrs[typeAttrLower];
    if (typeEntry?.values?.length) {
      const first = typeEntry.values[0];
      if (typeof first?.title === "string" && first.title.trim()) {
        type = first.title.trim();
        typeUid = first.uid ?? null;
      } else if (typeof first?.text === "string" && first.text.trim()) {
        type = first.text.trim();
      }
    }

    const alias = typeof snap.aliases?.[uid] === "string" ? snap.aliases[uid] : "";
    if (alias) noteAttr("Name");

    pages.push({
      uid,
      title: center.title || uid,
      kind: center.kind === "block" ? "block" : "page",
      type,
      ...(typeUid ? { typeUid } : {}),
      ...(alias ? { alias } : {}),
      childCount: Array.isArray(snap.outline) ? snap.outline.length : 0,
      ...(Number.isFinite(center.editTime) ? { editTime: center.editTime } : {}),
      ...(Number.isFinite(center.createTime) ? { createTime: center.createTime } : {}),
      attrs,
      outline: Array.isArray(snap.outline) ? snap.outline : [],
      isDaily: isDailyPageUid(uid),
      mentionOnly: mentionOnlyUids instanceof Set ? mentionOnlyUids.has(uid) : false,
    });
  }

  const attributes = [...discoveredAttrs.values()].sort((a, b) => (
    a.toLowerCase().localeCompare(b.toLowerCase())
  ));

  return {
    pages,
    relations,
    excludedPages: [...excludedMap.values()],
    attributes,
  };
}

// ---- HTML assembly ----

export function escapeHtml(input) {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function serializePackJson(pack) {
  return JSON.stringify(pack)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function safeInlineScript(js) {
  return String(js ?? "").replace(/<\/script/gi, "<\\/script");
}

function safeInlineStyle(css) {
  return String(css ?? "").replace(/<\/style/gi, "<\\/style");
}

export function exportFilename(title) {
  const cleaned = String(title ?? "")
    .trim()
    .replace(/[/\\:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80)
    .toLowerCase();
  return `${cleaned || "compass-map"}.html`;
}

export function assembleHtml({ pack, viewerJs = "", viewerCss = "" } = {}) {
  if (!pack || typeof pack !== "object" || !Array.isArray(pack.pages)) {
    throw new TypeError("A valid export pack is required");
  }
  const title = typeof pack.reader?.title === "string" && pack.reader.title.trim()
    ? pack.reader.title.trim()
    : "Compass map";
  const safeJson = serializePackJson(pack);
  const bytes = utf8ByteLength(safeJson);
  if (bytes > MAX_PACK_BYTES) {
    const err = new Error("Export exceeds the 20 MB limit. Turn off page text or export fewer pages.");
    err.code = "PACK_TOO_LARGE";
    throw err;
  }
  const titles = [...pack.pages]
    .map((p) => String(p?.title ?? p?.uid ?? ""))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const listHtml = titles.map((item) => `        <li>${escapeHtml(item)}</li>`).join("\n");

  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <meta http-equiv="Content-Security-Policy" content="${READER_CSP}">`,
    `  <title>${escapeHtml(title)}</title>`,
    `  <style>${safeInlineStyle(viewerCss)}</style>`,
    "</head>",
    "<body>",
    '  <div id="compass-viewer-mount"></div>',
    "  <noscript>",
    '    <main class="compass-noscript">',
    `      <h1>${escapeHtml(title)}</h1>`,
    "      <p>Enable JavaScript to browse this interactive map. Exported pages:</p>",
    "      <ul>",
    listHtml,
    "      </ul>",
    "    </main>",
    "  </noscript>",
    `  <script id="compass-pack" type="application/json">${safeJson}</script>`,
    `  <script>${safeInlineScript(viewerJs)}</script>`,
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

// ---- 5-step export wizard state (pure, unit-tested review gate) ----

export function createExportWizardState({
  startUid = "",
  startTitle = "",
  startView = "compass",
  pins = [],
} = {}) {
  return {
    step: 1,
    scope: "map",          // "map" | "steps" | "type"
    steps: 1,              // 1..3
    chosenType: "",
    includeText: false,
    includeDaily: false,
    allowedAttributes: [], // empty by default
    reviewSeen: false,
    collecting: false,
    capped: false,
    filterText: "",
    candidates: [],        // [{ uid, title, type, isDaily, mentionOnly }]
    checkedUids: new Set(),
    discoveredAttributes: [],
    readerTitle: startTitle || "Compass map",
    readerView: isValidView(startView) ? startView : "compass",
    readerTheme: "auto",
    selectedPinUids: new Set((pins ?? []).map((p) => p?.uid).filter(Boolean)),
    startUid,
    startTitle,
    savedMessage: "",
    errorMessage: "",
  };
}

export function visibleReviewCandidates(state) {
  const list = Array.isArray(state?.candidates) ? state.candidates : [];
  if (state?.includeDaily) return list;
  return list.filter((item) => !item.isDaily || item.uid === state.startUid);
}

export function selectedExportCount(state) {
  const visible = visibleReviewCandidates(state);
  let count = 0;
  for (const item of visible) {
    if (state.checkedUids?.has(item.uid)) count += 1;
  }
  return count;
}

export function canExportWizard(state) {
  if (!state || state.collecting) return false;
  if (state.reviewSeen !== true) return false;
  return selectedExportCount(state) > 0;
}

export function reviewSummary(state) {
  const visible = visibleReviewCandidates(state);
  const byType = new Map();
  let dailySelected = 0;
  let mentionOnlySelected = 0;
  let totalSelected = 0;

  for (const item of visible) {
    if (!state.checkedUids?.has(item.uid)) continue;
    totalSelected += 1;
    const label = item.type || "Untyped";
    byType.set(label, (byType.get(label) ?? 0) + 1);
    if (item.isDaily) dailySelected += 1;
    if (item.mentionOnly) mentionOnlySelected += 1;
  }

  const typeCounts = [...byType.entries()]
    .sort((a, b) => (a[0] === "Untyped" ? 1 : b[0] === "Untyped" ? -1 : b[1] - a[1] || a[0].localeCompare(b[0])))
    .map(([type, count]) => ({ type, count }));

  const warnings = [];
  if (dailySelected > 0) {
    warnings.push(
      dailySelected === 1
        ? "1 daily page is included."
        : `${dailySelected} daily pages are included.`,
    );
  }
  if (mentionOnlySelected > 0) {
    warnings.push(
      mentionOnlySelected === 1
        ? "1 page was reached only through a mention."
        : `${mentionOnlySelected} pages were reached only through a mention.`,
    );
  }

  return { totalSelected, totalVisible: visible.length, typeCounts, dailySelected, mentionOnlySelected, warnings };
}

export function reduceExportWizard(state, action) {
  if (!action || typeof action !== "object") return state;
  switch (action.type) {
    case "set-step": {
      const nextStep = Math.max(1, Math.min(5, Math.trunc(Number(action.step) || 1)));
      const reviewSeen = nextStep === 3 ? true : state.reviewSeen;
      return { ...state, step: nextStep, reviewSeen, errorMessage: "" };
    }
    case "set-scope": {
      const scope = ["map", "steps", "type"].includes(action.scope) ? action.scope : state.scope;
      return { ...state, scope, reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "set-steps": {
      const steps = Math.max(1, Math.min(3, Math.trunc(Number(action.steps) || 1)));
      return { ...state, steps, reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "set-chosen-type": {
      return { ...state, chosenType: String(action.value ?? ""), reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "set-include-text": {
      return { ...state, includeText: Boolean(action.value), reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "set-include-daily": {
      const includeDaily = Boolean(action.value);
      const nextChecked = new Set(state.checkedUids);
      if (includeDaily) {
        for (const item of state.candidates) {
          if (item.isDaily) nextChecked.add(item.uid);
        }
      } else {
        for (const item of state.candidates) {
          if (item.isDaily && item.uid !== state.startUid) nextChecked.delete(item.uid);
        }
      }
      return { ...state, includeDaily, checkedUids: nextChecked, reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "toggle-attribute": {
      const name = String(action.name ?? "").trim();
      if (!name) return state;
      const lower = name.toLowerCase();
      const exists = state.allowedAttributes.some((a) => a.toLowerCase() === lower);
      const next = exists
        ? state.allowedAttributes.filter((a) => a.toLowerCase() !== lower)
        : [...state.allowedAttributes, name];
      return { ...state, allowedAttributes: next, reviewSeen: false, savedMessage: "", errorMessage: "" };
    }
    case "set-candidates": {
      const candidates = Array.isArray(action.candidates) ? action.candidates : [];
      const checkedUids = new Set();
      for (const item of candidates) {
        if (!item?.uid) continue;
        if (!state.includeDaily && item.isDaily && item.uid !== state.startUid) continue;
        checkedUids.add(item.uid);
      }
      return {
        ...state,
        candidates,
        checkedUids,
        discoveredAttributes: Array.isArray(action.attributes) ? action.attributes : state.discoveredAttributes,
        capped: Boolean(action.capped),
        collecting: false,
        reviewSeen: false,
        savedMessage: "",
      };
    }
    case "toggle-page": {
      const uid = String(action.uid ?? "");
      if (!uid) return state;
      const nextChecked = new Set(state.checkedUids);
      if (nextChecked.has(uid)) nextChecked.delete(uid);
      else nextChecked.add(uid);
      return { ...state, checkedUids: nextChecked, savedMessage: "", errorMessage: "" };
    }
    case "set-pages-checked": {
      const uids = Array.isArray(action.uids) ? action.uids : [];
      const nextChecked = new Set(state.checkedUids);
      for (const uid of uids) {
        if (action.checked) nextChecked.add(uid);
        else nextChecked.delete(uid);
      }
      return { ...state, checkedUids: nextChecked, savedMessage: "", errorMessage: "" };
    }
    case "set-filter": {
      return { ...state, filterText: String(action.value ?? "") };
    }
    case "set-reader-title": {
      return { ...state, readerTitle: String(action.value ?? ""), savedMessage: "" };
    }
    case "set-reader-view": {
      const readerView = isValidView(action.value) ? action.value : state.readerView;
      return { ...state, readerView, savedMessage: "" };
    }
    case "set-reader-theme": {
      const readerTheme = VALID_THEMES.has(action.value) ? action.value : state.readerTheme;
      return { ...state, readerTheme, savedMessage: "" };
    }
    case "toggle-pin": {
      const uid = String(action.uid ?? "");
      if (!uid) return state;
      const nextPins = new Set(state.selectedPinUids);
      if (nextPins.has(uid)) nextPins.delete(uid);
      else nextPins.add(uid);
      return { ...state, selectedPinUids: nextPins, savedMessage: "" };
    }
    default:
      return state;
  }
}

import { deriveEntityAssertions, isProxyAttribute, resolveEntity } from "./attrs.js";
import { HUES, isHue } from "./hues.js";
import { filterByKeyword, formatCount, stackSummary } from "./count.js";
import { cardMetrics } from "./layout.js";
import { inverseRole, isDrawingLike, isNotRelation, linkRefs, modelSettings, roleOf, ZONE_OF } from "./neighborhood.js";
import { parseAttribute, tailShape, taskState, tokenMatches } from "./text.js";

export const VISIBILITY_SWITCHES = Object.freeze([
  Object.freeze({ key: "links", settingId: "compass-links", label: "Plain links" }),
  Object.freeze({ key: "mentions", settingId: "compass-mentions", label: "Mentions" }),
  Object.freeze({ key: "siblings", settingId: "compass-siblings", label: "Siblings" }),
  Object.freeze({ key: "crossLinks", settingId: "compass-cross-links", label: "Cross-links" }),
  Object.freeze({ key: "emptyPages", settingId: "compass-empty-pages", label: "Empty pages" }),
  Object.freeze({ key: "blocks", settingId: "compass-blocks", label: "Blocks" }),
  Object.freeze({ key: "drawings", settingId: "compass-drawings", label: "Drawings" }),
  Object.freeze({ key: "boards", settingId: "compass-boards", label: "Boards" }),
  Object.freeze({ key: "doneTasks", settingId: "compass-done-tasks", label: "Done tasks" }),
]);

export const LINKS_SIDE_OPTIONS = Object.freeze(["children", "friends"]);

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const STACK_SIDES = Object.freeze(["north", "south", "west", "east", "siblings"]);
export const DEFAULT_NORTH_COLS = 3;
export const DEFAULT_SOUTH_COLS = 4;
export const STACK_HEADER_H = 26;
export const STACK_NOTE_H = 16;
export const STACK_PAD_X = 14;
export const STACK_PAD_Y = 8;

export const SIDE_SIZE_LIMITS = Object.freeze({
  north: Object.freeze({ min: 1, max: 8, axis: "columns", fallback: DEFAULT_NORTH_COLS }),
  south: Object.freeze({ min: 1, max: 8, axis: "columns", fallback: DEFAULT_SOUTH_COLS }),
  west: Object.freeze({ min: 2, max: 30, axis: "rows", fallback: 12 }),
  east: Object.freeze({ min: 2, max: 30, axis: "rows", fallback: 12 }),
  siblings: Object.freeze({ min: 2, max: 30, axis: "rows", fallback: 12 }),
});

export const DEFAULT_SIDE_SIZES_JSON = '{"version":1,"sides":{}}';

export function parseSideSizes(raw) {
  const empty = { version: 1, sides: {} };
  if (raw == null || raw === "") return empty;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return empty;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
  if (parsed.version !== 1) return empty;
  const rawSides = parsed.sides;
  if (!rawSides || typeof rawSides !== "object" || Array.isArray(rawSides)) return empty;
  const sides = {};
  for (const side of STACK_SIDES) {
    if (!Object.prototype.hasOwnProperty.call(rawSides, side)) continue;
    const value = Number(rawSides[side]);
    if (!Number.isFinite(value)) continue;
    const limits = SIDE_SIZE_LIMITS[side];
    sides[side] = Math.min(limits.max, Math.max(limits.min, Math.round(value)));
  }
  return { version: 1, sides };
}

export function serializeSideSizes(data) {
  return JSON.stringify(parseSideSizes(data));
}

export function setSideSize(current, side, value) {
  const base = parseSideSizes(current);
  const limits = SIDE_SIZE_LIMITS[side];
  if (!limits) return base;
  const num = Number(value);
  if (!Number.isFinite(num)) return base;
  const clamped = Math.min(limits.max, Math.max(limits.min, Math.round(num)));
  return { version: 1, sides: { ...base.sides, [side]: clamped } };
}

export function resetSideSize(current, side) {
  const base = parseSideSizes(current);
  if (!Object.prototype.hasOwnProperty.call(base.sides, side)) return base;
  const next = { ...base.sides };
  delete next[side];
  return { version: 1, sides: next };
}

export const HIDDEN_HERE_CENTER_CAP = 200;
export const HIDDEN_HERE_UID_CAP = 500;
export const DEFAULT_HIDDEN_HERE_JSON = '{"version":1,"centers":{}}';

export function parseHiddenHere(raw) {
  const empty = { version: 1, centers: {} };
  if (raw == null || raw === "") return empty;
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return empty;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
  if (parsed.version !== 1) return empty;
  const rawCenters = parsed.centers;
  if (!rawCenters || typeof rawCenters !== "object" || Array.isArray(rawCenters)) return empty;

  const entries = [];
  for (const [rawKey, rawList] of Object.entries(rawCenters)) {
    const centerUid = typeof rawKey === "string" ? rawKey.trim() : "";
    if (!centerUid || FORBIDDEN_KEYS.has(centerUid) || !Array.isArray(rawList)) continue;
    const seen = new Set();
    const list = [];
    for (const item of rawList) {
      if (typeof item !== "string") continue;
      const uid = item.trim();
      if (!uid || uid === centerUid || seen.has(uid)) continue;
      seen.add(uid);
      list.push(uid);
      if (list.length >= HIDDEN_HERE_UID_CAP) break;
    }
    if (list.length > 0) entries.push([centerUid, list]);
  }

  const trimmed = entries.length > HIDDEN_HERE_CENTER_CAP
    ? entries.slice(entries.length - HIDDEN_HERE_CENTER_CAP)
    : entries;
  const centers = {};
  for (const [centerUid, list] of trimmed) centers[centerUid] = list;
  return { version: 1, centers };
}

export function serializeHiddenHere(data) {
  return JSON.stringify(parseHiddenHere(data));
}

export function hiddenUidsForCenter(data, centerUid) {
  if (typeof centerUid !== "string" || !centerUid) return [];
  const parsed = parseHiddenHere(data);
  const list = parsed.centers[centerUid];
  return Array.isArray(list) ? [...list] : [];
}

export function addHiddenHere(data, centerUid, uid) {
  const base = parseHiddenHere(data);
  const cUid = typeof centerUid === "string" ? centerUid.trim() : "";
  const targetUid = typeof uid === "string" ? uid.trim() : "";
  if (!cUid || !targetUid || cUid === targetUid || FORBIDDEN_KEYS.has(cUid)) return base;

  const prev = base.centers[cUid] ?? [];
  const nextList = prev.includes(targetUid)
    ? [...prev]
    : [...prev, targetUid].slice(-HIDDEN_HERE_UID_CAP);

  const nextCenters = {};
  for (const [key, list] of Object.entries(base.centers)) {
    if (key !== cUid) nextCenters[key] = [...list];
  }
  nextCenters[cUid] = nextList;

  const keys = Object.keys(nextCenters);
  if (keys.length > HIDDEN_HERE_CENTER_CAP) {
    const drop = keys.slice(0, keys.length - HIDDEN_HERE_CENTER_CAP);
    for (const oldKey of drop) delete nextCenters[oldKey];
  }
  return { version: 1, centers: nextCenters };
}

export function removeHiddenHere(data, centerUid, uid) {
  const base = parseHiddenHere(data);
  const cUid = typeof centerUid === "string" ? centerUid.trim() : "";
  const targetUid = typeof uid === "string" ? uid.trim() : "";
  if (!cUid || !targetUid || !base.centers[cUid]) return base;
  const filtered = base.centers[cUid].filter((item) => item !== targetUid);
  const nextCenters = {};
  for (const [key, list] of Object.entries(base.centers)) {
    if (key === cUid) {
      if (filtered.length > 0) nextCenters[key] = filtered;
    } else {
      nextCenters[key] = [...list];
    }
  }
  return { version: 1, centers: nextCenters };
}

export function clearHiddenHere(data, centerUid) {
  const base = parseHiddenHere(data);
  const cUid = typeof centerUid === "string" ? centerUid.trim() : "";
  if (!cUid || !base.centers[cUid]) return base;
  const nextCenters = {};
  for (const [key, list] of Object.entries(base.centers)) {
    if (key !== cUid) nextCenters[key] = [...list];
  }
  return { version: 1, centers: nextCenters };
}

// Step 4 and 6 of the layout pipeline (src/model/layout.js). The cards, gaps and default columns come
// from the layout options, so a stacked side looks like an unstacked one. A side size replaces the
// columns (north, south) or the visible rows (the others) of its own side only.
export function stackDimensions(side, { maxPerZone = 12, sideSizes = null, layout = null, note = false } = {}) {
  const cap = Number.isFinite(Number(maxPerZone)) && Number(maxPerZone) >= 1
    ? Math.floor(Number(maxPerZone))
    : 12;
  const parsedSizes = sideSizes?.sides ? sideSizes.sides : parseSideSizes(sideSizes).sides;
  const custom = parsedSizes?.[side];
  const isHorizontalBand = side === "north" || side === "south";
  const cards = cardMetrics(layout ?? {});
  const card = side === "siblings" ? cards.sibling : cards.node;
  const gap = side === "siblings" ? cards.siblingGap : cards.rowGap;
  const colGap = cards.colGap;

  let cols;
  let visRows;
  if (isHorizontalBand) {
    const layoutCols = side === "north" ? cards.norm.northColumns : cards.norm.southColumns;
    cols = Number.isFinite(custom)
      ? Math.min(SIDE_SIZE_LIMITS[side].max, Math.max(SIDE_SIZE_LIMITS[side].min, Math.round(custom)))
      : layoutCols;
    visRows = Math.max(1, Math.ceil(cap / layoutCols));
  } else {
    cols = 1;
    visRows = Number.isFinite(custom)
      ? Math.min(SIDE_SIZE_LIMITS[side].max, Math.max(SIDE_SIZE_LIMITS[side].min, Math.round(custom)))
      : Math.min(SIDE_SIZE_LIMITS[side].max, Math.max(SIDE_SIZE_LIMITS[side].min, cap));
  }

  const colStride = card.w + colGap;
  const rowStride = card.h + gap;
  const viewportW = cols * card.w + Math.max(0, cols - 1) * colGap;
  const viewportH = visRows * card.h + Math.max(0, visRows - 1) * gap;
  const frameW = viewportW + STACK_PAD_X * 2;
  const headerH = STACK_HEADER_H + (note ? STACK_NOTE_H : 0);
  const frameH = headerH + viewportH + STACK_PAD_Y * 2;

  return {
    side,
    axis: isHorizontalBand ? "columns" : "rows",
    cols,
    visRows,
    capacity: cols * visRows,
    cardW: card.w,
    cardH: card.h,
    gap,
    colGap,
    rowStride,
    colStride,
    headerH,
    padX: STACK_PAD_X,
    padY: STACK_PAD_Y,
    viewportW,
    viewportH,
    frameW,
    frameH,
  };
}

export function filterSideNodes(nodes, query) {
  return filterByKeyword(nodes, query);
}

// On a stacked side each distinct edge word shows once, at the first card that has it.
export function firstWordOwners(nodes) {
  const seen = new Set();
  const owners = new Set();
  for (const node of Array.isArray(nodes) ? nodes : []) {
    const word = typeof node?.label === "string" ? node.label : "";
    if (!word || seen.has(word)) continue;
    seen.add(word);
    owners.add(node.uid);
  }
  return owners;
}

export function visibleWindow({ total = 0, cols = 1, viewportH = 120, cardH = 34, gap = 12, scrollTop = 0, overscan = 1 } = {}) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const columns = Math.max(1, Math.floor(Number(cols) || 1));
  const rowStride = Math.max(1, (Number(cardH) || 34) + (Number(gap) || 12));
  const totalRows = Math.ceil(count / columns);
  const contentH = totalRows > 0 ? totalRows * (Number(cardH) || 34) + (totalRows - 1) * (Number(gap) || 12) : 0;
  const maxScrollTop = Math.max(0, contentH - (Number(viewportH) || 0));
  const clampedScroll = Math.max(0, Math.min(maxScrollTop, Number(scrollTop) || 0));
  if (count === 0) {
    return {
      firstRow: 0,
      lastRow: -1,
      startIndex: 0,
      endIndex: 0,
      totalRows: 0,
      contentH: 0,
      maxScrollTop: 0,
      scrollTop: 0,
    };
  }
  const buffer = Math.max(0, Math.floor(Number(overscan) || 0));
  const firstVisible = Math.floor(clampedScroll / rowStride);
  const lastVisible = Math.floor((clampedScroll + Math.max(0, Number(viewportH) || 0)) / rowStride);
  const firstRow = Math.max(0, firstVisible - buffer);
  const lastRow = Math.min(totalRows - 1, lastVisible + buffer);
  const startIndex = firstRow * columns;
  const endIndex = Math.min(count, (lastRow + 1) * columns);
  return {
    firstRow,
    lastRow,
    startIndex,
    endIndex,
    totalRows,
    contentH,
    maxScrollTop,
    scrollTop: clampedScroll,
  };
}

const formatNum = formatCount;

export function stackHeaderText({ capacity = 0, total = 0, filteredTotal = total, filtering = false } = {}) {
  return stackSummary({ shown: capacity, total, matched: filteredTotal, filtering });
}

// Precedence: relationship Style lens > word color (8 hue tokens only) > side hue.
export function edgeColorPrecedence({ side = "south", wordHue = "", lensEdge = "" } = {}) {
  const rawLens = typeof lensEdge === "string" ? lensEdge.trim() : "";
  if (rawLens) {
    const lower = rawLens.toLowerCase();
    return {
      source: "lens",
      hue: isHue(lower) ? lower : "",
      value: isHue(lower) ? `var(--compass-hue-${lower})` : rawLens,
    };
  }
  const rawWord = typeof wordHue === "string" ? wordHue.trim().toLowerCase() : "";
  if (isHue(rawWord)) {
    return {
      source: "word",
      hue: rawWord,
      value: `var(--compass-hue-${rawWord})`,
    };
  }
  const safeSide = side === "north" || side === "south" || side === "west" || side === "east" || side === "seq"
    ? side
    : "south";
  return {
    source: "side",
    hue: "",
    side: safeSide,
    value: `var(--compass-side-${safeSide})`,
  };
}

// Sides that hold neighbors read from backlinks: a plain mention, or a typed relation that points at the center.
export function backlinkSides(hood) {
  const sides = new Set();
  const lists = hood?.allByZone ? Object.values(hood.allByZone) : [hood?.nodes ?? []];
  for (const list of lists) {
    for (const node of list ?? []) {
      const fromBacklink = (node?.evidence ?? []).some(
        (item) => item?.kind === "mention" || (item?.kind === "typed" && item?.direction === "in"),
      );
      if (fromBacklink && node.zone) sides.add(node.zone);
    }
  }
  return sides;
}

// Set when the center has more backlinks than the pull returned. Sides in `sides` hold only what was read.
export function backlinkCapInfo(snapshot, hood, cap) {
  if (!snapshot || snapshot.backlinkCount !== cap) return null;
  const totalKnown = Number(snapshot.backlinkTotal) > 0;
  const text = totalKnown
    ? formatHubTotal(snapshot.backlinkCount, snapshot.backlinkTotal)
    : `Showing the first ${formatNum(cap)} links to this page`;
  if (!text) return null;
  return { text, sides: new Set(STACK_SIDES) };
}

export function formatHubTotal(loaded, total) {
  const l = Math.max(0, Math.floor(Number(loaded) || 0));
  const t = Math.max(0, Math.floor(Number(total) || 0));
  if (!(t > l) || l === 0) return "";
  return `Showing ${formatNum(l)} of ${formatNum(t)} links to this page`;
}

const STRENGTH = Object.freeze({ typed: 3, structural: 2, link: 1, mention: 1 });

function asList(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function rawTreeNode(raw, parentUid = null) {
  const uid = raw?.[":block/uid"];
  if (typeof uid !== "string" || !uid) return null;
  const node = { uid };
  if (typeof raw[":node/title"] === "string") node.title = raw[":node/title"];
  if (typeof raw[":block/string"] === "string") node.string = raw[":block/string"];
  if (Number.isFinite(raw[":block/order"])) node.order = raw[":block/order"];
  if (typeof parentUid === "string") node.parentUid = parentUid;
  if (raw[":block/refs"] != null) {
    const refs = asList(raw[":block/refs"])
      .map((ref) => {
        const rUid = ref?.[":block/uid"];
        if (typeof rUid !== "string" || !rUid) return null;
        if (typeof ref[":node/title"] === "string") return { uid: rUid, title: ref[":node/title"] };
        if (typeof ref[":block/string"] === "string") return { uid: rUid, string: ref[":block/string"] };
        return { uid: rUid };
      })
      .filter(Boolean);
    if (refs.length) node.refs = refs;
  }
  if (raw[":block/children"] != null) {
    node.children = asList(raw[":block/children"])
      .map((child) => rawTreeNode(child, uid))
      .filter(Boolean);
  }
  return node;
}

// A block as pulled with its `:block/_children` chain, shaped so `resolveEntity` can walk up it.
function rawChainNode(raw) {
  const node = rawTreeNode(raw);
  if (!node) return null;
  const up = rawChainNode(asList(raw[":block/_children"])[0]);
  if (up) node.parent = up;
  return node;
}

// The page or block that owns an attribute whose direct parent was pulled, or null when the pulled
// chain is too short to resolve it the way the neighborhood does.
function ownerOfAttribute(parentRaw, proxyNames) {
  const parentNode = rawChainNode(parentRaw);
  if (!parentNode) return null;
  const resolved = resolveEntity(parentNode, { proxyNames });
  if (!resolved?.entity || resolved.isHarcEntity) return null;
  return resolved.entity;
}

function walkTree(blocks, visit) {
  for (const block of blocks ?? []) {
    if (!block?.uid) continue;
    visit(block);
    walkTree(block.children, visit);
  }
}

function isCountableTarget(entity) {
  return Boolean(entity?.uid) && (typeof entity.title === "string" || typeof entity.string === "string");
}

function shouldKeepCountEntity(entity, settings) {
  const kind = typeof entity?.title === "string" && entity.title ? "page" : "block";
  const drawing = kind === "block" && isDrawingLike(entity);
  if (drawing && !settings.drawings) return false;
  if (!drawing && kind === "block" && !settings.blocks) return false;
  if (!settings.doneTasks && kind === "block" && taskState(entity?.string) === "done") return false;
  return true;
}

// Counts neighbors per side from one lightweight pull (no neighborhood build, no extra queries).
export function neighborCountsFromPull(pulled, uid, rawSettings = {}, hidden = null) {
  const zero = { north: 0, south: 0, west: 0, east: 0 };
  if (!pulled || typeof pulled !== "object" || typeof uid !== "string" || !uid) return zero;
  const settings = modelSettings(rawSettings);
  const proxyNames = new Set(["roam/meta"]);
  const isPage = typeof pulled[":node/title"] === "string";
  const centerTarget = isPage ? { uid, title: pulled[":node/title"] } : { uid };

  const entities = new Map();
  const evidence = new Map();
  const add = (entity, item) => {
    if (!entity?.uid || entity.uid === uid) return;
    if (!entities.has(entity.uid)) entities.set(entity.uid, entity);
    else if (!entities.get(entity.uid).title && entity.title) entities.set(entity.uid, entity);
    const list = evidence.get(entity.uid);
    if (list) list.push(item);
    else evidence.set(entity.uid, [item]);
  };

  const typedSources = new Set();
  const typedValueBlocks = new Set();
  const harcOutSources = new Set();

  // 1. Outgoing harcs (when present)
  for (const harc of asList(pulled[":harc/_e"])) {
    const attr = asList(harc?.[":harc/a"])[0]?.[":node/title"];
    if (typeof attr !== "string" || !attr.trim()) continue;
    const srcUid = asList(harc?.[":harc/a-source"])[0]?.[":block/uid"];
    if (typeof srcUid === "string" && srcUid) {
      harcOutSources.add(srcUid);
      typedSources.add(srcUid);
    }
    if (isNotRelation(attr, settings)) continue;
    const mapping = roleOf(attr, settings);
    if (!mapping) continue;
    for (const rawVal of asList(harc?.[":harc/v"])) {
      const vUid = rawVal?.[":block/uid"];
      if (typeof vUid !== "string" || !vUid) continue;
      const ent = typeof rawVal[":node/title"] === "string"
        ? { uid: vUid, title: rawVal[":node/title"] }
        : typeof rawVal[":block/string"] === "string"
          ? { uid: vUid, string: rawVal[":block/string"] }
          : null;
      if (!ent) continue;
      add(ent, { kind: "typed", role: mapping.role, explicit: mapping.explicit });
    }
  }

  // 2. Derived outgoing assertions from direct outline children
  const rootTree = rawTreeNode(pulled);
  const outlineUids = new Set();
  if (rootTree) {
    walkTree(rootTree.children, (b) => outlineUids.add(b.uid));
    const derivedOut = deriveEntityAssertions(rootTree, { proxyNames });
    for (const assertion of derivedOut) {
      if (assertion.source?.uid && harcOutSources.has(assertion.source.uid)) continue;
      if (assertion.source?.uid) typedSources.add(assertion.source.uid);
      if (assertion.source && tailShape(parseAttribute(assertion.source.string)?.tail).kind === "bare") {
        for (const child of assertion.source.children ?? []) {
          if (!parseAttribute(child.string)) typedValueBlocks.add(child.uid);
        }
      }
      if (isNotRelation(assertion.attribute, settings)) continue;
      const mapping = roleOf(assertion.attribute, settings);
      if (!mapping) continue;
      for (const val of assertion.values ?? []) {
        if (!isCountableTarget(val)) continue;
        add(val, { kind: "typed", role: mapping.role, explicit: mapping.explicit });
      }
    }
  }

  // 3. Incoming harcs (when present)
  const inboundSources = new Set();
  for (const harc of asList(pulled[":harc/_v"])) {
    const attr = asList(harc?.[":harc/a"])[0]?.[":node/title"];
    const srcUid = asList(harc?.[":harc/a-source"])[0]?.[":block/uid"];
    if (typeof srcUid === "string" && srcUid) inboundSources.add(srcUid);
    if (typeof attr !== "string" || !attr.trim()) continue;
    const mapping = roleOf(attr, settings);
    if (!mapping) continue;
    const rawEnt = asList(harc?.[":harc/e"])[0];
    const eUid = rawEnt?.[":block/uid"];
    if (typeof eUid !== "string" || !eUid) continue;
    const ent = typeof rawEnt[":node/title"] === "string"
      ? { uid: eUid, title: rawEnt[":node/title"] }
      : typeof rawEnt[":block/string"] === "string"
        ? { uid: eUid, string: rawEnt[":block/string"] }
        : { uid: eUid, title: eUid };
    add(ent, { kind: "typed", role: inverseRole(mapping.role), explicit: mapping.explicit });
  }

  // 4. Derived incoming attributes and plain mentions from :block/_refs
  for (const refBlock of asList(pulled[":block/_refs"])) {
    const bUid = refBlock?.[":block/uid"];
    const bStr = refBlock?.[":block/string"];
    if (typeof bUid !== "string" || !bUid || typeof bStr !== "string") continue;
    if (bUid === uid || outlineUids.has(bUid)) continue;
    const pageRaw = refBlock[":block/page"];
    const pageUid = pageRaw?.[":block/uid"];
    const parentRaw = asList(refBlock[":block/_children"])[0];
    const parentUid = parentRaw?.[":block/uid"];
    const parentStr = parentRaw?.[":block/string"];

    const parsed = parseAttribute(bStr);
    if (parsed && !isProxyAttribute(parsed.name, proxyNames)) {
      const shape = tailShape(parsed.tail);
      if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, centerTarget))) {
        if (!inboundSources.has(bUid)) {
          inboundSources.add(bUid);
          const mapping = roleOf(parsed.name, settings);
          if (mapping) {
            const owner = parentRaw
              ? ownerOfAttribute(parentRaw, proxyNames)
              : (pageUid ? { uid: pageUid, title: pageUid } : null);
            if (owner) add(owner, { kind: "typed", role: inverseRole(mapping.role), explicit: mapping.explicit });
          }
        }
        continue;
      }
    }

    if (typeof parentStr === "string") {
      const parsedParent = parseAttribute(parentStr);
      if (parsedParent && !isProxyAttribute(parsedParent.name, proxyNames) && tailShape(parsedParent.tail).kind === "bare") {
        const shape = tailShape(bStr);
        if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, centerTarget))) {
          if (parentUid && !inboundSources.has(parentUid)) {
            inboundSources.add(parentUid);
            const mapping = roleOf(parsedParent.name, settings);
            const owner = mapping ? ownerOfAttribute(asList(parentRaw[":block/_children"])[0], proxyNames) : null;
            if (owner) add(owner, { kind: "typed", role: inverseRole(mapping.role), explicit: mapping.explicit });
          }
          inboundSources.add(bUid);
          continue;
        }
      }
    }

    if (settings.mentions && !inboundSources.has(bUid) && typeof pageUid === "string" && pageUid && pageUid !== uid) {
      add({ uid: pageUid, title: pageUid }, { kind: "mention", role: "parent" });
    }
  }

  // 5. Block structural parents
  if (!isPage) {
    const pageUid = pulled?.[":block/page"]?.[":block/uid"];
    if (typeof pageUid === "string" && pageUid && pageUid !== uid) {
      add({ uid: pageUid, title: pageUid }, { kind: "structural", role: "parent" });
    }
    const parentRaw = asList(pulled?.[":block/_children"])[0];
    const parentUid = parentRaw?.[":block/uid"];
    if (typeof parentUid === "string" && parentUid && parentUid !== uid && parentUid !== pageUid) {
      add({ uid: parentUid, string: parentRaw?.[":block/string"] ?? "" }, { kind: "structural", role: "parent" });
    }
  }

  // 6. Plain links in outline
  if (settings.links && rootTree) {
    const linkRole = settings.linksSide === "friends" ? "friend" : "child";
    walkTree(rootTree.children, (block) => {
      if (typedValueBlocks.has(block.uid)) return;
      const attribute = parseAttribute(block.string);
      if (attribute && typedSources.has(block.uid) && tailShape(attribute.tail).kind === "refs") return;
      for (const ref of linkRefs(block)) {
        add(ref, { kind: "link", role: linkRole });
      }
    });
  }

  // 7. Pick winning role per neighbor and tally per side
  const counts = { north: 0, south: 0, west: 0, east: 0 };
  for (const [nUid, items] of evidence) {
    const entity = entities.get(nUid);
    if (hidden?.has?.(nUid)) continue;
    if (!shouldKeepCountEntity(entity, settings)) continue;
    const top = Math.max(...items.map((item) => STRENGTH[item.kind] ?? 0));
    let strongest = items.filter((item) => (STRENGTH[item.kind] ?? 0) === top);
    if (strongest.some((item) => item.explicit)) strongest = strongest.filter((item) => item.explicit);
    const roles = [...new Set(strongest.map((item) => item.role))];
    const role = roles.length === 1 ? roles[0] : "friend";
    const zone = ZONE_OF[role];
    if (zone === "north" || zone === "south" || zone === "west" || zone === "east") {
      counts[zone] += 1;
    }
  }
  return counts;
}

export { HUES, formatCount };

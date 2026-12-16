import { dayLabel } from "./calendar.js";
import { buildOntology, captionFor } from "./ontology.js";
import { drawingTitle, labelParts, parseAttribute, regionOwner, safeSlice, scanRefs, splitNames, stripTaskMacro, tailShape, taskState } from "./text.js";
import { notRelationSet, wordLabelMap } from "./words.js";

// One center, six relationship roles, four directions. Siblings sit in their own band.
export const ROLES = ["parent", "child", "friend", "challenger", "previous", "next"];
export const ZONES = ["north", "south", "west", "east", "siblings"];

export const ZONE_OF = Object.freeze({
  parent: "north",
  child: "south",
  friend: "west",
  previous: "west",
  challenger: "east",
  next: "east",
  sibling: "siblings",
});

// The role a side stands for when the user drops a node there.
export const DROP_ROLE = Object.freeze({ north: "parent", south: "child", west: "friend", east: "challenger" });

const INVERSE = Object.freeze({
  parent: "child",
  child: "parent",
  friend: "friend",
  challenger: "challenger",
  previous: "next",
  next: "previous",
});

// Better Tasks owns BT_attr*; the aliases plugin owns Aliases::. Compass shows them, never rewrites them.
const READ_ONLY = [/^BT_attr/i, /^aliases$/i, /^roam\//i];

const STRENGTH = Object.freeze({ typed: 3, structural: 2, link: 1, mention: 1, sibling: 0 });
const BADGE_CAP = 8;

export const MODEL_DEFAULTS = Object.freeze({
  parent: "Parent, Up, Part of, Is a, Type, Category, Project, BT_attrProject",
  child: "Child, Has part, Contains",
  friend: "Friend, Related, See also",
  challenger: "Challenger, Opposes, Contradicts",
  previous: "Previous",
  next: "Next",
  hidden: "Hidden",
});

function flag(value, fallback) {
  if (value == null || value === "") return fallback;
  if (value === true || value === "true" || value === "on" || value === 1) return true;
  if (value === false || value === "false" || value === "off" || value === 0) return false;
  return Boolean(value);
}

function count(value, fallback) {
  const number = Number(value);
  if (value == null || value === "" || !Number.isFinite(number) || number < 1) return fallback;
  return Math.floor(number);
}

const SORT_MODES = new Set(["connections", "name", "edited", "created"]);

function sortMode(value) {
  return SORT_MODES.has(value) ? value : "connections";
}

export function modelSettings(raw = {}) {
  let lists;
  let pairs;
  if (raw?.lists && raw?.pairs instanceof Map && ROLES.every((role) => raw[role] == null)) {
    lists = {};
    for (const role of ROLES) lists[role] = [...(raw.lists[role] ?? [])];
    pairs = new Map(raw.pairs);
  } else {
    const rawLists = {};
    for (const role of ROLES) rawLists[role] = raw?.[role] ?? MODEL_DEFAULTS[role];
    ({ lists, pairs } = buildOntology(rawLists));
  }
  const notRelations = notRelationSet(raw?.words);
  if (raw?.notRelations instanceof Set) {
    for (const item of raw.notRelations) {
      const key = String(item ?? "").trim().toLowerCase();
      if (key) notRelations.add(key);
    }
  } else if (Array.isArray(raw?.notRelations) || typeof raw?.notRelations === "string") {
    for (const item of splitNames(raw.notRelations)) {
      const key = item.trim().toLowerCase();
      if (key) notRelations.add(key);
    }
  }
  const wordLabels = wordLabelMap(raw?.words);
  if (raw?.wordLabels instanceof Map) {
    for (const [k, v] of raw.wordLabels) {
      const key = String(k ?? "").trim().toLowerCase();
      const val = typeof v === "string" ? v.trim() : "";
      if (key && val) wordLabels.set(key, val);
    }
  }
  return {
    lists,
    pairs,
    hidden: splitNames(raw?.hidden ?? MODEL_DEFAULTS.hidden),
    notRelations,
    wordLabels,
    links: flag(raw?.links, true),
    mentions: flag(raw?.mentions, true),
    siblings: flag(raw?.siblings, true),
    emptyPages: flag(raw?.emptyPages, true),
    blocks: flag(raw?.blocks, true),
    drawings: flag(raw?.drawings, true),
    boards: flag(raw?.boards, true),
    badges: flag(raw?.badges, true),
    skipEmptyDays: flag(raw?.skipEmptyDays, true),
    onThisDay: flag(raw?.onThisDay, true),
    doneTasks: flag(raw?.doneTasks, false),
    linksSide: raw?.linksSide === "friends" ? "friends" : "children",
    weekFormat: typeof raw?.weekFormat === "string" && raw.weekFormat.trim() ? raw.weekFormat.trim() : "YYYY-[W]WW",
    monthFormat: typeof raw?.monthFormat === "string" && raw.monthFormat.trim() ? raw.monthFormat.trim() : "MMMM YYYY",
    weekStart: raw?.weekStart === "sunday" ? "sunday" : "monday",
    maxPerZone: count(raw?.maxPerZone, 12),
    sort: sortMode(raw?.sort),
  };
}

function sameName(a, b) {
  return a.toLowerCase() === b.toLowerCase();
}

export function isNotRelation(attribute, settings) {
  const key = String(attribute ?? "").trim().toLowerCase();
  if (!key) return false;
  return settings?.notRelations instanceof Set && settings.notRelations.has(key);
}

function displayCaption(attribute, direction, settings) {
  const caption = captionFor(attribute, direction, settings.pairs);
  const custom = settings?.wordLabels instanceof Map
    ? settings.wordLabels.get(caption.trim().toLowerCase())
    : "";
  return custom || caption;
}

// Where an attribute points from its entity. Unlisted attributes read as children,
// the way a plain forward link does.
export function roleOf(attribute, settings) {
  const name = String(attribute ?? "").trim();
  if (!name) return null;
  if (isNotRelation(name, settings)) return null;
  if (settings.hidden.some((item) => sameName(item, name))) return null;
  for (const role of ROLES) {
    if (settings.lists[role].some((item) => sameName(item, name))) return { role, explicit: true };
  }
  return { role: "child", explicit: false };
}

export function inverseRole(role) {
  return INVERSE[role] ?? role;
}

export function isReadOnlyAttribute(name) {
  return READ_ONLY.some((pattern) => pattern.test(String(name ?? "")));
}

// The attribute Compass writes for a role, from the entity's side.
export function attributeForRole(role, settings) {
  const name = settings.lists[role]?.[0];
  if (!name || name.includes("::") || /[[\]\n]/.test(name) || isReadOnlyAttribute(name)) return null;
  return name;
}

function hasRichParts(parts) {
  return Array.isArray(parts) && parts.some((part) => part.button || part.ref);
}

function addRefEntity(map, entity) {
  if (!entity || typeof entity !== "object") return;
  if (typeof entity.uid === "string" && entity.uid && typeof entity.string === "string" && !map.has(entity.uid)) {
    map.set(entity.uid, entity.string);
  }
  if (Array.isArray(entity.refs)) {
    for (const ref of entity.refs) addRefEntity(map, ref);
  }
}

function buildRefMap(source) {
  const map = new Map();
  if (!source || typeof source !== "object") return map;
  if (source.refs instanceof Map) {
    for (const [uid, str] of source.refs) if (typeof str === "string") map.set(uid, str);
  } else if (source.refs && typeof source.refs === "object" && !Array.isArray(source.refs)) {
    for (const [uid, str] of Object.entries(source.refs)) if (typeof str === "string") map.set(uid, str);
  }
  addRefEntity(map, source.center);
  addRefEntity(map, source.center?.parent);
  for (const sib of source.center?.siblings ?? []) addRefEntity(map, sib);
  walk(source.outline, (block) => addRefEntity(map, block));
  for (const harc of source.out ?? []) {
    addRefEntity(map, harc.source);
    for (const child of harc.source?.children ?? []) addRefEntity(map, child);
    for (const val of harc.values ?? []) addRefEntity(map, val);
  }
  for (const harc of source.in ?? []) {
    addRefEntity(map, harc.entity);
    addRefEntity(map, harc.source);
    for (const child of harc.source?.children ?? []) addRefEntity(map, child);
  }
  for (const mention of source.mentions ?? []) addRefEntity(map, mention);
  for (const peer of source.peers ?? []) {
    for (const row of peer?.incoming ?? []) addRefEntity(map, row?.entity);
    for (const row of peer?.outgoing ?? []) addRefEntity(map, row?.value);
  }
  return map;
}

// Title and optional chip/ref parts of a block string. A Plexus region takes the resolver's label when it gives a non-empty string.
function blockLabel(uid, string, max, resolveRegion, refs) {
  if (resolveRegion && regionOwner(string) !== null) {
    const label = resolveRegion(uid, string);
    if (label) {
      const text = label.length > max ? `${safeSlice(label, Math.max(1, max - 1)).trimEnd()}…` : label;
      return { text, parts: null };
    }
  }
  const drawn = drawingTitle(string, max);
  if (drawn !== null) return { text: drawn, parts: null };
  const raw = taskState(string) ? stripTaskMacro(string) : (string ?? "");
  const built = labelParts(raw, max, { refs, selfUid: uid });
  return {
    text: built.text,
    parts: hasRichParts(built.parts) ? built.parts : null,
  };
}

function labelOf(entity, resolveRegion, refs) {
  if (!entity) return { text: "", parts: null };
  if (typeof entity.title === "string" && entity.title) return { text: entity.title, parts: null };
  return blockLabel(entity.uid, entity.string, 90, resolveRegion, refs);
}

export function isDrawingLike(node) {
  const text = typeof node?.string === "string" ? node.string.trimStart() : "";
  return text.startsWith("{{[[excalidraw]]}}") || text.startsWith("{{excalidraw}}") || text.startsWith("{{[[plexus-region]]");
}

// "region" for a Plexus region macro, "drawing" for an Excalidraw macro, else null.
export function plexusKind(node) {
  if (!isDrawingLike(node)) return null;
  return node.string.trimStart().startsWith("{{[[plexus-region]]") ? "region" : "drawing";
}

// Whether a node opens through RoamPlexus.open, and whether the overlay closes first.
// Regions go full-screen even from the sidebar; drawings only leave the overlay for the main window.
export function plexusOpenPlan(api, target, sidebar) {
  if (!target || !api || !(api.apiVersion >= 2) || typeof api.open !== "function") return null;
  return { closeFirst: target === "region" || !sidebar };
}

// Open handlers for the overlay. Drawing and region blocks go through RoamPlexus.open when it is loaded;
// otherwise, or when open throws synchronously, the host path runs. A rejected open is logged only.
export function createPlexusOpener({ plexus, close, host, plexusKindOf, nodeKind }) {
  function viaPlexus(uid, sidebar) {
    const api = plexus();
    const plan = plexusOpenPlan(api, plexusKindOf(uid), sidebar);
    if (!plan) return null;
    if (plan.closeFirst) close();
    try {
      return Promise.resolve(api.open(uid, { sidebar })).catch((error) => console.error("[compass] open", error));
    } catch (error) {
      console.error("[compass] open", error);
      return null;
    }
  }

  function openSidebar(uid, kind = nodeKind(uid)) {
    const routed = viaPlexus(uid, true);
    if (routed) return routed;
    return host.openInSidebar(uid, kind).catch((error) => console.error("[compass] open", error));
  }

  function openMain(uid, kind = nodeKind(uid)) {
    const routed = viaPlexus(uid, false);
    if (routed) return routed;
    close();
    return host.openInMain(uid, kind).catch((error) => console.error("[compass] open", error));
  }

  return { openSidebar, openMain };
}

function kindOf(entity) {
  return typeof entity?.title === "string" && entity.title ? "page" : "block";
}

function isNode(entity) {
  return Boolean(entity?.uid) && (typeof entity.title === "string" || typeof entity.string === "string");
}

function labelsText(labels) {
  return (labels ?? []).map((label) => `${label.attribute}: ${label.text}`);
}

function walk(blocks, visit, depth = 0, parentUid = null) {
  for (const block of blocks ?? []) {
    if (!block?.uid) continue;
    visit(block, depth, parentUid);
    walk(block.children, visit, depth + 1, block.uid);
  }
}

function resolveTokens(tokens, refs) {
  const byTitle = new Map();
  const byUid = new Map();
  for (const ref of refs ?? []) {
    if (!ref?.uid) continue;
    byUid.set(ref.uid, ref);
    if (typeof ref.title === "string") byTitle.set(ref.title, ref);
  }
  const found = [];
  for (const token of tokens) {
    if (token.classTag) continue;
    const ref = token.type === "block" ? byUid.get(token.uid) : byTitle.get(token.title);
    if (ref && !found.includes(ref)) found.push(ref);
  }
  return found;
}

// Refs a reader would call links: not the attribute name, not a macro name, not a class tag.
export function linkRefs(block) {
  const attribute = parseAttribute(block?.string);
  const text = attribute ? attribute.tail : block?.string;
  return resolveTokens(scanRefs(text), block?.refs);
}

function outlineIndex(outline, resolveRegion, refs) {
  const index = new Map();
  const rows = [];
  walk(outline, (block, depth, parentUid) => {
    index.set(block.uid, { parentUid, depth });
    const built = blockLabel(block.uid, block.string, 72, resolveRegion, refs);
    const row = {
      uid: block.uid,
      text: built.text || " ",
      depth,
      parentUid,
      childCount: (block.children ?? []).filter((child) => child?.uid).length,
      plexus: plexusKind(block),
    };
    if (built.parts) row.parts = built.parts;
    rows.push(row);
  });
  return { index, rows };
}

function finiteTime(value) {
  return Number.isFinite(value) ? value : 0;
}

function aliasOf(entity, aliases) {
  const named = entity?.nameAlias;
  if (typeof named === "string" && named !== "") return named;
  const listed = aliases?.[entity?.uid];
  if (typeof listed === "string" && listed !== "") return listed;
  return "";
}

function compareTitle(a, b) {
  const at = a.title.toLowerCase();
  const bt = b.title.toLowerCase();
  if (at !== bt) return at < bt ? -1 : 1;
  return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
}

// connections keeps strength, then period order when present, then title, then uid. name uses the alias when it is set.
// A missing time is 0 and sorts after any positive time.
function compareNodes(a, b, sort, periodOrders = null) {
  if (sort === "name") {
    const an = (a.alias || a.title).toLowerCase();
    const bn = (b.alias || b.title).toLowerCase();
    if (an !== bn) return an < bn ? -1 : 1;
    return a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
  }
  if (sort === "edited" || sort === "created") {
    const key = sort === "edited" ? "editTime" : "createTime";
    const at = finiteTime(a[key]);
    const bt = finiteTime(b[key]);
    if ((at === 0) !== (bt === 0)) return at === 0 ? 1 : -1;
    if (at !== bt) return bt - at;
    return compareTitle(a, b);
  }
  if (a.strength !== b.strength) return b.strength - a.strength;
  if (periodOrders) {
    const ao = periodOrders.get(a.uid);
    const bo = periodOrders.get(b.uid);
    if (Number.isFinite(ao) && Number.isFinite(bo) && ao !== bo) return ao - bo;
  }
  return compareTitle(a, b);
}

function pickRole(evidence) {
  const top = Math.max(...evidence.map((item) => STRENGTH[item.kind] ?? 0));
  let strongest = evidence.filter((item) => (STRENGTH[item.kind] ?? 0) === top);
  if (strongest.some((item) => item.explicit)) strongest = strongest.filter((item) => item.explicit);
  const roles = [...new Set(strongest.map((item) => item.role))];
  // Two different claims about one neighbor (a mutual link, or typed edges both ways)
  // read as a lateral relationship.
  return { role: roles.length === 1 ? roles[0] : "friend", strength: top, strongest };
}

// Parents reached through a typed edge. The host pulls their other children as siblings.
export function typedParentUids(snapshot, rawSettings, limit = 6) {
  const settings = modelSettings(rawSettings);
  const uids = [];
  const push = (uid) => {
    if (uid && uid !== snapshot?.center?.uid && !uids.includes(uid) && uids.length < limit) uids.push(uid);
  };
  for (const harc of snapshot?.out ?? []) {
    if (roleOf(harc.attribute, settings)?.role !== "parent") continue;
    for (const value of harc.values ?? []) if (kindOf(value) === "page") push(value.uid);
  }
  for (const harc of snapshot?.in ?? []) {
    if (roleOf(harc.attribute, settings)?.role !== "child") continue;
    if (kindOf(harc.entity) === "page") push(harc.entity.uid);
  }
  return uids;
}

// Region label resolver for one neighborhood build: RoamPlexus.regionsOf is called at most once per owner drawing.
export function plexusRegionLabels(api) {
  if (typeof api?.regionsOf !== "function") return null;
  const owners = new Map();
  return (uid, string) => {
    const owner = regionOwner(string);
    if (!owner) return null;
    if (!owners.has(owner)) {
      let entries = [];
      try {
        const got = api.regionsOf(owner);
        if (Array.isArray(got)) entries = got;
      } catch (error) {
        console.warn("[compass] Plexus regionsOf failed", error);
      }
      owners.set(owner, entries);
    }
    const label = owners.get(owner).find((entry) => entry?.uid === uid)?.label;
    return typeof label === "string" && label.trim() ? label : null;
  };
}

// Wraps the optional Plexus label resolver: a throw or a non-string counts as no label.
function regionResolver(resolve) {
  return (uid, string) => {
    try {
      const label = resolve(uid, string);
      return typeof label === "string" && label.trim() ? label.trim() : null;
    } catch {
      return null;
    }
  };
}

function shapedExtra(raw, zone, role, style) {
  const uid = raw?.uid;
  if (typeof uid !== "string" || !uid) return null;
  const title = typeof raw.title === "string" && raw.title ? raw.title : uid;
  return {
    uid,
    kind: raw.kind || "page",
    title,
    string: typeof raw.string === "string" ? raw.string : "",
    alias: "",
    editTime: 0,
    createTime: 0,
    role,
    zone,
    strength: 2,
    style,
    evidence: [{ kind: style, role }],
    label: typeof raw.label === "string" ? raw.label : (style === "board" ? "On board" : ""),
    writable: null,
    via: null,
    task: null,
  };
}

function appendExtras(kept, raws, zone, role, style, cap, centerUid) {
  if (!Array.isArray(raws)) return [];
  const seen = new Set(kept.map((node) => node.uid));
  if (centerUid) seen.add(centerUid);
  const limit = Number.isFinite(cap) ? cap : raws.length;
  const moved = [];
  let added = 0;
  for (const raw of raws) {
    if (added >= limit) break;
    const node = shapedExtra(raw, zone, role, style);
    if (!node || node.uid === centerUid) continue;
    const existing = kept.find((item) => item.uid === node.uid);
    if (existing) {
      if (existing.zone !== zone) moved.push({ node: existing, from: existing.zone });
      existing.style = style;
      existing.zone = zone;
      existing.role = role;
      existing.label = node.label;
      existing.evidence = node.evidence;
      added += 1;
      continue;
    }
    if (seen.has(node.uid)) continue;
    seen.add(node.uid);
    kept.push(node);
    added += 1;
  }
  return moved;
}

export function buildNeighborhood(snapshot, rawSettings = {}, options = {}) {
  const settings = modelSettings(rawSettings);
  const source = snapshot ?? {};
  const center = source.center ?? {};
  const centerUid = center.uid ?? "";
  const expanded = options.expanded instanceof Set ? options.expanded : new Set();
  const entities = new Map();
  const evidence = new Map();
  const badges = [];
  const resolveRegion = typeof options.regionLabel === "function" ? regionResolver(options.regionLabel) : null;
  const refMap = buildRefMap(source);
  const outline = outlineIndex(source.outline, resolveRegion, refMap);

  function add(entity, item) {
    if (!isNode(entity) || entity.uid === centerUid) return;
    if (!entities.has(entity.uid)) entities.set(entity.uid, entity);
    else if (!entities.get(entity.uid).title && entity.title) entities.set(entity.uid, entity);
    const list = evidence.get(entity.uid) ?? [];
    list.push(item);
    evidence.set(entity.uid, list);
  }

  const typedSources = new Set();
  const typedValueBlocks = new Set();

  const pushBadge = (attribute, value, sourceUid) => {
    if (!settings.badges || badges.length >= BADGE_CAP) return;
    const customLabel = settings.wordLabels instanceof Map
      ? settings.wordLabels.get(String(attribute ?? "").trim().toLowerCase())
      : "";
    if (isNode(value)) {
      const built = labelOf(value, resolveRegion, refMap);
      const text = built.text || value.title || value.uid;
      const badge = { attribute, text };
      if (customLabel) badge.label = customLabel;
      if (built.parts) badge.parts = built.parts;
      badges.push(badge);
      return;
    }
    if (value?.text != null) {
      const rawBadge = String(value.text);
      const built = labelParts(rawBadge, 90, { refs: refMap, selfUid: sourceUid });
      const badge = { attribute, text: built.text || rawBadge };
      if (customLabel) badge.label = customLabel;
      if (hasRichParts(built.parts)) badge.parts = built.parts;
      badges.push(badge);
    }
  };

  for (const harc of source.out ?? []) {
    if (isNotRelation(harc.attribute, settings)) {
      if (harc.source?.uid) typedSources.add(harc.source.uid);
      if (harc.source && tailShape(parseAttribute(harc.source.string)?.tail).kind === "bare") {
        for (const child of harc.source.children ?? []) {
          if (!parseAttribute(child.string)) typedValueBlocks.add(child.uid);
        }
      }
      for (const value of harc.values ?? []) {
        pushBadge(harc.attribute, value, harc.source?.uid);
      }
      continue;
    }
    const mapping = roleOf(harc.attribute, settings);
    if (!mapping) continue;
    const readOnly = isReadOnlyAttribute(harc.attribute);
    if (harc.source?.uid) typedSources.add(harc.source.uid);
    if (harc.source && tailShape(parseAttribute(harc.source.string)?.tail).kind === "bare") {
      for (const child of harc.source.children ?? []) {
        if (!parseAttribute(child.string)) typedValueBlocks.add(child.uid);
      }
    }
    for (const value of harc.values ?? []) {
      if (!isNode(value)) {
        pushBadge(harc.attribute, value, harc.source?.uid);
        continue;
      }
      add(value, {
        kind: "typed",
        role: mapping.role,
        explicit: mapping.explicit,
        attribute: harc.attribute,
        caption: displayCaption(harc.attribute, "out", settings),
        labels: labelsText(harc.labels),
        sourceUid: harc.source?.uid ?? null,
        sourceString: harc.source?.string ?? null,
        direction: "out",
        harcUid: harc.uid,
        writable: Boolean(harc.source?.uid) && !readOnly,
      });
    }
  }

  const inboundSources = new Set();
  for (const harc of source.in ?? []) {
    for (const uid of [harc.source?.uid, ...(harc.valueSourceUids ?? [])]) if (uid) inboundSources.add(uid);
    const mapping = roleOf(harc.attribute, settings);
    if (!mapping) continue;
    add(harc.entity, {
      kind: "typed",
      role: inverseRole(mapping.role),
      explicit: mapping.explicit,
      attribute: harc.attribute,
      caption: displayCaption(harc.attribute, "in", settings),
      labels: labelsText(harc.labels),
      sourceUid: harc.source?.uid ?? null,
      sourceString: harc.source?.string ?? null,
      direction: "in",
      harcUid: harc.uid,
      writable: Boolean(harc.source?.uid) && !isReadOnlyAttribute(harc.attribute),
    });
  }

  if (center.kind === "block") {
    if (center.page?.uid) {
      add(center.page, { kind: "structural", role: "parent", note: "page", sourceUid: null });
    }
    if (center.parent?.uid && center.parent.uid !== center.page?.uid) {
      add(center.parent, { kind: "structural", role: "parent", note: "parent block", sourceUid: center.parent.uid });
    }
  } else {
    const namespace = source.namespace ?? {};
    if (namespace.parent) add(namespace.parent, { kind: "structural", role: "parent", note: "namespace", sourceUid: null });
    for (const page of namespace.children ?? []) {
      add(page, { kind: "structural", role: "child", note: "namespace", sourceUid: null });
    }
    const days = source.days;
    if (days && typeof days === "object") {
      const kind = days.kind
        ?? (Array.isArray(days.months)
          ? "year"
          : (Array.isArray(days.weeks) || (days.year && !days.week && !days.month && !("previous" in days) && !("previousWithContent" in days)))
            ? "month"
            : Array.isArray(days.days)
              ? "week"
              : "day");
      if (kind === "day") {
        if (settings.skipEmptyDays) {
          if ("previousWithContent" in days) {
            if (days.previousWithContent) {
              const target = days.previousWithContent;
              add(target, {
                kind: "structural",
                role: "previous",
                note: "nearest-prev-day",
                label: dayLabel(centerUid, target.date ?? target.uid),
                sourceUid: null,
              });
            }
          } else if (days.previous) {
            add(days.previous, { kind: "structural", role: "previous", note: "day", sourceUid: null });
          }
          if ("nextWithContent" in days) {
            if (days.nextWithContent) {
              const target = days.nextWithContent;
              add(target, {
                kind: "structural",
                role: "next",
                note: "nearest-next-day",
                label: dayLabel(centerUid, target.date ?? target.uid),
                sourceUid: null,
              });
            }
          } else if (days.next) {
            add(days.next, { kind: "structural", role: "next", note: "day", sourceUid: null });
          }
        } else {
          if (days.previous) add(days.previous, { kind: "structural", role: "previous", note: "day", sourceUid: null });
          if (days.next) add(days.next, { kind: "structural", role: "next", note: "day", sourceUid: null });
        }
        if (days.week) {
          add(days.week, { kind: "structural", role: "parent", note: "week-of-day", label: "Week", periodOrder: 0, sourceUid: null });
        }
        if (days.month) {
          add(days.month, { kind: "structural", role: "parent", note: "month-of-day", label: "Month", periodOrder: 1, sourceUid: null });
        }
        if (settings.onThisDay && days.yearAgo) {
          add(days.yearAgo, { kind: "structural", role: "friend", note: "year-ago", label: "A year ago", sourceUid: null });
        }
      } else if (kind === "week") {
        for (const [idx, page] of (days.days ?? []).entries()) {
          add(page, { kind: "structural", role: "child", note: "day-in-week", periodOrder: idx, sourceUid: null });
        }
      } else if (kind === "month") {
        if (days.year) {
          add(days.year, { kind: "structural", role: "parent", note: "year-of-month", label: "Year", sourceUid: null });
        }
        for (const [idx, page] of (days.weeks ?? []).entries()) {
          add(page, { kind: "structural", role: "child", note: "week-in-month", periodOrder: idx, sourceUid: null });
        }
        for (const [idx, page] of (days.days ?? []).entries()) {
          add(page, { kind: "structural", role: "child", note: "day-in-month", periodOrder: 1000 + idx, sourceUid: null });
        }
      } else if (kind === "year") {
        for (const [idx, page] of (days.months ?? []).entries()) {
          add(page, { kind: "structural", role: "child", note: "month-in-year", periodOrder: idx, sourceUid: null });
        }
      }
    }
  }

  const mentionBlocks = [];
  const linkRole = settings.linksSide === "friends" ? "friend" : "child";
  if (settings.links) {
    walk(source.outline, (block) => {
      if (typedValueBlocks.has(block.uid)) return;
      const attribute = parseAttribute(block.string);
      if (attribute && typedSources.has(block.uid) && tailShape(attribute.tail).kind === "refs") return;
      for (const ref of linkRefs(block)) {
        add(ref, { kind: "link", role: linkRole, sourceUid: block.uid });
      }
    });
    for (const link of source.links ?? []) {
      const target = link?.target ?? link;
      if (target) add(target, { kind: "link", role: linkRole, sourceUid: link?.sourceUid ?? null });
    }
  }
  if (settings.mentions) {
    for (const mention of source.mentions ?? []) {
      if (!mention?.uid || inboundSources.has(mention.uid) || outline.index.has(mention.uid)) continue;
      if (mention.uid === centerUid || !mention.page?.uid || mention.page.uid === centerUid) continue;
      add(mention.page, { kind: "mention", role: "parent", sourceUid: mention.uid });
      mentionBlocks.push(mention);
    }
  }

  const emptyCounts = options.emptyCounts && typeof options.emptyCounts === "object"
    ? options.emptyCounts
    : (source.childCounts && typeof source.childCounts === "object" ? source.childCounts : null);
  const isExcluded = (entity, kind, task) => {
    const drawing = kind === "block" && isDrawingLike(entity);
    if (drawing && !settings.drawings) return true;
    if (!drawing && kind === "block" && !settings.blocks) return true;
    if (!settings.doneTasks && task === "done") return true;
    if (!settings.emptyPages && kind === "page") {
      if (emptyCounts && Object.prototype.hasOwnProperty.call(emptyCounts, entity.uid)) {
        if (emptyCounts[entity.uid] === 0) return true;
      } else if (Number.isFinite(entity?.childCount) && entity.childCount === 0) {
        return true;
      }
    }
    return false;
  };

  const nodes = [];
  const periodOrders = new Map();
  for (const [uid, items] of evidence) {
    const entity = entities.get(uid);
    const kind = kindOf(entity);
    const task = kind === "block" ? taskState(entity?.string) : null;
    if (isExcluded(entity, kind, task)) continue;
    const picked = pickRole(items);
    const typed = picked.strongest.filter((item) => item.kind === "typed");
    const built = labelOf(entity, resolveRegion, refMap);
    const label = typed.length > 0
      ? [...new Set(typed.map((item) => [item.caption ?? item.attribute, ...item.labels].join(" · ")))].join(" | ")
      : [...new Set(picked.strongest.map((item) => item.label).filter(Boolean))].join(" | ");
    for (const item of picked.strongest) {
      if (Number.isFinite(item.periodOrder)) {
        const prev = periodOrders.get(uid);
        if (prev == null || item.periodOrder < prev) periodOrders.set(uid, item.periodOrder);
      }
    }
    const node = {
      uid,
      kind,
      title: built.text || uid,
      string: typeof entity?.string === "string" ? entity.string : "",
      alias: aliasOf(entity, source.aliases),
      editTime: finiteTime(entity?.editTime),
      createTime: finiteTime(entity?.createTime),
      role: picked.role,
      zone: ZONE_OF[picked.role],
      strength: picked.strength,
      style: picked.strongest[0].kind,
      evidence: items,
      label,
      writable: typed.length === 1 && typed[0].writable ? typed[0] : null,
      via: null,
      task,
    };
    if (built.parts) node.parts = built.parts;
    nodes.push(node);
  }

  const placed = new Set(nodes.map((node) => node.uid));
  if (settings.siblings) {
    const north = new Set(nodes.filter((node) => node.zone === "north").map((node) => node.uid));
    const siblings = new Map();
    const addSibling = (entity, via, item) => {
      if (!isNode(entity) || entity.uid === centerUid || placed.has(entity.uid) || !north.has(via)) return;
      const kind = kindOf(entity);
      const task = kind === "block" ? taskState(entity?.string) : null;
      if (isExcluded(entity, kind, task)) return;
      const existing = siblings.get(entity.uid);
      if (existing) {
        existing.evidence.push(item);
        return;
      }
      const built = labelOf(entity, resolveRegion, refMap);
      const sibling = {
        uid: entity.uid,
        kind,
        title: built.text || entity.uid,
        string: typeof entity.string === "string" ? entity.string : "",
        alias: aliasOf(entity, source.aliases),
        editTime: finiteTime(entity?.editTime),
        createTime: finiteTime(entity?.createTime),
        role: "sibling",
        zone: "siblings",
        strength: 0,
        style: "sibling",
        evidence: [item],
        label: "",
        writable: null,
        via,
        task,
      };
      if (built.parts) sibling.parts = built.parts;
      siblings.set(entity.uid, sibling);
    };
    for (const peer of source.peers ?? []) {
      for (const item of peer.incoming ?? []) {
        if (roleOf(item.attribute, settings)?.role !== "parent") continue;
        addSibling(item.entity, peer.parentUid, { kind: "sibling", role: "sibling", attribute: item.attribute, sourceUid: null });
      }
      for (const item of peer.outgoing ?? []) {
        if (roleOf(item.attribute, settings)?.role !== "child") continue;
        addSibling(item.value, peer.parentUid, { kind: "sibling", role: "sibling", attribute: item.attribute, sourceUid: null });
      }
    }
    if (center.kind === "block") {
      const via = center.parent?.uid ?? center.page?.uid;
      for (const block of center.siblings ?? []) {
        addSibling(block, via, { kind: "sibling", role: "sibling", note: "sibling block", sourceUid: block.uid });
      }
    } else {
      for (const page of source.namespace?.siblings ?? []) {
        addSibling(page, source.namespace?.parent?.uid, { kind: "sibling", role: "sibling", note: "namespace", sourceUid: null });
      }
    }
    for (const mention of mentionBlocks) {
      for (const ref of linkRefs(mention)) {
        if (ref.uid === mention.page.uid) continue;
        addSibling(ref, mention.page.uid, { kind: "sibling", role: "sibling", note: "mentioned together", sourceUid: mention.uid });
      }
    }
    nodes.push(...siblings.values());
  }

  // Hide here: a neighbor on the center's hidden list is not built at all, so no side, count,
  // "Show all", category or map further on can show it.
  const hiddenHere = options.hidden instanceof Set ? options.hidden : new Set(options.hidden ?? []);
  if (hiddenHere.size) {
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      if (hiddenHere.has(nodes[index].uid)) nodes.splice(index, 1);
    }
  }

  const overflow = {};
  const kept = [];
  const allByZone = {};
  for (const zone of ZONES) {
    const members = nodes
      .filter((node) => node.zone === zone)
      .sort((a, b) => compareNodes(a, b, settings.sort, periodOrders));
    allByZone[zone] = members;
    const limit = expanded.has(zone) ? Math.max(settings.maxPerZone, members.length) : settings.maxPerZone;
    kept.push(...members.slice(0, limit));
    if (members.length > settings.maxPerZone) {
      overflow[zone] = { shown: Math.min(limit, members.length), total: members.length };
    }
  }
  if (settings.boards) {
    const beforeKept = new Set(kept.map((node) => node.uid));
    const moved = [
      ...appendExtras(kept, options.boards, "west", "friend", "board", settings.maxPerZone, centerUid),
      ...appendExtras(kept, options.cards, "south", "child", "card", settings.maxPerZone, centerUid),
    ];
    for (const { node, from } of moved) {
      const old = allByZone[from];
      const at = old ? old.indexOf(node) : -1;
      if (at >= 0) old.splice(at, 1);
      const bucket = allByZone[node.zone];
      if (bucket && !bucket.includes(node)) bucket.push(node);
    }
    if (hiddenHere.size) {
      for (let index = kept.length - 1; index >= 0; index -= 1) {
        if (hiddenHere.has(kept[index].uid)) kept.splice(index, 1);
      }
    }
    for (const node of kept) {
      if (beforeKept.has(node.uid)) continue;
      const bucket = allByZone[node.zone];
      if (bucket && !bucket.some((item) => item.uid === node.uid)) bucket.push(node);
    }
  }
  const keptUids = new Set(kept.map((node) => node.uid));
  for (const node of kept) if (node.via && !keptUids.has(node.via)) node.via = null;

  const centerBuilt = center.kind === "block"
    ? blockLabel(centerUid, center.string, 120, resolveRegion, refMap)
    : { text: center.title || "", parts: null };
  const centerOut = {
    uid: centerUid,
    kind: center.kind === "block" ? "block" : "page",
    title: centerBuilt.text || centerUid,
    badges,
    plexus: center.kind === "block" ? plexusKind(center) : null,
    task: center.kind === "block" ? taskState(center.string) : null,
  };
  if (centerBuilt.parts) centerOut.parts = centerBuilt.parts;

  return {
    center: centerOut,
    nodes: kept,
    allByZone,
    overflow,
    outline: outline.rows,
    outlineIndex: outline.index,
    settings,
  };
}

const DRAWING_LINK_CAP = 50;

// Overlay strokes. Not neighborhood nodes: maxPerZone is 12 and would drop them.
export function drawingLinkEdges(rows) {
  if (!Array.isArray(rows)) return [];
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const uid = typeof row?.uid === "string" ? row.uid : "";
    if (!uid.trim() || seen.has(uid)) continue;
    seen.add(uid);
    const text = typeof row.text === "string" ? row.text : "";
    out.push({ uid, text });
    if (out.length >= DRAWING_LINK_CAP) break;
  }
  return out;
}

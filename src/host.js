import { deriveBlockAssertion, deriveEntityAssertions, isProxyAttribute, resolveEntity, singleRefTarget } from "./model/attrs.js";
import { CROSS_PULL, linkableTitle, planAttributeWrite } from "./model/batch7.js";
import { neighborCountsFromPull } from "./model/busy.js";
import { nearestWithContent, parseDayUid, shiftDayUid, yearAgoUid } from "./model/calendar.js";
import { isReadOnlyAttribute, typedParentUids } from "./model/neighborhood.js";
import { daysOfPeriod, monthsOfYear, parsePeriodTitle, periodsOfDay, weeksOfMonth } from "./model/periodic.js";
import { planMove } from "./model/rewrite.js";
import { drawingTitle, parseAttribute, plainText, removeToken, scanRefs, tailShape, tokenMatches } from "./model/text.js";

// Harc labels: attributes nested under a relation block (Role:: Lead under Owner::).
const LABELS = "{:harc/_e [{:harc/a [:node/title :edit/time :create/time]} {:harc/v [:block/uid :node/title :edit/time :create/time :block/string :harc/v-string]}]}";
const REFS_LEAF_PULL = "{:block/refs [:block/uid :block/string]}";
export const REFS_TEXT_PULL = `{:block/refs [:block/uid :block/string ${REFS_LEAF_PULL}]}`;
export const SOURCE = `[:block/uid :block/string :block/order ${REFS_TEXT_PULL} {:block/_children [:block/uid]} {:block/children [:block/uid :block/string :block/order ${REFS_TEXT_PULL}]}]`;

export const CENTER_PULL = `[:block/uid :node/title :edit/time :create/time :block/string :block/order
 {:block/refs [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL}]}
 {:block/page [:block/uid :node/title :edit/time :create/time]}
 {:block/_children [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL} {:block/children [:block/uid :block/string :block/order ${REFS_TEXT_PULL}]}]}
 {:harc/_e [:block/uid
   {:harc/a [:node/title :edit/time :create/time]}
   {:harc/v [:block/uid :node/title :edit/time :create/time :block/string :harc/v-string ${REFS_TEXT_PULL}]}
   {:harc/a-source ${SOURCE}}
   ${LABELS}]}
 {:harc/_v [:block/uid
   {:harc/e [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL}]}
   {:harc/a [:node/title :edit/time :create/time]}
   {:harc/a-source ${SOURCE}}
   {:harc/v-source [:block/uid]}
   ${LABELS}]}
 {:block/_refs [:block/uid :block/string
   {:block/page [:block/uid :node/title :edit/time :create/time]}
   {:block/refs [:block/uid :node/title :edit/time :create/time :block/string ${REFS_LEAF_PULL}]}]}]`;

export const OUTLINE_PULL = `[:block/uid :block/string :block/order :edit/time :create/time {:block/refs [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL}]} {(:block/children :limit nil) ...}]`;

export const PEER_PULL = `[:block/uid
 {:harc/_v [{:harc/a [:node/title]} {:harc/a-source [:block/uid]} {:harc/e [:block/uid :node/title :block/string ${REFS_TEXT_PULL}]}]}
 {:harc/_e [{:harc/a [:node/title]} {:harc/a-source [:block/uid]} {:harc/v [:block/uid :node/title :block/string ${REFS_TEXT_PULL}]}]}]`;

const WATCHES = [
  "[:block/string :node/title {:block/_children [:block/uid :block/string]} {:block/_refs [:block/uid :block/string {:block/children [:block/uid :block/string]} {:block/_children [:block/uid :block/string]}]} {:harc/_e [:block/uid]} {:harc/_v [:block/uid]}]",
  "[:block/uid :block/string {:block/children ...}]",
];
// Roam re-reads a watch's pull when the graph changes. On a hub page the children and parent of
// every backlink make that pull several times heavier, so past this many backlinks the watch
// keeps to the backlinks themselves and nested edits show on the next navigation.
export const WATCH_DETAIL_BACKLINK_CAP = 200;
export const BACKLINK_PULL_CAP = 1000;
export const BACKLINK_COUNT_QUERY = "[:find (count ?b) . :in $ ?uid :where [?p :block/uid ?uid] [?b :block/refs ?p]]";
export const NEIGHBOR_COUNTS_PULL = `[:block/uid :node/title :block/string
 {:block/page [:block/uid]}
 {:block/_children [:block/uid :block/string]}
 {:block/children [:block/uid :block/string :block/order {:block/refs [:block/uid :node/title :block/string]} {:block/children [:block/uid :block/string :block/order {:block/refs [:block/uid :node/title :block/string]}]}]}
 {:harc/_e [{:harc/a [:node/title]} {:harc/v [:block/uid :node/title :block/string]} {:harc/a-source [:block/uid]}]}
 {:harc/_v [{:harc/a [:node/title]} {:harc/e [:block/uid :node/title :block/string]} {:harc/a-source [:block/uid]}]}
 {:block/_refs [:block/uid :block/string {:block/page [:block/uid]} {:block/_children [:block/uid :block/string :node/title {:block/refs [:block/uid :node/title :block/string]} {:block/_children [:block/uid :block/string :node/title {:block/refs [:block/uid :node/title :block/string]}]}]}]}]`;
const WATCH_CENTER_LIGHT = "[:block/string :node/title {:block/_children [:block/uid :block/string]} {:block/_refs [:block/uid :block/string]} {:harc/_e [:block/uid]} {:harc/_v [:block/uid]}]";

const PROXY_ATTRS_QUERY = "[:find ?title :where [?p :attr/proxy true] [?p :node/title ?title]]";
const BACKLINKS_PULL = "[:block/uid :node/title :block/string {:block/_refs [:block/uid :block/string]}]";
const REF_CANDIDATE_PULL = "[:block/uid {:block/_children [:block/uid :block/string]} {(:block/children :limit nil) [:block/uid :block/string]}]";
// Keeps the single-reference holders that have a direct child shaped like an attribute (a
// `roam/meta::` container counts); only those need their whole subtree read.
function attributeHolderUids(candMap, uids) {
  return uids.filter((uid) => asList(candMap.get(uid)?.[":block/children"]).some(
    (child) => typeof child?.[":block/string"] === "string" && parseAttribute(child[":block/string"]),
  ));
}

const PARENT_UID_PULL = "[:block/uid {:block/_children [:block/uid]}]";
const ATTR_PARENT_LIGHT_PULL = `[:block/uid :node/title :block/string :block/order :edit/time :create/time ${REFS_TEXT_PULL} {:block/_children [:block/uid]}]`;
const ATTR_PARENT_PULL = `[:block/uid :node/title :block/string :block/order :edit/time :create/time {:block/refs [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL}]} {:block/_children [:block/uid]}]`;
const INCOMING_REFS_PULL = `{:block/refs [:block/uid :node/title :block/string ${REFS_LEAF_PULL}]}`;
export const INCOMING_ATTR_PULL = `[:block/uid :block/string :block/order ${INCOMING_REFS_PULL} {:block/_children [:block/uid]} {(:block/children :limit nil) [:block/uid :block/string :block/order ${INCOMING_REFS_PULL} {(:block/children :limit 1) [:block/uid]}]}]`;
const PAGE_ATTR_REFS_PULL = "{:block/refs [:block/uid :node/title :block/string {:block/refs [:block/uid :block/string]}]}";
const DERIVED_CAP = 500;
const MAX_PROXY_DEPTH = 16;

const TITLES_QUERY = "[:find ?uid ?title :where [?page :node/title ?title] [?page :block/uid ?uid]]";
export const DRAWING_REF_PULL = "[:block/uid {:block/_refs [:block/uid :block/string :edit/time]}]";
export const EXCALIDRAW_FALLBACK_PULL = "[{(:block/_refs :limit nil) [:block/uid :block/string :edit/time {:block/refs [:block/uid]}]}]";
const PULL_DEFAULT_LIMIT = 1000;
export const PREFIX_QUERY = `[:find ?page ?title
 :in $ ?prefix
 :where
  [?page :node/title ?title]
  [(clojure.string/starts-with? ?title ?prefix)]]`;
export const ALIAS_PULL = "[:block/uid {:block/children [:block/string :block/order]}]";
export const CHILD_PRESENCE_PULL = "[:block/uid {(:block/children :limit 1) [:block/uid]}]";
export const DAY_STATE_PULL = "[:block/uid {(:block/children :limit 1) [:block/uid]} {(:block/_refs :limit 1) [:block/uid]}]";
const PAGE_META_PULL = "[:block/uid :node/title :edit/time :create/time]";
const NEAREST_WINDOW_DAYS = 31;
const NEAREST_MAX_WINDOWS = 12;
export const DRAWING_ON_PAGE_PULL = "[{:block/children [:block/uid :block/string :block/order]}]";
export const ATTR_BLOCK_PULL = `[:block/uid :node/title :block/string {:harc/_e [{:harc/a [:node/title]} {:harc/a-source [:block/uid :block/string :block/order {:block/_children [:block/uid]} {:block/children [:block/uid :block/string :block/order]}]}]} {:block/_refs [:block/uid :block/string]} {:block/children [:block/uid :block/string :block/order ${PAGE_ATTR_REFS_PULL} {:block/children [:block/uid :block/string :block/order ${PAGE_ATTR_REFS_PULL}]}]}]`;
const SOURCE_BLOCK_PULL = "[:block/uid :block/string :block/order {:block/_children [:block/uid]} {:block/children [:block/uid :block/string :block/order {:block/children [:block/uid]}]}]";
const RECENT_PAGES_QUERY = "[:find ?uid ?title ?edit ?create :where [?e :node/title ?title] [?e :block/uid ?uid] [?e :edit/time ?edit] [?e :create/time ?create]]";
const RECENT_DRAWINGS_QUERY = `[:find ?uid ?edit :where [?b :block/uid ?uid] [?b :block/string ?s] [(clojure.string/includes? ?s "excalidraw")] [?b :edit/time ?edit]]`;
export const ENTITY_PULL = `[:block/uid :node/title :block/string ${REFS_TEXT_PULL}]`;
const GUARD_PULL = "[:block/uid :block/string]";
const CHILD_GUARD_PULL = "[:block/uid :block/string {(:block/children :limit 1) [:block/uid]}]";
export const PAGE_ATTRIBUTES_PULL = `[:block/uid :node/title :block/string {:harc/_e [{:harc/a [:node/title]} {:harc/a-source [:block/uid ${REFS_TEXT_PULL}]} {:harc/v [:block/uid :node/title :block/string :harc/v-string ${REFS_TEXT_PULL}]}]} {:block/_refs [:block/uid :block/string]} {:block/children [:block/uid :block/string :block/order ${PAGE_ATTR_REFS_PULL} {:block/children [:block/uid :block/string :block/order ${PAGE_ATTR_REFS_PULL}]}]}]`;
const PAGE_ATTRIBUTES_CAP = 200;
const BLOCK_STRINGS_PULL = "[:block/uid :block/string]";
const BLOCK_STRINGS_CAP = 50;
const BLOCK_INFO_PULL = "[:block/uid :node/title :block/string {:block/page [:block/uid :node/title]}]";
const PAGE_META_CHILDREN_PULL = "[:block/uid {:block/children [:block/uid :block/string :block/order]}]";
const VISIBLE_RELATIONS_PULL = `[:block/uid :node/title :block/string {:harc/_e [{:harc/a [:node/title]} {:harc/a-source [:block/uid]} {:harc/v [:block/uid :node/title]}]} {:block/children [:block/uid :block/string :block/order {:block/refs [:block/uid :node/title]} {:block/children [:block/uid :block/string :block/order {:block/refs [:block/uid :node/title]}]}]}]`;
const VISIBLE_RELATIONS_CAP = 320;
export const ATTRIBUTE_USAGE_QUERY = `[:find ?title (count ?b)
 :where [?b :block/refs ?p]
        [?p :node/title ?title]
        [?b :block/string ?s]
        [(str ?title "::") ?prefix]
        [(clojure.string/starts-with? ?s ?prefix)]]`;
export const TYPE_BLOCKS_QUERY = `[:find ?b
 :in $ ?attr
 :where [?p :node/title ?attr]
        [?b :block/refs ?p]]`;
const TYPE_ROW_PULL = "[:block/uid :block/string]";
const TYPE_ROW_CHUNK = 500;
const TYPE_CHILDREN_PULL = "[:block/uid {:block/children [:block/string :block/order]}]";
const FORBIDDEN_WRITE_TOKENS = [":harc/", ":entity/attrs", ":attr/proxy"];

const MENTION_CAP = 500;
const NAMESPACE_CAP = 200;
const DAILY_UID = /^(\d{2})-(\d{2})-(\d{4})$/;

function roamApi() {
  const host = globalThis.window ?? globalThis;
  return host.roamAlphaAPI ?? globalThis.roamAlphaAPI ?? null;
}

function asList(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

export function entityString(uid) {
  return `[:block/uid "${String(uid).replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"]`;
}

function byOrder(a, b) {
  return (a.order ?? 0) - (b.order ?? 0) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

export function topicRefUid(entity) {
  if (typeof entity === "string") return entity || null;
  const uid = entity?.uid;
  if (typeof uid !== "string" || !uid) return null;
  if (entity.title === "excalidraw") return null;
  return uid;
}

function withTimes(entity, node) {
  if (Number.isFinite(node[":edit/time"])) entity.editTime = node[":edit/time"];
  if (Number.isFinite(node[":create/time"])) entity.createTime = node[":create/time"];
  return entity;
}

export function entityOf(node) {
  const uid = node?.[":block/uid"];
  if (typeof uid !== "string" || !uid) return null;
  if (typeof node[":node/title"] === "string") return withTimes({ uid, title: node[":node/title"] }, node);
  if (typeof node[":block/string"] === "string") {
    const entity = { uid, string: node[":block/string"] };
    if (Number.isFinite(node[":block/order"])) entity.order = node[":block/order"];
    if (node[":block/refs"] != null) {
      const refs = asList(node[":block/refs"]).map(entityOf).filter(Boolean);
      if (refs.length) entity.refs = refs;
    }
    return withTimes(entity, node);
  }
  if (node[":harc/v-string"] != null) return { uid, text: String(node[":harc/v-string"]) };
  return { uid };
}

// Only a Name:: attribute. A bare block ref plain-texts to "(( ))" and is not an alias.
export function aliasFromBlock(string) {
  const parsed = parseAttribute(string);
  if (!parsed || parsed.name.toLowerCase() !== "name") return "";
  const text = plainText(parsed.tail, 80);
  if (!text || text === "(( ))") return "";
  return text;
}

function displayText(node) {
  if (node?.[":harc/v-string"] != null) return String(node[":harc/v-string"]);
  if (typeof node?.[":node/title"] === "string") return node[":node/title"];
  if (typeof node?.[":block/string"] === "string") return node[":block/string"];
  return "";
}

export function labelsOf(harc) {
  const labels = [];
  for (const nested of asList(harc?.[":harc/_e"])) {
    const attribute = asList(nested?.[":harc/a"])[0]?.[":node/title"];
    if (typeof attribute !== "string" || !attribute.trim()) continue;
    const text = asList(nested[":harc/v"]).map(displayText).filter(Boolean).join(", ");
    labels.push({ attribute: attribute.trim(), text });
  }
  return labels;
}

export function sourceOf(node) {
  const uid = node?.[":block/uid"];
  if (typeof uid !== "string" || !uid || typeof node[":block/string"] !== "string") return null;
  const parentUid = asList(node[":block/_children"])[0]?.[":block/uid"];
  const out = {
    uid,
    string: node[":block/string"],
    order: Number.isFinite(node[":block/order"]) ? node[":block/order"] : null,
    parentUid: typeof parentUid === "string" ? parentUid : null,
    children: asList(node[":block/children"])
      .map((child) => entityOf(child))
      .filter((child) => child?.string != null)
      .sort(byOrder),
  };
  if (node[":block/refs"] != null) {
    const refs = asList(node[":block/refs"]).map(entityOf).filter(Boolean);
    if (refs.length) out.refs = refs;
  }
  return out;
}

function attributeOf(harc) {
  const title = asList(harc?.[":harc/a"])[0]?.[":node/title"];
  return typeof title === "string" && title.trim() ? title.trim() : null;
}

export function normalizeOut(list) {
  const harcs = [];
  for (const harc of asList(list)) {
    const attribute = attributeOf(harc);
    if (!attribute) continue;
    harcs.push({
      uid: harc[":block/uid"] ?? null,
      attribute,
      source: sourceOf(asList(harc[":harc/a-source"])[0]),
      values: asList(harc[":harc/v"]).map(entityOf).filter(Boolean),
      labels: labelsOf(harc),
    });
  }
  return harcs;
}

export function normalizeIn(list) {
  const harcs = [];
  for (const harc of asList(list)) {
    const attribute = attributeOf(harc);
    const entity = entityOf(asList(harc?.[":harc/e"])[0]);
    if (!attribute || !entity) continue;
    harcs.push({
      uid: harc[":block/uid"] ?? null,
      attribute,
      entity,
      source: sourceOf(asList(harc[":harc/a-source"])[0]),
      valueSourceUids: asList(harc[":harc/v-source"]).map((item) => item?.[":block/uid"]).filter(Boolean),
      labels: labelsOf(harc),
    });
  }
  return harcs;
}

export function normalizeMentions(list, cap = MENTION_CAP) {
  const mentions = [];
  for (const block of asList(list)) {
    const uid = block?.[":block/uid"];
    const page = entityOf(block?.[":block/page"]);
    if (typeof uid !== "string" || typeof block[":block/string"] !== "string" || !page?.title) continue;
    mentions.push({
      uid,
      string: block[":block/string"],
      page,
      refs: asList(block[":block/refs"]).map(entityOf).filter(Boolean),
    });
  }
  mentions.sort((a, b) => (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0));
  return mentions.slice(0, cap);
}

export function normalizeOutline(root) {
  const blocks = (node) => asList(node?.[":block/children"])
    .map((child) => {
      const entity = entityOf(child);
      if (!entity || entity.string == null) return null;
      return {
        uid: entity.uid,
        string: entity.string,
        order: entity.order ?? 0,
        refs: asList(child[":block/refs"]).map(entityOf).filter(Boolean),
        children: blocks(child),
      };
    })
    .filter(Boolean)
    .sort(byOrder);
  return blocks(root);
}

export function normalizeCenter(pulled, uid) {
  const title = pulled?.[":node/title"];
  if (typeof title === "string") return { uid, kind: "page", title };
  const parentNode = asList(pulled?.[":block/_children"])[0];
  const parent = entityOf(parentNode);
  return {
    uid,
    kind: "block",
    string: typeof pulled?.[":block/string"] === "string" ? pulled[":block/string"] : "",
    page: entityOf(pulled?.[":block/page"]),
    parent,
    siblings: asList(parentNode?.[":block/children"])
      .map(entityOf)
      .filter((item) => item?.string != null && item.uid !== uid)
      .sort(byOrder),
    refs: asList(pulled?.[":block/refs"]).map(entityOf).filter(Boolean),
  };
}

export function normalizePeer(parentUid, pulled) {
  return {
    parentUid,
    incoming: asList(pulled?.[":harc/_v"]).flatMap((harc) => {
      const attribute = attributeOf(harc);
      const entity = entityOf(asList(harc?.[":harc/e"])[0]);
      return attribute && entity ? [{ attribute, entity }] : [];
    }),
    outgoing: asList(pulled?.[":harc/_e"]).flatMap((harc) => {
      const attribute = attributeOf(harc);
      if (!attribute) return [];
      return asList(harc[":harc/v"]).map(entityOf).filter(Boolean).map((value) => ({ attribute, value }));
    }),
  };
}

function pad(number) {
  return String(number).padStart(2, "0");
}

// The open page or block, or null. Never today's daily note.
export async function mainUid() {
  try {
    const uid = await roamApi()?.ui?.mainWindow?.getOpenPageOrBlockUid?.();
    return typeof uid === "string" && uid ? uid : null;
  } catch (error) {
    console.error("[compass] main uid", error);
    return null;
  }
}

// Page or block route only. A graph prefix is ignored. Block wins when both are present.
export function uidFromHash(hash) {
  if (typeof hash !== "string" || !hash) return null;
  const read = (kind) => {
    const match = new RegExp(`/${kind}/([^/?#]+)`).exec(hash);
    if (!match?.[1]) return null;
    try {
      return decodeURIComponent(match[1]) || null;
    } catch {
      return match[1];
    }
  };
  return read("block") ?? read("page");
}

export function adjacentDayUids(uid) {
  const match = DAILY_UID.exec(String(uid ?? ""));
  if (!match) return null;
  const date = new Date(Number(match[3]), Number(match[1]) - 1, Number(match[2]));
  if (Number.isNaN(date.getTime())) return null;
  const shift = (days) => {
    const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
    return `${pad(next.getMonth() + 1)}-${pad(next.getDate())}-${next.getFullYear()}`;
  };
  return { previous: shift(-1), next: shift(1) };
}

function pull(data, pattern, uid) {
  try {
    return data.pull(pattern, entityString(uid)) ?? null;
  } catch (error) {
    console.error("[compass] pull failed", error);
    return null;
  }
}

export function prefixPages(data, prefix) {
  if (!data?.q || !prefix) return [];
  let rows = [];
  try {
    rows = data.q(PREFIX_QUERY, prefix) ?? [];
  } catch (error) {
    console.error("[compass] namespace query failed", error);
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const candidates = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [eid, title] = row;
    if (typeof eid !== "number" || !Number.isFinite(eid) || typeof title !== "string") continue;
    const rest = title.slice(prefix.length);
    if (!rest || rest.includes("/")) continue;
    candidates.push({ eid, title });
  }
  if (!candidates.length) return [];
  candidates.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  const capped = candidates.slice(0, NAMESPACE_CAP);
  let pulled = [];
  if (typeof data.pull_many === "function") {
    try {
      pulled = data.pull_many(PAGE_META_PULL, capped.map((item) => item.eid)) ?? [];
    } catch (error) {
      console.error("[compass] namespace pull_many failed", error);
      return [];
    }
  } else if (typeof data.pull === "function") {
    try {
      pulled = capped.map((item) => data.pull(PAGE_META_PULL, item.eid) ?? null);
    } catch (error) {
      console.error("[compass] namespace pull failed", error);
      return [];
    }
  } else {
    return [];
  }
  const pages = [];
  for (const raw of pulled) {
    const page = entityOf(raw);
    if (!page?.uid || typeof page.title !== "string") continue;
    pages.push(page);
  }
  pages.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  return pages;
}

function pageByTitle(data, title) {
  try {
    const found = data.pull("[:block/uid :node/title :edit/time :create/time]", `[:node/title "${title.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"]`);
    return entityOf(found);
  } catch (error) {
    console.error("[compass] page lookup", error);
    return null;
  }
}

function namespaceOf(data, center) {
  const title = center.title ?? "";
  const mark = title.lastIndexOf("/");
  const prefix = mark > 0 ? title.slice(0, mark) : "";
  const parent = prefix ? pageByTitle(data, prefix) : null;
  return {
    parent: parent?.title ? parent : null,
    children: prefixPages(data, `${title}/`),
    siblings: parent?.title ? prefixPages(data, `${prefix}/`).filter((page) => page.uid !== center.uid) : [],
  };
}

// Returns capped presence marks (0 or 1), not true child counts.
function queryChildCounts(api, uids) {
  const clean = [];
  const seen = new Set();
  for (const uid of uids ?? []) {
    if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
    seen.add(uid);
    clean.push(uid);
  }
  if (!clean.length) return {};
  const counts = Object.fromEntries(clean.map((uid) => [uid, 0]));
  if (typeof api?.pull_many === "function") {
    try {
      const results = api.pull_many(CHILD_PRESENCE_PULL, clean.map((uid) => [":block/uid", uid])) ?? [];
      for (let i = 0; i < clean.length; i += 1) {
        counts[clean[i]] = asList(results[i]?.[":block/children"]).length > 0 ? 1 : 0;
      }
      return counts;
    } catch (error) {
      console.error("[compass] child counts", error);
      return {};
    }
  }
  if (typeof api?.pull !== "function") return {};
  try {
    for (const uid of clean) {
      const raw = api.pull(CHILD_PRESENCE_PULL, entityString(uid));
      counts[uid] = asList(raw?.[":block/children"]).length > 0 ? 1 : 0;
    }
    return counts;
  } catch (error) {
    console.error("[compass] child counts", error);
    return {};
  }
}

function pullPagesByUid(api, uids) {
  const clean = [];
  const seen = new Set();
  for (const uid of uids ?? []) {
    if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
    seen.add(uid);
    clean.push(uid);
  }
  const map = new Map();
  if (!clean.length) return map;
  const rawMap = pullMany(api, PAGE_META_PULL, clean);
  for (const uid of clean) {
    const found = entityOf(rawMap.get(uid));
    map.set(uid, found?.title ? found : null);
  }
  return map;
}

function pullPagesByTitle(api, titles) {
  const clean = [];
  const seen = new Set();
  for (const title of titles ?? []) {
    if (typeof title !== "string" || !title || seen.has(title)) continue;
    seen.add(title);
    clean.push(title);
  }
  const map = new Map();
  if (!clean.length) return map;
  if (typeof api?.pull_many === "function") {
    try {
      const results = api.pull_many(PAGE_META_PULL, clean.map((title) => [":node/title", title])) ?? [];
      for (let i = 0; i < clean.length; i += 1) {
        const found = entityOf(results[i]);
        map.set(clean[i], found?.title ? found : null);
      }
      return map;
    } catch (error) {
      console.error("[compass] pull_many titles failed", error);
      return map;
    }
  }
  for (const title of clean) {
    const found = pageByTitle(api, title);
    map.set(title, found?.title ? found : null);
  }
  return map;
}

function shiftedRange(uid, step, fromOffset, toOffset) {
  const out = [];
  for (let offset = fromOffset; offset <= toOffset; offset += 1) {
    const target = shiftDayUid(uid, step * offset);
    if (target) out.push(target);
  }
  return out;
}

function daysOf(api, center, settings) {
  const uid = typeof center === "string" ? center : center?.uid;
  const title = typeof center === "string" ? "" : (center?.title ?? "");
  const around = adjacentDayUids(uid);
  if (around) {
    const yAgo = yearAgoUid(uid);
    const periods = periodsOfDay(uid, settings);
    let prevUid = null;
    let nextUid = null;
    let yearAgoHasContent = false;

    if (typeof api?.pull_many === "function" || typeof api?.pull === "function") {
      const w1 = [
        ...shiftedRange(uid, -1, 1, NEAREST_WINDOW_DAYS),
        ...shiftedRange(uid, 1, 1, NEAREST_WINDOW_DAYS),
        ...(yAgo ? [yAgo] : []),
      ];
      const c1 = queryChildCounts(api, w1);
      prevUid = nearestWithContent(uid, "previous", (u) => (c1[u] ?? 0) > 0, { maxDays: NEAREST_WINDOW_DAYS });
      nextUid = nearestWithContent(uid, "next", (u) => (c1[u] ?? 0) > 0, { maxDays: NEAREST_WINDOW_DAYS });
      yearAgoHasContent = Boolean(yAgo && (c1[yAgo] ?? 0) > 0);

      const maxDays = NEAREST_WINDOW_DAYS * NEAREST_MAX_WINDOWS;
      const midEnd = 180;
      if (prevUid == null || nextUid == null) {
        const w2 = [
          ...(prevUid == null ? shiftedRange(uid, -1, NEAREST_WINDOW_DAYS + 1, midEnd) : []),
          ...(nextUid == null ? shiftedRange(uid, 1, NEAREST_WINDOW_DAYS + 1, midEnd) : []),
        ];
        const c2 = queryChildCounts(api, w2);
        if (prevUid == null) {
          const start = shiftDayUid(uid, -NEAREST_WINDOW_DAYS);
          prevUid = nearestWithContent(start, "previous", (u) => (c2[u] ?? 0) > 0, { maxDays: midEnd - NEAREST_WINDOW_DAYS });
        }
        if (nextUid == null) {
          const start = shiftDayUid(uid, NEAREST_WINDOW_DAYS);
          nextUid = nearestWithContent(start, "next", (u) => (c2[u] ?? 0) > 0, { maxDays: midEnd - NEAREST_WINDOW_DAYS });
        }
      }
      if (prevUid == null || nextUid == null) {
        const w3 = [
          ...(prevUid == null ? shiftedRange(uid, -1, midEnd + 1, maxDays) : []),
          ...(nextUid == null ? shiftedRange(uid, 1, midEnd + 1, maxDays) : []),
        ];
        const c3 = queryChildCounts(api, w3);
        if (prevUid == null) {
          const start = shiftDayUid(uid, -midEnd);
          prevUid = nearestWithContent(start, "previous", (u) => (c3[u] ?? 0) > 0, { maxDays: maxDays - midEnd });
        }
        if (nextUid == null) {
          const start = shiftDayUid(uid, midEnd);
          nextUid = nearestWithContent(start, "next", (u) => (c3[u] ?? 0) > 0, { maxDays: maxDays - midEnd });
        }
      }
    }

    const dayPageMap = pullPagesByUid(api, [
      around.previous,
      around.next,
      prevUid,
      nextUid,
      yearAgoHasContent ? yAgo : null,
    ]);
    const periodTitles = periods ? [periods.week, periods.month, periods.year] : [];
    const periodMap = pullPagesByTitle(api, periodTitles);

    const prevContentEntity = prevUid ? dayPageMap.get(prevUid) : null;
    const nextContentEntity = nextUid ? dayPageMap.get(nextUid) : null;

    return {
      kind: "day",
      previous: dayPageMap.get(around.previous) ?? null,
      next: dayPageMap.get(around.next) ?? null,
      previousWithContent: prevContentEntity ? { ...prevContentEntity, date: parseDayUid(prevUid) } : null,
      nextWithContent: nextContentEntity ? { ...nextContentEntity, date: parseDayUid(nextUid) } : null,
      week: periods?.week ? (periodMap.get(periods.week) ?? null) : null,
      month: periods?.month ? (periodMap.get(periods.month) ?? null) : null,
      year: periods?.year ? (periodMap.get(periods.year) ?? null) : null,
      yearAgo: yearAgoHasContent ? (dayPageMap.get(yAgo) ?? null) : null,
    };
  }

  const period = parsePeriodTitle(title, settings);
  if (!period) return null;

  if (period.kind === "week") {
    const dayUids = daysOfPeriod(period, settings);
    const counts = queryChildCounts(api, dayUids);
    const withContent = dayUids.filter((u) => (counts[u] ?? 0) > 0);
    const pageMap = withContent.length ? pullPagesByUid(api, withContent) : new Map();
    return {
      kind: "week",
      days: withContent.map((u) => pageMap.get(u)).filter(Boolean),
    };
  }

  if (period.kind === "month") {
    const yearTitle = String(period.year).padStart(4, "0");
    const weekTitles = weeksOfMonth(period, settings).map((w) => w.title).filter(Boolean);
    const titleMap = pullPagesByTitle(api, [yearTitle, ...weekTitles]);
    const dayUids = daysOfPeriod(period, settings);
    const counts = queryChildCounts(api, dayUids);
    const withContent = dayUids.filter((u) => (counts[u] ?? 0) > 0);
    const pageMap = withContent.length ? pullPagesByUid(api, withContent) : new Map();
    return {
      kind: "month",
      year: titleMap.get(yearTitle) ?? null,
      weeks: weekTitles.map((t) => titleMap.get(t)).filter(Boolean),
      days: withContent.map((u) => pageMap.get(u)).filter(Boolean),
    };
  }

  if (period.kind === "year") {
    const monthTitles = monthsOfYear(period.year, settings).map((m) => m.title).filter(Boolean);
    const titleMap = pullPagesByTitle(api, monthTitles);
    return {
      kind: "year",
      months: monthTitles.map((t) => titleMap.get(t)).filter(Boolean),
    };
  }

  return null;
}

function pageUidsOf(snap) {
  const uids = [];
  const seen = new Set();
  const add = (entity) => {
    if (typeof entity?.title !== "string") return;
    const uid = entity.uid;
    if (typeof uid !== "string" || !uid || seen.has(uid)) return;
    seen.add(uid);
    uids.push(uid);
  };
  for (const harc of snap.out ?? []) {
    for (const value of harc.values ?? []) add(value);
  }
  for (const harc of snap.in ?? []) add(harc.entity);
  for (const mention of snap.mentions ?? []) {
    add(mention.page);
    for (const ref of mention.refs ?? []) add(ref);
  }
  if (snap.namespace) {
    add(snap.namespace.parent);
    for (const page of snap.namespace.children ?? []) add(page);
    for (const page of snap.namespace.siblings ?? []) add(page);
  }
  if (snap.days) {
    add(snap.days.previous);
    add(snap.days.next);
    add(snap.days.previousWithContent);
    add(snap.days.nextWithContent);
    add(snap.days.week);
    add(snap.days.month);
    add(snap.days.year);
    add(snap.days.yearAgo);
    for (const page of snap.days.days ?? []) add(page);
    for (const page of snap.days.weeks ?? []) add(page);
    for (const page of snap.days.months ?? []) add(page);
  }
  const walk = (blocks) => {
    for (const block of blocks ?? []) {
      for (const ref of block?.refs ?? []) add(ref);
      walk(block?.children);
    }
  };
  walk(snap.outline);
  for (const ref of snap.center?.refs ?? []) add(ref);
  add(snap.center?.page);
  for (const peer of snap.peers ?? []) {
    for (const row of peer?.incoming ?? []) add(row?.entity);
    for (const row of peer?.outgoing ?? []) add(row?.value);
  }
  if (snap.center?.kind === "page") add(snap.center);
  return uids;
}

// Pages already on the snap. Direct children whose text contains Name::; the first non-empty Name:: wins.
function aliasesOf(data, snap) {
  const uids = pageUidsOf(snap);
  if (!uids.length || (typeof data?.pull_many !== "function" && typeof data?.pull !== "function")) return {};
  const pulled = pullMany(data, ALIAS_PULL, uids);
  const aliases = {};
  for (const uid of uids) {
    const raw = pulled.get(uid);
    if (!raw) continue;
    const children = [...asList(raw[":block/children"])]
      .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
    for (const child of children) {
      const string = child?.[":block/string"];
      if (typeof string !== "string" || !string.includes("Name::")) continue;
      const text = aliasFromBlock(string);
      if (text) {
        aliases[uid] = text;
        break;
      }
    }
  }
  return aliases;
}

function isDrawingBlockString(string) {
  const text = typeof string === "string" ? string.trimStart() : "";
  if (text.startsWith("{{[[plexus-region]]")) return false;
  return text.startsWith("{{[[excalidraw]]}}") || text.startsWith("{{excalidraw}}");
}

function graphName() {
  const name = roamApi()?.graph?.name;
  return typeof name === "string" && name ? name : "graph";
}

function withLock(name, task) {
  const locks = globalThis.navigator?.locks;
  if (!locks?.request || globalThis.location?.protocol === "file:") return task();
  let result = { ok: false, reason: "locked" };
  return locks.request(name, { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    result = await task();
  }).then(() => result);
}

function hasForbiddenToken(string) {
  if (typeof string !== "string") return false;
  return FORBIDDEN_WRITE_TOKENS.some((token) => string.includes(token));
}

function refsMapFromRaw(raw, map = new Map()) {
  if (!raw || typeof raw !== "object") return map;
  for (const ref of asList(raw[":block/refs"])) {
    if (!ref || typeof ref !== "object") continue;
    const uid = ref[":block/uid"];
    const string = ref[":block/string"];
    if (typeof uid === "string" && uid && typeof string === "string" && !map.has(uid)) {
      map.set(uid, string);
    }
    if (ref[":block/refs"] != null) refsMapFromRaw(ref, map);
  }
  return map;
}

const HAS_BLOCK_REF = /\(\([\w-]+\)\)/;

function attributeValueOf(raw, source = null) {
  if (!raw || typeof raw !== "object") return null;
  const uid = raw[":block/uid"];
  if (typeof uid === "string" && uid && typeof raw[":node/title"] === "string") {
    return { uid, title: raw[":node/title"] };
  }
  if (typeof uid === "string" && uid && typeof raw[":block/string"] === "string") {
    return { uid, text: plainText(raw[":block/string"], 90, { refs: refsMapFromRaw(raw), selfUid: uid }) };
  }
  if (raw[":harc/v-string"] != null) {
    const text = String(raw[":harc/v-string"]);
    if (HAS_BLOCK_REF.test(text)) {
      const refs = refsMapFromRaw(source);
      if (refs.size > 0) {
        const selfUid = typeof source?.[":block/uid"] === "string" ? source[":block/uid"] : undefined;
        return { text: plainText(text, 90, { refs, selfUid }) };
      }
    }
    return { text };
  }
  return null;
}

async function applyOp(data, op) {
  if (op.op === "update") {
    await data.block.update({ block: { uid: op.uid, string: op.string } });
  } else if (op.op === "create") {
    const block = { string: op.string };
    if (op.uid) block.uid = op.uid;
    await data.block.create({ location: { "parent-uid": op.parentUid, order: op.order }, block });
  } else if (op.op === "move") {
    await data.block.move({ location: { "parent-uid": op.parentUid, order: op.order }, block: { uid: op.uid } });
  } else if (op.op === "delete") {
    await data.block.delete({ block: { uid: op.uid } });
  } else {
    throw new Error(`Unknown write ${op.op}`);
  }
}

function pullMany(api, pattern, uids) {
  const clean = [];
  const seen = new Set();
  for (const uid of uids ?? []) {
    if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
    seen.add(uid);
    clean.push(uid);
  }
  const map = new Map();
  if (!clean.length) return map;
  if (typeof api?.pull_many === "function") {
    try {
      const results = api.pull_many(pattern, clean.map((uid) => [":block/uid", uid])) ?? [];
      for (let i = 0; i < clean.length; i += 1) {
        map.set(clean[i], results[i] ?? null);
      }
      return map;
    } catch (error) {
      console.error("[compass] pull_many failed", error);
      return map;
    }
  }
  for (const uid of clean) {
    map.set(uid, pull(api, pattern, uid));
  }
  return map;
}

function proxyAttributeNames(api) {
  const names = new Set(["roam/meta"]);
  if (typeof api?.q !== "function") return names;
  try {
    const rows = api.q(PROXY_ATTRS_QUERY) ?? [];
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const title = Array.isArray(row) ? row[0] : row;
        if (typeof title === "string" && title.trim()) names.add(title.trim());
      }
    }
  } catch (error) {
    console.error("[compass] proxy attrs query failed", error);
  }
  return names;
}

function rawToTreeNode(raw, parentUid = null) {
  const uid = raw?.[":block/uid"];
  if (typeof uid !== "string" || !uid) return null;
  const out = { uid };
  if (typeof raw[":node/title"] === "string") out.title = raw[":node/title"];
  if (typeof raw[":block/string"] === "string") out.string = raw[":block/string"];
  if (Number.isFinite(raw[":block/order"])) out.order = raw[":block/order"];
  if (Number.isFinite(raw[":edit/time"])) out.editTime = raw[":edit/time"];
  if (Number.isFinite(raw[":create/time"])) out.createTime = raw[":create/time"];
  if (typeof parentUid === "string") out.parentUid = parentUid;
  if (raw[":block/refs"] != null) {
    const refs = asList(raw[":block/refs"]).map(entityOf).filter(Boolean);
    if (refs.length) out.refs = refs;
  }
  if (raw[":block/children"] != null) {
    out.children = asList(raw[":block/children"])
      .map((child) => rawToTreeNode(child, uid))
      .filter(Boolean)
      .sort(byOrder);
  }
  return out;
}

function isSingleRefParentString(string) {
  if (typeof string !== "string") return false;
  if (parseAttribute(string)) return false;
  const shape = tailShape(string);
  return shape.kind === "refs" && shape.values.length === 1;
}

function loadParentChain(api, startUids, proxyNames) {
  const rawByUid = new Map();
  const singleRefParentUids = [];
  let frontier = [];
  const seen = new Set();
  for (const uid of startUids ?? []) {
    if (typeof uid === "string" && uid && !seen.has(uid)) {
      seen.add(uid);
      frontier.push(uid);
    }
  }
  for (let depth = 0; depth < MAX_PROXY_DEPTH && frontier.length > 0; depth += 1) {
    const fetched = pullMany(api, ATTR_PARENT_LIGHT_PULL, frontier);
    const next = [];
    for (const [uid, raw] of fetched) {
      rawByUid.set(uid, raw);
      if (!raw || typeof raw[":block/string"] !== "string") continue;
      const parsed = parseAttribute(raw[":block/string"]);
      if (parsed && isProxyAttribute(parsed.name, proxyNames)) {
        const upUid = asList(raw[":block/_children"])[0]?.[":block/uid"];
        if (typeof upUid === "string" && upUid && !seen.has(upUid)) {
          seen.add(upUid);
          next.push(upUid);
        }
      } else if (isSingleRefParentString(raw[":block/string"])) {
        singleRefParentUids.push(uid);
      }
    }
    frontier = next;
  }

  // Only single-reference parent blocks need full target metadata and two-level target refs.
  if (singleRefParentUids.length) {
    const rich = pullMany(api, ATTR_PARENT_PULL, singleRefParentUids);
    for (const [uid, raw] of rich) {
      if (raw) rawByUid.set(uid, raw);
    }
  }

  const nodeByUid = new Map();
  const build = (uid, active = new Set()) => {
    if (!uid || active.has(uid)) return null;
    if (nodeByUid.has(uid)) return nodeByUid.get(uid);
    const raw = rawByUid.get(uid);
    if (!raw) return null;
    const node = rawToTreeNode(raw);
    if (!node) return null;
    const nextActive = new Set(active);
    nextActive.add(uid);
    const upUid = asList(raw[":block/_children"])[0]?.[":block/uid"];
    if (typeof upUid === "string" && upUid && rawByUid.has(upUid)) {
      node.parent = build(upUid, nextActive);
    }
    nodeByUid.set(uid, node);
    return node;
  };
  for (const uid of rawByUid.keys()) build(uid);
  return nodeByUid;
}

function rawToIncomingTreeNode(raw, parentUid, deepChildMap) {
  const uid = raw?.[":block/uid"];
  if (typeof uid !== "string" || !uid) return null;
  const out = { uid };
  if (typeof raw[":node/title"] === "string") out.title = raw[":node/title"];
  if (typeof raw[":block/string"] === "string") out.string = raw[":block/string"];
  if (Number.isFinite(raw[":block/order"])) out.order = raw[":block/order"];
  if (Number.isFinite(raw[":edit/time"])) out.editTime = raw[":edit/time"];
  if (Number.isFinite(raw[":create/time"])) out.createTime = raw[":create/time"];
  if (typeof parentUid === "string") out.parentUid = parentUid;
  if (raw[":block/refs"] != null) {
    const refs = asList(raw[":block/refs"]).map(entityOf).filter(Boolean);
    if (refs.length) out.refs = refs;
  }
  if (raw[":block/children"] != null) {
    out.children = asList(raw[":block/children"])
      .map((child) => {
        const cUid = child?.[":block/uid"];
        if (typeof cUid === "string" && deepChildMap.has(cUid)) {
          return rawToTreeNode(deepChildMap.get(cUid), uid);
        }
        if (child && typeof child === "object" && ":block/children" in child) {
          const { ":block/children": _ignored, ...shallowChild } = child;
          return rawToTreeNode(shallowChild, uid);
        }
        return rawToTreeNode(child, uid);
      })
      .filter(Boolean)
      .sort(byOrder);
  }
  return out;
}

function loadIncomingAssertions(api, attrUids, proxyNames) {
  const assertions = new Map();
  if (!attrUids.length) return assertions;
  const detailMap = pullMany(api, INCOMING_ATTR_PULL, attrUids);
  const directParentUids = [];
  const parentUidByAttr = new Map();
  const deepChildUids = [];

  for (const attrUid of attrUids) {
    const raw = detailMap.get(attrUid);
    if (!raw) continue;
    const pUid = asList(raw[":block/_children"])[0]?.[":block/uid"];
    if (typeof pUid === "string" && pUid) {
      parentUidByAttr.set(attrUid, pUid);
      directParentUids.push(pUid);
    }
    for (const child of asList(raw[":block/children"])) {
      const cUid = child?.[":block/uid"];
      const cStr = child?.[":block/string"];
      if (typeof cUid !== "string" || !cUid || typeof cStr !== "string") continue;
      if (asList(child[":block/children"]).length === 0) continue;
      const parsedChild = parseAttribute(cStr);
      if (parsedChild && (isProxyAttribute(parsedChild.name, proxyNames) || tailShape(parsedChild.tail).kind === "bare")) {
        deepChildUids.push(cUid);
      }
    }
  }

  const parentNodes = directParentUids.length ? loadParentChain(api, directParentUids, proxyNames) : new Map();
  const deepChildMap = deepChildUids.length ? pullMany(api, OUTLINE_PULL, deepChildUids) : new Map();

  for (const attrUid of attrUids) {
    const raw = detailMap.get(attrUid);
    const pUid = parentUidByAttr.get(attrUid);
    if (!raw || !pUid) continue;
    const treeNode = rawToIncomingTreeNode(raw, pUid, deepChildMap);
    if (!treeNode) continue;
    treeNode.parent = parentNodes.get(pUid) ?? null;
    const assertion = deriveBlockAssertion(treeNode, { proxyNames });
    if (assertion) assertions.set(attrUid, assertion);
  }
  return assertions;
}

function entityTargetOf(entity) {
  if (!entity?.uid) return null;
  return typeof entity.title === "string"
    ? { uid: entity.uid, title: entity.title }
    : { uid: entity.uid };
}

function scanBacklinkCandidates(rawBacklinks, target, proxyNames) {
  const refCandidates = [];
  const inlineInUids = [];
  if (!target) return { refCandidates, inlineInUids };
  const sorted = [...asList(rawBacklinks)]
    .filter((b) => typeof b?.[":block/uid"] === "string" && b[":block/uid"] && typeof b?.[":block/string"] === "string")
    .sort((a, b) => (a[":block/uid"] < b[":block/uid"] ? -1 : a[":block/uid"] > b[":block/uid"] ? 1 : 0));

  for (const block of sorted) {
    const uid = block[":block/uid"];
    const string = block[":block/string"];
    const parsed = parseAttribute(string);
    if (parsed) {
      if (inlineInUids.length >= DERIVED_CAP) continue;
      if (isProxyAttribute(parsed.name, proxyNames)) continue;
      const shape = tailShape(parsed.tail);
      if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, target))) {
        inlineInUids.push(uid);
      }
    } else {
      if (refCandidates.length >= DERIVED_CAP) continue;
      const shape = tailShape(string);
      if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, target))) {
        refCandidates.push({ uid, string, isSingleRef: shape.values.length === 1 });
      }
    }
  }
  return { refCandidates, inlineInUids };
}

function ensureTargetRef(treeNode, entity) {
  if (!treeNode || !entity?.uid) return treeNode;
  const refs = Array.isArray(treeNode.refs) ? treeNode.refs : [];
  if (!refs.some((ref) => ref?.uid === entity.uid)) {
    treeNode.refs = [...refs, entity];
  }
  return treeNode;
}

function toOutShape(assertion) {
  return {
    uid: assertion.uid,
    attribute: assertion.attribute,
    source: assertion.source,
    values: assertion.values,
    labels: assertion.labels,
  };
}

function toInShape(assertion) {
  return {
    uid: assertion.uid,
    attribute: assertion.attribute,
    entity: assertion.entity,
    source: assertion.source,
    valueSourceUids: assertion.valueSourceUids,
    labels: assertion.labels,
  };
}

function mergeBySourceUid(primary, fallback) {
  const out = [...primary];
  const seen = new Set();
  for (const item of primary) {
    const srcUid = item?.source?.uid;
    if (typeof srcUid === "string" && srcUid) seen.add(srcUid);
  }
  for (const item of fallback) {
    const srcUid = item?.source?.uid;
    if (typeof srcUid === "string" && srcUid) {
      if (seen.has(srcUid)) continue;
      seen.add(srcUid);
    }
    out.push(item);
  }
  return out;
}

function buildRootTree(entity, outlineRaw) {
  const root = {
    uid: entity.uid,
    ...(typeof entity.title === "string" ? { title: entity.title } : { string: entity.string ?? "" }),
  };
  if (Number.isFinite(entity.editTime)) root.editTime = entity.editTime;
  if (Number.isFinite(entity.createTime)) root.createTime = entity.createTime;
  if (Array.isArray(entity.refs) && entity.refs.length) root.refs = entity.refs;
  root.children = asList(outlineRaw?.[":block/children"])
    .map((child) => rawToTreeNode(child, entity.uid))
    .filter(Boolean)
    .sort(byOrder);
  return root;
}

function deriveCenterAssertions(api, center, pulled, outlineRaw, proxyNames, harcOutSourceUids, harcInSourceUids) {
  const centerEntity = center.kind === "page"
    ? { uid: center.uid, title: center.title }
    : { uid: center.uid, string: center.string ?? "", ...(center.refs?.length ? { refs: center.refs } : {}) };
  if (Number.isFinite(pulled?.[":edit/time"])) centerEntity.editTime = pulled[":edit/time"];
  if (Number.isFinite(pulled?.[":create/time"])) centerEntity.createTime = pulled[":create/time"];

  const directOut = deriveEntityAssertions(buildRootTree(centerEntity, outlineRaw), { proxyNames })
    .filter((assertion) => !harcOutSourceUids.has(assertion.source?.uid));

  const target = entityTargetOf(centerEntity);
  const { refCandidates, inlineInUids } = scanBacklinkCandidates(pulled?.[":block/_refs"], target, proxyNames);

  const singleRefWithChildren = [];
  const bareInParentUids = [];
  if (refCandidates.length) {
    const candMap = pullMany(api, REF_CANDIDATE_PULL, refCandidates.map((item) => item.uid));
    singleRefWithChildren.push(...attributeHolderUids(candMap, refCandidates.filter((item) => item.isSingleRef).map((item) => item.uid)));
    for (const cand of refCandidates) {
      const raw = candMap.get(cand.uid);
      if (!raw) continue;
      const parent = asList(raw[":block/_children"])[0];
      const parentUid = parent?.[":block/uid"];
      const parentString = parent?.[":block/string"];
      if (typeof parentUid === "string" && parentUid && typeof parentString === "string") {
        const parsedParent = parseAttribute(parentString);
        if (parsedParent && !isProxyAttribute(parsedParent.name, proxyNames) && tailShape(parsedParent.tail).kind === "bare") {
          bareInParentUids.push(parentUid);
        }
      }
    }
  }

  // Case 4: when the center is a block, check if it is itself a plain-text value child of a blank-tailed attribute.
  if (
    center.kind === "block"
    && !parseAttribute(center.string)
    && tailShape(center.string).kind !== "refs"
    && typeof center.parent?.uid === "string"
    && typeof center.parent?.string === "string"
  ) {
    const parsedParent = parseAttribute(center.parent.string);
    if (parsedParent && !isProxyAttribute(parsedParent.name, proxyNames) && tailShape(parsedParent.tail).kind === "bare") {
      bareInParentUids.push(center.parent.uid);
    }
  }

  const externalOut = [];
  if (singleRefWithChildren.length) {
    const subtrees = pullMany(api, OUTLINE_PULL, singleRefWithChildren);
    for (const refUid of singleRefWithChildren) {
      const raw = subtrees.get(refUid);
      if (!raw) continue;
      const treeNode = ensureTargetRef(rawToTreeNode(raw), centerEntity);
      for (const assertion of deriveEntityAssertions(treeNode, { proxyNames })) {
        if (assertion.entity?.uid === center.uid && !harcOutSourceUids.has(assertion.source?.uid)) {
          externalOut.push(assertion);
        }
      }
    }
    externalOut.sort((a, b) => (a.source.uid < b.source.uid ? -1 : a.source.uid > b.source.uid ? 1 : 0));
  }

  const incomingAttrUids = [...new Set([...inlineInUids, ...bareInParentUids])]
    .filter((uid) => !harcInSourceUids.has(uid))
    .sort()
    .slice(0, DERIVED_CAP);

  const derivedIn = [];
  if (incomingAttrUids.length) {
    const assertionMap = loadIncomingAssertions(api, incomingAttrUids, proxyNames);
    for (const attrUid of incomingAttrUids) {
      const assertion = assertionMap.get(attrUid);
      if (!assertion) continue;
      if (!assertion.values.some((val) => val?.uid === center.uid)) continue;
      derivedIn.push(toInShape(assertion));
    }
  }

  return {
    derivedOut: [...directOut, ...externalOut].map(toOutShape),
    derivedIn,
  };
}

function peerEntityShape(entity) {
  if (!entity || typeof entity.uid !== "string" || !entity.uid) return null;
  if (typeof entity.title === "string") return { uid: entity.uid, title: entity.title };
  if (typeof entity.string === "string") {
    const out = { uid: entity.uid, string: entity.string };
    if (Array.isArray(entity.refs) && entity.refs.length) out.refs = entity.refs;
    return out;
  }
  return { uid: entity.uid };
}

function peersFor(api, parentUids, proxyNames) {
  if (!parentUids.length) return [];
  const peerRawMap = pullMany(api, PEER_PULL, parentUids);
  const outlineMap = pullMany(api, OUTLINE_PULL, parentUids);
  const backlinksMap = pullMany(api, BACKLINKS_PULL, parentUids);

  const peerState = new Map();
  const allRefCandidateUids = [];

  for (const parentUid of parentUids) {
    const peerPulled = peerRawMap.get(parentUid);
    const backPulled = backlinksMap.get(parentUid);
    const harcInSources = new Set();
    const harcOutSources = new Set();
    const incoming = [];
    const outgoing = [];

    for (const harc of asList(peerPulled?.[":harc/_v"])) {
      const srcUid = asList(harc?.[":harc/a-source"])[0]?.[":block/uid"];
      if (typeof srcUid === "string" && srcUid) harcInSources.add(srcUid);
      const attribute = attributeOf(harc);
      const entity = entityOf(asList(harc?.[":harc/e"])[0]);
      if (attribute && entity) incoming.push({ attribute, entity });
    }
    for (const harc of asList(peerPulled?.[":harc/_e"])) {
      const srcUid = asList(harc?.[":harc/a-source"])[0]?.[":block/uid"];
      if (typeof srcUid === "string" && srcUid) harcOutSources.add(srcUid);
      const attribute = attributeOf(harc);
      if (!attribute) continue;
      for (const value of asList(harc[":harc/v"]).map(entityOf).filter(Boolean)) {
        outgoing.push({ attribute, value });
      }
    }

    const peerEntity = backPulled
      ? (typeof backPulled[":node/title"] === "string"
        ? { uid: parentUid, title: backPulled[":node/title"] }
        : typeof backPulled[":block/string"] === "string"
          ? { uid: parentUid, string: backPulled[":block/string"] }
          : { uid: parentUid })
      : { uid: parentUid };

    const target = entityTargetOf(peerEntity);
    const { refCandidates, inlineInUids } = scanBacklinkCandidates(backPulled?.[":block/_refs"], target, proxyNames);
    for (const cand of refCandidates) allRefCandidateUids.push(cand.uid);

    peerState.set(parentUid, {
      parentUid,
      peerEntity,
      outlineRaw: outlineMap.get(parentUid),
      harcInSources,
      harcOutSources,
      incoming,
      outgoing,
      refCandidates,
      inlineInUids,
      singleRefWithChildren: [],
      bareInParentUids: [],
    });
  }

  const candMap = allRefCandidateUids.length ? pullMany(api, REF_CANDIDATE_PULL, allRefCandidateUids) : new Map();
  const allSingleRefUids = [];
  const allIncomingAttrUids = [];

  for (const state of peerState.values()) {
    state.singleRefWithChildren = attributeHolderUids(candMap, state.refCandidates.filter((cand) => cand.isSingleRef).map((cand) => cand.uid)).slice(0, DERIVED_CAP);
    allSingleRefUids.push(...state.singleRefWithChildren);
    for (const cand of state.refCandidates) {
      const raw = candMap.get(cand.uid);
      if (!raw) continue;
      const parent = asList(raw[":block/_children"])[0];
      const pUid = parent?.[":block/uid"];
      const pStr = parent?.[":block/string"];
      if (typeof pUid === "string" && pUid && typeof pStr === "string") {
        const parsedParent = parseAttribute(pStr);
        if (parsedParent && !isProxyAttribute(parsedParent.name, proxyNames) && tailShape(parsedParent.tail).kind === "bare") {
          state.bareInParentUids.push(pUid);
        }
      }
    }
    state.candInAttrs = [...new Set([...state.inlineInUids, ...state.bareInParentUids])].sort().slice(0, DERIVED_CAP);
    for (const uid of state.candInAttrs) {
      if (!state.harcInSources.has(uid)) allIncomingAttrUids.push(uid);
    }
  }

  const singleRefSubtrees = allSingleRefUids.length ? pullMany(api, OUTLINE_PULL, allSingleRefUids) : new Map();
  const uniqueInAttrs = [...new Set(allIncomingAttrUids)].sort();
  const assertionCache = loadIncomingAssertions(api, uniqueInAttrs, proxyNames);

  return parentUids.map((parentUid) => {
    const state = peerState.get(parentUid);
    const directOut = state.outlineRaw
      ? deriveEntityAssertions(buildRootTree(state.peerEntity, state.outlineRaw), { proxyNames })
      : [];
    const extOut = [];
    for (const refUid of state.singleRefWithChildren) {
      const raw = singleRefSubtrees.get(refUid);
      if (!raw) continue;
      const treeNode = ensureTargetRef(rawToTreeNode(raw), state.peerEntity);
      for (const assertion of deriveEntityAssertions(treeNode, { proxyNames })) {
        if (assertion.entity?.uid === parentUid) extOut.push(assertion);
      }
    }
    extOut.sort((a, b) => (a.source.uid < b.source.uid ? -1 : a.source.uid > b.source.uid ? 1 : 0));

    const seenOut = new Set(state.harcOutSources);
    for (const assertion of [...directOut, ...extOut]) {
      const srcUid = assertion.source?.uid;
      if (!srcUid || seenOut.has(srcUid)) continue;
      seenOut.add(srcUid);
      for (const val of assertion.values) {
        const shaped = peerEntityShape(val);
        if (shaped) state.outgoing.push({ attribute: assertion.attribute, value: shaped });
      }
    }

    const seenIn = new Set(state.harcInSources);
    for (const attrUid of state.candInAttrs) {
      if (seenIn.has(attrUid)) continue;
      const assertion = assertionCache.get(attrUid);
      if (!assertion || !assertion.values.some((val) => val?.uid === parentUid)) continue;
      seenIn.add(attrUid);
      const shaped = peerEntityShape(assertion.entity);
      if (shaped) state.incoming.push({ attribute: assertion.attribute, entity: shaped });
    }

    return { parentUid, incoming: state.incoming, outgoing: state.outgoing };
  });
}

function refsMapFromEntity(entity, map = new Map()) {
  if (!entity || typeof entity !== "object") return map;
  for (const ref of entity.refs ?? []) {
    if (!ref || typeof ref !== "object") continue;
    if (typeof ref.uid === "string" && ref.uid && typeof ref.string === "string" && !map.has(ref.uid)) {
      map.set(ref.uid, ref.string);
    }
    if (ref.refs) refsMapFromEntity(ref, map);
  }
  return map;
}

function derivedPageAttrValue(val, source) {
  if (!val || typeof val !== "object") return null;
  if (typeof val.uid === "string" && val.uid && typeof val.title === "string") {
    return { uid: val.uid, title: val.title };
  }
  if (typeof val.uid === "string" && val.uid && typeof val.string === "string") {
    return { uid: val.uid, text: plainText(val.string, 90, { refs: refsMapFromEntity(val), selfUid: val.uid }) };
  }
  if (val.text != null) {
    const text = String(val.text);
    if (HAS_BLOCK_REF.test(text)) {
      const refs = refsMapFromEntity(source);
      if (refs.size > 0) {
        return { text: plainText(text, 90, { refs, selfUid: source?.uid }) };
      }
    }
    return { text };
  }
  return null;
}

function spliceProxySubtrees(rootNode, proxySubtreeMap, proxyNames) {
  if (!rootNode?.children?.length || !proxySubtreeMap.size) return rootNode;
  rootNode.children = rootNode.children.map((child) => {
    const parsed = parseAttribute(child.string);
    if (parsed && isProxyAttribute(parsed.name, proxyNames) && proxySubtreeMap.has(child.uid)) {
      const deep = rawToTreeNode(proxySubtreeMap.get(child.uid), rootNode.uid);
      if (deep) return deep;
    }
    return child;
  });
  return rootNode;
}

function assertionsForEntity(api, entityUid, proxyNames, { includeHarcs = true } = {}) {
  const pulled = pull(api, ATTR_BLOCK_PULL, entityUid);
  if (!pulled) return { pulled: null, assertions: [] };

  const entity = typeof pulled[":block/string"] === "string"
    ? { uid: entityUid, string: pulled[":block/string"] }
    : { uid: entityUid, title: typeof pulled[":node/title"] === "string" ? pulled[":node/title"] : "" };

  const proxyChildUids = [];
  for (const child of asList(pulled[":block/children"])) {
    const cUid = child?.[":block/uid"];
    const cStr = child?.[":block/string"];
    if (typeof cUid !== "string" || !cUid || typeof cStr !== "string") continue;
    const parsed = parseAttribute(cStr);
    if (parsed && isProxyAttribute(parsed.name, proxyNames)) proxyChildUids.push(cUid);
  }
  const proxySubtrees = proxyChildUids.length ? pullMany(api, OUTLINE_PULL, proxyChildUids) : new Map();

  const rootTree = spliceProxySubtrees(buildRootTree(entity, pulled), proxySubtrees, proxyNames);
  const direct = deriveEntityAssertions(rootTree, { proxyNames });

  const target = typeof pulled[":node/title"] === "string"
    ? { uid: entityUid, title: pulled[":node/title"] }
    : { uid: entityUid };
  const { refCandidates } = scanBacklinkCandidates(pulled[":block/_refs"], target, proxyNames);
  const singleRefs = refCandidates.filter((c) => c.isSingleRef);
  const external = [];
  if (singleRefs.length) {
    const candMap = pullMany(api, REF_CANDIDATE_PULL, singleRefs.map((c) => c.uid));
    const withChildren = singleRefs.filter((c) => asList(candMap.get(c.uid)?.[":block/children"]).length > 0).map((c) => c.uid);
    if (withChildren.length) {
      const subtrees = pullMany(api, OUTLINE_PULL, withChildren);
      for (const refUid of withChildren) {
        const raw = subtrees.get(refUid);
        if (!raw) continue;
        const treeNode = ensureTargetRef(rawToTreeNode(raw), entity);
        for (const assertion of deriveEntityAssertions(treeNode, { proxyNames })) {
          if (assertion.entity?.uid === entityUid) external.push(assertion);
        }
      }
      external.sort((a, b) => (a.source.uid < b.source.uid ? -1 : a.source.uid > b.source.uid ? 1 : 0));
    }
  }

  const derived = [...direct, ...external];
  if (!includeHarcs) return { pulled, assertions: derived };

  const derivedBySource = new Map(derived.map((item) => [item.source?.uid, item]));
  const harcs = [];
  for (const harc of asList(pulled[":harc/_e"])) {
    const attribute = attributeOf(harc);
    const source = sourceOf(asList(harc?.[":harc/a-source"])[0]);
    if (!attribute || !source) continue;
    const matched = derivedBySource.get(source.uid);
    harcs.push({ attribute, source, values: matched?.values ?? [] });
  }
  return { pulled, assertions: mergeBySourceUid(harcs, derived) };
}

function sourceHasRef(source, target) {
  if (!source || typeof source.string !== "string" || !target) return false;
  const parsed = parseAttribute(source.string);
  if (!parsed) return false;
  const shape = tailShape(parsed.tail);
  if (shape.kind === "refs") return shape.values.some((token) => tokenMatches(token, target));
  if (shape.kind === "bare") {
    for (const child of source.children ?? []) {
      if (typeof child?.string !== "string" || parseAttribute(child.string)) continue;
      const cs = tailShape(child.string);
      if (cs.kind === "refs" && cs.values.some((token) => tokenMatches(token, target))) return true;
    }
  }
  return false;
}

function pickExistingAttribute(assertions, attrLower, valueTarget = null) {
  const matches = assertions.filter(
    (item) => typeof item?.attribute === "string" && item.attribute.toLowerCase() === attrLower && item.source?.uid,
  );
  if (!matches.length) return null;
  if (valueTarget) {
    const target = typeof valueTarget === "string" ? { title: valueTarget } : valueTarget;
    const already = matches.find((item) => sourceHasRef(item.source, target));
    if (already) return already.source;
  }
  const nonText = matches.find((item) => {
    const parsed = parseAttribute(item.source.string);
    return parsed && tailShape(parsed.tail).kind !== "text";
  });
  return (nonText ?? matches[0]).source;
}

function assertionHasValue(assertion, value) {
  if (!assertion || !value) return false;
  return (assertion.values ?? []).some((item) => {
    if (!item) return false;
    if (typeof value.uid === "string" && value.uid && item.uid === value.uid) return true;
    if (typeof value.title === "string" && value.title && item.title === value.title) return true;
    if (typeof value.text === "string" && value.text) {
      const want = value.text.trim().toLowerCase();
      if (typeof item.text === "string" && item.text.trim().toLowerCase() === want) return true;
      if (typeof item.title === "string" && item.title.trim().toLowerCase() === want) return true;
    }
    return false;
  });
}

function countValuesForAttr(assertions, attrLower) {
  let total = 0;
  for (const item of Array.isArray(assertions) ? assertions : []) {
    if (typeof item?.attribute !== "string" || item.attribute.toLowerCase() !== attrLower) continue;
    const vals = Array.isArray(item.values) ? item.values : [];
    for (const val of vals) {
      if (val && (val.title || val.text || val.uid)) total += 1;
    }
  }
  return total;
}

function stripClassTagsText(input) {
  let text = String(input ?? "");
  const tags = scanRefs(text, { nested: false })
    .filter((token) => token.classTag)
    .sort((a, b) => b.start - a.start);
  for (const tag of tags) text = removeToken(text, tag);
  return text.trim();
}

function typeBlockRows(api, eidRows) {
  const eids = [];
  for (const row of Array.isArray(eidRows) ? eidRows : []) {
    const eid = Array.isArray(row) ? row[0] : row;
    if (typeof eid === "number" && Number.isFinite(eid)) eids.push(eid);
  }
  const out = [];
  if (!eids.length || typeof api?.pull_many !== "function") return out;
  for (let i = 0; i < eids.length; i += TYPE_ROW_CHUNK) {
    const pulled = api.pull_many(TYPE_ROW_PULL, eids.slice(i, i + TYPE_ROW_CHUNK)) ?? [];
    for (const item of pulled) {
      const uid = item?.[":block/uid"];
      const string = item?.[":block/string"];
      if (typeof uid === "string" && typeof string === "string") out.push([uid, string]);
    }
  }
  return out;
}

function countAttributeValuesFromBlocks(api, rows, attrName) {
  const attrLower = String(attrName ?? "").trim().toLowerCase();
  if (!attrLower || !Array.isArray(rows) || !rows.length) return [];
  const counts = new Map();
  const addValue = (rawName) => {
    const clean = String(rawName ?? "").trim();
    const key = clean.toLowerCase();
    if (!key) return;
    const prev = counts.get(key);
    if (prev) prev.uses += 1;
    else counts.set(key, { name: clean, uses: 1 });
  };

  const bareUids = [];
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    const [uid, string] = row;
    if (typeof uid !== "string" || !uid || typeof string !== "string") continue;
    const parsed = parseAttribute(string);
    if (!parsed || parsed.name.toLowerCase() !== attrLower) continue;
    const shape = tailShape(parsed.tail);
    if (shape.kind === "refs") {
      for (const token of shape.values) {
        if (token.type === "page" && token.title) addValue(token.title);
      }
    } else if (shape.kind === "text") {
      addValue(stripClassTagsText(parsed.tail));
    } else {
      bareUids.push(uid);
    }
  }

  if (bareUids.length && typeof api?.pull === "function") {
    const childMap = pullMany(api, TYPE_CHILDREN_PULL, bareUids);
    for (const uid of bareUids) {
      const raw = childMap.get(uid);
      const children = [...asList(raw?.[":block/children"])]
        .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
      for (const child of children) {
        const cStr = child?.[":block/string"];
        if (typeof cStr !== "string" || parseAttribute(cStr)) continue;
        const cShape = tailShape(cStr);
        if (cShape.kind === "refs") {
          for (const token of cShape.values) {
            if (token.type === "page" && token.title) addValue(token.title);
          }
        } else {
          addValue(stripClassTagsText(cStr));
        }
      }
    }
  }

  return [...counts.values()].sort(
    (a, b) => b.uses - a.uses || a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
  );
}

function deriveSingleBlockAssertion(api, blockUid, proxyNames) {
  if (typeof blockUid !== "string" || !blockUid) return null;
  const raw = pull(api, OUTLINE_PULL, blockUid);
  if (!raw || typeof raw[":block/string"] !== "string") return null;
  const linkRaw = pull(api, PARENT_UID_PULL, blockUid);
  const pUid = asList(linkRaw?.[":block/_children"])[0]?.[":block/uid"];
  if (typeof pUid !== "string" || !pUid) return null;
  const treeNode = rawToTreeNode(raw, pUid);
  if (!treeNode) return null;
  const parents = loadParentChain(api, [pUid], proxyNames);
  treeNode.parent = parents.get(pUid) ?? null;
  return deriveBlockAssertion(treeNode, { proxyNames });
}

function deriveBlockOwnerUid(api, blockUid, proxyNames) {
  const linkRaw = pull(api, PARENT_UID_PULL, blockUid);
  const pUid = asList(linkRaw?.[":block/_children"])[0]?.[":block/uid"];
  if (typeof pUid !== "string" || !pUid) return null;
  const parents = loadParentChain(api, [pUid], proxyNames);
  const resolved = resolveEntity(parents.get(pUid) ?? null, { proxyNames });
  return resolved?.entity?.uid ?? null;
}

export function createHost({ lifecycle, api: injectedApi } = {}) {
  if (!lifecycle?.add) throw new TypeError("A lifecycle is required");
  let watches = [];
  let sidecar = null;
  let alive = true;
  let queue = Promise.resolve();
  let backlinksSeen = { uid: null, count: 0 };
  const backlinkTotalCache = new Map();

  function currentApi() {
    return injectedApi ?? roamApi();
  }

  function currentGraphName() {
    const name = currentApi()?.graph?.name;
    return typeof name === "string" && name ? name : "graph";
  }

  function data() {
    const api = currentApi()?.data;
    if (!api?.pull) throw new Error("roamAlphaAPI.data is unavailable");
    return api;
  }

  function unwatch() {
    const api = currentApi()?.data;
    for (const watch of watches.splice(0)) {
      try {
        api?.removePullWatch?.(watch.pattern, watch.entity, watch.callback);
      } catch (error) {
        console.error("[compass] unwatch failed", error);
      }
    }
  }

  function watch(uid, onChange) {
    unwatch();
    const api = currentApi()?.data;
    if (!uid || !api?.addPullWatch || !api?.removePullWatch) return;
    const entity = entityString(uid);
    // Our own writes come back through these too; the view repulls and the keyed DOM absorbs them.
    const callback = () => {
      backlinkTotalCache.delete(uid);
      onChange();
    };
    const hub = backlinksSeen.uid === uid && backlinksSeen.count > WATCH_DETAIL_BACKLINK_CAP;
    const patterns = hub ? [WATCH_CENTER_LIGHT, ...WATCHES.slice(1)] : WATCHES;
    for (const pattern of patterns) {
      try {
        api.addPullWatch(pattern, entity, callback);
        watches.push({ pattern, entity, callback });
      } catch (error) {
        console.error("[compass] watch failed", error);
      }
    }
  }

  function snapshot(uid, modelSettings) {
    const api = data();
    const pulled = pull(api, CENTER_PULL, uid);
    if (!pulled || (pulled[":node/title"] == null && pulled[":block/string"] == null)) {
      return { center: { uid, kind: "page", title: uid }, missing: true };
    }
    const center = normalizeCenter(pulled, uid);
    const rawBacklinkCount = asList(pulled[":block/_refs"]).length;
    backlinksSeen = { uid, count: rawBacklinkCount };
    let backlinkTotal = null;
    if (rawBacklinkCount === BACKLINK_PULL_CAP && typeof api.q === "function") {
      if (backlinkTotalCache.has(uid)) {
        backlinkTotal = backlinkTotalCache.get(uid);
      } else {
        try {
          const rawTotal = api.q(BACKLINK_COUNT_QUERY, uid);
          const parsedTotal = Number(Array.isArray(rawTotal) ? (rawTotal[0]?.[0] ?? rawTotal[0]) : rawTotal);
          if (Number.isFinite(parsedTotal) && parsedTotal >= 0) {
            backlinkTotal = Math.floor(parsedTotal);
            backlinkTotalCache.set(uid, backlinkTotal);
          }
        } catch (error) {
          console.error("[compass] backlink count", error);
        }
      }
    }
    const outlineRaw = pull(api, OUTLINE_PULL, uid);
    const proxyNames = proxyAttributeNames(api);
    const harcOut = normalizeOut(pulled[":harc/_e"]);
    const harcIn = normalizeIn(pulled[":harc/_v"]);
    const harcOutSources = new Set(harcOut.map((item) => item.source?.uid).filter(Boolean));
    const harcInSources = new Set(harcIn.map((item) => item.source?.uid).filter(Boolean));
    const { derivedOut, derivedIn } = deriveCenterAssertions(
      api,
      center,
      pulled,
      outlineRaw,
      proxyNames,
      harcOutSources,
      harcInSources,
    );
    const snap = {
      center,
      outline: normalizeOutline(outlineRaw),
      out: mergeBySourceUid(harcOut, derivedOut),
      in: mergeBySourceUid(harcIn, derivedIn),
      mentions: normalizeMentions(pulled[":block/_refs"]),
      namespace: center.kind === "page" ? namespaceOf(api, center) : null,
      days: center.kind === "page" ? daysOf(api, center, modelSettings) : null,
      peers: [],
      backlinkCount: rawBacklinkCount,
      backlinkTotal,
    };
    snap.peers = peersFor(api, typedParentUids(snap, modelSettings), proxyNames);
    snap.aliases = aliasesOf(api, snap);
    return snap;
  }

  function titles() {
    const api = currentApi()?.data;
    if (!api?.q) return [];
    try {
      return (api.q(TITLES_QUERY) ?? []).flatMap(([uid, title]) => (
        typeof uid === "string" && typeof title === "string" ? [{ uid, title }] : []
      ));
    } catch (error) {
      console.error("[compass] titles failed", error);
      return [];
    }
  }

  async function openPageUid() {
    try {
      const uid = await currentApi()?.ui?.mainWindow?.getOpenPageOrBlockUid?.();
      if (typeof uid === "string" && uid) return uid;
    } catch (error) {
      console.error("[compass] open page", error);
    }
    // The daily notes log has no single open page; today's note stands in.
    try {
      const today = currentApi()?.util?.dateToPageUid?.(new Date());
      return typeof today === "string" && today ? today : null;
    } catch {
      return null;
    }
  }

  async function currentMainUid() {
    try {
      const uid = await currentApi()?.ui?.mainWindow?.getOpenPageOrBlockUid?.();
      return typeof uid === "string" && uid ? uid : null;
    } catch (error) {
      console.error("[compass] main uid", error);
      return null;
    }
  }

  function focusedBlockLocation() {
    try {
      const focused = currentApi()?.ui?.getFocusedBlock?.();
      const uid = focused?.["block-uid"];
      if (typeof uid !== "string" || !uid) return null;
      const windowId = typeof focused?.["window-id"] === "string" && focused["window-id"]
        ? focused["window-id"]
        : null;
      return { blockUid: uid, windowId };
    } catch (error) {
      console.error("[compass] focus", error);
      return null;
    }
  }

  function focusedBlock() {
    return focusedBlockLocation()?.blockUid ?? null;
  }

  async function setBlockFocus(uid, { windowId = null, cursor = null } = {}) {
    if (typeof uid !== "string" || !uid) return false;
    const setter = currentApi()?.ui?.setBlockFocusAndSelection;
    if (typeof setter !== "function") return false;
    const location = { "block-uid": uid };
    if (typeof windowId === "string" && windowId) location["window-id"] = windowId;
    const payload = { location };
    if (Number.isFinite(cursor)) {
      const pos = Math.max(0, Math.floor(cursor));
      payload.selection = { start: pos, end: pos };
    }
    try {
      await setter(payload);
      return true;
    } catch (error) {
      console.error("[compass] focus block", error);
      return false;
    }
  }

  function blockInfo(uid) {
    if (typeof uid !== "string" || !uid) return null;
    const api = currentApi()?.data;
    if (typeof api?.pull !== "function") return null;
    const pulled = pull(api, BLOCK_INFO_PULL, uid);
    if (!pulled) return null;
    const resolvedUid = typeof pulled[":block/uid"] === "string" && pulled[":block/uid"] ? pulled[":block/uid"] : uid;
    if (typeof pulled[":node/title"] === "string") {
      return {
        uid: resolvedUid,
        kind: "page",
        string: "",
        pageUid: resolvedUid,
        pageTitle: pulled[":node/title"],
      };
    }
    if (typeof pulled[":block/string"] === "string") {
      const page = pulled[":block/page"];
      const pageUid = typeof page?.[":block/uid"] === "string" && page[":block/uid"] ? page[":block/uid"] : null;
      const pageTitle = typeof page?.[":node/title"] === "string" ? page[":node/title"] : null;
      return {
        uid: resolvedUid,
        kind: "block",
        string: pulled[":block/string"],
        pageUid,
        pageTitle,
      };
    }
    return null;
  }

  function attributeUsage({ signal } = {}) {
    const abortError = () => {
      const error = new Error("Attribute scan cancelled");
      error.name = "AbortError";
      return error;
    };
    if (signal?.aborted) return Promise.reject(abortError());
    const api = currentApi()?.data;
    const hasAsyncQ = typeof api?.async?.q === "function";
    const hasSyncQ = typeof api?.q === "function";
    if (!hasAsyncQ && !hasSyncQ) return Promise.resolve([]);

    const normalizeRows = (rows) => {
      if (!Array.isArray(rows)) return [];
      const out = [];
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const name = typeof row[0] === "string" ? row[0].trim() : "";
        const uses = Number(row[1]);
        if (!name || !Number.isFinite(uses) || uses <= 0) continue;
        out.push({ name, uses: Math.floor(uses) });
      }
      return out;
    };

    if (hasAsyncQ) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          reject(abortError());
        };
        signal?.addEventListener?.("abort", onAbort, { once: true });
        Promise.resolve()
          .then(() => api.async.q(ATTRIBUTE_USAGE_QUERY))
          .then(
            (rows) => {
              signal?.removeEventListener?.("abort", onAbort);
              if (settled) return;
              settled = true;
              resolve(normalizeRows(rows));
            },
            (error) => {
              signal?.removeEventListener?.("abort", onAbort);
              if (settled) return;
              settled = true;
              console.error("[compass] attribute usage", error);
              resolve([]);
            },
          );
      });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let timerId = null;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        if (timerId != null) globalThis.clearTimeout(timerId);
        reject(abortError());
      };
      signal?.addEventListener?.("abort", onAbort, { once: true });
      timerId = globalThis.setTimeout(() => {
        timerId = null;
        signal?.removeEventListener?.("abort", onAbort);
        if (settled) return;
        settled = true;
        try {
          resolve(normalizeRows(api.q(ATTRIBUTE_USAGE_QUERY)));
        } catch (error) {
          console.error("[compass] attribute usage", error);
          resolve([]);
        }
      }, 0);
    });
  }

  function typeUsage(attribute = "Type", { signal } = {}) {
    const attrName = typeof attribute === "string" ? attribute.trim() : "";
    const abortError = () => {
      const error = new Error("Type scan cancelled");
      error.name = "AbortError";
      return error;
    };
    if (signal?.aborted) return Promise.reject(abortError());
    if (!attrName) return Promise.resolve([]);
    const api = currentApi()?.data;
    const hasAsyncQ = typeof api?.async?.q === "function";
    const hasSyncQ = typeof api?.q === "function";
    if (!hasAsyncQ && !hasSyncQ) return Promise.resolve([]);

    if (hasAsyncQ) {
      return new Promise((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
          if (settled) return;
          settled = true;
          reject(abortError());
        };
        signal?.addEventListener?.("abort", onAbort, { once: true });
        Promise.resolve()
          .then(() => api.async.q(TYPE_BLOCKS_QUERY, attrName))
          .then(
            (rows) => {
              signal?.removeEventListener?.("abort", onAbort);
              if (settled) return;
              settled = true;
              resolve(countAttributeValuesFromBlocks(api, typeBlockRows(api, rows), attrName));
            },
            (error) => {
              signal?.removeEventListener?.("abort", onAbort);
              if (settled) return;
              settled = true;
              console.error("[compass] type usage", error);
              resolve([]);
            },
          );
      });
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let timerId = null;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        if (timerId != null) globalThis.clearTimeout(timerId);
        reject(abortError());
      };
      signal?.addEventListener?.("abort", onAbort, { once: true });
      timerId = globalThis.setTimeout(() => {
        timerId = null;
        signal?.removeEventListener?.("abort", onAbort);
        if (settled) return;
        settled = true;
        try {
          resolve(countAttributeValuesFromBlocks(api, typeBlockRows(api, api.q(TYPE_BLOCKS_QUERY, attrName)), attrName));
        } catch (error) {
          console.error("[compass] type usage", error);
          resolve([]);
        }
      }, 0);
    });
  }

  function insertRelationWord({ mode = "block", word, blockUid, windowId = null } = {}) {
    const cleanWord = typeof word === "string" ? word.trim() : "";
    if (!cleanWord || cleanWord.includes("::") || /[[\]\n\r]/.test(cleanWord)) {
      return Promise.resolve({ ok: false, reason: "attribute" });
    }
    if (isReadOnlyAttribute(cleanWord)) {
      return Promise.resolve({ ok: false, reason: "read-only" });
    }
    const prefix = `${cleanWord}:: `;
    if (hasForbiddenToken(prefix)) {
      return Promise.resolve({ ok: false, reason: "forbidden" });
    }
    if (typeof blockUid !== "string" || !blockUid) {
      return Promise.resolve({ ok: false, reason: "missing" });
    }

    const task = () => withLock(`compass:${currentGraphName()}:${blockUid}`, async () => {
      const api = data();
      const info = blockInfo(blockUid);
      if (!info) return { ok: false, reason: "missing" };

      if (mode === "page") {
        const pageUid = info.pageUid || info.uid;
        const existing = attributeBlock(pageUid, cleanWord);
        if (existing) {
          await setBlockFocus(existing.uid, { windowId, cursor: existing.string.length });
          return { ok: true, action: "focused-existing", uid: existing.uid, string: existing.string };
        }
        const pulled = pull(api, PAGE_META_CHILDREN_PULL, pageUid);
        let parentUid = pageUid;
        if (pulled) {
          const direct = [...asList(pulled[":block/children"])]
            .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
          const metaBlock = direct.find(
            (child) => typeof child?.[":block/uid"] === "string"
              && typeof child?.[":block/string"] === "string"
              && parseAttribute(child[":block/string"])?.name === "roam/meta",
          );
          if (metaBlock) parentUid = metaBlock[":block/uid"];
        }
        const newUid = currentApi()?.util?.generateUID?.();
        if (typeof newUid !== "string" || !newUid) return { ok: false, reason: "no-uid" };
        await applyOp(api, { op: "create", uid: newUid, parentUid, order: "last", string: prefix });
        const verify = pull(api, GUARD_PULL, newUid);
        if (!verify || verify[":block/string"] !== prefix) return { ok: false, reason: "unverified" };
        await setBlockFocus(newUid, { windowId, cursor: prefix.length });
        return { ok: true, action: "created-page", uid: newUid, parentUid, string: prefix };
      }

      const emptyGuard = info.kind === "block" && info.string.trim() === ""
        ? pull(api, CHILD_GUARD_PULL, blockUid)
        : null;
      const emptyHasChildren = asList(emptyGuard?.[":block/children"]).length > 0;
      if (info.kind === "block" && info.string.trim() === "" && !emptyHasChildren) {
        await applyOp(api, { op: "update", uid: blockUid, string: prefix });
        const verify = pull(api, GUARD_PULL, blockUid);
        if (!verify || verify[":block/string"] !== prefix) return { ok: false, reason: "unverified" };
        await setBlockFocus(blockUid, { windowId, cursor: prefix.length });
        return { ok: true, action: "updated", uid: blockUid, string: prefix };
      }

      const newUid = currentApi()?.util?.generateUID?.();
      if (typeof newUid !== "string" || !newUid) return { ok: false, reason: "no-uid" };
      await applyOp(api, { op: "create", uid: newUid, parentUid: blockUid, order: "last", string: prefix });
      const verify = pull(api, GUARD_PULL, newUid);
      if (!verify || verify[":block/string"] !== prefix) return { ok: false, reason: "unverified" };
      await setBlockFocus(newUid, { windowId, cursor: prefix.length });
      return { ok: true, action: "created-child", uid: newUid, parentUid: blockUid, string: prefix };
    });

    const run = queue.then(task, task).catch((error) => {
      console.error("[compass] insert relation word", error);
      return { ok: false, reason: "failed" };
    });
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function openInSidebar(uid, kind) {
    if (!uid) return;
    await currentApi()?.ui?.rightSidebar?.addWindow?.({
      window: { type: kind === "block" ? "block" : "outline", "block-uid": uid },
    });
  }

  async function openInMain(uid, kind) {
    const main = currentApi()?.ui?.mainWindow;
    if (!main || !uid) return;
    if (kind === "block") await main.openBlock({ block: { uid } });
    else await main.openPage({ page: { uid } });
  }

  function sidebarHas(uid) {
    try {
      return (currentApi()?.ui?.rightSidebar?.getWindows?.() ?? []).some((item) => (
        item?.["block-uid"] === uid || item?.["page-uid"] === uid
      ));
    } catch {
      return false;
    }
  }

  async function removeWindow(uid) {
    try {
      await currentApi()?.ui?.rightSidebar?.removeWindow?.({ window: { type: "outline", "block-uid": uid } });
    } catch (error) {
      console.error("[compass] sidecar", error);
    }
  }

  async function closeSidecar() {
    const current = sidecar;
    sidecar = null;
    if (current?.owned) await removeWindow(current.uid);
  }

  // Compass only removes a sidebar window it opened itself.
  async function syncSidecar(uid, enabled) {
    if (!alive) return;
    if (!enabled || !uid) {
      await closeSidecar();
      return;
    }
    if (sidecar?.uid === uid) return;
    await closeSidecar();
    if (sidebarHas(uid)) {
      sidecar = { uid, owned: false };
      return;
    }
    try {
      await currentApi()?.ui?.rightSidebar?.addWindow?.({ window: { type: "outline", "block-uid": uid } });
      sidecar = { uid, owned: true };
      if (!alive) await closeSidecar();
    } catch (error) {
      console.error("[compass] sidecar", error);
    }
  }

  function releaseSidecar() {
    sidecar = null;
  }

  // Rewrites the Name:: block behind one typed edge. Plans against a fresh pull of that block.
  function move({ sourceUid, fromAttribute, toAttribute, value, expectedString }) {
    const task = () => withLock(`compass:${currentGraphName()}:${sourceUid}`, async () => {
      const api = data();
      const source = sourceOf(pull(api, SOURCE, sourceUid));
      if (!source) return { ok: false, reason: "missing" };
      if (expectedString != null && source.string !== expectedString) return { ok: false, reason: "changed" };
      const newUid = currentApi()?.util?.generateUID?.();
      const plan = planMove({ source, fromAttribute, toAttribute, value, newUid });
      if (!plan.ops.length) return { ok: false, reason: plan.reason };
      if (plan.ops.some((op) => op.op === "create" && !op.uid)) return { ok: false, reason: "no-uid" };
      if (plan.ops.some((op) => hasForbiddenToken(op?.string))) return { ok: false, reason: "forbidden" };
      const proxyNames = proxyAttributeNames(api);
      const ownerUid = deriveBlockOwnerUid(api, sourceUid, proxyNames);
      for (const op of plan.ops) await applyOp(api, op);

      const fromLower = String(fromAttribute ?? "").trim().toLowerCase();
      const toLower = String(toAttribute ?? "").trim().toLowerCase();
      const freshSource = deriveSingleBlockAssertion(api, sourceUid, proxyNames);
      if (freshSource && freshSource.attribute.toLowerCase() === fromLower && assertionHasValue(freshSource, value)) {
        return { ok: false, reason: "unverified" };
      }
      const createdUid = plan.ops.find((op) => op.op === "create")?.uid ?? null;
      const freshTarget = deriveSingleBlockAssertion(api, createdUid ?? sourceUid, proxyNames);
      if (
        !freshTarget
        || freshTarget.attribute.toLowerCase() !== toLower
        || !assertionHasValue(freshTarget, value)
        || (ownerUid && freshTarget.entity?.uid !== ownerUid)
      ) {
        return { ok: false, reason: "unverified" };
      }
      return { ok: true, ops: plan.ops };
    });
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  // Numbers are capped presence marks (0 or 1), not true child counts.
  function childCounts(uids) {
    const api = currentApi()?.data;
    return queryChildCounts(api, uids);
  }

  // Content and mentions numbers are capped presence marks (0 or 1), not true counts.
  function neighborCounts(uid, modelSettings, hidden = null) {
    if (typeof uid !== "string" || !uid) return { north: 0, south: 0, west: 0, east: 0 };
    const api = currentApi()?.data;
    if (typeof api?.pull !== "function") return { north: 0, south: 0, west: 0, east: 0 };
    const pulled = pull(api, NEIGHBOR_COUNTS_PULL, uid);
    return neighborCountsFromPull(pulled, uid, modelSettings, hidden);
  }

  function dayStates(uids) {
    const api = currentApi()?.data;
    const clean = [];
    const seen = new Set();
    for (const uid of Array.isArray(uids) ? uids : []) {
      if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
      seen.add(uid);
      clean.push(uid);
    }
    if (!clean.length) return {};
    const states = Object.fromEntries(clean.map((uid) => [uid, { content: 0, mentions: 0 }]));
    if (typeof api?.pull_many === "function") {
      try {
        const results = api.pull_many(DAY_STATE_PULL, clean.map((uid) => [":block/uid", uid])) ?? [];
        for (let i = 0; i < clean.length; i += 1) {
          const raw = results[i];
          if (!raw) continue;
          states[clean[i]] = {
            content: asList(raw[":block/children"]).length > 0 ? 1 : 0,
            mentions: asList(raw[":block/_refs"]).length > 0 ? 1 : 0,
          };
        }
        return states;
      } catch (error) {
        console.error("[compass] day states", error);
        return {};
      }
    }
    if (typeof api?.pull !== "function") return {};
    try {
      for (const uid of clean) {
        const raw = api.pull(DAY_STATE_PULL, entityString(uid));
        if (!raw) continue;
        states[uid] = {
          content: asList(raw[":block/children"]).length > 0 ? 1 : 0,
          mentions: asList(raw[":block/_refs"]).length > 0 ? 1 : 0,
        };
      }
      return states;
    } catch (error) {
      console.error("[compass] day states", error);
      return {};
    }
  }

  function nearestDay(uid, direction) {
    const api = currentApi()?.data;
    if (!parseDayUid(uid) || (typeof api?.pull_many !== "function" && typeof api?.pull !== "function")) return null;
    const step = direction === 1 || direction === "next" || direction === "later"
      ? 1
      : (direction === -1 || direction === "previous" || direction === "prev" || direction === "earlier" ? -1 : 0);
    if (!step) return null;
    for (let windowIndex = 0; windowIndex < NEAREST_MAX_WINDOWS; windowIndex += 1) {
      const startUid = windowIndex === 0 ? uid : shiftDayUid(uid, step * windowIndex * NEAREST_WINDOW_DAYS);
      if (!startUid) return null;
      const candidates = shiftedRange(startUid, step, 1, NEAREST_WINDOW_DAYS);
      const counts = queryChildCounts(api, candidates);
      const foundUid = nearestWithContent(
        startUid,
        direction,
        (candidate) => (counts[candidate] ?? 0) > 0,
        { maxDays: NEAREST_WINDOW_DAYS },
      );
      if (foundUid) {
        const found = entityOf(pull(api, PAGE_META_PULL, foundUid));
        const date = parseDayUid(foundUid);
        if (found?.title) return { ...found, date };
        return { uid: foundUid, title: foundUid, date };
      }
    }
    return null;
  }

  function crossRows(uids) {
    const api = currentApi()?.data;
    const clean = [];
    const seen = new Set();
    for (const uid of Array.isArray(uids) ? uids : []) {
      if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
      seen.add(uid);
      clean.push(uid);
    }
    if (!clean.length || (typeof api?.pull_many !== "function" && typeof api?.pull !== "function")) return [];
    const pulled = pullMany(api, CROSS_PULL, clean);
    const rows = [];
    for (const suid of clean) {
      const raw = pulled.get(suid);
      if (!raw) continue;
      for (const child of asList(raw[":block/children"])) {
        for (const ref of asList(child?.[":block/refs"])) {
          const duid = ref?.[":block/uid"];
          if (typeof duid === "string" && duid) rows.push([suid, duid]);
        }
      }
    }
    return rows;
  }

  function findDrawingBlock(title) {
    const api = currentApi()?.data;
    if (typeof title !== "string" || !title.trim() || typeof api?.pull !== "function") return null;
    let pulled = null;
    try {
      pulled = api.pull(DRAWING_ON_PAGE_PULL, [":node/title", `Drawings/${title}`]);
    } catch (error) {
      console.error("[compass] drawing lookup", error);
      return null;
    }
    const children = [...asList(pulled?.[":block/children"])]
      .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
    for (const child of children) {
      const uid = child?.[":block/uid"];
      const string = child?.[":block/string"];
      if (typeof uid === "string" && uid && isDrawingBlockString(string)) return uid;
    }
    return null;
  }

  function writeAttribute({
    centerUid,
    attribute,
    title,
    targetUid,
    form,
    replaceSingle = false,
    where = "page",
  } = {}) {
    if (typeof centerUid !== "string" || !centerUid) return Promise.resolve({ ok: false, reason: "missing" });
    const attrName = typeof attribute === "string" ? attribute.trim() : "";
    if (!attrName) return Promise.resolve({ ok: false, reason: "attribute" });
    const attrLower = attrName.toLowerCase();
    const cleanTargetUid = typeof targetUid === "string" ? targetUid.trim() : "";
    const writeForm = form === "text" && !cleanTargetUid ? "text" : "ref";
    const valueTarget = cleanTargetUid
      ? { uid: cleanTargetUid }
      : (writeForm === "text" ? { text: String(title ?? "").trim() } : { title: String(title ?? "").trim() });
    const task = () => withLock(`compass:${currentGraphName()}:${centerUid}`, async () => {
      const api = data();
      const proxyNames = proxyAttributeNames(api);

      if (where === "today") {
        const dryRun = planAttributeWrite({ attribute: attrName, title, targetUid: cleanTargetUid || undefined, form: writeForm, existing: null });
        if (!dryRun.ops.length) return { ok: false, reason: dryRun.reason };
        if (dryRun.ops.some((op) => hasForbiddenToken(op?.string))) return { ok: false, reason: "forbidden" };

        const today = dailyPage(new Date());
        if (today.uid !== centerUid) {
          const ownerPulled = pull(api, ENTITY_PULL, centerUid);
          if (!ownerPulled) return { ok: false, reason: "missing" };
          let ownerRefString = "";
          if (typeof ownerPulled[":node/title"] === "string") {
            if (!linkableTitle(ownerPulled[":node/title"])) return { ok: false, reason: "title" };
            ownerRefString = `[[${ownerPulled[":node/title"]}]]`;
          } else if (typeof ownerPulled[":block/string"] === "string") {
            ownerRefString = `((${centerUid}))`;
          } else {
            return { ok: false, reason: "missing" };
          }

          let todayPulled = pull(api, OUTLINE_PULL, today.uid);
          if (!todayPulled || typeof todayPulled[":block/uid"] !== "string") {
            const createdUid = await createPage(today.title, today.uid);
            if (!createdUid) return { ok: false, reason: "missing" };
            todayPulled = pull(api, OUTLINE_PULL, createdUid);
          }
          const todayUid = typeof todayPulled?.[":block/uid"] === "string" ? todayPulled[":block/uid"] : today.uid;
          const todayTree = rawToTreeNode(todayPulled) ?? { uid: todayUid, children: [] };
          const holder = (todayTree.children ?? []).find((child) => singleRefTarget(child)?.uid === centerUid) ?? null;

          let holderUid;
          if (holder) {
            holderUid = holder.uid;
            const holderAssertions = deriveEntityAssertions(holder, { proxyNames });
            const existing = pickExistingAttribute(holderAssertions, attrLower, valueTarget);
            const plan = planAttributeWrite({ attribute: attrName, title, targetUid: cleanTargetUid || undefined, form: writeForm, existing });
            if (!plan.ops.length) return { ok: false, reason: plan.reason };
            if (plan.ops.some((op) => hasForbiddenToken(op?.string))) return { ok: false, reason: "forbidden" };
            if (existing != null) {
              const fresh = pull(api, GUARD_PULL, existing.uid);
              if (fresh && typeof fresh[":block/string"] === "string" && fresh[":block/string"] !== existing.string) {
                return { ok: false, reason: "changed" };
              }
            }
            let defaultParentUid = holder.uid;
            if (existing == null) {
              const metaChild = (holder.children ?? []).find(
                (child) => typeof child?.uid === "string"
                  && typeof child?.string === "string"
                  && parseAttribute(child.string)?.name === "roam/meta",
              );
              if (metaChild) defaultParentUid = metaChild.uid;
            }
            for (const op of plan.ops) {
              if (op.op === "create") {
                await applyOp(api, {
                  op: "create",
                  string: op.string,
                  parentUid: op.parentUid ?? defaultParentUid,
                  order: op.order ?? "last",
                });
              } else {
                await applyOp(api, op);
              }
            }
          } else {
            holderUid = currentApi()?.util?.generateUID?.();
            if (typeof holderUid !== "string" || !holderUid) return { ok: false, reason: "no-uid" };
            await applyOp(api, {
              op: "create",
              parentUid: todayUid,
              order: "last",
              uid: holderUid,
              string: ownerRefString,
            });
            try {
              for (const op of dryRun.ops) {
                await applyOp(api, {
                  op: "create",
                  string: op.string,
                  parentUid: holderUid,
                  order: "last",
                });
              }
            } catch (error) {
              console.error("[compass] write in today's note", error);
              const fresh = pull(api, CHILD_GUARD_PULL, holderUid);
              const untouched = Boolean(fresh)
                && fresh[":block/string"] === ownerRefString
                && asList(fresh[":block/children"]).length === 0;
              if (untouched) {
                try {
                  await applyOp(api, { op: "delete", uid: holderUid });
                } catch (deleteError) {
                  console.error("[compass] remove empty holder", deleteError);
                }
              }
              const left = pull(api, GUARD_PULL, holderUid);
              return { ok: false, reason: "failed", holderLeft: typeof left?.[":block/string"] === "string" };
            }
          }

          const holderPulled = pull(api, OUTLINE_PULL, holderUid);
          const holderTree = holderPulled ? rawToTreeNode(holderPulled) : null;
          const holderAfter = holderTree ? deriveEntityAssertions(holderTree, { proxyNames }) : [];
          const verified = holderAfter.some(
            (item) => item.attribute.toLowerCase() === attrLower
              && assertionHasValue(item, valueTarget)
              && item.entity?.uid === centerUid,
          );
          if (!verified) return { ok: false, reason: "unverified" };
          return { ok: true };
        }
      }

      const { pulled, assertions } = assertionsForEntity(api, centerUid, proxyNames, { includeHarcs: true });
      const existingCount = countValuesForAttr(assertions, attrLower);
      let existing = pickExistingAttribute(assertions, attrLower, valueTarget);
      if (replaceSingle === true && existingCount === 1) {
        const holding = assertions.find(
          (item) => typeof item?.attribute === "string" && item.attribute.toLowerCase() === attrLower
            && item.source?.uid && countValuesForAttr([item], attrLower) > 0,
        );
        if (holding) existing = holding.source;
      }
      const plan = planAttributeWrite({
        attribute: attrName,
        title,
        targetUid: cleanTargetUid || undefined,
        form: writeForm,
        replaceSingle: replaceSingle === true,
        hasMultipleValues: existingCount > 1,
        existing,
      });
      if (!plan.ops.length) return { ok: false, reason: plan.reason };
      if (plan.ops.some((op) => hasForbiddenToken(op?.string))) return { ok: false, reason: "forbidden" };

      const firstOp = plan.ops[0];
      let undo = null;
      if (firstOp.op === "update") {
        const expectedString = typeof firstOp.previousString === "string"
          ? firstOp.previousString
          : existing?.string;
        if (typeof expectedString === "string") {
          const fresh = pull(api, CHILD_GUARD_PULL, firstOp.uid);
          if (fresh && typeof fresh[":block/string"] === "string" && fresh[":block/string"] !== expectedString) {
            return { ok: false, reason: "changed" };
          }
          undo = {
            op: "update",
            uid: firstOp.uid,
            previousString: expectedString,
            writtenString: firstOp.string,
            hadChildren: asList(fresh?.[":block/children"]).length > 0,
          };
        }
      } else if (existing != null) {
        const fresh = pull(api, GUARD_PULL, existing.uid);
        if (fresh && typeof fresh[":block/string"] === "string" && fresh[":block/string"] !== existing.string) {
          return { ok: false, reason: "changed" };
        }
      }

      let defaultParentUid = centerUid;
      if (existing == null && pulled) {
        const direct = [...asList(pulled[":block/children"])]
          .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
        const metaBlock = direct.find(
          (child) => typeof child?.[":block/uid"] === "string"
            && typeof child?.[":block/string"] === "string"
            && parseAttribute(child[":block/string"])?.name === "roam/meta",
        );
        if (metaBlock) defaultParentUid = metaBlock[":block/uid"];
      }

      for (const op of plan.ops) {
        if (op.op === "create") {
          const newUid = op.uid ?? currentApi()?.util?.generateUID?.() ?? undefined;
          const createOp = {
            op: "create",
            string: op.string,
            parentUid: op.parentUid ?? defaultParentUid,
            order: op.order ?? "last",
          };
          if (typeof newUid === "string" && newUid) createOp.uid = newUid;
          await applyOp(api, createOp);
          if (!undo && createOp.uid) {
            undo = { op: "create", uid: createOp.uid, writtenString: op.string };
          }
        } else {
          await applyOp(api, { op: op.op, uid: op.uid, string: op.string });
        }
      }

      const after = assertionsForEntity(api, centerUid, proxyNames, { includeHarcs: false });
      const verified = after.assertions.some(
        (item) => item.attribute.toLowerCase() === attrLower && assertionHasValue(item, valueTarget),
      );
      if (!verified) return { ok: false, reason: "unverified" };
      if (replaceSingle !== true && form == null) return { ok: true };
      const afterCount = countValuesForAttr(after.assertions, attrLower);
      const action = existingCount === 0
        ? "created"
        : (replaceSingle === true && existingCount === 1 && firstOp.op === "update" ? "replaced" : "added");
      return { ok: true, action, count: afterCount, undo };
    });
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function undoAttributeWrite(undo) {
    if (!undo || typeof undo !== "object" || typeof undo.uid !== "string" || !undo.uid) {
      return Promise.resolve({ ok: false, reason: "missing" });
    }
    const task = () => withLock(`compass:${currentGraphName()}:${undo.uid}`, async () => {
      const api = data();
      const fresh = pull(api, CHILD_GUARD_PULL, undo.uid);
      if (!fresh || typeof fresh[":block/string"] !== "string") {
        return { ok: false, reason: "missing" };
      }
      if (typeof undo.writtenString === "string" && fresh[":block/string"] !== undo.writtenString) {
        return { ok: false, reason: "changed" };
      }
      if (undo.op === "update") {
        if (typeof undo.previousString !== "string") return { ok: false, reason: "invalid" };
        if (typeof undo.hadChildren === "boolean" && (asList(fresh[":block/children"]).length > 0) !== undo.hadChildren) {
          return { ok: false, reason: "changed" };
        }
        if (hasForbiddenToken(undo.previousString)) return { ok: false, reason: "forbidden" };
        await applyOp(api, { op: "update", uid: undo.uid, string: undo.previousString });
        const verify = pull(api, GUARD_PULL, undo.uid);
        if (!verify || verify[":block/string"] !== undo.previousString) {
          return { ok: false, reason: "unverified" };
        }
        return { ok: true };
      }
      if (undo.op === "create") {
        if (Array.isArray(fresh[":block/children"]) && fresh[":block/children"].length) {
          return { ok: false, reason: "changed" };
        }
        await applyOp(api, { op: "delete", uid: undo.uid });
        const verify = pull(api, GUARD_PULL, undo.uid);
        if (verify && typeof verify[":block/string"] === "string") {
          return { ok: false, reason: "unverified" };
        }
        return { ok: true };
      }
      return { ok: false, reason: "invalid" };
    });
    const run = queue.then(task, task).catch((error) => {
      console.error("[compass] undo attribute write", error);
      return { ok: false, reason: "failed" };
    });
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function drawingRows(centreUid, refUids) {
    const api = currentApi()?.data;
    if (typeof api?.pull_many !== "function" && typeof api?.pull !== "function") return [];
    const wants = [];
    const seen = new Set();
    const add = (uid) => {
      if (typeof uid !== "string" || !uid || seen.has(uid)) return;
      seen.add(uid);
      wants.push(uid);
    };
    add(centreUid);
    for (const uid of refUids || []) add(uid);
    if (!wants.length) return [];
    const pulled = pullMany(api, DRAWING_REF_PULL, wants);
    const byUid = new Map();
    const record = (block, want) => {
      const uid = block?.[":block/uid"];
      const string = block?.[":block/string"];
      if (typeof uid !== "string" || !uid || uid === centreUid) return;
      if (typeof string !== "string" || !string.includes("excalidraw")) return;
      let item = byUid.get(uid);
      if (!item) {
        if (byUid.size >= 80) return;
        item = { uid, refs: [], editTime: Number(block[":edit/time"]) || 0, title: uid };
        byUid.set(uid, item);
      }
      if (!item.refs.includes(want)) item.refs.push(want);
      const edit = Number(block[":edit/time"]) || 0;
      if (edit > item.editTime) item.editTime = edit;
    };
    const cappedWants = new Set();
    for (const want of wants) {
      const raw = pulled.get(want);
      if (!raw) continue;
      const refs = asList(raw[":block/_refs"]);
      if (refs.length >= PULL_DEFAULT_LIMIT) cappedWants.add(want);
      for (const block of refs) record(block, want);
    }
    if (cappedWants.size > 0 && typeof api?.pull === "function") {
      let excalPage = null;
      try {
        excalPage = api.pull(EXCALIDRAW_FALLBACK_PULL, [":node/title", "excalidraw"]);
      } catch (error) {
        console.error("[compass] related drawings fallback", error);
        excalPage = null;
      }
      for (const block of asList(excalPage?.[":block/_refs"])) {
        for (const ref of asList(block?.[":block/refs"])) {
          const refUid = ref?.[":block/uid"];
          if (typeof refUid === "string" && cappedWants.has(refUid)) {
            record(block, refUid);
          }
        }
      }
    }
    return [...byUid.values()];
  }

  function recents() {
    const api = currentApi()?.data;
    if (!api?.q) return { pages: [], drawings: [] };
    const ask = (query, label) => {
      try {
        const rows = api.q(query) ?? [];
        return Array.isArray(rows) ? rows : [];
      } catch (error) {
        console.error(label, error);
        return [];
      }
    };
    const pages = [];
    for (const row of ask(RECENT_PAGES_QUERY, "[compass] recents pages failed")) {
      if (!Array.isArray(row)) continue;
      const [uid, title, edit, create] = row;
      if (typeof uid !== "string" || !uid || typeof title !== "string") continue;
      if (!Number.isFinite(edit) || !Number.isFinite(create)) continue;
      pages.push({ uid, title, editTime: edit, createTime: create });
    }
    const candidates = [];
    for (const row of ask(RECENT_DRAWINGS_QUERY, "[compass] recents drawings failed")) {
      if (!Array.isArray(row)) continue;
      const [uid, edit] = row;
      if (typeof uid !== "string" || !uid || !Number.isFinite(edit)) continue;
      candidates.push({ uid, editTime: edit });
    }
    candidates.sort((a, b) => b.editTime - a.editTime);
    const drawings = [];
    for (const item of candidates.slice(0, 8)) {
      let title = "Drawing";
      try {
        const pulled = api.pull?.("[:block/string]", entityString(item.uid));
        const named = drawingTitle(pulled?.[":block/string"]);
        if (named) title = named;
      } catch (error) {
        console.error("[compass] recents drawing pull failed", error);
      }
      drawings.push({ uid: item.uid, editTime: item.editTime, title });
    }
    return { pages, drawings };
  }

  function entity(uid) {
    if (typeof uid !== "string" || !uid) return null;
    const api = currentApi()?.data;
    if (typeof api?.pull !== "function") return null;
    try {
      const pulled = api.pull(ENTITY_PULL, entityString(uid));
      if (!pulled) return null;
      const resolvedUid = typeof pulled[":block/uid"] === "string" && pulled[":block/uid"] ? pulled[":block/uid"] : uid;
      if (typeof pulled[":node/title"] === "string") {
        return { uid: resolvedUid, kind: "page", title: pulled[":node/title"] };
      }
      if (typeof pulled[":block/string"] === "string") {
        const string = pulled[":block/string"];
        const refs = refsMapFromRaw(pulled);
        return { uid: resolvedUid, kind: "block", title: drawingTitle(string) ?? plainText(string, 90, { refs, selfUid: resolvedUid }) };
      }
      return null;
    } catch (error) {
      console.error("[compass] entity", error);
      return null;
    }
  }

  function findPageByTitle(title) {
    if (typeof title !== "string" || !title) return null;
    const api = currentApi()?.data;
    if (typeof api?.pull !== "function") return null;
    const found = pageByTitle(api, title);
    if (!found || typeof found.uid !== "string" || typeof found.title !== "string") return null;
    return { uid: found.uid, title: found.title };
  }

  async function createPage(title, uid) {
    if (typeof title !== "string" || !title.trim()) return null;
    try {
      const existing = findPageByTitle(title);
      if (existing?.uid) return existing.uid;
      const root = currentApi();
      const create = root?.data?.page?.create;
      const explicitUid = typeof uid === "string" ? uid.trim() : "";
      const targetUid = explicitUid || root?.util?.generateUID?.();
      if (typeof create !== "function" || typeof targetUid !== "string" || !targetUid) return null;
      await create({ page: { title, uid: targetUid } });
      return targetUid;
    } catch (error) {
      console.error("[compass] create page", error);
      return null;
    }
  }

  function renamePage(uid, nextTitle) {
    if (typeof uid !== "string" || !uid) return Promise.resolve({ ok: false, reason: "missing" });
    if (parseDayUid(uid)) return Promise.resolve({ ok: false, reason: "daily" });
    const clean = typeof nextTitle === "string" ? nextTitle.trim() : "";
    if (!clean) return Promise.resolve({ ok: false, reason: "empty" });
    if (hasForbiddenToken(clean)) return Promise.resolve({ ok: false, reason: "forbidden" });
    const task = () => withLock(`compass:${currentGraphName()}:${uid}`, async () => {
      try {
        const api = currentApi()?.data;
        if (typeof api?.pull !== "function") return { ok: false, reason: "unavailable" };
        const current = pull(api, PAGE_META_PULL, uid);
        if (!current || typeof current[":node/title"] !== "string") return { ok: false, reason: "missing" };
        if (isReadOnlyAttribute(current[":node/title"]) || isReadOnlyAttribute(clean)) {
          return { ok: false, reason: "reserved" };
        }
        if (current[":node/title"] === clean) return { ok: true, unchanged: true, title: clean };
        const existing = pageByTitle(api, clean);
        if (existing && existing.uid !== uid) return { ok: false, reason: "exists" };
        const update = api?.page?.update;
        if (typeof update !== "function") return { ok: false, reason: "unavailable" };
        await update({ page: { uid, title: clean } });
        const after = pull(api, PAGE_META_PULL, uid);
        const actual = typeof after?.[":node/title"] === "string" ? after[":node/title"] : null;
        if (actual !== clean) return { ok: false, reason: "unverified", title: actual ?? current[":node/title"] };
        return { ok: true, title: actual };
      } catch (error) {
        console.error("[compass] rename page", error);
        return { ok: false, reason: "failed" };
      }
    });
    const run = queue.then(task, task).catch((error) => {
      console.error("[compass] rename page", error);
      return { ok: false, reason: "failed" };
    });
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function canMount() {
    const components = currentApi()?.ui?.components;
    return typeof components?.renderPage === "function"
      && typeof components?.renderBlock === "function"
      && typeof components?.unmountNode === "function";
  }

  function mountPage(el, uid) {
    if (!canMount()) return Promise.resolve({ ok: false, reason: "unavailable" });
    if (!el || typeof uid !== "string" || !uid) return Promise.resolve({ ok: false, reason: "invalid" });
    try {
      const result = currentApi().ui.components.renderPage({ uid, el, "hide-mentions?": true });
      if (result && typeof result.then === "function") {
        return result.then(
          () => ({ ok: true }),
          (error) => {
            console.error("[compass] mount page", error);
            return { ok: false, reason: error?.message ? String(error.message) : "failed" };
          },
        );
      }
      return Promise.resolve({ ok: true });
    } catch (error) {
      console.error("[compass] mount page", error);
      return Promise.resolve({ ok: false, reason: error?.message ? String(error.message) : "failed" });
    }
  }

  function mountBlock(el, uid) {
    if (!canMount()) return Promise.resolve({ ok: false, reason: "unavailable" });
    if (!el || typeof uid !== "string" || !uid) return Promise.resolve({ ok: false, reason: "invalid" });
    try {
      const result = currentApi().ui.components.renderBlock({ uid, el, "zoom-path?": true });
      if (result && typeof result.then === "function") {
        return result.then(
          () => ({ ok: true }),
          (error) => {
            console.error("[compass] mount block", error);
            return { ok: false, reason: error?.message ? String(error.message) : "failed" };
          },
        );
      }
      return Promise.resolve({ ok: true });
    } catch (error) {
      console.error("[compass] mount block", error);
      return Promise.resolve({ ok: false, reason: error?.message ? String(error.message) : "failed" });
    }
  }

  function unmount(el) {
    const components = currentApi()?.ui?.components;
    if (typeof components?.unmountNode !== "function") return Promise.resolve({ ok: false, reason: "unavailable" });
    if (!el) return Promise.resolve({ ok: false, reason: "invalid" });
    try {
      const result = components.unmountNode({ el });
      if (result && typeof result.then === "function") {
        return result.then(
          () => ({ ok: true }),
          (error) => {
            console.error("[compass] unmount", error);
            return { ok: false, reason: error?.message ? String(error.message) : "failed" };
          },
        );
      }
      return Promise.resolve({ ok: true });
    } catch (error) {
      console.error("[compass] unmount", error);
      return Promise.resolve({ ok: false, reason: error?.message ? String(error.message) : "failed" });
    }
  }

  function dailyPage(date) {
    let target = date instanceof Date ? date : new Date(date ?? Date.now());
    if (Number.isNaN(target.getTime())) target = new Date();
    const fallbackUid = `${pad(target.getMonth() + 1)}-${pad(target.getDate())}-${target.getFullYear()}`;
    const util = currentApi()?.util;
    let uid = fallbackUid;
    if (typeof util?.dateToPageUid === "function") {
      try {
        const made = util.dateToPageUid(target);
        if (typeof made === "string" && made) uid = made;
      } catch (error) {
        console.error("[compass] daily page", error);
      }
    }
    let title = uid;
    if (typeof util?.dateToPageTitle === "function") {
      try {
        const named = util.dateToPageTitle(target);
        if (typeof named === "string" && named) title = named;
      } catch (error) {
        console.error("[compass] daily page", error);
      }
    }
    return { uid, title };
  }

  function pageAttributes(uids) {
    if (!Array.isArray(uids)) return {};
    const api = currentApi()?.data;
    if (typeof api?.pull !== "function") return {};
    const clean = [];
    const seen = new Set();
    for (const uid of uids) {
      if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
      seen.add(uid);
      clean.push(uid);
      if (clean.length >= PAGE_ATTRIBUTES_CAP) break;
    }
    const out = {};
    if (!clean.length) return out;
    const proxyNames = proxyAttributeNames(api);

    const pulledByUid = new Map();
    if (typeof api.pull_many === "function") {
      const batch = pullMany(api, PAGE_ATTRIBUTES_PULL, clean);
      for (const uid of clean) pulledByUid.set(uid, batch.get(uid) ?? null);
    } else {
      for (const uid of clean) {
        try {
          pulledByUid.set(uid, api.pull(PAGE_ATTRIBUTES_PULL, entityString(uid)) ?? null);
        } catch (error) {
          console.error("[compass] page attributes", error);
          pulledByUid.set(uid, null);
        }
      }
    }

    const proxyChildUids = [];
    const singleRefByPage = new Map();
    const allSingleRefUids = [];
    for (const uid of clean) {
      const pulled = pulledByUid.get(uid);
      if (!pulled) continue;
      for (const child of asList(pulled[":block/children"])) {
        const cUid = child?.[":block/uid"];
        const cStr = child?.[":block/string"];
        if (typeof cUid === "string" && cUid && typeof cStr === "string") {
          const parsed = parseAttribute(cStr);
          if (parsed && isProxyAttribute(parsed.name, proxyNames)) proxyChildUids.push(cUid);
        }
      }
      const target = typeof pulled[":node/title"] === "string"
        ? { uid, title: pulled[":node/title"] }
        : { uid };
      const { refCandidates } = scanBacklinkCandidates(pulled[":block/_refs"], target, proxyNames);
      const singleRefs = refCandidates.filter((c) => c.isSingleRef);
      if (singleRefs.length) {
        singleRefByPage.set(uid, singleRefs.map((c) => c.uid));
        for (const c of singleRefs) allSingleRefUids.push(c.uid);
      }
    }

    const proxySubtrees = proxyChildUids.length ? pullMany(api, OUTLINE_PULL, proxyChildUids) : new Map();
    let singleRefSubtrees = new Map();
    if (allSingleRefUids.length) {
      const candMap = pullMany(api, REF_CANDIDATE_PULL, allSingleRefUids);
      const withChildren = attributeHolderUids(candMap, allSingleRefUids);
      if (withChildren.length) singleRefSubtrees = pullMany(api, OUTLINE_PULL, withChildren);
    }

    for (const uid of clean) {
      const attrs = {};
      out[uid] = attrs;
      const pulled = pulledByUid.get(uid);
      if (!pulled) continue;

      const seenSourceUids = new Set();
      const pushValue = (name, value) => {
        if (!name || !value) return;
        const key = name.toLowerCase();
        let entry = attrs[key];
        if (!entry) {
          entry = { name, values: [] };
          attrs[key] = entry;
        }
        entry.values.push(value);
      };

      for (const harc of asList(pulled[":harc/_e"])) {
        const name = attributeOf(harc);
        if (!name) continue;
        const source = asList(harc[":harc/a-source"])[0];
        const srcUid = source?.[":block/uid"];
        if (typeof srcUid === "string" && srcUid) seenSourceUids.add(srcUid);
        const key = name.toLowerCase();
        if (!attrs[key]) attrs[key] = { name, values: [] };
        for (const raw of asList(harc[":harc/v"])) {
          const value = attributeValueOf(raw, source);
          if (value) attrs[key].values.push(value);
        }
      }

      const entityObj = typeof pulled[":block/string"] === "string"
        ? { uid, string: pulled[":block/string"] }
        : { uid, title: typeof pulled[":node/title"] === "string" ? pulled[":node/title"] : "" };
      const rootTree = spliceProxySubtrees(buildRootTree(entityObj, pulled), proxySubtrees, proxyNames);
      const derivedDirect = deriveEntityAssertions(rootTree, { proxyNames });
      const derivedExternal = [];
      for (const refUid of singleRefByPage.get(uid) ?? []) {
        const raw = singleRefSubtrees.get(refUid);
        if (!raw) continue;
        const treeNode = ensureTargetRef(rawToTreeNode(raw), entityObj);
        for (const assertion of deriveEntityAssertions(treeNode, { proxyNames })) {
          if (assertion.entity?.uid === uid) derivedExternal.push(assertion);
        }
      }
      derivedExternal.sort((a, b) => (a.source.uid < b.source.uid ? -1 : a.source.uid > b.source.uid ? 1 : 0));

      for (const assertion of [...derivedDirect, ...derivedExternal]) {
        const srcUid = assertion.source?.uid;
        if (srcUid && seenSourceUids.has(srcUid)) continue;
        if (srcUid) seenSourceUids.add(srcUid);
        const key = assertion.attribute.toLowerCase();
        if (!attrs[key]) attrs[key] = { name: assertion.attribute, values: [] };
        for (const val of assertion.values) {
          pushValue(assertion.attribute, derivedPageAttrValue(val, assertion.source));
        }
      }
    }
    return out;
  }

  function blockStrings(uids) {
    if (!Array.isArray(uids)) return {};
    const api = currentApi()?.data;
    if (typeof api?.pull_many !== "function" && typeof api?.pull !== "function") return {};
    const clean = [];
    const seen = new Set();
    for (const uid of uids) {
      if (typeof uid !== "string" || !uid || seen.has(uid)) continue;
      seen.add(uid);
      clean.push(uid);
      if (clean.length >= BLOCK_STRINGS_CAP) break;
    }
    const out = {};
    if (!clean.length) return out;
    if (typeof api.pull_many === "function") {
      try {
        const results = api.pull_many(BLOCK_STRINGS_PULL, clean.map((uid) => [":block/uid", uid])) ?? [];
        for (let i = 0; i < clean.length; i += 1) {
          const string = results[i]?.[":block/string"];
          if (typeof string === "string") out[clean[i]] = string;
        }
        return out;
      } catch (error) {
        console.error("[compass] block strings", error);
        return out;
      }
    }
    for (const uid of clean) {
      let pulled = null;
      try {
        pulled = api.pull(BLOCK_STRINGS_PULL, entityString(uid));
      } catch (error) {
        console.error("[compass] block strings", error);
        continue;
      }
      const string = pulled?.[":block/string"];
      if (typeof string !== "string") continue;
      out[uid] = string;
    }
    return out;
  }

  function applyPlan({ lockUid, guards = [], ops = [], verify = null } = {}) {
    const key = typeof lockUid === "string" && lockUid ? lockUid : "plan";
    const task = () => withLock(`compass:${currentGraphName()}:${key}`, async () => {
      try {
        if (!Array.isArray(ops) || !ops.length) return { ok: false, reason: "empty" };
        if (ops.some((op) => hasForbiddenToken(op?.string))) return { ok: false, reason: "forbidden" };
        const api = currentApi()?.data;
        if (!api) return { ok: false, reason: "unavailable" };
        const guardList = asList(guards);
        if (guardList.length && typeof api.pull !== "function") return { ok: false, reason: "unavailable" };
        for (const item of guardList) {
          if (typeof item?.uid !== "string" || !item.uid) return { ok: false, reason: "missing" };
          const pulled = pull(api, item.noChildren === true ? CHILD_GUARD_PULL : GUARD_PULL, item.uid);
          if (!pulled || typeof pulled[":block/string"] !== "string") return { ok: false, reason: "missing" };
          if (pulled[":block/string"] !== item.string) return { ok: false, reason: "changed" };
          if (item.noChildren === true && asList(pulled[":block/children"]).length) return { ok: false, reason: "changed" };
        }
        const prepared = [];
        for (const raw of ops) {
          if (!raw || typeof raw !== "object") return { ok: false, reason: "invalid" };
          const op = { ...raw };
          if (op.op === "create" && !op.uid) {
            const uid = currentApi()?.util?.generateUID?.();
            if (typeof uid !== "string" || !uid) return { ok: false, reason: "no-uid" };
            op.uid = uid;
          }
          prepared.push(op);
        }
        for (const op of prepared) await applyOp(api, op);

        if (verify && typeof api.pull === "function") {
          const proxyNames = proxyAttributeNames(api);
          if (verify.kind === "unlink") {
            const fresh = deriveSingleBlockAssertion(api, verify.sourceUid, proxyNames);
            const attrLower = String(verify.attribute ?? "").trim().toLowerCase();
            if (fresh && fresh.attribute.toLowerCase() === attrLower && assertionHasValue(fresh, verify.value)) {
              return { ok: false, reason: "unverified" };
            }
          } else if (verify.kind === "flip") {
            const freshOld = deriveSingleBlockAssertion(api, verify.sourceUid, proxyNames);
            const attrLower = String(verify.attribute ?? "").trim().toLowerCase();
            if (freshOld && freshOld.attribute.toLowerCase() === attrLower && assertionHasValue(freshOld, verify.value)) {
              return { ok: false, reason: "unverified" };
            }
            const afterTarget = assertionsForEntity(api, verify.targetOwnerUid, proxyNames, { includeHarcs: false });
            const invLower = String(verify.inverse ?? "").trim().toLowerCase();
            const hasNew = afterTarget.assertions.some(
              (item) => item.attribute.toLowerCase() === invLower && assertionHasValue(item, verify.owner),
            );
            if (!hasNew) return { ok: false, reason: "unverified" };
          } else if (verify.kind === "facet-set") {
            const checkUid = verify.targetUid ?? prepared.find((op) => op.op === "create")?.uid ?? null;
            if (checkUid && typeof verify.expectedString === "string") {
              const readBack = pull(api, GUARD_PULL, checkUid);
              if (!readBack || readBack[":block/string"] !== verify.expectedString) {
                return { ok: false, reason: "unverified" };
              }
            }
            if (typeof verify.entityUid === "string" && verify.entityUid && typeof verify.attribute === "string" && typeof verify.expectedValue === "string") {
              const after = assertionsForEntity(api, verify.entityUid, proxyNames, { includeHarcs: false });
              const attrLower = verify.attribute.trim().toLowerCase();
              const expectedVal = verify.expectedValue.trim();
              const hasValue = after.assertions.some((item) => (
                item.attribute.toLowerCase() === attrLower
                && (item.values ?? []).some((val) => (
                  val?.title === expectedVal || val?.text === expectedVal || val?.string === expectedVal
                ))
              ));
              if (!hasValue) return { ok: false, reason: "unverified" };
            }
          } else if (verify.kind === "facet-undo") {
            const checkUid = verify.uid;
            if (verify.mode === "create") {
              const readBack = checkUid ? pull(api, GUARD_PULL, checkUid) : null;
              if (readBack && typeof readBack[":block/string"] === "string") {
                return { ok: false, reason: "unverified" };
              }
            } else if (verify.mode === "update" && checkUid && typeof verify.expectedString === "string") {
              const readBack = pull(api, GUARD_PULL, checkUid);
              if (!readBack || readBack[":block/string"] !== verify.expectedString) {
                return { ok: false, reason: "unverified" };
              }
            }
          }
        }
        return { ok: true, ops: prepared };
      } catch (error) {
        console.error("[compass] apply plan", error);
        return { ok: false, reason: "failed" };
      }
    });
    const run = queue.then(task, task).catch((error) => {
      console.error("[compass] apply plan", error);
      return { ok: false, reason: "failed" };
    });
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  function attributeInfo(pageUid, attribute) {
    const target = typeof attribute === "string" ? attribute.trim().toLowerCase() : "";
    if (typeof pageUid !== "string" || !pageUid || !target) return { blocks: [], metaBlockUid: null };
    try {
      const api = currentApi()?.data;
      if (typeof api?.pull !== "function") return { blocks: [], metaBlockUid: null };
      const proxyNames = proxyAttributeNames(api);
      const { pulled, assertions } = assertionsForEntity(api, pageUid, proxyNames, { includeHarcs: true });
      const blocks = assertions
        .filter((item) => typeof item?.attribute === "string" && item.attribute.toLowerCase() === target && item.source?.uid)
        .map((item) => ({
          uid: item.source.uid,
          string: item.source.string,
          order: Number.isFinite(item.source.order) ? item.source.order : null,
          parentUid: item.source.parentUid ?? null,
          children: (item.source.children ?? []).map((child) => ({
            uid: child.uid,
            string: child.string,
            order: Number.isFinite(child.order) ? child.order : 0,
          })),
        }));
      let metaBlockUid = null;
      if (pulled) {
        const direct = [...asList(pulled[":block/children"])]
          .sort((a, b) => (a?.[":block/order"] ?? 0) - (b?.[":block/order"] ?? 0));
        const metaBlock = direct.find(
          (child) => typeof child?.[":block/uid"] === "string"
            && typeof child?.[":block/string"] === "string"
            && parseAttribute(child[":block/string"])?.name === "roam/meta",
        );
        if (metaBlock) metaBlockUid = metaBlock[":block/uid"];
      }
      return { blocks, metaBlockUid };
    } catch (error) {
      console.error("[compass] attribute info", error);
      return { blocks: [], metaBlockUid: null };
    }
  }

  function visibleRelations(uids) {
    const api = currentApi()?.data;
    if (!Array.isArray(uids) || typeof api?.pull !== "function") return [];
    const clean = [];
    const visibleSet = new Set();
    for (const uid of uids) {
      if (typeof uid !== "string" || !uid || visibleSet.has(uid)) continue;
      visibleSet.add(uid);
      clean.push(uid);
      if (clean.length >= VISIBLE_RELATIONS_CAP) break;
    }
    if (clean.length < 2) return [];
    const proxyNames = proxyAttributeNames(api);
    const pulledMap = pullMany(api, VISIBLE_RELATIONS_PULL, clean);

    const proxyChildUids = [];
    for (const uid of clean) {
      const pulled = pulledMap.get(uid);
      if (!pulled) continue;
      for (const child of asList(pulled[":block/children"])) {
        const cUid = child?.[":block/uid"];
        const cStr = child?.[":block/string"];
        if (typeof cUid === "string" && cUid && typeof cStr === "string") {
          const parsed = parseAttribute(cStr);
          if (parsed && isProxyAttribute(parsed.name, proxyNames)) proxyChildUids.push(cUid);
        }
      }
    }
    const proxySubtrees = proxyChildUids.length ? pullMany(api, OUTLINE_PULL, proxyChildUids) : new Map();

    const out = [];
    for (const uid of clean) {
      const pulled = pulledMap.get(uid);
      if (!pulled) continue;
      const seenSourceUids = new Set();
      const typedPairs = new Set();

      for (const harc of asList(pulled[":harc/_e"])) {
        const attribute = attributeOf(harc);
        if (!attribute) continue;
        const srcUid = asList(harc[":harc/a-source"])[0]?.[":block/uid"];
        if (typeof srcUid === "string" && srcUid) seenSourceUids.add(srcUid);
        for (const val of asList(harc[":harc/v"])) {
          const targetUid = val?.[":block/uid"];
          if (typeof targetUid === "string" && targetUid && targetUid !== uid && visibleSet.has(targetUid)) {
            const key = `${targetUid}\0${attribute.toLowerCase()}`;
            if (!typedPairs.has(key)) {
              typedPairs.add(key);
              out.push({ source: uid, target: targetUid, kind: "typed", attribute });
            }
          }
        }
      }

      const entityObj = typeof pulled[":block/string"] === "string"
        ? { uid, string: pulled[":block/string"] }
        : { uid, title: typeof pulled[":node/title"] === "string" ? pulled[":node/title"] : "" };
      const rootTree = spliceProxySubtrees(buildRootTree(entityObj, pulled), proxySubtrees, proxyNames);
      const derived = deriveEntityAssertions(rootTree, { proxyNames });
      for (const assertion of derived) {
        const srcUid = assertion.source?.uid;
        if (srcUid && seenSourceUids.has(srcUid)) continue;
        if (srcUid) seenSourceUids.add(srcUid);
        for (const val of assertion.values ?? []) {
          const targetUid = val?.uid;
          if (typeof targetUid === "string" && targetUid && targetUid !== uid && visibleSet.has(targetUid)) {
            const key = `${targetUid}\0${assertion.attribute.toLowerCase()}`;
            if (!typedPairs.has(key)) {
              typedPairs.add(key);
              out.push({ source: uid, target: targetUid, kind: "typed", attribute: assertion.attribute });
            }
          }
        }
      }

      const walkPlain = (nodes) => {
        for (const node of nodes ?? []) {
          if (!node || typeof node.string !== "string") continue;
          const isAttr = Boolean(parseAttribute(node.string));
          if (!isAttr) {
            for (const ref of node.refs ?? []) {
              const targetUid = ref?.uid;
              if (typeof targetUid === "string" && targetUid && targetUid !== uid && visibleSet.has(targetUid)) {
                out.push({ source: uid, target: targetUid, kind: "link", attribute: null });
              }
            }
          }
          if (Array.isArray(node.children) && node.children.length) walkPlain(node.children);
        }
      };
      walkPlain(rootTree.children);
    }
    return out;
  }

  function attributeBlock(pageUid, attribute) {
    const target = typeof attribute === "string" ? attribute.trim().toLowerCase() : "";
    if (typeof pageUid !== "string" || !pageUid || !target) return null;
    try {
      const api = currentApi()?.data;
      if (typeof api?.pull !== "function") return null;
      const proxyNames = proxyAttributeNames(api);
      const { assertions } = assertionsForEntity(api, pageUid, proxyNames, { includeHarcs: true });
      const found = pickExistingAttribute(assertions, target);
      if (!found) return null;
      return {
        uid: found.uid,
        string: found.string,
        children: (found.children ?? []).map((item) => ({
          uid: item.uid,
          string: item.string,
          order: Number.isFinite(item.order) ? item.order : 0,
        })),
      };
    } catch (error) {
      console.error("[compass] attribute block", error);
      return null;
    }
  }

  function sourceBlock(uid) {
    if (typeof uid !== "string" || !uid) return null;
    try {
      const api = currentApi()?.data;
      if (typeof api?.pull !== "function") return null;
      const node = pull(api, SOURCE_BLOCK_PULL, uid);
      const blockUid = node?.[":block/uid"];
      if (typeof blockUid !== "string" || !blockUid || typeof node[":block/string"] !== "string") return null;
      const parentUid = asList(node[":block/_children"])[0]?.[":block/uid"];
      const children = asList(node[":block/children"])
        .map((child) => {
          const childUid = child?.[":block/uid"];
          const childString = child?.[":block/string"];
          if (typeof childUid !== "string" || !childUid || typeof childString !== "string") return null;
          const childCount = asList(child[":block/children"])
            .filter((grand) => typeof grand?.[":block/uid"] === "string" && grand[":block/uid"])
            .length;
          return {
            uid: childUid,
            string: childString,
            order: Number.isFinite(child[":block/order"]) ? child[":block/order"] : 0,
            childCount,
          };
        })
        .filter(Boolean)
        .sort(byOrder);
      return {
        uid: blockUid,
        string: node[":block/string"],
        order: Number.isFinite(node[":block/order"]) ? node[":block/order"] : null,
        parentUid: typeof parentUid === "string" ? parentUid : null,
        children,
      };
    } catch (error) {
      console.error("[compass] source block", error);
      return null;
    }
  }

  lifecycle.add(() => closeSidecar());
  lifecycle.add(() => unwatch());
  lifecycle.add(() => { alive = false; });

  const can = Object.freeze({
    write: true,
    sidebar: true,
    mount: true,
    boards: true,
    drawings: true,
    scan: true,
    export: true,
  });

  return {
    can,
    snapshot,
    watch,
    unwatch,
    titles,
    recents,
    openPageUid,
    mainUid: currentMainUid,
    focusedBlock,
    focusedBlockLocation,
    setBlockFocus,
    blockInfo,
    attributeUsage,
    typeUsage,
    insertRelationWord,
    openInSidebar,
    openInMain,
    syncSidecar,
    releaseSidecar,
    closeSidecar,
    move,
    childCounts,
    neighborCounts,
    dayStates,
    nearestDay,
    crossRows,
    findDrawingBlock,
    writeAttribute,
    undoAttributeWrite,
    drawingRows,
    entity,
    pageByTitle: findPageByTitle,
    createPage,
    renamePage,
    canMount,
    mountPage,
    mountBlock,
    unmount,
    dailyPage,
    pageAttributes,
    blockStrings,
    applyPlan,
    attributeBlock,
    attributeInfo,
    visibleRelations,
    sourceBlock,
    graphName: currentGraphName,
    blockContextMenu() {
      return currentApi()?.ui?.blockContextMenu ?? null;
    },
  };
}

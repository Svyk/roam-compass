// Read-only static host backed by a frozen interactive export pack.
// Every write method and Roam side effect is intentionally absent.

import { formatDayUid, nearestWithContent, parseDayUid, shiftDayUid, yearAgoUid } from "../model/calendar.js";
import { buildNeighborhood, typedParentUids } from "../model/neighborhood.js";
import { daysOfPeriod, formatPeriod, monthsOfYear, parsePeriodTitle, periodsOfDay, weeksOfMonth } from "../model/periodic.js";
import { scanRefs } from "../model/text.js";

const STATIC_CAPABILITIES = Object.freeze({
  write: false,
  sidebar: false,
  mount: false,
  boards: false,
  drawings: false,
  scan: false,
  export: false,
});

const MAX_NEAREST_DAYS = 372;
const VISIBLE_RELATIONS_CAP = 320;
const COUNT_SIDES = Object.freeze(["north", "south", "west", "east"]);

function adjacentDayUids(uid) {
  if (!parseDayUid(uid)) return null;
  return {
    previous: shiftDayUid(uid, -1),
    next: shiftDayUid(uid, 1),
  };
}

function pageEntity(page) {
  if (!page) return null;
  const out = { uid: page.uid, title: page.title };
  if (Number.isFinite(page.editTime)) out.editTime = page.editTime;
  if (Number.isFinite(page.createTime)) out.createTime = page.createTime;
  return out;
}

export function createStaticHost(pack) {
  const safePack = pack && typeof pack === "object" ? pack : {};
  const pages = Array.isArray(safePack.pages) ? safePack.pages : [];
  const relations = Array.isArray(safePack.relations) ? safePack.relations : [];
  const coMentions = Array.isArray(safePack.coMentions) ? safePack.coMentions : [];
  const typeAttribute = typeof safePack.settings?.typeAttribute === "string" && safePack.settings.typeAttribute.trim()
    ? safePack.settings.typeAttribute.trim()
    : "Type";
  const typeAttrLower = typeAttribute.toLowerCase();

  const pagesByUid = new Map();
  const pagesByTitle = new Map();
  const blocksByUid = new Map();
  let dailyPageCount = 0;

  const indexOutlineBlocks = (blocks, page) => {
    for (const block of blocks ?? []) {
      if (!block?.uid) continue;
      blocksByUid.set(block.uid, { block, page });
      indexOutlineBlocks(block.children, page);
    }
  };

  for (const page of pages) {
    if (!page || typeof page.uid !== "string" || !page.uid) continue;
    pagesByUid.set(page.uid, page);
    if (typeof page.title === "string" && page.title) {
      pagesByTitle.set(page.title, page);
    }
    if (parseDayUid(page.uid)) dailyPageCount += 1;
    if (Array.isArray(page.outline)) indexOutlineBlocks(page.outline, page);
  }

  const outTypedByUid = new Map();
  const inTypedByUid = new Map();
  const outLinksByUid = new Map();
  const inLinksByUid = new Map();
  const incomingRefCountByUid = new Map();

  const pushMap = (map, key, value) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(value);
  };

  for (const rel of relations) {
    if (!rel || typeof rel !== "object") continue;
    if (!pagesByUid.has(rel.from) || !pagesByUid.has(rel.to)) continue;
    incomingRefCountByUid.set(rel.to, (incomingRefCountByUid.get(rel.to) ?? 0) + 1);
    if (rel.kind === "link") {
      pushMap(outLinksByUid, rel.from, rel);
      pushMap(inLinksByUid, rel.to, rel);
    } else {
      pushMap(outTypedByUid, rel.from, rel);
      pushMap(inTypedByUid, rel.to, rel);
    }
  }

  // Index co-mentions by target uid -> list of { pageUid, sourceUid, targets }.
  const coMentionsByTarget = new Map();
  for (const co of coMentions) {
    if (!co || !pagesByUid.has(co.pageUid) || !Array.isArray(co.targets)) continue;
    const validTargets = co.targets.filter((u) => pagesByUid.has(u));
    if (validTargets.length < 2) continue;
    for (const targetUid of validTargets) {
      pushMap(coMentionsByTarget, targetUid, {
        pageUid: co.pageUid,
        sourceUid: co.sourceUid || "",
        targets: validTargets,
      });
    }
  }

  const aliasesAll = {};
  for (const page of pages) {
    if (typeof page.alias === "string" && page.alias) {
      aliasesAll[page.uid] = page.alias;
    }
  }

  function resolveOutline(blocks) {
    if (!Array.isArray(blocks) || !blocks.length) return [];
    return blocks
      .map((block, index) => {
        if (!block || typeof block.uid !== "string" || !block.uid) return null;
        const string = typeof block.string === "string" ? block.string : "";
        const refs = [];
        const seen = new Set();
        for (const token of scanRefs(string)) {
          if (token.classTag) continue;
          if (token.type === "page") {
            const p = pagesByTitle.get(token.title);
            if (p && !seen.has(p.uid)) {
              seen.add(p.uid);
              refs.push(pageEntity(p));
            }
          } else if (token.type === "block") {
            const hit = blocksByUid.get(token.uid);
            if (hit && !seen.has(hit.block.uid)) {
              seen.add(hit.block.uid);
              refs.push({ uid: hit.block.uid, string: hit.block.string ?? "" });
            }
          }
        }
        return {
          uid: block.uid,
          string,
          order: Number.isFinite(block.order) ? block.order : index,
          refs,
          children: resolveOutline(block.children),
        };
      })
      .filter(Boolean);
  }

  function hasContent(uid) {
    const page = pagesByUid.get(uid);
    return Boolean(page && (page.childCount ?? 0) > 0);
  }

  function namespaceOf(center) {
    const title = center.title ?? "";
    const mark = title.lastIndexOf("/");
    const prefix = mark > 0 ? title.slice(0, mark) : "";
    const parent = prefix ? pageEntity(pagesByTitle.get(prefix)) : null;

    const childrenOfPrefix = (pfx) => {
      if (!pfx) return [];
      const out = [];
      for (const page of pages) {
        if (!page?.title || !page.title.startsWith(pfx)) continue;
        const rest = page.title.slice(pfx.length);
        if (!rest || rest.includes("/")) continue;
        out.push(pageEntity(page));
      }
      out.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
      return out;
    };

    return {
      parent,
      children: childrenOfPrefix(`${title}/`),
      siblings: parent ? childrenOfPrefix(`${prefix}/`).filter((p) => p.uid !== center.uid) : [],
    };
  }

  function nearestDay(uid, direction) {
    if (!parseDayUid(uid)) return null;
    const foundUid = nearestWithContent(uid, direction, hasContent, { maxDays: MAX_NEAREST_DAYS });
    if (!foundUid) return null;
    const found = pageEntity(pagesByUid.get(foundUid));
    if (!found) return null;
    return { ...found, date: parseDayUid(foundUid) };
  }

  function daysOf(center, modelSettings) {
    const uid = center?.uid;
    const title = center?.title ?? "";
    const around = adjacentDayUids(uid);
    if (around) {
      const yAgo = yearAgoUid(uid);
      const periods = periodsOfDay(uid, modelSettings);
      const prevContent = nearestDay(uid, "previous");
      const nextContent = nearestDay(uid, "next");
      return {
        kind: "day",
        previous: pageEntity(pagesByUid.get(around.previous)) ?? null,
        next: pageEntity(pagesByUid.get(around.next)) ?? null,
        previousWithContent: prevContent,
        nextWithContent: nextContent,
        week: periods?.week ? (pageEntity(pagesByTitle.get(periods.week)) ?? null) : null,
        month: periods?.month ? (pageEntity(pagesByTitle.get(periods.month)) ?? null) : null,
        year: periods?.year ? (pageEntity(pagesByTitle.get(periods.year)) ?? null) : null,
        yearAgo: yAgo && hasContent(yAgo) ? (pageEntity(pagesByUid.get(yAgo)) ?? null) : null,
      };
    }

    const period = parsePeriodTitle(title, modelSettings);
    if (!period) return null;

    if (period.kind === "week") {
      const dayUids = daysOfPeriod(period, modelSettings).filter(hasContent);
      return {
        kind: "week",
        days: dayUids.map((u) => pageEntity(pagesByUid.get(u))).filter(Boolean),
      };
    }
    if (period.kind === "month") {
      const yearTitle = String(period.year).padStart(4, "0");
      const weekTitles = weeksOfMonth(period, modelSettings).map((w) => w.title).filter(Boolean);
      const dayUids = daysOfPeriod(period, modelSettings).filter(hasContent);
      return {
        kind: "month",
        year: pageEntity(pagesByTitle.get(yearTitle)) ?? null,
        weeks: weekTitles.map((t) => pageEntity(pagesByTitle.get(t))).filter(Boolean),
        days: dayUids.map((u) => pageEntity(pagesByUid.get(u))).filter(Boolean),
      };
    }
    if (period.kind === "year") {
      const monthTitles = monthsOfYear(period.year, modelSettings).map((m) => m.title).filter(Boolean);
      return {
        kind: "year",
        months: monthTitles.map((t) => pageEntity(pagesByTitle.get(t))).filter(Boolean),
      };
    }
    return null;
  }

  function peersFor(parentUids) {
    return (parentUids ?? []).map((parentUid) => {
      const incoming = (inTypedByUid.get(parentUid) ?? []).map((rel) => ({
        attribute: rel.attribute,
        entity: pageEntity(pagesByUid.get(rel.from)),
      })).filter((item) => item.entity);
      const outgoing = (outTypedByUid.get(parentUid) ?? []).map((rel) => ({
        attribute: rel.attribute,
        value: pageEntity(pagesByUid.get(rel.to)),
      })).filter((item) => item.value);
      return { parentUid, incoming, outgoing };
    });
  }

  function snapshot(uid, modelSettings) {
    const page = pagesByUid.get(uid);
    if (!page) {
      return { center: { uid, kind: "page", title: uid }, missing: true };
    }

    const center = {
      uid: page.uid,
      kind: page.kind === "block" ? "block" : "page",
      title: page.title,
      ...(page.type ? { type: page.type } : {}),
    };
    const outline = resolveOutline(page.outline);

    const out = [];
    for (const rel of outTypedByUid.get(uid) ?? []) {
      const target = pageEntity(pagesByUid.get(rel.to));
      if (!target) continue;
      const srcBlock = rel.sourceUid ? blocksByUid.get(rel.sourceUid)?.block : null;
      out.push({
        uid: null,
        attribute: rel.attribute,
        source: rel.sourceUid
          ? { uid: rel.sourceUid, string: srcBlock?.string ?? `${rel.attribute}:: [[${target.title}]]`, children: [] }
          : null,
        values: [target],
        labels: Array.isArray(rel.labels) ? rel.labels : [],
      });
    }

    // Add allowed text attribute values as outgoing harcs so center badges work identically.
    if (page.attrs && typeof page.attrs === "object") {
      for (const entry of Object.values(page.attrs)) {
        if (!entry?.name || !Array.isArray(entry.values)) continue;
        const textValues = entry.values.filter((v) => v && typeof v.text === "string" && !v.uid);
        if (!textValues.length) continue;
        out.push({
          uid: null,
          attribute: entry.name,
          source: null,
          values: textValues.map((v) => ({ text: v.text })),
          labels: [],
        });
      }
    }

    const incoming = [];
    for (const rel of inTypedByUid.get(uid) ?? []) {
      const entity = pageEntity(pagesByUid.get(rel.from));
      if (!entity) continue;
      const srcBlock = rel.sourceUid ? blocksByUid.get(rel.sourceUid)?.block : null;
      incoming.push({
        uid: null,
        attribute: rel.attribute,
        entity,
        source: rel.sourceUid
          ? { uid: rel.sourceUid, string: srcBlock?.string ?? `${rel.attribute}:: [[${page.title}]]`, children: [] }
          : null,
        valueSourceUids: [],
        labels: Array.isArray(rel.labels) ? rel.labels : [],
      });
    }

    // Plain forward links: when outline is empty (includeText: false), pass via snap.links.
    const links = outline.length > 0
      ? []
      : (outLinksByUid.get(uid) ?? [])
        .map((rel) => {
          const target = pageEntity(pagesByUid.get(rel.to));
          return target ? { target, sourceUid: rel.sourceUid ?? null } : null;
        })
        .filter(Boolean);

    // Mentions (plain backlinks) + co-mention refs for sibling parity.
    const coByPageSrc = new Map();
    for (const co of coMentionsByTarget.get(uid) ?? []) {
      const key = `${co.pageUid}|${co.sourceUid}`;
      coByPageSrc.set(key, co);
    }

    const mentions = [];
    const seenMentionKeys = new Set();
    for (let i = 0; i < (inLinksByUid.get(uid) ?? []).length; i += 1) {
      const rel = inLinksByUid.get(uid)[i];
      const fromPage = pageEntity(pagesByUid.get(rel.from));
      if (!fromPage) continue;
      const mUid = rel.sourceUid || `m:${rel.from}:${uid}:${i}`;
      const co = coByPageSrc.get(`${rel.from}|${rel.sourceUid || ""}`)
        ?? coByPageSrc.get(`${rel.from}|`);
      let string = `[[${page.title}]]`;
      let refs = [pageEntity(page)];
      if (co) {
        const refEntities = co.targets.map((u) => pageEntity(pagesByUid.get(u))).filter(Boolean);
        string = refEntities.map((e) => `[[${e.title}]]`).join(" ");
        refs = refEntities;
      }
      const key = `${rel.from}|${mUid}`;
      if (seenMentionKeys.has(key)) continue;
      seenMentionKeys.add(key);
      mentions.push({ uid: mUid, string, page: fromPage, refs });
    }

    const snap = {
      center,
      outline,
      links,
      out,
      in: incoming,
      mentions,
      namespace: center.kind === "page" ? namespaceOf(center) : null,
      days: center.kind === "page" ? daysOf(center, modelSettings) : null,
      peers: [],
      aliases: aliasesAll,
      excludedLinks: Number.isFinite(page.excludedLinks) ? page.excludedLinks : 0,
    };
    snap.peers = peersFor(typedParentUids(snap, modelSettings));
    return snap;
  }

  function titles() {
    return pages
      .filter((page) => page.kind !== "block")
      .map((page) => ({ uid: page.uid, title: page.title }));
  }

  function recents() {
    const recentPages = pages
      .filter((page) => page.kind !== "block")
      .map((page) => ({
        uid: page.uid,
        title: page.title,
        editTime: Number.isFinite(page.editTime) ? page.editTime : 0,
        createTime: Number.isFinite(page.createTime) ? page.createTime : 0,
      }));
    return { pages: recentPages, drawings: [] };
  }

  function pageAttributes(uids) {
    const out = {};
    if (!Array.isArray(uids)) return out;
    for (const uid of uids) {
      if (typeof uid !== "string" || !uid || Object.prototype.hasOwnProperty.call(out, uid)) continue;
      const page = pagesByUid.get(uid);
      if (!page) {
        out[uid] = {};
        continue;
      }
      const attrs = {};
      if (page.attrs && typeof page.attrs === "object") {
        for (const [k, entry] of Object.entries(page.attrs)) {
          if (!entry?.name || !Array.isArray(entry.values)) continue;
          attrs[k.toLowerCase()] = {
            name: entry.name,
            values: entry.values.map((v) => ({ ...v })),
          };
        }
      }
      if (page.type && !attrs[typeAttrLower]) {
        attrs[typeAttrLower] = { name: typeAttribute, values: [{ text: page.type }] };
      }
      out[uid] = attrs;
    }
    return out;
  }

  function childCounts(uids) {
    const counts = {};
    for (const uid of Array.isArray(uids) ? uids : []) {
      if (typeof uid !== "string" || !uid) continue;
      const page = pagesByUid.get(uid);
      counts[uid] = page && Number.isFinite(page.childCount) ? page.childCount : 0;
    }
    return counts;
  }

  function dayStates(uids) {
    const states = {};
    for (const uid of Array.isArray(uids) ? uids : []) {
      if (typeof uid !== "string" || !uid) continue;
      const page = pagesByUid.get(uid);
      states[uid] = {
        content: page && Number.isFinite(page.childCount) ? page.childCount : 0,
        mentions: incomingRefCountByUid.get(uid) ?? 0,
      };
    }
    return states;
  }

  function crossRows(uids) {
    const allowed = new Set((Array.isArray(uids) ? uids : []).filter((u) => typeof u === "string" && u));
    if (!allowed.size) return [];
    const rows = [];
    const seen = new Set();
    for (const rel of relations) {
      if (!allowed.has(rel.from) || !allowed.has(rel.to) || rel.from === rel.to) continue;
      const key = `${rel.from}\0${rel.to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push([rel.from, rel.to]);
    }
    return rows;
  }

  // Typed and plain links between the shown pages, read from the pack's relations.
  function visibleRelations(uids) {
    const shown = new Set();
    for (const uid of Array.isArray(uids) ? uids : []) {
      if (typeof uid !== "string" || !uid || !pagesByUid.has(uid)) continue;
      shown.add(uid);
      if (shown.size >= VISIBLE_RELATIONS_CAP) break;
    }
    if (shown.size < 2) return [];
    const out = [];
    const seen = new Set();
    for (const rel of relations) {
      if (!rel || rel.from === rel.to || !shown.has(rel.from) || !shown.has(rel.to)) continue;
      const typed = rel.kind !== "link";
      const attribute = typed ? String(rel.attribute ?? "") : "";
      if (typed && !attribute) continue;
      const key = `${rel.from}\0${rel.to}\0${typed ? attribute.toLowerCase() : ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ source: rel.from, target: rel.to, kind: typed ? "typed" : "link", attribute: typed ? attribute : null });
    }
    return out;
  }

  // Neighbor counts per side, built from the packed pages only.
  function neighborCounts(uid, modelSettings, hidden = null) {
    const counts = { north: 0, south: 0, west: 0, east: 0 };
    if (typeof uid !== "string" || !pagesByUid.has(uid)) return counts;
    const snap = snapshot(uid, modelSettings);
    if (!snap || snap.missing) return counts;
    const hood = buildNeighborhood(snap, modelSettings, { hidden });
    for (const side of COUNT_SIDES) counts[side] = (hood.allByZone?.[side] ?? []).length;
    return counts;
  }

  function entity(uid) {
    const page = pagesByUid.get(uid);
    if (page) return { uid: page.uid, kind: page.kind === "block" ? "block" : "page", title: page.title };
    const hit = blocksByUid.get(uid);
    if (hit) return { uid: hit.block.uid, kind: "block", title: hit.block.string ?? hit.block.uid };
    return null;
  }

  function pageByTitle(title) {
    const page = pagesByTitle.get(title);
    return page ? { uid: page.uid, title: page.title } : null;
  }

  function dailyPage(date) {
    const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const uid = formatDayUid(d);
    const existing = pagesByUid.get(uid);
    return {
      uid,
      title: existing?.title || formatPeriod(d, "MMMM Do, YYYY"),
    };
  }

  function hasDailyPages() {
    return dailyPageCount > 0;
  }

  return {
    can: STATIC_CAPABILITIES,
    hasText: Boolean(safePack.hasText),
    hasDailyPages,
    snapshot,
    titles,
    recents,
    pageAttributes,
    childCounts,
    dayStates,
    nearestDay,
    crossRows,
    visibleRelations,
    neighborCounts,
    entity,
    pageByTitle,
    dailyPage,
    graphName: () => "export",
  };
}

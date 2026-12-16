import { hiddenUids } from "../../model/batch7.js";
import { headerHeight } from "../../model/layout.js";
import {
  CROSS_LINK_CAP,
  allOccurrences,
  buildTree,
  collapseGeneration,
  expandGeneration,
  findOccurrence,
  layoutTree,
  mindMapCrossLinks,
  toggleFold,
  treeOutline,
} from "../../model/mindmap.js";
import { buildNeighborhood, plexusRegionLabels } from "../../model/neighborhood.js";
import { formatCount } from "../../model/count.js";
import { edgeSideFor } from "../../model/types.js";
import { SETTING_IDS } from "../../settings.js";
import { fillLabel } from "../label.js";

const EXPANDED_ALL = new Set(["north", "south", "west", "east"]);

function emptyState() {
  return { folded: new Set(), opened: new Set(), limits: new Map() };
}

function placeElement(element, box) {
  element.style.width = `${box.w}px`;
  element.style.height = `${box.h}px`;
  element.style.transform = `translate(${box.x - box.w / 2}px, ${box.y - box.h / 2}px)`;
}

function chevronPath(status, side) {
  if (side === "north") {
    return status === "open" ? "M2.2 3.6 L5 6.6 L7.8 3.6" : "M2.2 6.4 L5 3.4 L7.8 6.4";
  }
  if (status === "open") return "M2.2 3.6 L5 6.6 L7.8 3.6";
  return side === "left" ? "M6.3 2.2 L3.3 5 L6.3 7.8" : "M3.7 2.2 L6.7 5 L3.7 7.8";
}

function buildChevron(ctx, status, side, count, label) {
  const btn = ctx.button("compass-mm-chevron", "", label);
  btn.textContent = "";
  const icon = ctx.svg("svg", "compass-mm-chevron-icon");
  icon.setAttribute("viewBox", "0 0 10 10");
  icon.setAttribute("width", "10");
  icon.setAttribute("height", "10");
  icon.setAttribute("aria-hidden", "true");
  const path = ctx.svg("path", "compass-mm-chevron-stroke");
  path.setAttribute("d", chevronPath(status, side));
  icon.append(path);

  const hasCount = typeof count === "number" && Number.isFinite(count) && count > 0;
  if (hasCount) {
    const num = ctx.el("span", "compass-mm-count", formatCount(count));
    if (side === "left") btn.append(num, icon);
    else btn.append(icon, num);
  } else {
    btn.append(icon);
  }
  return btn;
}

function plexusApi() {
  const api = globalThis.window?.RoamPlexus;
  return api && api.apiVersion >= 1 ? api : null;
}

export function createMindMap(ctx) {
  if (!ctx) {
    return {
      name: "mindmap",
      tree: () => null,
      outline: () => null,
    };
  }

  const neighborhoodCache = new Map();
  let relationCache = null;
  const stateByRoot = new Map();
  const itemEls = new Map();

  let layer = null;
  let crossEdgesEl = null;
  let edgesEl = null;
  let emptyEl = null;
  let crossNoteEl = null;
  let lastTree = null;
  let lastPlaced = null;
  let lastDirection = null;
  let pendingFit = false;
  let lastNoticeKey = "";
  let hoveredRepeatUid = null;
  let focusedRepeatUid = null;

  const bindEvent = (target, type, fn) => {
    if (!target || typeof target.addEventListener !== "function") return;
    if (ctx.lifecycle?.event) ctx.lifecycle.event(target, type, fn);
    else target.addEventListener(type, fn);
  };

  function syncRepeatHighlight() {
    if (!layer || !lastTree) return;
    const dupes = lastTree.duplicateUids;
    const active = (hoveredRepeatUid && dupes?.has(hoveredRepeatUid))
      ? hoveredRepeatUid
      : ((focusedRepeatUid && dupes?.has(focusedRepeatUid)) ? focusedRepeatUid : null);
    for (const element of itemEls.values()) {
      element.classList?.toggle?.("compass-mm-copy-hot", Boolean(active && element.dataset?.uid === active));
    }
  }

  if (ctx.dom?.world) {
    layer = ctx.el("div", "compass-mindmap");
    layer.hidden = true;
    crossEdgesEl = ctx.svg("svg", "compass-edges compass-mm-cross-edges");
    crossEdgesEl.setAttribute("width", "1");
    crossEdgesEl.setAttribute("height", "1");
    edgesEl = ctx.svg("svg", "compass-edges compass-mm-edges");
    edgesEl.setAttribute("width", "1");
    edgesEl.setAttribute("height", "1");
    emptyEl = ctx.el("p", "compass-mm-empty", "Nothing branches from here yet.");
    emptyEl.hidden = true;
    layer.append(crossEdgesEl, edgesEl, emptyEl);
    ctx.lifecycle.node(layer, ctx.dom.world);

    if (ctx.dom?.stage) {
      crossNoteEl = ctx.el("div", "compass-mm-cross-note");
      crossNoteEl.hidden = true;
      ctx.lifecycle.node(crossNoteEl, ctx.dom.stage);
    }

    bindEvent(layer, "pointerover", (event) => {
      const nodeEl = event.target?.closest?.(".compass-node") ?? null;
      hoveredRepeatUid = nodeEl?.dataset?.uid || null;
      syncRepeatHighlight();
    });
    bindEvent(layer, "pointerout", (event) => {
      const next = event.relatedTarget?.closest?.(".compass-node") ?? null;
      hoveredRepeatUid = next && layer.contains?.(next) ? (next.dataset?.uid || null) : null;
      syncRepeatHighlight();
    });
    bindEvent(layer, "focusin", (event) => {
      const nodeEl = event.target?.closest?.(".compass-node") ?? null;
      focusedRepeatUid = nodeEl?.dataset?.uid || null;
      syncRepeatHighlight();
    });
    bindEvent(layer, "focusout", (event) => {
      const next = event.relatedTarget?.closest?.(".compass-node") ?? null;
      focusedRepeatUid = next && layer.contains?.(next) ? (next.dataset?.uid || null) : null;
      syncRepeatHighlight();
    });
  }

  function isActive() {
    const views = ctx.features?.get?.("views");
    if (views?.current) return views.current()?.view === "mindmap";
    return ctx.state?.settings?.view === "mindmap";
  }

  function stateFor(rootUid) {
    if (!stateByRoot.has(rootUid)) stateByRoot.set(rootUid, emptyState());
    return stateByRoot.get(rootUid);
  }

  function currentGenerations(settings = ctx.state?.settings) {
    const raw = Number(settings?.mindmapGenerations);
    if (!Number.isFinite(raw)) return 2;
    return Math.min(5, Math.max(1, Math.trunc(raw)));
  }

  function currentDirection(settings = ctx.state?.settings) {
    const dir = settings?.mindmapDirection;
    return dir === "left" || dir === "balanced" ? dir : "right";
  }

  function cachedNeighborhood(uid, modelSettings) {
    if (neighborhoodCache.has(uid)) return neighborhoodCache.get(uid);
    const entry = { north: [], south: [], west: [], east: [], all: [] };
    try {
      const snap = ctx.host.snapshot(uid, modelSettings);
      if (snap && !snap.missing) {
        const sub = buildNeighborhood(snap, modelSettings, {
          expanded: EXPANDED_ALL,
          regionLabel: plexusRegionLabels(plexusApi()),
          hidden: ctx.hiddenHere?.(uid),
        });
        entry.all = sub.nodes;
        for (const node of sub.nodes) {
          if (node.zone === "north") entry.north.push(node);
          else if (node.zone === "south") entry.south.push(node);
          else if (node.zone === "west") entry.west.push(node);
          else if (node.zone === "east") entry.east.push(node);
        }
      }
    } catch (error) {
      console.error("[compass] mindmap", error);
    }
    neighborhoodCache.set(uid, entry);
    return entry;
  }

  function neighborsOf(uid, zone, modelSettings, rootUid = "") {
    const list = cachedNeighborhood(uid, modelSettings)[zone] ?? [];
    const hiddenOnRoot = rootUid ? ctx.hiddenHere?.(rootUid) : null;
    return hiddenOnRoot?.size ? list.filter((node) => !hiddenOnRoot.has(node.uid)) : list;
  }

  function clearLayer() {
    for (const element of itemEls.values()) element.remove();
    itemEls.clear();
    if (crossEdgesEl) crossEdgesEl.replaceChildren();
    if (edgesEl) edgesEl.replaceChildren();
    if (emptyEl) emptyEl.hidden = true;
    if (crossNoteEl) crossNoteEl.hidden = true;
    if (layer) layer.hidden = true;
    lastTree = null;
    lastPlaced = null;
    lastDirection = null;
    pendingFit = false;
    lastNoticeKey = "";
    hoveredRepeatUid = null;
    focusedRepeatUid = null;
  }

  function onSettings() {
    neighborhoodCache.clear();
    relationCache = null;
  }

  function clearView() {
    clearLayer();
  }

  function onClose() {
    neighborhoodCache.clear();
    relationCache = null;
    clearLayer();
  }

  function renderRootNode(center, box, factMap, isDuplicate) {
    const key = center.uid;
    let element = itemEls.get(key);
    if (!element) {
      element = ctx.el("div");
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      layer.append(element);
      itemEls.set(key, element);
    }
    element.className = isDuplicate
      ? "compass-node compass-node-center compass-mm-has-repeat"
      : "compass-node compass-node-center";
    element.dataset.uid = center.uid;
    element.dataset.key = key;
    element.dataset.zone = "center";
    element.dataset.kind = center.kind || "page";
    element.dataset.style = "center";
    element.title = center.title;
    element.setAttribute("aria-label", `Center: ${center.title}`);
    element.style?.setProperty?.("--compass-head-h", `${box.h}px`);

    const info = typeof ctx.typeInfo === "function" ? ctx.typeInfo(center, factMap) : { icon: "document", hue: null, type: "" };
    const typeLabel = typeof ctx.centerTypeName === "function"
      ? ctx.centerTypeName(center, info)
      : (info.type || (center.kind === "block" ? "Block" : "Page"));
    const peekFeature = ctx.features?.get?.("peek");
    const hasPeek = Boolean(peekFeature) && (typeof peekFeature.canPeek !== "function" || peekFeature.canPeek(center));
    const sig = `center|${center.kind}|${center.title}|${info.icon}|${info.hue ?? ""}|${typeLabel}|${hasPeek ? 1 : 0}|${isDuplicate ? 1 : 0}|${JSON.stringify(center.parts ?? null)}`;
    if (element._mmSig !== sig) {
      element._mmSig = sig;
      const head = ctx.el("div", "compass-center-head");
      const chip = ctx.el("span", "compass-type-chip");
      ctx.applyHue?.(chip, info.hue);
      if (typeof ctx.iconSpan === "function") chip.append(ctx.iconSpan(info.icon, "compass-type-icon"));
      chip.append(ctx.el("span", "compass-type-name", typeLabel));
      const title = fillLabel(ctx.el("span", "compass-node-title"), center.title, center.parts);
      head.append(chip, title);
      const children = [head];
      if (typeof ctx.iconButton === "function") {
        const actions = ctx.el("div", "compass-center-actions");
        const peekBtn = ctx.iconButton("compass-center-btn compass-center-peek", "document-open", "Peek");
        peekBtn.hidden = !hasPeek;
        peekBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          ctx.features?.get?.("peek")?.open?.(center);
        });
        const outlineBtn = ctx.iconButton("compass-center-btn compass-center-outline", "list", "Toggle outline");
        outlineBtn.setAttribute("aria-pressed", ctx.state?.settings?.outline ? "true" : "false");
        outlineBtn.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          void ctx.toggleOutline?.();
        });
        actions.append(peekBtn, outlineBtn);
        children.push(actions);
      }
      if (isDuplicate) {
        children.push(ctx.el("span", "compass-mm-repeat-caption", "Repeated"));
      }
      element.replaceChildren(...children);
    }
    placeElement(element, box);
  }

  function renderItemNode(item, node, occ, isFaded, factMap, isDuplicate, firstKey) {
    let element = itemEls.get(item.key);
    if (!element) {
      element = ctx.el("div");
      element.tabIndex = 0;
      element.setAttribute("role", "button");
      layer.append(element);
      itemEls.set(item.key, element);
    }

    const isRepeat = item.status === "repeat";
    const classes = ["compass-node"];
    if (isRepeat) classes.push("compass-mm-repeat");
    if (isDuplicate) classes.push("compass-mm-has-repeat");
    if (isFaded) classes.push("compass-fade");
    element.className = classes.join(" ");

    const showLabels = ctx.state?.settings?.labels !== false;
    const fullTitle = typeof node?.title === "string" && node.title ? node.title : item.uid;
    const hasAlias = showLabels && typeof node?.alias === "string" && node.alias.length > 0;
    const visibleTitle = hasAlias ? node.alias : fullTitle;
    const relLabel = typeof node?.label === "string" && node.label ? node.label : "";
    const nodeKind = node?.kind === "block" ? "block" : "page";
    const nodeStyle = typeof node?.style === "string" && node.style ? node.style : "typed";

    const info = typeof ctx.typeInfo === "function"
      ? ctx.typeInfo(node ?? { uid: item.uid, kind: nodeKind, title: fullTitle }, factMap)
      : { icon: "document", hue: null, type: "" };
    ctx.applyHue?.(element, info.hue);

    element.dataset.uid = item.uid;
    element.dataset.key = item.key;
    element.dataset.zone = item.zone;
    element.dataset.kind = nodeKind;
    element.dataset.style = nodeStyle;
    element.dataset.status = item.status;
    element.dataset.side = item.side;

    if (isRepeat) {
      element.title = "Shown elsewhere in this map";
      element.setAttribute("aria-label", `${fullTitle} — Shown elsewhere in this map`);
    } else {
      const why = relLabel ? ` — ${relLabel}` : "";
      element.title = `${fullTitle}${why}`;
      element.setAttribute("aria-label", `${fullTitle}${why}`);
    }

    const isTreeBranch = Boolean(occ) && (item.status === "open" || item.status === "folded");
    const cachedDir = neighborhoodCache.get(item.uid);
    const cacheZone = occ?.branch === "parents"
      ? "north"
      : occ?.branch === "friends"
        ? "west"
        : occ?.branch === "challengers"
          ? "east"
          : "south";
    const cachedKids = cachedDir?.[cacheZone];
    const knownCount = occ?.childCount != null
      ? occ.childCount
      : (Array.isArray(cachedKids) ? cachedKids.length : null);

    const sig = `${visibleTitle}|${info.icon}|${info.hue ?? ""}|${JSON.stringify(hasAlias ? null : (node?.parts ?? null))}|${item.status}|${item.side}|${isTreeBranch ? 1 : 0}|${knownCount ?? ""}|${isDuplicate ? 1 : 0}|${firstKey ?? ""}`;
    if (element._mmSig !== sig) {
      element._mmSig = sig;
      const iconEl = typeof ctx.iconSpan === "function" ? ctx.iconSpan(info.icon, "compass-node-icon") : null;
      const titleSpan = fillLabel(ctx.el("span", "compass-node-title"), visibleTitle, hasAlias ? null : node?.parts);
      let kids;
      if (isTreeBranch) {
        const expanded = item.status === "open";
        const label = expanded ? `Fold ${fullTitle}` : `Expand ${fullTitle}`;
        const chev = buildChevron(ctx, item.status, item.side, knownCount, label);
        chev.tabIndex = -1;
        chev.dataset.key = item.key;
        chev.setAttribute("aria-expanded", expanded ? "true" : "false");
        if (item.side === "left") kids = iconEl ? [chev, iconEl, titleSpan] : [chev, titleSpan];
        else kids = iconEl ? [iconEl, titleSpan, chev] : [titleSpan, chev];
      } else if (isRepeat) {
        const mark = ctx.el("span", "compass-mm-repeat-mark", "↺");
        mark.setAttribute("aria-hidden", "true");
        const jumpBtn = ctx.button("compass-mm-jump", "", `Jump to first appearance of ${fullTitle}`);
        jumpBtn.tabIndex = -1;
        jumpBtn.dataset.targetKey = firstKey || "";
        if (typeof ctx.iconSpan === "function") jumpBtn.append(ctx.iconSpan("locate"));
        else jumpBtn.textContent = "↗";
        if (item.side === "left") kids = iconEl ? [jumpBtn, mark, iconEl, titleSpan] : [jumpBtn, mark, titleSpan];
        else kids = iconEl ? [iconEl, titleSpan, mark, jumpBtn] : [titleSpan, mark, jumpBtn];
      } else {
        kids = iconEl ? [iconEl, titleSpan] : [titleSpan];
      }
      if (isDuplicate) {
        kids.push(ctx.el("span", "compass-mm-repeat-caption", "Repeated"));
      }
      element.replaceChildren(...kids);
    }

    placeElement(element, item);
  }

  function renderMoreItem(item) {
    let element = itemEls.get(item.key);
    if (!element) {
      element = ctx.button("compass-mm-more", "", "Show more children");
      layer.append(element);
      itemEls.set(item.key, element);
    }
    element.className = "compass-mm-more";
    element.dataset.key = item.key;
    element.dataset.parentKey = item.parentKey ?? "";
    const text = `+${formatCount(item.hidden)} more`;
    if (element.textContent !== text) element.textContent = text;
    placeElement(element, item);
  }

  function computeHiddenSet(drawnNodes, hood) {
    const base = hiddenUids(drawnNodes, ctx.state?.lens);
    const piped = ctx.features?.pipe ? ctx.features.pipe("hiddenUids", base, hood) : base;
    const set = new Set(Array.isArray(piped) ? piped : base);
    const fromLenses = ctx.features?.get?.("lenses")?.hiddenFor?.(drawnNodes);
    if (fromLenses && typeof fromLenses[Symbol.iterator] === "function") {
      for (const uid of fromLenses) set.add(uid);
    }
    return set;
  }

  function collectCrossRelations(hood, visibleUids) {
    const out = [];
    if (typeof ctx.host?.visibleRelations === "function") {
      try {
        const key = [...new Set(visibleUids)].sort().join("\u0001");
        if (!relationCache || relationCache.key !== key) {
          relationCache = { key, rels: ctx.host.visibleRelations(visibleUids) ?? [] };
        }
        out.push(...relationCache.rels);
      } catch (error) {
        console.error("[compass] mindmap cross relations", error);
      }
    }
    const visibleSet = new Set(visibleUids);
    const isHiddenBetween = (a, b) => Boolean(ctx.hiddenHere?.(a)?.has(b) || ctx.hiddenHere?.(b)?.has(a));
    for (let index = out.length - 1; index >= 0; index -= 1) {
      if (isHiddenBetween(out[index].source, out[index].target)) out.splice(index, 1);
    }
    const addFromNodes = (ownerUid, nodes) => {
      for (const node of nodes ?? []) {
        if (!node?.uid || node.uid === ownerUid || !visibleSet.has(node.uid) || isHiddenBetween(ownerUid, node.uid)) continue;
        if (node.style === "typed") {
          const typedEv = node.evidence?.find?.((ev) => ev?.kind === "typed");
          out.push({
            source: ownerUid,
            target: node.uid,
            kind: "typed",
            attribute: typedEv?.attribute ?? null,
            side: edgeSideFor(node),
          });
        } else if (node.style === "link") {
          out.push({ source: ownerUid, target: node.uid, kind: "link", attribute: null });
        }
      }
    };
    if (hood?.center?.uid) addFromNodes(hood.center.uid, hood.nodes);
    for (const [uid, entry] of neighborhoodCache) {
      if (visibleSet.has(uid)) addFromNodes(uid, entry.all);
    }
    return out;
  }

  function renderView({ hood, settings, navigate }) {
    if (!isActive() || !hood?.center || !layer) return null;

    layer.hidden = false;
    const rootUid = hood.center.uid;
    const generations = currentGenerations(settings);
    const direction = currentDirection(settings);
    if (!navigate && lastDirection !== null && lastDirection !== direction) {
      pendingFit = true;
    }
    lastDirection = direction;

    let rootNodes = hood.nodes;
    const hasAnyOverflow = Boolean(
      hood.overflow?.south || hood.overflow?.north || hood.overflow?.west || hood.overflow?.east,
    );
    if (hasAnyOverflow && ctx.state?.snapshot) {
      let fullHood = buildNeighborhood(ctx.state.snapshot, settings?.model, {
        expanded: EXPANDED_ALL,
        regionLabel: plexusRegionLabels(plexusApi()),
        hidden: ctx.hiddenHere?.(rootUid),
      });
      if (ctx.features?.pipe) fullHood = ctx.features.pipe("transformHood", fullHood);
      rootNodes = fullHood.nodes;
    }
    const children = rootNodes.filter((node) => node.zone === "south");
    const parents = rootNodes.filter((node) => node.zone === "north");
    const peers = rootNodes.filter((node) => node.zone === "west" || node.zone === "east");

    const built = buildTree({
      root: hood.center,
      children,
      parents,
      peers,
      childrenOf: (uid) => neighborsOf(uid, "south", settings?.model, rootUid),
      parentsOf: (uid) => neighborsOf(uid, "north", settings?.model, rootUid),
      friendsOf: (uid) => neighborsOf(uid, "west", settings?.model, rootUid),
      challengersOf: (uid) => neighborsOf(uid, "east", settings?.model, rootUid),
      state: stateFor(rootUid),
      generations,
    });
    lastTree = built;

    const headH = headerHeight(hood.center.title, false);
    const hasRepeats = (built.duplicateUids?.size ?? 0) > 0;
    const placed = layoutTree(built, {
      direction,
      root: { w: 240, h: headH },
      vGap: hasRepeats ? 18 : 10,
    });
    lastPlaced = placed;

    const occByKey = new Map();
    const nodeByKey = new Map();
    for (const occ of allOccurrences(built)) {
      occByKey.set(occ.key, occ);
      if (occ.depth > 0 && occ.node) nodeByKey.set(occ.key, occ.node);
    }
    for (const parent of built.parents) {
      if (!nodeByKey.has(`parent:${parent.uid}`)) nodeByKey.set(`parent:${parent.uid}`, parent);
    }
    for (const peer of built.peers) {
      if (!nodeByKey.has(`peer:${peer.uid}`)) nodeByKey.set(`peer:${peer.uid}`, peer);
    }

    const drawnNodes = [];
    const seenNodeUids = new Set();
    for (const item of placed.items) {
      if (item.kind !== "node") continue;
      const node = nodeByKey.get(item.key);
      if (!node || seenNodeUids.has(node.uid)) continue;
      seenNodeUids.add(node.uid);
      drawnNodes.push(node);
    }

    const hidden = computeHiddenSet(drawnNodes, hood);

    const keepKeys = new Set([hood.center.uid]);
    for (const item of placed.items) keepKeys.add(item.key);
    for (const [key, element] of itemEls) {
      if (keepKeys.has(key)) continue;
      element.remove();
      itemEls.delete(key);
    }

    const factMap = typeof ctx.facts === "function" ? ctx.facts(drawnNodes) : null;
    const dupes = built.duplicateUids ?? new Set();
    renderRootNode(hood.center, placed.center, factMap, dupes.has(rootUid));
    for (const item of placed.items) {
      if (item.kind === "more") {
        renderMoreItem(item);
      } else {
        const node = nodeByKey.get(item.key);
        const occ = occByKey.get(item.key) ?? null;
        const firstKey = item.firstKey ?? built.firstKeyByUid?.get?.(item.uid) ?? "";
        renderItemNode(item, node, occ, hidden.has(item.uid), factMap, dupes.has(item.uid), firstKey);
      }
    }

    // Cross-links behind tree (Section 8)
    crossEdgesEl.replaceChildren();
    if (crossNoteEl) crossNoteEl.hidden = true;
    if (settings?.crossLinks === true) {
      const visibleUids = [rootUid, ...drawnNodes.map((n) => n.uid)];
      const rawRels = collectCrossRelations(hood, visibleUids);
      const cross = mindMapCrossLinks({
        placed,
        rootUid,
        relations: rawRels,
        settings: settings?.model,
        cap: CROSS_LINK_CAP,
      });
      for (const edge of cross.edges) {
        const group = ctx.svg("g", "compass-edge compass-cross compass-mm-cross");
        group.dataset.source = edge.source;
        group.dataset.target = edge.target;
        group.dataset.side = edge.side;
        group.dataset.style = edge.kind;
        const path = ctx.svg("path", "compass-edge-line");
        path.setAttribute("d", edge.d);
        group.append(path);
        crossEdgesEl.append(group);
      }
      if (cross.truncated && crossNoteEl) {
        crossNoteEl.textContent = `${formatCount(cross.cap)} of ${formatCount(cross.total)} cross-links shown`;
        crossNoteEl.hidden = false;
      }
    }

    // Tree edges
    edgesEl.replaceChildren();
    const itemByKey = new Map(placed.items.map((item) => [item.key, item]));
    for (const link of placed.links) {
      const sourceItem = itemByKey.get(link.fromKey);
      const sourceUid = sourceItem?.uid ?? (link.fromKey === built.root.key ? rootUid : null);
      const targetItem = itemByKey.get(link.toKey);
      const targetNode = nodeByKey.get(link.toKey);
      const vertical = link.side === "north";
      const shape = ctx.curve(link.from.x, link.from.y, link.to.x, link.to.y, vertical);
      const group = ctx.svg("g", "compass-edge");
      if (targetItem?.uid) group.dataset.uid = targetItem.uid;
      if (sourceUid) group.dataset.source = sourceUid;
      if (targetNode?.style) group.dataset.style = targetNode.style;
      else if (targetItem?.kind === "more") group.dataset.style = "more";
      if (targetNode) group.dataset.side = edgeSideFor(targetNode);
      else if (link.side === "north") group.dataset.side = "north";
      else group.dataset.side = "south";
      const path = ctx.svg("path", "compass-edge-line");
      path.setAttribute("d", shape.d);
      group.append(path);
      edgesEl.append(group);
    }

    syncRepeatHighlight();

    const isEmptyRoot = built.root.children.length === 0
      && (built.parentBranches?.length ?? built.parents.length) === 0
      && (built.peerBranches?.length ?? built.peers.length) === 0;
    emptyEl.hidden = !isEmptyRoot;
    const bounds = { ...placed.bounds };
    if (isEmptyRoot) {
      const emptyTop = placed.center.h / 2 + 24;
      emptyEl.style.transform = `translate(-50%, ${emptyTop}px)`;
      bounds.maxY = Math.max(bounds.maxY, emptyTop + 28);
      bounds.minX = Math.min(bounds.minX, -140);
      bounds.maxX = Math.max(bounds.maxX, 140);
    }

    if (built.truncated || placed.peersOmitted > 0) {
      const noticeKey = `${rootUid}:${built.truncated ? 1 : 0}:${placed.peersOmitted}`;
      if (noticeKey !== lastNoticeKey) {
        lastNoticeKey = noticeKey;
        const peerWord = placed.peersOmitted === 1 ? "peer" : "peers";
        if (built.truncated && placed.peersOmitted > 0) {
          ctx.setStatus(`Showing the first 300 nodes; ${placed.peersOmitted} ${peerWord} left out in balanced view.`);
        } else if (built.truncated) {
          ctx.setStatus("Showing the first 300 nodes.");
        } else {
          ctx.setStatus(`${placed.peersOmitted} ${peerWord} left out in balanced view.`);
        }
      }
    } else {
      lastNoticeKey = "";
    }

    const geometryItems = placed.items
      .filter((item) => item.kind === "node")
      .map((item) => ({
        key: item.key,
        uid: item.uid,
        zone: item.zone,
        x: item.x,
        y: item.y,
        w: item.w,
        h: item.h,
        depth: item.depth,
        status: item.status,
        side: item.side,
      }));

    return {
      view: "mindmap",
      geometry: {
        center: placed.center,
        items: geometryItems,
        rows: [],
        chips: [],
        more: false,
        bounds,
        nodes: drawnNodes,
      },
    };
  }

  function afterRender({ view }) {
    if (view === "mindmap" && pendingFit) {
      pendingFit = false;
      ctx.fit(true);
    }
  }

  function jumpToFirst(targetKey) {
    if (!targetKey || !lastPlaced || !lastTree) return;
    const box = targetKey === lastTree.root.key
      ? lastPlaced.center
      : lastPlaced.items.find((item) => item.key === targetKey);
    if (!box) return;
    const zoom = ctx.state?.zoom || 1;
    ctx.setCamera?.({ panX: -box.x * zoom, panY: -box.y * zoom }, true);
    const targetEl = itemEls.get(targetKey);
    if (targetEl) {
      targetEl.focus?.({ preventScroll: true });
      focusedRepeatUid = targetEl.dataset?.uid || null;
      syncRepeatHighlight();
    }
  }

  function onStageClick(event) {
    if (!isActive() || !lastTree) return false;
    const target = event?.target;
    const jumpBtn = target?.closest?.(".compass-mm-jump");
    if (jumpBtn) {
      event.preventDefault?.();
      event.stopPropagation?.();
      jumpToFirst(jumpBtn.dataset?.targetKey);
      return true;
    }
    const chevron = target?.closest?.(".compass-mm-chevron");
    if (chevron) {
      event.preventDefault?.();
      const occ = findOccurrence(lastTree, chevron.dataset?.key);
      if (occ) {
        const rootUid = lastTree.root.uid;
        stateByRoot.set(rootUid, toggleFold(stateFor(rootUid), occ, currentGenerations()));
        ctx.render();
      }
      return true;
    }
    const moreBtn = target?.closest?.(".compass-mm-more");
    if (moreBtn) {
      event.preventDefault?.();
      const parentKey = moreBtn.dataset?.parentKey;
      if (parentKey) {
        const rootUid = lastTree.root.uid;
        const prev = stateFor(rootUid);
        const nextLimits = new Map(prev.limits);
        nextLimits.set(parentKey, (nextLimits.get(parentKey) ?? 12) + 12);
        stateByRoot.set(rootUid, {
          folded: new Set(prev.folded),
          opened: new Set(prev.opened),
          limits: nextLimits,
        });
        ctx.render();
      }
      return true;
    }
    return false;
  }

  function onStageDoubleClick(event) {
    if (!isActive()) return false;
    if (event?.target?.closest?.(".compass-mm-chevron, .compass-mm-more, .compass-mm-jump")) {
      event.preventDefault?.();
      return true;
    }
    return false;
  }

  function onKey(event) {
    if (!isActive() || !lastTree) return false;
    if (!event?.altKey || event.key !== "Enter" || event.metaKey || event.ctrlKey || event.shiftKey) {
      return false;
    }
    const activeEl = globalThis.document?.activeElement;
    const nodeEl = activeEl?.closest?.(".compass-node") ?? event.target?.closest?.(".compass-node");
    const key = nodeEl?.dataset?.key;
    if (!key) return false;
    const occ = findOccurrence(lastTree, key);
    if (!occ) return false;
    if (occ.depth > 0 && (occ.status === "open" || occ.status === "folded")) {
      const rootUid = lastTree.root.uid;
      stateByRoot.set(rootUid, toggleFold(stateFor(rootUid), occ, currentGenerations()));
      ctx.render();
      itemEls.get(key)?.focus?.({ preventScroll: true });
    }
    return true;
  }

  function runExpand() {
    if (!lastTree) return;
    const rootUid = lastTree.root.uid;
    stateByRoot.set(rootUid, expandGeneration(lastTree, stateFor(rootUid)));
    ctx.render();
  }

  function runCollapse() {
    if (!lastTree) return;
    const rootUid = lastTree.root.uid;
    stateByRoot.set(rootUid, collapseGeneration(lastTree, stateFor(rootUid)));
    ctx.render();
  }

  async function setDirection(value) {
    lastDirection = value;
    pendingFit = false;
    await ctx.saveSetting(SETTING_IDS.mindmapDirection, value);
    ctx.render();
    ctx.fit(true);
  }

  function commands() {
    if (!isActive()) return [];
    return [
      { id: "mm-expand", title: "Mind Map: expand one generation", hint: "", run: () => runExpand() },
      { id: "mm-collapse", title: "Mind Map: collapse one generation", hint: "", run: () => runCollapse() },
      { id: "mm-right", title: "Mind Map: grow right", hint: "", run: () => setDirection("right") },
      { id: "mm-left", title: "Mind Map: grow left", hint: "", run: () => setDirection("left") },
      { id: "mm-balanced", title: "Mind Map: grow both sides", hint: "", run: () => setDirection("balanced") },
    ];
  }

  function stageMenu() {
    if (!isActive()) return [];
    return [
      { title: "Expand one generation", run: () => runExpand() },
      { title: "Collapse one generation", run: () => runCollapse() },
    ];
  }

  function tree() {
    return isActive() ? lastTree : null;
  }

  function outline() {
    return isActive() && lastTree ? treeOutline(lastTree) : null;
  }

  return {
    name: "mindmap",
    onSettings,
    renderView,
    afterRender,
    clearView,
    onClose,
    onStageClick,
    onStageDoubleClick,
    onKey,
    commands,
    stageMenu,
    tree,
    outline,
  };
}

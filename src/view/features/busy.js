import { BACKLINK_PULL_CAP } from "../../host.js";
import {
  STACK_SIDES,
  addHiddenHere,
  clearHiddenHere,
  filterSideNodes,
  formatHubTotal,
  hiddenUidsForCenter,
  parseHiddenHere,
  parseSideSizes,
  removeHiddenHere,
  resetSideSize,
  serializeHiddenHere,
  serializeSideSizes,
  setSideSize,
  stackDimensions,
  stackHeaderText,
  visibleWindow,
} from "../../model/busy.js";
import { edgeSideFor, edgeTooltipText, isHue } from "../../model/types.js";
import { SETTING_IDS } from "../../settings.js";
import { fillLabel } from "../label.js";

const COUNT_DELAY_MS = 400;
const SIDE_NAME = { north: "Parents", south: "Children", west: "Friends", east: "Challengers", siblings: "Siblings" };

function boxesOverlap(a, b, padX = 6, padY = 4) {
  return a.left < b.right + padX && a.right + padX > b.left && a.top < b.bottom + padY && a.bottom + padY > b.top;
}

export function createBusy(ctx) {
  if (!ctx?.dom?.root || typeof ctx.el !== "function") {
    return {
      name: "busy",
      hiddenForCenter: () => [],
      hiddenEntriesForCenter: () => [],
      hideHere: async () => {},
      unhideHere: async () => {},
      unhideAllHere: async () => {},
      nodeByUid: () => null,
      stackInfo: () => null,
      clearCountsCache() {},
    };
  }

  const canWrite = ctx.host?.can?.write !== false;
  let sideSizes = parseSideSizes(ctx.state.settings?.sideSizes);
  let hiddenHere = parseHiddenHere(ctx.state.settings?.hiddenHere);
  let savingCount = 0;

  // Per-side ephemeral state for the current center.
  const sideState = new Map();
  // Active DOM handles per stacked side.
  const stackDom = new Map();
  let hubTotalEl = null;
  let lastHood = null;
  let lastCenterBox = null;
  let lastHidden = new Set();
  let resizeDrag = null;

  // Session cache for neighbor counts on hover/selection.
  const countCache = new Map();
  let lastCountModelKey = "";
  let hoverCountTimer = null;
  let hoverCountUid = null;
  let selectedCountUid = null;
  let focusCountTimer = null;

  function modelCountKey(settings) {
    const m = settings?.model;
    if (!m) return "";
    return JSON.stringify([
      m.parent, m.child, m.friend, m.challenger, m.previous, m.next, m.hidden,
      m.links, m.mentions, m.blocks, m.drawings, m.doneTasks, m.linksSide,
      settings.words,
    ]);
  }

  function isCompassView() {
    const view = ctx.features?.get?.("views")?.current?.()?.view;
    return !view || view === "compass";
  }

  function getSideState(side) {
    let st = sideState.get(side);
    if (!st) {
      st = { scrollTop: 0, filter: "", filterOpen: false };
      sideState.set(side, st);
    }
    return st;
  }

  function currentCenterUid() {
    return ctx.state?.hood?.center?.uid || ctx.state?.current || "";
  }

  function hiddenForCenter(centerUid = currentCenterUid()) {
    return hiddenUidsForCenter(hiddenHere, centerUid);
  }

  function nodeByUid(uid) {
    if (!uid) return null;
    const hood = ctx.state?.hood ?? lastHood;
    if (!hood) return null;
    if (hood.allByZone) {
      for (const side of STACK_SIDES) {
        const hit = (hood.allByZone[side] ?? []).find((n) => n?.uid === uid);
        if (hit) return hit;
      }
    }
    return (hood.nodes ?? []).find((n) => n?.uid === uid) ?? null;
  }

  function titleForHiddenUid(uid) {
    const known = nodeByUid(uid);
    if (known?.title) return known.title;
    const snap = ctx.state?.snapshot;
    if (snap) {
      for (const harc of snap.out ?? []) {
        for (const v of harc.values ?? []) {
          if (v?.uid === uid && v.title) return v.title;
        }
      }
      for (const harc of snap.in ?? []) {
        if (harc.entity?.uid === uid && harc.entity.title) return harc.entity.title;
      }
      for (const m of snap.mentions ?? []) {
        if (m.page?.uid === uid && m.page.title) return m.page.title;
      }
    }
    try {
      const ent = ctx.host?.entity?.(uid);
      if (ent?.title) return ent.title;
    } catch {
      // Fall back to uid.
    }
    return uid;
  }

  function hiddenEntriesForCenter(centerUid = currentCenterUid()) {
    return hiddenForCenter(centerUid).map((uid) => ({ uid, title: titleForHiddenUid(uid) }));
  }

  async function persistHiddenHere(next) {
    if (!canWrite) return;
    hiddenHere = parseHiddenHere(next);
    savingCount += 1;
    try {
      await ctx.saveSetting(SETTING_IDS.hiddenHere, serializeHiddenHere(hiddenHere));
    } finally {
      savingCount -= 1;
    }
    if (ctx.state.settings?.filterReflow) ctx.rebuild();
    ctx.render();
  }

  async function hideHere(uid) {
    const centerUid = currentCenterUid();
    if (!centerUid || !uid || uid === centerUid) return;
    await persistHiddenHere(addHiddenHere(hiddenHere, centerUid, uid));
  }

  async function unhideHere(uid) {
    const centerUid = currentCenterUid();
    if (!centerUid || !uid) return;
    await persistHiddenHere(removeHiddenHere(hiddenHere, centerUid, uid));
  }

  async function unhideAllHere() {
    const centerUid = currentCenterUid();
    if (!centerUid) return;
    await persistHiddenHere(clearHiddenHere(hiddenHere, centerUid));
  }

  async function persistSideSizes(next) {
    sideSizes = parseSideSizes(next);
    savingCount += 1;
    try {
      await ctx.saveSetting(SETTING_IDS.sideSizes, serializeSideSizes(sideSizes));
    } finally {
      savingCount -= 1;
    }
    ctx.render();
  }

  // ---- stack cleanup ----

  function removeStack(side) {
    const entry = stackDom.get(side);
    if (!entry) return;
    for (const [uid, el] of entry.renderedNodes) {
      if (ctx.state.nodeEls.get(uid) === el) ctx.state.nodeEls.delete(uid);
      el.remove();
    }
    entry.renderedNodes.clear();
    entry.el?.remove?.();
    entry.edgeGroupEl?.remove?.();
    entry.clipEl?.remove?.();
    stackDom.delete(side);
  }

  function clearStacks() {
    for (const side of [...stackDom.keys()]) removeStack(side);
    if (hubTotalEl) {
      hubTotalEl.remove();
      hubTotalEl = null;
    }
  }

  // ---- stack DOM construction & windowed rendering ----

  function ensureEdgeDefs() {
    const layer = ctx.dom.edgeLayer;
    let defs = layer.querySelector("defs.compass-stack-defs");
    if (!defs) {
      defs = ctx.svg("defs", "compass-stack-defs");
      layer.prepend(defs);
    }
    return defs;
  }

  function ensureStack(side) {
    let entry = stackDom.get(side);
    if (entry && entry.el.isConnected) return entry;
    if (entry) removeStack(side);

    const el = ctx.el("div", `compass-stack compass-stack-${side}`);
    el.dataset.side = side;

    const headEl = ctx.el("div", "compass-stack-head");
    const headBtn = ctx.button("compass-stack-count", "", `Filter ${SIDE_NAME[side] || side}`);
    headBtn.dataset.side = side;
    const filterInput = ctx.el("input", "compass-stack-filter");
    filterInput.type = "search";
    filterInput.autocomplete = "off";
    filterInput.placeholder = `Filter ${SIDE_NAME[side]?.toLowerCase() || side}`;
    filterInput.setAttribute("aria-label", `Filter ${SIDE_NAME[side] || side}`);
    filterInput.hidden = true;
    headEl.append(headBtn, filterInput);

    const viewportEl = ctx.el("div", "compass-stack-viewport");
    const scrollTrackEl = ctx.el("div", "compass-stack-scrollbar");
    const scrollThumbEl = ctx.el("div", "compass-stack-thumb");
    scrollTrackEl.append(scrollThumbEl);

    const isHorizontalBand = side === "north" || side === "south";
    const resizeEl = ctx.el(
      "div",
      `compass-stack-resize compass-stack-resize-${isHorizontalBand ? "col" : "row"}`,
    );
    resizeEl.dataset.side = side;
    resizeEl.title = "Drag to resize; double-click to reset";
    resizeEl.setAttribute("role", "separator");
    resizeEl.setAttribute("aria-label", `Resize ${SIDE_NAME[side] || side} stack`);

    el.append(headEl, viewportEl, scrollTrackEl, resizeEl);
    ctx.dom.world.append(el);

    const clipId = `compass-stack-clip-${side}`;
    const clipEl = ctx.svg("clipPath");
    clipEl.setAttribute("id", clipId);
    const clipRect = ctx.svg("rect");
    clipEl.append(clipRect);

    const edgeGroupEl = ctx.svg("g", `compass-stack-edges compass-stack-edges-${side}`);
    edgeGroupEl.dataset.side = side;
    edgeGroupEl.setAttribute("clip-path", `url(#${clipId})`);

    headBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openSideFilter(side);
    });

    filterInput.addEventListener("input", () => {
      const st = getSideState(side);
      st.filter = filterInput.value;
      st.scrollTop = 0;
      renderStackWindow(side);
    });

    filterInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        clearAndCloseSideFilter(side);
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        closeSideFilterInput(side);
      }
    });

    filterInput.addEventListener("blur", () => {
      closeSideFilterInput(side);
    });

    resizeEl.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      const cur = stackDom.get(side);
      if (!cur?.spec) return;
      resizeDrag = {
        side,
        axis: cur.spec.axis,
        startX: event.clientX,
        startY: event.clientY,
        startSize: cur.spec.axis === "columns" ? cur.spec.cols : cur.spec.visRows,
        stride: cur.spec.axis === "columns" ? cur.spec.colStride : cur.spec.rowStride,
        currentSize: cur.spec.axis === "columns" ? cur.spec.cols : cur.spec.visRows,
        moved: false,
      };
      try { resizeEl.setPointerCapture?.(event.pointerId); } catch { /* synthetic event */ }
      ctx.dom.root.classList.add("compass-resizing");
    });

    resizeEl.addEventListener("dblclick", (event) => {
      event.preventDefault();
      event.stopPropagation();
      resizeDrag = null;
      ctx.dom.root.classList.remove("compass-resizing");
      void persistSideSizes(resetSideSize(sideSizes, side));
    });

    entry = {
      side,
      el,
      headEl,
      headBtn,
      filterInput,
      viewportEl,
      scrollTrackEl,
      scrollThumbEl,
      resizeEl,
      clipId,
      clipEl,
      clipRect,
      edgeGroupEl,
      renderedNodes: new Map(),
      spec: null,
      filtered: [],
      window: null,
    };
    stackDom.set(side, entry);
    return entry;
  }

  function openSideFilter(side) {
    const entry = stackDom.get(side);
    if (!entry) return;
    const st = getSideState(side);
    st.filterOpen = true;
    entry.headBtn.hidden = true;
    entry.filterInput.hidden = false;
    entry.filterInput.value = st.filter;
    entry.filterInput.focus({ preventScroll: true });
    entry.filterInput.select?.();
  }

  function closeSideFilterInput(side) {
    const entry = stackDom.get(side);
    if (!entry) return;
    const st = getSideState(side);
    st.filterOpen = false;
    entry.filterInput.hidden = true;
    entry.headBtn.hidden = false;
    syncHeaderLabel(side);
  }

  function clearAndCloseSideFilter(side) {
    const entry = stackDom.get(side);
    if (!entry) return;
    const st = getSideState(side);
    st.filter = "";
    st.filterOpen = false;
    st.scrollTop = 0;
    entry.filterInput.value = "";
    entry.filterInput.hidden = true;
    entry.headBtn.hidden = false;
    renderStackWindow(side);
    entry.headBtn.focus?.({ preventScroll: true });
  }

  function syncHeaderLabel(side) {
    const entry = stackDom.get(side);
    if (!entry || !entry.spec) return;
    const st = getSideState(side);
    const total = (lastHood?.allByZone?.[side] ?? []).length;
    const filtering = Boolean(st.filter.trim());
    entry.headBtn.textContent = stackHeaderText({
      capacity: entry.spec.capacity,
      total,
      filteredTotal: entry.filtered.length,
      filtering,
    });
    entry.headBtn.classList.toggle("compass-stack-filtered", filtering);
  }

  function buildStackCard(node, side) {
    const element = ctx.el("div");
    element.dataset.uid = node.uid;
    element.tabIndex = 0;
    element.setAttribute("role", "button");
    updateStackCard(element, node, side);
    return element;
  }

  function updateStackCard(element, node, side) {
    const parts = ["compass-node", "compass-stack-node"];
    if (node.writable) parts.push("compass-writable");
    element.className = parts.join(" ");
    element.dataset.zone = side;
    element.dataset.style = node.style;
    element.dataset.kind = node.kind;
    if (node.task === "todo" || node.task === "done") element.dataset.task = node.task;
    else delete element.dataset.task;

    const showLabels = ctx.state.settings?.labels !== false;
    const hasAlias = showLabels && typeof node.alias === "string" && node.alias.length > 0;
    const visible = hasAlias ? node.alias : node.title;
    const info = typeof ctx.cachedTypeInfo === "function"
      ? ctx.cachedTypeInfo(node)
      : { icon: "document", hue: null };
    ctx.applyHue(element, info.hue);
    const isTask = node.task === "todo" || node.task === "done";
    const iconEl = ctx.iconSpan(info.icon, isTask ? "compass-node-icon compass-task-icon" : "compass-node-icon");
    const titleEl = fillLabel(ctx.el("span", "compass-node-title"), visible, hasAlias ? null : node.parts);
    const prevCounts = element.querySelector(".compass-node-counts");
    element.replaceChildren(iconEl, titleEl);
    if (prevCounts) element.append(prevCounts);

    const isEmpty = typeof ctx.emptyNode === "function" ? ctx.emptyNode(node) : false;
    element.classList.toggle("compass-empty-page", isEmpty);
    element.classList.toggle("compass-fade", lastHidden.has(node.uid));
    if (isEmpty) {
      const start = ctx.iconButton("compass-start", "edit", "Start writing");
      start.dataset.uid = node.uid;
      element.append(start);
    }
    const why = node.label ? ` — ${node.label}` : "";
    element.setAttribute("aria-label", `${node.title}, ${SIDE_NAME[side] || side}${why}`);
    element.title = isEmpty ? `${node.title} — Empty page` : `${node.title}${why}`;
  }

  function renderStackEdges(entry, visibleCards) {
    const spec = entry.spec;
    const vp = spec.viewport;
    const defs = ensureEdgeDefs();
    if (!entry.clipEl.isConnected) defs.append(entry.clipEl);
    if (!entry.edgeGroupEl.isConnected) ctx.dom.edgeLayer.append(entry.edgeGroupEl);

    const side = entry.side;
    if (side === "north") {
      entry.clipRect.setAttribute("x", "-100000");
      entry.clipRect.setAttribute("y", String(vp.top));
      entry.clipRect.setAttribute("width", "200000");
      entry.clipRect.setAttribute("height", String(Math.max(1, 100000 - vp.top)));
    } else if (side === "south") {
      entry.clipRect.setAttribute("x", "-100000");
      entry.clipRect.setAttribute("y", "-100000");
      entry.clipRect.setAttribute("width", "200000");
      entry.clipRect.setAttribute("height", String(Math.max(1, vp.bottom + 100000)));
    } else {
      entry.clipRect.setAttribute("x", "-100000");
      entry.clipRect.setAttribute("y", String(vp.top));
      entry.clipRect.setAttribute("width", "200000");
      entry.clipRect.setAttribute("height", String(Math.max(1, vp.h)));
    }

    entry.edgeGroupEl.replaceChildren();
    const wordsFeature = ctx.features?.get?.("words");
    const centerTitle = lastHood?.center?.title ?? "";
    const placedLabels = [];
    const blockers = visibleCards.map(({ box }) => ({
      left: box.x - box.w / 2,
      right: box.x + box.w / 2,
      top: box.y - box.h / 2,
      bottom: box.y + box.h / 2,
    }));
    blockers.push({ left: spec.left, right: spec.right, top: spec.top, bottom: spec.bottom });
    if (lastCenterBox) {
      blockers.push({
        left: -lastCenterBox.w / 2 - 20,
        right: lastCenterBox.w / 2 + 20,
        top: -lastCenterBox.h / 2,
        bottom: lastCenterBox.h / 2 + (hubTotalEl ? 30 : 6),
      });
    }

    for (const { node, box } of visibleCards) {
      if (box.y + box.h / 2 <= vp.top || box.y - box.h / 2 >= vp.bottom) continue;
      if (side === "siblings") continue;
      const clampedBox = { ...box };
      if (side === "south" && clampedBox.y - clampedBox.h / 2 < vp.top) {
        clampedBox.y = vp.top + clampedBox.h / 2;
      } else if (side === "north" && clampedBox.y + clampedBox.h / 2 > vp.bottom) {
        clampedBox.y = vp.bottom - clampedBox.h / 2;
      }
      const shape = ctx.edgeFromCenter(clampedBox);
      const group = ctx.svg("g", "compass-edge");
      group.dataset.uid = node.uid;
      group.dataset.style = node.style;
      group.dataset.side = edgeSideFor(node);
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      if (node.style === "typed") {
        const primary = node.evidence?.find?.((item) => item?.kind === "typed");
        const wordColor = (primary?.attribute && wordsFeature?.describe?.(primary.attribute)?.color)
          || (primary?.caption && wordsFeature?.describe?.(primary.caption)?.color)
          || "";
        if (isHue(wordColor)) group.dataset.wordHue = wordColor.toLowerCase();
      }
      const tip = edgeTooltipText(node, { centerTitle, titleOf: ctx.titleOf });
      if (tip) {
        group.dataset.tip = tip;
        group.setAttribute("aria-label", tip);
      }
      const hit = ctx.svg("path", "compass-edge-hit");
      hit.setAttribute("d", shape.d);
      const line = ctx.svg("path", "compass-edge-line");
      line.setAttribute("d", shape.d);
      group.append(hit, line);
      if (node.label) {
        const shownLabel = node.label.length > 48 ? `${node.label.slice(0, 47)}…` : node.label;
        const labelEl = ctx.svg("text", "compass-edge-label");
        labelEl.setAttribute("x", String(shape.mid[0]));
        labelEl.setAttribute("y", String(shape.mid[1] - 4));
        labelEl.textContent = shownLabel;
        const estW = Math.max(24, shownLabel.length * 6.4 + 6);
        const estH = 15;
        const bbox = {
          left: shape.mid[0] - estW / 2,
          right: shape.mid[0] + estW / 2,
          top: shape.mid[1] - 4 - estH,
          bottom: shape.mid[1] - 4,
        };
        const overlapsNode = blockers.some((r) => boxesOverlap(r, bbox, 4, 4));
        const overlapsLabel = !overlapsNode && placedLabels.some((prev) => boxesOverlap(prev, bbox, 8, 8));
        if (overlapsNode) labelEl.classList.add("compass-edge-label-covered");
        else if (overlapsLabel) labelEl.classList.add("compass-edge-label-hidden");
        else placedLabels.push(bbox);
        group.append(labelEl);
      }
      entry.edgeGroupEl.append(group);
    }
  }

  function renderStackWindow(side) {
    const entry = stackDom.get(side);
    if (!entry || !entry.spec || !lastHood) return;
    const spec = entry.spec;
    const st = getSideState(side);
    const allNodes = lastHood.allByZone?.[side] ?? [];
    const filtered = filterSideNodes(allNodes, st.filter);
    entry.filtered = filtered;

    const win = visibleWindow({
      total: filtered.length,
      cols: spec.cols,
      viewportH: spec.viewportH,
      cardH: spec.cardH,
      gap: spec.gap,
      scrollTop: st.scrollTop,
      overscan: 1,
    });
    st.scrollTop = win.scrollTop;
    entry.window = win;

    syncHeaderLabel(side);

    // Scrollbar indicator
    if (win.maxScrollTop > 0 && win.contentH > 0) {
      entry.scrollTrackEl.hidden = false;
      const ratio = Math.min(1, spec.viewportH / win.contentH);
      const thumbH = Math.max(20, Math.round(spec.viewportH * ratio));
      const travel = Math.max(0, spec.viewportH - thumbH);
      const thumbTop = Math.round((win.scrollTop / win.maxScrollTop) * travel);
      entry.scrollThumbEl.style.height = `${thumbH}px`;
      entry.scrollThumbEl.style.transform = `translateY(${thumbTop}px)`;
    } else {
      entry.scrollTrackEl.hidden = true;
    }

    const wantUids = new Set();
    const visibleCards = [];
    for (let i = win.startIndex; i < win.endIndex; i += 1) {
      const node = filtered[i];
      if (!node) continue;
      wantUids.add(node.uid);
    }

    for (const [uid, el] of entry.renderedNodes) {
      if (wantUids.has(uid)) continue;
      if (ctx.state.nodeEls.get(uid) === el) ctx.state.nodeEls.delete(uid);
      el.remove();
      entry.renderedNodes.delete(uid);
    }

    const vp = spec.viewport;
    for (let i = win.startIndex; i < win.endIndex; i += 1) {
      const node = filtered[i];
      if (!node) continue;
      const row = Math.floor(i / spec.cols);
      const col = i % spec.cols;
      const localX = col * spec.colStride;
      const localY = row * spec.rowStride - win.scrollTop;

      let el = entry.renderedNodes.get(node.uid);
      if (!el) {
        el = buildStackCard(node, side);
        entry.viewportEl.append(el);
        entry.renderedNodes.set(node.uid, el);
      } else {
        updateStackCard(el, node, side);
      }
      el.dataset.stackIndex = String(i);
      el.style.width = `${spec.cardW}px`;
      el.style.height = `${spec.cardH}px`;
      el.style.transform = `translate(${localX}px, ${localY}px)`;
      ctx.state.nodeEls.set(node.uid, el);

      visibleCards.push({
        node,
        box: {
          uid: node.uid,
          zone: side,
          x: vp.left + localX + spec.cardW / 2,
          y: vp.top + localY + spec.cardH / 2,
          w: spec.cardW,
          h: spec.cardH,
        },
      });
    }

    renderStackEdges(entry, visibleCards);

    // Apply lens styles/fades to visible stacked cards & edges without making Roam calls.
    const lensesFeature = ctx.features?.get?.("lenses");
    lensesFeature?.styleElements?.(
      visibleCards.map((item) => item.node),
      entry.renderedNodes,
      entry.edgeGroupEl,
    );
  }

  function renderHubTotal(geometry) {
    const snap = ctx.state?.snapshot;
    const text = snap?.backlinkCount === BACKLINK_PULL_CAP
      ? formatHubTotal(snap.backlinkCount, snap.backlinkTotal)
      : "";
    if (!text || !geometry?.center) {
      if (hubTotalEl) {
        hubTotalEl.remove();
        hubTotalEl = null;
      }
      return;
    }
    if (!hubTotalEl || !hubTotalEl.isConnected) {
      hubTotalEl = ctx.el("div", "compass-hub-total");
      ctx.dom.world.append(hubTotalEl);
    }
    hubTotalEl.textContent = text;
    hubTotalEl.style.transform = `translate(-50%, ${geometry.center.h / 2 + 8}px)`;
  }

  // ---- keyboard navigation inside stacks ----

  function scrollRowIntoView(side, row) {
    const entry = stackDom.get(side);
    if (!entry?.spec) return;
    const st = getSideState(side);
    const { rowStride, cardH, viewportH } = entry.spec;
    const rowTop = row * rowStride;
    const rowBottom = rowTop + cardH;
    if (rowTop < st.scrollTop) {
      st.scrollTop = rowTop;
    } else if (rowBottom > st.scrollTop + viewportH) {
      st.scrollTop = rowBottom - viewportH;
    }
  }

  function focusStackIndex(side, targetIndex) {
    const entry = stackDom.get(side);
    if (!entry || !entry.filtered.length) return false;
    const clamped = Math.max(0, Math.min(entry.filtered.length - 1, targetIndex));
    const targetNode = entry.filtered[clamped];
    if (!targetNode) return false;
    const row = Math.floor(clamped / entry.spec.cols);
    scrollRowIntoView(side, row);
    renderStackWindow(side);
    const el = entry.renderedNodes.get(targetNode.uid);
    if (el) {
      el.focus({ preventScroll: true });
      return true;
    }
    return false;
  }

  // ---- counts on a node (Section 7) ----

  function clearCountsOnElement(element) {
    if (!element) return;
    element.querySelector?.(".compass-node-counts")?.remove?.();
  }

  function clearCountsForUid(uid) {
    if (!uid) return;
    const el = ctx.state.nodeEls.get(uid);
    if (el) clearCountsOnElement(el);
  }

  function renderCountsOnElement(element, counts) {
    if (!element || !element.isConnected || !counts) return;
    clearCountsOnElement(element);
    const pairs = [
      ["north", counts.north],
      ["south", counts.south],
      ["west", counts.west],
      ["east", counts.east],
    ].filter(([, n]) => Number.isFinite(n) && n > 0);
    if (!pairs.length) return;
    const wrap = ctx.el("span", "compass-node-counts");
    wrap.setAttribute("aria-hidden", "true");
    for (const [side, n] of pairs) {
      const badge = ctx.el("span", `compass-nc compass-nc-${side}`, String(n));
      badge.dataset.side = side;
      wrap.append(badge);
    }
    element.append(wrap);
  }

  function showCountsFor(uid, element) {
    if (!uid || !element || !element.isConnected) return;
    if (element.classList.contains("compass-node-center") || element.dataset.kind === "group") return;
    let counts = countCache.get(uid);
    if (!counts) {
      if (typeof ctx.host?.neighborCounts !== "function") return;
      try {
        counts = ctx.host.neighborCounts(uid, ctx.state.settings?.model);
      } catch (error) {
        console.error("[compass] neighbor counts", error);
        return;
      }
      if (!counts) return;
      countCache.set(uid, counts);
    }
    renderCountsOnElement(element, counts);
  }

  function cancelFocusCount() {
    focusCountTimer = ctx.cancel(focusCountTimer);
  }

  function cancelHoverCount() {
    hoverCountTimer = ctx.cancel(hoverCountTimer);
    if (hoverCountUid && hoverCountUid !== selectedCountUid) {
      clearCountsForUid(hoverCountUid);
    }
    hoverCountUid = null;
  }

  // ---- event listeners (all inside Compass overlay!) ----

  ctx.lifecycle.event(ctx.dom.stage, "pointerover", (event) => {
    const nodeEl = event.target?.closest?.(".compass-node[data-uid]");
    if (!nodeEl || nodeEl.classList.contains("compass-node-center") || nodeEl.dataset.kind === "group") {
      if (hoverCountUid) cancelHoverCount();
      return;
    }
    const uid = nodeEl.dataset.uid;
    if (!uid) return;
    if (uid === hoverCountUid && (hoverCountTimer != null || nodeEl.querySelector(".compass-node-counts"))) return;
    cancelHoverCount();
    hoverCountUid = uid;
    hoverCountTimer = ctx.later(() => {
      hoverCountTimer = null;
      if (hoverCountUid !== uid) return;
      const currentEl = ctx.state.nodeEls.get(uid) ?? nodeEl;
      if (currentEl?.isConnected) showCountsFor(uid, currentEl);
    }, COUNT_DELAY_MS);
  });

  ctx.lifecycle.event(ctx.dom.stage, "pointerout", (event) => {
    if (!hoverCountUid) return;
    const nextNode = event.relatedTarget?.closest?.(".compass-node[data-uid]");
    if (nextNode && nextNode.dataset.uid === hoverCountUid) return;
    cancelHoverCount();
  });

  ctx.lifecycle.event(ctx.dom.stage, "focusin", (event) => {
    const nodeEl = event.target?.closest?.(".compass-node[data-uid]");
    cancelFocusCount();
    if (!nodeEl || nodeEl.classList.contains("compass-node-center") || nodeEl.dataset.kind === "group") {
      if (selectedCountUid && selectedCountUid !== hoverCountUid) clearCountsForUid(selectedCountUid);
      selectedCountUid = null;
      return;
    }
    const uid = nodeEl.dataset.uid;
    if (!uid) return;
    if (selectedCountUid && selectedCountUid !== uid && selectedCountUid !== hoverCountUid) {
      clearCountsForUid(selectedCountUid);
    }
    selectedCountUid = uid;
    // A key press that moves the selection must not read on every step: cached counts show at once, a new read waits.
    if (countCache.has(uid)) {
      showCountsFor(uid, nodeEl);
      return;
    }
    focusCountTimer = ctx.later(() => {
      focusCountTimer = null;
      if (selectedCountUid !== uid) return;
      const currentEl = ctx.state.nodeEls.get(uid) ?? nodeEl;
      if (currentEl?.isConnected) showCountsFor(uid, currentEl);
    }, COUNT_DELAY_MS);
  });

  ctx.lifecycle.event(ctx.dom.stage, "focusout", (event) => {
    if (!selectedCountUid) return;
    cancelFocusCount();
    const nextNode = event.relatedTarget?.closest?.(".compass-node[data-uid]");
    if (nextNode && nextNode.dataset.uid === selectedCountUid) return;
    if (selectedCountUid !== hoverCountUid) clearCountsForUid(selectedCountUid);
    selectedCountUid = null;
  });

  ctx.lifecycle.event(ctx.dom.root, "pointermove", (event) => {
    if (!resizeDrag) return;
    const zoom = ctx.state.zoom || 1;
    const deltaPx = resizeDrag.axis === "columns"
      ? (event.clientX - resizeDrag.startX) / zoom
      : (event.clientY - resizeDrag.startY) / zoom;
    const steps = Math.round(deltaPx / Math.max(1, resizeDrag.stride));
    const nextMap = setSideSize(sideSizes, resizeDrag.side, resizeDrag.startSize + steps);
    const nextSize = nextMap.sides[resizeDrag.side];
    if (nextSize != null && nextSize !== resizeDrag.currentSize) {
      resizeDrag.currentSize = nextSize;
      resizeDrag.moved = true;
      sideSizes = nextMap;
      ctx.render();
    }
  });

  const finishResize = () => {
    if (!resizeDrag) return;
    const drag = resizeDrag;
    resizeDrag = null;
    ctx.dom.root.classList.remove("compass-resizing");
    if (drag.moved) {
      void persistSideSizes(sideSizes);
    }
  };
  ctx.lifecycle.event(ctx.dom.root, "pointerup", finishResize);
  ctx.lifecycle.event(ctx.dom.root, "pointercancel", finishResize);

  // ---- feature hooks ----

  function onSettings(settings) {
    if (!settings) return;
    const nextKey = modelCountKey(settings);
    if (lastCountModelKey && nextKey !== lastCountModelKey) {
      countCache.clear();
    }
    lastCountModelKey = nextKey;
    if (savingCount === 0) {
      sideSizes = parseSideSizes(settings.sideSizes);
      hiddenHere = parseHiddenHere(settings.hiddenHere);
    }
  }

  function onNavigate({ changed } = {}) {
    if (!changed) return;
    cancelHoverCount();
    cancelFocusCount();
    if (selectedCountUid) {
      clearCountsForUid(selectedCountUid);
      selectedCountUid = null;
    }
    sideState.clear();
  }

  function onClose() {
    cancelHoverCount();
    cancelFocusCount();
    selectedCountUid = null;
    resizeDrag = null;
    ctx.dom.root.classList.remove("compass-resizing");
    sideState.clear();
    clearStacks();
  }

  function clearView() {
    clearStacks();
  }

  function layoutOptions(options) {
    if (!isCompassView()) return options;
    const hood = ctx.state?.hood;
    if (!hood?.allByZone || ctx.state.settings?.group) return options;
    const maxPerZone = hood.settings?.maxPerZone ?? 12;
    const stacks = {};
    let any = false;
    for (const side of STACK_SIDES) {
      if (ctx.isZoneExpanded?.(side)) continue;
      const members = hood.allByZone[side] ?? [];
      if (!members.length) continue;
      const st = sideState.get(side);
      const hasFilter = Boolean(st?.filter || st?.filterOpen);
      const hasCustom = sideSizes.sides?.[side] != null;
      const dims = stackDimensions(side, { maxPerZone, sideSizes });
      if (members.length > dims.capacity || members.length > maxPerZone || hasFilter || (hasCustom && members.length > maxPerZone)) {
        stacks[side] = dims;
        any = true;
      }
    }
    if (!any) return options;
    return { ...options, stacks };
  }

  function hiddenUids(uids, hood) {
    const centerUid = hood?.center?.uid || ctx.state?.current || "";
    const extra = hiddenForCenter(centerUid);
    if (!extra.length) return Array.isArray(uids) ? uids : [];
    const out = new Set(Array.isArray(uids) ? uids : []);
    for (const uid of extra) out.add(uid);
    return [...out];
  }

  function afterRender({ hood, geometry, view, hidden } = {}) {
    if (view !== "compass" || !hood || !geometry) {
      clearStacks();
      return;
    }
    lastHood = hood;
    lastCenterBox = geometry.center ?? null;
    lastHidden = hidden instanceof Set ? hidden : new Set(hidden ?? []);
    renderHubTotal(geometry);

    const activeSides = new Set(Object.keys(geometry.stacks ?? {}));
    for (const side of [...stackDom.keys()]) {
      if (!activeSides.has(side)) removeStack(side);
    }

    for (const side of activeSides) {
      const spec = geometry.stacks[side];
      const entry = ensureStack(side);
      entry.spec = spec;
      entry.el.style.width = `${spec.w}px`;
      entry.el.style.height = `${spec.h}px`;
      entry.el.style.transform = `translate(${spec.left}px, ${spec.top}px)`;
      entry.viewportEl.style.left = `${spec.padX}px`;
      entry.viewportEl.style.top = `${spec.headerH + spec.padY}px`;
      entry.viewportEl.style.width = `${spec.viewportW}px`;
      entry.viewportEl.style.height = `${spec.viewportH}px`;
      entry.scrollTrackEl.style.top = `${spec.headerH + spec.padY}px`;
      entry.scrollTrackEl.style.height = `${spec.viewportH}px`;
      const st = getSideState(side);
      entry.headBtn.hidden = st.filterOpen;
      entry.filterInput.hidden = !st.filterOpen;
      if (st.filterOpen && entry.filterInput.value !== st.filter) {
        entry.filterInput.value = st.filter;
      }
      renderStackWindow(side);
    }

    // Re-attach cached neighbor counts if a hover/selection survived a re-render.
    for (const activeUid of new Set([hoverCountUid, selectedCountUid])) {
      if (!activeUid) continue;
      const el = ctx.state.nodeEls.get(activeUid);
      const cached = countCache.get(activeUid);
      if (el?.isConnected && cached) renderCountsOnElement(el, cached);
    }
  }

  function stackAtPoint(event) {
    const direct = event.target?.closest?.(".compass-stack[data-side]");
    if (direct?.dataset?.side && stackDom.has(direct.dataset.side)) return direct.dataset.side;
    if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return null;
    for (const [side, entry] of stackDom) {
      const rect = entry.el.getBoundingClientRect?.();
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      if (
        event.clientX >= rect.left
        && event.clientX <= rect.right
        && event.clientY >= rect.top
        && event.clientY <= rect.bottom
      ) {
        return side;
      }
    }
    return null;
  }

  function onWheel(event) {
    if (!isCompassView() || stackDom.size === 0) return false;
    if (ctx.features?.get?.("peek")?.contains?.(event.target)) return false;
    const side = stackAtPoint(event);
    if (!side) return false;
    event.preventDefault();
    const entry = stackDom.get(side);
    if (!entry?.spec) return true;
    const st = getSideState(side);
    const rawDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const zoom = ctx.state.zoom || 1;
    const delta = rawDelta / Math.max(0.25, zoom);
    const prev = st.scrollTop;
    st.scrollTop = Math.max(0, st.scrollTop + delta);
    renderStackWindow(side);
    void prev;
    return true;
  }

  function onKey(event) {
    if (!isCompassView() || stackDom.size === 0) return false;
    const active = globalThis.document?.activeElement;
    const stackEl = active?.closest?.(".compass-stack[data-side]");
    const nodeEl = active?.closest?.(".compass-node[data-uid]");
    if (!stackEl || !nodeEl) return false;
    const side = stackEl.dataset.side;
    const entry = stackDom.get(side);
    if (!entry?.spec || !entry.filtered.length) return false;
    if (event.altKey || event.ctrlKey || event.metaKey) return false;

    const uid = nodeEl.dataset.uid;
    const index = entry.filtered.findIndex((item) => item.uid === uid);
    if (index < 0) return false;
    const { cols, visRows } = entry.spec;
    const pageStep = cols * visRows;

    if (event.key === "PageDown") {
      return focusStackIndex(side, index + pageStep);
    }
    if (event.key === "PageUp") {
      return focusStackIndex(side, index - pageStep);
    }
    if (event.key === "ArrowDown" && !event.shiftKey) {
      if (index + cols < entry.filtered.length) return focusStackIndex(side, index + cols);
      return false;
    }
    if (event.key === "ArrowUp" && !event.shiftKey) {
      if (index - cols >= 0) return focusStackIndex(side, index - cols);
      return false;
    }
    if (event.key === "ArrowRight" && !event.shiftKey && cols > 1) {
      const col = index % cols;
      if (col + 1 < cols && index + 1 < entry.filtered.length) return focusStackIndex(side, index + 1);
      return false;
    }
    if (event.key === "ArrowLeft" && !event.shiftKey && cols > 1) {
      const col = index % cols;
      if (col > 0) return focusStackIndex(side, index - 1);
      return false;
    }
    return false;
  }

  function onEscape() {
    for (const [side, st] of sideState) {
      if (st.filterOpen || st.filter) {
        clearAndCloseSideFilter(side);
        return true;
      }
    }
    return false;
  }

  function nodeMenu(uid, node) {
    if (!canWrite || !node || !uid || uid === currentCenterUid() || node.kind === "group") return [];
    return [{ title: "Hide here", run: () => hideHere(uid) }];
  }

  function edgeMenu(uid, node) {
    if (!canWrite || !node || !uid || uid === currentCenterUid() || node.kind === "group") return [];
    return [{ title: "Hide here", run: () => hideHere(uid) }];
  }

  function stackInfo(side) {
    const entry = stackDom.get(side);
    if (!entry) return null;
    const st = getSideState(side);
    return {
      side,
      spec: entry.spec,
      total: (lastHood?.allByZone?.[side] ?? []).length,
      filteredTotal: entry.filtered.length,
      renderedCount: entry.renderedNodes.size,
      scrollTop: st.scrollTop,
      filter: st.filter,
    };
  }

  return {
    name: "busy",
    hiddenForCenter,
    hiddenEntriesForCenter,
    hideHere,
    unhideHere,
    unhideAllHere,
    nodeByUid,
    stackInfo,
    clearCountsCache() { countCache.clear(); },
    onSettings,
    onNavigate,
    onClose,
    clearView,
    layoutOptions,
    hiddenUids,
    afterRender,
    onWheel,
    onKey,
    onEscape,
    nodeMenu,
    edgeMenu,
  };
}

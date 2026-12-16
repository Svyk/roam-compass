import { formatCount } from "../../model/count.js";
import { factsFor } from "../../model/facts.js";
import { sideAt } from "../../model/layout.js";
import { createTrail as createTrailModel, formatRelativeTime } from "../../model/trail.js";
import { copyText } from "../clipboard.js";

const STRIP_BUILD_CAP = 24;
const STRIP_LIVE_TTL_MS = 30_000;

function visitCountLabel(count) {
  return `${formatCount(count)} ${count === 1 ? "visit" : "visits"}`;
}

function isAltShortcut(event, letter, code) {
  if (!event?.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (event.code === code) return true;
  return typeof event.key === "string" && event.key.toLowerCase() === letter;
}

export function createTrail(ctx) {
  const trail = createTrailModel();
  const hasDom = Boolean(
    ctx?.dom?.root
    && typeof ctx?.el === "function"
    && typeof ctx?.button === "function"
    && ctx?.lifecycle?.node
    && ctx?.lifecycle?.event,
  );

  let barBtn = null;
  let panel = null;
  let countEl = null;
  let listEl = null;
  let copyBtn = null;
  let startBtn = null;
  let refreshTimer = null;
  let justOpened = false;

  let strip = null;
  let stripItems = null;
  let stripMore = null;
  let stripGhost = null;
  let stripDrag = null;
  let suppressClickUntil = 0;
  const stripLive = new Map();

  function hasAddFeature() {
    return ctx?.host?.can?.write !== false && typeof ctx?.features?.get?.("add")?.open === "function";
  }

  // The strip re-renders on every settings change, navigation, reload and resize, so its page
  // lookups are cached for a short time and only the entries that can be drawn are looked up.
  function stripEntity(uid) {
    const now = Date.now();
    const hit = stripLive.get(uid);
    if (hit && now - hit.at < STRIP_LIVE_TTL_MS) return hit.live;
    const live = ctx?.host?.entity?.(uid) ?? null;
    stripLive.set(uid, { live, at: now });
    return live;
  }

  function isStripEnabled() {
    return ctx?.state?.settings?.trailStrip !== false;
  }

  function isCompassView() {
    const view = ctx?.dom?.root?.dataset?.view || ctx?.features?.get?.("views")?.current?.()?.view;
    return !view || view === "compass";
  }

  function setHotHint(side) {
    const hints = ctx?.dom?.stage?.querySelectorAll?.(".compass-hint");
    if (!hints) return;
    for (const hint of hints) {
      const match = Boolean(side && hint.classList?.contains?.(`compass-hint-${side}`));
      hint.classList?.toggle?.("compass-hint-hot", match);
    }
  }

  function clearStripDrag() {
    if (stripDrag?.hoveredNodeEl) {
      stripDrag.hoveredNodeEl.classList?.remove?.("compass-drop-target");
    }
    stripDrag = null;
    if (stripGhost) stripGhost.hidden = true;
    ctx?.dom?.root?.classList?.remove?.("compass-dragging");
    setHotHint(null);
  }

  function renderStrip() {
    if (!strip || !stripItems || !stripMore) return;
    const unique = trail.uniqueEntries();
    const visible = isStripEnabled() && unique.length > 0;
    strip.hidden = !visible;
    ctx?.dom?.root?.classList?.toggle?.("compass-has-trail-strip", visible);
    stripItems.replaceChildren();
    stripMore.hidden = true;
    stripMore.textContent = "";
    if (!visible) return;

    const currentUid = ctx?.state?.current || unique[0]?.uid || "";
    const draggable = hasAddFeature();
    const pageNodes = unique
      .filter((entry) => entry.kind !== "block")
      .map((entry) => ({ uid: entry.uid, kind: "page", title: entry.title }));
    const sessionAttrs = typeof ctx?.sessionAttrs === "function" ? ctx.sessionAttrs() : null;
    const factMap = pageNodes.length && sessionAttrs
      ? factsFor(pageNodes, sessionAttrs, { typeAttribute: ctx?.state?.settings?.typeAttribute || "Type" })
      : null;

    const built = [];
    for (const entry of unique.slice(0, STRIP_BUILD_CAP)) {
      const live = stripEntity(entry.uid);
      const missing = live == null;
      if (!missing && live.kind === "page" && live.title && live.title !== entry.title) {
        trail.retitle(entry.uid, live.title);
        entry.title = live.title;
      }
      const displayTitle = (!missing && live?.title) ? live.title : (entry.title || entry.uid);
      const item = ctx.button("compass-trail-strip-item");
      item.dataset.uid = entry.uid;
      item.dataset.kind = entry.kind;
      item.dataset.draggable = draggable && !missing ? "true" : "false";
      if (draggable && !missing) item.classList.add("compass-trail-strip-draggable");
      if (entry.uid === currentUid) {
        item.classList.add("compass-trail-strip-current");
        item.setAttribute("aria-current", "page");
      }
      if (missing) {
        item.classList.add("compass-trail-strip-missing");
        item.disabled = true;
      }
      item.title = displayTitle;
      if (typeof ctx.typeInfo === "function" && typeof ctx.iconSpan === "function") {
        const info = ctx.typeInfo({ uid: entry.uid, kind: entry.kind, title: displayTitle }, factMap);
        const ic = ctx.iconSpan(info.icon, "compass-type-icon");
        ctx.applyHue?.(ic, info.hue);
        item.append(ic);
      }
      item.append(ctx.el("span", "compass-trail-strip-title", displayTitle));
      stripItems.append(item);
      built.push(item);
    }

    const availWidth = strip.clientWidth ? strip.clientWidth - 20 : 0;
    if (availWidth <= 0 || built.length <= 1) return;
    const beyondCap = unique.length - built.length;

    const gap = 6;
    const widths = built.map((el) => {
      const rectW = el.getBoundingClientRect?.().width ?? 0;
      return Math.ceil(rectW || el.offsetWidth || 0);
    });
    const totalAll = widths.reduce((sum, w, idx) => sum + w + (idx > 0 ? gap : 0), 0);
    if (totalAll <= availWidth && beyondCap === 0) return;

    const moreReserve = 44;
    const budget = Math.max(80, availWidth - moreReserve - gap);
    let used = 0;
    let keep = 0;
    for (let i = 0; i < widths.length; i += 1) {
      const next = used + (i > 0 ? gap : 0) + widths[i];
      if (i > 0 && next > budget) break;
      used = next;
      keep = i + 1;
    }
    const overflow = unique.length - keep;
    if (overflow > 0) {
      for (let i = keep; i < built.length; i += 1) {
        built[i].remove();
      }
      stripMore.textContent = `+${formatCount(overflow)}`;
      stripMore.title = `Show all ${formatCount(unique.length)} visited pages`;
      stripMore.setAttribute("aria-label", `Show ${formatCount(overflow)} more pages in Footprints`);
      stripMore.hidden = false;
    }
  }

  function findDropNodeAt(clientX, clientY, draggedUid) {
    const world = ctx?.dom?.world;
    if (!world || typeof world.querySelectorAll !== "function") return null;
    const candidates = world.querySelectorAll(".compass-node[data-uid]");
    for (const el of candidates) {
      if (!el || el.hidden) continue;
      if (el.dataset.kind === "group") continue;
      if (el.dataset.uid === draggedUid) continue;
      const rect = el.getBoundingClientRect?.();
      if (!rect || (rect.width === 0 && rect.height === 0)) continue;
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return el;
      }
    }
    return null;
  }

  function updateStripDragTarget(clientX, clientY) {
    if (!stripDrag) return;
    if (stripDrag.hoveredNodeEl) {
      stripDrag.hoveredNodeEl.classList?.remove?.("compass-drop-target");
      stripDrag.hoveredNodeEl = null;
    }
    stripDrag.hoveredUid = null;
    stripDrag.hoveredSide = null;

    const stage = ctx?.dom?.stage;
    const stageRect = stage?.getBoundingClientRect?.();
    const insideStage = Boolean(
      stageRect
      && stageRect.width > 0
      && stageRect.height > 0
      && clientX >= stageRect.left
      && clientX <= stageRect.right
      && clientY >= stageRect.top
      && clientY <= stageRect.bottom,
    );
    if (!insideStage) {
      setHotHint(null);
      return;
    }

    const hitNode = findDropNodeAt(clientX, clientY, stripDrag.uid);
    if (hitNode) {
      stripDrag.hoveredNodeEl = hitNode;
      stripDrag.hoveredUid = hitNode.dataset.uid;
      hitNode.classList?.add?.("compass-drop-target");
      setHotHint(null);
      return;
    }

    if (isCompassView() && ctx?.state?.geometry?.center && typeof ctx?.clientToWorld === "function") {
      const worldPt = ctx.clientToWorld(clientX, clientY);
      const side = sideAt(worldPt, ctx.state.geometry.center, ctx.state.geometry.flip === true);
      stripDrag.hoveredSide = side;
      setHotHint(side);
    } else {
      setHotHint(null);
    }
  }

  function isPanelOpen() {
    return Boolean(panel && !panel.hidden);
  }

  function stopRefreshTimer() {
    if (refreshTimer != null && typeof ctx?.cancel === "function") {
      refreshTimer = ctx.cancel(refreshTimer);
    } else {
      refreshTimer = null;
    }
  }

  function armRefreshTimer() {
    stopRefreshTimer();
    if (!isPanelOpen() || typeof ctx?.later !== "function") return;
    refreshTimer = ctx.later(() => {
      refreshTimer = null;
      if (!isPanelOpen()) return;
      renderPanel({ preserveScroll: true, preserveFocus: true });
      armRefreshTimer();
    }, 30_000);
  }

  function recordVisit(uid) {
    if (typeof uid !== "string" || !uid.trim()) return;
    const found = ctx?.host?.entity?.(uid) ?? null;
    const entry = found
      ? {
          uid: found.uid || uid,
          kind: found.kind === "block" ? "block" : "page",
          title: found.title || ctx?.titleOf?.(uid) || uid,
        }
      : {
          uid,
          kind: "page",
          title: ctx?.titleOf?.(uid) || uid,
        };
    trail.visit(entry);
  }

  function renderPanel({ preserveScroll = false, preserveFocus = false } = {}) {
    if (!panel || !listEl || !countEl) return;
    const prevScroll = preserveScroll ? listEl.scrollTop : 0;
    const activeSeq = preserveFocus
      ? listEl.querySelector(".compass-trail-row:focus")?.dataset?.seq ?? null
      : null;

    const entries = trail.entries();
    countEl.textContent = visitCountLabel(entries.length);
    const nowMs = Date.now();
    listEl.replaceChildren();

    if (!entries.length) {
      listEl.append(ctx.el("div", "compass-trail-empty", "No visits yet"));
    } else {
      const pageNodes = entries
        .filter((entry) => entry.kind !== "block")
        .map((entry) => ({ uid: entry.uid, kind: "page", title: entry.title }));
      const factMap = typeof ctx?.facts === "function" && pageNodes.length ? ctx.facts(pageNodes) : null;
      for (const [index, entry] of entries.entries()) {
        const live = ctx?.host?.entity?.(entry.uid) ?? null;
        const missing = live == null;
        if (!missing && live.kind === "page" && live.title && live.title !== entry.title) {
          trail.retitle(entry.uid, live.title);
          entry.title = live.title;
        }
        const row = ctx.button("compass-trail-row");
        row.dataset.uid = entry.uid;
        row.dataset.kind = entry.kind;
        row.dataset.seq = String(entry.seq);
        if (index === 0) {
          row.classList.add("compass-trail-row-current");
          row.setAttribute("aria-current", "true");
        }
        if (missing) {
          row.classList.add("compass-trail-row-missing");
          row.disabled = true;
        }
        const displayTitle = (!missing && live?.title) ? live.title : (entry.title || entry.uid);
        row.title = displayTitle;
        if (typeof ctx.typeInfo === "function" && typeof ctx.iconSpan === "function") {
          const info = ctx.typeInfo({ uid: entry.uid, kind: entry.kind, title: displayTitle }, factMap);
          const ic = ctx.iconSpan(info.icon, "compass-type-icon");
          ctx.applyHue?.(ic, info.hue);
          row.append(ic);
        }
        const titleSpan = ctx.el("span", "compass-trail-title", displayTitle);
        const timeSpan = ctx.el("span", "compass-trail-time", formatRelativeTime(entry.at, nowMs));
        row.append(titleSpan, timeSpan);
        listEl.append(row);
      }
    }

    if (copyBtn) copyBtn.disabled = entries.length === 0;
    if (startBtn) startBtn.disabled = entries.length === 0;

    if (preserveScroll && prevScroll > 0) {
      listEl.scrollTop = prevScroll;
    } else {
      listEl.scrollTop = 0;
    }

    if (activeSeq) {
      const target = listEl.querySelector(`.compass-trail-row[data-seq="${activeSeq}"]:not(:disabled)`);
      target?.focus?.({ preventScroll: true });
    }
  }

  function placePanel() {
    if (!panel || !barBtn || typeof ctx?.placeFloating !== "function") return;
    const rect = barBtn.getBoundingClientRect();
    ctx.placeFloating(panel, rect.left, rect.bottom - 2);
  }

  function open() {
    if (!panel || !barBtn) return;
    ctx?.hideFloating?.();
    renderPanel({ preserveScroll: false });
    barBtn.setAttribute("aria-pressed", "true");
    barBtn.setAttribute("aria-expanded", "true");
    placePanel();
    justOpened = true;
    Promise.resolve().then(() => { justOpened = false; });
    armRefreshTimer();
    const newest = listEl.querySelector(".compass-trail-row:not(:disabled)")
      ?? listEl.querySelector(".compass-trail-row")
      ?? copyBtn;
    newest?.focus?.({ preventScroll: true });
  }

  function close({ restoreFocus = false } = {}) {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    stopRefreshTimer();
    if (barBtn) {
      barBtn.setAttribute("aria-pressed", "false");
      barBtn.setAttribute("aria-expanded", "false");
      if (restoreFocus) barBtn.focus({ preventScroll: true });
    }
  }

  function toggle() {
    if (isPanelOpen()) close({ restoreFocus: true });
    else open();
  }

  function startHere() {
    if (trail.size === 0 && ctx?.state?.current) {
      recordVisit(ctx.state.current);
    } else {
      trail.startHere();
    }
    renderStrip();
    if (isPanelOpen()) {
      renderPanel({ preserveScroll: false });
      const newest = listEl?.querySelector(".compass-trail-row:not(:disabled)") ?? startBtn;
      newest?.focus?.({ preventScroll: true });
    }
  }

  async function copyMarkdown() {
    const count = trail.size;
    const ok = await copyText(trail.markdown());
    ctx?.setStatus?.(ok ? `Copied ${visitCountLabel(count)}` : "Could not copy");
    return ok;
  }

  function chooseRow(uid) {
    if (!uid) return;
    close({ restoreFocus: false });
    ctx?.focusUid?.(uid);
  }

  if (hasDom) {
    barBtn = typeof ctx.iconButton === "function"
      ? ctx.iconButton("compass-trail-btn", "history", "Footprints (Alt+H)")
      : ctx.button("compass-trail-btn", "Footprints", "Footprints (Alt+H)");
    barBtn.setAttribute("aria-pressed", "false");
    barBtn.setAttribute("aria-expanded", "false");
    ctx.addBarButton?.(barBtn, "canvas");

    panel = ctx.el("div", "compass-trail-panel compass-panel");
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Footprints");

    const header = ctx.el("div", "compass-trail-header");
    const heading = ctx.el("span", "compass-trail-heading compass-panel-title", "Footprints");
    countEl = ctx.el("span", "compass-trail-count", "0 visits");
    header.append(heading, countEl);

    listEl = ctx.el("div", "compass-trail-list");

    const footer = ctx.el("div", "compass-trail-footer compass-panel-actions");
    copyBtn = ctx.button("compass-trail-copy", "Copy as Markdown");
    startBtn = ctx.button("compass-trail-start", "Start here");
    footer.append(copyBtn, startBtn);

    panel.append(header, listEl, footer);
    ctx.lifecycle.node(panel, ctx.dom.root);

    strip = ctx.el("div", "compass-trail-strip");
    strip.hidden = true;
    strip.setAttribute("role", "navigation");
    strip.setAttribute("aria-label", "Session trail");
    stripItems = ctx.el("div", "compass-trail-strip-items");
    stripMore = ctx.button("compass-trail-strip-more", "", "Show all footprints");
    stripMore.hidden = true;
    strip.append(stripItems, stripMore);
    ctx.lifecycle.node(strip, ctx.dom.root);
    if (ctx.dom.stage && typeof ctx.dom.stage.after === "function") {
      ctx.dom.stage.after(strip);
    }

    stripGhost = ctx.el("div", "compass-ghost compass-trail-strip-ghost");
    stripGhost.hidden = true;
    stripGhost.setAttribute("aria-hidden", "true");
    ctx.lifecycle.node(stripGhost, ctx.dom.root);

    ctx.lifecycle.event(stripMore, "click", () => open());
    ctx.lifecycle.event(stripItems, "click", (event) => {
      if (Date.now() < suppressClickUntil) return;
      const item = event.target?.closest?.(".compass-trail-strip-item");
      if (!item || item.disabled || !item.dataset.uid) return;
      ctx?.focusUid?.(item.dataset.uid);
    });
    ctx.lifecycle.event(stripItems, "pointerdown", (event) => {
      if (!hasAddFeature()) return;
      if (event.button != null && event.button !== 0) return;
      const item = event.target?.closest?.(".compass-trail-strip-item");
      if (!item || item.disabled || !item.dataset.uid) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      stripDrag = {
        uid: item.dataset.uid,
        kind: item.dataset.kind || "page",
        title: item.title || item.textContent || item.dataset.uid,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        hoveredNodeEl: null,
        hoveredUid: null,
        hoveredSide: null,
      };
    });

    const docForDrag = globalThis.document ?? ctx.dom.root;
    ctx.lifecycle.event(docForDrag, "pointermove", (event) => {
      if (!stripDrag) return;
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
      if (!stripDrag.active) {
        if (Math.hypot(event.clientX - stripDrag.startX, event.clientY - stripDrag.startY) < 5) return;
        stripDrag.active = true;
        stripGhost.textContent = stripDrag.title;
        stripGhost.hidden = false;
        if (isCompassView()) ctx.dom.root.classList.add("compass-dragging");
      }
      const rootRect = ctx.dom.root.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      stripGhost.style.left = `${Math.round(event.clientX - rootRect.left + 12)}px`;
      stripGhost.style.top = `${Math.round(event.clientY - rootRect.top - 12)}px`;
      updateStripDragTarget(event.clientX, event.clientY);
    });

    const finishStripDrag = (event) => {
      if (!stripDrag) return;
      const drag = stripDrag;
      if (drag.active && event.type !== "pointercancel" && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        updateStripDragTarget(event.clientX, event.clientY);
      }
      const { active, uid, hoveredUid, hoveredSide } = drag;
      clearStripDrag();
      if (!active || event.type === "pointercancel") return;
      suppressClickUntil = Date.now() + 250;
      const target = ctx?.host?.entity?.(uid);
      if (!target) return;
      const anchor = Number.isFinite(event.clientX) && Number.isFinite(event.clientY)
        ? { x: event.clientX, y: event.clientY }
        : undefined;
      if (!hasAddFeature()) return;
      // The popover opens filled in and writes nothing until the user confirms there.
      if (hoveredUid) {
        const owner = ctx?.host?.entity?.(hoveredUid);
        if (owner) {
          ctx?.features?.get?.("add")?.open?.({ owner, target, anchor });
        }
      } else if (hoveredSide) {
        const center = ctx?.state?.hood?.center;
        const owner = center?.uid
          ? { uid: center.uid, kind: center.kind === "block" ? "block" : "page", title: center.title }
          : undefined;
        ctx?.features?.get?.("add")?.open?.({ owner, target, side: hoveredSide, anchor });
      }
    };
    ctx.lifecycle.event(docForDrag, "pointerup", finishStripDrag);
    ctx.lifecycle.event(docForDrag, "pointercancel", finishStripDrag);

    if (typeof globalThis.ResizeObserver === "function") {
      const stripObs = new globalThis.ResizeObserver(() => {
        if (!strip.hidden) renderStrip();
      });
      stripObs.observe(strip);
      ctx.lifecycle.add(() => stripObs.disconnect());
    }

    ctx.lifecycle.event(barBtn, "click", () => toggle());
    ctx.lifecycle.event(copyBtn, "click", () => { void copyMarkdown(); });
    ctx.lifecycle.event(startBtn, "click", () => startHere());

    ctx.lifecycle.event(listEl, "click", (event) => {
      const row = event.target.closest?.(".compass-trail-row");
      if (!row || row.disabled) return;
      chooseRow(row.dataset.uid);
    });

    ctx.lifecycle.event(panel, "keydown", (event) => {
      const rows = [...listEl.querySelectorAll(".compass-trail-row:not(:disabled)")];
      const activeRow = event.target.closest?.(".compass-trail-row");
      const activeIndex = activeRow ? rows.indexOf(activeRow) : -1;

      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        if (!rows.length) return;
        const nextIndex = activeIndex < 0 ? 0 : Math.min(rows.length - 1, activeIndex + 1);
        rows[nextIndex].focus({ preventScroll: true });
        rows[nextIndex].scrollIntoView?.({ block: "nearest" });
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        if (!rows.length) return;
        const prevIndex = activeIndex < 0 ? 0 : Math.max(0, activeIndex - 1);
        rows[prevIndex].focus({ preventScroll: true });
        rows[prevIndex].scrollIntoView?.({ block: "nearest" });
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        event.stopPropagation();
        if (!rows.length) return;
        listEl.scrollTop = 0;
        rows[0].focus({ preventScroll: true });
        rows[0].scrollIntoView?.({ block: "nearest" });
        return;
      }
      if (event.key === "End") {
        event.preventDefault();
        event.stopPropagation();
        if (!rows.length) return;
        const last = rows[rows.length - 1];
        last.focus({ preventScroll: true });
        last.scrollIntoView?.({ block: "nearest" });
        return;
      }
      if (event.key === "Enter" && activeRow && !activeRow.disabled) {
        event.preventDefault();
        event.stopPropagation();
        chooseRow(activeRow.dataset.uid);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      }
    });

    const onOutside = (event) => {
      if (!isPanelOpen() || justOpened) return;
      const target = event.target;
      if (panel.contains(target) || barBtn.contains(target)) return;
      close({ restoreFocus: false });
    };
    const doc = globalThis.document ?? ctx.dom.root;
    ctx.lifecycle.event(doc, "pointerdown", onOutside);
    ctx.lifecycle.event(doc, "click", onOutside);
    if (globalThis.addEventListener) {
      ctx.lifecycle.event(globalThis, "resize", () => {
        if (isPanelOpen()) placePanel();
        if (strip && !strip.hidden) renderStrip();
      });
    }
    ctx.lifecycle.add(() => {
      stopRefreshTimer();
      clearStripDrag();
      ctx.dom.root.classList.remove("compass-has-trail-strip");
    });
  }

  return {
    name: "trail",

    entries() {
      return trail.entries();
    },

    uniqueEntries() {
      return trail.uniqueEntries();
    },

    markdown() {
      return trail.markdown();
    },

    startHere,
    open,
    close: () => close({ restoreFocus: false }),
    toggle,

    onSettings() {
      renderStrip();
    },

    onNavigate({ uid, changed } = {}) {
      if (!uid) return;
      if (changed || trail.size === 0) {
        recordVisit(uid);
        if (isPanelOpen()) {
          renderPanel({ preserveScroll: true });
        }
      }
      renderStrip();
    },

    afterRender({ hood } = {}) {
      const center = hood?.center;
      if (center?.kind === "page" && center.uid && center.title) {
        const changedCount = trail.retitle(center.uid, center.title);
        if (changedCount > 0 && isPanelOpen()) {
          renderPanel({ preserveScroll: true, preserveFocus: true });
        }
      }
      renderStrip();
    },

    onClose() {
      clearStripDrag();
      close({ restoreFocus: false });
    },

    onEscape() {
      if (stripDrag) {
        clearStripDrag();
        return true;
      }
      if (!isPanelOpen()) return false;
      close({ restoreFocus: true });
      return true;
    },

    onKey(event) {
      if (isAltShortcut(event, "h", "KeyH")) {
        toggle();
        return true;
      }
      return false;
    },

    commands() {
      return [
        { id: "trail-open", title: "Footprints", hint: "Alt+H", run: () => toggle() },
        { id: "trail-copy", title: "Copy trail as Markdown", hint: "", run: () => copyMarkdown() },
        { id: "trail-start", title: "Start trail here", hint: "", run: () => startHere() },
      ];
    },
  };
}

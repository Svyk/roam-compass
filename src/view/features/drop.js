// Drop a Roam block bullet or page/block link onto the Compass map:
// middle centers it; a side opens the Add relation popover with it as target.

import { SIDE_LABELS } from "../../model/add.js";
import { sideAt } from "../../model/layout.js";

const ROAM_APP_ROUTE = /(?:^|[#/])(?:app|offline)\/([^/?#]+)\/(page|block)\/([^/?#]+)/i;
const RELATIVE_HASH_ROUTE = /^#\/(page|block)\/([^/?#]+)/i;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function draggedBlockUid(target) {
  if (!target || typeof target.closest !== "function") return null;
  if (target.closest(".window-headers")) return null;
  const bullet = target.closest("span.rm-bullet");
  if (!bullet) return null;
  const container = bullet.closest(".roam-block-container");
  const fromAttr = container?.getAttribute?.("data-block-uid");
  if (typeof fromAttr === "string" && fromAttr.trim()) return fromAttr.trim();
  const main = bullet.closest(".rm-block-main");
  const input = main?.querySelector?.(".rm-block__input");
  const id = typeof input?.id === "string" ? input.id.trim() : "";
  if (id.length >= 10 && id[id.length - 10] === "-") {
    const tail = id.slice(-9);
    if (/^[\w-]{9}$/.test(tail)) return tail;
  }
  return null;
}

export function roamUidFromUrl(rawUrl, graphName = "") {
  if (typeof rawUrl !== "string") return null;
  const line = rawUrl
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find((item) => item && !item.startsWith("# "));
  if (!line) return null;

  const expectedGraph = typeof graphName === "string" ? graphName.trim() : "";

  const appMatch = ROAM_APP_ROUTE.exec(line);
  if (appMatch) {
    const urlGraph = safeDecode(appMatch[1] ?? "").trim();
    const kind = appMatch[2].toLowerCase() === "block" ? "block" : "page";
    const uid = safeDecode(appMatch[3] ?? "").trim();
    if (!uid) return null;
    if (expectedGraph && urlGraph && urlGraph !== expectedGraph) return null;
    return { uid, kind };
  }

  const hashMatch = RELATIVE_HASH_ROUTE.exec(line);
  if (hashMatch) {
    const kind = hashMatch[1].toLowerCase() === "block" ? "block" : "page";
    const uid = safeDecode(hashMatch[2] ?? "").trim();
    return uid ? { uid, kind } : null;
  }

  return null;
}

export function draggedLinkItem(target, graphName = "") {
  if (!target || typeof target.closest !== "function") return null;
  if (target.closest(".window-headers, .compass-root")) return null;
  const link = target.closest("a[href]");
  if (!link) return null;
  const href = link.getAttribute?.("href") || link.href || "";
  return roamUidFromUrl(href, graphName);
}

function itemFromDataTransfer(dataTransfer, graphName = "") {
  if (!dataTransfer || typeof dataTransfer.getData !== "function") return null;
  for (const type of ["text/uri-list", "URL", "text/plain"]) {
    let raw = "";
    try {
      raw = dataTransfer.getData(type) || "";
    } catch {
      raw = "";
    }
    const found = roamUidFromUrl(raw, graphName);
    if (found) return found;
  }
  return null;
}

function currentGraphName(ctx) {
  const fromHost = ctx?.host?.graphName?.();
  if (typeof fromHost === "string" && fromHost) return fromHost;
  const scope = globalThis.window ?? globalThis;
  const name = (scope.roamAlphaAPI ?? globalThis.roamAlphaAPI)?.graph?.name;
  return typeof name === "string" ? name : "";
}

export function createDrop(ctx) {
  if (ctx?.host?.can?.write === false) return { name: "drop" };
  const root = ctx?.dom?.root;
  const stage = ctx?.dom?.stage;
  const doc = globalThis.document;
  if (!root || !stage || !doc || !ctx?.lifecycle || !ctx?.el) {
    return { name: "drop" };
  }

  const hint = ctx.el("div", "compass-drop-hint");
  hint.hidden = true;
  hint.setAttribute("aria-hidden", "true");
  const zoneEls = new Map();

  const centerPill = ctx.el("div", "compass-drop-pill compass-drop-zone compass-drop-zone-center", "Center");
  centerPill.dataset.dropZone = "center";
  zoneEls.set("center", centerPill);
  hint.append(centerPill);

  for (const side of ["north", "south", "west", "east"]) {
    const sideEl = ctx.el("div", `compass-drop-zone compass-drop-zone-${side}`, SIDE_LABELS[side]);
    sideEl.dataset.dropZone = side;
    zoneEls.set(side, sideEl);
    hint.append(sideEl);
  }
  ctx.lifecycle.node(hint, stage);

  let draggedItem = null;
  let clearTimer = null;

  function cancelClear() {
    if (clearTimer != null) {
      globalThis.clearTimeout(clearTimer);
      clearTimer = null;
    }
  }

  function setHotZone(zone) {
    const directional = !root.dataset.view || root.dataset.view === "compass";
    for (const [key, element] of zoneEls) {
      if (key !== "center") element.hidden = !directional;
      element.classList.toggle("compass-drop-zone-hot", key === zone);
    }
  }

  function showHint(zone = "center") {
    setHotZone(zone);
    if (hint.hidden) hint.hidden = false;
  }

  function hideHint() {
    if (!hint.hidden) hint.hidden = true;
    for (const element of zoneEls.values()) {
      element.classList.remove("compass-drop-zone-hot");
    }
  }

  function clearDragState() {
    if (draggedItem == null && hint.hidden) return;
    cancelClear();
    draggedItem = null;
    hideHint();
  }

  function dropZoneAt(event) {
    const directional = !root.dataset.view || root.dataset.view === "compass";
    if (!directional || !ctx.state.geometry) return "center";
    const x = event?.clientX;
    const y = event?.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return "center";
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return "center";
    const dx = x - (rect.left + rect.width / 2);
    const dy = y - (rect.top + rect.height / 2);
    const midW = Math.max(90, rect.width * 0.16);
    const midH = Math.max(54, rect.height * 0.16);
    if (Math.abs(dx) <= midW && Math.abs(dy) <= midH) return "center";
    const worldPt = ctx.clientToWorld(x, y);
    const side = sideAt(worldPt, ctx.state.geometry.center, ctx.state.geometry.flip === true);
    return side ?? "center";
  }

  function resolveDragged(event) {
    if (draggedItem) return draggedItem;
    return itemFromDataTransfer(event?.dataTransfer, currentGraphName(ctx));
  }

  function onDragStart(event) {
    cancelClear();
    // Capture-phase observation only: never preventDefault or stopPropagation so Roam keeps its own drag.
    const blockUid = draggedBlockUid(event?.target);
    if (blockUid) {
      draggedItem = { uid: blockUid, kind: "block" };
      return;
    }
    const graphName = currentGraphName(ctx);
    draggedItem = draggedLinkItem(event?.target, graphName)
      ?? itemFromDataTransfer(event?.dataTransfer, graphName);
  }

  function onDragEnd() {
    cancelClear();
    draggedItem = null;
    hideHint();
  }

  function onDocDrop() {
    // Capture-phase cleanup only: never preventDefault or stopPropagation.
    // Defer to a macrotask so root's own drop handler still reads draggedItem first.
    cancelClear();
    clearTimer = globalThis.setTimeout(() => {
      clearTimer = null;
      draggedItem = null;
      hideHint();
    }, 0);
  }

  function onDocPointer() {
    // Capture-phase observation only: never preventDefault or stopPropagation.
    clearDragState();
  }

  function onDocDragLeave(event) {
    // Capture-phase observation only: never preventDefault or stopPropagation.
    if (draggedItem == null && hint.hidden) return;
    const x = event?.clientX;
    const y = event?.clientY;
    if (typeof x !== "number" || typeof y !== "number") return;
    const width = globalThis.innerWidth ?? 0;
    const height = globalThis.innerHeight ?? 0;
    if (x <= 0 || y <= 0 || x >= width || y >= height) {
      clearDragState();
    }
  }

  function onDragOver(event) {
    if (!ctx?.state?.isOpen) return;
    const item = resolveDragged(event);
    if (!item) return;
    event.preventDefault();
    if (event.dataTransfer) {
      try {
        event.dataTransfer.dropEffect = "link";
      } catch {
        // Synthetic DragEvent in tests may have a read-only or stubbed dataTransfer.
      }
    }
    showHint(dropZoneAt(event));
  }

  function onDragLeave(event) {
    if (hint.hidden) return;
    const related = event?.relatedTarget;
    if (related && root.contains(related)) return;
    hideHint();
  }

  function onDrop(event) {
    if (!ctx?.state?.isOpen) return;
    const item = resolveDragged(event);
    if (!item) return;
    event.preventDefault();
    cancelClear();
    const zone = dropZoneAt(event);
    draggedItem = null;
    hideHint();
    if (zone === "center") {
      ctx.focusUid?.(item.uid);
      return;
    }
    const entity = ctx.host?.entity?.(item.uid);
    if (!entity) return;
    const anchor = Number.isFinite(event?.clientX) && Number.isFinite(event?.clientY) && (event.clientX !== 0 || event.clientY !== 0)
      ? { x: event.clientX, y: event.clientY }
      : undefined;
    ctx.features?.get?.("add")?.open?.({
      side: zone,
      target: entity,
      anchor,
    });
  }

  ctx.lifecycle.event(doc, "dragstart", onDragStart, true);
  ctx.lifecycle.event(doc, "dragend", onDragEnd, true);
  ctx.lifecycle.event(doc, "drop", onDocDrop, true);
  ctx.lifecycle.event(doc, "pointermove", onDocPointer, true);
  ctx.lifecycle.event(doc, "pointerdown", onDocPointer, true);
  ctx.lifecycle.event(doc, "dragleave", onDocDragLeave, true);
  ctx.lifecycle.event(root, "dragover", onDragOver);
  ctx.lifecycle.event(root, "dragleave", onDragLeave);
  ctx.lifecycle.event(root, "drop", onDrop);
  ctx.lifecycle.add?.(() => cancelClear());

  function onClose() {
    cancelClear();
    draggedItem = null;
    hideHint();
  }

  return {
    name: "drop",
    onClose,
  };
}

import { isDrawingLike, isReadOnlyAttribute } from "./neighborhood.js";
import { periodicKind } from "./types.js";

export const PEEK_DEFAULT_WIDTH = 420;
export const PEEK_DEFAULT_HEIGHT = 480;
export const PEEK_MIN_WIDTH = 280;
export const PEEK_MIN_HEIGHT = 200;
export const PEEK_MARGIN = 12;
export const PEEK_GAP = 12;

function clamp(value, low, high) {
  if (high < low) return low;
  return Math.max(low, Math.min(high, value));
}

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

export function normalizeBounds(bounds) {
  const width = Math.max(0, Math.floor(finite(bounds?.width, 0)));
  const height = Math.max(0, Math.floor(finite(bounds?.height, 0)));
  return { width, height };
}

function effectiveMargins(bounds, margin = PEEK_MARGIN) {
  const safe = Math.max(0, Math.floor(finite(margin, PEEK_MARGIN)));
  const mx = bounds.width > safe * 2 ? safe : 0;
  const my = bounds.height > safe * 2 ? safe : 0;
  return { mx, my };
}

export function clampSize(size, bounds, margin = PEEK_MARGIN) {
  const b = normalizeBounds(bounds);
  const { mx, my } = effectiveMargins(b, margin);
  const maxW = Math.max(0, b.width - mx * 2);
  const maxH = Math.max(0, b.height - my * 2);
  const minW = Math.min(PEEK_MIN_WIDTH, maxW);
  const minH = Math.min(PEEK_MIN_HEIGHT, maxH);
  const rawW = finite(size?.w ?? size?.width, PEEK_DEFAULT_WIDTH);
  const rawH = finite(size?.h ?? size?.height, PEEK_DEFAULT_HEIGHT);
  return {
    w: clamp(Math.round(rawW), minW, maxW),
    h: clamp(Math.round(rawH), minH, maxH),
  };
}

export function clampBounds(rect, bounds, margin = PEEK_MARGIN) {
  const b = normalizeBounds(bounds);
  const { mx, my } = effectiveMargins(b, margin);
  const { w, h } = clampSize(rect, b, margin);
  const maxX = Math.max(mx, b.width - mx - w);
  const maxY = Math.max(my, b.height - my - h);
  const rawX = finite(rect?.x ?? rect?.left, mx);
  const rawY = finite(rect?.y ?? rect?.top, my);
  return {
    x: clamp(Math.round(rawX), mx, maxX),
    y: clamp(Math.round(rawY), my, maxY),
    w,
    h,
  };
}

export function clampDrag(rect, dx, dy, bounds, margin = PEEK_MARGIN) {
  const b = normalizeBounds(bounds);
  const { mx, my } = effectiveMargins(b, margin);
  const { w, h } = clampSize(rect, b, margin);
  const maxX = Math.max(mx, b.width - mx - w);
  const maxY = Math.max(my, b.height - my - h);
  const baseX = finite(rect?.x ?? rect?.left, mx);
  const baseY = finite(rect?.y ?? rect?.top, my);
  return {
    x: clamp(Math.round(baseX + finite(dx, 0)), mx, maxX),
    y: clamp(Math.round(baseY + finite(dy, 0)), my, maxY),
    w,
    h,
  };
}

export function clampResize(rect, dw, dh, bounds, margin = PEEK_MARGIN) {
  const b = normalizeBounds(bounds);
  const { mx, my } = effectiveMargins(b, margin);
  const base = clampBounds(rect, b, margin);
  const maxW = Math.max(0, Math.min(b.width - mx * 2, b.width - mx - base.x));
  const maxH = Math.max(0, Math.min(b.height - my * 2, b.height - my - base.y));
  const minW = Math.min(PEEK_MIN_WIDTH, maxW);
  const minH = Math.min(PEEK_MIN_HEIGHT, maxH);
  const w = clamp(Math.round(base.w + finite(dw, 0)), minW, maxW);
  const h = clamp(Math.round(base.h + finite(dh, 0)), minH, maxH);
  return {
    x: base.x,
    y: base.y,
    w,
    h,
  };
}

function normalizeAnchor(anchor) {
  if (!anchor || typeof anchor !== "object") return null;
  const left = finite(anchor.left ?? anchor.x, NaN);
  const top = finite(anchor.top ?? anchor.y, NaN);
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  const width = Math.max(0, finite(anchor.width ?? anchor.w, Number.isFinite(anchor.right) ? anchor.right - left : 0));
  const height = Math.max(0, finite(anchor.height ?? anchor.h, Number.isFinite(anchor.bottom) ? anchor.bottom - top : 0));
  const right = finite(anchor.right, left + width);
  const bottom = finite(anchor.bottom, top + height);
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

export function placePeek({ anchor = null, size = null, bounds, gap = PEEK_GAP, margin = PEEK_MARGIN } = {}) {
  const b = normalizeBounds(bounds);
  const { mx, my } = effectiveMargins(b, margin);
  const { w, h } = clampSize(size, b, margin);
  const a = normalizeAnchor(anchor);

  if (!a) {
    const x = clamp(Math.round((b.width - w) / 2), mx, Math.max(mx, b.width - mx - w));
    const y = clamp(Math.round((b.height - h) / 2), my, Math.max(my, b.height - my - h));
    return { x, y, w, h, side: "center" };
  }

  const safeGap = Math.max(0, Math.floor(finite(gap, PEEK_GAP)));
  const roomRight = (b.width - mx) - (a.right + safeGap);
  const roomLeft = (a.left - safeGap) - mx;
  const roomBottom = (b.height - my) - (a.bottom + safeGap);
  const roomTop = (a.top - safeGap) - my;

  const centerY = clamp(
    Math.round((a.top + a.bottom) / 2 - h / 2),
    my,
    Math.max(my, b.height - my - h),
  );
  const centerX = clamp(
    Math.round((a.left + a.right) / 2 - w / 2),
    mx,
    Math.max(mx, b.width - mx - w),
  );

  // 1. Prefer the horizontal side with more room when it fits full width without covering the anchor.
  if (Math.max(roomRight, roomLeft) >= w) {
    if (roomRight >= roomLeft) {
      return { x: Math.round(a.right + safeGap), y: centerY, w, h, side: "right" };
    }
    return { x: Math.round(a.left - safeGap - w), y: centerY, w, h, side: "left" };
  }

  // 2. Otherwise prefer the vertical side with more room when it fits full height without covering the anchor.
  if (Math.max(roomBottom, roomTop) >= h) {
    if (roomBottom >= roomTop) {
      return { x: centerX, y: Math.round(a.bottom + safeGap), w, h, side: "bottom" };
    }
    return { x: centerX, y: Math.round(a.top - safeGap - h), w, h, side: "top" };
  }

  // 3. Shrink along the side with the most usable room so the card never covers the anchor.
  const candidates = [];
  if (roomRight > 0) {
    const cw = Math.min(w, Math.floor(roomRight));
    candidates.push({
      side: "right",
      x: Math.round(a.right + safeGap),
      y: centerY,
      w: cw,
      h,
      meetsMin: cw >= PEEK_MIN_WIDTH && h >= PEEK_MIN_HEIGHT,
      area: cw * h,
    });
  }
  if (roomLeft > 0) {
    const cw = Math.min(w, Math.floor(roomLeft));
    candidates.push({
      side: "left",
      x: Math.round(a.left - safeGap - cw),
      y: centerY,
      w: cw,
      h,
      meetsMin: cw >= PEEK_MIN_WIDTH && h >= PEEK_MIN_HEIGHT,
      area: cw * h,
    });
  }
  if (roomBottom > 0) {
    const ch = Math.min(h, Math.floor(roomBottom));
    candidates.push({
      side: "bottom",
      x: centerX,
      y: Math.round(a.bottom + safeGap),
      w,
      h: ch,
      meetsMin: w >= PEEK_MIN_WIDTH && ch >= PEEK_MIN_HEIGHT,
      area: w * ch,
    });
  }
  if (roomTop > 0) {
    const ch = Math.min(h, Math.floor(roomTop));
    candidates.push({
      side: "top",
      x: centerX,
      y: Math.round(a.top - safeGap - ch),
      w,
      h: ch,
      meetsMin: w >= PEEK_MIN_WIDTH && ch >= PEEK_MIN_HEIGHT,
      area: w * ch,
    });
  }

  if (candidates.length > 0) {
    candidates.sort((c1, c2) => (Number(c2.meetsMin) - Number(c1.meetsMin)) || (c2.area - c1.area));
    const best = candidates[0];
    return { x: best.x, y: best.y, w: best.w, h: best.h, side: best.side };
  }

  // 4. Anchor spans the entire overlay: clamp inside bounds as last resort.
  return { ...clampBounds({ x: mx, y: my, w, h }, b, margin), side: "center" };
}

export function isEditorElement(node, stopAt = null) {
  let cur = node ?? null;
  while (cur && cur !== stopAt) {
    const tag = typeof cur.tagName === "string"
      ? cur.tagName.toUpperCase()
      : (typeof cur.tag === "string" ? cur.tag.toUpperCase() : "");
    if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return true;
    if (cur.isContentEditable === true) return true;
    const ce = typeof cur.getAttribute === "function"
      ? cur.getAttribute("contenteditable")
      : (cur.attrs?.contenteditable ?? cur.contentEditable);
    if (ce === "" || ce === "true" || ce === "plaintext-only") return true;
    cur = cur.parentElement ?? cur.parentNode ?? null;
  }
  return false;
}

export function isInsidePeek(target, peekEl) {
  if (!peekEl || peekEl.hidden || !target) return false;
  if (typeof peekEl.contains === "function") {
    if (peekEl.contains(target)) return true;
    const parent = target.parentElement ?? target.parentNode ?? null;
    if (parent && peekEl.contains(parent)) return true;
  }
  return false;
}

/**
 * Single keyboard ownership guard for Compass while a peek card is open.
 * - "outside": target is outside the peek card -> Compass handles normally.
 * - "pass": target is inside the peek card and belongs to Roam -> Compass must not handle,
 *   must not call preventDefault, and must not stop propagation.
 * - "close-peek": Escape arrived from inside the peek card, not defaultPrevented, and focus/target
 *   is not an editor (textarea / contenteditable / input / select) -> close the peek card only.
 */
export function peekKeyDisposition({ event, peekEl, activeElement = null } = {}) {
  const target = event?.target ?? null;
  if (!isInsidePeek(target, peekEl)) return "outside";
  if (event?.key !== "Escape") return "pass";
  if (event?.defaultPrevented === true) return "pass";
  if (isEditorElement(target, peekEl)) return "pass";
  if (activeElement && isInsidePeek(activeElement, peekEl) && isEditorElement(activeElement, peekEl)) {
    return "pass";
  }
  return "close-peek";
}

export function isPeekableNode(node) {
  if (!node || typeof node !== "object") return false;
  if (typeof node.uid !== "string" || !node.uid) return false;
  if (node.kind === "group") return false;
  if (node.kind && node.kind !== "page" && node.kind !== "block") return false;
  if (node.style === "board") return false;
  if (node.plexus === "drawing" || node.plexus === "region") return false;
  if (node.group === "drawing" || node.group === "region" || node.group === "board") return false;
  if (isDrawingLike(node)) return false;
  return true;
}

export function linkTextForNode(node) {
  if (!node || typeof node !== "object") return "";
  const uid = typeof node.uid === "string" ? node.uid.trim() : "";
  if (!uid) return "";
  if (node.kind === "block") return `((${uid}))`;
  const title = typeof node.title === "string" ? node.title.trim() : "";
  return title ? `[[${title}]]` : "";
}

export function canRenameNode(node, settings = {}) {
  if (!node || typeof node !== "object") return false;
  if (node.kind !== "page") return false;
  if (node.style === "board" || node.style === "card") return false;
  if (periodicKind(node, settings) === "day") return false;
  if (isReadOnlyAttribute(node.title)) return false;
  return true;
}

const RENAME_MESSAGES = Object.freeze({
  empty: "Enter a page title.",
  exists: "A page with that name exists",
  daily: "Daily pages cannot be renamed.",
  reserved: "This page belongs to Roam or another extension.",
  unverified: "The page title did not change.",
  missing: "That page could not be found.",
  unavailable: "Roam page rename is not available.",
  locked: "Another Roam tab is editing this page.",
  forbidden: "That title is not allowed.",
  failed: "Could not rename the page.",
});

export function renameReasonMessage(reason) {
  return RENAME_MESSAGES[reason] ?? RENAME_MESSAGES.failed;
}

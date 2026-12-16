import {
  PEEK_DEFAULT_HEIGHT,
  PEEK_DEFAULT_WIDTH,
  clampBounds,
  clampDrag,
  clampResize,
  isInsidePeek,
  isPeekableNode,
  peekKeyDisposition,
  placePeek,
} from "../../model/peek.js";

const REFRESH_DELAY_MS = 600;

function escapeSelector(value) {
  if (typeof globalThis.CSS?.escape === "function") return globalThis.CSS.escape(value);
  return String(value).replace(/["\\]/g, "\\$&");
}

export function createPeek(ctx) {
  if (!ctx) return { name: "peek" };
  if (ctx.host?.can?.mount === false) return null;
  if (ctx.host?.canMount?.() !== true) return null;
  if (!ctx.dom?.root || typeof ctx.el !== "function") return { name: "peek" };

  let cardEl = null;
  let headerEl = null;
  let iconHostEl = null;
  let titleEl = null;
  let pinBtn = null;
  let centerBtn = null;
  let sidebarBtn = null;
  let closeBtn = null;
  let bodyEl = null;
  let resizeEl = null;

  let currentNode = null;
  let mountedBody = null;
  let pinned = false;
  let rect = null;
  let savedSize = null;
  let savedPos = null;
  let returnFocusEl = null;
  let refreshTimer = null;
  let interaction = null;

  let hoveredNodeEl = null;
  let focusedNodeEl = null;
  let hoverPeekBtn = null;
  let focusPeekBtn = null;

  function overlayBounds() {
    const r = ctx.dom.root.getBoundingClientRect?.();
    const width = Number.isFinite(r?.width) && r.width > 0 ? r.width : 800;
    const height = Number.isFinite(r?.height) && r.height > 0 ? r.height : 600;
    return {
      left: Number.isFinite(r?.left) ? r.left : 0,
      top: Number.isFinite(r?.top) ? r.top : 0,
      width,
      height,
    };
  }

  function findNodeByUid(uid) {
    if (!uid) return null;
    const hood = ctx.state?.hood;
    if (hood?.center?.uid === uid) return hood.center;
    for (const node of hood?.nodes ?? []) {
      if (node?.uid === uid) return node;
    }
    for (const node of ctx.state?.geometry?.nodes ?? []) {
      if (node?.uid === uid) return node;
    }
    return null;
  }

  function findNodeElement(uid) {
    if (!uid) return null;
    const mapped = ctx.state?.nodeEls?.get?.(uid);
    if (mapped?.isConnected) return mapped;
    const world = ctx.dom?.world;
    if (!world?.querySelector) return null;
    if (uid === ctx.state?.hood?.center?.uid) {
      const centerEl = world.querySelector(".compass-node-center");
      if (centerEl) return centerEl;
    }
    return world.querySelector(`.compass-node[data-uid="${escapeSelector(uid)}"]`);
  }

  function resolveNodeFromElement(nodeEl, fallbackUid = "") {
    const uid = nodeEl?.dataset?.uid || fallbackUid;
    if (!uid) return null;
    const known = findNodeByUid(uid);
    if (known) return known;
    const kind = nodeEl?.dataset?.kind || ctx.nodeKind?.(uid) || "page";
    const style = nodeEl?.dataset?.style || "";
    const title = nodeEl?.querySelector?.(".compass-node-title")?.textContent?.trim()
      || ctx.titleOf?.(uid)
      || uid;
    return { uid, kind, style, title };
  }

  function resolveNode(raw) {
    if (!raw || typeof raw !== "object") return null;
    const uid = typeof raw.uid === "string" ? raw.uid.trim() : "";
    if (!uid) return null;
    const known = findNodeByUid(uid);
    const kind = raw.kind === "block"
      ? "block"
      : (raw.kind === "page"
        ? "page"
        : (known?.kind === "block" ? "block" : (ctx.nodeKind?.(uid) === "block" ? "block" : "page")));
    let title = typeof raw.title === "string" && raw.title.trim()
      ? raw.title.trim()
      : (typeof known?.title === "string" && known.title.trim() ? known.title.trim() : "");
    if (!title) {
      const ent = ctx.host?.entity?.(uid);
      if (ent?.title) title = ent.title;
    }
    if (!title) title = ctx.titleOf?.(uid) || uid;
    return {
      ...(known ?? {}),
      ...raw,
      uid,
      kind,
      title,
    };
  }

  function anchorRectFor(uid, anchorEl = null) {
    const targetEl = anchorEl?.isConnected ? anchorEl : findNodeElement(uid);
    if (!targetEl || typeof targetEl.getBoundingClientRect !== "function") return null;
    const nr = targetEl.getBoundingClientRect();
    if (!nr || nr.width <= 0 || nr.height <= 0) return null;
    const ob = overlayBounds();
    return {
      left: nr.left - ob.left,
      top: nr.top - ob.top,
      right: nr.right - ob.left,
      bottom: nr.bottom - ob.top,
      width: nr.width,
      height: nr.height,
    };
  }

  function applyRect(nextRect) {
    if (!cardEl || !nextRect) return;
    rect = { x: nextRect.x, y: nextRect.y, w: nextRect.w, h: nextRect.h };
    cardEl.style.left = `${rect.x}px`;
    cardEl.style.top = `${rect.y}px`;
    cardEl.style.width = `${rect.w}px`;
    cardEl.style.height = `${rect.h}px`;
  }

  function onBodyInput() {
    refreshTimer = ctx.cancel(refreshTimer);
    refreshTimer = ctx.later(() => {
      refreshTimer = null;
      if (cardEl && ctx.state?.isOpen) {
        ctx.load?.();
      }
    }, REFRESH_DELAY_MS);
  }

  function endInteraction() {
    if (!interaction) return;
    const { onMove, onUp, mode } = interaction;
    interaction = null;
    globalThis.removeEventListener?.("pointermove", onMove);
    globalThis.removeEventListener?.("pointerup", onUp);
    globalThis.removeEventListener?.("pointercancel", onUp);
    if (cardEl) {
      cardEl.classList.remove(mode === "drag" ? "compass-peek-dragging" : "compass-peek-resizing");
    }
  }

  function startInteraction(mode, startX, startY) {
    if (!cardEl || !rect) return;
    endInteraction();
    const startRect = { ...rect };
    cardEl.classList.add(mode === "drag" ? "compass-peek-dragging" : "compass-peek-resizing");

    const onMove = (event) => {
      if (!cardEl) {
        endInteraction();
        return;
      }
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const ob = overlayBounds();
      const next = mode === "drag"
        ? clampDrag(startRect, dx, dy, ob)
        : clampResize(startRect, dx, dy, ob);
      applyRect(next);
      if (mode === "drag") {
        savedPos = { x: next.x, y: next.y };
      } else {
        savedSize = { w: next.w, h: next.h };
      }
    };

    const onUp = () => {
      endInteraction();
    };

    interaction = { mode, onMove, onUp };
    globalThis.addEventListener?.("pointermove", onMove);
    globalThis.addEventListener?.("pointerup", onUp);
    globalThis.addEventListener?.("pointercancel", onUp);
  }

  function updatePinButton() {
    if (!pinBtn) return;
    pinBtn.setAttribute("aria-pressed", pinned ? "true" : "false");
    const label = pinned ? "Keep open (pinned)" : "Keep open";
    pinBtn.title = label;
    pinBtn.setAttribute("aria-label", "Keep open");
  }

  function updateHeader(node) {
    if (!cardEl || !node) return;
    cardEl.dataset.uid = node.uid;
    cardEl.dataset.kind = node.kind;
    const factMap = typeof ctx.facts === "function" ? ctx.facts([node]) : null;
    const info = typeof ctx.typeInfo === "function"
      ? ctx.typeInfo(node, factMap)
      : { icon: node.kind === "block" ? "paragraph" : "document", hue: null };
    if (iconHostEl) {
      iconHostEl.replaceChildren();
      if (typeof ctx.iconSpan === "function") {
        const ic = ctx.iconSpan(info.icon, "compass-type-icon");
        ctx.applyHue?.(ic, info.hue);
        iconHostEl.append(ic);
      }
    }
    if (titleEl) {
      titleEl.textContent = node.title || node.uid;
      titleEl.title = node.title || node.uid;
    }
    updatePinButton();
  }

  function buildCard() {
    cardEl = ctx.el("div", "compass-peek compass-panel");
    cardEl.setAttribute("role", "dialog");
    cardEl.setAttribute("aria-label", "Peek");
    cardEl.tabIndex = -1;

    headerEl = ctx.el("div", "compass-peek-head");
    iconHostEl = ctx.el("span", "compass-peek-icon-host");
    titleEl = ctx.el("span", "compass-peek-title compass-panel-title");

    const actions = ctx.el("div", "compass-peek-actions");
    pinBtn = ctx.iconButton("compass-peek-btn compass-peek-pin", "pin", "Keep open");
    centerBtn = ctx.iconButton("compass-peek-btn compass-peek-center", "compass", "Center this");
    sidebarBtn = ctx.iconButton("compass-peek-btn compass-peek-sidebar", "column-layout", "Open in sidebar");
    closeBtn = ctx.iconButton("compass-peek-btn compass-peek-close", "cross", "Close");
    actions.append(pinBtn, centerBtn, sidebarBtn, closeBtn);
    headerEl.append(iconHostEl, titleEl, actions);

    bodyEl = ctx.el("div", "compass-peek-body");
    resizeEl = ctx.el("div", "compass-peek-resize");
    resizeEl.setAttribute("aria-hidden", "true");
    resizeEl.title = "Resize";

    cardEl.append(headerEl, bodyEl, resizeEl);

    cardEl.addEventListener("wheel", (event) => {
      event.stopPropagation();
    }, { passive: true });

    headerEl.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      if (event.target?.closest?.(".compass-peek-actions")) return;
      event.preventDefault();
      startInteraction("drag", event.clientX, event.clientY);
    });

    resizeEl.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      startInteraction("resize", event.clientX, event.clientY);
    });

    pinBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      pinned = !pinned;
      updatePinButton();
    });

    centerBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (currentNode?.uid) ctx.focusUid?.(currentNode.uid);
    });

    sidebarBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (currentNode?.uid) void ctx.openSidebar?.(currentNode.uid, currentNode.kind);
    });

    closeBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void close({ restoreFocus: true });
    });

    bodyEl.addEventListener("input", onBodyInput);
    ctx.dom.root.append(cardEl);
  }

  function isOpen() {
    return Boolean(cardEl && !cardEl.hidden);
  }

  function canPeek(node) {
    return isPeekableNode(node);
  }

  function contains(target) {
    return isInsidePeek(target, cardEl);
  }

  function guardKey(event) {
    return peekKeyDisposition({
      event,
      peekEl: cardEl,
      activeElement: globalThis.document?.activeElement ?? null,
    });
  }

  function escapeLayer() {
    return isOpen() && contains(globalThis.document?.activeElement) ? "peek" : "panel";
  }

  function open(rawNode, options = {}) {
    const resolved = resolveNode(rawNode);
    if (!resolved || !isPeekableNode(resolved)) {
      return Promise.resolve({ ok: false, reason: "invalid" });
    }

    const ob = overlayBounds();
    const wasOpen = Boolean(cardEl);
    if (!wasOpen) {
      const active = globalThis.document?.activeElement ?? null;
      returnFocusEl = active && ctx.dom.root.contains(active) ? active : ctx.dom.stage;
      buildCard();
      if (savedPos) {
        applyRect(clampBounds({
          x: savedPos.x,
          y: savedPos.y,
          w: savedSize?.w ?? PEEK_DEFAULT_WIDTH,
          h: savedSize?.h ?? PEEK_DEFAULT_HEIGHT,
        }, ob));
      } else {
        const anchor = options.anchorRect ?? anchorRectFor(resolved.uid, options.anchorEl);
        applyRect(placePeek({ anchor, size: savedSize, bounds: ob }));
      }
    } else if (rect) {
      applyRect(clampBounds(rect, ob));
    }

    updateHeader(resolved);

    if (mountedBody) {
      const prevBody = mountedBody;
      mountedBody = null;
      void ctx.host.unmount(prevBody);
    }

    currentNode = resolved;
    const targetBody = bodyEl;
    mountedBody = targetBody;

    const activeNow = globalThis.document?.activeElement ?? null;
    if (!activeNow || !cardEl.contains(activeNow)) {
      cardEl.focus?.({ preventScroll: true });
    }

    const mountWork = resolved.kind === "block"
      ? ctx.host.mountBlock(targetBody, resolved.uid)
      : ctx.host.mountPage(targetBody, resolved.uid);

    return Promise.resolve(mountWork).then((result) => {
      if (!result?.ok) {
        if (mountedBody === targetBody) mountedBody = null;
        if (bodyEl === targetBody) {
          targetBody.replaceChildren(ctx.el("p", "compass-peek-error", "Could not load this editor."));
        }
      }
      return result ?? { ok: false, reason: "failed" };
    });
  }

  function openBlock(uid, options = {}) {
    if (typeof uid !== "string" || !uid.trim()) {
      return Promise.resolve({ ok: false, reason: "invalid" });
    }
    const cleanUid = uid.trim();
    const ent = ctx.host?.entity?.(cleanUid);
    const info = ctx.host?.blockInfo?.(cleanUid);
    const title = ent?.title || info?.string || info?.pageTitle || cleanUid;
    return open({ uid: cleanUid, kind: "block", title }, options);
  }

  function close({ restoreFocus = true } = {}) {
    endInteraction();
    refreshTimer = ctx.cancel(refreshTimer);

    if (!cardEl) {
      if (mountedBody) {
        const orphan = mountedBody;
        mountedBody = null;
        return ctx.host.unmount(orphan);
      }
      return Promise.resolve({ ok: true });
    }

    const prevCard = cardEl;
    const prevBody = bodyEl;
    const prevMounted = mountedBody;
    const focusTarget = returnFocusEl;

    cardEl = null;
    headerEl = null;
    iconHostEl = null;
    titleEl = null;
    pinBtn = null;
    centerBtn = null;
    sidebarBtn = null;
    closeBtn = null;
    bodyEl = null;
    resizeEl = null;
    mountedBody = null;
    currentNode = null;
    returnFocusEl = null;
    pinned = false;

    prevBody?.removeEventListener?.("input", onBodyInput);

    let unmountPromise = Promise.resolve({ ok: true });
    if (prevMounted) {
      unmountPromise = ctx.host.unmount(prevMounted);
    }
    prevCard.hidden = true;
    const removeCard = () => {
      prevCard.remove();
    };
    const done = Promise.resolve(unmountPromise).then(removeCard, removeCard);

    if (restoreFocus && ctx.state?.isOpen) {
      const target = focusTarget?.isConnected && ctx.dom.root.contains(focusTarget)
        ? focusTarget
        : ctx.dom.stage;
      target?.focus?.({ preventScroll: true });
    }

    return done;
  }

  function reposition() {
    if (!cardEl || !rect) return;
    applyRect(clampBounds(rect, overlayBounds()));
  }

  // ---- On-demand node peek button (hover and selected node only) ----

  function makeNodePeekButton() {
    const btn = ctx.iconButton("compass-node-peek", "document-open", "Peek");
    btn.tabIndex = -1;
    return btn;
  }

  function isEligibleNodeElement(nodeEl) {
    if (!nodeEl || !ctx.dom.world?.contains?.(nodeEl)) return false;
    if (nodeEl.querySelector?.(".compass-center-peek")) return false;
    const node = resolveNodeFromElement(nodeEl);
    return Boolean(node && isPeekableNode(node));
  }

  function detachNodePeekButtons() {
    hoverPeekBtn?.remove?.();
    focusPeekBtn?.remove?.();
    hoveredNodeEl = null;
    focusedNodeEl = null;
  }

  function syncNodePeekButtons() {
    if (hoveredNodeEl && !isEligibleNodeElement(hoveredNodeEl)) hoveredNodeEl = null;
    if (focusedNodeEl && !isEligibleNodeElement(focusedNodeEl)) focusedNodeEl = null;

    if (focusedNodeEl) {
      if (!focusPeekBtn) focusPeekBtn = makeNodePeekButton();
      focusPeekBtn.dataset.uid = focusedNodeEl.dataset.uid || "";
      if (focusPeekBtn.parentElement !== focusedNodeEl) focusedNodeEl.append(focusPeekBtn);
    } else {
      focusPeekBtn?.remove?.();
    }

    if (hoveredNodeEl && hoveredNodeEl !== focusedNodeEl) {
      if (!hoverPeekBtn) hoverPeekBtn = makeNodePeekButton();
      hoverPeekBtn.dataset.uid = hoveredNodeEl.dataset.uid || "";
      if (hoverPeekBtn.parentElement !== hoveredNodeEl) hoveredNodeEl.append(hoverPeekBtn);
    } else {
      hoverPeekBtn?.remove?.();
    }
  }

  if (ctx.dom.world && ctx.lifecycle?.event) {
    ctx.lifecycle.event(ctx.dom.world, "pointerover", (event) => {
      const nodeEl = event.target?.closest?.(".compass-node") ?? null;
      if (nodeEl === hoveredNodeEl) return;
      hoveredNodeEl = nodeEl && isEligibleNodeElement(nodeEl) ? nodeEl : null;
      syncNodePeekButtons();
    });
    ctx.lifecycle.event(ctx.dom.world, "pointerout", (event) => {
      if (!hoveredNodeEl) return;
      const next = event.relatedTarget?.closest?.(".compass-node") ?? null;
      if (next === hoveredNodeEl) return;
      hoveredNodeEl = next && isEligibleNodeElement(next) ? next : null;
      syncNodePeekButtons();
    });
    ctx.lifecycle.event(ctx.dom.world, "focusin", (event) => {
      const nodeEl = event.target?.closest?.(".compass-node") ?? null;
      focusedNodeEl = nodeEl && isEligibleNodeElement(nodeEl) ? nodeEl : null;
      syncNodePeekButtons();
    });
    ctx.lifecycle.event(ctx.dom.world, "focusout", (event) => {
      if (!focusedNodeEl) return;
      const next = event.relatedTarget?.closest?.(".compass-node") ?? null;
      if (next === focusedNodeEl) return;
      focusedNodeEl = next && isEligibleNodeElement(next) ? next : null;
      syncNodePeekButtons();
    });
  }

  ctx.lifecycle?.add?.(() => {
    detachNodePeekButtons();
    return close({ restoreFocus: false });
  });

  function onNavigate(info = {}) {
    if (info?.changed && isOpen() && !pinned) {
      void close({ restoreFocus: false });
    }
  }

  function onClose() {
    detachNodePeekButtons();
    return close({ restoreFocus: false });
  }

  function onEscape(event) {
    if (!isOpen()) return false;
    if (event && guardKey(event) === "pass") return true;
    void close({ restoreFocus: true });
    return true;
  }

  function onKey(event) {
    if (!event) return false;
    if (guardKey(event) !== "outside") return false;
    if (
      event.key === " "
      && !event.altKey
      && !event.ctrlKey
      && !event.metaKey
      && !event.shiftKey
    ) {
      const active = globalThis.document?.activeElement ?? event.target;
      const nodeEl = active?.closest?.(".compass-node") ?? event.target?.closest?.(".compass-node");
      if (nodeEl && ctx.dom.world?.contains?.(nodeEl)) {
        const node = resolveNodeFromElement(nodeEl);
        if (node && isPeekableNode(node)) {
          void open(node, { anchorEl: nodeEl });
          return true;
        }
      }
    }
    return false;
  }

  function onStageClick(event) {
    const btn = event?.target?.closest?.(".compass-node-peek");
    if (!btn) return false;
    event.preventDefault();
    event.stopPropagation();
    const nodeEl = btn.closest?.(".compass-node") ?? null;
    const node = resolveNodeFromElement(nodeEl, btn.dataset.uid || "");
    if (node && isPeekableNode(node)) {
      void open(node, { anchorEl: nodeEl });
    }
    return true;
  }

  function onWheel(event) {
    return contains(event?.target);
  }

  function afterRender() {
    const active = globalThis.document?.activeElement ?? null;
    const activeNode = active?.closest?.(".compass-node") ?? null;
    focusedNodeEl = activeNode && isEligibleNodeElement(activeNode) ? activeNode : null;
    if (hoveredNodeEl && !hoveredNodeEl.isConnected) hoveredNodeEl = null;
    syncNodePeekButtons();
  }

  function nodeMenu(uid, node) {
    const target = node ?? (uid === ctx.state?.hood?.center?.uid ? ctx.state.hood.center : null);
    if (!target || !isPeekableNode(target)) return [];
    return [{
      title: "Peek",
      run: () => open(target, { anchorEl: findNodeElement(uid) }),
    }];
  }

  function evidenceActions({ item } = {}) {
    if (!isOpen() || !item?.sourceUid) return [];
    return [{
      title: "Open block",
      replaces: "open-block",
      run: () => openBlock(item.sourceUid),
    }];
  }

  return {
    name: "peek",
    canPeek,
    open,
    openBlock,
    close,
    isOpen,
    contains,
    guardKey,
    escapeLayer,
    reposition,
    onNavigate,
    onClose,
    onEscape,
    onKey,
    onStageClick,
    onWheel,
    afterRender,
    nodeMenu,
    evidenceActions,
  };
}

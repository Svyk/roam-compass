import { formatCount } from "../../model/count.js";
import { hiddenUids as baseHiddenUids } from "../../model/batch7.js";
import { groupNodes } from "../../model/group.js";
import {
  DENSITY_OPTIONS,
  EDGE_STYLES,
  LAYOUT_DEFAULTS,
  layoutFromSettings,
  normalizeLayoutOptions,
} from "../../model/layout.js";
import { buildNeighborhood } from "../../model/neighborhood.js";
import { SETTING_IDS } from "../../settings.js";
import { fillLabel } from "../label.js";

const EXPANDABLE_ZONES = new Set(["north", "south", "west", "east"]);
const SUB_CAP = 4;

const DENSITY_LABELS = Object.freeze({
  compact: "Compact",
  regular: "Regular",
  roomy: "Roomy",
});

const EDGE_LABELS = Object.freeze({
  curved: "Curved",
  straight: "Straight",
});

function isExpandableNeighbor(node) {
  if (!node || typeof node.uid !== "string" || !node.uid) return false;
  if (!EXPANDABLE_ZONES.has(node.zone)) return false;
  if (node.kind === "group") return false;
  if (node.style === "board" || node.style === "card") return false;
  return true;
}

export function createLayoutOptions(ctx) {
  const initial = layoutFromSettings(ctx?.state?.settings);
  let groupOn = Boolean(ctx?.state?.settings?.group);
  let expandedOn = Boolean(ctx?.state?.settings?.expanded);
  let flipOn = Boolean(ctx?.state?.settings?.flip);
  let oneSidedOn = Boolean(ctx?.state?.settings?.oneSided);
  let trackpadOn = Boolean(ctx?.state?.settings?.trackpad);
  let density = initial.density;
  let northColumns = initial.northColumns;
  let southColumns = initial.southColumns;
  let nodeWidth = initial.nodeWidth;
  let wrapLabelsOn = initial.wrapLabels;
  let edgesStyle = initial.edges;
  let saving = 0;

  const unfoldedByCenter = new Map();
  const childrenCache = new Map();
  let originalNodes = new Map();
  let unfoldedGroupByMember = new Map();

  const layoutButton = typeof ctx?.iconButton === "function"
    ? ctx.iconButton("compass-layout-btn", "layout", "Layout options")
    : (ctx?.button?.("compass-layout-btn", "Layout", "Layout options") ?? null);
  const groupButton = typeof ctx?.iconButton === "function"
    ? ctx.iconButton("compass-group", "layers", "Group nodes by type")
    : (ctx?.button?.("compass-group", "Group", "Group nodes by type") ?? null);
  const expandedButton = typeof ctx?.iconButton === "function"
    ? ctx.iconButton("compass-expanded", "expand-all", "Expanded view")
    : (ctx?.button?.("compass-expanded", "Expanded", "Expanded view") ?? null);

  let layoutPanel = null;
  let resetAllBtn = null;
  const resetBtns = new Map();
  const densityBtns = new Map();
  const edgeBtns = new Map();
  let northValEl = null;
  let northDecBtn = null;
  let northIncBtn = null;
  let southValEl = null;
  let southDecBtn = null;
  let southIncBtn = null;
  let sizesEl = null;
  let widthValEl = null;
  let widthRange = null;
  let wrapToggleBtn = null;
  let flipToggleBtn = null;
  let oneSidedToggleBtn = null;
  let trackpadToggleBtn = null;
  let layoutPanelJustOpened = false;

  function isLayoutPanelOpen() {
    return Boolean(layoutPanel && !layoutPanel.hidden);
  }

  function hasNonDefaultLayoutOption() {
    return density !== LAYOUT_DEFAULTS.density
      || northColumns !== LAYOUT_DEFAULTS.northColumns
      || southColumns !== LAYOUT_DEFAULTS.southColumns
      || nodeWidth !== LAYOUT_DEFAULTS.nodeWidth
      || wrapLabelsOn !== LAYOUT_DEFAULTS.wrapLabels
      || edgesStyle !== LAYOUT_DEFAULTS.edges
      || flipOn
      || oneSidedOn
      || trackpadOn;
  }

  function syncLayoutPanel() {
    if (layoutButton) layoutButton.setAttribute("aria-expanded", isLayoutPanelOpen() ? "true" : "false");
    for (const [opt, btn] of densityBtns) {
      btn.setAttribute("aria-pressed", density === opt ? "true" : "false");
    }
    for (const [opt, btn] of edgeBtns) {
      btn.setAttribute("aria-pressed", edgesStyle === opt ? "true" : "false");
    }
    const sideSizes = ctx?.features?.get?.("busy")?.sideSizes?.() ?? {};
    const northSize = sideSizes.north;
    const southSize = sideSizes.south;
    if (northValEl) northValEl.textContent = String(northSize ?? northColumns);
    if (northDecBtn) northDecBtn.disabled = northSize != null || northColumns <= 1;
    if (northIncBtn) northIncBtn.disabled = northSize != null || northColumns >= 6;
    if (southValEl) southValEl.textContent = String(southSize ?? southColumns);
    if (southDecBtn) southDecBtn.disabled = southSize != null || southColumns <= 1;
    if (southIncBtn) southIncBtn.disabled = southSize != null || southColumns >= 8;
    syncSideSizes(sideSizes);
    if (widthValEl) widthValEl.textContent = `${nodeWidth}px`;
    if (widthRange && Number(widthRange.value) !== nodeWidth) widthRange.value = String(nodeWidth);

    const syncRow = (btn, on) => {
      if (!btn) return;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      const st = btn.querySelector(".compass-layout-state");
      if (st) st.textContent = on ? "On" : "Off";
    };
    syncRow(wrapToggleBtn, wrapLabelsOn);
    syncRow(flipToggleBtn, flipOn);
    syncRow(oneSidedToggleBtn, oneSidedOn);
    syncRow(trackpadToggleBtn, trackpadOn);

    const isDefault = {
      density: density === LAYOUT_DEFAULTS.density,
      northColumns: northColumns === LAYOUT_DEFAULTS.northColumns,
      southColumns: southColumns === LAYOUT_DEFAULTS.southColumns,
      nodeWidth: nodeWidth === LAYOUT_DEFAULTS.nodeWidth,
      wrapLabels: wrapLabelsOn === LAYOUT_DEFAULTS.wrapLabels,
      edges: edgesStyle === LAYOUT_DEFAULTS.edges,
      flip: !flipOn,
      oneSided: !oneSidedOn,
      trackpad: !trackpadOn,
    };
    for (const [key, btn] of resetBtns) {
      btn.disabled = Boolean(isDefault[key]);
    }
    if (resetAllBtn) resetAllBtn.disabled = !hasNonDefaultLayoutOption();
  }

  function syncSideSizes(sizes) {
    if (!sizesEl) return;
    sizesEl.textContent = "";
    const names = { north: "Parents", south: "Children", west: "Friends", east: "Challengers", siblings: "Siblings" };
    let any = false;
    for (const side of ["north", "south", "west", "east", "siblings"]) {
      if (sizes[side] == null) continue;
      any = true;
      const unit = side === "north" || side === "south" ? "columns" : "rows";
      const row = ctx.el("div", "compass-layout-size-row");
      row.dataset.side = side;
      const reset = ctx.button("compass-layout-size-reset", "Reset", `Reset ${names[side].toLowerCase()} size`);
      ctx?.lifecycle?.event?.(reset, "click", () => {
        const busy = ctx?.features?.get?.("busy");
        Promise.resolve(busy?.resetSideSize?.(side)).then(() => syncLayoutPanel());
      });
      row.append(ctx.el("span", "compass-layout-label", `${names[side]} set on the map: ${sizes[side]} ${unit}`), reset);
      sizesEl.append(row);
    }
    sizesEl.hidden = !any;
  }

  function closeLayoutPanel({ restoreFocus = false } = {}) {
    if (!layoutPanel || layoutPanel.hidden) return;
    layoutPanel.hidden = true;
    syncLayoutPanel();
    if (restoreFocus) layoutButton?.focus?.({ preventScroll: true });
  }

  function openLayoutPanel() {
    if (!layoutPanel || !layoutButton) return;
    ctx?.hideFloating?.();
    syncLayoutPanel();
    const rect = layoutButton.getBoundingClientRect();
    if (typeof ctx?.placeFloating === "function") {
      ctx.placeFloating(layoutPanel, rect.left || 16, (rect.bottom || 40) - 2);
    } else {
      layoutPanel.hidden = false;
    }
    syncLayoutPanel();
    layoutPanelJustOpened = true;
    Promise.resolve().then(() => { layoutPanelJustOpened = false; });
    densityBtns.get(density)?.focus?.({ preventScroll: true });
  }

  function toggleLayoutPanel() {
    if (isLayoutPanelOpen()) closeLayoutPanel({ restoreFocus: true });
    else openLayoutPanel();
  }

  function syncButtons() {
    if (groupButton) groupButton.setAttribute("aria-pressed", groupOn ? "true" : "false");
    if (expandedButton) expandedButton.setAttribute("aria-pressed", expandedOn ? "true" : "false");
    syncLayoutPanel();
  }

  if (layoutButton) {
    layoutButton.setAttribute("aria-expanded", "false");
    ctx?.addBarButton?.(layoutButton, "views");
    ctx?.lifecycle?.event?.(layoutButton, "click", () => toggleLayoutPanel());
  }
  if (layoutButton && ctx?.dom?.root && typeof ctx?.el === "function" && typeof ctx?.button === "function") {
    layoutPanel = ctx.el("div", "compass-layout-panel compass-panel");
    layoutPanel.hidden = true;
    layoutPanel.setAttribute("role", "dialog");
    layoutPanel.setAttribute("aria-label", "Layout options");

    const head = ctx.el("div", "compass-layout-head");
    head.append(ctx.el("p", "compass-panel-title compass-layout-title", "Layout"));
    resetAllBtn = ctx.button("compass-layout-reset-all", "Reset all", "Reset all layout options");
    ctx?.lifecycle?.event?.(resetAllBtn, "click", ctx.guard ? ctx.guard(() => resetAllOptions()) : () => resetAllOptions());
    head.append(resetAllBtn);
    layoutPanel.append(head);

    const list = ctx.el("div", "compass-layout-list");
    const guardWrap = (fn) => (ctx.guard ? ctx.guard(fn) : fn);
    const makeResetBtn = (key, title, handler) => {
      const btn = typeof ctx.iconButton === "function"
        ? ctx.iconButton("compass-layout-reset", "reset", title)
        : ctx.button("compass-layout-reset", "↺", title);
      btn.dataset.reset = key;
      ctx?.lifecycle?.event?.(btn, "click", guardWrap(handler));
      resetBtns.set(key, btn);
      return btn;
    };

    // 1. Density
    const densityCtrl = ctx.el("div", "compass-layout-control");
    densityCtrl.dataset.control = "density";
    const densityTop = ctx.el("div", "compass-layout-control-head");
    densityTop.append(
      ctx.el("span", "compass-layout-label", "Density"),
      makeResetBtn("density", "Reset density", () => setDensity(LAYOUT_DEFAULTS.density)),
    );
    const densitySeg = ctx.el("div", "compass-layout-seg");
    densitySeg.setAttribute("role", "group");
    densitySeg.setAttribute("aria-label", "Density");
    for (const opt of DENSITY_OPTIONS) {
      const btn = ctx.button("compass-layout-seg-btn", DENSITY_LABELS[opt]);
      btn.dataset.density = opt;
      btn.setAttribute("aria-pressed", density === opt ? "true" : "false");
      ctx?.lifecycle?.event?.(btn, "click", guardWrap(() => setDensity(opt)));
      densityBtns.set(opt, btn);
      densitySeg.append(btn);
    }
    densityCtrl.append(densityTop, densitySeg);
    list.append(densityCtrl);

    // 2. Parent columns
    const northCtrl = ctx.el("div", "compass-layout-control compass-layout-row-inline");
    northCtrl.dataset.control = "northColumns";
    northCtrl.append(ctx.el("span", "compass-layout-label", "Parent columns"));
    const northRight = ctx.el("div", "compass-layout-inline-right");
    const northStepper = ctx.el("div", "compass-layout-stepper");
    northDecBtn = ctx.button("compass-layout-step", "−", "Fewer parent columns");
    northDecBtn.dataset.step = "down";
    northValEl = ctx.el("span", "compass-layout-value", String(northColumns));
    northIncBtn = ctx.button("compass-layout-step", "+", "More parent columns");
    northIncBtn.dataset.step = "up";
    ctx?.lifecycle?.event?.(northDecBtn, "click", guardWrap(() => setNorthColumns(northColumns - 1)));
    ctx?.lifecycle?.event?.(northIncBtn, "click", guardWrap(() => setNorthColumns(northColumns + 1)));
    northStepper.append(northDecBtn, northValEl, northIncBtn);
    northRight.append(
      northStepper,
      makeResetBtn("northColumns", "Reset parent columns", () => setNorthColumns(LAYOUT_DEFAULTS.northColumns)),
    );
    northCtrl.append(northRight);
    list.append(northCtrl);

    // 3. Child columns
    const southCtrl = ctx.el("div", "compass-layout-control compass-layout-row-inline");
    southCtrl.dataset.control = "southColumns";
    southCtrl.append(ctx.el("span", "compass-layout-label", "Child columns"));
    const southRight = ctx.el("div", "compass-layout-inline-right");
    const southStepper = ctx.el("div", "compass-layout-stepper");
    southDecBtn = ctx.button("compass-layout-step", "−", "Fewer child columns");
    southDecBtn.dataset.step = "down";
    southValEl = ctx.el("span", "compass-layout-value", String(southColumns));
    southIncBtn = ctx.button("compass-layout-step", "+", "More child columns");
    southIncBtn.dataset.step = "up";
    ctx?.lifecycle?.event?.(southDecBtn, "click", guardWrap(() => setSouthColumns(southColumns - 1)));
    ctx?.lifecycle?.event?.(southIncBtn, "click", guardWrap(() => setSouthColumns(southColumns + 1)));
    southStepper.append(southDecBtn, southValEl, southIncBtn);
    southRight.append(
      southStepper,
      makeResetBtn("southColumns", "Reset child columns", () => setSouthColumns(LAYOUT_DEFAULTS.southColumns)),
    );
    southCtrl.append(southRight);
    list.append(southCtrl);

    sizesEl = ctx.el("div", "compass-layout-sizes");
    sizesEl.hidden = true;
    list.append(sizesEl);

    // 4. Node width
    const widthCtrl = ctx.el("div", "compass-layout-control");
    widthCtrl.dataset.control = "nodeWidth";
    const widthTop = ctx.el("div", "compass-layout-control-head");
    const widthLabelWrap = ctx.el("span", "compass-layout-label-wrap");
    widthValEl = ctx.el("span", "compass-layout-value", `${nodeWidth}px`);
    widthLabelWrap.append(ctx.el("span", "compass-layout-label", "Node width"), widthValEl);
    widthTop.append(
      widthLabelWrap,
      makeResetBtn("nodeWidth", "Reset node width", () => setNodeWidth(LAYOUT_DEFAULTS.nodeWidth)),
    );
    widthRange = ctx.el("input", "compass-layout-range");
    widthRange.type = "range";
    widthRange.min = "120";
    widthRange.max = "300";
    widthRange.step = "10";
    widthRange.value = String(nodeWidth);
    widthRange.dataset.layoutInput = "nodeWidth";
    widthRange.setAttribute("aria-label", "Node width");
    const onWidthChange = guardWrap(() => setNodeWidth(Number(widthRange.value)));
    ctx?.lifecycle?.event?.(widthRange, "input", onWidthChange);
    ctx?.lifecycle?.event?.(widthRange, "change", onWidthChange);
    widthCtrl.append(widthTop, widthRange);
    list.append(widthCtrl);

    // 5. Wrap labels
    const makeToggleRow = (key, label, toggleHandler, resetHandler) => {
      const wrap = ctx.el("div", "compass-layout-toggle-row");
      wrap.dataset.control = key;
      const row = ctx.button("compass-layout-toggle");
      row.dataset.option = key;
      row.setAttribute("aria-pressed", "false");
      row.append(ctx.el("span", "", label), ctx.el("span", "compass-layout-state", "Off"));
      ctx?.lifecycle?.event?.(row, "click", guardWrap(toggleHandler));
      wrap.append(row, makeResetBtn(key, `Reset ${label.toLowerCase()}`, resetHandler));
      list.append(wrap);
      return row;
    };

    wrapToggleBtn = makeToggleRow(
      "wrapLabels",
      "Wrap labels to two lines",
      () => toggleWrapLabels(),
      () => setWrapLabels(LAYOUT_DEFAULTS.wrapLabels),
    );

    // 6. Edges
    const edgesCtrl = ctx.el("div", "compass-layout-control");
    edgesCtrl.dataset.control = "edges";
    const edgesTop = ctx.el("div", "compass-layout-control-head");
    edgesTop.append(
      ctx.el("span", "compass-layout-label", "Edges"),
      makeResetBtn("edges", "Reset edges", () => setEdgesStyle(LAYOUT_DEFAULTS.edges)),
    );
    const edgesSeg = ctx.el("div", "compass-layout-seg compass-layout-seg-2");
    edgesSeg.setAttribute("role", "group");
    edgesSeg.setAttribute("aria-label", "Edges");
    for (const opt of EDGE_STYLES) {
      const btn = ctx.button("compass-layout-seg-btn", EDGE_LABELS[opt]);
      btn.dataset.edges = opt;
      btn.setAttribute("aria-pressed", edgesStyle === opt ? "true" : "false");
      ctx?.lifecycle?.event?.(btn, "click", guardWrap(() => setEdgesStyle(opt)));
      edgeBtns.set(opt, btn);
      edgesSeg.append(btn);
    }
    edgesCtrl.append(edgesTop, edgesSeg);
    list.append(edgesCtrl);

    list.append(ctx.el("div", "compass-layout-sep"));

    flipToggleBtn = makeToggleRow("flip", "Flip East–West", () => toggleFlip(), () => setFlip(false));
    oneSidedToggleBtn = makeToggleRow("oneSided", "One-sided layout", () => toggleOneSided(), () => setOneSided(false));
    trackpadToggleBtn = makeToggleRow("trackpad", "Trackpad navigation", () => toggleTrackpad(), () => setTrackpad(false));

    layoutPanel.append(list);
    ctx?.lifecycle?.node?.(layoutPanel, ctx.dom.root);
    ctx?.lifecycle?.event?.(layoutPanel, "keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeLayoutPanel({ restoreFocus: true });
      }
    });
    const doc = globalThis.document ?? ctx.dom.root;
    ctx?.lifecycle?.event?.(doc, "pointerdown", (event) => {
      if (!isLayoutPanelOpen() || layoutPanelJustOpened) return;
      if (layoutPanel.contains(event.target) || layoutButton.contains(event.target)) return;
      closeLayoutPanel({ restoreFocus: false });
    });
  }
  if (groupButton) {
    syncButtons();
    ctx?.addBarButton?.(groupButton, "canvas");
    ctx?.lifecycle?.event?.(groupButton, "click", ctx.guard ? ctx.guard(() => toggleGroup()) : () => toggleGroup());
  }
  if (expandedButton) {
    syncButtons();
    ctx?.addBarButton?.(expandedButton, "canvas");
    ctx?.lifecycle?.event?.(expandedButton, "click", ctx.guard ? ctx.guard(() => toggleExpanded()) : () => toggleExpanded());
  }
  ctx?.lifecycle?.add?.(() => {
    layoutButton?.remove?.();
    groupButton?.remove?.();
    expandedButton?.remove?.();
  });

  function isCompassView() {
    const view = ctx?.features?.get?.("views")?.current?.()?.view;
    return !view || view === "compass";
  }

  function syncRootAttributes(activeCompass) {
    const root = ctx?.dom?.root;
    if (!root?.dataset) return;
    if (activeCompass && flipOn) root.dataset.flip = "true";
    else delete root.dataset.flip;
    if (activeCompass && oneSidedOn) root.dataset.oneSided = "true";
    else delete root.dataset.oneSided;
    if (activeCompass && wrapLabelsOn) root.dataset.wrapLabels = "true";
    else delete root.dataset.wrapLabels;
    if (activeCompass && density !== LAYOUT_DEFAULTS.density) root.dataset.density = density;
    else delete root.dataset.density;
    if (activeCompass && edgesStyle !== LAYOUT_DEFAULTS.edges) root.dataset.edges = edgesStyle;
    else delete root.dataset.edges;
  }

  function onSettings(settings) {
    childrenCache.clear();
    if (!settings || saving > 0) return;
    const next = layoutFromSettings(settings);
    groupOn = Boolean(settings.group);
    expandedOn = Boolean(settings.expanded);
    flipOn = Boolean(settings.flip);
    oneSidedOn = Boolean(settings.oneSided);
    trackpadOn = Boolean(settings.trackpad);
    density = next.density;
    northColumns = next.northColumns;
    southColumns = next.southColumns;
    nodeWidth = next.nodeWidth;
    wrapLabelsOn = next.wrapLabels;
    edgesStyle = next.edges;
    syncButtons();
  }

  function onNavigate({ uid, previous, changed } = {}) {
    if (!changed) return;
    if (previous) unfoldedByCenter.delete(previous);
    if (uid) unfoldedByCenter.delete(uid);
  }

  function onClose() {
    closeLayoutPanel({ restoreFocus: false });
    unfoldedByCenter.clear();
    childrenCache.clear();
    originalNodes = new Map();
    unfoldedGroupByMember = new Map();
    syncRootAttributes(false);
  }

  function onEscape() {
    if (!isLayoutPanelOpen()) return false;
    closeLayoutPanel({ restoreFocus: true });
    return true;
  }

  async function persistOption(id, value, { rebuild = false, fit = false } = {}) {
    saving += 1;
    try {
      await ctx?.saveSetting?.(id, value);
      if (rebuild) ctx?.rebuild?.();
      ctx?.render?.();
      if (fit && isCompassView()) ctx?.fit?.(true);
    } catch (error) {
      console.error("[compass] layout", error);
    } finally {
      saving -= 1;
    }
  }

  async function toggleGroup() {
    groupOn = !groupOn;
    if (!groupOn) unfoldedByCenter.clear();
    syncButtons();
    await persistOption(SETTING_IDS.group, groupOn, { rebuild: true });
  }

  async function toggleExpanded() {
    expandedOn = !expandedOn;
    if (!expandedOn) childrenCache.clear();
    syncButtons();
    await persistOption(SETTING_IDS.expanded, expandedOn);
  }

  async function setFlip(nextVal) {
    const value = Boolean(nextVal);
    if (flipOn === value) return;
    flipOn = value;
    syncButtons();
    await persistOption(SETTING_IDS.flip, flipOn, { fit: true });
  }

  async function toggleFlip() {
    await setFlip(!flipOn);
  }

  async function setOneSided(nextVal) {
    const value = Boolean(nextVal);
    if (oneSidedOn === value) return;
    oneSidedOn = value;
    syncButtons();
    await persistOption(SETTING_IDS.oneSided, oneSidedOn, { rebuild: true, fit: true });
  }

  async function toggleOneSided() {
    await setOneSided(!oneSidedOn);
  }

  async function setTrackpad(nextVal) {
    const value = Boolean(nextVal);
    if (trackpadOn === value) return;
    trackpadOn = value;
    syncButtons();
    await persistOption(SETTING_IDS.trackpad, trackpadOn);
  }

  async function toggleTrackpad() {
    await setTrackpad(!trackpadOn);
  }

  async function setDensity(nextVal) {
    const value = DENSITY_OPTIONS.includes(nextVal) ? nextVal : LAYOUT_DEFAULTS.density;
    if (density === value) return;
    density = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutDensity, density, { fit: true });
  }

  async function setNorthColumns(nextVal) {
    const value = normalizeLayoutOptions({ northColumns: nextVal }).northColumns;
    if (northColumns === value) return;
    northColumns = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutNorthColumns, String(northColumns), { fit: true });
  }

  async function setSouthColumns(nextVal) {
    const value = normalizeLayoutOptions({ southColumns: nextVal }).southColumns;
    if (southColumns === value) return;
    southColumns = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutSouthColumns, String(southColumns), { fit: true });
  }

  async function setNodeWidth(nextVal) {
    const value = normalizeLayoutOptions({ nodeWidth: nextVal }).nodeWidth;
    if (nodeWidth === value) return;
    nodeWidth = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutNodeWidth, String(nodeWidth), { fit: true });
  }

  async function setWrapLabels(nextVal) {
    const value = Boolean(nextVal);
    if (wrapLabelsOn === value) return;
    wrapLabelsOn = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutWrap, wrapLabelsOn, { fit: true });
  }

  async function toggleWrapLabels() {
    await setWrapLabels(!wrapLabelsOn);
  }

  async function setEdgesStyle(nextVal) {
    const value = EDGE_STYLES.includes(nextVal) ? nextVal : LAYOUT_DEFAULTS.edges;
    if (edgesStyle === value) return;
    edgesStyle = value;
    syncButtons();
    await persistOption(SETTING_IDS.layoutEdges, edgesStyle);
  }

  async function resetAllOptions() {
    if (!hasNonDefaultLayoutOption()) return;
    const needRebuild = oneSidedOn;
    density = LAYOUT_DEFAULTS.density;
    northColumns = LAYOUT_DEFAULTS.northColumns;
    southColumns = LAYOUT_DEFAULTS.southColumns;
    nodeWidth = LAYOUT_DEFAULTS.nodeWidth;
    wrapLabelsOn = LAYOUT_DEFAULTS.wrapLabels;
    edgesStyle = LAYOUT_DEFAULTS.edges;
    flipOn = false;
    oneSidedOn = false;
    trackpadOn = false;
    syncButtons();
    saving += 1;
    try {
      await ctx?.saveSetting?.(SETTING_IDS.layoutDensity, density);
      await ctx?.saveSetting?.(SETTING_IDS.layoutNorthColumns, String(northColumns));
      await ctx?.saveSetting?.(SETTING_IDS.layoutSouthColumns, String(southColumns));
      await ctx?.saveSetting?.(SETTING_IDS.layoutNodeWidth, String(nodeWidth));
      await ctx?.saveSetting?.(SETTING_IDS.layoutWrap, wrapLabelsOn);
      await ctx?.saveSetting?.(SETTING_IDS.layoutEdges, edgesStyle);
      await ctx?.saveSetting?.(SETTING_IDS.flip, false);
      await ctx?.saveSetting?.(SETTING_IDS.oneSided, false);
      await ctx?.saveSetting?.(SETTING_IDS.trackpad, false);
      if (needRebuild) ctx?.rebuild?.();
      ctx?.render?.();
      if (isCompassView()) ctx?.fit?.(true);
    } catch (error) {
      console.error("[compass] layout reset", error);
    } finally {
      saving -= 1;
    }
  }

  function transformHood(hood) {
    originalNodes = new Map();
    unfoldedGroupByMember = new Map();
    if (!hood || !Array.isArray(hood.nodes)) return hood;
    if (!groupOn || !isCompassView()) return hood;

    for (const node of hood.nodes) {
      if (node?.uid) originalNodes.set(node.uid, node);
    }
    const factMap = ctx?.facts?.(hood.nodes) ?? new Map();
    const centerUid = hood.center?.uid || ctx?.state?.current || "";
    const unfolded = unfoldedByCenter.get(centerUid) ?? new Set();

    const allGrouped = groupNodes(hood.nodes, factMap, { unfolded: new Set(), oneSided: oneSidedOn });
    if (unfolded.size > 0) {
      for (const item of allGrouped) {
        if (item.kind !== "group" || !unfolded.has(item.uid)) continue;
        for (const memberUid of item.members) unfoldedGroupByMember.set(memberUid, item.uid);
      }
    }

    const nodes = unfolded.size > 0
      ? groupNodes(hood.nodes, factMap, { unfolded, oneSided: oneSidedOn })
      : allGrouped;
    return { ...hood, nodes };
  }

  function childrenFor(uid, centerUid) {
    if (!expandedOn || !uid) return [];
    let raw = childrenCache.get(uid);
    if (!raw) {
      const model = ctx?.state?.settings?.model;
      raw = [];
      try {
        const snap = ctx?.host?.snapshot?.(uid, model);
        if (snap && !snap.missing) {
          raw = buildNeighborhood(snap, model).nodes.filter((child) => child.zone === "south");
        }
      } catch (error) {
        console.error("[compass] expanded", error);
        raw = [];
      }
      childrenCache.set(uid, raw);
    }
    if (!centerUid) return raw;
    const hiddenOnCenter = ctx?.hiddenHere?.(centerUid);
    return raw.filter((child) => child.uid !== centerUid && !hiddenOnCenter?.has(child.uid));
  }

  function layoutOptions(options) {
    if (!isCompassView()) return options;
    const next = { ...options };
    if (flipOn) next.flip = true;
    if (oneSidedOn) next.oneSided = true;
    if (density !== LAYOUT_DEFAULTS.density) next.density = density;
    if (northColumns !== LAYOUT_DEFAULTS.northColumns) next.northColumns = northColumns;
    if (southColumns !== LAYOUT_DEFAULTS.southColumns) next.southColumns = southColumns;
    if (nodeWidth !== LAYOUT_DEFAULTS.nodeWidth) next.nodeWidth = nodeWidth;
    if (wrapLabelsOn) next.wrapLabels = true;
    if (edgesStyle !== LAYOUT_DEFAULTS.edges) next.edges = edgesStyle;
    if (expandedOn) {
      const hood = ctx?.state?.hood;
      const centerUid = hood?.center?.uid || ctx?.state?.current || "";
      const sub = {};
      for (const node of hood?.nodes ?? []) {
        if (!isExpandableNeighbor(node)) continue;
        const count = childrenFor(node.uid, centerUid).length;
        if (count > 0) {
          sub[node.uid] = Math.min(count, SUB_CAP) + (count > SUB_CAP ? 1 : 0);
        }
      }
      next.sub = sub;
    }
    return next;
  }

  function isGroupHidden(group) {
    const members = (group?.members ?? []).map((id) => originalNodes.get(id)).filter(Boolean);
    if (!members.length) return false;
    const lensesFeature = ctx?.features?.get?.("lenses");
    const lensState = ctx?.state?.lens ?? { pages: true, blocks: true, drawings: true, regions: true, keyword: "" };
    const hiddenMembers = typeof lensesFeature?.hiddenFor === "function"
      ? lensesFeature.hiddenFor(members)
      : new Set(baseHiddenUids(members, lensState));
    return members.every((member) => hiddenMembers?.has?.(member.uid));
  }

  function hiddenUids(uids, hood) {
    if (!Array.isArray(uids) || !hood || !Array.isArray(hood.nodes)) return uids;
    const groups = hood.nodes.filter((node) => node?.kind === "group");
    if (!groups.length) return uids;
    const out = new Set(uids);
    for (const group of groups) {
      if (!(group.members ?? []).some((id) => originalNodes.has(id))) continue;
      if (isGroupHidden(group)) out.add(group.uid);
      else out.delete(group.uid);
    }
    return [...out];
  }

  function afterRender({ hood, nodeEls, view } = {}) {
    syncButtons();
    if (view !== "compass" || !hood || !nodeEls) {
      syncRootAttributes(false);
      return;
    }
    syncRootAttributes(true);

    const centerUid = hood.center?.uid || ctx?.state?.current || "";
    for (const node of hood.nodes ?? []) {
      const element = nodeEls.get(node.uid);
      if (!element) continue;

      if (node.kind === "group") {
        element.classList.add("compass-node-group");
        element.dataset.kind = "group";
        if ((node.members ?? []).some((id) => originalNodes.has(id))) {
          element.classList.toggle?.("compass-fade", isGroupHidden(node));
        }
        const titleEl = element.querySelector(".compass-node-title");
        if (titleEl) titleEl.textContent = node.title;
        if (!element.querySelector(".compass-group-count")) {
          element.append(ctx.el("span", "compass-group-count", formatCount(node.count)));
        }
        const memberTitles = (node.members ?? [])
          .slice(0, 8)
          .map((id) => originalNodes.get(id)?.title || id);
        const remaining = (node.members?.length ?? 0) - memberTitles.length;
        element.title = remaining > 0
          ? `${memberTitles.join(", ")} (+${remaining} more)`
          : memberTitles.join(", ");
        continue;
      }

      if (expandedOn && isExpandableNeighbor(node)) {
        const children = childrenFor(node.uid, centerUid);
        if (children.length > 0) {
          element.classList.add("compass-node-expanded");
          const subs = ctx.el("div", "compass-subs");
          const showLabels = ctx?.state?.settings?.labels !== false;
          for (const child of children.slice(0, SUB_CAP)) {
            const hasAlias = showLabels && typeof child.alias === "string" && child.alias.length > 0;
            const label = hasAlias ? child.alias : child.title;
            const row = fillLabel(ctx.el("div", "compass-sub"), label, hasAlias ? null : child.parts);
            row.dataset.uid = child.uid;
            row.setAttribute("role", "button");
            row.tabIndex = 0;
            row.title = child.title;
            subs.append(row);
          }
          if (children.length > SUB_CAP) {
            subs.append(ctx.el("div", "compass-sub-more", `+${formatCount(children.length - SUB_CAP)} more`));
          }
          element.append(subs);
        }
      }
    }
  }

  function unfoldGroup(groupId, focusFirst = false) {
    const centerUid = ctx?.state?.current;
    if (!centerUid || !groupId) return false;
    const currentNode = (ctx?.state?.hood?.nodes ?? []).find((n) => n.uid === groupId);
    const firstMemberUid = currentNode?.members?.[0] ?? null;
    let unfolded = unfoldedByCenter.get(centerUid);
    if (!unfolded) {
      unfolded = new Set();
      unfoldedByCenter.set(centerUid, unfolded);
    }
    unfolded.add(groupId);
    ctx?.rebuild?.();
    ctx?.render?.();
    if (focusFirst && firstMemberUid) {
      ctx?.state?.nodeEls?.get?.(firstMemberUid)?.focus?.({ preventScroll: true });
    }
    return true;
  }

  function foldGroup(groupId) {
    const centerUid = ctx?.state?.current;
    if (!centerUid || !groupId) return;
    const unfolded = unfoldedByCenter.get(centerUid);
    if (!unfolded || !unfolded.has(groupId)) return;
    unfolded.delete(groupId);
    ctx?.rebuild?.();
    ctx?.render?.();
  }

  function onStageClick(event) {
    if (!isCompassView()) return false;
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return false;
    if (target.closest(".compass-sub-more")) return true;
    const subEl = target.closest(".compass-sub[data-uid]");
    if (subEl?.dataset?.uid) {
      ctx?.focusUid?.(subEl.dataset.uid);
      return true;
    }
    const groupEl = target.closest('.compass-node[data-kind="group"]');
    if (groupEl?.dataset?.uid) {
      return unfoldGroup(groupEl.dataset.uid, false);
    }
    return false;
  }

  function onStageDoubleClick(event) {
    if (!isCompassView()) return false;
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return false;
    if (target.closest(".compass-sub-more")) return true;
    const subEl = target.closest(".compass-sub[data-uid]");
    if (subEl?.dataset?.uid) {
      event.preventDefault?.();
      void ctx?.openSidebar?.(subEl.dataset.uid);
      return true;
    }
    if (target.closest('.compass-node[data-kind="group"]')) {
      event.preventDefault?.();
      return true;
    }
    return false;
  }

  function onKey(event) {
    if (!isCompassView()) return false;
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return false;
    const subEl = target.closest(".compass-sub[data-uid]");
    if (subEl?.dataset?.uid && (event.key === "Enter" || event.key === " ")) {
      ctx?.focusUid?.(subEl.dataset.uid);
      return true;
    }
    const groupEl = target.closest('.compass-node[data-kind="group"]');
    if (groupEl?.dataset?.uid && (event.key === "Enter" || event.key === " ")) {
      return unfoldGroup(groupEl.dataset.uid, true);
    }
    return false;
  }

  function nodeMenu(uid, node) {
    if (!isCompassView() || !groupOn) return [];
    if (node?.kind === "group") {
      return [{ title: "Unfold group", run: () => unfoldGroup(uid, false) }];
    }
    const groupId = unfoldedGroupByMember.get(uid);
    if (groupId) {
      return [{ title: "Fold group", run: () => foldGroup(groupId) }];
    }
    return [];
  }

  function onWheel(event) {
    if (!trackpadOn || !isCompassView()) return false;
    event.preventDefault();
    const { zoom, panX, panY } = ctx.state;
    if (event.ctrlKey || event.metaKey) {
      const rect = ctx.dom.stage.getBoundingClientRect();
      const ox = event.clientX - rect.left - rect.width / 2;
      const oy = event.clientY - rect.top - rect.height / 2;
      const wx = (ox - panX) / zoom;
      const wy = (oy - panY) / zoom;
      const factor = ctx.clamp(Math.exp(-event.deltaY * 0.01), 0.8, 1.2);
      const nextZoom = ctx.clamp(zoom * factor, 0.25, 2.5);
      ctx.setCamera({
        zoom: nextZoom,
        panX: ox - wx * nextZoom,
        panY: oy - wy * nextZoom,
      }, false);
      return true;
    }
    const dx = Number.isFinite(event.deltaX) ? event.deltaX : 0;
    const dy = Number.isFinite(event.deltaY) ? event.deltaY : 0;
    ctx.setCamera({ panX: panX - dx, panY: panY - dy }, false);
    return true;
  }

  function commands() {
    const out = [
      { id: "layout-group", title: "Toggle grouping by type", hint: "", run: () => toggleGroup() },
      { id: "layout-expanded", title: "Toggle expanded view", hint: "", run: () => toggleExpanded() },
      { id: "layout-flip", title: "Flip East–West", hint: "", run: () => toggleFlip() },
      { id: "layout-one-sided", title: "Toggle one-sided layout", hint: "", run: () => toggleOneSided() },
      { id: "layout-trackpad", title: "Toggle trackpad navigation", hint: "", run: () => toggleTrackpad() },
    ];
    if (layoutPanel) out.unshift({ id: "layout-open", title: "Layout options", hint: "", run: () => openLayoutPanel() });
    return out;
  }

  return {
    name: "layout",
    toggleGroup,
    toggleExpanded,
    onSettings,
    onNavigate,
    onEscape,
    onClose,
    transformHood,
    layoutOptions,
    hiddenUids,
    afterRender,
    onStageClick,
    onStageDoubleClick,
    onKey,
    nodeMenu,
    onWheel,
    commands,
  };
}

import {
  BUILTIN_PRESETS,
  PRESET_KINDS,
  PRESET_LAYOUTS,
  PRESET_ROLES,
  PRESET_SOURCES,
  allPresets,
  centerCategory,
  classify,
  facetColorCss,
  facetEdges,
  facetFlowArrows,
  filterNodesByKeyword,
  findPreset,
  formToPreset,
  layoutFacets,
  neighborAttributeNames,
  neighborAttributeValues,
  presetToForm,
  validatePreset,
} from "../../model/facets.js";
import {
  facetWriteMessage,
  isWritableFacetPreset,
  planFacetSet,
  planFacetUndo,
} from "../../model/facet-write.js";
import { HUES } from "../../model/hues.js";
import { headerHeight } from "../../model/layout.js";
import {
  buildFacetPresetPrompt,
  detectNameClash,
  parsePastedPresets,
  resolveNameClash,
} from "../../model/prompt.js";
import { SETTING_IDS } from "../../settings.js";
import { copyText, readClipboardText } from "../clipboard.js";
import { fillLabel } from "../label.js";

const FOCUSABLE_SELECTOR = 'button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]';
const AUTO_SOURCES = new Set(["attribute", "type", "kind"]);

function stripBuiltin(preset) {
  const copy = {
    id: preset.id,
    name: preset.name,
    ...(preset.help ? { help: preset.help } : {}),
    source: preset.source,
    ...(preset.source === "attribute" ? { attribute: preset.attribute } : {}),
    categories: Array.isArray(preset.categories)
      ? preset.categories.map((cat) => ({
        id: cat.id,
        label: cat.label,
        ...(cat.color ? { color: cat.color } : {}),
        ...(cat.match ? { match: cat.match } : { values: [...(cat.values ?? [])] }),
      }))
      : preset.categories,
    layout: preset.layout,
    edges: preset.edges,
    focusInCategory: preset.focusInCategory,
    hideEmptyStatus: preset.hideEmptyStatus,
    ...(preset.sizes && Object.keys(preset.sizes).length ? { sizes: JSON.parse(JSON.stringify(preset.sizes)) } : {}),
    ...(preset.flow?.ordered ? { flow: JSON.parse(JSON.stringify(preset.flow)) } : {}),
  };
  return copy;
}

function uniqueCopyPreset(source, existingPresets) {
  const taken = new Set(existingPresets.map((item) => item.id));
  const baseId = `${source.id}-copy`.replace(/[^a-z0-9-]+/g, "-");
  let nextId = baseId;
  let counter = 2;
  while (taken.has(nextId)) {
    nextId = `${baseId}-${counter}`;
    counter += 1;
  }
  const clean = stripBuiltin(source);
  return {
    ...clean,
    id: nextId,
    name: `${source.name} copy`,
  };
}

function newBlankPreset(existingPresets) {
  const taken = new Set(existingPresets.map((item) => item.id));
  let id = "custom-facets";
  let n = 2;
  while (taken.has(id)) {
    id = `custom-facets-${n}`;
    n += 1;
  }
  return {
    id,
    name: "New preset",
    help: "",
    source: "attribute",
    attribute: "Status",
    categories: [
      { id: "first", label: "First", values: ["Todo"], color: HUES[0] },
      { id: "second", label: "Second", values: ["Done"], color: HUES[1] },
    ],
    layout: "horizontal",
    edges: true,
    focusInCategory: false,
    hideEmptyStatus: true,
  };
}

function placeBox(element, box) {
  element.style.width = `${box.w}px`;
  element.style.height = `${box.h}px`;
  element.style.transform = `translate(${box.x - box.w / 2}px, ${box.y - box.h / 2}px)`;
}

function createGearIcon(svgHelper) {
  const icon = svgHelper("svg", "compass-facets-gear-icon");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("width", "14");
  icon.setAttribute("height", "14");
  icon.setAttribute("aria-hidden", "true");
  const outer = svgHelper("path");
  outer.setAttribute(
    "d",
    "M6.8 1.5h2.4l.4 1.7a5 5 0 0 1 1.2.7l1.6-.6 1.2 2.1-1.3 1.1a5 5 0 0 1 0 1.4l1.3 1.1-1.2 2.1-1.6-.6a5 5 0 0 1-1.2.7l-.4 1.7H6.8l-.4-1.7a5 5 0 0 1-1.2-.7l-1.6.6-1.2-2.1 1.3-1.1a5 5 0 0 1 0-1.4L2.4 5.4l1.2-2.1 1.6.6a5 5 0 0 1 1.2-.7l.4-1.7z",
  );
  outer.setAttribute("fill", "none");
  outer.setAttribute("stroke", "currentColor");
  outer.setAttribute("stroke-width", "1.3");
  outer.setAttribute("stroke-linejoin", "round");
  const inner = svgHelper("circle");
  inner.setAttribute("cx", "8");
  inner.setAttribute("cy", "7.2");
  inner.setAttribute("r", "2");
  inner.setAttribute("fill", "none");
  inner.setAttribute("stroke", "currentColor");
  inner.setAttribute("stroke-width", "1.3");
  icon.append(outer, inner);
  return icon;
}

function buildCardElement(ctx, node, regionId, itemKey, { hiddenByLenses, factsMap, showLabels, result, catLabelById, writable }) {
  const cardEl = ctx.el("div", "compass-node compass-facet-card");
  cardEl.dataset.uid = node.uid;
  cardEl.dataset.key = itemKey;
  cardEl.dataset.zone = node.zone;
  cardEl.dataset.region = regionId;
  cardEl.dataset.style = node.style;
  cardEl.dataset.kind = node.kind;
  if (writable) cardEl.dataset.writable = "true";
  cardEl.tabIndex = 0;
  cardEl.setAttribute("role", "button");
  if (hiddenByLenses instanceof Set && hiddenByLenses.has(node.uid)) {
    cardEl.classList.add("compass-fade");
  }

  if (typeof ctx.typeInfo === "function" && typeof ctx.iconSpan === "function") {
    const info = ctx.typeInfo(node, factsMap);
    ctx.applyHue?.(cardEl, info.hue);
    cardEl.append(ctx.iconSpan(info.icon, "compass-node-icon"));
  }
  const hasAlias = showLabels && typeof node.alias === "string" && node.alias.length > 0;
  const visibleTitle = hasAlias ? node.alias : node.title;
  cardEl.append(fillLabel(ctx.el("span", "compass-node-title"), visibleTitle, hasAlias ? null : node.parts));

  const matchedIds = result.matches?.[node.uid];
  if (Array.isArray(matchedIds) && matchedIds.length > 1) {
    const matchedLabels = matchedIds.map((id) => catLabelById.get(id) || id).join(", ");
    cardEl.title = `${node.title} — Matches: ${matchedLabels}`;
    cardEl.setAttribute("aria-label", `${node.title}, Conflicting (${matchedLabels})`);
  } else {
    const why = node.label ? ` — ${node.label}` : "";
    cardEl.title = `${node.title}${why}`;
    cardEl.setAttribute("aria-label", `${node.title}${why}`);
  }
  return cardEl;
}

export function createFacets(ctx) {
  const canWrite = ctx?.host?.can?.write !== false;
  let lastClassified = null;
  let lastPreset = null;
  let lastNeighborFacts = [];
  let lastNodeByUid = new Map();
  let lastFactsMap = null;
  let lastRenderContext = null;
  let helpOpen = false;
  let currentGearBtn = null;
  let editorOpen = false;
  let editorMode = "form"; // "form" | "json"
  let formDraft = null;
  let returnFocusEl = null;
  let suppressNextClick = false;
  let activeDrag = null;
  let activeResize = null;
  let pendingConfirm = null;
  let writeBusy = false;
  let lastUndoRecord = null;
  let undoTimer = null;
  let openFilterRegion = null;
  const categoryFilters = new Map();
  const expandedByCenter = new Map();
  const warnedFallbacks = new Set();
  const sessionSizesByPreset = new Map();

  const hasDom = Boolean(ctx?.dom?.world && ctx?.dom?.root && typeof ctx?.el === "function");
  const layer = hasDom ? ctx.el("div", "compass-facets") : null;
  if (layer && ctx.lifecycle?.node) {
    ctx.lifecycle.node(layer, ctx.dom.world);
  } else if (layer) {
    ctx.dom.world.append(layer);
  }

  const register = (target, event, handler) => {
    if (!target || typeof target.addEventListener !== "function") return;
    if (ctx.lifecycle?.event) ctx.lifecycle.event(target, event, handler);
    else target.addEventListener(event, handler);
  };

  function updateRegionEdgeHover(activeNode) {
    if (!layer || typeof layer.querySelectorAll !== "function") return;
    const edgeGroups = layer.querySelectorAll(".compass-facet-edge");
    if (!edgeGroups.length) return;
    if (!activeNode) {
      for (const grp of edgeGroups) {
        grp.classList.toggle("is-hot", false);
        grp.classList.toggle("is-dim", false);
      }
      return;
    }
    const isCenter = activeNode.classList?.contains?.("compass-node-center");
    const hoveredRegion = activeNode.dataset?.region || "";
    for (const grp of edgeGroups) {
      const hot = Boolean(isCenter || (hoveredRegion && grp.dataset?.region === hoveredRegion));
      grp.classList.toggle("is-hot", hot);
      grp.classList.toggle("is-dim", !hot);
    }
  }

  if (layer) {
    register(layer, "pointerover", (event) => {
      const node = event.target?.closest?.(".compass-node") ?? null;
      updateRegionEdgeHover(node);
    });
    register(layer, "pointerout", (event) => {
      const next = event.relatedTarget?.closest?.(".compass-node") ?? null;
      if (!next || !layer.contains?.(next)) updateRegionEdgeHover(null);
    });
  }

  let editorWrapEl = null;
  let pasteWrapEl = null;
  let pasteState = null;

  // ---- floating elements: drag ghost, confirm dialog, undo toast ----

  let dragGhost = null;
  let confirmBackdrop = null;
  let confirmTitleEl = null;
  let confirmBodyEl = null;
  let confirmCancelBtn = null;
  let confirmSaveBtn = null;
  let toastEl = null;
  let toastMsgEl = null;
  let toastUndoBtn = null;

  function ensureDragGhost() {
    if (dragGhost || !hasDom) return dragGhost;
    dragGhost = ctx.el("div", "compass-facets-drag-ghost");
    dragGhost.hidden = true;
    if (ctx.lifecycle?.node) ctx.lifecycle.node(dragGhost, ctx.dom.root);
    else ctx.dom.root.append(dragGhost);
    return dragGhost;
  }

  function ensureConfirmDialog() {
    if (confirmBackdrop || !hasDom) return confirmBackdrop;
    confirmBackdrop = ctx.el("div", "compass-facets-confirm-backdrop");
    confirmBackdrop.hidden = true;
    const dialog = ctx.el("div", "compass-facets-confirm compass-panel");
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", "Confirm attribute change");

    confirmTitleEl = ctx.el("h2", "compass-facets-confirm-title compass-panel-title");
    confirmBodyEl = ctx.el("div", "compass-facets-confirm-body");

    const actions = ctx.el("div", "compass-facets-confirm-actions compass-panel-actions");
    confirmCancelBtn = ctx.button("compass-facets-confirm-cancel", "Cancel");
    confirmSaveBtn = ctx.button("compass-facets-confirm-save compass-btn-primary", "Save");
    actions.append(confirmCancelBtn, confirmSaveBtn);
    dialog.append(confirmTitleEl, confirmBodyEl, actions);
    confirmBackdrop.append(dialog);

    if (ctx.lifecycle?.node) ctx.lifecycle.node(confirmBackdrop, ctx.dom.root);
    else ctx.dom.root.append(confirmBackdrop);

    register(confirmBackdrop, "pointerdown", (event) => event.stopPropagation());
    register(confirmBackdrop, "click", (event) => {
      if (event.target === confirmBackdrop) closeConfirmDialog();
    });
    register(confirmCancelBtn, "click", () => closeConfirmDialog());
    register(confirmSaveBtn, "click", ctx.guard(() => executePendingConfirm()));
    register(confirmBackdrop, "keydown", (event) => {
      if (confirmBackdrop.hidden || event.key !== "Tab") return;
      const focusable = [confirmCancelBtn, confirmSaveBtn];
      const index = focusable.indexOf(globalThis.document?.activeElement);
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        confirmSaveBtn.focus();
      } else if (!event.shiftKey && (index < 0 || index >= focusable.length - 1)) {
        event.preventDefault();
        confirmCancelBtn.focus();
      }
      event.stopPropagation();
    });
    return confirmBackdrop;
  }

  function closeConfirmDialog() {
    pendingConfirm = null;
    if (confirmBackdrop) confirmBackdrop.hidden = true;
  }

  function ensureToast() {
    if (toastEl || !hasDom) return toastEl;
    toastEl = ctx.el("div", "compass-facets-toast compass-panel");
    toastEl.hidden = true;
    toastEl.setAttribute("role", "status");
    toastMsgEl = ctx.el("span", "compass-facets-toast-msg");
    toastUndoBtn = ctx.button("compass-facets-undo", "Undo");
    const dismissBtn = ctx.button("compass-facets-toast-close", "×", "Dismiss");
    toastEl.append(toastMsgEl, toastUndoBtn, dismissBtn);
    if (ctx.lifecycle?.node) ctx.lifecycle.node(toastEl, ctx.dom.root);
    else ctx.dom.root.append(toastEl);

    register(toastEl, "pointerdown", (event) => event.stopPropagation());
    register(dismissBtn, "click", () => hideToast());
    register(toastUndoBtn, "click", ctx.guard(() => runUndo()));
    return toastEl;
  }

  function hideToast() {
    lastUndoRecord = null;
    if (undoTimer != null) {
      ctx.cancel?.(undoTimer);
      undoTimer = null;
    }
    if (toastEl) toastEl.hidden = true;
  }

  function showUndoToast(message, record) {
    if (!ensureToast()) return;
    lastUndoRecord = record;
    toastMsgEl.textContent = message;
    toastEl.hidden = false;
    if (undoTimer != null) ctx.cancel?.(undoTimer);
    undoTimer = ctx.later ? ctx.later(() => { hideToast(); }, 10_000) : null;
  }

  // ---- preset storage helpers ----

  function readCustomList(settingsOverride = null) {
    const settings = settingsOverride ?? ctx?.state?.settings;
    if (Array.isArray(settings?.facetsPresets)) return settings.facetsPresets;
    const raw = ctx?.extensionAPI?.settings?.get?.(SETTING_IDS.facetsPresets);
    if (Array.isArray(raw)) return raw;
    if (typeof raw === "string") {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return [];
      }
    }
    return [];
  }

  function viewSelection(settingsOverride = null) {
    const views = ctx?.features?.get?.("views");
    if (typeof views?.current === "function") {
      const cur = views.current();
      if (cur && typeof cur.view === "string") {
        return {
          view: cur.view,
          preset: cur.preset || settingsOverride?.facetsPreset || ctx?.state?.settings?.facetsPreset || "roles",
        };
      }
    }
    const settings = settingsOverride ?? ctx?.state?.settings;
    return {
      view: settings?.view || "compass",
      preset: settings?.facetsPreset || "roles",
    };
  }

  async function selectPreset(id) {
    const views = ctx?.features?.get?.("views");
    if (typeof views?.set === "function") {
      await views.set("facets", id);
      return;
    }
    await ctx?.saveSetting?.(SETTING_IDS.view, "facets");
    await ctx?.saveSetting?.(SETTING_IDS.facetsPreset, id);
    ctx?.rebuild?.();
    ctx?.render?.();
    ctx?.fit?.(true);
  }

  function expandedSetFor(centerUid, presetId = "") {
    if (!centerUid) return null;
    const key = `${centerUid}\0${presetId}`;
    if (!expandedByCenter.has(key)) expandedByCenter.set(key, new Set());
    return expandedByCenter.get(key);
  }

  function effectiveSizesFor(preset) {
    if (!preset?.id) return null;
    if (sessionSizesByPreset.has(preset.id)) {
      const local = sessionSizesByPreset.get(preset.id);
      return local && Object.keys(local).length ? local : null;
    }
    return preset.sizes && Object.keys(preset.sizes).length ? preset.sizes : null;
  }

  async function persistPresetSizes(preset, nextSizes) {
    if (!preset?.id) return;
    const clean = {};
    for (const [key, entry] of Object.entries(nextSizes ?? {})) {
      if (!key || !entry) continue;
      const item = {};
      if (Number.isFinite(entry.w)) item.w = Math.round(entry.w);
      if (Number.isFinite(entry.h)) item.h = Math.round(entry.h);
      if (item.w !== undefined || item.h !== undefined) clean[key] = item;
    }
    sessionSizesByPreset.set(preset.id, Object.keys(clean).length ? clean : null);

    const existingValid = [];
    for (const item of readCustomList()) {
      const res = validatePreset(item);
      if (res.ok) existingValid.push(res.preset);
    }

    const base = stripBuiltin(preset);
    if (Object.keys(clean).length) base.sizes = clean;
    else delete base.sizes;

    const builtinMatch = BUILTIN_PRESETS.find((b) => b.id === preset.id);
    const checked = validatePreset(base);
    if (!checked.ok) return;

    const idx = existingValid.findIndex((item) => item.id === preset.id);
    if (
      builtinMatch
      && !checked.preset.sizes
      && JSON.stringify(checked.preset) === JSON.stringify(validatePreset(builtinMatch).preset)
    ) {
      if (idx >= 0) existingValid.splice(idx, 1);
    } else if (idx >= 0) {
      existingValid[idx] = checked.preset;
    } else {
      existingValid.push(checked.preset);
    }

    await ctx?.saveSetting?.(SETTING_IDS.facetsPresets, existingValid);
    ctx?.render?.();
  }

  // ---- drag-to-set & confirm & undo ----

  function preferRefForAttribute(attributeName) {
    const target = String(attributeName ?? "").trim().toLowerCase();
    if (!target || typeof ctx.host?.pageAttributes !== "function") return false;
    const sampleUids = [...lastNodeByUid.keys()].slice(0, 20);
    if (!sampleUids.length) return false;
    let refCount = 0;
    let textCount = 0;
    try {
      const attrsByPage = ctx.host.pageAttributes(sampleUids) ?? {};
      for (const uid of sampleUids) {
        const entry = attrsByPage?.[uid]?.[target];
        for (const val of entry?.values ?? []) {
          if (typeof val?.uid === "string" && typeof val?.title === "string") refCount += 1;
          else if (typeof val?.text === "string") textCount += 1;
        }
      }
    } catch {
      return false;
    }
    return refCount > textCount;
  }

  function beginFacetDrop(uid, fromRegionId, targetRegionId) {
    const preset = lastPreset;
    const classified = lastClassified;
    if (!canWrite || !preset || !classified || !isWritableFacetPreset(preset)) return;
    if (!uid || !targetRegionId || fromRegionId === targetRegionId) return;

    const node = lastNodeByUid.get(uid);
    if (!node) return;
    const targetCat = classified.categories.find((c) => c.id === targetRegionId);
    const newValue = Array.isArray(targetCat?.values) && targetCat.values.length > 0 ? targetCat.values[0] : "";
    if (!newValue) return;

    const sourceCat = classified.categories.find((c) => c.id === fromRegionId);
    const oldValues = Array.isArray(sourceCat?.values) ? sourceCat.values : [];

    const info = typeof ctx.host?.attributeInfo === "function"
      ? ctx.host.attributeInfo(uid, preset.attribute)
      : (() => {
        const blk = ctx.host?.attributeBlock?.(uid, preset.attribute);
        return { blocks: blk ? [blk] : [], metaBlockUid: null };
      })();

    const preferRef = preferRefForAttribute(preset.attribute);
    const plan = planFacetSet({
      entityUid: uid,
      attribute: preset.attribute,
      blocks: info.blocks,
      metaBlockUid: info.metaBlockUid,
      oldValues,
      newValue,
      preferRef,
    });

    if (!plan.ok) {
      ctx?.setStatus?.(plan.message);
      return;
    }

    if (!ensureConfirmDialog()) return;
    pendingConfirm = {
      uid,
      pageTitle: node.title,
      attribute: preset.attribute,
      targetLabel: targetCat.label,
      plan,
    };

    confirmTitleEl.textContent = `Set ${preset.attribute} to ${newValue}?`;
    confirmBodyEl.replaceChildren();
    confirmBodyEl.append(
      ctx.el("p", "compass-facets-confirm-page", `Page: ${node.title}`),
    );
    const compare = ctx.el("div", "compass-facets-confirm-compare");
    const nowCard = ctx.el("div", "compass-facets-confirm-box compass-facets-confirm-now");
    nowCard.append(
      ctx.el("div", "compass-facets-confirm-label", "Now"),
      ctx.el("pre", "compass-facets-confirm-code", plan.before ?? `No ${preset.attribute}:: block yet`),
    );
    const afterCard = ctx.el("div", "compass-facets-confirm-box compass-facets-confirm-after");
    afterCard.append(
      ctx.el("div", "compass-facets-confirm-label", "After"),
      ctx.el("pre", "compass-facets-confirm-code", plan.after),
    );
    compare.append(nowCard, afterCard);
    confirmBodyEl.append(compare);

    confirmBackdrop.hidden = false;
    confirmSaveBtn.focus({ preventScroll: true });
  }

  async function executePendingConfirm() {
    if (!pendingConfirm || writeBusy) return;
    const job = pendingConfirm;
    closeConfirmDialog();
    writeBusy = true;
    try {
      // Re-read right before writing when creating a new block to detect concurrent additions.
      if (!job.plan.existed && typeof ctx.host?.attributeInfo === "function") {
        const freshInfo = ctx.host.attributeInfo(job.uid, job.attribute);
        if (freshInfo.blocks.length !== job.plan.initialBlockCount) {
          ctx?.setStatus?.(facetWriteMessage("changed"));
          ctx?.load?.();
          return;
        }
      }
      let result;
      try {
        result = await ctx.host.applyPlan({
          lockUid: job.uid,
          guards: job.plan.guards,
          ops: job.plan.ops,
          verify: {
            kind: "facet-set",
            entityUid: job.uid,
            attribute: job.plan.attribute,
            targetUid: job.plan.targetUid,
            expectedString: job.plan.expectedString,
            expectedValue: job.plan.expectedValue,
          },
        });
      } catch (error) {
        console.error("[compass] facet write", error);
        result = { ok: false, reason: "failed" };
      }

      if (!result?.ok) {
        ctx?.setStatus?.(facetWriteMessage(result?.reason));
        ctx?.load?.();
        return;
      }

      const writtenUid = job.plan.mode === "create"
        ? result.ops?.find?.((op) => op.op === "create")?.uid ?? null
        : job.plan.targetUid;
      const undoRecord = {
        mode: job.plan.mode,
        uid: writtenUid,
        previousString: job.plan.previousString ?? null,
        writtenString: job.plan.expectedString,
        entityUid: job.uid,
        attribute: job.plan.attribute,
        pageTitle: job.pageTitle,
      };
      ctx?.load?.();
      showUndoToast(`Updated ${job.plan.attribute} on ${job.pageTitle}.`, undoRecord);
    } finally {
      writeBusy = false;
    }
  }

  async function runUndo() {
    if (!lastUndoRecord || writeBusy) return;
    const record = lastUndoRecord;
    const undoPlan = planFacetUndo(record);
    if (!undoPlan.ok) {
      hideToast();
      ctx?.setStatus?.(undoPlan.message);
      return;
    }
    writeBusy = true;
    try {
      let result;
      try {
        result = await ctx.host.applyPlan({
          lockUid: record.entityUid,
          guards: undoPlan.guards,
          ops: undoPlan.ops,
          verify: undoPlan.verify,
        });
      } catch (error) {
        console.error("[compass] facet undo", error);
        result = { ok: false, reason: "failed" };
      }
      hideToast();
      if (result?.ok) {
        ctx?.setStatus?.("Undone.");
      } else if (result?.reason === "changed") {
        ctx?.setStatus?.("That block changed in Roam. Undo cancelled.");
      } else {
        ctx?.setStatus?.(facetWriteMessage(result?.reason));
      }
      ctx?.load?.();
    } finally {
      writeBusy = false;
    }
  }

  // ---- pointer handlers for card drag-to-set & region border resize ----

  function regionAtClientPoint(clientX, clientY, excludeRegionId) {
    if (!layer || typeof layer.querySelectorAll !== "function") return null;
    for (const regEl of layer.querySelectorAll('.compass-facet-region:not([data-status])')) {
      const regId = regEl.dataset?.region;
      if (!regId || regId === excludeRegionId) continue;
      if (typeof regEl.getBoundingClientRect !== "function") continue;
      const rect = regEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        return regId;
      }
    }
    return null;
  }

  function clearDropTargets() {
    if (!layer || typeof layer.querySelectorAll !== "function") return;
    for (const regEl of layer.querySelectorAll(".compass-facet-drop-target")) {
      regEl.classList.remove("compass-facet-drop-target");
    }
  }

  function cancelActivePointerOps() {
    if (activeDrag) {
      activeDrag.cardEl?.classList?.remove("compass-facets-card-dragging");
      if (dragGhost) dragGhost.hidden = true;
      clearDropTargets();
      activeDrag = null;
    }
    if (activeResize) {
      activeResize.regEl?.classList?.remove("compass-facet-resizing");
      activeResize = null;
    }
  }

  if (layer) {
    register(layer, "pointerdown", (event) => {
      if (event.button !== 0) return;
      const resizeHandle = event.target?.closest?.(".compass-facet-resize");
      if (resizeHandle) {
        event.stopPropagation();
        event.preventDefault();
        const regionId = resizeHandle.dataset?.region;
        const edge = resizeHandle.dataset?.edge || "se";
        const regEl = resizeHandle.closest?.(".compass-facet-region");
        if (!regionId || !regEl || !lastPreset) return;
        const curW = parseFloat(regEl.style.width) || 200;
        const curH = parseFloat(regEl.style.height) || 140;
        activeResize = {
          regionId,
          edge,
          regEl,
          preset: lastPreset,
          startX: event.clientX,
          startY: event.clientY,
          startW: curW,
          startH: curH,
          nextW: curW,
          nextH: curH,
          moved: false,
        };
        regEl.classList.add("compass-facet-resizing");
        return;
      }

      if (event.target?.closest?.(".compass-stack-head, .compass-stack-filter")) {
        event.stopPropagation();
        return;
      }

      const cardEl = event.target?.closest?.(".compass-facet-card[data-writable='true']");
      if (cardEl && canWrite && isWritableFacetPreset(lastPreset)) {
        const uid = cardEl.dataset?.uid;
        const fromRegion = cardEl.dataset?.region || "";
        if (!uid) return;
        activeDrag = {
          uid,
          fromRegion,
          cardEl,
          startX: event.clientX,
          startY: event.clientY,
          dragging: false,
          targetRegion: null,
        };
      }
    });

    register(layer, "dblclick", (event) => {
      const resizeHandle = event.target?.closest?.(".compass-facet-resize");
      if (!resizeHandle || !lastPreset) return;
      event.preventDefault();
      event.stopPropagation();
      const regionId = resizeHandle.dataset?.region;
      if (!regionId) return;
      const prev = { ...(effectiveSizesFor(lastPreset) ?? {}) };
      delete prev[regionId];
      ctx.guard(() => persistPresetSizes(lastPreset, prev))();
    });

    register(globalThis, "pointermove", (event) => {
      if (activeResize) {
        const dx = event.clientX - activeResize.startX;
        const dy = event.clientY - activeResize.startY;
        if (!activeResize.moved && Math.hypot(dx, dy) < 3) return;
        activeResize.moved = true;
        const zoom = ctx.state?.zoom || 1;
        const nextW = activeResize.edge.includes("e")
          ? Math.max(140, Math.min(1200, Math.round(activeResize.startW + dx / zoom)))
          : activeResize.startW;
        const nextH = activeResize.edge.includes("s")
          ? Math.max(84, Math.min(1200, Math.round(activeResize.startH + dy / zoom)))
          : activeResize.startH;
        activeResize.nextW = nextW;
        activeResize.nextH = nextH;
        activeResize.regEl.style.width = `${nextW}px`;
        activeResize.regEl.style.height = `${nextH}px`;
        return;
      }

      if (!activeDrag) return;
      const dx = event.clientX - activeDrag.startX;
      const dy = event.clientY - activeDrag.startY;
      if (!activeDrag.dragging && Math.hypot(dx, dy) < 5) return;
      if (!activeDrag.dragging) {
        activeDrag.dragging = true;
        activeDrag.cardEl.classList.add("compass-facets-card-dragging");
        const ghost = ensureDragGhost();
        if (ghost) {
          ghost.textContent = lastNodeByUid.get(activeDrag.uid)?.title ?? "";
          ghost.hidden = false;
        }
      }
      if (dragGhost && typeof ctx.dom.root.getBoundingClientRect === "function") {
        const rootRect = ctx.dom.root.getBoundingClientRect();
        dragGhost.style.left = `${event.clientX - rootRect.left + 12}px`;
        dragGhost.style.top = `${event.clientY - rootRect.top + 12}px`;
      }
      const hitId = regionAtClientPoint(event.clientX, event.clientY, activeDrag.fromRegion);
      const validHit = hitId && lastClassified?.categories?.some((c) => c.id === hitId && c.values?.length > 0)
        ? hitId
        : null;
      activeDrag.targetRegion = validHit;
      clearDropTargets();
      if (validHit) {
        const hitEl = layer.querySelector?.(`.compass-facet-region[data-region="${validHit}"]`);
        hitEl?.classList?.add("compass-facet-drop-target");
      }
    });

    const onPointerEnd = (event) => {
      if (activeResize) {
        const state = activeResize;
        activeResize = null;
        state.regEl?.classList?.remove("compass-facet-resizing");
        if (state.moved) {
          suppressNextClick = true;
          ctx.later?.(() => { suppressNextClick = false; }, 0);
          const prev = { ...(effectiveSizesFor(state.preset) ?? {}) };
          prev[state.regionId] = { w: state.nextW, h: state.nextH };
          ctx.guard(() => persistPresetSizes(state.preset, prev))();
        }
        return;
      }

      if (!activeDrag) return;
      const state = activeDrag;
      activeDrag = null;
      state.cardEl?.classList?.remove("compass-facets-card-dragging");
      if (dragGhost) dragGhost.hidden = true;
      clearDropTargets();
      if (!state.dragging) return;
      suppressNextClick = true;
      ctx.later?.(() => { suppressNextClick = false; }, 0);
      if (event.type === "pointercancel") return;
      const dropRegion = regionAtClientPoint(event.clientX, event.clientY, state.fromRegion) ?? state.targetRegion;
      if (dropRegion && dropRegion !== state.fromRegion) {
        beginFacetDrop(state.uid, state.fromRegion, dropRegion);
      }
    };

    register(globalThis, "pointerup", onPointerEnd);
    register(globalThis, "pointercancel", onPointerEnd);
  }

  // ---- preset editor dialog (form + JSON toggle) ----

  let backdrop = null;
  let dialogEl = null;
  let listEl = null;
  let modeTitleEl = null;
  let modeToggleBtn = null;
  let formWrap = null;
  let jsonWrap = null;
  let jsonArea = null;
  let errorsEl = null;
  let loadedJsonSnapshot = "";
  let catReorderDrag = null;

  function renderErrors(messages) {
    if (!errorsEl) return;
    errorsEl.replaceChildren();
    if (!messages?.length) {
      errorsEl.hidden = true;
      return;
    }
    for (const msg of messages) {
      errorsEl.append(ctx.el("li", "compass-facets-error", msg));
    }
    errorsEl.hidden = false;
  }

  function currentDraftAsJsonText() {
    if (!formDraft) return "{}";
    const built = formToPreset(formDraft);
    if (built.ok) return JSON.stringify(built.preset, null, 2);
    // Serialize raw draft cleanly so user can inspect/fix in JSON mode
    const raw = {
      id: formDraft.id || "custom-preset",
      name: formDraft.name || "",
      ...(formDraft.help ? { help: formDraft.help } : {}),
      source: formDraft.source,
      ...(formDraft.source === "attribute" ? { attribute: formDraft.attribute } : {}),
      categories: formDraft.autoCategories && AUTO_SOURCES.has(formDraft.source)
        ? "auto"
        : (formDraft.categories ?? []).map((row) => ({
          ...(row.id ? { id: row.id } : {}),
          label: row.label,
          color: row.color,
          ...(formDraft.source === "rule"
            ? { match: row.match ?? {} }
            : { values: String(row.valuesText ?? "").split(",").map((s) => s.trim()).filter(Boolean) }),
        })),
      layout: formDraft.layout,
      edges: formDraft.edges !== false,
      focusInCategory: formDraft.focusInCategory === true,
      hideEmptyStatus: formDraft.hideEmptyStatus !== false,
      ...(formDraft.sizes ? { sizes: formDraft.sizes } : {}),
      ...(formDraft.flowOrdered ? { flow: { ordered: true, captions: formDraft.flowCaptions ?? [] } } : {}),
    };
    return JSON.stringify(raw, null, 2);
  }

  function setEditorPreset(presetObj, { keepMode = false } = {}) {
    formDraft = presetToForm(presetObj);
    if (!keepMode) editorMode = "form";
    const formatted = JSON.stringify(presetObj, null, 2);
    if (jsonArea) {
      jsonArea.value = formatted;
      loadedJsonSnapshot = formatted;
    }
    renderErrors([]);
    syncEditorModeUi();
    renderForm();
  }

  function syncEditorModeUi() {
    if (!formWrap || !jsonWrap || !modeToggleBtn || !modeTitleEl) return;
    const isJson = editorMode === "json";
    formWrap.hidden = isJson;
    jsonWrap.hidden = !isJson;
    modeTitleEl.textContent = isJson ? "Preset JSON" : "Preset details";
    modeToggleBtn.textContent = isJson ? "Edit as form" : "Edit as JSON";
  }

  function toggleEditorMode() {
    if (editorMode === "form") {
      const formatted = currentDraftAsJsonText();
      if (jsonArea) {
        jsonArea.value = formatted;
        loadedJsonSnapshot = formatted;
      }
      editorMode = "json";
      renderErrors([]);
      syncEditorModeUi();
      jsonArea?.focus({ preventScroll: true });
      return;
    }

    // Switching JSON -> Form: validate JSON first and preserve edits if valid
    const rawText = jsonArea?.value?.trim() ?? "";
    if (!rawText) {
      renderErrors(["Preset JSON cannot be empty."]);
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      renderErrors(["Invalid JSON. Check quotes, commas, and brackets."]);
      return;
    }
    const checked = validatePreset(parsed);
    if (!checked.ok) {
      renderErrors(checked.errors);
      return;
    }
    formDraft = presetToForm(checked.preset);
    editorMode = "form";
    renderErrors([]);
    syncEditorModeUi();
    renderForm();
  }

  function moveCategoryRow(fromIndex, toIndex) {
    if (!formDraft || !Array.isArray(formDraft.categories)) return;
    const len = formDraft.categories.length;
    if (fromIndex < 0 || fromIndex >= len || toIndex < 0 || toIndex >= len || fromIndex === toIndex) return;
    const [moved] = formDraft.categories.splice(fromIndex, 1);
    formDraft.categories.splice(toIndex, 0, moved);
    renderForm();
  }

  function renderForm() {
    if (!formWrap || !formDraft) return;
    formWrap.replaceChildren();

    const makeField = (labelText, control, extraClass = "") => {
      const wrap = ctx.el("label", `compass-facets-field${extraClass ? ` ${extraClass}` : ""}`);
      wrap.append(ctx.el("span", "compass-facets-field-label", labelText), control);
      return wrap;
    };

    const topGrid = ctx.el("div", "compass-facets-form-grid");

    // Name
    const nameInput = ctx.el("input", "compass-facets-field-name");
    nameInput.type = "text";
    nameInput.value = formDraft.name;
    nameInput.placeholder = "Preset name";
    nameInput.setAttribute("aria-label", "Preset name");
    nameInput.addEventListener("input", () => {
      formDraft.name = nameInput.value;
    });
    topGrid.append(makeField("Name", nameInput));

    // Source
    const sourceSelect = ctx.el("select", "compass-facets-field-source");
    sourceSelect.setAttribute("aria-label", "Source");
    const sourceLabels = {
      attribute: "Attribute",
      role: "Role",
      kind: "Kind",
      type: "Type",
      rule: "Rule",
    };
    for (const src of PRESET_SOURCES) {
      const opt = ctx.el("option", "", sourceLabels[src] || src);
      opt.value = src;
      if (formDraft.source === src) opt.selected = true;
      sourceSelect.append(opt);
    }
    sourceSelect.addEventListener("change", () => {
      formDraft.source = sourceSelect.value;
      if (!AUTO_SOURCES.has(formDraft.source)) formDraft.autoCategories = false;
      if (formDraft.source === "attribute" && !formDraft.attribute) {
        const names = neighborAttributeNames(lastNeighborFacts);
        formDraft.attribute = names[0] || "Status";
      }
      if (!formDraft.autoCategories && formDraft.categories.length < 2) {
        while (formDraft.categories.length < 2) {
          const idx = formDraft.categories.length;
          formDraft.categories.push({
            id: "",
            label: `Category ${idx + 1}`,
            color: HUES[idx % HUES.length],
            values: [],
            valuesText: "",
            match: formDraft.source === "rule" ? { all: [{ field: "title", op: "contains", value: "" }] } : null,
            matchJson: formDraft.source === "rule" ? '{"all":[{"field":"title","op":"contains","value":""}]}' : "",
          });
        }
      }
      renderForm();
    });
    topGrid.append(makeField("Source", sourceSelect));
    formWrap.append(topGrid);

    // Attribute field when source === "attribute"
    if (formDraft.source === "attribute") {
      const attrInput = ctx.el("input", "compass-facets-field-attribute");
      attrInput.type = "text";
      attrInput.value = formDraft.attribute;
      attrInput.placeholder = "Status";
      attrInput.setAttribute("aria-label", "Attribute name");
      attrInput.addEventListener("input", () => {
        formDraft.attribute = attrInput.value;
      });
      attrInput.addEventListener("change", () => {
        formDraft.attribute = attrInput.value;
        renderForm();
      });
      const attrWrap = makeField("Attribute", attrInput, "compass-facets-field-wide");
      const attrNames = neighborAttributeNames(lastNeighborFacts);
      if (attrNames.length > 0) {
        const chipRow = ctx.el("div", "compass-facets-val-suggestions");
        for (const attrName of attrNames.slice(0, 8)) {
          const chip = ctx.button("compass-facets-val-chip", attrName, `Use attribute ${attrName}`);
          chip.addEventListener("click", () => {
            formDraft.attribute = attrName;
            renderForm();
          });
          chipRow.append(chip);
        }
        attrWrap.append(chipRow);
      }
      formWrap.append(attrWrap);
    }

    // Automatic categories toggle for attribute/type/kind
    if (AUTO_SOURCES.has(formDraft.source)) {
      const autoLabel = ctx.el("label", "compass-facets-check");
      const autoBox = ctx.el("input", "compass-facets-field-auto");
      autoBox.type = "checkbox";
      autoBox.checked = Boolean(formDraft.autoCategories);
      autoBox.addEventListener("change", () => {
        formDraft.autoCategories = autoBox.checked;
        if (!formDraft.autoCategories && formDraft.categories.length < 2) {
          const suggestions = formDraft.source === "attribute"
            ? neighborAttributeValues(lastNeighborFacts, formDraft.attribute)
            : [];
          while (formDraft.categories.length < 2) {
            const idx = formDraft.categories.length;
            const suggested = suggestions[idx] || "";
            formDraft.categories.push({
              id: "",
              label: suggested || `Category ${idx + 1}`,
              color: HUES[idx % HUES.length],
              values: suggested ? [suggested] : [],
              valuesText: suggested,
              match: null,
              matchJson: "",
            });
          }
        }
        renderForm();
      });
      autoLabel.append(autoBox, ctx.el("span", "", "Automatic categories from current neighbors"));
      formWrap.append(autoLabel);
    }

    // Categories editor
    if (!formDraft.autoCategories) {
      const catSection = ctx.el("div", "compass-facets-cat-section");
      const catHead = ctx.el("div", "compass-facets-cat-head");
      catHead.append(ctx.el("span", "compass-facets-section-label", "Categories"));

      // Show order switch (Section 4)
      const orderLabel = ctx.el("label", "compass-facets-check compass-facets-order-toggle");
      const orderBox = ctx.el("input", "compass-facets-field-flow-ordered");
      orderBox.type = "checkbox";
      orderBox.checked = Boolean(formDraft.flowOrdered);
      orderBox.addEventListener("change", () => {
        formDraft.flowOrdered = orderBox.checked;
        renderForm();
      });
      orderLabel.append(orderBox, ctx.el("span", "", "Show order"));
      catHead.append(orderLabel);
      catSection.append(catHead);

      const catList = ctx.el("div", "compass-facets-cat-list");
      const valueSuggestions = formDraft.source === "attribute"
        ? neighborAttributeValues(lastNeighborFacts, formDraft.attribute)
        : formDraft.source === "role"
          ? [...PRESET_ROLES]
          : formDraft.source === "kind"
            ? [...PRESET_KINDS]
            : [];

      const rows = formDraft.categories;
      for (let i = 0; i < rows.length; i += 1) {
        const row = rows[i];
        const rowEl = ctx.el("div", "compass-facets-cat-row");
        rowEl.dataset.index = String(i);

        const rowTop = ctx.el("div", "compass-facets-cat-row-top");

        const handleBtn = ctx.button("compass-facets-cat-handle", "", "Drag to reorder category");
        if (typeof ctx.iconSpan === "function") handleBtn.append(ctx.iconSpan("drag-handle-vertical"));
        else handleBtn.textContent = "⋮⋮";
        handleBtn.dataset.index = String(i);
        handleBtn.addEventListener("pointerdown", (event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          catReorderDrag = { fromIndex: i, listEl: catList, overIndex: i };
          rowEl.classList.add("is-reordering");
        });

        const labelInput = ctx.el("input", "compass-facets-cat-label");
        labelInput.type = "text";
        labelInput.value = row.label;
        labelInput.placeholder = "Category label";
        labelInput.setAttribute("aria-label", `Category ${i + 1} label`);
        labelInput.addEventListener("input", () => {
          row.label = labelInput.value;
          row.id = "";
        });

        let valuesInput;
        if (formDraft.source === "rule") {
          valuesInput = ctx.el("input", "compass-facets-cat-values compass-facets-cat-rule");
          valuesInput.type = "text";
          valuesInput.value = row.matchJson || (row.match ? JSON.stringify(row.match) : "");
          valuesInput.placeholder = '{"all":[{"field":"type","op":"is","value":"Task"}]}';
          valuesInput.setAttribute("aria-label", `Category ${i + 1} rule JSON`);
          valuesInput.addEventListener("input", () => {
            row.matchJson = valuesInput.value;
          });
        } else {
          valuesInput = ctx.el("input", "compass-facets-cat-values");
          valuesInput.type = "text";
          valuesInput.value = row.valuesText ?? "";
          valuesInput.placeholder = "Values (comma-separated)";
          valuesInput.setAttribute("aria-label", `Category ${i + 1} values`);
          valuesInput.addEventListener("input", () => {
            row.valuesText = valuesInput.value;
          });
        }

        const delBtn = ctx.button("compass-facets-cat-delete", "", `Remove ${row.label || `category ${i + 1}`}`);
        if (typeof ctx.iconSpan === "function") delBtn.append(ctx.iconSpan("cross"));
        else delBtn.textContent = "×";
        delBtn.addEventListener("click", () => {
          formDraft.categories.splice(i, 1);
          if (Array.isArray(formDraft.flowCaptions) && i < formDraft.flowCaptions.length) {
            formDraft.flowCaptions.splice(i, 1);
          }
          renderForm();
        });

        rowTop.append(handleBtn, labelInput, valuesInput, delBtn);
        rowEl.append(rowTop);

        // Hue swatches (8 hue tokens)
        const hueRow = ctx.el("div", "compass-facets-cat-colors");
        hueRow.setAttribute("role", "group");
        hueRow.setAttribute("aria-label", `Category ${i + 1} color`);
        for (const hue of HUES) {
          const swatch = ctx.button("compass-facets-hue-btn", "", hue);
          swatch.dataset.hue = hue;
          swatch.style.setProperty("--compass-swatch-color", `var(--compass-hue-${hue})`);
          const active = String(row.color ?? "").toLowerCase() === hue;
          swatch.setAttribute("aria-pressed", active ? "true" : "false");
          swatch.classList.toggle("is-active", active);
          swatch.addEventListener("click", () => {
            row.color = hue;
            renderForm();
          });
          hueRow.append(swatch);
        }
        rowEl.append(hueRow);

        // Value suggestions for attribute/role/kind
        if (valueSuggestions.length > 0 && formDraft.source !== "rule") {
          const currentVals = new Set(
            String(row.valuesText ?? "").split(",").map((s) => s.trim()).filter(Boolean),
          );
          const suggRow = ctx.el("div", "compass-facets-val-suggestions");
          for (const val of valueSuggestions.slice(0, 10)) {
            const chip = ctx.button(
              `compass-facets-val-chip${currentVals.has(val) ? " is-picked" : ""}`,
              val,
              `Toggle value ${val}`,
            );
            chip.dataset.value = val;
            chip.addEventListener("click", () => {
              const parts = String(row.valuesText ?? "").split(",").map((s) => s.trim()).filter(Boolean);
              const existingIdx = parts.indexOf(val);
              if (existingIdx >= 0) parts.splice(existingIdx, 1);
              else parts.push(val);
              row.valuesText = parts.join(", ");
              row.values = parts;
              renderForm();
            });
            suggRow.append(chip);
          }
          rowEl.append(suggRow);
        }

        catList.append(rowEl);

        // Flow caption field between rows when Show order is enabled
        if (formDraft.flowOrdered && i < rows.length - 1) {
          const between = ctx.el("div", "compass-facets-flow-between");
          between.append(ctx.el("span", "compass-facets-flow-arrow-glyph", "↓"));
          const capInput = ctx.el("input", "compass-facets-flow-caption");
          capInput.type = "text";
          capInput.dataset.step = String(i);
          capInput.value = formDraft.flowCaptions?.[i] ?? "";
          capInput.placeholder = "Step caption (optional)";
          capInput.setAttribute("aria-label", `Caption from category ${i + 1} to ${i + 2}`);
          capInput.addEventListener("input", () => {
            if (!Array.isArray(formDraft.flowCaptions)) formDraft.flowCaptions = [];
            formDraft.flowCaptions[i] = capInput.value;
          });
          between.append(capInput);
          catList.append(between);
        }
      }

      const addCatBtn = ctx.button("compass-facets-add-cat", "Add category");
      addCatBtn.disabled = rows.length >= 7;
      addCatBtn.addEventListener("click", () => {
        if (formDraft.categories.length >= 7) return;
        const usedHues = new Set(formDraft.categories.map((c) => String(c.color ?? "").toLowerCase()));
        const nextHue = HUES.find((h) => !usedHues.has(h)) ?? HUES[formDraft.categories.length % HUES.length];
        formDraft.categories.push({
          id: "",
          label: "",
          color: nextHue,
          values: [],
          valuesText: "",
          match: formDraft.source === "rule" ? { all: [{ field: "title", op: "contains", value: "" }] } : null,
          matchJson: formDraft.source === "rule" ? '{"all":[{"field":"title","op":"contains","value":""}]}' : "",
        });
        renderForm();
        const inputs = formWrap.querySelectorAll(".compass-facets-cat-label");
        inputs[inputs.length - 1]?.focus?.();
      });

      catSection.append(catList, addCatBtn);
      formWrap.append(catSection);
    }

    // Bottom options grid: layout, center sits, unmatched neighbors, center edges
    const optGrid = ctx.el("div", "compass-facets-form-grid compass-facets-options-grid");

    const layoutSelect = ctx.el("select", "compass-facets-field-layout");
    layoutSelect.setAttribute("aria-label", "Layout");
    const layoutLabels = {
      circular: "Circular",
      concentric: "Concentric rings",
      horizontal: "Horizontal columns",
      vertical: "Vertical rows",
      quadrants: "Quadrants (4)",
    };
    for (const lay of PRESET_LAYOUTS) {
      const opt = ctx.el("option", "", layoutLabels[lay] || lay);
      opt.value = lay;
      if (formDraft.layout === lay) opt.selected = true;
      layoutSelect.append(opt);
    }
    layoutSelect.addEventListener("change", () => {
      formDraft.layout = layoutSelect.value;
    });
    optGrid.append(makeField("Layout", layoutSelect));

    const centerSelect = ctx.el("select", "compass-facets-field-center");
    centerSelect.setAttribute("aria-label", "Where the center sits");
    for (const [val, text] of [["outside", "Outside categories"], ["inside", "Inside its category"]]) {
      const opt = ctx.el("option", "", text);
      opt.value = val;
      if ((formDraft.focusInCategory ? "inside" : "outside") === val) opt.selected = true;
      centerSelect.append(opt);
    }
    centerSelect.addEventListener("change", () => {
      formDraft.focusInCategory = centerSelect.value === "inside";
    });
    optGrid.append(makeField("Center sits", centerSelect));

    const unmatchedSelect = ctx.el("select", "compass-facets-field-unmatched");
    unmatchedSelect.setAttribute("aria-label", "Unmatched neighbors");
    for (const [val, text] of [["hide-empty", "Hide Unassigned when empty"], ["always-show", "Always show Unassigned"]]) {
      const opt = ctx.el("option", "", text);
      opt.value = val;
      if ((formDraft.hideEmptyStatus ? "hide-empty" : "always-show") === val) opt.selected = true;
      unmatchedSelect.append(opt);
    }
    unmatchedSelect.addEventListener("change", () => {
      formDraft.hideEmptyStatus = unmatchedSelect.value === "hide-empty";
    });
    optGrid.append(makeField("Unmatched neighbors", unmatchedSelect));

    formWrap.append(optGrid);

    const edgesLabel = ctx.el("label", "compass-facets-check");
    const edgesBox = ctx.el("input", "compass-facets-field-edges");
    edgesBox.type = "checkbox";
    edgesBox.checked = formDraft.edges !== false;
    edgesBox.addEventListener("change", () => {
      formDraft.edges = edgesBox.checked;
    });
    edgesLabel.append(edgesBox, ctx.el("span", "", "Show lines from center to categories"));
    formWrap.append(edgesLabel);
  }

  function refreshEditorList(selectedId = null) {
    if (!listEl) return;
    listEl.replaceChildren();
    const list = allPresets(readCustomList());
    const activeId = selectedId ?? findPreset(list, viewSelection().preset).id;

    for (const item of list) {
      const row = ctx.el(
        "div",
        `compass-facets-preset-row${item.id === activeId ? " is-selected" : ""}`,
      );
      row.dataset.presetId = item.id;

      const info = ctx.el("div", "compass-facets-preset-info");
      const titleBtn = ctx.button("compass-facets-preset-select", item.name, `Use ${item.name}`);
      titleBtn.addEventListener("click", () => {
        ctx.guard(async () => {
          await selectPreset(item.id);
          refreshEditorList(item.id);
        })();
      });
      const badge = ctx.el("span", "compass-facets-preset-badge", item.builtin ? "Built-in" : "Custom");
      info.append(titleBtn, badge);

      const actions = ctx.el("div", "compass-facets-preset-actions");
      if (!item.builtin) {
        const editBtn = ctx.button("compass-facets-action-edit", "Edit", `Edit ${item.name}`);
        editBtn.addEventListener("click", () => {
          closePasteView();
          setEditorPreset(stripBuiltin(item), { keepMode: true });
        });
        actions.append(editBtn);
      }

      const dupBtn = ctx.button("compass-facets-action-duplicate", "Duplicate", `Duplicate ${item.name}`);
      dupBtn.addEventListener("click", () => {
        closePasteView();
        const copy = uniqueCopyPreset(item, list);
        setEditorPreset(copy, { keepMode: true });
      });
      actions.append(dupBtn);

      if (!item.builtin) {
        const delBtn = ctx.button("compass-facets-action-delete", "Delete", `Delete ${item.name}`);
        delBtn.addEventListener("click", () => {
          ctx.guard(async () => {
            const rawList = readCustomList();
            const nextList = rawList.filter((entry) => {
              const checked = validatePreset(entry);
              const entryId = checked.ok ? checked.preset.id : entry?.id;
              return entryId !== item.id;
            });
            await ctx?.saveSetting?.(SETTING_IDS.facetsPresets, nextList);
            const wasSelected = viewSelection().preset === item.id;
            if (wasSelected) {
              await selectPreset(BUILTIN_PRESETS[0].id);
            } else {
              ctx?.render?.();
            }
            const updatedAll = allPresets(nextList);
            const fallbackActive = findPreset(updatedAll, wasSelected ? BUILTIN_PRESETS[0].id : viewSelection().preset);
            setEditorPreset(
              fallbackActive.builtin ? uniqueCopyPreset(fallbackActive, updatedAll) : stripBuiltin(fallbackActive),
              { keepMode: true },
            );
            refreshEditorList(fallbackActive.id);
          })();
        });
        actions.append(delBtn);
      }

      row.append(info, actions);
      listEl.append(row);
    }
  }

  async function handleSavePreset() {
    let checked;
    if (editorMode === "json") {
      if (!jsonArea) return;
      const rawText = jsonArea.value.trim();
      if (!rawText) {
        renderErrors(["Paste or write a preset JSON object before saving."]);
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        renderErrors(["Invalid JSON. Check quotes, commas, and brackets."]);
        return;
      }
      checked = validatePreset(parsed);
    } else {
      checked = formToPreset(formDraft);
    }

    if (!checked.ok) {
      renderErrors(checked.errors);
      return;
    }

    renderErrors([]);
    const saved = checked.preset;
    sessionSizesByPreset.delete(saved.id);
    const existingValid = [];
    for (const item of readCustomList()) {
      const res = validatePreset(item);
      if (res.ok) existingValid.push(res.preset);
    }
    const idx = existingValid.findIndex((item) => item.id === saved.id);
    if (idx >= 0) existingValid[idx] = saved;
    else existingValid.push(saved);

    await ctx?.saveSetting?.(SETTING_IDS.facetsPresets, existingValid);
    await selectPreset(saved.id);
    setEditorPreset(stripBuiltin(saved), { keepMode: true });
    refreshEditorList(saved.id);
    ctx?.setStatus?.(`Saved preset "${saved.name}".`);
  }

  function graphContextForPrompt() {
    const wordsFeature = ctx?.features?.get?.("words");
    const words = typeof wordsFeature?.knownWords === "function" ? wordsFeature.knownWords() : [];
    const types = typeof wordsFeature?.knownTypes === "function" ? wordsFeature.knownTypes() : [];
    return { words, types };
  }

  function validCustomPresets() {
    const out = [];
    for (const item of readCustomList()) {
      const res = validatePreset(item);
      if (res.ok) out.push(res.preset);
    }
    return out;
  }

  function closePasteView() {
    pasteState = null;
    if (pasteWrapEl) {
      pasteWrapEl.hidden = true;
      pasteWrapEl.replaceChildren();
    }
    if (editorWrapEl) editorWrapEl.hidden = false;
  }

  async function commitPastedPresets(mode = "keep-both") {
    if (!pasteState?.parsed?.ok) return;
    let nextList = validCustomPresets();
    const builtinIds = BUILTIN_PRESETS.map((item) => item.id);
    let lastSaved = null;
    const savedNames = [];
    for (const entry of pasteState.parsed.items) {
      if (!entry.item) continue;
      const customClash = detectNameClash(entry.item, nextList);
      const effectiveMode = mode === "replace" && customClash ? "replace" : "keep-both";
      const res = resolveNameClash(entry.item, nextList, effectiveMode, builtinIds);
      nextList = res.list;
      lastSaved = res.saved;
      savedNames.push(res.saved.name);
    }
    if (!lastSaved) return;
    await ctx?.saveSetting?.(SETTING_IDS.facetsPresets, nextList);
    await selectPreset(lastSaved.id);
    closePasteView();
    setEditorPreset(stripBuiltin(lastSaved), { keepMode: false });
    refreshEditorList(lastSaved.id);
    const label = savedNames.length === 1
      ? `${mode === "replace" ? "Replaced" : "Added"} preset "${savedNames[0]}".`
      : `Added ${savedNames.length} presets.`;
    ctx?.setStatus?.(label);
  }

  function renderPasteView() {
    if (!pasteWrapEl || !editorWrapEl) return;
    pasteWrapEl.replaceChildren();
    if (!pasteState) {
      pasteWrapEl.hidden = true;
      editorWrapEl.hidden = false;
      return;
    }
    editorWrapEl.hidden = true;
    pasteWrapEl.hidden = false;

    const state = pasteState;
    pasteWrapEl.append(ctx.el("div", "compass-facets-section-label", "Paste preset"));

    const previewBox = ctx.el("div", "compass-facets-paste-preview");
    const actionsBox = ctx.el("div", "compass-facets-editor-actions compass-panel-actions");

    function updatePreviewAndActions() {
      previewBox.replaceChildren();
      actionsBox.replaceChildren();

      const customList = validCustomPresets();
      const parsed = state.parsed;
      if (!parsed) {
        previewBox.append(ctx.el("p", "compass-facets-paste-hint", "Paste preset JSON above to preview it before adding."));
      } else if (!parsed.items.length) {
        const errs = ctx.el("ul", "compass-facets-errors");
        for (const msg of parsed.errors) errs.append(ctx.el("li", "compass-facets-error", msg));
        previewBox.append(errs);
      } else {
        for (const entry of parsed.items) {
          const card = ctx.el("div", `compass-facets-preview-card${entry.ok ? "" : " is-invalid"}`);
          card.append(ctx.el("div", "compass-facets-preview-name", entry.name));
          const matchLine = ctx.el("div", "compass-facets-preview-line", `Matches: ${entry.matches}`);
          matchLine.dataset.preview = "matches";
          const doesLine = ctx.el("div", "compass-facets-preview-line", `Does: ${entry.does}`);
          doesLine.dataset.preview = "does";
          card.append(matchLine, doesLine);

          if (entry.ok && entry.item) {
            const customClash = detectNameClash(entry.item, customList);
            const builtinClash = !customClash ? detectNameClash(entry.item, BUILTIN_PRESETS) : null;
            if (customClash) {
              card.append(ctx.el("div", "compass-facets-preview-clash", `A preset named "${customClash.name}" already exists.`));
            } else if (builtinClash) {
              card.append(ctx.el("div", "compass-facets-preview-clash", `A built-in preset named "${builtinClash.name}" already exists.`));
            }
          }
          if (!entry.ok && entry.errors.length) {
            const errs = ctx.el("ul", "compass-facets-errors");
            for (const msg of entry.errors) errs.append(ctx.el("li", "compass-facets-error", msg));
            card.append(errs);
          }
          previewBox.append(card);
        }
      }

      const cancelBtn = ctx.button("compass-facets-paste-cancel", "Cancel");
      cancelBtn.addEventListener("click", () => closePasteView());
      actionsBox.append(cancelBtn);

      const allValid = Boolean(parsed?.ok && parsed.items.length > 0);
      const hasCustomClash = allValid && parsed.items.some((entry) => entry.item && detectNameClash(entry.item, customList));
      const hasBuiltinClash = allValid && parsed.items.some((entry) => entry.item && detectNameClash(entry.item, BUILTIN_PRESETS));

      if (hasCustomClash) {
        const replaceBtn = ctx.button("compass-facets-paste-replace", "Replace");
        replaceBtn.addEventListener("click", ctx.guard(() => commitPastedPresets("replace")));
        const keepBtn = ctx.button("compass-facets-paste-keep-both compass-btn-primary", "Keep both");
        keepBtn.addEventListener("click", ctx.guard(() => commitPastedPresets("keep-both")));
        actionsBox.append(replaceBtn, keepBtn);
      } else if (hasBuiltinClash) {
        const keepBtn = ctx.button("compass-facets-paste-keep-both compass-btn-primary", "Keep both");
        keepBtn.addEventListener("click", ctx.guard(() => commitPastedPresets("keep-both")));
        actionsBox.append(keepBtn);
      } else {
        const addBtn = ctx.button("compass-facets-paste-add compass-btn-primary", "Add");
        addBtn.disabled = !allValid;
        addBtn.addEventListener("click", ctx.guard(() => commitPastedPresets("keep-both")));
        actionsBox.append(addBtn);
      }
    }

    if (state.showInput) {
      if (state.clipboardRefused) {
        pasteWrapEl.append(ctx.el("p", "compass-facets-paste-note", "Clipboard access was blocked. Paste the JSON below."));
      }
      const area = ctx.el("textarea", "compass-facets-json compass-facets-paste-input");
      area.rows = 6;
      area.spellcheck = false;
      area.placeholder = "Paste preset JSON here…";
      area.setAttribute("aria-label", "Paste preset JSON");
      area.value = state.text;
      area.addEventListener("input", () => {
        state.text = area.value;
        state.parsed = state.text.trim() ? parsePastedPresets(state.text) : null;
        updatePreviewAndActions();
      });
      pasteWrapEl.append(area);
    }

    pasteWrapEl.append(previewBox, actionsBox);
    updatePreviewAndActions();
    if (state.showInput) {
      pasteWrapEl.querySelector(".compass-facets-paste-input")?.focus?.({ preventScroll: true });
    }
  }

  function closePresetEditor({ restoreFocus = true } = {}) {
    if (!editorOpen || !backdrop) return;
    closePasteView();
    editorOpen = false;
    catReorderDrag = null;
    backdrop.hidden = true;
    renderErrors([]);
    if (!restoreFocus) return;
    const target = currentGearBtn?.isConnected ? currentGearBtn : returnFocusEl;
    if (target && typeof target.focus === "function") {
      target.focus({ preventScroll: true });
    }
  }

  function ensureDialog() {
    if (backdrop || !hasDom) return;
    backdrop = ctx.el("div", "compass-facets-backdrop");
    backdrop.hidden = true;
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", "Facets presets");

    dialogEl = ctx.el("div", "compass-facets-dialog compass-panel");

    const head = ctx.el("div", "compass-facets-dialog-head");
    const title = ctx.el("h2", "compass-facets-dialog-title compass-panel-title", "Facets presets");
    const closeBtn = ctx.button("compass-facets-dialog-close", "×", "Close preset editor");
    head.append(title, closeBtn);

    const body = ctx.el("div", "compass-facets-dialog-body");

    const sidebar = ctx.el("div", "compass-facets-dialog-sidebar");
    const sidebarHead = ctx.el("div", "compass-facets-sidebar-head");
    sidebarHead.append(ctx.el("div", "compass-facets-section-label", "Presets"));
    const newPresetBtn = ctx.button("compass-facets-new", "New", "Create new preset");
    sidebarHead.append(newPresetBtn);
    const sidebarPromptRow = ctx.el("div", "compass-facets-prompt-actions");
    const copyPromptBtn = ctx.button("compass-facets-copy-prompt", "Copy prompt", "Copy an AI prompt for a Facets preset");
    const pastePromptBtn = ctx.button("compass-facets-paste", "Paste", "Paste preset JSON from clipboard");
    sidebarPromptRow.append(copyPromptBtn, pastePromptBtn);
    listEl = ctx.el("div", "compass-facets-preset-list");
    sidebar.append(sidebarHead, sidebarPromptRow, listEl);

    const editorPane = ctx.el("div", "compass-facets-dialog-editor");
    editorWrapEl = ctx.el("div", "compass-facets-editor-wrap");
    const editorHead = ctx.el("div", "compass-facets-editor-head");
    modeTitleEl = ctx.el("div", "compass-facets-section-label", "Preset details");
    modeToggleBtn = ctx.button("compass-facets-mode-toggle", "Edit as JSON");
    editorHead.append(modeTitleEl, modeToggleBtn);

    formWrap = ctx.el("div", "compass-facets-form");
    jsonWrap = ctx.el("div", "compass-facets-json-wrap");
    jsonWrap.hidden = true;
    jsonArea = ctx.el("textarea", "compass-facets-json");
    jsonArea.rows = 14;
    jsonArea.spellcheck = false;
    jsonArea.setAttribute("aria-label", "Preset JSON");
    jsonWrap.append(jsonArea);

    errorsEl = ctx.el("ul", "compass-facets-errors");
    errorsEl.hidden = true;

    const actionRow = ctx.el("div", "compass-facets-editor-actions compass-panel-actions");
    const copyBtn = ctx.button("compass-facets-copy", "Copy JSON");
    const importBtn = ctx.button("compass-facets-import", "Import");
    const cancelBtn = ctx.button("compass-facets-cancel", "Cancel");
    const saveBtn = ctx.button("compass-facets-save compass-btn-primary", "Save");
    actionRow.append(copyBtn, importBtn, cancelBtn, saveBtn);

    editorWrapEl.append(editorHead, formWrap, jsonWrap, errorsEl, actionRow);
    pasteWrapEl = ctx.el("div", "compass-facets-paste-panel");
    pasteWrapEl.hidden = true;
    editorPane.append(editorWrapEl, pasteWrapEl);
    body.append(sidebar, editorPane);
    dialogEl.append(head, body);
    backdrop.append(dialogEl);

    if (ctx.lifecycle?.node) ctx.lifecycle.node(backdrop, ctx.dom.root);
    else ctx.dom.root.append(backdrop);

    register(backdrop, "pointerdown", (event) => {
      event.stopPropagation();
    });
    register(backdrop, "click", (event) => {
      if (event.target === backdrop) closePresetEditor();
    });
    register(closeBtn, "click", () => closePresetEditor());
    register(cancelBtn, "click", () => closePresetEditor());
    register(modeToggleBtn, "click", () => toggleEditorMode());
    register(newPresetBtn, "click", () => {
      const list = allPresets(readCustomList());
      setEditorPreset(newBlankPreset(list), { keepMode: false });
      formWrap?.querySelector?.(".compass-facets-field-name")?.focus?.();
    });
    register(saveBtn, "click", ctx.guard(() => handleSavePreset()));
    register(copyPromptBtn, "click", ctx.guard(async () => {
      const prompt = buildFacetPresetPrompt(graphContextForPrompt());
      const ok = await copyText(prompt);
      ctx?.setStatus?.(ok ? "Copied preset prompt." : "Could not copy preset prompt.");
    }));
    register(pastePromptBtn, "click", ctx.guard(async () => {
      const clip = await readClipboardText();
      const text = clip.ok ? clip.text : "";
      const trimmed = text.trim();
      pasteState = {
        text,
        clipboardRefused: !clip.ok,
        showInput: !clip.ok || !trimmed,
        parsed: trimmed ? parsePastedPresets(text) : null,
      };
      renderPasteView();
    }));
    register(copyBtn, "click", ctx.guard(async () => {
      const text = editorMode === "json" ? jsonArea.value : currentDraftAsJsonText();
      const ok = await copyText(text);
      ctx?.setStatus?.(ok ? "Copied preset JSON." : "Could not copy JSON.");
    }));
    register(importBtn, "click", ctx.guard(async () => {
      let clip = "";
      if (typeof globalThis.navigator?.clipboard?.readText === "function") {
        try {
          clip = (await globalThis.navigator.clipboard.readText()) ?? "";
        } catch {
          clip = "";
        }
      }
      if (editorMode !== "json") {
        editorMode = "json";
        syncEditorModeUi();
      }
      if (clip.trim() && clip.trim() !== jsonArea.value.trim()) {
        jsonArea.value = clip;
        loadedJsonSnapshot = "";
        renderErrors([]);
        jsonArea.focus();
        ctx?.setStatus?.("Imported JSON from clipboard. Review and press Save.");
      } else if (jsonArea.value.trim() && jsonArea.value !== loadedJsonSnapshot) {
        await handleSavePreset();
      } else {
        jsonArea.value = "";
        loadedJsonSnapshot = "";
        jsonArea.placeholder = "Paste preset JSON here, then press Save.";
        renderErrors([]);
        jsonArea.focus();
      }
    }));

    // Category row pointer drag-to-reorder
    register(globalThis, "pointermove", (event) => {
      if (!catReorderDrag) return;
      const rows = [...catReorderDrag.listEl.querySelectorAll(".compass-facets-cat-row")];
      let targetIdx = catReorderDrag.overIndex;
      for (const rowEl of rows) {
        const rect = rowEl.getBoundingClientRect();
        if (event.clientY >= rect.top && event.clientY <= rect.bottom) {
          targetIdx = Number(rowEl.dataset.index);
          break;
        }
      }
      catReorderDrag.overIndex = targetIdx;
      for (const rowEl of rows) {
        const idx = Number(rowEl.dataset.index);
        rowEl.classList.toggle("is-drop-above", idx === targetIdx && targetIdx < catReorderDrag.fromIndex);
        rowEl.classList.toggle("is-drop-below", idx === targetIdx && targetIdx > catReorderDrag.fromIndex);
      }
    });
    const finishCatReorder = () => {
      if (!catReorderDrag) return;
      const { fromIndex, overIndex } = catReorderDrag;
      catReorderDrag = null;
      if (Number.isInteger(overIndex) && overIndex !== fromIndex) {
        moveCategoryRow(fromIndex, overIndex);
      } else {
        renderForm();
      }
    };
    register(globalThis, "pointerup", finishCatReorder);
    register(globalThis, "pointercancel", finishCatReorder);

    register(backdrop, "keydown", (event) => {
      if (!editorOpen) return;
      if (event.key === "Escape") return;
      if (event.key === "Tab") {
        const focusable = [...dialogEl.querySelectorAll(FOCUSABLE_SELECTOR)]
          .filter((item) => !item.hidden && item.offsetParent !== null);
        if (focusable.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          const active = globalThis.document?.activeElement;
          if (event.shiftKey) {
            if (active === first || !dialogEl.contains(active)) {
              event.preventDefault();
              last.focus();
            }
          } else if (active === last || !dialogEl.contains(active)) {
            event.preventDefault();
            first.focus();
          }
        }
        event.stopPropagation();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
        event.stopPropagation();
        return;
      }
      const isField = event.target?.matches?.("input, textarea, select");
      if (!isField && event.key !== "Enter" && event.key !== " ") {
        event.stopPropagation();
      }
    });
  }

  function openPresetEditor() {
    ensureDialog();
    if (!backdrop) return;
    closePasteView();
    returnFocusEl = globalThis.document?.activeElement ?? null;
    const list = allPresets(readCustomList());
    const active = findPreset(list, viewSelection().preset);
    setEditorPreset(active.builtin ? uniqueCopyPreset(active, list) : stripBuiltin(active), { keepMode: false });
    refreshEditorList(active.id);
    backdrop.hidden = false;
    editorOpen = true;
    formWrap?.querySelector?.(".compass-facets-field-name")?.focus?.({ preventScroll: true });
  }

  // ---- rendering ----

  function presets() {
    return allPresets(readCustomList()).map(({ id, name, builtin }) => ({ id, name, builtin }));
  }

  function classified() {
    if (viewSelection().view !== "facets") return null;
    return lastClassified;
  }

  function clearView() {
    lastClassified = null;
    lastPreset = null;
    lastRenderContext = null;
    currentGearBtn = null;
    openFilterRegion = null;
    categoryFilters.clear();
    cancelActivePointerOps();
    closeConfirmDialog();
    if (layer) layer.replaceChildren();
  }

  function buildCenterCard(hood, box, factMap = null) {
    const element = ctx.el("div", "compass-node compass-node-center");
    element.dataset.uid = hood.center.uid;
    element.dataset.key = `center:${hood.center.uid}`;
    element.dataset.zone = "center";
    element.dataset.style = "center";
    element.dataset.kind = hood.center.kind;
    element.tabIndex = 0;
    element.setAttribute("role", "button");
    element.setAttribute("aria-label", `Center: ${hood.center.title}`);
    element.title = hood.center.title;
    element.style?.setProperty?.("--compass-head-h", `${box.h}px`);

    const info = typeof ctx.typeInfo === "function" ? ctx.typeInfo(hood.center, factMap) : { icon: "document", hue: null, type: "" };
    const typeLabel = typeof ctx.centerTypeName === "function"
      ? ctx.centerTypeName(hood.center, info)
      : (info.type || (hood.center.kind === "block" ? "Block" : "Page"));
    const head = ctx.el("div", "compass-center-head");
    const chip = ctx.el("span", "compass-type-chip");
    ctx.applyHue?.(chip, info.hue);
    if (typeof ctx.iconSpan === "function") chip.append(ctx.iconSpan(info.icon, "compass-type-icon"));
    chip.append(ctx.el("span", "compass-type-name", typeLabel));
    const title = fillLabel(ctx.el("span", "compass-node-title"), hood.center.title, hood.center.parts);
    head.append(chip, title);
    element.append(head);

    if (typeof ctx.iconButton === "function") {
      const actions = ctx.el("div", "compass-center-actions");
      const peekBtn = ctx.iconButton("compass-center-btn compass-center-peek", "document-open", "Peek");
      const peekFeature = ctx.features?.get?.("peek");
      peekBtn.hidden = !peekFeature || (typeof peekFeature.canPeek === "function" && !peekFeature.canPeek(hood.center));
      peekBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        ctx.features?.get?.("peek")?.open?.(hood.center);
      });
      const outlineBtn = ctx.iconButton("compass-center-btn compass-center-outline", "list", "Toggle outline");
      outlineBtn.setAttribute("aria-pressed", ctx.state?.settings?.outline ? "true" : "false");
      outlineBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void ctx.toggleOutline?.();
      });
      actions.append(peekBtn, outlineBtn);
      element.append(actions);
    }

    placeBox(element, box);
    return element;
  }

  function buildHeader(preset, contentBounds) {
    const header = ctx.el("div", "compass-facets-header");
    const row = ctx.el("div", "compass-facets-header-row");
    const title = ctx.el("span", "compass-facets-title", preset.name);

    const helpBtn = ctx.button("compass-facets-help-toggle", "?", "Toggle preset help");
    helpBtn.setAttribute("aria-pressed", helpOpen ? "true" : "false");
    helpBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      helpOpen = !helpOpen;
      ctx?.render?.();
    });

    if (canWrite) {
      const gearBtn = ctx.button("compass-facets-gear", "", "Edit presets");
      gearBtn.append(createGearIcon(ctx.svg));
      gearBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openPresetEditor();
      });
      currentGearBtn = gearBtn;
      row.append(title, helpBtn, gearBtn);
    } else {
      currentGearBtn = null;
      row.append(title, helpBtn);
    }
    header.append(row);

    const helpText = preset.help || "Custom facets preset.";
    if (helpOpen) {
      header.append(ctx.el("p", "compass-facets-help", helpText));
    }

    header.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });

    const reserveH = helpOpen ? 76 : 44;
    const headerX = contentBounds.minX;
    const headerY = contentBounds.minY - reserveH;
    header.style.transform = `translate(${headerX}px, ${headerY}px)`;

    return {
      element: header,
      bounds: {
        minX: Math.min(contentBounds.minX, headerX),
        minY: headerY,
        maxX: Math.max(contentBounds.maxX, headerX + 280),
        maxY: contentBounds.maxY,
      },
    };
  }

  function populateStackCards(listContainer, reg, renderInfo) {
    listContainer.replaceChildren();
    const { nodeByUid, hiddenByLenses, factsMap, showLabels, result, catLabelById, writable } = renderInfo;
    const query = categoryFilters.get(reg.id) ?? "";
    const rawUids = reg.allUids ?? reg.uids ?? [];
    const filteredUids = filterNodesByKeyword(rawUids, nodeByUid, query);
    if (!filteredUids.length) {
      listContainer.append(ctx.el("div", "compass-stack-empty", "No matching cards."));
      return filteredUids.length;
    }
    for (const uid of filteredUids) {
      const node = nodeByUid.get(uid);
      if (!node) continue;
      const cardEl = buildCardElement(ctx, node, reg.id, `${reg.id}:${uid}`, {
        hiddenByLenses,
        factsMap,
        showLabels,
        result,
        catLabelById,
        writable,
      });
      listContainer.append(cardEl);
    }
    return filteredUids.length;
  }

  function renderView({ hood, settings }) {
    const state = viewSelection(settings);
    if (state.view !== "facets") {
      clearView();
      return null;
    }
    if (!hood || !layer) return null;

    const list = allPresets(readCustomList(settings));
    const preset = findPreset(list, state.preset);
    lastPreset = preset;
    const neighbors = (hood.nodes ?? []).filter((node) => node && node.kind !== "group");

    layer.replaceChildren();

    const headH = headerHeight(hood.center?.title ?? "", false);

    if (neighbors.length === 0) {
      lastClassified = classify(preset, []);
      lastNeighborFacts = [];
      lastNodeByUid = new Map();
      const centerBox = { x: 0, y: 0, w: 240, h: headH };
      const emptyEl = ctx.el("p", "compass-facets-empty", "Nothing is connected here yet.");
      emptyEl.style.transform = `translate(-160px, ${centerBox.h / 2 + 28}px)`;
      const rawBounds = { minX: -160, minY: -centerBox.h / 2, maxX: 160, maxY: centerBox.h / 2 + 64 };
      const header = buildHeader(preset, rawBounds);
      layer.append(header.element, buildCenterCard(hood, centerBox), emptyEl);
      return {
        view: "facets",
        geometry: {
          center: centerBox,
          items: [],
          rows: [],
          chips: [],
          more: false,
          bounds: header.bounds,
          nodes: [],
        },
      };
    }

    const queryNodes = hood.center?.uid ? [hood.center, ...neighbors] : neighbors;
    const factsMap = ctx.facts(queryNodes);
    lastFactsMap = factsMap;
    const neighborFacts = neighbors.map((node) => factsMap.get(node.uid)).filter(Boolean);
    lastNeighborFacts = neighborFacts;
    const result = classify(preset, neighborFacts);
    lastClassified = result;

    const nodeByUid = new Map(neighbors.map((node) => [node.uid, node]));
    lastNodeByUid = nodeByUid;

    let focusCategory = null;
    if (preset.focusInCategory && hood.center?.uid) {
      const centerFact = factsMap.get(hood.center.uid);
      focusCategory = centerCategory(preset, centerFact, result.categories);
    }

    const filteredRegions = new Set();
    for (const [regId, query] of categoryFilters) {
      if (query.trim()) filteredRegions.add(regId);
    }
    if (openFilterRegion) filteredRegions.add(openFilterRegion);

    const classifiedForLayout = {
      ...result,
      categories: result.categories.map((cat) => {
        const query = categoryFilters.get(cat.id) ?? "";
        const filtered = query.trim() ? filterNodesByKeyword(cat.uids, nodeByUid, query) : cat.uids;
        return { ...cat, uids: filtered, totalCount: cat.uids.length, allUids: cat.uids };
      }),
      unassigned: categoryFilters.get("unassigned")?.trim()
        ? filterNodesByKeyword(result.unassigned, nodeByUid, categoryFilters.get("unassigned"))
        : result.unassigned,
      conflicting: categoryFilters.get("conflicting")?.trim()
        ? filterNodesByKeyword(result.conflicting, nodeByUid, categoryFilters.get("conflicting"))
        : result.conflicting,
    };

    const expandedRegions = expandedSetFor(hood.center?.uid, preset.id);
    const activeSizes = effectiveSizesFor(preset);
    const geo = layoutFacets(classifiedForLayout, {
      focusCategory,
      expandedRegions,
      center: { w: 240, h: headH },
      sizes: activeSizes,
      scrollOverflow: preset.layout !== "concentric",
      filteredRegions,
    });

    if (geo.fallback === "circular" && !warnedFallbacks.has(preset.id)) {
      warnedFallbacks.add(preset.id);
      ctx?.setStatus?.("Quadrants needs four categories. Showing a circle instead.");
    }

    const isConcentric = preset.layout === "concentric" && !geo.fallback;
    const writable = canWrite && isWritableFacetPreset(preset);
    const catLabelById = new Map(result.categories.map((cat) => [cat.id, cat.label]));
    const totalCountById = new Map([
      ...result.categories.map((cat) => [cat.id, cat.uids.length]),
      ["unassigned", result.unassigned.length],
      ["conflicting", result.conflicting.length],
    ]);
    const allUidsById = new Map([
      ...result.categories.map((cat) => [cat.id, cat.uids]),
      ["unassigned", result.unassigned],
      ["conflicting", result.conflicting],
    ]);
    const hiddenByLenses = ctx?.features?.get?.("lenses")?.hiddenFor?.(neighbors);
    const showLabels = settings?.labels !== false;
    const renderInfo = { nodeByUid, hiddenByLenses, factsMap, showLabels, result, catLabelById, writable };
    lastRenderContext = renderInfo;

    const orderedRegions = isConcentric
      ? [
        ...[...geo.regions.filter((reg) => reg.status === null)].reverse(),
        ...geo.regions.filter((reg) => reg.status !== null),
      ]
      : geo.regions;

    const drawnNodes = [];
    const seenDrawn = new Set();
    const recordDrawn = (node) => {
      if (!node || seenDrawn.has(node.uid)) return;
      seenDrawn.add(node.uid);
      drawnNodes.push(node);
    };

    let focusFilterInput = null;
    const regionContainer = ctx.el("div", "compass-facets-regions");
    for (const reg of orderedRegions) {
      const regAllUids = allUidsById.get(reg.id) ?? reg.uids ?? [];
      const regTotal = totalCountById.get(reg.id) ?? reg.totalCount ?? reg.count;
      const activeQuery = categoryFilters.get(reg.id) ?? "";
      const isStack = !isConcentric && (reg.scrollable || Boolean(activeQuery.trim()) || openFilterRegion === reg.id);

      const classes = ["compass-facet-region"];
      if (reg.status) classes.push("compass-facet-region-status");
      if (isConcentric && !reg.status) classes.push("compass-facet-region-ring");
      if (isStack) classes.push("compass-stack");
      const regEl = ctx.el("div", classes.join(" "));
      regEl.dataset.paint = "region";
      regEl.dataset.region = reg.id;
      if (reg.status) regEl.dataset.status = reg.status;
      else regEl.style.setProperty("--compass-facet-color", facetColorCss(reg, preset));

      const labelEl = ctx.el("div", "compass-region-label");
      const nameSpan = ctx.el("span", "compass-region-name", reg.label);

      if (isStack) {
        const stackHead = ctx.el("div", "compass-stack-head");
        const stackList = ctx.el("div", "compass-stack-list");
        stackList.style.setProperty("--compass-stack-cols", String(reg.cols || 1));

        const formatStackSummary = (matchedCount) => {
          const shownCount = activeQuery.trim() ? matchedCount : Math.min(reg.fitCount || matchedCount, regTotal);
          return `${shownCount} of ${regTotal}`;
        };

        if (openFilterRegion === reg.id) {
          const filterInput = ctx.el("input", "compass-stack-filter");
          filterInput.type = "search";
          filterInput.value = activeQuery;
          filterInput.placeholder = "Filter…";
          filterInput.setAttribute("aria-label", `Filter ${reg.label}`);
          filterInput.addEventListener("pointerdown", (event) => event.stopPropagation());
          filterInput.addEventListener("input", () => {
            categoryFilters.set(reg.id, filterInput.value);
            const matchedCount = populateStackCards(
              stackList,
              { ...reg, allUids: regAllUids },
              renderInfo,
            );
            stackHead.dataset.summary = `${matchedCount} of ${regTotal}`;
          });
          filterInput.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              categoryFilters.delete(reg.id);
              openFilterRegion = null;
              ctx?.render?.();
            }
          });
          filterInput.addEventListener("blur", () => {
            if (!filterInput.value.trim() && openFilterRegion === reg.id) {
              categoryFilters.delete(reg.id);
              openFilterRegion = null;
              ctx?.render?.();
            }
          });
          stackHead.append(filterInput);
          focusFilterInput = filterInput;
        } else {
          const headBtn = ctx.button(
            "compass-stack-head-btn",
            formatStackSummary(reg.count),
            `Filter ${reg.label}`,
          );
          headBtn.addEventListener("pointerdown", (event) => event.stopPropagation());
          headBtn.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            openFilterRegion = reg.id;
            ctx?.render?.();
          });
          stackHead.append(headBtn);
        }

        labelEl.append(nameSpan, stackHead);
        regEl.append(labelEl);

        populateStackCards(stackList, { ...reg, allUids: regAllUids }, renderInfo);
        for (const uid of reg.uids ?? []) recordDrawn(nodeByUid.get(uid));
        regEl.append(stackList);
      } else {
        const countSpan = ctx.el("span", "compass-region-count", String(reg.count));
        labelEl.append(nameSpan, " ", countSpan);
        regEl.append(labelEl);
      }

      // Border resize handles on non-status box regions (Section 3)
      if (canWrite && !isConcentric && !reg.status) {
        for (const edge of ["e", "s", "se"]) {
          const handle = ctx.el("div", `compass-facet-resize compass-facet-resize-${edge}`);
          handle.dataset.region = reg.id;
          handle.dataset.edge = edge;
          handle.title = "Drag to resize · Double-click to reset";
          regEl.append(handle);
        }
      }

      placeBox(regEl, reg);
      regionContainer.append(regEl);
    }
    layer.append(regionContainer);

    const regionCurves = preset.edges !== false ? facetEdges(geo) : [];
    const flowArrows = preset.flow?.ordered ? facetFlowArrows(geo, preset) : [];
    if (regionCurves.length > 0 || flowArrows.length > 0) {
      const edgeSvg = ctx.svg("svg", "compass-edges compass-facets-edges");
      edgeSvg.setAttribute("width", "1");
      edgeSvg.setAttribute("height", "1");
      for (const edge of regionCurves) {
        const group = ctx.svg("g", "compass-facet-edge");
        group.dataset.region = edge.regionId;
        const line = ctx.svg("path", "compass-edge-line");
        line.setAttribute("d", edge.d);
        group.append(line);
        edgeSvg.append(group);
      }
      for (const arrow of flowArrows) {
        const group = ctx.svg("g", "compass-facet-flow");
        group.dataset.from = arrow.fromId;
        group.dataset.to = arrow.toId;
        const line = ctx.svg("path", "compass-facet-flow-line");
        line.setAttribute("d", arrow.d);
        const head = ctx.svg("path", "compass-facet-flow-head");
        head.setAttribute("d", arrow.arrowD);
        group.append(line, head);
        if (arrow.caption) {
          const text = ctx.svg("text", "compass-facet-flow-caption");
          text.setAttribute("x", String(arrow.midX));
          text.setAttribute("y", String(arrow.midY - 6));
          text.textContent = arrow.caption;
          group.append(text);
        }
        edgeSvg.append(group);
      }
      layer.append(edgeSvg);
    }

    layer.append(buildCenterCard(hood, geo.center, factsMap));

    for (const item of geo.items) {
      const node = nodeByUid.get(item.uid);
      if (!node) continue;
      recordDrawn(node);
      const cardEl = buildCardElement(ctx, node, item.zone, item.key, {
        hiddenByLenses,
        factsMap,
        showLabels,
        result,
        catLabelById,
        writable,
      });
      placeBox(cardEl, item);
      layer.append(cardEl);
    }

    for (const slot of geo.more) {
      const moreBtn = ctx.button("compass-facet-more", `+${slot.count} more`, `Show ${slot.count} more`);
      moreBtn.dataset.region = slot.regionId;
      moreBtn.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
      });
      moreBtn.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const set = expandedSetFor(hood.center?.uid, preset.id);
        if (set) set.add(slot.regionId);
        ctx?.render?.();
        ctx?.fit?.(true);
      });
      placeBox(moreBtn, slot);
      layer.append(moreBtn);
    }

    const header = buildHeader(preset, geo.bounds);
    layer.prepend(header.element);

    if (focusFilterInput && typeof focusFilterInput.focus === "function") {
      focusFilterInput.focus({ preventScroll: true });
      const end = focusFilterInput.value.length;
      if (typeof focusFilterInput.setSelectionRange === "function") {
        try { focusFilterInput.setSelectionRange(end, end); } catch { /* ignore */ }
      }
    }

    return {
      view: "facets",
      geometry: {
        center: geo.center,
        items: geo.items,
        rows: [],
        chips: [],
        more: false,
        bounds: header.bounds,
        nodes: drawnNodes,
      },
    };
  }

  function onStageClick(event) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return true;
    }
    if (event?.target?.closest?.(".compass-stack-head, .compass-stack-filter, .compass-facet-resize, .compass-facets-toast, .compass-facets-confirm")) {
      return true;
    }
    return false;
  }

  function onWheel(event) {
    const list = event?.target?.closest?.(".compass-stack-list");
    if (!list) return false;
    if (list.scrollHeight > list.clientHeight + 1) {
      return true;
    }
    return false;
  }

  function commands() {
    const list = allPresets(readCustomList());
    return [
      ...(canWrite ? [{
        id: "facets-edit",
        title: "Facets: edit presets",
        hint: "",
        run: () => openPresetEditor(),
      }] : []),
      ...list.map((preset) => ({
        id: `facets-preset-${preset.id}`,
        title: `Facets: ${preset.name}`,
        hint: "",
        run: () => selectPreset(preset.id),
      })),
    ];
  }

  function stageMenu() {
    const state = viewSelection();
    if (state.view !== "facets") return [];
    const list = allPresets(readCustomList());
    const active = findPreset(list, state.preset);
    return [
      ...list.map((preset) => {
        const base = `Facets preset: ${preset.name}`;
        return {
          title: preset.id === active.id ? `✓ ${base}` : base,
          run: () => selectPreset(preset.id),
        };
      }),
      ...(canWrite ? [{
        title: "Edit presets…",
        run: () => openPresetEditor(),
      }] : []),
    ];
  }

  function onEscape() {
    if (pendingConfirm && confirmBackdrop && !confirmBackdrop.hidden) {
      closeConfirmDialog();
      return true;
    }
    if (openFilterRegion) {
      categoryFilters.delete(openFilterRegion);
      openFilterRegion = null;
      ctx?.render?.();
      return true;
    }
    if (activeDrag || activeResize) {
      cancelActivePointerOps();
      return true;
    }
    if (!editorOpen) return false;
    closePresetEditor({ restoreFocus: true });
    return true;
  }

  function onNavigate(info) {
    if (info?.changed) {
      openFilterRegion = null;
      categoryFilters.clear();
      closeConfirmDialog();
      cancelActivePointerOps();
    }
  }

  function onClose() {
    closePresetEditor({ restoreFocus: false });
    closeConfirmDialog();
    hideToast();
    helpOpen = false;
    clearView();
  }

  function onSettings(settings) {
    if (editorOpen) {
      const list = allPresets(readCustomList(settings));
      const active = findPreset(list, viewSelection(settings).preset);
      refreshEditorList(active.id);
    }
  }

  return {
    name: "facets",
    presets,
    classified,
    ...(canWrite ? { openPresetEditor } : {}),
    renderView,
    clearView,
    onStageClick,
    onWheel,
    commands,
    stageMenu,
    onEscape,
    onNavigate,
    onClose,
    onSettings,
  };
}

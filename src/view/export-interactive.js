// 5-step Interactive Map (HTML) export panel.

import { typeOf } from "../model/facts.js";
import { formatCount } from "../model/count.js";
import {
  MAX_PACK_PAGES,
  assembleHtml,
  buildPack,
  canExportWizard,
  createExportWizardState,
  exportFilename,
  extractGraphFromSnapshots,
  isBtAttribute,
  reduceExportWizard,
  reviewSummary,
  selectedExportCount,
  visibleReviewCandidates,
} from "../model/export-pack.js";
import { ZONES, buildNeighborhood } from "../model/neighborhood.js";
import { saveBlob } from "./clipboard.js";
import { loadViewerAssets } from "./viewer-assets.js";

const STEP_LABELS = Object.freeze([
  [1, "1. Scope"],
  [2, "2. What goes in"],
  [3, "3. Review"],
  [4, "4. Reader"],
  [5, "5. Save"],
]);

const ALL_ZONES_EXPANDED = new Set(ZONES);
const YIELD_BATCH = 12;
const ATTR_BATCH = 100;

function yieldTurn() {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

function isMentionOnlyNode(node) {
  const ev = Array.isArray(node?.evidence) ? node.evidence : [];
  if (!ev.length) return false;
  return ev.every((item) => item?.kind === "mention");
}

export function openInteractiveExportDialog({
  ctx,
  backdrop,
  closeDialog,
  onSaved,
} = {}) {
  const { el, button, state: overlayState, host } = ctx;
  const center = overlayState.hood?.center;
  const startUid = center?.kind === "page"
    ? center.uid
    : (overlayState.snapshot?.center?.page?.uid || center?.uid || "");
  const startTitle = center?.kind === "page"
    ? (center.title || startUid)
    : (overlayState.snapshot?.center?.page?.title || center?.title || startUid || "Compass map");
  const currentView = ctx.features?.get?.("views")?.current?.()?.view || overlayState.settings?.view || "compass";
  const currentPins = Array.isArray(overlayState.settings?.pins) ? overlayState.settings.pins : [];

  let wiz = createExportWizardState({
    startUid,
    startTitle,
    startView: currentView,
    pins: currentPins,
  });

  let collectedGraph = { pages: [], relations: [], excludedPages: [], attributes: [] };
  let availableTypes = [];
  let typesScanned = false;
  let collectController = null;
  let progressText = "";
  let saving = false;
  let lastSaved = null;

  const dialog = el("div", "compass-export-dialog compass-export-dialog-interactive compass-panel");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", "Export interactive map (HTML)");

  const head = el("div", "compass-export-head");
  head.append(el("h2", "compass-export-title compass-panel-title", "Export interactive map (HTML)"));
  const metaEl = el("span", "compass-export-meta", "");
  head.append(metaEl);

  const stepper = el("div", "compass-export-steps");
  stepper.setAttribute("role", "tablist");
  const stepButtons = new Map();
  for (const [num, label] of STEP_LABELS) {
    const btn = button("compass-export-step-btn", label);
    btn.dataset.step = String(num);
    btn.setAttribute("role", "tab");
    btn.addEventListener("click", () => {
      if (wiz.collecting) return;
      wiz = reduceExportWizard(wiz, { type: "set-step", step: num });
      renderDialog();
    });
    stepButtons.set(num, btn);
    stepper.append(btn);
  }

  const body = el("div", "compass-export-body");

  const actions = el("div", "compass-export-actions compass-panel-actions");
  const backBtn = button("compass-export-back", "Back");
  const nextBtn = button("compass-export-next", "Next");
  const exportBtn = button("compass-export-primary compass-btn-primary compass-export-save-html", "Export");
  const closeBtn = button("compass-export-close", "Close");

  const navLeft = el("div", "compass-export-actions-left");
  navLeft.append(backBtn, nextBtn);
  const navRight = el("div", "compass-export-actions-right");
  navRight.append(exportBtn, closeBtn);
  actions.append(navLeft, navRight);

  dialog.append(head, stepper, body, actions);
  backdrop.append(dialog);

  function cancelCollection() {
    if (collectController) {
      collectController.abort();
      collectController = null;
    }
  }

  function exportModelSettings() {
    const base = overlayState.settings?.model ?? {};
    return { ...base, maxPerZone: MAX_PACK_PAGES };
  }

  async function scanAvailableTypes(signal) {
    const typeAttribute = overlayState.settings?.typeAttribute || "Type";
    const found = new Set();
    // Seed immediately from pages on the current map.
    const currentNodes = [
      ...(center ? [center] : []),
      ...(overlayState.hood?.nodes ?? []),
    ].filter((n) => n?.kind === "page" && n.uid);
    const seedUids = currentNodes.map((n) => n.uid);
    if (seedUids.length && typeof host?.pageAttributes === "function") {
      const attrs = host.pageAttributes(seedUids) ?? {};
      for (const uid of seedUids) {
        const t = typeOf(attrs[uid], typeAttribute);
        if (t) found.add(t);
      }
    }

    if (typeof host?.titles === "function" && typeof host?.pageAttributes === "function") {
      const all = host.titles() ?? [];
      for (let i = 0; i < all.length; i += ATTR_BATCH) {
        if (signal?.aborted) return;
        const batch = all.slice(i, i + ATTR_BATCH).map((row) => row.uid).filter(Boolean);
        const attrs = host.pageAttributes(batch) ?? {};
        for (const uid of batch) {
          const t = typeOf(attrs[uid], typeAttribute);
          if (t) found.add(t);
        }
        if (i + ATTR_BATCH < all.length) await yieldTurn();
      }
    }
    if (signal?.aborted) return;
    availableTypes = [...found].sort((a, b) => a.localeCompare(b));
    typesScanned = true;
    if (!wiz.chosenType && availableTypes.length > 0) {
      wiz = reduceExportWizard(wiz, { type: "set-chosen-type", value: availableTypes[0] });
    }
  }

  async function collectScope() {
    cancelCollection();
    const controller = new AbortController();
    collectController = controller;
    const { signal } = controller;

    wiz = { ...wiz, collecting: true, capped: false, reviewSeen: false, savedMessage: "", errorMessage: "" };
    progressText = "Collecting pages…";
    renderDialog();

    const modelSettings = exportModelSettings();
    const typeAttribute = overlayState.settings?.typeAttribute || "Type";
    const snapshots = new Map();
    const mentionOnlyUids = new Set();
    const nonMentionReached = new Set();
    let capped = false;

    const addSnap = (uid) => {
      if (!uid || snapshots.has(uid)) return snapshots.get(uid) ?? null;
      if (snapshots.size >= MAX_PACK_PAGES) {
        capped = true;
        return null;
      }
      const snap = host?.snapshot?.(uid, modelSettings);
      if (!snap || snap.missing) return null;
      snapshots.set(uid, snap);
      return snap;
    };

    try {
      if (wiz.scope === "map") {
        if (startUid) {
          nonMentionReached.add(startUid);
          addSnap(startUid);
        }
        const nodes = overlayState.hood?.nodes ?? [];
        const uids = [];
        for (const node of nodes) {
          if (node?.kind === "page" && node.uid) {
            uids.push({ uid: node.uid, mentionOnly: isMentionOnlyNode(node) });
          } else if (node?.kind === "group" && Array.isArray(node.members)) {
            for (const member of node.members) {
              if (member?.kind === "page" && member.uid) {
                uids.push({ uid: member.uid, mentionOnly: isMentionOnlyNode(member) });
              }
            }
          }
        }
        for (let i = 0; i < uids.length; i += 1) {
          if (signal.aborted) return;
          const entry = uids[i];
          if (snapshots.size >= MAX_PACK_PAGES) {
            capped = true;
            break;
          }
          addSnap(entry.uid);
          if (!entry.mentionOnly) nonMentionReached.add(entry.uid);
          else if (!nonMentionReached.has(entry.uid)) mentionOnlyUids.add(entry.uid);
          if ((i + 1) % YIELD_BATCH === 0) {
            progressText = `Collecting… ${formatCount(snapshots.size)} pages`;
            updateProgressUi();
            await yieldTurn();
          }
        }
      } else if (wiz.scope === "steps") {
        const maxDepth = wiz.steps;
        const depthByUid = new Map();
        const queue = [];
        if (startUid) {
          depthByUid.set(startUid, 0);
          nonMentionReached.add(startUid);
          queue.push(startUid);
        }
        let processed = 0;
        while (queue.length > 0) {
          if (signal.aborted) return;
          const uid = queue.shift();
          const depth = depthByUid.get(uid) ?? 0;
          const snap = addSnap(uid);
          if (!snap) {
            if (capped) break;
            continue;
          }
          processed += 1;
          if (depth < maxDepth) {
            const hood = buildNeighborhood(snap, modelSettings, { expanded: ALL_ZONES_EXPANDED });
            for (const node of hood.nodes) {
              if (node?.kind !== "page" || !node.uid) continue;
              const mentionOnly = isMentionOnlyNode(node);
              if (!mentionOnly) {
                nonMentionReached.add(node.uid);
                mentionOnlyUids.delete(node.uid);
              } else if (!nonMentionReached.has(node.uid)) {
                mentionOnlyUids.add(node.uid);
              }
              if (!depthByUid.has(node.uid)) {
                if (depthByUid.size >= MAX_PACK_PAGES) {
                  capped = true;
                  break;
                }
                depthByUid.set(node.uid, depth + 1);
                queue.push(node.uid);
              }
            }
          }
          if (processed % YIELD_BATCH === 0) {
            progressText = `Collecting… ${formatCount(snapshots.size)} pages`;
            updateProgressUi();
            await yieldTurn();
          }
        }
      } else if (wiz.scope === "type") {
        if (!typesScanned) {
          progressText = "Scanning page types…";
          updateProgressUi();
          await scanAvailableTypes(signal);
          if (signal.aborted) return;
        }
        const wanted = String(wiz.chosenType ?? "").trim().toLowerCase();
        if (startUid) {
          nonMentionReached.add(startUid);
          addSnap(startUid);
        }
        if (wanted && typeof host?.titles === "function" && typeof host?.pageAttributes === "function") {
          const all = host.titles() ?? [];
          for (let i = 0; i < all.length; i += ATTR_BATCH) {
            if (signal.aborted) return;
            const batch = all.slice(i, i + ATTR_BATCH).map((row) => row.uid).filter(Boolean);
            const attrs = host.pageAttributes(batch) ?? {};
            for (const uid of batch) {
              if (signal.aborted) return;
              const pageType = typeOf(attrs[uid], typeAttribute).trim().toLowerCase();
              if (pageType === wanted) {
                if (snapshots.size >= MAX_PACK_PAGES) {
                  capped = true;
                  break;
                }
                nonMentionReached.add(uid);
                addSnap(uid);
              }
            }
            if (capped) break;
            progressText = `Collecting… ${formatCount(snapshots.size)} pages`;
            updateProgressUi();
            await yieldTurn();
          }
        }
      }

      if (signal.aborted) return;

      // Batch-fetch page attributes for all collected pages using pull_many (no list-input queries).
      const collectedUids = [...snapshots.keys()];
      const attrsMap = new Map();
      if (typeof host?.pageAttributes === "function") {
        for (let i = 0; i < collectedUids.length; i += ATTR_BATCH) {
          if (signal.aborted) return;
          const batch = collectedUids.slice(i, i + ATTR_BATCH);
          const fetched = host.pageAttributes(batch) ?? {};
          for (const uid of batch) attrsMap.set(uid, fetched[uid] ?? {});
          if (i + ATTR_BATCH < collectedUids.length) await yieldTurn();
        }
      }
      if (signal.aborted) return;

      // Recompute final mentionOnly set (exclude any uid reached by a non-mention path).
      for (const uid of nonMentionReached) mentionOnlyUids.delete(uid);

      collectedGraph = extractGraphFromSnapshots({
        snapshots,
        pageAttributes: attrsMap,
        settings: overlayState.settings ?? {},
        mentionOnlyUids,
      });

      const candidates = collectedGraph.pages.map((p) => ({
        uid: p.uid,
        title: p.title,
        type: p.type || "",
        isDaily: Boolean(p.isDaily),
        mentionOnly: Boolean(p.mentionOnly),
      }));

      progressText = capped
        ? `Stopped at the ${MAX_PACK_PAGES.toLocaleString("en-US")}-page limit.`
        : `Collected ${formatCount(candidates.length)} ${candidates.length === 1 ? "page" : "pages"}.`;

      wiz = reduceExportWizard(wiz, {
        type: "set-candidates",
        candidates,
        attributes: collectedGraph.attributes,
        capped,
      });
      if (collectController === controller) collectController = null;
      renderDialog();
    } catch (error) {
      if (signal.aborted) return;
      console.error("[compass] export collect", error);
      if (collectController === controller) collectController = null;
      wiz = { ...wiz, collecting: false, errorMessage: "Could not collect pages for export." };
      progressText = "";
      renderDialog();
    }
  }

  function updateProgressUi() {
    const progEl = body.querySelector(".compass-export-progress-text");
    if (progEl) progEl.textContent = progressText;
  }

  async function doSave() {
    if (!canExportWizard(wiz) || saving) return;
    saving = true;
    wiz = { ...wiz, errorMessage: "", savedMessage: "" };
    renderDialog();

    try {
      const visible = visibleReviewCandidates(wiz);
      const visibleSet = new Set(visible.map((c) => c.uid));
      const includedUids = new Set();
      for (const uid of wiz.checkedUids) {
        if (visibleSet.has(uid)) includedUids.add(uid);
      }

      const pagesWithFlags = collectedGraph.pages.map((p) => ({
        ...p,
        included: includedUids.has(p.uid),
      }));

      const pinsToExport = [];
      const seenPins = new Set();
      for (const pin of currentPins) {
        if (pin?.uid && wiz.selectedPinUids.has(pin.uid) && includedUids.has(pin.uid) && !seenPins.has(pin.uid)) {
          seenPins.add(pin.uid);
          pinsToExport.push({ uid: pin.uid, title: pin.title });
        }
      }
      if (startUid && wiz.selectedPinUids.has(startUid) && includedUids.has(startUid) && !seenPins.has(startUid)) {
        pinsToExport.push({ uid: startUid, title: startTitle });
      }

      const pack = buildPack({
        pages: pagesWithFlags,
        relations: collectedGraph.relations,
        settings: overlayState.settings ?? {},
        options: {
          title: wiz.readerTitle,
          startUid: includedUids.has(startUid) ? startUid : undefined,
          startView: wiz.readerView,
          theme: wiz.readerTheme,
          includeText: wiz.includeText,
          includeDaily: true, // Review step already decided which daily pages are checked
          allowedAttributes: wiz.allowedAttributes,
          pins: pinsToExport,
          excludedPages: collectedGraph.excludedPages,
        },
      });

      const { viewerJs, viewerCss } = await loadViewerAssets();
      const html = assembleHtml({ pack, viewerJs, viewerCss });
      const filename = exportFilename(pack.reader.title);
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const ok = saveBlob(blob, filename);
      const count = pack.pages.length;
      const savedText = `Saved. The file holds ${formatCount(count)} ${count === 1 ? "page" : "pages"} and makes no network requests.`;

      lastSaved = { html, filename, pack };
      if (typeof onSaved === "function") onSaved(lastSaved);

      if (ok) {
        wiz = { ...wiz, step: 5, savedMessage: savedText, errorMessage: "" };
        ctx.setStatus?.(savedText);
      } else {
        wiz = { ...wiz, step: 5, errorMessage: "Could not download the file in this browser." };
      }
    } catch (error) {
      wiz = { ...wiz, errorMessage: error?.message || "Could not create the export file." };
    } finally {
      saving = false;
      renderDialog();
    }
  }

  function renderStep1() {
    const wrap = el("div", "compass-export-step-pane");
    wrap.dataset.stepPane = "1";

    const startRow = el("div", "compass-export-field");
    startRow.append(
      el("span", "compass-export-group-label", "Start page"),
      el("span", "compass-export-start-name", startTitle || "(none)"),
    );
    wrap.append(startRow);

    const scopeGroup = el("div", "compass-export-field");
    scopeGroup.append(el("span", "compass-export-group-label", "Pages to include"));
    const scopeSeg = el("div", "compass-export-seg");
    for (const [mode, label] of [
      ["map", "Pages on the current map"],
      ["steps", "Pages within N steps"],
      ["type", "Pages with a type"],
    ]) {
      const btn = button("compass-export-seg-btn", label);
      btn.dataset.scopeMode = mode;
      btn.setAttribute("aria-pressed", wiz.scope === mode ? "true" : "false");
      btn.addEventListener("click", () => {
        if (wiz.scope === mode) return;
        wiz = reduceExportWizard(wiz, { type: "set-scope", scope: mode });
        void collectScope();
      });
      scopeSeg.append(btn);
    }
    scopeGroup.append(scopeSeg);
    wrap.append(scopeGroup);

    if (wiz.scope === "steps") {
      const stepsRow = el("div", "compass-export-field");
      stepsRow.append(el("span", "compass-export-group-label", "Steps from start page"));
      const stepsSeg = el("div", "compass-export-seg");
      for (const n of [1, 2, 3]) {
        const btn = button("compass-export-seg-btn", n === 1 ? "1 step" : `${n} steps`);
        btn.dataset.steps = String(n);
        btn.setAttribute("aria-pressed", wiz.steps === n ? "true" : "false");
        btn.addEventListener("click", () => {
          if (wiz.steps === n) return;
          wiz = reduceExportWizard(wiz, { type: "set-steps", steps: n });
          void collectScope();
        });
        stepsSeg.append(btn);
      }
      stepsRow.append(stepsSeg);
      wrap.append(stepsRow);
    }

    if (wiz.scope === "type") {
      const typeRow = el("div", "compass-export-field");
      typeRow.append(el("span", "compass-export-group-label", overlayState.settings?.typeAttribute || "Type"));
      const select = el("select", "compass-export-select");
      select.dataset.exportField = "type";
      if (!availableTypes.length) {
        const opt = el("option", "", wiz.collecting ? "Scanning…" : "No types found");
        opt.value = "";
        select.append(opt);
      } else {
        for (const t of availableTypes) {
          const opt = el("option", "", t);
          opt.value = t;
          if (t === wiz.chosenType) opt.selected = true;
          select.append(opt);
        }
      }
      select.addEventListener("change", () => {
        wiz = reduceExportWizard(wiz, { type: "set-chosen-type", value: select.value });
        void collectScope();
      });
      typeRow.append(select);
      wrap.append(typeRow);
    }

    const statusRow = el("div", "compass-export-progress-row");
    const progText = el("span", "compass-export-progress-text", progressText);
    statusRow.append(progText);
    if (wiz.collecting) {
      const cancelBtn = button("compass-export-cancel-collect", "Cancel");
      cancelBtn.addEventListener("click", () => {
        cancelCollection();
        wiz = { ...wiz, collecting: false };
        progressText = "Collection cancelled.";
        renderDialog();
      });
      statusRow.append(cancelBtn);
    }
    wrap.append(statusRow);

    return wrap;
  }

  function renderStep2() {
    const wrap = el("div", "compass-export-step-pane");
    wrap.dataset.stepPane = "2";

    const alwaysRow = el("label", "compass-export-check compass-export-check-locked");
    const alwaysBox = el("input");
    alwaysBox.type = "checkbox";
    alwaysBox.checked = true;
    alwaysBox.disabled = true;
    alwaysRow.append(alwaysBox, el("span", "", "Titles and relations between exported pages (always included)"));
    wrap.append(alwaysRow);

    const textRow = el("label", "compass-export-check");
    const textBox = el("input");
    textBox.type = "checkbox";
    textBox.dataset.opt = "includeText";
    textBox.checked = wiz.includeText;
    textBox.addEventListener("change", () => {
      wiz = reduceExportWizard(wiz, { type: "set-include-text", value: textBox.checked });
      renderDialog();
    });
    textRow.append(textBox, el("span", "", "Page text (blocks and outlines; links to excluded pages become “(not included)”)"));
    wrap.append(textRow);

    const dailyRow = el("label", "compass-export-check");
    const dailyBox = el("input");
    dailyBox.type = "checkbox";
    dailyBox.dataset.opt = "includeDaily";
    dailyBox.checked = wiz.includeDaily;
    dailyBox.addEventListener("change", () => {
      wiz = reduceExportWizard(wiz, { type: "set-include-daily", value: dailyBox.checked });
      renderDialog();
    });
    dailyRow.append(dailyBox, el("span", "", "Daily pages"));
    wrap.append(dailyRow);

    const attrSec = el("div", "compass-export-attr-section");
    attrSec.append(el("span", "compass-export-group-label", "Attribute values (allow-list, empty by default)"));
    if (!wiz.discoveredAttributes.length) {
      attrSec.append(el("p", "compass-export-hint", "No attribute values found on these pages."));
    } else {
      const attrList = el("div", "compass-export-attr-list");
      const allowedLower = new Set(wiz.allowedAttributes.map((a) => a.toLowerCase()));
      for (const name of wiz.discoveredAttributes) {
        const row = el("label", "compass-export-attr-chip");
        const box = el("input");
        box.type = "checkbox";
        box.dataset.attr = name;
        box.checked = allowedLower.has(name.toLowerCase());
        box.addEventListener("change", () => {
          wiz = reduceExportWizard(wiz, { type: "toggle-attribute", name });
          renderDialog();
        });
        const labelText = isBtAttribute(name) ? `${name} (Better Tasks)` : name;
        row.append(box, el("span", "", labelText));
        attrList.append(row);
      }
      attrSec.append(attrList);
    }
    wrap.append(attrSec);

    return wrap;
  }

  function renderStep3() {
    const wrap = el("div", "compass-export-step-pane compass-export-review-pane");
    wrap.dataset.stepPane = "3";

    const summary = reviewSummary(wiz);

    const countsBar = el("div", "compass-export-review-counts");
    countsBar.append(
      el("span", "compass-export-review-total", `${formatCount(summary.totalSelected)} of ${formatCount(summary.totalVisible)} selected`),
    );
    for (const item of summary.typeCounts) {
      countsBar.append(el("span", "compass-export-type-pill", `${item.type}: ${formatCount(item.count)}`));
    }
    wrap.append(countsBar);

    const warnItems = [...summary.warnings];
    if (wiz.capped) {
      warnItems.unshift(`Stopped at the ${MAX_PACK_PAGES.toLocaleString("en-US")}-page limit.`);
    }
    if (warnItems.length) {
      const warnList = el("ul", "compass-export-warnings compass-export-review-warnings");
      for (const note of warnItems) {
        warnList.append(el("li", "compass-export-warning", note));
      }
      wrap.append(warnList);
    }

    const filterRow = el("div", "compass-export-review-controls");
    const filterInput = el("input", "compass-export-review-filter");
    filterInput.type = "search";
    filterInput.placeholder = "Filter pages…";
    filterInput.setAttribute("aria-label", "Filter pages to export");
    filterInput.value = wiz.filterText;

    const selectShownBtn = button("compass-export-review-all", "Select shown");
    const clearShownBtn = button("compass-export-review-none", "Deselect shown");
    filterRow.append(filterInput, selectShownBtn, clearShownBtn);
    wrap.append(filterRow);

    const listEl = el("div", "compass-export-review-list");
    const visible = visibleReviewCandidates(wiz);

    const filteredCandidates = () => {
      const q = wiz.filterText.trim().toLowerCase();
      if (!q) return visible;
      return visible.filter((item) => (
        item.title.toLowerCase().includes(q) || (item.type && item.type.toLowerCase().includes(q))
      ));
    };

    const paintList = () => {
      listEl.replaceChildren();
      const shown = filteredCandidates();
      if (!shown.length) {
        listEl.append(el("div", "compass-export-hint", "No pages match this filter."));
        return;
      }
      for (const item of shown) {
        const row = el("label", "compass-export-review-row");
        row.dataset.uid = item.uid;
        const box = el("input");
        box.type = "checkbox";
        box.dataset.uid = item.uid;
        box.checked = wiz.checkedUids.has(item.uid);
        box.addEventListener("change", () => {
          wiz = reduceExportWizard(wiz, { type: "toggle-page", uid: item.uid });
          renderDialog();
        });
        row.append(box, el("span", "compass-export-review-title", item.title));
        const tags = el("span", "compass-export-review-tags");
        if (item.uid === startUid) tags.append(el("span", "compass-export-tag", "Start"));
        if (item.type) tags.append(el("span", "compass-export-tag", item.type));
        if (item.isDaily) tags.append(el("span", "compass-export-tag compass-export-tag-warn", "Daily"));
        if (item.mentionOnly) tags.append(el("span", "compass-export-tag compass-export-tag-warn", "Mention only"));
        row.append(tags);
        listEl.append(row);
      }
    };

    filterInput.addEventListener("input", () => {
      wiz = reduceExportWizard(wiz, { type: "set-filter", value: filterInput.value });
      paintList();
    });
    selectShownBtn.addEventListener("click", () => {
      wiz = reduceExportWizard(wiz, {
        type: "set-pages-checked",
        uids: filteredCandidates().map((c) => c.uid),
        checked: true,
      });
      renderDialog();
    });
    clearShownBtn.addEventListener("click", () => {
      wiz = reduceExportWizard(wiz, {
        type: "set-pages-checked",
        uids: filteredCandidates().map((c) => c.uid),
        checked: false,
      });
      renderDialog();
    });

    paintList();
    wrap.append(listEl);
    return wrap;
  }

  function renderStep4() {
    const wrap = el("div", "compass-export-step-pane");
    wrap.dataset.stepPane = "4";

    const titleField = el("label", "compass-export-field");
    titleField.append(el("span", "compass-export-group-label", "Title"));
    const titleInput = el("input", "compass-export-reader-title");
    titleInput.type = "text";
    titleInput.value = wiz.readerTitle;
    titleInput.addEventListener("input", () => {
      wiz = reduceExportWizard(wiz, { type: "set-reader-title", value: titleInput.value });
    });
    titleField.append(titleInput);
    wrap.append(titleField);

    const viewField = el("div", "compass-export-field");
    viewField.append(el("span", "compass-export-group-label", "Starting view"));
    const viewSeg = el("div", "compass-export-seg");
    for (const [val, label] of [["compass", "Compass"], ["mindmap", "Mind Map"], ["facets", "Facets"]]) {
      const btn = button("compass-export-seg-btn", label);
      btn.dataset.readerView = val;
      btn.setAttribute("aria-pressed", wiz.readerView === val ? "true" : "false");
      btn.addEventListener("click", () => {
        wiz = reduceExportWizard(wiz, { type: "set-reader-view", value: val });
        renderDialog();
      });
      viewSeg.append(btn);
    }
    viewField.append(viewSeg);
    wrap.append(viewField);

    const themeField = el("div", "compass-export-field");
    themeField.append(el("span", "compass-export-group-label", "Theme"));
    const themeSeg = el("div", "compass-export-seg");
    for (const [val, label] of [["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]]) {
      const btn = button("compass-export-seg-btn", label);
      btn.dataset.readerTheme = val;
      btn.setAttribute("aria-pressed", wiz.readerTheme === val ? "true" : "false");
      btn.addEventListener("click", () => {
        wiz = reduceExportWizard(wiz, { type: "set-reader-theme", value: val });
        renderDialog();
      });
      themeSeg.append(btn);
    }
    themeField.append(themeSeg);
    wrap.append(themeField);

    const pinsField = el("div", "compass-export-field");
    pinsField.append(el("span", "compass-export-group-label", "Pins to include"));
    const visible = visibleReviewCandidates(wiz);
    const includedSet = new Set(visible.filter((c) => wiz.checkedUids.has(c.uid)).map((c) => c.uid));
    const pinOptions = [];
    const seen = new Set();
    for (const pin of currentPins) {
      if (pin?.uid && includedSet.has(pin.uid) && !seen.has(pin.uid)) {
        seen.add(pin.uid);
        pinOptions.push({ uid: pin.uid, title: pin.title || pin.uid });
      }
    }
    if (startUid && includedSet.has(startUid) && !seen.has(startUid)) {
      pinOptions.push({ uid: startUid, title: startTitle });
    }
    if (!pinOptions.length) {
      pinsField.append(el("p", "compass-export-hint", "No exported pages available to pin."));
    } else {
      const pinList = el("div", "compass-export-attr-list compass-export-reader-pins");
      for (const pin of pinOptions) {
        const row = el("label", "compass-export-attr-chip");
        const box = el("input");
        box.type = "checkbox";
        box.dataset.pinUid = pin.uid;
        box.checked = wiz.selectedPinUids.has(pin.uid);
        box.addEventListener("change", () => {
          wiz = reduceExportWizard(wiz, { type: "toggle-pin", uid: pin.uid });
          renderDialog();
        });
        row.append(box, el("span", "", pin.title));
        pinList.append(row);
      }
      pinsField.append(pinList);
    }
    wrap.append(pinsField);

    return wrap;
  }

  function renderStep5() {
    const wrap = el("div", "compass-export-step-pane");
    wrap.dataset.stepPane = "5";

    const count = selectedExportCount(wiz);
    const filename = exportFilename(wiz.readerTitle);
    const list = el("ul", "compass-export-save-summary");
    list.append(
      el("li", "", `Pages: ${formatCount(count)}`),
      el("li", "", `File name: ${filename}`),
      el("li", "", `Starting view: ${wiz.readerView === "mindmap" ? "Mind Map" : wiz.readerView === "facets" ? "Facets" : "Compass"}`),
      el("li", "", `Theme: ${wiz.readerTheme === "auto" ? "Automatic" : wiz.readerTheme === "dark" ? "Dark" : "Light"}`),
      el("li", "", `Page text: ${wiz.includeText ? "Included (excluded links scrubbed)" : "Not included"}`),
      el("li", "", `Attribute values: ${wiz.allowedAttributes.length ? wiz.allowedAttributes.join(", ") : "None"}`),
    );
    wrap.append(list);

    if (!wiz.reviewSeen) {
      wrap.append(el("p", "compass-export-warning", "Open Review (step 3) before exporting."));
    }

    wrap.append(el("p", "compass-export-hint", "Nothing is uploaded. Compass saves one local HTML file that makes no network requests."));

    if (wiz.savedMessage) {
      const done = el("p", "compass-export-saved-msg", wiz.savedMessage);
      done.setAttribute("role", "status");
      wrap.append(done);
    }
    if (wiz.errorMessage) {
      const err = el("p", "compass-export-error-msg", wiz.errorMessage);
      err.setAttribute("role", "alert");
      wrap.append(err);
    }

    return wrap;
  }

  function renderDialog() {
    const count = selectedExportCount(wiz);
    metaEl.textContent = wiz.collecting
      ? "Collecting…"
      : `${formatCount(count)} ${count === 1 ? "page" : "pages"}`;

    for (const [num, btn] of stepButtons) {
      btn.setAttribute("aria-selected", num === wiz.step ? "true" : "false");
      btn.classList.toggle("compass-export-step-active", num === wiz.step);
      btn.disabled = wiz.collecting && num !== 1;
    }

    body.replaceChildren();
    if (wiz.step === 1) body.append(renderStep1());
    else if (wiz.step === 2) body.append(renderStep2());
    else if (wiz.step === 3) body.append(renderStep3());
    else if (wiz.step === 4) body.append(renderStep4());
    else body.append(renderStep5());

    backBtn.disabled = wiz.step <= 1 || wiz.collecting;
    nextBtn.disabled = wiz.step >= 5 || wiz.collecting;
    nextBtn.hidden = wiz.step >= 5;
    exportBtn.disabled = saving || !canExportWizard(wiz);
    exportBtn.textContent = saving ? "Saving…" : (wiz.step === 5 ? "Save HTML" : "Export");
  }

  backBtn.addEventListener("click", () => {
    if (wiz.step <= 1 || wiz.collecting) return;
    wiz = reduceExportWizard(wiz, { type: "set-step", step: wiz.step - 1 });
    renderDialog();
  });

  nextBtn.addEventListener("click", () => {
    if (wiz.step >= 5 || wiz.collecting) return;
    wiz = reduceExportWizard(wiz, { type: "set-step", step: wiz.step + 1 });
    renderDialog();
  });

  exportBtn.addEventListener("click", ctx.guard(() => doSave()));
  closeBtn.addEventListener("click", () => {
    cancelCollection();
    closeDialog();
  });

  renderDialog();
  void collectScope();

  return {
    cancel: cancelCollection,
    getState: () => wiz,
    getLastSaved: () => lastSaved,
  };
}

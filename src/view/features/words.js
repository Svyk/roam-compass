import { isReadOnlyAttribute } from "../../model/neighborhood.js";
import {
  DESCRIPTION_MAX,
  ROLE_SIDES,
  SIDE_LABELS,
  SIDES,
  WORD_COLORS,
  assignSide,
  cleanWordName,
  mergeUsage,
  readWords,
  setColor,
  setDescription,
  setLabel,
  setPartner,
} from "../../model/words.js";
import { SETTING_IDS, readCompassSettings } from "../../settings.js";

const FILTER_OPTIONS = Object.freeze([
  ["all", "All"],
  ["unassigned", "Unassigned"],
  ["assigned", "Assigned"],
]);

const WORD_SETTING_IDS = Object.freeze([
  SETTING_IDS.north,
  SETTING_IDS.south,
  SETTING_IDS.west,
  SETTING_IDS.east,
  SETTING_IDS.previous,
  SETTING_IDS.next,
  SETTING_IDS.hidden,
  SETTING_IDS.words,
]);

function keyOf(name) {
  return String(name ?? "").trim().toLowerCase();
}

function formatTime24(date) {
  const d = date instanceof Date ? date : new Date();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function statusMessageForAssign(word, side) {
  if (side === "none") return `${word} is no longer a relation`;
  if (side === "hidden") return `${word} is now Hidden`;
  return `${word} now sits with ${SIDE_LABELS[side] ?? side}`;
}

function detailsSummary(word) {
  const parts = [];
  if (word.partner) parts.push(`Paired: ${word.partner}`);
  if (word.label) parts.push(`Label: ${word.label}`);
  if (word.description) parts.push(word.description);
  if (word.color) parts.push(`Color: ${word.color}`);
  return parts.join(" · ");
}

function readRawWordSettings(ctx) {
  const api = ctx?.extensionAPI?.settings;
  if (typeof api?.get === "function") {
    const out = {};
    for (const id of WORD_SETTING_IDS) {
      const value = api.get(id);
      if (value != null) out[id] = value;
    }
    if (Object.keys(out).length > 0) return out;
  }
  if (ctx?.state?.settings) return ctx.state.settings;
  if (api) {
    try {
      return readCompassSettings(ctx.extensionAPI);
    } catch {
      return {};
    }
  }
  return {};
}

export function createWords(ctx) {
  if (!ctx?.dom?.root || ctx?.host?.can?.write === false) {
    const describeReadOnly = (name) => {
      const key = keyOf(name);
      if (!key || !ctx) return null;
      const found = readWords(readRawWordSettings(ctx)).find((item) => keyOf(item.name) === key);
      if (!found) return null;
      return {
        name: found.name,
        side: found.side,
        partner: found.partner,
        label: found.label,
        description: found.description,
        color: found.color,
        relation: found.relation,
      };
    };
    return {
      name: "words",
      open() {},
      close() {},
      isOpen: () => false,
      describe: describeReadOnly,
      commands: () => [],
    };
  }

  let panelOpen = false;
  let filterMode = "all";
  let searchQuery = "";
  let cachedUsage = null;
  let scannedAt = null;
  let scanning = false;
  let scanController = null;
  let savingCount = 0;
  let highlightedWord = null;
  let expandedWordKey = null;
  let extraWords = [];
  let activeTab = "words";
  let addOpen = false;

  let assignOpen = false;
  let assignUid = null;
  let assignWords = [];

  // ---- Main Relation words panel ----
  const panel = ctx.el("div", "compass-words-panel compass-panel");
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Relation words");

  const head = ctx.el("div", "compass-words-head");
  const titleWrap = ctx.el("div", "compass-words-head-left");
  const titleEl = ctx.el("h2", "compass-words-title compass-panel-title", "Relation words");
  const scanStatusEl = ctx.el("span", "compass-words-scan-status", "Not scanned");
  scanStatusEl.setAttribute("aria-live", "polite");
  titleWrap.append(titleEl, scanStatusEl);

  const headActions = ctx.el("div", "compass-words-head-actions compass-panel-actions");
  const scanBtn = ctx.button("compass-words-scan compass-btn-primary", "Scan graph", "Scan graph for attribute usage");
  const cancelScanBtn = ctx.button("compass-words-scan-cancel", "Cancel", "Cancel scan");
  cancelScanBtn.hidden = true;
  const addToggleBtn = ctx.button("compass-words-add-btn", "Add word", "Add a relation word");
  const closeBtn = ctx.button("compass-words-close", "×", "Close relation words");
  headActions.append(scanBtn, cancelScanBtn, addToggleBtn, closeBtn);
  head.append(titleWrap, headActions);

  const controls = ctx.el("div", "compass-words-controls");
  const searchInput = ctx.el("input", "compass-words-search");
  searchInput.type = "search";
  searchInput.autocomplete = "off";
  searchInput.placeholder = "Filter words (/)";
  searchInput.setAttribute("aria-label", "Search relation words");

  const filtersWrap = ctx.el("div", "compass-words-filters");
  filtersWrap.setAttribute("role", "group");
  filtersWrap.setAttribute("aria-label", "Filter by assignment");
  const filterBtns = new Map();
  for (const [mode, label] of FILTER_OPTIONS) {
    const btn = ctx.button("compass-words-filter", label);
    btn.dataset.filter = mode;
    btn.setAttribute("aria-pressed", mode === filterMode ? "true" : "false");
    filterBtns.set(mode, btn);
    filtersWrap.append(btn);
  }
  controls.append(searchInput, filtersWrap);

  // Inline Add word row (no second dialog)
  const addRow = ctx.el("div", "compass-words-add-row");
  addRow.hidden = true;
  const addInput = ctx.el("input", "compass-words-add-input");
  addInput.type = "text";
  addInput.autocomplete = "off";
  addInput.placeholder = "Word name";
  addInput.setAttribute("aria-label", "New word name");
  const addSideSelect = ctx.el("select", "compass-words-add-side");
  addSideSelect.setAttribute("aria-label", "Side for new word");
  for (const side of SIDES) {
    const opt = ctx.el("option", "", SIDE_LABELS[side]);
    opt.value = side;
    addSideSelect.append(opt);
  }
  addSideSelect.value = "friends";
  const addSubmitBtn = ctx.button("compass-words-add-submit compass-btn-primary", "Add", "Add word");
  const addCancelBtn = ctx.button("compass-words-add-cancel", "Cancel", "Cancel adding word");
  const addErrorEl = ctx.el("span", "compass-words-add-error");
  addErrorEl.hidden = true;
  addRow.append(addInput, addSideSelect, addSubmitBtn, addCancelBtn, addErrorEl);

  const tableWrap = ctx.el("div", "compass-words-table-wrap");
  const table = ctx.el("table", "compass-words-table");
  table.setAttribute("aria-label", "Relation words table");
  const thead = ctx.el("thead");
  const headRow = ctx.el("tr");
  for (const [cls, label] of [
    ["compass-words-col-word", "Word"],
    ["compass-words-col-uses", "Uses"],
    ["compass-words-col-side", "Side"],
  ]) {
    const th = ctx.el("th", cls, label);
    th.scope = "col";
    headRow.append(th);
  }
  thead.append(headRow);
  const tbody = ctx.el("tbody", "compass-words-tbody");
  table.append(thead, tbody);
  const emptyEl = ctx.el("p", "compass-words-empty", "No matching words.");
  emptyEl.hidden = true;
  tableWrap.append(table, emptyEl);

  panel.append(head, controls, addRow, tableWrap);
  ctx.lifecycle.node(panel, ctx.dom.root);

  // ---- Inline assign popover (from nodeMenu / Why is this here?) ----
  const assignPop = ctx.el("div", "compass-words-assign-pop compass-panel");
  assignPop.hidden = true;
  assignPop.setAttribute("role", "dialog");
  assignPop.setAttribute("aria-label", "Assign side");
  const assignHead = ctx.el("div", "compass-words-assign-head");
  const assignTitle = ctx.el("span", "compass-words-assign-title compass-panel-title", "Assign side");
  const assignCloseBtn = ctx.button("compass-words-assign-close", "×", "Close assign side");
  assignHead.append(assignTitle, assignCloseBtn);
  const assignBody = ctx.el("div", "compass-words-assign-body");
  assignPop.append(assignHead, assignBody);
  ctx.lifecycle.node(assignPop, ctx.dom.root);

  function allWordRecords() {
    const raw = readRawWordSettings(ctx);
    const base = readWords(raw);
    const merged = cachedUsage ? mergeUsage(base, cachedUsage) : base.map((item) => ({ ...item, uses: null }));
    if (!extraWords.length) return merged;
    const seen = new Set(merged.map((item) => keyOf(item.name)));
    const combined = [...merged];
    for (const name of extraWords) {
      const key = keyOf(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      combined.push({
        name,
        side: "unassigned",
        partner: "",
        label: "",
        description: "",
        color: "",
        relation: true,
        uses: cachedUsage ? 0 : null,
      });
    }
    return combined;
  }

  function filteredRecords() {
    const records = allWordRecords();
    const q = searchQuery.trim().toLowerCase();
    return records.filter((word) => {
      if (filterMode === "unassigned" && word.side !== "unassigned") return false;
      if (filterMode === "assigned" && word.side === "unassigned") return false;
      if (!q) return true;
      return word.name.toLowerCase().includes(q)
        || word.partner.toLowerCase().includes(q)
        || word.label.toLowerCase().includes(q)
        || word.description.toLowerCase().includes(q)
        || (SIDE_LABELS[word.side] ?? "").toLowerCase().includes(q);
    });
  }

  function updateScanControls() {
    scanBtn.disabled = scanning;
    scanBtn.hidden = scanning;
    cancelScanBtn.hidden = !scanning;
    if (scanning) {
      scanStatusEl.textContent = "Scanning…";
    } else if (cachedUsage && scannedAt) {
      const n = cachedUsage.length;
      scanStatusEl.textContent = `Scanned ${formatTime24(scannedAt)}, ${n} ${n === 1 ? "word" : "words"}`;
    } else {
      scanStatusEl.textContent = "Not scanned";
    }
  }

  async function persistPatch(patch) {
    const api = ctx.extensionAPI?.settings;
    savingCount += 1;
    try {
      for (const id of WORD_SETTING_IDS) {
        if (!Object.prototype.hasOwnProperty.call(patch, id)) continue;
        const current = typeof api?.get === "function" ? api.get(id) : undefined;
        if (current === patch[id]) continue;
        await ctx.saveSetting(id, patch[id]);
      }
    } finally {
      savingCount -= 1;
    }
    ctx.load?.();
  }

  async function assignWord(name, side, { announce = false, restoreFocusRowKey = null, restoreChipSide = null } = {}) {
    const raw = readRawWordSettings(ctx);
    const patch = assignSide(raw, name, side);
    await persistPatch(patch);
    extraWords = extraWords.filter((item) => keyOf(item) !== keyOf(name));
    if (announce) ctx.setStatus?.(statusMessageForAssign(name, side));
    if (panelOpen) {
      renderTable();
      if (restoreFocusRowKey) {
        const row = [...tbody.querySelectorAll("tr.compass-words-row")]
          .find((tr) => tr.dataset.wordKey === restoreFocusRowKey);
        const targetChip = restoreChipSide
          ? row?.querySelector(`.compass-words-chip[data-side="${restoreChipSide}"]`)
          : (row?.querySelector(".compass-words-chip-active") ?? row?.querySelector(".compass-words-chip"));
        targetChip?.focus?.({ preventScroll: true });
      }
    }
  }

  async function updatePartner(name, value) {
    const raw = readRawWordSettings(ctx);
    const patch = setPartner(raw, name, value);
    await persistPatch(patch);
    if (panelOpen) renderTable();
  }

  async function updateLabel(name, value) {
    const raw = readRawWordSettings(ctx);
    const patch = setLabel(raw, name, value);
    await persistPatch(patch);
    if (panelOpen) renderTable();
  }

  async function updateDescription(name, value) {
    const raw = readRawWordSettings(ctx);
    const patch = setDescription(raw, name, value);
    await persistPatch(patch);
    if (panelOpen) renderTable();
  }

  async function updateColor(name, color) {
    const raw = readRawWordSettings(ctx);
    const patch = setColor(raw, name, color);
    await persistPatch(patch);
    if (panelOpen) renderTable();
  }

  function toggleDetailRow(wordKey, { restoreToggleFocus = false } = {}) {
    expandedWordKey = expandedWordKey === wordKey ? null : wordKey;
    renderTable();
    if (restoreToggleFocus) {
      const row = [...tbody.querySelectorAll("tr.compass-words-row")]
        .find((tr) => tr.dataset.wordKey === wordKey);
      row?.querySelector(".compass-words-toggle")?.focus?.({ preventScroll: true });
    }
  }

  function buildDetailRow(word, wordKey) {
    const detailTr = ctx.el("tr", "compass-words-detail-row");
    detailTr.dataset.word = word.name;
    detailTr.dataset.wordKey = wordKey;

    const td = ctx.el("td", "compass-words-detail-cell");
    td.colSpan = 3;

    const detail = ctx.el("div", "compass-words-detail");
    const grid = ctx.el("div", "compass-words-detail-grid");

    // 1. Paired word
    const partnerField = ctx.el("label", "compass-words-field");
    partnerField.append(ctx.el("span", "compass-words-field-label", "Paired word"));
    const partnerInput = ctx.el("input", "compass-words-input compass-words-partner-input");
    partnerInput.type = "text";
    partnerInput.value = word.partner;
    partnerInput.placeholder = "Inverse word";
    partnerInput.disabled = !ROLE_SIDES.includes(word.side);
    partnerInput.setAttribute("aria-label", `Paired word for ${word.name}`);
    partnerInput.addEventListener("change", ctx.guard(() => updatePartner(word.name, partnerInput.value)));
    partnerInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        ctx.guard(() => updatePartner(word.name, partnerInput.value))();
      }
    });
    partnerField.append(partnerInput);

    // 2. Label
    const labelField = ctx.el("label", "compass-words-field");
    labelField.append(ctx.el("span", "compass-words-field-label", "Label"));
    const labelInput = ctx.el("input", "compass-words-input compass-words-label-input");
    labelInput.type = "text";
    labelInput.value = word.label;
    labelInput.placeholder = "Display name";
    labelInput.setAttribute("aria-label", `Label for ${word.name}`);
    labelInput.addEventListener("change", ctx.guard(() => updateLabel(word.name, labelInput.value)));
    labelInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        ctx.guard(() => updateLabel(word.name, labelInput.value))();
      }
    });
    labelField.append(labelInput);

    // 3. Description
    const descField = ctx.el("label", "compass-words-field compass-words-field-desc");
    descField.append(ctx.el("span", "compass-words-field-label", "Description"));
    const descInput = ctx.el("input", "compass-words-input compass-words-desc-input");
    descInput.type = "text";
    descInput.maxLength = DESCRIPTION_MAX;
    descInput.value = word.description;
    descInput.placeholder = "Short description";
    descInput.setAttribute("aria-label", `Description for ${word.name}`);
    descInput.addEventListener("change", ctx.guard(() => updateDescription(word.name, descInput.value)));
    descInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        ctx.guard(() => updateDescription(word.name, descInput.value))();
      }
    });
    descField.append(descInput);

    // 4. Color (Default + 8 swatches)
    const colorField = ctx.el("div", "compass-words-field compass-words-field-color");
    colorField.append(ctx.el("span", "compass-words-field-label", "Color"));
    const swatches = ctx.el("div", "compass-words-color-swatches");
    swatches.setAttribute("role", "group");
    swatches.setAttribute("aria-label", `Color for ${word.name}`);

    const defaultBtn = ctx.button(
      `compass-words-color-default${word.color === "" ? " compass-words-color-active" : ""}`,
      "Default",
      `Default color for ${word.name}`,
    );
    defaultBtn.dataset.color = "";
    defaultBtn.setAttribute("aria-pressed", word.color === "" ? "true" : "false");
    defaultBtn.addEventListener("click", ctx.guard(() => updateColor(word.name, "")));
    swatches.append(defaultBtn);

    for (const hue of WORD_COLORS) {
      const swatch = ctx.button(
        `compass-words-swatch${word.color === hue ? " compass-words-swatch-active" : ""}`,
        "",
        `Set ${word.name} color to ${hue}`,
      );
      swatch.dataset.color = hue;
      swatch.title = hue;
      swatch.setAttribute("aria-pressed", word.color === hue ? "true" : "false");
      swatch.addEventListener("click", ctx.guard(() => updateColor(word.name, hue)));
      swatches.append(swatch);
    }
    colorField.append(swatches);

    grid.append(partnerField, labelField, descField, colorField);
    detail.append(grid);
    td.append(detail);
    detailTr.append(td);
    return detailTr;
  }

  function renderTable() {
    if (!panelOpen) return;
    for (const [mode, btn] of filterBtns.entries()) {
      btn.setAttribute("aria-pressed", mode === filterMode ? "true" : "false");
    }
    updateScanControls();

    const rows = filteredRecords();
    tbody.replaceChildren();
    emptyEl.hidden = rows.length > 0;
    table.hidden = rows.length === 0;

    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const word = rows[rowIndex];
      const wordKey = keyOf(word.name);
      const readOnly = isReadOnlyAttribute(word.name);
      const isExpanded = expandedWordKey === wordKey;
      const hasDetails = Boolean(word.partner || word.label || word.description || word.color);

      const tr = ctx.el("tr", "compass-words-row");
      tr.dataset.word = word.name;
      tr.dataset.wordKey = wordKey;
      tr.dataset.side = word.side;
      tr.dataset.rowIndex = String(rowIndex);
      if (readOnly) tr.dataset.readonly = "true";
      if (isExpanded) tr.classList.add("compass-words-row-expanded");
      if (highlightedWord && keyOf(highlightedWord) === wordKey) {
        tr.classList.add("compass-words-row-highlight");
      }

      tr.addEventListener("click", (event) => {
        if (event.target?.closest?.(".compass-words-chip")) return;
        toggleDetailRow(wordKey);
      });

      // 1. Word cell (chevron + name + optional read-only lock)
      const tdWord = ctx.el("td", "compass-words-col-word");
      const toggleBtn = ctx.button(
        "compass-words-toggle",
        "",
        `Details for ${word.name}`,
      );
      toggleBtn.setAttribute("aria-expanded", isExpanded ? "true" : "false");
      const chevronIcon = isExpanded ? "chevron-down" : "chevron-right";
      const chevron = typeof ctx.iconSpan === "function"
        ? ctx.iconSpan(chevronIcon, "compass-words-chevron")
        : ctx.el("span", `bp3-icon bp3-icon-${chevronIcon} compass-words-chevron`);
      chevron.setAttribute("aria-hidden", "true");
      const nameSpan = ctx.el("span", "compass-words-name", word.name);
      nameSpan.title = word.name;
      toggleBtn.append(chevron, nameSpan);

      if (readOnly) {
        const lock = ctx.el("span", "bp3-icon bp3-icon-lock compass-words-lock");
        lock.setAttribute("aria-label", "Read-only");
        lock.title = "Read-only attribute (displayed by Compass, never written)";
        toggleBtn.append(lock);
      }
      tdWord.append(toggleBtn);

      // 2. Uses cell
      const tdUses = ctx.el(
        "td",
        "compass-words-col-uses",
        cachedUsage == null ? "—" : String(word.uses ?? 0),
      );

      // 3. Side cell (single non-wrapping row of 8 chips + quiet detail mark at end of line)
      const tdSide = ctx.el("td", "compass-words-col-side");
      const sideWrap = ctx.el("div", "compass-words-side-wrap");
      const chips = ctx.el("div", "compass-words-chips");
      chips.setAttribute("role", "group");
      chips.setAttribute("aria-label", `Side for ${word.name}`);
      for (let chipIndex = 0; chipIndex < SIDES.length; chipIndex += 1) {
        const side = SIDES[chipIndex];
        const active = word.side === side;
        const chip = ctx.button(
          `compass-words-chip${active ? " compass-words-chip-active" : ""}`,
          SIDE_LABELS[side],
          `Assign ${word.name} to ${SIDE_LABELS[side]}`,
        );
        chip.dataset.side = side;
        chip.dataset.chipIndex = String(chipIndex);
        chip.setAttribute("aria-pressed", active ? "true" : "false");
        chip.addEventListener("click", ctx.guard((event) => {
          event.stopPropagation();
          return assignWord(word.name, side, {
            announce: true,
            restoreFocusRowKey: wordKey,
            restoreChipSide: side,
          });
        }));
        chips.append(chip);
      }

      const detailMark = ctx.el(
        "span",
        `compass-words-detail-mark${hasDetails ? "" : " compass-words-detail-mark-empty"}`,
      );
      if (hasDetails) {
        if (word.color) detailMark.dataset.color = word.color;
        const summary = detailsSummary(word);
        detailMark.title = summary;
        detailMark.setAttribute("aria-label", `Has details: ${summary}`);
      } else {
        detailMark.setAttribute("aria-hidden", "true");
      }

      sideWrap.append(chips, detailMark);
      tdSide.append(sideWrap);

      tr.append(tdWord, tdUses, tdSide);
      tbody.append(tr);

      if (isExpanded) {
        tbody.append(buildDetailRow(word, wordKey));
      }
    }
  }

  function closeAddRow({ restoreFocus = false } = {}) {
    addOpen = false;
    addRow.hidden = true;
    addInput.value = "";
    addErrorEl.hidden = true;
    addErrorEl.textContent = "";
    if (restoreFocus && panelOpen) addToggleBtn.focus?.({ preventScroll: true });
  }

  function openAddRow() {
    addOpen = true;
    addRow.hidden = false;
    addErrorEl.hidden = true;
    addErrorEl.textContent = "";
    addInput.focus?.({ preventScroll: true });
  }

  async function submitAddWord() {
    const name = cleanWordName(addInput.value);
    if (!name) {
      addErrorEl.textContent = "Enter a valid word name without ::, brackets, commas, or pipes.";
      addErrorEl.hidden = false;
      addInput.focus?.({ preventScroll: true });
      return;
    }
    const side = SIDES.includes(addSideSelect.value) ? addSideSelect.value : "friends";
    closeAddRow();
    if (filterMode === "unassigned") filterMode = "all";
    highlightedWord = name;
    await assignWord(name, side, { announce: true, restoreFocusRowKey: keyOf(name), restoreChipSide: side });
  }

  function cancelScan() {
    if (scanController) {
      scanController.abort();
      scanController = null;
    }
    scanning = false;
    updateScanControls();
  }

  async function startScan() {
    if (scanning) return;
    if (typeof ctx.host?.attributeUsage !== "function") return;
    scanning = true;
    const controller = typeof globalThis.AbortController === "function"
      ? new globalThis.AbortController()
      : {
          aborted: false,
          signal: {
            aborted: false,
            _listeners: [],
            addEventListener(type, fn) { if (type === "abort") this._listeners.push(fn); },
            removeEventListener(type, fn) { this._listeners = this._listeners.filter((item) => item !== fn); },
          },
          abort() {
            this.aborted = true;
            this.signal.aborted = true;
            for (const fn of this.signal._listeners.splice(0)) fn();
          },
        };
    scanController = controller;
    updateScanControls();
    try {
      const rows = await ctx.host.attributeUsage({ signal: controller.signal });
      if (scanController !== controller || controller.signal.aborted) return;
      cachedUsage = Array.isArray(rows) ? rows : [];
      scannedAt = new Date();
    } catch (error) {
      if (error?.name === "AbortError" || controller.signal.aborted) return;
      console.error("[compass] scan graph", error);
    } finally {
      if (scanController === controller) {
        scanController = null;
        scanning = false;
        updateScanControls();
        if (panelOpen) renderTable();
      }
    }
  }

  function open({ word, tab } = {}) {
    closeAssignPopover();
    ctx.hideFloating?.();
    activeTab = typeof tab === "string" && tab ? tab : "words";
    panel.dataset.tab = activeTab;
    panelOpen = true;
    panel.hidden = false;
    expandedWordKey = null;

    if (typeof word === "string" && word.trim()) {
      const target = word.trim();
      highlightedWord = target;
      filterMode = "all";
      searchQuery = "";
      searchInput.value = "";
      const known = allWordRecords().some((item) => keyOf(item.name) === keyOf(target));
      if (!known && !extraWords.some((item) => keyOf(item) === keyOf(target))) {
        extraWords = [...extraWords, target];
      }
    } else {
      highlightedWord = null;
    }

    renderTable();

    if (highlightedWord) {
      const targetRow = [...tbody.querySelectorAll("tr.compass-words-row")]
        .find((tr) => tr.dataset.wordKey === keyOf(highlightedWord));
      targetRow?.scrollIntoView?.({ block: "nearest" });
      const chip = targetRow?.querySelector(".compass-words-chip-active")
        ?? targetRow?.querySelector(".compass-words-chip");
      if (chip) chip.focus?.({ preventScroll: true });
      else searchInput.focus?.({ preventScroll: true });
    } else {
      tableWrap.scrollTop = 0;
      searchInput.focus?.({ preventScroll: true });
    }
  }

  function close() {
    if (!panelOpen && panel.hidden) return;
    panelOpen = false;
    panel.hidden = true;
    expandedWordKey = null;
    highlightedWord = null;
    closeAddRow();
  }

  const ZONE_TO_SIDE = Object.freeze({
    north: "parents",
    south: "children",
    west: "friends",
    east: "challengers",
  });

  async function addWord(name, side) {
    const clean = cleanWordName(name);
    if (!clean) return false;
    const mapped = ZONE_TO_SIDE[side] ?? side;
    if (!SIDES.includes(mapped)) return false;
    await assignWord(clean, mapped, { announce: false });
    return true;
  }

  function describe(name) {
    const key = keyOf(name);
    if (!key) return null;
    const found = allWordRecords().find((item) => keyOf(item.name) === key);
    if (!found) return null;
    return {
      name: found.name,
      side: found.side,
      partner: found.partner,
      label: found.label,
      description: found.description,
      color: found.color,
      relation: found.relation,
    };
  }

  // ---- Assign from the map ----
  function unassignedWordsOfNode(node) {
    if (!node || !Array.isArray(node.evidence)) return [];
    const knownAssigned = new Set(
      readWords(readRawWordSettings(ctx))
        .filter((word) => word.side !== "unassigned")
        .map((word) => keyOf(word.name)),
    );
    const out = [];
    const seen = new Set();
    for (const item of node.evidence) {
      if (item?.kind !== "typed" || item.explicit !== false || !item.attribute) continue;
      const key = keyOf(item.attribute);
      if (!key || seen.has(key) || knownAssigned.has(key)) continue;
      seen.add(key);
      out.push(item.attribute);
    }
    return out;
  }

  function closeAssignPopover() {
    assignOpen = false;
    assignUid = null;
    assignWords = [];
    assignPop.hidden = true;
    assignBody.replaceChildren();
  }

  function renderAssignPopover() {
    assignBody.replaceChildren();
    if (!assignWords.length) {
      closeAssignPopover();
      return;
    }
    for (const wordName of assignWords) {
      const row = ctx.el("div", "compass-words-assign-row");
      row.dataset.word = wordName;
      row.append(ctx.el("span", "compass-words-assign-word", `${wordName}::`));
      const chips = ctx.el("div", "compass-words-chips");
      chips.setAttribute("role", "group");
      chips.setAttribute("aria-label", `Side for ${wordName}`);
      for (let i = 0; i < SIDES.length; i += 1) {
        const side = SIDES[i];
        const chip = ctx.button(
          "compass-words-chip",
          SIDE_LABELS[side],
          `Assign ${wordName} to ${SIDE_LABELS[side]}`,
        );
        chip.dataset.side = side;
        chip.dataset.chipIndex = String(i);
        chip.addEventListener("click", ctx.guard(async () => {
          await assignWord(wordName, side, { announce: true });
          assignWords = assignWords.filter((item) => keyOf(item) !== keyOf(wordName));
          if (!assignWords.length) closeAssignPopover();
          else renderAssignPopover();
        }));
        chips.append(chip);
      }
      row.append(chips);
      assignBody.append(row);
    }
  }

  function openAssignPopover(uid, words) {
    const clean = (Array.isArray(words) ? words : []).filter((w) => typeof w === "string" && w.trim());
    if (!clean.length) return;
    close();
    ctx.hideFloating?.();
    assignOpen = true;
    assignUid = uid;
    assignWords = clean;
    renderAssignPopover();

    const nodeEl = uid ? ctx.state?.nodeEls?.get?.(uid) : null;
    const stageRect = ctx.dom.stage.getBoundingClientRect();
    let x = stageRect.left + stageRect.width / 2;
    let y = stageRect.top + 80;
    if (nodeEl && typeof nodeEl.getBoundingClientRect === "function") {
      const r = nodeEl.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        x = r.left;
        y = r.bottom;
      }
    }
    ctx.placeFloating(assignPop, x, y);
    assignPop.querySelector(".compass-words-chip")?.focus?.({ preventScroll: true });
  }

  // ---- Panel keyboard & pointer wiring ----
  function focusToggleAt(rowIndex) {
    const rows = [...tbody.querySelectorAll("tr.compass-words-row")];
    if (!rows.length) return;
    const clampedRow = Math.max(0, Math.min(rows.length - 1, rowIndex));
    const toggle = rows[clampedRow].querySelector(".compass-words-toggle");
    toggle?.focus?.({ preventScroll: true });
    rows[clampedRow].scrollIntoView?.({ block: "nearest" });
  }

  function focusChipAt(rowIndex, chipIndex) {
    const rows = [...tbody.querySelectorAll("tr.compass-words-row")];
    if (!rows.length) return;
    const clampedRow = Math.max(0, Math.min(rows.length - 1, rowIndex));
    const chips = [...rows[clampedRow].querySelectorAll(".compass-words-chip")];
    if (!chips.length) return;
    const clampedChip = Math.max(0, Math.min(chips.length - 1, chipIndex));
    chips[clampedChip].focus?.({ preventScroll: true });
    rows[clampedRow].scrollIntoView?.({ block: "nearest" });
  }

  ctx.lifecycle.event(panel, "keydown", (event) => {
    if (!panelOpen || panel.hidden) return;
    const target = event.target;
    const tag = target?.tagName;
    const isInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (addOpen) {
        closeAddRow({ restoreFocus: true });
      } else {
        close();
      }
      return;
    }

    if (event.key === "/" && !isInput && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      searchInput.focus?.({ preventScroll: true });
      searchInput.select?.();
      return;
    }

    if (target === searchInput && event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const firstRow = tbody.querySelector("tr.compass-words-row");
      const activeChip = firstRow?.querySelector(".compass-words-chip-active")
        ?? firstRow?.querySelector(".compass-words-chip");
      activeChip?.focus?.({ preventScroll: true });
      return;
    }

    if (isInput) return;

    const toggle = target?.closest?.(".compass-words-toggle");
    const chip = target?.closest?.(".compass-words-chip");
    const row = target?.closest?.("tr.compass-words-row");
    if (!row) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        focusChipAt(0, 0);
      }
      return;
    }

    const rowIndex = Number(row.dataset.rowIndex);
    const chipIndex = chip ? Number(chip.dataset.chipIndex) : 0;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (toggle) focusToggleAt(rowIndex + 1);
      else focusChipAt(rowIndex + 1, chipIndex);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (rowIndex <= 0) searchInput.focus?.({ preventScroll: true });
      else if (toggle) focusToggleAt(rowIndex - 1);
      else focusChipAt(rowIndex - 1, chipIndex);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      if (toggle) focusChipAt(rowIndex, 0);
      else if (chip) focusChipAt(rowIndex, chipIndex + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      if (chip && chipIndex === 0) focusToggleAt(rowIndex);
      else if (chip) focusChipAt(rowIndex, chipIndex - 1);
    } else if (event.key === "Enter" || event.key === " ") {
      if (toggle) {
        event.preventDefault();
        event.stopPropagation();
        toggleDetailRow(row.dataset.wordKey, { restoreToggleFocus: true });
      } else if (chip) {
        event.preventDefault();
        event.stopPropagation();
        const wordName = row.dataset.word;
        const side = chip.dataset.side;
        if (wordName && side) {
          ctx.guard(() => assignWord(wordName, side, {
            announce: true,
            restoreFocusRowKey: row.dataset.wordKey,
            restoreChipSide: side,
          }))();
        }
      }
    }
  });

  ctx.lifecycle.event(assignPop, "keydown", (event) => {
    if (!assignOpen || assignPop.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAssignPopover();
      return;
    }
    const chip = event.target?.closest?.(".compass-words-chip");
    const row = event.target?.closest?.(".compass-words-assign-row");
    if (!chip || !row) return;
    const rows = [...assignBody.querySelectorAll(".compass-words-assign-row")];
    const rowIndex = rows.indexOf(row);
    const chips = [...row.querySelectorAll(".compass-words-chip")];
    const chipIndex = chips.indexOf(chip);
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      chips[Math.min(chips.length - 1, chipIndex + 1)]?.focus?.({ preventScroll: true });
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      chips[Math.max(0, chipIndex - 1)]?.focus?.({ preventScroll: true });
    } else if (event.key === "ArrowDown" && rowIndex < rows.length - 1) {
      event.preventDefault();
      event.stopPropagation();
      const nextChips = [...rows[rowIndex + 1].querySelectorAll(".compass-words-chip")];
      nextChips[Math.min(nextChips.length - 1, chipIndex)]?.focus?.({ preventScroll: true });
    } else if (event.key === "ArrowUp" && rowIndex > 0) {
      event.preventDefault();
      event.stopPropagation();
      const prevChips = [...rows[rowIndex - 1].querySelectorAll(".compass-words-chip")];
      prevChips[Math.min(prevChips.length - 1, chipIndex)]?.focus?.({ preventScroll: true });
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      chip.click();
    }
  });

  ctx.lifecycle.event(closeBtn, "click", () => close());
  ctx.lifecycle.event(scanBtn, "click", ctx.guard(() => startScan()));
  ctx.lifecycle.event(cancelScanBtn, "click", () => cancelScan());
  ctx.lifecycle.event(addToggleBtn, "click", () => {
    if (addOpen) closeAddRow({ restoreFocus: true });
    else openAddRow();
  });
  ctx.lifecycle.event(addSubmitBtn, "click", ctx.guard(() => submitAddWord()));
  ctx.lifecycle.event(addCancelBtn, "click", () => closeAddRow({ restoreFocus: true }));
  ctx.lifecycle.event(addInput, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      ctx.guard(() => submitAddWord())();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAddRow({ restoreFocus: true });
    }
  });
  ctx.lifecycle.event(searchInput, "input", () => {
    searchQuery = searchInput.value;
    renderTable();
  });
  for (const [mode, btn] of filterBtns.entries()) {
    ctx.lifecycle.event(btn, "click", () => {
      filterMode = mode;
      renderTable();
    });
  }
  ctx.lifecycle.event(assignCloseBtn, "click", () => closeAssignPopover());
  ctx.lifecycle.event(ctx.dom.root, "pointerdown", (event) => {
    if (assignOpen && !assignPop.contains(event.target)) {
      closeAssignPopover();
    }
  });

  function commands() {
    return [
      { id: "words", title: "Relation words", hint: "", run: () => open() },
    ];
  }

  function nodeMenu(uid, node) {
    const unassigned = unassignedWordsOfNode(node);
    if (!unassigned.length) return [];
    return [
      {
        title: "Assign side…",
        run: () => openAssignPopover(uid, unassigned),
      },
    ];
  }

  function evidenceActions({ node, item } = {}) {
    if (!node || !item || item.kind !== "typed" || item.explicit !== false || !item.attribute) return [];
    const unassigned = unassignedWordsOfNode({ evidence: [item] });
    if (!unassigned.length) return [];
    return [
      {
        title: "Assign side…",
        run: () => openAssignPopover(node.uid, unassigned),
      },
    ];
  }

  function onSettings() {
    if (panelOpen && savingCount === 0) renderTable();
  }

  function onEscape() {
    if (assignOpen) {
      closeAssignPopover();
      return true;
    }
    if (!panelOpen) return false;
    if (addOpen) {
      closeAddRow({ restoreFocus: true });
      return true;
    }
    close();
    return true;
  }

  function onKey() {
    return panelOpen || assignOpen;
  }

  function onClose() {
    cancelScan();
    closeAssignPopover();
    close();
  }

  function onNavigate(info) {
    if (info?.changed) closeAssignPopover();
  }

  return {
    name: "words",
    open,
    close,
    isOpen: () => panelOpen,
    describe,
    addWord,
    commands,
    nodeMenu,
    evidenceActions,
    onSettings,
    onEscape,
    onKey,
    onClose,
    onNavigate,
  };
}

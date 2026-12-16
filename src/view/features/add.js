// Unified Add Relation popover, center edge handles, node menu, and evidence actions.

import {
  SIDES,
  SIDE_ADD_LABELS,
  SIDE_LABELS,
  SIDE_SETTING_ID,
  allWordsGrouped,
  appendWordToList,
  checkExistingRelation,
  emptyOwnerNotice,
  initialAddPlan,
  isValidSide,
  isWritableWord,
  outcomeStatus,
  sideOfWord,
  swapPlan,
  validateNewWord,
  wordsForSide,
} from "../../model/add.js";
import { isEmptyPage, linkableTitle, planZoneCreate } from "../../model/batch7.js";
import { sideAt } from "../../model/layout.js";
import { modelSettings } from "../../model/neighborhood.js";
import { rankTitles } from "../../model/search.js";

function plexus() {
  const api = globalThis.window?.RoamPlexus;
  return api && api.apiVersion >= 1 ? api : null;
}

function normalizeEndpoint(raw) {
  if (!raw || typeof raw !== "object") return null;
  const uid = typeof raw.uid === "string" ? raw.uid.trim() : "";
  const title = typeof raw.title === "string" ? raw.title : "";
  if (!uid && !title) return null;
  const kind = raw.kind === "block" ? "block" : "page";
  return { uid, kind, title: title || uid };
}

function endpointLabel(endpoint, fallback = "…") {
  if (!endpoint) return fallback;
  return endpoint.title || endpoint.uid || fallback;
}

function isPageEmpty(host, endpoint) {
  if (!endpoint || endpoint.kind !== "page" || !endpoint.uid) return false;
  if (typeof host?.childCounts !== "function") return false;
  try {
    const counts = host.childCounts([endpoint.uid]) ?? {};
    if (!Object.prototype.hasOwnProperty.call(counts, endpoint.uid)) return false;
    return isEmptyPage("page", counts[endpoint.uid]);
  } catch (error) {
    console.error("[compass] child counts", error);
    return false;
  }
}

export function createAdd(ctx) {
  const hasDom = Boolean(
    ctx?.dom?.root
    && ctx?.dom?.stage
    && typeof ctx?.el === "function"
    && typeof ctx?.button === "function"
    && ctx?.lifecycle?.node
    && ctx?.lifecycle?.event,
  );

  if (!hasDom || ctx?.host?.can?.write === false) {
    return {
      name: "add",
      open() {},
      close() {},
      isOpen() { return false; },
      reposition() {},
      contains() { return false; },
    };
  }

  let sessionAfter = "stay";
  let titleCache = null;
  let state = null;
  let saving = false;
  let handleDrag = null;

  // ---- DOM construction ----

  const pop = ctx.el("div", "compass-add-pop compass-zone-pop compass-panel");
  pop.hidden = true;
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Add a relation");

  const head = ctx.el("div", "compass-add-head");
  const titleEl = ctx.el("div", "compass-add-title compass-zone-title compass-panel-title");
  const closeBtn = ctx.button("compass-add-close", "×", "Close");
  head.append(titleEl, closeBtn);

  const sentenceRow = ctx.el("div", "compass-add-sentence-row");
  const sentence = ctx.el("div", "compass-add-sentence");
  const ownerSpan = ctx.el("span", "compass-add-owner");
  const sep1 = ctx.el("span", "compass-add-sep", "·");
  sep1.setAttribute("aria-hidden", "true");
  const wordSpan = ctx.el("span", "compass-add-word");
  const sep2 = ctx.el("span", "compass-add-sep", "·");
  sep2.setAttribute("aria-hidden", "true");
  const targetSpan = ctx.el("span", "compass-add-target");
  sentence.append(ownerSpan, sep1, wordSpan, sep2, targetSpan);

  const swapBtn = ctx.button("compass-add-swap", "", "Swap owner and target");
  const swapIcon = ctx.el("span", "bp3-icon bp3-icon-swap-horizontal");
  swapIcon.setAttribute("aria-hidden", "true");
  const swapLabel = ctx.el("span", "compass-add-swap-label", "Swap");
  swapBtn.append(swapIcon, swapLabel);
  sentenceRow.append(sentence, swapBtn);

  const noticeEl = ctx.el("div", "compass-add-notice");
  noticeEl.hidden = true;

  const wordsSec = ctx.el("div", "compass-add-words-section");
  const chipsRow = ctx.el("div", "compass-add-chips");
  chipsRow.setAttribute("role", "group");
  chipsRow.setAttribute("aria-label", "Relation words");

  const wordTools = ctx.el("div", "compass-add-word-tools");
  const allWordsBtn = ctx.button("compass-add-all-words-btn", "All words");
  allWordsBtn.setAttribute("aria-expanded", "false");
  const newWordBtn = ctx.button("compass-add-new-word-btn", "New word");
  newWordBtn.setAttribute("aria-expanded", "false");
  wordTools.append(allWordsBtn, newWordBtn);

  const allWordsBox = ctx.el("div", "compass-add-all-words");
  allWordsBox.hidden = true;
  const wordSearchInput = ctx.el("input", "compass-add-word-search");
  wordSearchInput.type = "search";
  wordSearchInput.autocomplete = "off";
  wordSearchInput.placeholder = "Filter words";
  wordSearchInput.setAttribute("aria-label", "Filter words");
  const wordGroupsEl = ctx.el("div", "compass-add-word-groups");
  wordGroupsEl.setAttribute("role", "listbox");
  allWordsBox.append(wordSearchInput, wordGroupsEl);

  const newWordBox = ctx.el("div", "compass-add-new-word");
  newWordBox.hidden = true;
  const newWordRow = ctx.el("div", "compass-add-new-word-row");
  const newWordInput = ctx.el("input", "compass-add-new-name");
  newWordInput.type = "text";
  newWordInput.autocomplete = "off";
  newWordInput.placeholder = "Word name";
  newWordInput.setAttribute("aria-label", "New word name");
  const newWordSideSelect = ctx.el("select", "compass-add-new-side");
  newWordSideSelect.setAttribute("aria-label", "Side");
  for (const side of SIDES) {
    const opt = ctx.el("option", "", SIDE_LABELS[side]);
    opt.value = side;
    newWordSideSelect.append(opt);
  }
  newWordRow.append(newWordInput, newWordSideSelect);
  const newWordError = ctx.el("div", "compass-add-new-error");
  newWordError.hidden = true;
  const newWordActions = ctx.el("div", "compass-add-new-actions compass-panel-actions");
  const newWordCancel = ctx.button("compass-add-new-cancel", "Cancel");
  const newWordSubmit = ctx.button("compass-add-new-submit compass-btn-primary", "Add word");
  newWordActions.append(newWordCancel, newWordSubmit);
  newWordBox.append(newWordRow, newWordError, newWordActions);

  wordsSec.append(chipsRow, wordTools, allWordsBox, newWordBox);

  const targetSec = ctx.el("div", "compass-add-target-section");
  const targetInput = ctx.el("input", "compass-add-input compass-zone-input");
  targetInput.type = "search";
  targetInput.autocomplete = "off";
  targetInput.placeholder = "Find a page";
  targetInput.setAttribute("aria-label", "Find a page");
  const targetResults = ctx.el("div", "compass-add-results compass-zone-results");
  targetResults.setAttribute("role", "listbox");
  targetSec.append(targetInput, targetResults);

  const relationStatus = ctx.el("div", "compass-add-relation-status");
  relationStatus.hidden = true;

  const whereSec = ctx.el("div", "compass-add-option-row compass-add-where");
  whereSec.append(ctx.el("span", "compass-add-option-label", "Where"));
  const whereSeg = ctx.el("div", "compass-add-seg");
  const wherePageBtn = ctx.button("compass-add-seg-btn", "On the page");
  wherePageBtn.dataset.where = "page";
  const whereTodayBtn = ctx.button("compass-add-seg-btn", "In today's note");
  whereTodayBtn.dataset.where = "today";
  whereSeg.append(wherePageBtn, whereTodayBtn);
  whereSec.append(whereSeg);

  const afterSec = ctx.el("div", "compass-add-option-row compass-add-after");
  afterSec.append(ctx.el("span", "compass-add-option-label", "After saving"));
  const afterSeg = ctx.el("div", "compass-add-seg");
  const afterButtons = new Map();
  for (const [id, label] of [
    ["stay", "Stay"],
    ["go", "Go there"],
    ["sidebar", "Open in sidebar"],
  ]) {
    const btn = ctx.button("compass-add-seg-btn", label);
    btn.dataset.after = id;
    afterButtons.set(id, btn);
    afterSeg.append(btn);
  }
  afterSec.append(afterSeg);

  const footer = ctx.el("div", "compass-add-footer compass-panel-actions");
  const submitBtn = ctx.button("compass-add-submit compass-btn-primary", "Add");
  footer.append(submitBtn);

  pop.append(
    head,
    sentenceRow,
    noticeEl,
    wordsSec,
    targetSec,
    relationStatus,
    whereSec,
    afterSec,
    footer,
  );
  ctx.lifecycle.node(pop, ctx.dom.root);

  // ---- Helpers ----

  function currentOntology() {
    if (ctx.state.hood?.settings?.lists) return ctx.state.hood.settings;
    return modelSettings(ctx.state.settings?.model ?? {});
  }

  function wordMeta(name) {
    const wordsFeature = ctx.features?.get?.("words");
    if (typeof wordsFeature?.describe !== "function") {
      return { name, label: "", description: "", partner: "", color: "" };
    }
    try {
      const info = wordsFeature.describe(name);
      if (typeof info === "string") {
        return { name, label: "", description: info.trim(), partner: "", color: "" };
      }
      if (info && typeof info === "object") {
        return {
          name: typeof info.name === "string" && info.name ? info.name : name,
          label: typeof info.label === "string" ? info.label.trim() : "",
          description: typeof info.description === "string" ? info.description.trim() : "",
          partner: typeof info.partner === "string" ? info.partner.trim() : "",
          color: typeof info.color === "string" ? info.color.trim() : "",
        };
      }
    } catch {
      // Ignore describe errors from sibling features.
    }
    return { name, label: "", description: "", partner: "", color: "" };
  }

  function wordTooltip(name, meta = wordMeta(name)) {
    const parts = [];
    if (meta.label && meta.label.toLowerCase() !== String(name ?? "").toLowerCase()) {
      parts.push(`${name} (${meta.label})`);
    }
    if (meta.description) parts.push(meta.description);
    if (meta.partner) parts.push(`Paired: ${meta.partner}`);
    return parts.join(" · ");
  }

  function resolveAnchorPoint(anchor, side) {
    if (anchor && typeof anchor.getBoundingClientRect === "function") {
      const r = anchor.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        return { x: r.left + r.width / 2, y: r.bottom };
      }
    }
    if (anchor && Number.isFinite(anchor.x) && Number.isFinite(anchor.y)) {
      return { x: anchor.x, y: anchor.y };
    }
    if (isValidSide(side)) {
      const addBtn = ctx.dom.stage.querySelector(`.compass-zone-add-${side}`);
      if (addBtn && typeof addBtn.getBoundingClientRect === "function") {
        const r = addBtn.getBoundingClientRect();
        if (r.width > 0 || r.height > 0) {
          return { x: r.left + r.width / 2, y: r.bottom };
        }
      }
    }
    const stageRect = ctx.dom.stage.getBoundingClientRect();
    return { x: stageRect.left + stageRect.width / 2, y: stageRect.top + stageRect.height / 2 };
  }

  function reposition() {
    if (!state || pop.hidden) return;
    const pt = resolveAnchorPoint(state.anchor, state.side);
    ctx.placeFloating(pop, pt.x, pt.y);
  }

  function activeTargetChoice() {
    if (!state) return null;
    if (state.fixedTarget) {
      return { action: "entity", endpoint: state.fixedTarget };
    }
    const items = [...targetResults.querySelectorAll(".compass-result")];
    const active = items[state.activeResult];
    if (active) {
      const action = active.dataset.action || "page";
      const title = active.dataset.title || active.textContent || "";
      const uid = active.dataset.uid || "";
      return {
        action,
        endpoint: {
          uid,
          kind: "page",
          title: action === "create-drawing" ? `Drawings/${title}` : title,
          rawTitle: title,
        },
      };
    }
    if (state.pickedTarget) {
      return { action: state.pickedAction || "page", endpoint: state.pickedTarget };
    }
    return null;
  }

  function effectiveEndpoints() {
    if (!state) return { owner: null, target: null, choice: null };
    const choice = activeTargetChoice();
    const other = choice?.endpoint ?? null;
    if (state.swapped) {
      return { owner: other, target: state.baseOwner, choice };
    }
    return { owner: state.baseOwner, target: other, choice };
  }

  function todayUid() {
    return ctx.host?.dailyPage?.(new Date())?.uid ?? null;
  }

  function currentRelationCheck() {
    if (!state) return { alreadyLinked: false, sameWord: null, otherWords: [], message: "" };
    const { owner, target } = effectiveEndpoints();
    if (!owner || !target) return { alreadyLinked: false, sameWord: null, otherWords: [], message: "" };
    return checkExistingRelation({
      snapshot: ctx.state.snapshot,
      owner,
      target,
      word: state.word,
      ontology: currentOntology(),
    });
  }

  function syncSentenceAndControls() {
    if (!state) return;
    const ontology = currentOntology();
    const { owner, target } = effectiveEndpoints();
    const otherTitle = state.swapped
      ? endpointLabel(owner, "")
      : endpointLabel(target, "");

    ownerSpan.textContent = endpointLabel(owner, "Choose a page");
    ownerSpan.classList.toggle("compass-add-placeholder", !owner);
    const activeMeta = state.word ? wordMeta(state.word) : null;
    wordSpan.textContent = (activeMeta?.label || state.word) || "Choose a word";
    wordSpan.classList.toggle("compass-add-placeholder", !state.word);
    const wordSide = activeChipSide() || (state.word ? (sideOfWord(state.word, ontology) || "") : "");
    if (wordSide) wordSpan.dataset.side = wordSide;
    else delete wordSpan.dataset.side;
    const wordTip = state.word ? wordTooltip(state.word, activeMeta) : "";
    if (wordTip) wordSpan.title = wordTip;
    else wordSpan.removeAttribute("title");
    targetSpan.textContent = endpointLabel(target, "Choose a page");
    targetSpan.classList.toggle("compass-add-placeholder", !target);

    const swap = swapPlan(state.word, ontology);
    const canSwapOwnerLinkable = !state.baseOwner
      || state.baseOwner.kind === "block"
      || linkableTitle(state.baseOwner.title);
    const swapAllowed = Boolean(swap.canSwap && canSwapOwnerLinkable);
    swapBtn.disabled = !swapAllowed;
    const swapTip = swapAllowed ? "Swap owner and target" : (swap.reason || "This word has no paired word.");
    swapBtn.title = swapTip;
    swapBtn.setAttribute("aria-label", swapTip);

    const notice = emptyOwnerNotice({
      autoSwappedEmpty: state.autoSwappedEmpty,
      swapped: state.swapped,
      originalOwner: state.baseOwner,
      otherTitle,
    });
    noticeEl.textContent = notice;
    noticeEl.hidden = !notice;

    const rel = currentRelationCheck();
    if (rel.message) {
      relationStatus.textContent = rel.message;
      relationStatus.hidden = false;
      relationStatus.classList.toggle("compass-add-status-blocked", rel.alreadyLinked);
      relationStatus.classList.toggle("compass-add-status-info", !rel.alreadyLinked);
    } else {
      relationStatus.textContent = "";
      relationStatus.hidden = true;
      relationStatus.classList.remove("compass-add-status-blocked", "compass-add-status-info");
    }

    const today = todayUid();
    const ownerIsToday = Boolean(today && owner?.uid && owner.uid === today);
    whereSec.hidden = ownerIsToday;
    if (ownerIsToday) state.where = "page";
    wherePageBtn.setAttribute("aria-pressed", state.where === "page" ? "true" : "false");
    whereTodayBtn.setAttribute("aria-pressed", state.where === "today" ? "true" : "false");

    for (const [id, btn] of afterButtons.entries()) {
      btn.setAttribute("aria-pressed", sessionAfter === id ? "true" : "false");
    }

    const canSubmit = Boolean(
      !saving
      && state.word
      && isWritableWord(state.word)
      && owner
      && target
      && !rel.alreadyLinked,
    );
    submitBtn.disabled = !canSubmit;
  }

  function activeChipSide() {
    if (!state) return null;
    if (state.side == null) return null;
    if (state.word) {
      const fromWord = sideOfWord(state.word, currentOntology());
      if (fromWord) return fromWord;
    }
    return state.side;
  }

  function renderChips() {
    if (!state) return;
    const ontology = currentOntology();
    const chipSide = activeChipSide();
    chipsRow.replaceChildren();

    if (!chipSide) {
      chipsRow.hidden = true;
      allWordsBtn.hidden = true;
      return;
    }

    const words = wordsForSide(chipSide, ontology);
    chipsRow.hidden = words.length === 0;
    allWordsBtn.hidden = false;
    allWordsBtn.setAttribute("aria-expanded", state.allWordsOpen ? "true" : "false");

    for (const item of words) {
      const meta = wordMeta(item.name);
      const chip = ctx.button("compass-add-chip", meta.label || item.name);
      chip.dataset.word = item.name;
      chip.dataset.side = chipSide;
      const active = state.word.toLowerCase() === item.name.toLowerCase();
      chip.setAttribute("aria-pressed", active ? "true" : "false");
      chip.classList.toggle("compass-add-chip-active", active);
      const tip = wordTooltip(item.name, meta);
      if (tip) chip.title = tip;
      chipsRow.append(chip);
    }
  }

  function renderAllWords() {
    if (!state) return;
    const showAll = state.side == null || state.allWordsOpen;
    allWordsBox.hidden = !showAll;
    allWordsBtn.setAttribute("aria-expanded", showAll ? "true" : "false");
    if (!showAll) {
      wordGroupsEl.replaceChildren();
      return;
    }
    const groups = allWordsGrouped(currentOntology(), wordSearchInput.value);
    wordGroupsEl.replaceChildren();
    if (!groups.length) {
      wordGroupsEl.append(ctx.el("div", "compass-result-none", "No matching words."));
      return;
    }
    for (const group of groups) {
      const wrap = ctx.el("div", "compass-add-word-group");
      wrap.append(ctx.el("div", "compass-add-word-group-label", group.label));
      const list = ctx.el("div", "compass-add-word-group-items");
      for (const item of group.words) {
        const meta = wordMeta(item.name);
        const opt = ctx.button("compass-add-word-option", meta.label || item.name);
        opt.dataset.word = item.name;
        opt.dataset.side = item.side;
        opt.setAttribute("role", "option");
        const active = state.word.toLowerCase() === item.name.toLowerCase();
        opt.setAttribute("aria-selected", active ? "true" : "false");
        opt.classList.toggle("compass-add-word-option-active", active);
        const tip = wordTooltip(item.name, meta);
        if (tip) opt.title = tip;
        list.append(opt);
      }
      wrap.append(list);
      wordGroupsEl.append(wrap);
    }
  }

  function renderNewWordBox() {
    if (!state) return;
    newWordBox.hidden = !state.newWordOpen;
    newWordBtn.setAttribute("aria-expanded", state.newWordOpen ? "true" : "false");
    newWordSideSelect.hidden = Boolean(state.side);
    if (state.newWordOpen) {
      newWordSideSelect.value = state.newWordSide || state.side || "south";
    }
    newWordError.textContent = state.newWordError || "";
    newWordError.hidden = !state.newWordError;
  }

  function markTargetResult() {
    if (!state) return;
    const items = [...targetResults.querySelectorAll(".compass-result")];
    items.forEach((item, index) => item.classList.toggle("compass-result-active", index === state.activeResult));
    items[state.activeResult]?.scrollIntoView?.({ block: "nearest" });
    syncSentenceAndControls();
  }

  function paintTargetResults(text) {
    if (!state) return;
    const trimmed = String(text ?? "").trim();
    targetResults.replaceChildren();
    state.activeResult = 0;
    state.pickedTarget = null;
    state.pickedAction = null;
    if (trimmed) {
      if (!titleCache) titleCache = ctx.host.titles();
      const found = rankTitles(titleCache, trimmed, 20);
      const exactMatch = (titleCache ?? []).some((row) => row?.title === trimmed);
      const canLink = linkableTitle(trimmed);
      const rowNodes = found.map((row) => ({ uid: row.uid, kind: "page", title: row.title }));
      const rowFacts = typeof ctx.facts === "function" ? ctx.facts(rowNodes) : null;
      for (const row of found) {
        const item = ctx.button("compass-result");
        if (typeof ctx.typeInfo === "function" && typeof ctx.iconSpan === "function") {
          const info = ctx.typeInfo({ uid: row.uid, kind: "page", title: row.title }, rowFacts);
          const ic = ctx.iconSpan(info.icon, "compass-type-icon");
          if (typeof ctx.applyHue === "function") ctx.applyHue(ic, info.hue);
          item.append(ic, ctx.el("span", "compass-result-title", row.title));
        } else {
          item.textContent = row.title;
        }
        item.tabIndex = -1;
        item.dataset.action = "page";
        item.dataset.uid = row.uid;
        item.dataset.title = row.title;
        item.setAttribute("role", "option");
        targetResults.append(item);
      }
      if (canLink && !exactMatch) {
        const createPageRow = ctx.button("compass-result compass-zone-create-page", `Create page "${trimmed}"`);
        createPageRow.tabIndex = -1;
        createPageRow.dataset.action = "create-page";
        createPageRow.dataset.title = trimmed;
        createPageRow.setAttribute("role", "option");
        targetResults.append(createPageRow);
      }
      if (canLink && typeof plexus()?.create === "function") {
        const drawRow = ctx.button("compass-result compass-result-drawing compass-zone-create-drawing", `Create drawing "${trimmed}"`);
        drawRow.tabIndex = -1;
        drawRow.dataset.action = "create-drawing";
        drawRow.dataset.title = trimmed;
        drawRow.setAttribute("role", "option");
        targetResults.append(drawRow);
      }
      if (!canLink && !found.length) {
        targetResults.append(ctx.el("div", "compass-result-none", "A page title cannot contain [ or ]."));
      }
      markTargetResult();
    } else {
      syncSentenceAndControls();
    }
    reposition();
  }

  function selectWord(word, { closeAllWords = true } = {}) {
    if (!state || !isWritableWord(word)) return;
    state.word = word.trim();
    if (closeAllWords && state.side) {
      state.allWordsOpen = false;
      wordSearchInput.value = "";
    }
    renderChips();
    renderAllWords();
    syncSentenceAndControls();
    reposition();
  }

  function doSwap() {
    if (!state) return;
    const swap = swapPlan(state.word, currentOntology());
    if (!swap.canSwap || !swap.word) return;
    state.swapped = !state.swapped;
    state.word = swap.word;
    if (!state.swapped) state.autoSwappedEmpty = false;
    renderChips();
    renderAllWords();
    syncSentenceAndControls();
    reposition();
  }

  async function submitNewWord() {
    if (!state) return;
    const valid = validateNewWord(newWordInput.value);
    if (!valid.ok) {
      state.newWordError = valid.reason;
      renderNewWordBox();
      reposition();
      return;
    }
    const targetSide = state.side || newWordSideSelect.value || "south";
    const wordsFeature = ctx.features?.get?.("words");
    if (typeof wordsFeature?.addWord === "function") {
      await wordsFeature.addWord(valid.name, targetSide);
    } else {
      const settingId = SIDE_SETTING_ID[targetSide];
      const currentRaw = ctx.extensionAPI?.settings?.get?.(settingId)
        ?? ctx.state.settings?.model?.[targetSide === "north" ? "parent" : targetSide === "south" ? "child" : targetSide === "west" ? "friend" : "challenger"]
        ?? "";
      const updated = appendWordToList(currentRaw, valid.name);
      await ctx.saveSetting(settingId, updated);
    }
    if (!state) return;
    state.newWordOpen = false;
    state.newWordError = "";
    newWordInput.value = "";
    state.word = valid.name;
    if (!state.side) state.allWordsOpen = false;
    renderChips();
    renderAllWords();
    renderNewWordBox();
    syncSentenceAndControls();
    reposition();
    if (!state.fixedTarget) targetInput.focus();
    else submitBtn.focus();
  }

  function showOutcome(outcome) {
    if (!outcome?.text) return;
    if (!outcome.showClear) {
      ctx.setStatus(outcome.text);
      return;
    }
    ctx.setStatus(outcome.text, true);
    const statusEl = ctx.dom.status;
    if (!statusEl) return;
    const showBtn = ctx.button("compass-status-show", "Show");
    showBtn.addEventListener("click", () => {
      const clearCmd = ctx.commands?.().find((cmd) => cmd.id === "filter-clear");
      if (typeof clearCmd?.run === "function") {
        clearCmd.run();
      } else {
        ctx.setLens({ pages: true, blocks: true, drawings: true, regions: true, keyword: "" });
      }
      ctx.setStatus("");
    });
    statusEl.append(showBtn);
  }

  function isHiddenByCurrentFilter(uid, fallbackNode) {
    if (!uid) return false;
    const drawnEl = ctx.state.nodeEls?.get?.(uid)
      ?? ctx.dom.world.querySelector(`.compass-node[data-uid="${uid}"]`);
    const notVisible = !drawnEl || drawnEl.classList.contains("compass-fade");
    if (!notVisible) return false;
    const lens = ctx.state.lens;
    const quickActive = Boolean(lens?.keyword?.trim())
      || lens?.pages === false
      || lens?.blocks === false
      || lens?.drawings === false
      || lens?.regions === false;
    if (quickActive) return true;
    const lensesFeature = ctx.features?.get?.("lenses");
    if (typeof lensesFeature?.hiddenFor === "function") {
      const candidate = ctx.state.hood?.nodes?.find((node) => node.uid === uid) ?? fallbackNode;
      if (candidate && lensesFeature.hiddenFor([candidate]).has(uid)) return true;
    }
    return false;
  }

  async function save() {
    if (!state || saving) return;
    const rel = currentRelationCheck();
    if (rel.alreadyLinked) {
      showOutcome(outcomeStatus({ ok: false, reason: "have", word: rel.sameWord || state.word }));
      return;
    }
    const { owner, target, choice } = effectiveEndpoints();
    const word = state.word;
    if (!word || !isWritableWord(word) || !owner || !target) return;

    const currentJob = {
      baseOwner: state.baseOwner,
      swapped: state.swapped,
      where: state.where,
      word,
      owner,
      target,
      choice,
    };

    saving = true;
    submitBtn.disabled = true;
    try {
      let writeOwnerUid = currentJob.owner.uid;
      let writeTitle = currentJob.target.kind === "block" ? undefined : currentJob.target.title;
      let writeTargetUid = currentJob.target.kind === "block" ? currentJob.target.uid : undefined;
      let navTarget = currentJob.choice?.endpoint ?? currentJob.target;

      if (currentJob.choice?.action === "create-drawing") {
        const cleanName = String(currentJob.choice.endpoint.rawTitle ?? "").trim();
        if (!linkableTitle(cleanName)) {
          close();
          showOutcome(outcomeStatus({ ok: false, reason: "title" }));
          return;
        }
        let existingDrawing = null;
        try {
          existingDrawing = ctx.host.findDrawingBlock(cleanName);
        } catch (error) {
          console.error("[compass] drawing lookup", error);
        }
        const plan = planZoneCreate({ existingDrawingUid: existingDrawing });
        if (plan.create) {
          const api = plexus();
          if (typeof api?.create !== "function") {
            close();
            ctx.setStatus("This needs the Roam Plexus extension.");
            return;
          }
          try {
            await api.create({ title: cleanName });
          } catch (error) {
            console.error("[compass] create drawing", error);
            close();
            ctx.setStatus("Plexus could not create the drawing.");
            return;
          }
        }
        const drawingPageTitle = `Drawings/${cleanName}`;
        if (currentJob.swapped) {
          const createdUid = await ctx.host.createPage(drawingPageTitle);
          if (!createdUid) {
            close();
            showOutcome(outcomeStatus({ ok: false, reason: "failed" }));
            return;
          }
          writeOwnerUid = createdUid;
          navTarget = { uid: createdUid, kind: "page", title: drawingPageTitle };
        } else {
          writeTitle = drawingPageTitle;
          writeTargetUid = undefined;
          navTarget = { uid: "", kind: "page", title: drawingPageTitle };
        }
      } else if (currentJob.choice?.action === "create-page" && currentJob.swapped) {
        const createdUid = await ctx.host.createPage(currentJob.owner.title);
        if (!createdUid) {
          close();
          showOutcome(outcomeStatus({ ok: false, reason: "failed" }));
          return;
        }
        writeOwnerUid = createdUid;
        navTarget = { uid: createdUid, kind: "page", title: currentJob.owner.title };
      }

      if (!writeOwnerUid) {
        close();
        showOutcome(outcomeStatus({ ok: false, reason: "missing" }));
        return;
      }

      const effectiveWhere = (todayUid() && writeOwnerUid === todayUid()) ? "page" : currentJob.where;
      let result;
      try {
        result = await ctx.host.writeAttribute({
          centerUid: writeOwnerUid,
          attribute: word,
          title: writeTitle,
          targetUid: writeTargetUid,
          where: effectiveWhere,
        });
      } catch (error) {
        console.error("[compass] add", error);
        result = { ok: false, reason: "failed" };
      }

      close();
      titleCache = null;

      if (!result?.ok) {
        showOutcome(outcomeStatus({ ok: false, reason: result?.reason, word, holderLeft: result?.holderLeft === true }));
        if (result?.reason === "changed" || result?.reason === "unverified") {
          ctx.load();
        }
        return;
      }

      let navUid = navTarget?.uid || "";
      if (!navUid && navTarget?.title) {
        navUid = ctx.host.pageByTitle?.(navTarget.title)?.uid || "";
      }
      const navKind = navTarget?.kind || "page";

      if (sessionAfter === "go" && navUid) {
        showOutcome(outcomeStatus({ ok: true }));
        ctx.focusUid(navUid);
        return;
      }

      ctx.load();

      if (sessionAfter === "sidebar" && navUid) {
        void ctx.openSidebar(navUid, navKind);
      }

      const centerUid = ctx.state.current;
      const involvesCenter = Boolean(
        centerUid && (writeOwnerUid === centerUid || navUid === centerUid || currentJob.baseOwner.uid === centerUid),
      );
      const checkUid = navUid === centerUid ? currentJob.baseOwner.uid : navUid;
      const hiddenByFilter = involvesCenter && checkUid
        ? isHiddenByCurrentFilter(checkUid, { uid: checkUid, kind: navKind, title: navTarget?.title || "" })
        : false;
      showOutcome(outcomeStatus({ ok: true, hiddenByFilter }));
    } finally {
      saving = false;
    }
  }

  function close({ restoreFocus = false } = {}) {
    const opener = state?.opener ?? null;
    state = null;
    pop.hidden = true;
    targetInput.value = "";
    targetResults.replaceChildren();
    wordSearchInput.value = "";
    wordGroupsEl.replaceChildren();
    newWordInput.value = "";
    newWordError.textContent = "";
    newWordError.hidden = true;
    allWordsBox.hidden = true;
    newWordBox.hidden = true;
    noticeEl.hidden = true;
    relationStatus.hidden = true;
    if (restoreFocus && opener?.isConnected && ctx.state.isOpen) {
      opener.focus?.({ preventScroll: true });
    }
  }

  function open(request = {}) {
    if (!ctx.state.isOpen) return;
    ctx.hideFloating?.();

    const center = ctx.state.hood?.center;
    const baseOwner = normalizeEndpoint(request.owner)
      ?? (center ? { uid: center.uid, kind: center.kind === "block" ? "block" : "page", title: center.title } : null);
    if (!baseOwner) return;

    const fixedTarget = normalizeEndpoint(request.target);
    const side = isValidSide(request.side) ? request.side : null;
    const ontology = currentOntology();
    const ownerEmpty = isPageEmpty(ctx.host, baseOwner);
    const targetEmpty = fixedTarget ? isPageEmpty(ctx.host, fixedTarget) : false;

    const plan = initialAddPlan({
      side,
      word: request.word ?? null,
      ownerEmpty,
      targetEmpty,
      ontology,
    });

    const opener = request.opener
      ?? (request.anchor && typeof request.anchor.focus === "function" ? request.anchor : null)
      ?? (side ? ctx.dom.stage.querySelector(`.compass-zone-add-${side}`) : null);

    state = {
      side: plan.side,
      baseOwner,
      fixedTarget,
      pickedTarget: null,
      pickedAction: null,
      word: plan.word,
      swapped: plan.swapped,
      autoSwappedEmpty: plan.autoSwappedEmpty,
      where: "page",
      allWordsOpen: plan.side == null,
      newWordOpen: plan.needsNewWord,
      newWordSide: plan.side || "south",
      newWordError: "",
      activeResult: 0,
      anchor: request.anchor ?? null,
      opener,
    };

    const heading = plan.side ? SIDE_ADD_LABELS[plan.side] : "Add a relation";
    titleEl.textContent = heading;
    pop.setAttribute("aria-label", heading);

    targetInput.value = "";
    targetResults.replaceChildren();
    targetSec.hidden = Boolean(fixedTarget);
    wordSearchInput.value = "";
    newWordInput.value = plan.suggestedNewWord;

    renderChips();
    renderAllWords();
    renderNewWordBox();
    syncSentenceAndControls();

    pop.hidden = false;
    reposition();

    if (state.newWordOpen) {
      newWordInput.focus({ preventScroll: true });
      newWordInput.select?.();
    } else if (!fixedTarget) {
      targetInput.focus({ preventScroll: true });
    } else if (state.side == null) {
      wordSearchInput.focus({ preventScroll: true });
    } else {
      submitBtn.focus({ preventScroll: true });
    }
  }

  function isOpen() {
    return Boolean(state && !pop.hidden);
  }

  function contains(target) {
    return Boolean(target && pop.contains(target));
  }

  // ---- Center handle drag ----

  function centerEdgeAnchor(side) {
    const c = ctx.state.geometry?.center ?? { w: 240, h: 56 };
    const flip = ctx.state.geometry?.flip === true;
    if (side === "north") return { x: 0, y: -c.h / 2 };
    if (side === "south") return { x: 0, y: c.h / 2 };
    const left = (side === "west") !== flip;
    return { x: left ? -c.w / 2 : c.w / 2, y: 0 };
  }

  function endHandleDrag() {
    if (!handleDrag) return;
    handleDrag.lineEl?.remove?.();
    ctx.dom.root.classList.remove("compass-dragging", "compass-handle-dragging");
    for (const hint of ctx.dom.stage.querySelectorAll(".compass-hint")) {
      hint.classList.remove("compass-hint-hot");
    }
    handleDrag = null;
  }

  function attachCenterHandles() {
    const centerEl = ctx.dom.world.querySelector(".compass-node-center");
    if (!centerEl) return;
    if (centerEl.querySelector(".compass-center-handle")) return;
    for (const side of SIDES) {
      const handle = ctx.el("div", `compass-center-handle compass-center-handle-${side}`);
      handle.dataset.side = side;
      handle.setAttribute("aria-hidden", "true");
      centerEl.append(handle);
    }
  }

  // ---- Event wiring ----

  ctx.lifecycle.event(closeBtn, "click", () => close({ restoreFocus: true }));
  ctx.lifecycle.event(swapBtn, "click", () => doSwap());
  ctx.lifecycle.event(submitBtn, "click", ctx.guard(() => save()));

  ctx.lifecycle.event(chipsRow, "click", (event) => {
    const chip = event.target.closest?.(".compass-add-chip");
    if (!chip?.dataset?.word) return;
    selectWord(chip.dataset.word);
  });

  ctx.lifecycle.event(chipsRow, "keydown", (event) => {
    const chips = [...chipsRow.querySelectorAll(".compass-add-chip")];
    if (!chips.length) return;
    const currentChip = event.target.closest?.(".compass-add-chip");
    const index = currentChip ? chips.indexOf(currentChip) : -1;
    if (event.key === "ArrowRight" || (event.key === "Tab" && !event.shiftKey && index >= 0 && index < chips.length - 1)) {
      event.preventDefault();
      event.stopPropagation();
      const next = chips[(index + 1) % chips.length];
      selectWord(next.dataset.word);
      const updated = chipsRow.querySelector(`.compass-add-chip[data-word="${next.dataset.word.replace(/["\\]/g, "\\$&")}"]`);
      updated?.focus?.({ preventScroll: true });
      return;
    }
    if (event.key === "ArrowLeft" || (event.key === "Tab" && event.shiftKey && index > 0)) {
      event.preventDefault();
      event.stopPropagation();
      const prev = chips[(index - 1 + chips.length) % chips.length];
      selectWord(prev.dataset.word);
      const updated = chipsRow.querySelector(`.compass-add-chip[data-word="${prev.dataset.word.replace(/["\\]/g, "\\$&")}"]`);
      updated?.focus?.({ preventScroll: true });
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      void save();
    }
  });

  ctx.lifecycle.event(allWordsBtn, "click", () => {
    if (!state) return;
    state.allWordsOpen = !state.allWordsOpen;
    if (state.allWordsOpen) {
      state.newWordOpen = false;
      renderNewWordBox();
    }
    renderAllWords();
    reposition();
    if (state.allWordsOpen) wordSearchInput.focus({ preventScroll: true });
  });

  ctx.lifecycle.event(wordSearchInput, "input", () => {
    renderAllWords();
    reposition();
  });

  ctx.lifecycle.event(wordSearchInput, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const first = wordGroupsEl.querySelector(".compass-add-word-option");
      if (first?.dataset?.word) {
        selectWord(first.dataset.word);
        if (state && !state.fixedTarget) targetInput.focus({ preventScroll: true });
        else submitBtn.focus({ preventScroll: true });
      }
    }
  });

  ctx.lifecycle.event(wordGroupsEl, "click", (event) => {
    const opt = event.target.closest?.(".compass-add-word-option");
    if (!opt?.dataset?.word) return;
    selectWord(opt.dataset.word);
    if (state && !state.fixedTarget) targetInput.focus({ preventScroll: true });
    else submitBtn.focus({ preventScroll: true });
  });

  ctx.lifecycle.event(newWordBtn, "click", () => {
    if (!state) return;
    state.newWordOpen = !state.newWordOpen;
    state.newWordError = "";
    if (state.newWordOpen) {
      state.allWordsOpen = false;
      renderAllWords();
    }
    renderNewWordBox();
    reposition();
    if (state.newWordOpen) newWordInput.focus({ preventScroll: true });
  });

  ctx.lifecycle.event(newWordCancel, "click", () => {
    if (!state) return;
    state.newWordOpen = false;
    state.newWordError = "";
    renderNewWordBox();
    reposition();
  });

  ctx.lifecycle.event(newWordSubmit, "click", ctx.guard(() => submitNewWord()));

  ctx.lifecycle.event(newWordInput, "keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      void submitNewWord();
    }
  });

  ctx.lifecycle.event(targetInput, "input", () => paintTargetResults(targetInput.value));

  ctx.lifecycle.event(targetInput, "keydown", (event) => {
    const items = [...targetResults.querySelectorAll(".compass-result")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (!items.length || !state) return;
      state.activeResult = ctx.clamp(state.activeResult + (event.key === "ArrowDown" ? 1 : -1), 0, items.length - 1);
      markTargetResult();
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (!state) return;
      if (items[state.activeResult]) {
        void save();
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close({ restoreFocus: true });
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
    }
  });

  ctx.lifecycle.event(targetResults, "mousedown", (event) => {
    event.preventDefault();
  });

  ctx.lifecycle.event(targetResults, "click", (event) => {
    const item = event.target.closest?.(".compass-result");
    if (!item || !state) return;
    const items = [...targetResults.querySelectorAll(".compass-result")];
    const index = items.indexOf(item);
    if (index >= 0) {
      state.activeResult = index;
      markTargetResult();
    }
    if (!state.word) {
      const action = item.dataset.action || "page";
      const title = item.dataset.title || item.textContent || "";
      state.pickedAction = action;
      state.pickedTarget = {
        uid: item.dataset.uid || "",
        kind: "page",
        title: action === "create-drawing" ? `Drawings/${title}` : title,
        rawTitle: title,
      };
      targetInput.value = title;
      targetResults.replaceChildren();
      syncSentenceAndControls();
      wordSearchInput.focus({ preventScroll: true });
      return;
    }
    void save();
  });

  ctx.lifecycle.event(whereSeg, "click", (event) => {
    const btn = event.target.closest?.(".compass-add-seg-btn");
    if (!btn?.dataset?.where || !state) return;
    state.where = btn.dataset.where === "today" ? "today" : "page";
    syncSentenceAndControls();
  });

  ctx.lifecycle.event(afterSeg, "click", (event) => {
    const btn = event.target.closest?.(".compass-add-seg-btn");
    if (!btn?.dataset?.after) return;
    const val = btn.dataset.after;
    if (val === "stay" || val === "go" || val === "sidebar") {
      sessionAfter = val;
      syncSentenceAndControls();
    }
  });

  ctx.lifecycle.event(pop, "keydown", (event) => {
    if (!state) return;
    if (event.key === "Enter" && event.target !== targetInput && event.target !== wordSearchInput && event.target !== newWordInput) {
      const tag = event.target?.tagName;
      if (tag !== "BUTTON" && tag !== "SELECT") {
        event.preventDefault();
        event.stopPropagation();
        void save();
      }
    }
  });

  // Center edge handles drag wiring
  ctx.lifecycle.event(ctx.dom.stage, "pointerdown", (event) => {
    if (event.button !== 0 || handleDrag) return;
    const handle = event.target.closest?.(".compass-center-handle");
    if (!handle?.dataset?.side) return;
    if (ctx.dom.root.dataset.view && ctx.dom.root.dataset.view !== "compass") return;
    event.preventDefault();
    event.stopPropagation();
    handleDrag = {
      side: handle.dataset.side,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      lineEl: null,
    };
  }, true);

  ctx.lifecycle.event(globalThis, "pointermove", (event) => {
    if (!handleDrag) return;
    if (handleDrag.pointerId != null && event.pointerId != null && event.pointerId !== handleDrag.pointerId) return;
    const dx = event.clientX - handleDrag.startX;
    const dy = event.clientY - handleDrag.startY;
    if (!handleDrag.active) {
      if (Math.hypot(dx, dy) < 4) return;
      handleDrag.active = true;
      ctx.dom.root.classList.add("compass-dragging", "compass-handle-dragging");
      for (const hint of ctx.dom.stage.querySelectorAll(".compass-hint")) {
        const s = hint.dataset.side;
        if (s && SIDE_LABELS[s]) hint.textContent = SIDE_LABELS[s];
      }
      const line = ctx.svg("path", "compass-handle-line");
      line.dataset.side = handleDrag.side;
      ctx.dom.edgeLayer.append(line);
      handleDrag.lineEl = line;
    }
    const geometry = ctx.state.geometry;
    if (!geometry) return;
    const anchor = centerEdgeAnchor(handleDrag.side);
    const worldPt = ctx.clientToWorld(event.clientX, event.clientY);
    handleDrag.lineEl?.setAttribute("d", `M${anchor.x},${anchor.y} L${worldPt.x},${worldPt.y}`);
    const hoveredSide = sideAt(worldPt, geometry.center, geometry.flip === true);
    if (handleDrag.lineEl) handleDrag.lineEl.dataset.side = hoveredSide || handleDrag.side;
    for (const hint of ctx.dom.stage.querySelectorAll(".compass-hint")) {
      hint.classList.toggle("compass-hint-hot", hint.dataset.side === hoveredSide);
    }
  });

  function onHandlePointerUp(event) {
    if (!handleDrag) return;
    if (handleDrag.pointerId != null && event.pointerId != null && event.pointerId !== handleDrag.pointerId) return;
    const drag = handleDrag;
    endHandleDrag();
    if (event.type === "pointercancel" || !drag.active || !ctx.state.geometry) return;
    const side = sideAt(
      ctx.clientToWorld(event.clientX, event.clientY),
      ctx.state.geometry.center,
      ctx.state.geometry.flip === true,
    );
    if (side) {
      open({ side, anchor: { x: event.clientX, y: event.clientY } });
    }
  }

  ctx.lifecycle.event(globalThis, "pointerup", onHandlePointerUp);
  ctx.lifecycle.event(globalThis, "pointercancel", onHandlePointerUp);
  ctx.lifecycle.add(() => {
    endHandleDrag();
    close();
  });

  // ---- Feature hooks ----

  return {
    name: "add",
    open,
    close,
    isOpen,
    reposition,
    contains,

    afterRender({ view } = {}) {
      if (view === "compass") attachCenterHandles();
    },

    nodeMenu(uid, node) {
      if (node?.kind === "group") return [];
      const center = ctx.state.hood?.center;
      const isCenter = Boolean(center && uid === center.uid);
      if (isCenter) {
        return [{
          title: "Add relation…",
          run: () => open({
            owner: { uid: center.uid, kind: center.kind === "block" ? "block" : "page", title: center.title },
            anchor: ctx.state.nodeEls?.get?.(uid) ?? null,
          }),
        }];
      }
      if (!node || (node.kind !== "page" && node.kind !== "block") || node.style === "board") return [];
      return [{
        title: "Add relation…",
        run: () => open({
          owner: { uid: node.uid, kind: node.kind, title: node.title },
          anchor: ctx.state.nodeEls?.get?.(uid) ?? null,
        }),
      }];
    },

    evidenceActions({ node, item } = {}) {
      const center = ctx.state.hood?.center;
      if (!center?.uid || !node?.uid) return [];
      if (node.kind !== "page" && node.kind !== "block") return [];
      if (node.style === "board") return [];
      if (Array.isArray(node.evidence) && node.evidence[0] !== item) return [];
      return [{
        title: "Add another relation…",
        run: () => open({
          owner: { uid: center.uid, kind: center.kind === "block" ? "block" : "page", title: center.title },
          target: { uid: node.uid, kind: node.kind, title: node.title },
          anchor: ctx.state.nodeEls?.get?.(node.uid) ?? null,
        }),
      }];
    },

    onEscape() {
      if (handleDrag) {
        const active = handleDrag.active;
        endHandleDrag();
        if (active) return true;
      }
      if (!isOpen()) return false;
      if (state.newWordOpen && (!state.side || wordsForSide(state.side, currentOntology()).length > 0)) {
        state.newWordOpen = false;
        state.newWordError = "";
        renderNewWordBox();
        reposition();
        return true;
      }
      if (state.allWordsOpen && state.side) {
        state.allWordsOpen = false;
        wordSearchInput.value = "";
        renderAllWords();
        reposition();
        return true;
      }
      close({ restoreFocus: true });
      return true;
    },

    onClose() {
      endHandleDrag();
      close();
      titleCache = null;
    },

    onNavigate({ changed } = {}) {
      if (changed) {
        endHandleDrag();
        close();
      }
    },
  };
}

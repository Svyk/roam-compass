import { isReadOnlyAttribute } from "../model/neighborhood.js";
import { ROLE_SIDES, SIDE_LABELS, readWords } from "../model/words.js";
import { readCompassSettings } from "../settings.js";

function luminance(color) {
  const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(color ?? "");
  if (!match) return null;
  const [r, g, b] = match.slice(1, 4).map((value) => {
    const channel = Number(value) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function sampleBodyTheme(element) {
  if (!element || typeof globalThis.getComputedStyle !== "function" || !globalThis.document?.body) return;
  try {
    const body = globalThis.getComputedStyle(globalThis.document.body);
    let paper = body.backgroundColor;
    if (!paper || paper === "transparent" || paper === "rgba(0, 0, 0, 0)") {
      paper = globalThis.getComputedStyle(globalThis.document.documentElement).backgroundColor;
    }
    if (paper && paper !== "transparent" && paper !== "rgba(0, 0, 0, 0)") {
      element.style.setProperty("--compass-paper", paper);
    }
    if (body.color) element.style.setProperty("--compass-ink", body.color);
    const light = luminance(paper);
    element.dataset.tone = light != null && light < 0.35 ? "dark" : "light";
  } catch {
    // Fallback to default CSS tokens.
  }
}

function findAnchorElement(doc, blockUid) {
  const active = doc.activeElement;
  if (
    active
    && (active.tagName === "TEXTAREA" || active.tagName === "INPUT" || active.isContentEditable === true)
    && !active.closest?.(".rm-command-palette")
  ) {
    return active;
  }
  const textarea = doc.querySelector?.("textarea.rm-block-input");
  if (textarea) return textarea;
  if (blockUid && typeof doc.querySelector === "function") {
    const escaped = typeof globalThis.CSS?.escape === "function"
      ? globalThis.CSS.escape(blockUid)
      : String(blockUid).replace(/["\\]/g, "\\$&");
    return doc.querySelector(`[data-block-uid="${escaped}"]`)
      ?? doc.querySelector(`[id$="${escaped}"]`)
      ?? null;
  }
  return null;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

export function createWordPicker({ extensionAPI, host, lifecycle } = {}) {
  let pickerEl = null;
  let toastEl = null;
  let toastTimer = null;
  let activeListeners = [];
  let session = null;

  function clearToast() {
    if (toastTimer != null) {
      globalThis.clearTimeout(toastTimer);
      toastTimer = null;
    }
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }

  function showToast(message) {
    const doc = globalThis.document;
    if (!doc?.body || typeof doc.createElement !== "function") return;
    clearToast();
    const node = doc.createElement("div");
    node.className = "compass-roam-toast compass-panel";
    node.setAttribute("role", "status");
    node.textContent = message;
    sampleBodyTheme(node);
    doc.body.append(node);
    toastEl = node;
    toastTimer = globalThis.setTimeout(() => {
      clearToast();
    }, 3500);
  }

  function addTrackedListener(target, type, handler, options) {
    if (!target?.addEventListener) return;
    target.addEventListener(type, handler, options);
    activeListeners.push({ target, type, handler, options });
  }

  function detachAllListeners() {
    for (const item of activeListeners.splice(0)) {
      try {
        item.target.removeEventListener(item.type, item.handler, item.options);
      } catch {
        // Ignore teardown failures on detached nodes.
      }
    }
  }

  function close({ restoreFocus = false } = {}) {
    const prev = session;
    session = null;
    detachAllListeners();
    if (pickerEl) {
      pickerEl.remove();
      pickerEl = null;
    }
    if (restoreFocus && prev) {
      if (typeof host?.setBlockFocus === "function") {
        void host.setBlockFocus(prev.blockUid, { windowId: prev.windowId, cursor: prev.savedCursor });
      }
      if (prev.anchorEl?.isConnected && typeof prev.anchorEl.focus === "function") {
        prev.anchorEl.focus({ preventScroll: true });
      }
    }
  }

  function writableRelationWords() {
    let settings = {};
    try {
      if (extensionAPI?.settings?.get) settings = readCompassSettings(extensionAPI);
    } catch {
      settings = {};
    }
    return readWords(settings).filter(
      (word) => ROLE_SIDES.includes(word.side) && !isReadOnlyAttribute(word.name),
    );
  }

  function open() {
    const doc = globalThis.document;
    if (!doc?.body || typeof doc.createElement !== "function") return false;
    close();

    const focused = typeof host?.focusedBlockLocation === "function"
      ? host.focusedBlockLocation()
      : (host?.focusedBlock?.() ? { blockUid: host.focusedBlock(), windowId: null } : null);
    if (!focused?.blockUid) {
      showToast("Put the cursor in a block first.");
      return false;
    }

    const anchorEl = findAnchorElement(doc, focused.blockUid);
    const savedCursor = Number.isFinite(anchorEl?.selectionEnd) ? anchorEl.selectionEnd : null;
    const allWords = writableRelationWords();
    let visibleItems = [];
    let activeIndex = 0;

    const el = (tag, cls, text) => {
      const node = doc.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      return node;
    };

    const picker = el("div", "compass-word-picker compass-panel");
    picker.setAttribute("role", "dialog");
    picker.setAttribute("aria-label", "Insert relation word");
    sampleBodyTheme(picker);

    const input = el("input", "compass-wp-input");
    input.type = "text";
    input.autocomplete = "off";
    input.placeholder = "Insert relation word";
    input.setAttribute("aria-label", "Filter relation words");

    const list = el("div", "compass-wp-list");
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", "Relation words");

    const footer = el(
      "div",
      "compass-wp-footer",
      "Enter: on block · Shift+Enter: on page · Esc: cancel",
    );

    picker.append(input, list, footer);
    doc.body.append(picker);
    pickerEl = picker;
    session = {
      blockUid: focused.blockUid,
      windowId: focused.windowId ?? null,
      anchorEl,
      savedCursor,
    };

    function markActive() {
      const rows = [...list.querySelectorAll(".compass-wp-item")];
      rows.forEach((row, index) => {
        const active = index === activeIndex;
        row.classList.toggle("compass-wp-item-active", active);
        row.setAttribute("aria-selected", active ? "true" : "false");
      });
      rows[activeIndex]?.scrollIntoView?.({ block: "nearest" });
    }

    function renderList(rawQuery) {
      const q = String(rawQuery ?? "").trim().toLowerCase();
      const matched = allWords.filter((word) => {
        if (!q) return true;
        return word.name.toLowerCase().includes(q)
          || word.partner.toLowerCase().includes(q)
          || word.label.toLowerCase().includes(q)
          || word.description.toLowerCase().includes(q)
          || (SIDE_LABELS[word.side] ?? "").toLowerCase().includes(q);
      });

      list.replaceChildren();
      visibleItems = [];
      activeIndex = 0;

      if (!matched.length) {
        list.append(el("div", "compass-wp-empty", "No matching relation words."));
        return;
      }

      for (const side of ROLE_SIDES) {
        const group = matched.filter((word) => word.side === side);
        if (!group.length) continue;
        list.append(el("div", "compass-wp-group-label", SIDE_LABELS[side]));
        for (const word of group) {
          const itemIndex = visibleItems.length;
          visibleItems.push(word);
          const btn = el("button", "compass-wp-item");
          btn.type = "button";
          btn.dataset.index = String(itemIndex);
          btn.dataset.word = word.name;
          btn.dataset.side = word.side;
          btn.setAttribute("role", "option");
          btn.setAttribute("aria-selected", itemIndex === 0 ? "true" : "false");
          if (itemIndex === 0) btn.classList.add("compass-wp-item-active");

          const main = el("div", "compass-wp-main");
          main.append(el("span", "compass-wp-name", word.name));
          if (word.label && word.label.toLowerCase() !== word.name.toLowerCase()) {
            main.append(el("span", "compass-wp-label", word.label));
          }
          if (word.partner) {
            main.append(el("span", "compass-wp-partner", `↔ ${word.partner}`));
          }
          btn.append(main);
          if (word.description) {
            btn.append(el("div", "compass-wp-desc", word.description));
          }
          list.append(btn);
        }
      }
    }

    async function choose(word, mode) {
      const current = session;
      if (!word || !current) return;
      close({ restoreFocus: false });
      if (typeof host?.insertRelationWord !== "function") return;
      const result = await host.insertRelationWord({
        mode,
        word: word.name,
        blockUid: current.blockUid,
        windowId: current.windowId,
      });
      if (!result?.ok) {
        showToast("Could not insert that relation word.");
      }
    }

    renderList("");

    // Position near the focused textarea/block, clamped inside the viewport.
    const vw = globalThis.innerWidth || 1200;
    const vh = globalThis.innerHeight || 800;
    const pw = picker.offsetWidth || 340;
    const ph = picker.offsetHeight || 280;
    let left = Math.round((vw - pw) / 2);
    let top = Math.round(Math.max(48, (vh - ph) / 3));
    if (anchorEl && typeof anchorEl.getBoundingClientRect === "function") {
      const rect = anchorEl.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        left = clamp(Math.round(rect.left), 8, Math.max(8, vw - pw - 8));
        const below = Math.round(rect.bottom + 6);
        const above = Math.round(rect.top - ph - 6);
        top = below + ph <= vh - 8 ? below : clamp(above >= 8 ? above : below, 8, Math.max(8, vh - ph - 8));
      }
    }
    picker.style.left = `${left}px`;
    picker.style.top = `${top}px`;

    addTrackedListener(input, "input", () => {
      renderList(input.value);
    });
    addTrackedListener(picker, "keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        if (!visibleItems.length) return;
        activeIndex = (activeIndex + 1) % visibleItems.length;
        markActive();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        if (!visibleItems.length) return;
        activeIndex = (activeIndex - 1 + visibleItems.length) % visibleItems.length;
        markActive();
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        const chosen = visibleItems[activeIndex];
        if (chosen) void choose(chosen, event.shiftKey ? "page" : "block");
      }
    });
    addTrackedListener(list, "mousedown", (event) => {
      event.preventDefault();
    });
    addTrackedListener(list, "click", (event) => {
      const row = event.target?.closest?.(".compass-wp-item");
      if (!row) return;
      const index = Number(row.dataset.index);
      if (Number.isInteger(index) && visibleItems[index]) {
        void choose(visibleItems[index], event.shiftKey ? "page" : "block");
      }
    });
    addTrackedListener(doc, "pointerdown", (event) => {
      if (pickerEl && !pickerEl.contains(event.target)) {
        close({ restoreFocus: false });
      }
    }, true);

    input.focus?.({ preventScroll: true });
    return true;
  }

  function dispose() {
    close({ restoreFocus: false });
    clearToast();
  }

  lifecycle?.add?.(dispose);

  return {
    open,
    close,
    isOpen: () => Boolean(pickerEl),
    dispose,
  };
}

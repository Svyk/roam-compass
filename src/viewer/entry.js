// Standalone offline reader entry point (bundled into viewer.js).
// Mounts Compass full-window over the read-only static host from the inline JSON pack.

import { createLifecycle } from "../lifecycle.js";
import { SETTING_IDS, initializeSettings } from "../settings.js";
import { isValidView } from "../model/views.js";
import { mountOverlay } from "../view/overlay.js";
import { createStaticHost } from "./static-host.js";

const VALID_THEMES = new Set(["auto", "light", "dark"]);
const THEME_CYCLE = ["auto", "light", "dark"];
const THEME_LABELS = { auto: "Auto", light: "Light", dark: "Dark" };

function createMemoryExtensionAPI(pack) {
  const values = new Map();
  const s = pack?.settings && typeof pack.settings === "object" ? pack.settings : {};

  const setIfDefined = (id, val) => {
    if (val !== undefined) values.set(id, val);
  };

  setIfDefined(SETTING_IDS.north, s.parent);
  setIfDefined(SETTING_IDS.south, s.child);
  setIfDefined(SETTING_IDS.west, s.friend);
  setIfDefined(SETTING_IDS.east, s.challenger);
  setIfDefined(SETTING_IDS.previous, s.previous);
  setIfDefined(SETTING_IDS.next, s.next);
  setIfDefined(SETTING_IDS.hidden, s.hidden);
  setIfDefined(SETTING_IDS.words, s.words ? JSON.stringify(s.words) : undefined);
  setIfDefined(SETTING_IDS.typeAttribute, s.typeAttribute);
  setIfDefined(SETTING_IDS.typeStyles, s.typeStyles ? JSON.stringify(s.typeStyles) : undefined);
  setIfDefined(SETTING_IDS.links, s.links);
  setIfDefined(SETTING_IDS.mentions, s.mentions);
  setIfDefined(SETTING_IDS.emptyPages, s.emptyPages);
  setIfDefined(SETTING_IDS.blocks, s.blocks);
  setIfDefined(SETTING_IDS.linksSide, s.linksSide);
  setIfDefined(SETTING_IDS.sideSizes, s.sideSizes ? JSON.stringify(s.sideSizes) : undefined);
  setIfDefined(SETTING_IDS.hiddenHere, s.hiddenHere ? JSON.stringify(s.hiddenHere) : undefined);
  setIfDefined(SETTING_IDS.trailStrip, s.trailStrip);
  setIfDefined(SETTING_IDS.layoutDensity, s.layoutDensity);
  setIfDefined(SETTING_IDS.layoutNorthColumns, s.layoutNorthColumns != null ? String(s.layoutNorthColumns) : undefined);
  setIfDefined(SETTING_IDS.layoutSouthColumns, s.layoutSouthColumns != null ? String(s.layoutSouthColumns) : undefined);
  setIfDefined(SETTING_IDS.layoutNodeWidth, s.layoutNodeWidth != null ? String(s.layoutNodeWidth) : undefined);
  setIfDefined(SETTING_IDS.layoutWrap, s.layoutWrap);
  setIfDefined(SETTING_IDS.layoutEdges, s.layoutEdges);
  setIfDefined(SETTING_IDS.siblings, s.siblings);
  setIfDefined(SETTING_IDS.badges, s.badges);
  setIfDefined(SETTING_IDS.skipEmptyDays, s.skipEmptyDays);
  setIfDefined(SETTING_IDS.onThisDay, s.onThisDay);
  setIfDefined(SETTING_IDS.doneTasks, s.doneTasks);
  setIfDefined(SETTING_IDS.weekFormat, s.weekFormat);
  setIfDefined(SETTING_IDS.monthFormat, s.monthFormat);
  setIfDefined(SETTING_IDS.weekStart, s.weekStart);
  setIfDefined(SETTING_IDS.maxZone, s.maxPerZone != null ? String(s.maxPerZone) : undefined);
  setIfDefined(SETTING_IDS.sort, s.sort);
  setIfDefined(SETTING_IDS.labels, s.labels);
  setIfDefined(SETTING_IDS.hoverDim, s.hoverDim);
  setIfDefined(SETTING_IDS.flip, s.flip);
  setIfDefined(SETTING_IDS.oneSided, s.oneSided);
  setIfDefined(SETTING_IDS.group, s.group);
  setIfDefined(SETTING_IDS.expanded, s.expanded);
  setIfDefined(SETTING_IDS.crossLinks, s.crossLinks);
  setIfDefined(SETTING_IDS.mindmapDirection, s.mindmapDirection);
  setIfDefined(SETTING_IDS.mindmapGenerations, s.mindmapGenerations != null ? String(s.mindmapGenerations) : undefined);
  setIfDefined(SETTING_IDS.filterReflow, s.filterReflow);
  setIfDefined(SETTING_IDS.facetsPreset, s.facetsPreset);
  setIfDefined(SETTING_IDS.facetsPresets, s.facetsPresets);
  setIfDefined(SETTING_IDS.lenses, s.lenses);

  // Reader defaults: no Roam sidecar, no missing periodic pins, guide already seen.
  values.set(SETTING_IDS.sidecar, false);
  values.set(SETTING_IDS.follow, false);
  values.set(SETTING_IDS.drawings, false);
  values.set(SETTING_IDS.boards, false);
  values.set(SETTING_IDS.relatedDrawings, false);
  values.set(SETTING_IDS.pinToday, false);
  values.set(SETTING_IDS.pinWeek, false);
  values.set(SETTING_IDS.pinMonth, false);
  values.set(SETTING_IDS.guideSeen, true);
  values.set(SETTING_IDS.pins, Array.isArray(pack?.pins) ? pack.pins : []);

  return {
    settings: {
      canSet: true,
      get(id) {
        return values.has(id) ? values.get(id) : null;
      },
      async set(id, value) {
        values.set(id, value);
      },
      panel: { async create() {} },
    },
    ui: {
      commandPalette: {
        async addCommand() {},
        async removeCommand() {},
      },
    },
  };
}

export function parseReaderHash(hash) {
  const raw = String(hash ?? "").replace(/^#/, "");
  if (!raw) return {};
  const params = new URLSearchParams(raw);
  const page = params.get("page") || "";
  const view = params.get("view") || "";
  const preset = params.get("preset") || "";
  const theme = params.get("theme") || "";
  return {
    ...(page ? { page } : {}),
    ...(isValidView(view) ? { view } : {}),
    ...(preset ? { preset } : {}),
    ...(VALID_THEMES.has(theme) ? { theme } : {}),
  };
}

export function formatReaderHash({ page, view, preset } = {}) {
  const params = new URLSearchParams();
  if (page) params.set("page", page);
  if (isValidView(view)) params.set("view", view);
  if (view === "facets" && preset) params.set("preset", preset);
  const text = params.toString();
  return text ? `#${text}` : "";
}

function readEmbeddedPack() {
  const el = document.getElementById("compass-pack");
  if (!el) return null;
  try {
    return JSON.parse(el.textContent || "null");
  } catch (error) {
    console.error("[compass-reader] invalid pack", error);
    return null;
  }
}

async function bootReader() {
  const pack = readEmbeddedPack();
  if (!pack || !Array.isArray(pack.pages) || pack.pages.length === 0) {
    const msg = document.createElement("p");
    msg.className = "compass-noscript";
    msg.textContent = "This export file contains no pages.";
    document.body.append(msg);
    return;
  }

  const host = createStaticHost(pack);
  const lifecycle = createLifecycle();
  const extensionAPI = createMemoryExtensionAPI(pack);
  await initializeSettings(extensionAPI);
  await extensionAPI.settings.set(SETTING_IDS.calendar, host.hasDailyPages());

  const hashInit = parseReaderHash(window.location.hash);
  const initialView = hashInit.view || (isValidView(pack.reader?.startView) ? pack.reader.startView : "compass");
  await extensionAPI.settings.set(SETTING_IDS.view, initialView);
  if (hashInit.preset) {
    await extensionAPI.settings.set(SETTING_IDS.facetsPreset, hashInit.preset);
  }

  let themeMode = hashInit.theme || (VALID_THEMES.has(pack.reader?.theme) ? pack.reader.theme : "auto");
  const mediaQuery = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

  const resolveTone = (mode) => {
    if (mode === "dark") return "dark";
    if (mode === "light") return "light";
    return mediaQuery?.matches ? "dark" : "light";
  };

  let overlay = null;
  let themeBtn = null;
  let syncingHash = false;

  const applyTheme = (mode) => {
    themeMode = VALID_THEMES.has(mode) ? mode : "auto";
    const tone = resolveTone(themeMode);
    document.documentElement.dataset.compassTheme = tone;
    document.documentElement.style.backgroundColor = tone === "dark" ? "#182026" : "#fbfbfa";
    document.documentElement.style.color = tone === "dark" ? "#f5f8fa" : "#182026";
    document.body.style.backgroundColor = tone === "dark" ? "#182026" : "#fbfbfa";
    document.body.style.color = tone === "dark" ? "#f5f8fa" : "#182026";
    const root = overlay?.ctx?.dom?.root;
    if (root) {
      root.dataset.tone = tone;
      root.style.setProperty("--compass-paper", tone === "dark" ? "#182026" : "#fbfbfa");
      root.style.setProperty("--compass-ink", tone === "dark" ? "#f5f8fa" : "#182026");
    }
    if (themeBtn) {
      const label = `Theme: ${THEME_LABELS[themeMode]}`;
      themeBtn.title = `${label} (click to switch)`;
      themeBtn.setAttribute("aria-label", label);
      const textSpan = themeBtn.querySelector(".compass-reader-theme-label");
      if (textSpan) textSpan.textContent = THEME_LABELS[themeMode];
    }
  };

  applyTheme(themeMode);

  if (mediaQuery) {
    const onMedia = () => {
      if (themeMode === "auto") applyTheme("auto");
    };
    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", onMedia);
      lifecycle.add(() => mediaQuery.removeEventListener("change", onMedia));
    }
  }

  overlay = mountOverlay({ extensionAPI, lifecycle, host, standalone: true });
  applyTheme(themeMode);

  // Add a compact theme switch button to the bar.
  if (overlay?.ctx?.addBarButton && overlay?.ctx?.button) {
    themeBtn = overlay.ctx.button("compass-reader-theme", "", `Theme: ${THEME_LABELS[themeMode]}`);
    themeBtn.append(
      overlay.ctx.iconSpan("contrast"),
      overlay.ctx.el("span", "compass-reader-theme-label", THEME_LABELS[themeMode]),
    );
    lifecycle.event(themeBtn, "click", () => {
      const idx = THEME_CYCLE.indexOf(themeMode);
      applyTheme(THEME_CYCLE[(idx + 1) % THEME_CYCLE.length]);
    });
    overlay.ctx.addBarButton(themeBtn, "end");
  }

  const syncHashFromState = () => {
    if (syncingHash) return;
    const page = overlay?.ctx?.state?.current || "";
    const curView = overlay?.features?.get?.("views")?.current?.() ?? { view: initialView, preset: "" };
    const nextHash = formatReaderHash({ page, view: curView.view, preset: curView.preset });
    if (!nextHash || window.location.hash === nextHash) return;
    syncingHash = true;
    try {
      window.history?.replaceState?.(null, "", nextHash);
    } catch {
      window.location.hash = nextHash;
    } finally {
      syncingHash = false;
    }
  };

  // Register a tiny feature hook to keep the URL hash synced with page & view changes.
  overlay.features.add({
    name: "reader-hash",
    onNavigate() { syncHashFromState(); },
    afterRender() { syncHashFromState(); },
  });

  lifecycle.event(window, "hashchange", () => {
    if (syncingHash) return;
    const parsed = parseReaderHash(window.location.hash);
    if (parsed.theme) applyTheme(parsed.theme);
    const views = overlay?.features?.get?.("views");
    if (parsed.view && views?.current?.()?.view !== parsed.view) {
      void views?.set?.(parsed.view, parsed.preset || undefined);
    }
    if (parsed.page && host.entity(parsed.page) && parsed.page !== overlay?.ctx?.state?.current) {
      overlay.focusUid(parsed.page);
    }
  });

  const startUid = (hashInit.page && host.entity(hashInit.page) ? hashInit.page : null)
    || (pack.reader?.startUid && host.entity(pack.reader.startUid) ? pack.reader.startUid : null)
    || pack.pages[0].uid;

  if (pack.reader?.title) document.title = pack.reader.title;
  overlay.focusUid(startUid, { record: false });
  overlay.hideResults();
  syncHashFromState();

  window.CompassReader = Object.freeze({
    overlay,
    host,
    pack,
    setTheme: applyTheme,
    getTheme: () => ({ mode: themeMode, tone: resolveTone(themeMode) }),
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { void bootReader(); }, { once: true });
  } else {
    void bootReader();
  }
}

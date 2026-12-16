import { topicRefUid, uidFromHash } from "../host.js";
import { attributeForRole, buildNeighborhood, createPlexusOpener, DROP_ROLE, drawingLinkEdges, inverseRole, isDrawingLike, plexusKind, plexusRegionLabels } from "../model/neighborhood.js";
import { boardPlan, cardPlan, connectionEdges, openArgs, showBoardPlan } from "../model/boards.js";
import { layout, sideAt } from "../model/layout.js";
import { arrangeMenu } from "../model/menu.js";
import { formatCount } from "../model/count.js";
import { rankDrawings } from "../model/related.js";
import { crossEdges, hiddenUids, isEmptyPage, urlGroups } from "../model/batch7.js";
import { factsFor } from "../model/facts.js";
import { emptyQueryRows, rankTitles } from "../model/search.js";
import { parseAttribute } from "../model/text.js";
import { edgeSideFor, edgeTooltipText, hueFor, iconFor, isHue, periodicKind } from "../model/types.js";
import { canRenameNode, linkTextForNode, renameReasonMessage } from "../model/peek.js";
import { readCompassSettings, SETTING_IDS, writeSetting } from "../settings.js";
import { copyText } from "./clipboard.js";
import { createFeatures } from "./features.js";
import { FEATURES } from "./features/index.js";
import { markHover } from "./hover-dim.js";
import { fillLabel } from "./label.js";
import { createWordPicker } from "./word-picker.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const SIDE_NAME = { north: "Parents", south: "Children", west: "Friends", east: "Challengers", siblings: "Siblings" };
const ZONE_ADD_LABEL = { north: "Add a parent", south: "Add a child", west: "Add a friend", east: "Add a challenger" };
const ENTER_FROM = { north: [0, -36], south: [0, 36], west: [-36, 0], east: [36, 0], siblings: [36, 0] };
const CLICK_DELAY = 230;
const HISTORY_CAP = 100;
const THUMB_WIDTH = 160;
const HOVER_WIDTH = 480;
const BLOCK_REF = /^\(\(([^)]+)\)\)$/;
const PAGE_REF = /^\[\[(.+)\]\]$/;

function plexus() {
  const api = globalThis.window?.RoamPlexus;
  return api && api.apiVersion >= 1 ? api : null;
}

function diagramApi() {
  const api = globalThis.window?.PlexusDiagram;
  return api && typeof api.boardsWith === "function" ? api : null;
}

function asBlocks(value) {
  if (Array.isArray(value)) return value;
  return value && typeof value === "object" ? [value] : [];
}

function readConnectionChildren(boardUid) {
  const pull = globalThis.roamAlphaAPI?.data?.pull;
  if (typeof pull !== "function" || !boardUid) return [];
  let raw = null;
  try {
    raw = pull("[:block/uid {:block/children [:block/uid :block/string {:block/children [:block/uid :block/string]}]}]", [":block/uid", boardUid]);
  } catch {
    return [];
  }
  const out = [];
  for (const child of asBlocks(raw?.[":block/children"])) {
    out.push(child);
    for (const grand of asBlocks(child?.[":block/children"])) out.push(grand);
  }
  return out;
}

// The card block is the ref it stands for: ((uid)) or [[Page]]. The title is what a page-ref edge names.
function embeddedTarget(uid) {
  const pull = globalThis.roamAlphaAPI?.data?.pull;
  if (typeof pull !== "function" || !uid) return "";
  let raw = null;
  try { raw = pull("[:block/string]", [":block/uid", uid]); } catch { raw = null; }
  const text = String(raw?.[":block/string"] ?? "").trim();
  const block = /^\(\(([^)]+)\)\)$/.exec(text);
  if (block) return block[1];
  const page = /^(?:#)?\[\[(.+)\]\]$/.exec(text);
  return page ? page[1] : "";
}

const REASONS = {
  changed: "That block changed in Roam. Compass reloaded it; try again.",
  "missing-value": "That value is no longer in its block. Compass reloaded.",
  "read-only": "That attribute belongs to another plugin. Compass does not rewrite it.",
  "text-value": "That value is text, not a link. Nothing to move.",
  "no-parent": "Compass could not find where to put the new block.",
  "no-uid": "Roam did not hand out a new block uid.",
  locked: "Another Roam tab is writing this block.",
  missing: "The source block is gone. Compass reloaded.",
  same: "It is already on that side.",
  forbidden: "Refused a write that touched derived attribute data.",
  unverified: "The block was saved, but the relation did not read back as expected. Check the block in Roam.",
};

function guard(work) {
  return (...args) => {
    try {
      Promise.resolve(work(...args)).catch((error) => console.error("[compass]", error));
    } catch (error) {
      console.error("[compass]", error);
    }
  };
}

export function isPaletteChord(event) {
  const key = event?.key;
  if (typeof key !== "string" || key.toLowerCase() !== "p") return false;
  return (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey;
}

export async function registerCommands({ extensionAPI, lifecycle, host, view }) {
  const palette = extensionAPI?.ui?.commandPalette;
  if (!palette?.addCommand || !palette?.removeCommand) throw new TypeError("A command palette is required");
  const paletteCommands = [
    { label: "Compass: Open", callback: guard(() => view.toggle()) },
    { label: "Compass: Focus page", callback: guard(() => view.focusPage()) },
    { label: "Compass: Focus block", callback: guard(() => view.focusBlock()) },
    { label: "Compass: Mind Map", callback: guard(() => view.openView("mindmap")) },
    { label: "Compass: Facets", callback: guard(() => view.openView("facets")) },
    { label: "Compass: Wander", callback: guard(() => view.openWander()) },
    { label: "Compass: Insert relation word", callback: guard(() => view.openWordPicker()) },
  ];
  let paletteOn = false;
  const enablePalette = () => {
    if (paletteOn || lifecycle.disposed) return;
    paletteOn = true;
    for (const command of paletteCommands) {
      const added = palette.addCommand(command);
      if (added?.then) added.catch((error) => console.error("[compass] command", error));
    }
  };
  const disablePalette = () => {
    if (!paletteOn) return;
    paletteOn = false;
    for (const command of paletteCommands) {
      try { palette.removeCommand({ label: command.label }); } catch { /* already gone */ }
    }
  };
  const releaseIfClosed = () => {
    if (!paletteOn || document.querySelector(".rm-command-palette")) return;
    disablePalette();
  };
  const doc = globalThis.document;
  if (typeof doc?.addEventListener !== "function") {
    enablePalette();
  } else {
    lifecycle.event(doc, "keydown", (event) => {
      if (isPaletteChord(event)) enablePalette();
    }, true);
    lifecycle.event(doc, "keyup", () => {
      if (paletteOn) setTimeout(releaseIfClosed, 0);
    }, true);
    lifecycle.event(doc, "pointerup", () => {
      if (paletteOn) setTimeout(releaseIfClosed, 0);
    }, true);
  }
  lifecycle.add(disablePalette);
  const menu = host.blockContextMenu?.();
  if (menu?.addCommand && menu?.removeCommand) {
    await lifecycle.command(menu, {
      label: "Compass: Focus block",
      callback: guard((info) => view.focusBlock(info?.["block-uid"])),
    });
    await lifecycle.command(menu, {
      label: "Compass: Relation word…",
      callback: guard((info) => view.openRelationWord(info?.["block-uid"])),
    });
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(className, text, label) {
  const node = el("button", className, text);
  node.type = "button";
  if (label) {
    node.title = label;
    node.setAttribute("aria-label", label);
  }
  return node;
}

function iconSpan(name, extraClass = "") {
  const span = el("span", `bp3-icon bp3-icon-${name}${extraClass ? ` ${extraClass}` : ""}`);
  span.setAttribute("aria-hidden", "true");
  return span;
}

function iconButton(className, iconName, label) {
  const node = button(className, "", label);
  node.append(iconSpan(iconName));
  return node;
}

function applyHue(element, hue) {
  if (!element) return;
  if (hue) {
    element.classList.add("compass-hued");
    element.dataset.hue = hue;
  } else {
    element.classList.remove("compass-hued");
    delete element.dataset.hue;
  }
}

function barSep(foldable = false) {
  const sep = el("span", foldable ? "compass-bar-sep compass-bar-foldable" : "compass-bar-sep");
  sep.setAttribute("aria-hidden", "true");
  return sep;
}

function svg(tag, className) {
  const node = document.createElementNS(SVG_NS, tag);
  if (className) node.setAttribute("class", className);
  return node;
}

function visibleRows(rows, open) {
  const shown = [];
  const visible = new Set();
  for (const row of rows ?? []) {
    if (row.parentUid && (!visible.has(row.parentUid) || !open.has(row.parentUid))) continue;
    visible.add(row.uid);
    shown.push(row);
  }
  return shown;
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function curve(sx, sy, ex, ey, vertical) {
  const c1 = vertical ? [sx, sy + (ey - sy) / 2] : [sx + (ex - sx) / 2, sy];
  const c2 = vertical ? [ex, ey - (ey - sy) / 2] : [ex - (ex - sx) / 2, ey];
  return {
    d: `M${sx},${sy} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${ex},${ey}`,
    mid: [(sx + 3 * c1[0] + 3 * c2[0] + ex) / 8, (sy + 3 * c1[1] + 3 * c2[1] + ey) / 8],
  };
}

function straightLine(sx, sy, ex, ey) {
  return {
    d: `M${sx},${sy} L${ex},${ey}`,
    mid: [(sx + ex) / 2, (sy + ey) / 2],
  };
}

function luminance(color) {
  const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(color ?? "");
  if (!match) return null;
  const [r, g, b] = match.slice(1, 4).map((value) => {
    const channel = Number(value) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function describe(item, titleOf) {
  if (item.kind === "typed") {
    const labels = item.labels?.length ? ` (${item.labels.join(", ")})` : "";
    return item.direction === "out"
      ? `${item.attribute}:: on the center${labels}`
      : `${item.attribute}:: on this node, pointing at the center${labels}`;
  }
  if (item.kind === "link") return "Linked from a block in the center's outline";
  if (item.kind === "mention") return "Links to the center from a block here";
  if (item.kind === "structural") {
    if (item.note === "namespace") return "Namespace";
    if (item.note === "day") return "Adjacent daily note";
    if (item.note === "nearest-prev-day") return "Nearest earlier day with notes";
    if (item.note === "nearest-next-day") return "Nearest later day with notes";
    if (item.note === "year-ago") return "Same date one year earlier";
    if (item.note === "week-of-day") return "Week containing this day";
    if (item.note === "month-of-day") return "Month containing this day";
    if (item.note === "year-of-month") return "Year containing this month";
    if (item.note === "day-in-week") return "Daily note in this week";
    if (item.note === "week-in-month") return "Week in this month";
    if (item.note === "day-in-month") return "Daily note in this month";
    if (item.note === "month-in-year") return "Month in this year";
    if (item.note === "page") return "The page this block is on";
    if (item.note === "drawing on page") return "A drawing on this page";
    return "The block this block sits under";
  }
  if (item.attribute) return `Shares ${item.attribute}:: under ${titleOf(item.via) || "a parent"}`;
  if (item.note === "mentioned together") return "Mentioned in the same block";
  return item.note === "sibling block" ? "Sibling block" : "Same namespace";
}

const TYPING_SELECTOR = 'input, textarea, select, [contenteditable="true"]';
const RELOAD_DELAY_MS = 300;
const BOARD_LOOKUP_MS = 400;
const BOARD_CACHE_CAP = 200;
const BOARD_THUMB_MS = 250;
const BOARD_THUMB_CAP = 60;
const BOARD_HOVER_CAP = 20;
const RELOAD_TYPING_DELAY_MS = 800;

function isTypingTarget(target) {
  return typeof target?.matches === "function" && target.matches(TYPING_SELECTOR);
}

export function isRoamBlockEditor(element) {
  if (!element) return false;
  if (typeof element.matches === "function") return element.matches("textarea.rm-block-input");
  const tag = String(element.tagName ?? "").toUpperCase();
  if (tag !== "TEXTAREA") return false;
  if (element.classList?.contains) return element.classList.contains("rm-block-input");
  return String(element.className ?? "").split(/\s+/).includes("rm-block-input");
}

export function mountOverlay({ extensionAPI, lifecycle, host, standalone = false }) {
  const doc = globalThis.document;
  if (!doc?.body || typeof doc.createElement !== "function") {
    const view = {
      repullIfOpen() {},
      toggle() { return Promise.resolve(); },
      focusPage() { return Promise.resolve(); },
      focusBlock(uid) {
        view.focusUid(uid);
        return Promise.resolve();
      },
      openView() { return Promise.resolve(); },
      openWander() { return Promise.resolve(); },
      openRelationWord() { return Promise.resolve(); },
      openWordPicker() { return false; },
      focusUid() {},
      isOpen() { return false; },
      hideResults() {},
    };
    return {
      ...view,
      ctx: null,
      features: createFeatures(),
      installCommands: () => registerCommands({ extensionAPI, lifecycle, host, view }),
    };
  }
  return mountReal({ extensionAPI, lifecycle, host, standalone });
}

function mountReal({ extensionAPI, lifecycle, host, standalone = false }) {
  const canWrite = host?.can?.write !== false;
  const canSidebar = host?.can?.sidebar !== false;
  const canMount = host?.can?.mount !== false;
  const canBoards = host?.can?.boards !== false;
  const canDrawings = host?.can?.drawings !== false;
  const canOutline = canWrite || host?.hasText !== false;

  const root = el("div", "compass-root");
  if (standalone) root.classList.add("compass-standalone");
  root.hidden = true;
  root.setAttribute("role", standalone ? "application" : "dialog");
  root.setAttribute("aria-label", "Compass");

  const bar = el("div", "compass-bar");
  const backButton = iconButton("compass-back", "arrow-left", "Back (Alt+Left)");
  const forwardButton = iconButton("compass-forward", "arrow-right", "Forward (Alt+Right)");
  const find = el("div", "compass-find");
  const searchInput = el("input", "compass-search");
  searchInput.type = "search";
  searchInput.autocomplete = "off";
  searchInput.placeholder = "Find a page";
  searchInput.setAttribute("aria-label", "Find a page");
  const results = el("div", "compass-results compass-panel");
  results.hidden = true;
  results.setAttribute("role", "listbox");
  find.append(searchInput, results);

  const viewSeg = el("div", "compass-view-seg");
  viewSeg.setAttribute("role", "group");
  viewSeg.setAttribute("aria-label", "Canvas view");
  const viewSegButtons = new Map();
  for (const [viewId, viewLabel] of [["compass", "Compass"], ["mindmap", "Mind Map"], ["facets", "Facets"]]) {
    const segBtn = button("compass-view-seg-btn", viewLabel);
    segBtn.dataset.view = viewId;
    segBtn.setAttribute("aria-pressed", viewId === "compass" ? "true" : "false");
    viewSegButtons.set(viewId, segBtn);
    viewSeg.append(segBtn);
  }

  const sepViews = barSep(true);
  const sepDisplay = barSep(true);
  const labelsButton = iconButton("compass-labels compass-bar-foldable", "label", "Show Name:: labels");
  labelsButton.setAttribute("aria-pressed", "true");
  const sidecarButton = iconButton("compass-sidecar compass-bar-foldable", "column-layout", "Keep center open in right sidebar");
  sidecarButton.setAttribute("aria-pressed", "true");
  if (!canSidebar) sidecarButton.hidden = true;
  const sepCanvas = barSep(true);
  const pinButton = iconButton("compass-pin compass-bar-foldable", "pin", "Pin the center");
  pinButton.setAttribute("aria-pressed", "false");
  if (!canWrite) pinButton.hidden = true;
  const outlineButton = iconButton("compass-outline compass-bar-foldable", "list", "Expand the center into its blocks");
  outlineButton.setAttribute("aria-pressed", "false");
  if (!canOutline) outlineButton.hidden = true;
  const status = el("span", "compass-status");
  status.setAttribute("role", "status");
  const closeButton = iconButton("compass-close", "cross", "Close (Esc)");
  if (standalone) closeButton.hidden = true;
  bar.append(
    backButton, forwardButton,
    barSep(false),
    find,
    barSep(false),
    viewSeg,
    sepViews,
    sepDisplay,
    labelsButton, sidecarButton,
    sepCanvas,
    pinButton, outlineButton,
    status,
    closeButton,
  );

  const pinRow = el("div", "compass-pins");
  pinRow.hidden = true;
  const urls = el("div", "compass-urls");
  urls.hidden = true;

  const stage = el("div", "compass-stage");
  stage.tabIndex = 0;
  const world = el("div", "compass-world");
  const edgeLayer = svg("svg", "compass-edges");
  edgeLayer.setAttribute("width", "1");
  edgeLayer.setAttribute("height", "1");
  const empty = el("p", "compass-empty");
  empty.hidden = true;
  world.append(edgeLayer, empty);
  const hints = {};
  for (const side of ["north", "south", "west", "east"]) {
    const hint = el("div", `compass-hint compass-hint-${side}`);
    hint.dataset.side = side;
    hints[side] = hint;
    stage.append(hint);
  }
  const zoneAdds = {};
  for (const side of ["north", "south", "west", "east"]) {
    const add = iconButton(`compass-zone-add compass-zone-add-${side}`, "plus", ZONE_ADD_LABEL[side]);
    add.dataset.zone = side;
    if (!canWrite) add.hidden = true;
    zoneAdds[side] = add;
    stage.append(add);
  }
  const zoneCounts = {};
  for (const side of ["north", "south", "west", "east", "siblings"]) {
    const label = el("span", `compass-zone-count compass-zone-count-${side}`);
    label.hidden = true;
    zoneCounts[side] = label;
    stage.append(label);
  }
  const omittedNote = el("div", "compass-center-omitted");
  omittedNote.hidden = true;
  stage.append(omittedNote);
  stage.prepend(world);

  const menu = el("div", "compass-menu compass-panel");
  menu.hidden = true;
  menu.setAttribute("role", "menu");
  const details = el("div", "compass-details compass-panel");
  details.hidden = true;
  const edgeTip = el("div", "compass-edge-tip");
  edgeTip.hidden = true;
  edgeTip.setAttribute("role", "tooltip");
  const ghost = el("div", "compass-ghost");
  ghost.hidden = true;
  const hover = el("div", "compass-hover");
  hover.hidden = true;
  const related = el("div", "compass-related compass-panel");
  related.hidden = true;
  root.append(bar, pinRow, urls, stage, menu, details, edgeTip, ghost, hover, related);

  const features = createFeatures();
  const nodeEls = new Map();
  const chipEls = new Map();
  const timers = new Set();
  const back = [];
  const forward = [];
  const expandedZones = new Map();
  const openRows = new Map();
  let current = null;
  let snapshot = null;
  let hood = null;
  let openBoardUid = null;
  const boardCache = new Map();
  let boardTimer = null;
  let boardTimerUid = null;
  let shownBoards = [];
  const boardThumbWanted = new Set();
  const boardThumbMissed = new Set();
  let boardThumbTimer = null;
  const boardHoverUrls = new Map();
  let boardHoverEpoch = 0;
  let geometry = null;
  let settings = null;
  let nodeByUid = new Map();
  let panX = 0;
  let panY = 0;
  let zoom = 1;
  let autoFitted = false;
  let lastStageW = 0;
  let lastStageH = 0;
  let lastInset = null;
  let frameObserver = null;
  let stageObserver = null;
  let observedMain = null;
  let observedSidebar = null;
  let pointer = null;
  let suppressClick = false;
  let clickTimer = null;
  let reloadTimer = null;
  let statusTimer = null;
  let searchTimer = null;
  let titleCache = null;
  let recentCache = null;
  let activeResult = 0;
  const thumbUrls = new Map();
  const thumbRenderTried = new Set();
  let thumbRenderChain = Promise.resolve();
  let plexusOff = null;
  let plexusApi = null;
  let plexusFramePending = false;
  let followGen = 0;
  let compassNavUntil = 0;
  let hoverToken = 0;
  let hoverUid = null;
  let hoverUrl = null;
  let hoverNode = null;
  let hoverEdge = null;
  let hoverX = 0;
  let hoverY = 0;
  let lens = { pages: true, blocks: true, drawings: true, regions: true, keyword: "" };
  let customView = "";
  let emptyCounts = {};
  const pageAttrCache = new Map();
  const sessionPageAttrs = new Map();
  let linksMode = false;
  // One open can force the sidecar flag the next load already syncs. Not a new loop.
  let forceSidecar = false;
  const partUrls = new Set();
  const rawOpenInMain = typeof host?.openInMain === "function" ? host.openInMain.bind(host) : null;
  if (rawOpenInMain) {
    host.openInMain = (uid, kind) => {
      compassNavUntil = Date.now() + 800;
      return rawOpenInMain(uid, kind);
    };
  }

  function later(fn, ms) {
    const id = globalThis.setTimeout(() => {
      timers.delete(id);
      if (!lifecycle.disposed) fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function cancel(id) {
    if (id == null) return null;
    globalThis.clearTimeout(id);
    timers.delete(id);
    return null;
  }

  function frame(fn) {
    const raf = globalThis.requestAnimationFrame;
    if (typeof raf !== "function") return later(fn, 16);
    raf(() => {
      if (!lifecycle.disposed) fn();
    });
    return null;
  }

  function setStatus(text, sticky = false) {
    status.textContent = text || "";
    statusTimer = cancel(statusTimer);
    if (text && !sticky) statusTimer = later(() => { status.textContent = ""; }, 5000);
  }

  function readSettings() {
    try {
      return readCompassSettings(extensionAPI);
    } catch (error) {
      console.error("[compass] settings", error);
      return null;
    }
  }

  function titleOf(uid) {
    if (!uid) return "";
    if (uid === hood?.center?.uid) return hood.center.title;
    return nodeByUid.get(uid)?.title ?? "";
  }

  // ---- frame, theme, camera ----

  function sampleTheme() {
    if (standalone) {
      const explicit = document.documentElement.dataset.compassTheme;
      if (explicit === "dark" || explicit === "light") {
        root.dataset.tone = explicit;
        return;
      }
    }
    const body = getComputedStyle(document.body);
    let paper = body.backgroundColor;
    if (!paper || paper === "transparent" || paper === "rgba(0, 0, 0, 0)") {
      paper = getComputedStyle(document.documentElement).backgroundColor;
    }
    if (paper && paper !== "transparent" && paper !== "rgba(0, 0, 0, 0)") root.style.setProperty("--compass-paper", paper);
    if (body.color) root.style.setProperty("--compass-ink", body.color);
    const light = luminance(paper);
    root.dataset.tone = light != null && light < 0.35 ? "dark" : "light";
  }

  function syncFrameObservers() {
    if (!frameObserver) return;
    const main = document.querySelector(".roam-main");
    if (main !== observedMain) {
      if (observedMain) frameObserver.unobserve(observedMain);
      if (main) frameObserver.observe(main);
      observedMain = main || null;
    }
    const sidebar = document.getElementById("right-sidebar");
    if (sidebar !== observedSidebar) {
      if (observedSidebar) frameObserver.unobserve(observedSidebar);
      if (sidebar) frameObserver.observe(sidebar);
      observedSidebar = sidebar || null;
    }
  }

  function repositionAddPop() {
    features.get("add")?.reposition?.();
    features.get("peek")?.reposition?.();
  }

  function syncNarrow() {
    if (root.hidden || typeof root.getBoundingClientRect !== "function") return;
    const width = Math.round(root.getBoundingClientRect().width);
    root.classList.toggle("compass-narrow", width > 0 && width < 720);
  }

  function refitIfResized() {
    if (root.hidden || !geometry || typeof stage.getBoundingClientRect !== "function") return;
    syncNarrow();
    const rect = stage.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (!w || !h || (w === lastStageW && h === lastStageH)) return;
    lastStageW = w;
    lastStageH = h;
    if (autoFitted) fit(false);
    repositionAddPop();
  }

  function placeFrame(force = true) {
    if (standalone) {
      if (force || lastInset !== 0) {
        lastInset = 0;
        root.style.right = "0px";
      }
      syncNarrow();
      refitIfResized();
      repositionAddPop();
      return;
    }
    syncFrameObservers();
    const sidebar = document.getElementById("right-sidebar");
    const viewport = globalThis.innerWidth || 0;
    let inset = 0;
    if (sidebar?.getBoundingClientRect && viewport) {
      const width = sidebar.getBoundingClientRect().width;
      if (width > 48 && width < viewport * 0.6) inset = Math.round(width);
    }
    if (force || inset !== lastInset) {
      lastInset = inset;
      root.style.right = `${inset}px`;
    }
    syncNarrow();
    refitIfResized();
    repositionAddPop();
  }

  function applyCamera(glide = false) {
    world.classList.toggle("compass-glide", glide);
    world.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
    if (glide) later(() => world.classList.remove("compass-glide"), 320);
  }

  function fitPadding(rect) {
    if (customView || !rect?.width || !rect?.height) {
      return { left: 24, right: 24, top: 24, bottom: 24 };
    }
    let left = 48;
    let right = 48;
    let top = 48;
    let bottom = 48;
    const gap = 8;
    const maxH = Math.min(160, rect.width * 0.3);
    const maxV = Math.min(120, rect.height * 0.25);
    const chrome = typeof stage.querySelectorAll === "function"
      ? stage.querySelectorAll(".compass-zone-add, .compass-zone-count")
      : [];
    for (const item of chrome) {
      if (item.hidden || typeof item.getBoundingClientRect !== "function") continue;
      const r = item.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if (item.classList.contains("compass-zone-add-north") || item.classList.contains("compass-zone-count-north")) {
        top = Math.max(top, r.bottom - rect.top + gap);
      } else if (
        item.classList.contains("compass-zone-add-south")
        || item.classList.contains("compass-zone-count-south")
        || item.classList.contains("compass-zone-count-siblings")
      ) {
        bottom = Math.max(bottom, rect.bottom - r.top + gap);
      } else {
        const cx = (r.left + r.right) / 2 - rect.left;
        if (cx < rect.width / 2) left = Math.max(left, r.right - rect.left + gap);
        else right = Math.max(right, rect.right - r.left + gap);
      }
    }
    return {
      left: Math.min(left, maxH),
      right: Math.min(right, maxH),
      top: Math.min(top, maxV),
      bottom: Math.min(bottom, maxV),
    };
  }

  function fit(glide = true) {
    if (!geometry) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width && rect.height) {
      lastStageW = Math.round(rect.width);
      lastStageH = Math.round(rect.height);
    }
    const { minX, minY, maxX, maxY } = geometry.bounds;
    const pad = fitPadding(rect);
    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);
    const availW = rect.width ? Math.max(1, rect.width - pad.left - pad.right) : worldW;
    const availH = rect.height ? Math.max(1, rect.height - pad.top - pad.bottom) : worldH;
    zoom = clamp(Math.min(1, availW / worldW, availH / worldH), 0.3, 1);
    panX = (rect.width ? (pad.left - pad.right) / 2 : 0) - ((minX + maxX) / 2) * zoom;
    panY = (rect.height ? (pad.top - pad.bottom) / 2 : 0) - ((minY + maxY) / 2) * zoom;
    autoFitted = true;
    applyCamera(glide);
  }

  function clientToWorld(clientX, clientY) {
    const rect = stage.getBoundingClientRect();
    return {
      x: (clientX - rect.left - rect.width / 2 - panX) / zoom,
      y: (clientY - rect.top - rect.height / 2 - panY) / zoom,
    };
  }

  function setCamera(camera = {}, glide = false) {
    if (Number.isFinite(camera?.panX)) panX = camera.panX;
    if (Number.isFinite(camera?.panY)) panY = camera.panY;
    if (Number.isFinite(camera?.zoom)) zoom = clamp(camera.zoom, 0.25, 2.5);
    autoFitted = false;
    applyCamera(glide === true);
  }

  function setGeometry(next) {
    geometry = next;
  }

  function setLens(patch) {
    if (patch && typeof patch === "object") {
      for (const key of ["pages", "blocks", "drawings", "regions"]) {
        if (key in patch && patch[key] !== undefined) lens[key] = Boolean(patch[key]);
      }
      if ("keyword" in patch && patch.keyword !== undefined) lens.keyword = String(patch.keyword);
    }
    render();
  }

  async function saveSetting(id, value) {
    await writeSetting(extensionAPI, id, value);
    const next = readSettings();
    if (next) settings = next;
    features.each("onSettings", settings);
  }

  function addBarButton(element, slot = "") {
    if (!element) return element;
    const cls = element.classList;
    const resolvedSlot = slot
      || (cls?.contains("compass-vl-btn") || cls?.contains("compass-layout-btn") ? "views"
        : cls?.contains("compass-group") || cls?.contains("compass-expanded") || cls?.contains("compass-trail-btn") ? "canvas"
        : cls?.contains("compass-help-btn") || cls?.contains("compass-more") ? "end"
        : "");
    if (resolvedSlot === "views") {
      cls?.add("compass-bar-foldable");
      return bar.insertBefore(element, sepDisplay);
    }
    if (resolvedSlot === "canvas") {
      cls?.add("compass-bar-foldable");
      return bar.insertBefore(element, status);
    }
    if (resolvedSlot === "end") {
      if (cls?.contains("compass-help-btn")) cls.add("compass-bar-foldable");
      return bar.insertBefore(element, closeButton);
    }
    return bar.insertBefore(element, status);
  }

  async function toggleCrossLinks() {
    if (!settings) settings = readSettings();
    if (!settings) return;
    const next = settings.crossLinks !== true;
    settings.crossLinks = next;
    await writeSetting(extensionAPI, SETTING_IDS.crossLinks, next);
    render();
  }

  function commands() {
    const builtIn = [
      { id: "back", title: "Back", hint: "Alt+Left", run: () => goBack() },
      { id: "forward", title: "Forward", hint: "Alt+Right", run: () => goForward() },
      {
        id: "find",
        title: "Find a page",
        hint: "Cmd/Ctrl+F",
        run: () => {
          searchInput.focus();
          searchInput.select();
        },
      },
      { id: "fit", title: "Fit to screen", hint: "", run: () => fit(true) },
      { id: "refresh", title: "Refresh", hint: "", run: () => load() },
      ...(canWrite ? [{ id: "pin", title: "Pin or unpin the center", hint: "", run: () => togglePin() }] : []),
      ...(canOutline ? [{ id: "outline", title: "Toggle outline", hint: "", run: () => toggleOutline() }] : []),
      ...(!standalone ? [{ id: "close", title: "Close Compass", hint: "Esc", run: () => close() }] : []),
      { id: "labels", title: settings?.labels !== false ? "✓ Node labels" : "Node labels", hint: "", run: () => toggleLabels() },
      ...(canSidebar ? [{ id: "sidecar", title: settings?.sidecar !== false ? "✓ Sidecar" : "Sidecar", hint: "", run: () => toggleSidecar() }] : []),
      ...(canSidebar ? [{
        id: "linked",
        title: "Show linked window",
        hint: "",
        run: () => {
          if (current) void host.openInMain?.(current);
        },
      }] : []),
      {
        id: "cross",
        title: settings?.crossLinks ? "✓ Cross links" : "Cross links",
        hint: "",
        run: () => toggleCrossLinks(),
      },
      ...(canDrawings ? [{
        id: "with-links",
        title: linksMode ? "✓ With links" : "With links",
        hint: "",
        run: () => { linksMode = !linksMode; },
      }] : []),
    ];
    if (canDrawings && plexus()?.isAvailable?.() === true) {
      builtIn.push({ id: "send", title: "Send to drawing", hint: "", run: () => sendToDrawing() });
    }
    const palette = features.get("palette");
    if (typeof palette?.open === "function") {
      builtIn.push({ id: "palette", title: "Command palette…", hint: "Alt+.", run: () => palette.open() });
    }
    return [...builtIn, ...features.collect("commands")];
  }

  function cachedFacts(nodes) {
    const list = Array.isArray(nodes) ? nodes : [];
    const emptyUids = new Set();
    for (const node of list) {
      if (node && typeof node.uid === "string" && emptyNode(node)) {
        emptyUids.add(node.uid);
      }
    }
    const typeAttribute = settings?.typeAttribute || "Type";
    return factsFor(list, pageAttrCache, { typeAttribute, emptyUids });
  }

  function facts(nodes) {
    const list = Array.isArray(nodes) ? nodes : [];
    const missing = [];
    const seen = new Set();
    for (const node of list) {
      const uid = node?.uid;
      if (node?.kind !== "page" || typeof uid !== "string" || !uid) continue;
      if (pageAttrCache.has(uid) || seen.has(uid)) continue;
      seen.add(uid);
      missing.push(uid);
    }
    if (missing.length && typeof host.pageAttributes === "function") {
      for (let index = 0; index < missing.length; index += 200) {
        const batch = missing.slice(index, index + 200);
        try {
          const fetched = host.pageAttributes(batch);
          for (const uid of batch) {
            const attrs = fetched?.[uid] ?? {};
            pageAttrCache.set(uid, attrs);
            sessionPageAttrs.set(uid, attrs);
          }
        } catch (error) {
          console.error("[compass] page attributes", error);
          break;
        }
      }
    }
    return cachedFacts(list);
  }

  // ---- loading ----

  function expandedFor(uid) {
    if (!expandedZones.has(uid)) expandedZones.set(uid, new Set());
    return expandedZones.get(uid);
  }

  function isZoneExpanded(zone) {
    return Boolean(current && zone && expandedFor(current).has(zone));
  }

  // The one answer to "is this hidden here": the Hide here list of one center (feature busy).
  function hiddenHere(centerUid) {
    return features.get("busy")?.hiddenHereSet?.(centerUid) ?? new Set();
  }

  function rowsFor(uid) {
    if (!openRows.has(uid)) openRows.set(uid, new Set());
    return openRows.get(uid);
  }

  // A board or card node is a block Compass draws as a page; its card count is not a page's outline.
  function emptyNode(node) {
    if (node?.style === "board" || node?.style === "card") return false;
    return isEmptyPage(node?.kind, emptyCounts[node?.uid]);
  }

  function snapshotPageUids(snap) {
    const uids = [];
    const seen = new Set();
    const add = (entity) => {
      if (typeof entity?.title !== "string" || !entity.title) return;
      const uid = entity.uid;
      if (typeof uid !== "string" || !uid || seen.has(uid)) return;
      seen.add(uid);
      uids.push(uid);
    };
    for (const harc of snap?.out ?? []) {
      for (const v of harc.values ?? []) add(v);
    }
    for (const harc of snap?.in ?? []) add(harc.entity);
    for (const m of snap?.mentions ?? []) {
      add(m.page);
      for (const r of m.refs ?? []) add(r);
    }
    if (snap?.namespace) {
      add(snap.namespace.parent);
      for (const p of snap.namespace.children ?? []) add(p);
      for (const p of snap.namespace.siblings ?? []) add(p);
    }
    if (snap?.days) {
      for (const key of ["previous", "next", "previousWithContent", "nextWithContent", "week", "month", "year", "yearAgo"]) {
        add(snap.days[key]);
      }
      for (const p of snap.days.days ?? []) add(p);
      for (const p of snap.days.weeks ?? []) add(p);
      for (const p of snap.days.months ?? []) add(p);
    }
    const walkRefs = (blocks) => {
      for (const b of blocks ?? []) {
        for (const r of b?.refs ?? []) add(r);
        walkRefs(b?.children);
      }
    };
    walkRefs(snap?.outline);
    for (const peer of snap?.peers ?? []) {
      for (const row of peer?.incoming ?? []) add(row?.entity);
      for (const row of peer?.outgoing ?? []) add(row?.value);
    }
    return uids;
  }

  function cancelBoardLookup() {
    boardTimer = cancel(boardTimer);
    boardTimerUid = null;
  }

  function sameBoards(a, b) {
    if (a.length !== b.length) return false;
    return a.every((row, index) => row.uid === b[index].uid && row.label === b[index].label);
  }

  function askBoardLookup(uid) {
    if (boardTimer != null) {
      if (boardTimerUid === uid) return;
      cancelBoardLookup();
    }
    boardTimerUid = uid;
    boardTimer = later(() => {
      boardTimer = null;
      boardTimerUid = null;
      if (root.hidden || current !== uid || settings?.boards === false || !canBoards) return;
      const diagram = diagramApi();
      if (!diagram) return;
      const rows = boardPlan(diagram, uid);
      boardCache.delete(uid);
      boardCache.set(uid, { rows, stale: false });
      while (boardCache.size > BOARD_CACHE_CAP) boardCache.delete(boardCache.keys().next().value);
      if (sameBoards(rows, shownBoards)) return;
      rebuild();
      render();
    }, BOARD_LOOKUP_MS);
  }

  function boardsStale() {
    for (const entry of boardCache.values()) entry.stale = true;
    boardThumbMissed.clear();
    for (const held of thumbUrls.values()) {
      if (held.string === "board") held.stale = true;
    }
    dropBoardHovers();
  }

  function dropBoardHovers() {
    boardHoverEpoch += 1;
    for (const url of boardHoverUrls.values()) {
      try { globalThis.URL.revokeObjectURL(url); } catch { /* already gone */ }
    }
    boardHoverUrls.clear();
  }

  function rebuild() {
    if (!snapshot || !settings) return;
    const diagram = canBoards && settings.boards !== false ? diagramApi() : null;
    const cap = Number(settings.model?.maxPerZone);
    const limit = Number.isFinite(cap) && cap > 0 ? cap : 12;
    let boards = [];
    let cards = [];
    if (diagram && current) {
      const entry = boardCache.get(current);
      if (entry) boards = entry.rows;
      if (!entry || entry.stale) askBoardLookup(current);
      if (openBoardUid) cards = cardPlan(diagram, openBoardUid, limit);
    }
    if (boardTimer != null && boardTimerUid !== current) cancelBoardLookup();
    shownBoards = boards;
    let preEmptyCounts = null;
    if (settings.model?.emptyPages === false) {
      try {
        const candidatePages = snapshotPageUids(snapshot);
        if (typeof host.childCounts === "function") preEmptyCounts = host.childCounts(candidatePages) ?? {};
      } catch (error) {
        console.error("[compass] child counts", error);
        preEmptyCounts = {};
      }
    }
    hood = buildNeighborhood(snapshot, settings.model, {
      expanded: expandedFor(current),
      regionLabel: plexusRegionLabels(plexus()),
      boards,
      cards,
      hidden: hiddenHere(current),
      ...(preEmptyCounts ? { emptyCounts: preEmptyCounts } : {}),
    });
    const refreshEmptyCounts = (nodes) => {
      try {
        const pageUids = nodes.filter((node) => node.kind === "page").map((node) => node.uid);
        emptyCounts = typeof host.childCounts === "function" ? (host.childCounts(pageUids) ?? {}) : {};
      } catch (error) {
        console.error("[compass] child counts", error);
        emptyCounts = {};
      }
    };
    if (preEmptyCounts) emptyCounts = preEmptyCounts;
    else refreshEmptyCounts(hood.nodes);
    const initialPages = hood.nodes.filter((node) => node.kind === "page").map((node) => node.uid).join("\0");
    hood = features.pipe("transformHood", hood);
    nodeByUid = new Map();
    if (hood.allByZone) {
      for (const list of Object.values(hood.allByZone)) {
        for (const node of list ?? []) if (node?.uid) nodeByUid.set(node.uid, node);
      }
    }
    for (const node of hood.nodes) if (node?.uid) nodeByUid.set(node.uid, node);
    const finalPages = hood.nodes.filter((node) => node.kind === "page").map((node) => node.uid).join("\0");
    if (!preEmptyCounts && finalPages !== initialPages) refreshEmptyCounts(hood.nodes);
  }

  function recordCenterAttrs(snap) {
    if (snap?.center?.kind !== "page" || !snap.center.uid) return;
    const attrs = {};
    for (const harc of snap.out ?? []) {
      const name = typeof harc?.attribute === "string" ? harc.attribute.trim() : "";
      if (!name) continue;
      const key = name.toLowerCase();
      if (!attrs[key]) attrs[key] = { name, values: [] };
      for (const val of harc.values ?? []) {
        if (!val || typeof val !== "object") continue;
        if (typeof val.title === "string" && val.title) attrs[key].values.push({ uid: val.uid, title: val.title });
        else if (typeof val.text === "string" && val.text) attrs[key].values.push({ text: val.text });
      }
    }
    sessionPageAttrs.set(snap.center.uid, attrs);
  }

  function load({ navigate = false } = {}) {
    pageAttrCache.clear();
    if (!current || root.hidden || lifecycle.disposed) return;
    const next = readSettings();
    if (!next) return;
    settings = next;
    features.each("onSettings", settings);
    try {
      snapshot = host.snapshot(current, settings.model);
    } catch (error) {
      console.error("[compass] read failed", error);
      setStatus("Could not read this neighborhood.", true);
      return;
    }
    recordCenterAttrs(snapshot);
    rebuild();
    renderPins();
    render({ navigate });
    if (snapshot.missing) setStatus("Nothing in this graph has that uid.", true);
    const uid = current;
    const sidecar = canSidebar && (forceSidecar === true || settings.sidecar === true);
    forceSidecar = false;
    if (canSidebar && typeof host.syncSidecar === "function") {
      void host.syncSidecar(uid, sidecar)
        .catch((error) => console.error("[compass] sidecar", error))
        .then(() => {
          placeFrame();
        });
    } else {
      placeFrame();
    }
  }

  function scheduleReload() {
    if (root.hidden || lifecycle.disposed) return;
    reloadTimer = cancel(reloadTimer);
    reloadTimer = later(() => {
      reloadTimer = null;
      if (root.hidden || lifecycle.disposed) return;
      if (isRoamBlockEditor(document.activeElement)) {
        reloadTimer = later(() => {
          reloadTimer = null;
          load();
        }, RELOAD_TYPING_DELAY_MS - RELOAD_DELAY_MS);
        return;
      }
      load();
    }, RELOAD_DELAY_MS);
  }

  function repullIfOpen() {
    scheduleReload();
  }

  function updateButtons() {
    backButton.disabled = back.length === 0;
    forwardButton.disabled = forward.length === 0;
    const activeView = features.get("views")?.current?.()?.view || settings?.view || "compass";
    for (const [viewId, segBtn] of viewSegButtons) {
      segBtn.setAttribute("aria-pressed", viewId === activeView ? "true" : "false");
    }
    const labelsOn = settings?.labels !== false;
    labelsButton.setAttribute("aria-pressed", labelsOn ? "true" : "false");
    labelsButton.title = labelsOn ? "Showing Name:: labels (click for page titles)" : "Showing page titles (click for Name:: labels)";
    labelsButton.setAttribute("aria-label", labelsButton.title);

    const sidecarOn = settings?.sidecar !== false;
    sidecarButton.setAttribute("aria-pressed", sidecarOn ? "true" : "false");
    sidecarButton.title = sidecarOn ? "Sidecar on (keep center in right sidebar)" : "Sidecar off";
    sidecarButton.setAttribute("aria-label", sidecarButton.title);

    const pinned = (settings?.pins ?? []).some((pin) => pin.uid === current);
    const pinLabel = pinned ? "Unpin the center" : "Pin the center";
    pinButton.title = pinLabel;
    pinButton.setAttribute("aria-label", pinLabel);
    pinButton.setAttribute("aria-pressed", pinned ? "true" : "false");

    const outlineOn = Boolean(settings?.outline);
    outlineButton.setAttribute("aria-pressed", outlineOn ? "true" : "false");
    const centerOutline = world.querySelector(".compass-center-outline");
    if (centerOutline) centerOutline.setAttribute("aria-pressed", outlineOn ? "true" : "false");
  }

  // The document hears keys only while the overlay is open.
  let keysAttached = false;
  function attachKeyListeners() {
    if (keysAttached) return;
    keysAttached = true;
    document.addEventListener("keydown", onKey);
    document.addEventListener("keyup", onKeyUp);
  }

  function detachKeyListeners() {
    if (!keysAttached) return;
    keysAttached = false;
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("keyup", onKeyUp);
  }

  function reveal(openInfo = {}) {
    if (!root.hidden) return;
    sampleTheme();
    root.hidden = false;
    attachKeyListeners();
    placeFrame();
    features.each("onOpen", openInfo);
  }

  function focusUid(uid, options = {}) {
    const record = options.record !== false;
    if (!uid) return;
    if (options.sidecar === true) forceSidecar = true;
    hideFloating();
    const previous = current;
    if (record && current && current !== uid) {
      back.push(current);
      if (back.length > HISTORY_CAP) back.shift();
      forward.length = 0;
    }
    const changed = current !== uid;
    if (changed) openBoardUid = null;
    current = uid;
    reveal({ targetView: options.targetView, wander: options.wander === true });
    features.each("onNavigate", { uid, previous, changed, record, follow: false });
    if (typeof host.watch === "function") host.watch(uid, scheduleReload);
    load({ navigate: changed });
    updateButtons();
    if (document.activeElement === searchInput) {
      if (searchInput.value.trim()) runSearch();
      else showEmptyQuery();
    } else {
      hideResults();
    }
  }

  function goBack() {
    if (!back.length) return;
    if (current) forward.push(current);
    focusUid(back.pop(), { record: false });
  }

  function goForward() {
    if (!forward.length) return;
    if (current) back.push(current);
    focusUid(forward.pop(), { record: false });
  }

  function close() {
    root.hidden = true;
    detachKeyListeners();
    host.unwatch?.();
    host.releaseSidecar?.();
    reloadTimer = cancel(reloadTimer);
    clickTimer = cancel(clickTimer);
    cancelBoardLookup();
    boardCache.clear();
    shownBoards = [];
    dropBoardThumbs();
    dropBoardHovers();
    titleCache = null;
    recentCache = null;
    pointer = null;
    hideFloating();
    clearHover();
    hideEdgeTip();
    markHover(root, null);
    hoverNode = null;
    endDrag();
    setStatus("");
    lens = { pages: true, blocks: true, drawings: true, regions: true, keyword: "" };
    linksMode = false;
    emptyCounts = {};
    pageAttrCache.clear();
    customView = "";
    features.each("onClose");
    sessionPageAttrs.clear();
  }

  function recenter(uid) {
    if (!uid || root.hidden || lifecycle.disposed) return;
    pageAttrCache.clear();
    hideFloating();
    const previous = current;
    const changed = current !== uid;
    current = uid;
    features.each("onNavigate", { uid, previous, changed, record: false, follow: true });
    if (typeof host.watch === "function") host.watch(uid, scheduleReload);
    const next = readSettings();
    if (!next) return;
    settings = next;
    features.each("onSettings", settings);
    try {
      snapshot = host.snapshot(current, settings.model);
    } catch (error) {
      console.error("[compass] read failed", error);
      setStatus("Could not read this neighborhood.", true);
      return;
    }
    recordCenterAttrs(snapshot);
    rebuild();
    renderPins();
    render({ navigate: true });
    if (snapshot.missing) setStatus("Nothing in this graph has that uid.", true);
    updateButtons();
  }

  function sleep(ms) {
    return new Promise((resolve) => {
      const id = globalThis.setTimeout(() => {
        timers.delete(id);
        resolve();
      }, ms);
      timers.add(id);
    });
  }

  function followPaused() {
    if (root.hidden || lifecycle.disposed || !settings?.follow) return true;
    if ((settings.pins ?? []).some((pin) => pin.uid === current)) return true;
    if (Date.now() < compassNavUntil) return true;
    const active = document.activeElement;
    if (!active) return false;
    const tag = active.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || active.isContentEditable === true;
  }

  async function onHashChange() {
    if (standalone || !canSidebar || typeof host.mainUid !== "function") return;
    const gen = ++followGen;
    const uid = uidFromHash(globalThis.location?.hash ?? "");
    if (!uid || followPaused()) return;
    for (let i = 0; i < 12; i += 1) {
      if (gen !== followGen || lifecycle.disposed) return;
      let open = null;
      try {
        open = await host.mainUid();
      } catch (error) {
        console.error("[compass] follow", error);
        return;
      }
      if (gen !== followGen || followPaused()) return;
      if (open === uid) {
        if (uid !== current) recenter(uid);
        return;
      }
      await sleep(40);
    }
  }

  async function openOnCurrentOrLast(options = {}) {
    const uid = await host.openPageUid();
    if (uid) focusUid(uid, options);
    else if (root.hidden && current) focusUid(current, { ...options, record: false });
  }

  async function toggle() {
    if (!root.hidden) {
      close();
      return;
    }
    await openOnCurrentOrLast();
  }

  async function focusPage() {
    const uid = await host.openPageUid();
    if (uid) focusUid(uid);
  }

  async function openView(nextView) {
    await openOnCurrentOrLast({ targetView: nextView });
    await features.get("views")?.set?.(nextView);
  }

  async function openWander() {
    if (root.hidden) await openOnCurrentOrLast({ wander: true });
    features.get("wander")?.start?.();
  }

  function isOpen() {
    return root.hidden !== true;
  }

  async function focusBlock(uid) {
    const target = uid || host.focusedBlock();
    if (target) focusUid(target);
    else setStatus("Put the cursor in a block first.");
  }

  const wordPicker = canWrite ? createWordPicker({ extensionAPI, host, lifecycle }) : { open() { return false; } };

  async function openRelationWord(blockUid) {
    const info = blockUid ? host.blockInfo?.(blockUid) : null;
    const parsed = info?.kind === "block" ? parseAttribute(info.string) : null;
    const pageUid = info?.pageUid || await host.openPageUid();
    if (parsed?.name) {
      if (pageUid) focusUid(pageUid);
      else if (root.hidden && current) focusUid(current, { record: false });
      features.get("words")?.open?.({ word: parsed.name });
      return;
    }
    if (root.hidden) {
      if (pageUid) focusUid(pageUid);
      else if (current) focusUid(current, { record: false });
    }
    features.get("words")?.open?.({});
  }

  function openWordPicker() {
    return wordPicker.open();
  }

  // ---- rendering ----

  function centerTypeFromSnapshot() {
    if (typeof snapshot?.center?.type === "string" && snapshot.center.type.trim()) {
      return snapshot.center.type.trim();
    }
    const target = String(settings?.typeAttribute || "Type").trim().toLowerCase();
    if (!target) return "";
    for (const harc of snapshot?.out ?? []) {
      if (String(harc?.attribute ?? "").trim().toLowerCase() !== target) continue;
      for (const val of harc?.values ?? []) {
        const text = typeof val?.title === "string" ? val.title.trim()
          : typeof val?.text === "string" ? val.text.trim()
          : "";
        if (text) return text;
      }
    }
    for (const badge of hood?.center?.badges ?? []) {
      if (String(badge?.attribute ?? "").trim().toLowerCase() === target && badge?.text) {
        return String(badge.text).trim();
      }
    }
    return "";
  }

  function typeInfo(node, factMap = null) {
    if (!node || typeof node !== "object") return { icon: "document", hue: null, type: "" };
    let type = typeof node.type === "string" && node.type
      ? node.type
      : (factMap?.get?.(node.uid)?.type ?? "");
    if (!type && node.uid && node.uid === hood?.center?.uid) {
      type = centerTypeFromSnapshot();
    }
    const enriched = type ? { ...node, type } : node;
    return {
      icon: iconFor(enriched, settings),
      hue: hueFor(enriched, settings),
      type,
    };
  }

  function cachedTypeInfo(node) {
    return typeInfo(node, node ? cachedFacts([node]) : null);
  }

  function centerTypeName(center, info) {
    if (info.type) return info.type;
    if (center?.kind === "block") return "Block";
    const period = periodicKind(center, settings);
    if (period === "day") return "Daily note";
    if (period === "week") return "Week";
    if (period === "month") return "Month";
    if (period === "year") return "Year";
    return "Page";
  }

  function nodeClass(node, isCenter) {
    const parts = ["compass-node"];
    if (isCenter) parts.push("compass-node-center");
    if (!isCenter && canWrite && node?.writable) parts.push("compass-writable");
    return parts.join(" ");
  }

  function renderCenterContent(element, box, factMap = null) {
    element.replaceChildren();
    element.style.setProperty("--compass-head-h", `${box.headerH ?? 56}px`);
    const info = typeInfo(hood.center, factMap);
    const isTask = hood.center.task === "todo" || hood.center.task === "done";
    const head = el("div", "compass-center-head");
    const chip = el("span", "compass-type-chip");
    applyHue(chip, info.hue);
    chip.append(
      iconSpan(info.icon, isTask ? "compass-type-icon compass-task-icon" : "compass-type-icon"),
      el("span", "compass-type-name", centerTypeName(hood.center, info)),
    );
    const title = fillLabel(el("span", "compass-node-title"), hood.center.title, hood.center.parts);
    head.append(chip, title);
    element.append(head);

    const actions = el("div", "compass-center-actions");
    const peekFeature = features.get("peek");
    const peekBtn = iconButton("compass-center-btn compass-center-peek", "document-open", "Peek");
    peekBtn.hidden = !peekFeature || !canMount || isDrawingLike(hood.center) || hood.center?.style === "board";
    peekBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      features.get("peek")?.open?.(hood.center);
    });
    const outlineBtn = iconButton("compass-center-btn compass-center-outline", "list", "Toggle outline");
    outlineBtn.hidden = !canOutline;
    outlineBtn.setAttribute("aria-pressed", settings?.outline ? "true" : "false");
    outlineBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void toggleOutline();
    });
    actions.append(peekBtn, outlineBtn);
    element.append(actions);

    if (hood.center.badges.length) {
      const badges = el("div", "compass-badges");
      for (const badge of hood.center.badges) {
        const chip = el("span", "compass-badge");
        const attrName = badge.label || badge.attribute;
        const plain = `${attrName}: ${badge.text}`;
        if (badge.parts) {
          fillLabel(chip, plain, [{ text: `${attrName}: ` }, ...badge.parts]);
        } else {
          chip.textContent = plain;
        }
        chip.title = plain;
        badges.append(chip);
      }
      element.append(badges);
    }
    const top = box.y - box.h / 2;
    const open = rowsFor(current);
    for (const row of geometry.rows) {
      const info = hood.outline.find((item) => item.uid === row.uid);
      const line = el("div", "compass-row");
      line.dataset.uid = row.uid;
      line.style.top = `${row.y - row.h / 2 - top}px`;
      line.style.paddingLeft = `${4 + row.depth * 14}px`;
      if (info?.childCount) {
        const caret = button("compass-caret", open.has(row.uid) ? "−" : "+", open.has(row.uid) ? "Fold" : "Unfold");
        caret.dataset.uid = row.uid;
        line.append(caret);
      } else {
        line.append(el("span", "compass-caret-space"));
      }
      line.append(fillLabel(el("span", "compass-row-text"), info?.text ?? "", info?.parts));
      line.title = info?.text ?? "";
      element.append(line);
    }
    if (geometry.more && canSidebar) {
      const more = el("div", "compass-row compass-row-more", "More blocks in the sidebar");
      more.style.top = `${box.h - 8 - 24}px`;
      element.append(more);
    }
    if (hood.center.plexus === "drawing") renderDrawingParts(element, box);
  }

  function placeElement(element, box) {
    element.style.width = `${box.w}px`;
    element.style.height = `${box.h}px`;
    element.style.transform = `translate(${box.x - box.w / 2}px, ${box.y - box.h / 2}px)`;
  }

  function dropThumb(uid) {
    const held = thumbUrls.get(uid);
    if (held == null) return;
    thumbUrls.delete(uid);
    try {
      globalThis.URL.revokeObjectURL(held.url);
    } catch {
      // Best effort.
    }
  }

  function leaveThumb(uid) {
    const held = thumbUrls.get(uid);
    if (held && held.string === "board") held.left = true;
    else dropThumb(uid);
  }

  function dropBoardThumbs() {
    boardThumbTimer = cancel(boardThumbTimer);
    boardThumbWanted.clear();
    boardThumbMissed.clear();
    for (const [uid, held] of [...thumbUrls]) {
      if (held.string === "board") dropThumb(uid);
    }
  }

  function capBoardThumbs() {
    let count = 0;
    for (const held of thumbUrls.values()) if (held.string === "board") count += 1;
    if (count <= BOARD_THUMB_CAP) return;
    for (const [uid, held] of [...thumbUrls]) {
      if (count <= BOARD_THUMB_CAP) return;
      if (held.string !== "board" || nodeEls.has(uid)) continue;
      dropThumb(uid);
      count -= 1;
    }
  }

  function dropAllThumbs() {
    for (const uid of [...thumbUrls.keys()]) dropThumb(uid);
  }

  function showThumb(element, uid, string, url, entry = null) {
    const img = el("img", "compass-node-thumb");
    img.alt = "";
    img.draggable = false;
    img.src = url;
    if (string === "board") thumbUrls.delete(uid);
    thumbUrls.set(uid, entry ?? { url, string });
    element.prepend(img);
  }

  function requestThumb(api, uid, render) {
    try {
      return Promise.resolve(api.thumbnail(uid, render ? { maxWidth: THUMB_WIDTH, render: true } : { maxWidth: THUMB_WIDTH }));
    } catch (error) {
      console.error("[compass] thumbnail", error);
      return Promise.resolve(null);
    }
  }

  function attachThumb(element, node) {
    if (node?.style === "board") {
      if (!canBoards) return;
      attachDiagramThumb(element, node);
      return;
    }
    if (!canDrawings) return;
    const held = thumbUrls.get(node.uid);
    const api = plexus();
    if (!settings?.drawings || !isDrawingLike(node) || !api || typeof api.thumbnail !== "function") {
      dropThumb(node.uid);
      return;
    }
    if (held && held.string === node.string) {
      showThumb(element, node.uid, node.string, held.url);
      return;
    }
    dropThumb(node.uid);
    const accept = (blob) => {
      if (!blob || lifecycle.disposed || !element.isConnected || nodeEls.get(node.uid) !== element) return false;
      if (element.querySelector(".compass-node-thumb")) return true;
      showThumb(element, node.uid, node.string, globalThis.URL.createObjectURL(blob));
      return true;
    };
    requestThumb(api, node.uid, false).then((blob) => {
      if (accept(blob)) return;
      const key = `${node.uid}|${node.string}`;
      if (blob || thumbRenderTried.has(key) || lifecycle.disposed) return;
      thumbRenderTried.add(key);
      thumbRenderChain = thumbRenderChain
        .then(() => (lifecycle.disposed ? null : requestThumb(plexus() ?? api, node.uid, true)))
        .then(accept)
        .catch((error) => console.error("[compass] thumbnail", error));
    }).catch((error) => console.error("[compass] thumbnail", error));
  }

  function revokePartUrls() {
    for (const url of partUrls) {
      try { globalThis.URL.revokeObjectURL(url); } catch { /* already gone */ }
    }
    partUrls.clear();
  }

  function resolveRef(ref) {
    if (typeof ref !== "string") return null;
    const block = BLOCK_REF.exec(ref);
    if (block?.[1]) return block[1];
    const page = PAGE_REF.exec(ref);
    if (!page?.[1]) return null;
    if (!titleCache) titleCache = host.titles();
    const hit = (titleCache ?? []).find((row) => row.title === page[1]);
    return hit?.uid ?? null;
  }

  function centreRefs() {
    const refs = new Set();
    if (current) refs.add(current);
    const api = plexus();
    if (typeof api?.linksOf === "function") {
      try {
        for (const row of api.linksOf(current) ?? []) {
          const uid = resolveRef(row.ref);
          if (uid) refs.add(uid);
        }
      } catch (error) {
        console.error("[compass] links", error);
      }
    }
    for (const ref of snapshot?.center?.refs ?? []) {
      const uid = topicRefUid(ref);
      if (uid) refs.add(uid);
    }
    for (const mention of snapshot?.mentions ?? []) {
      if (mention?.uid) refs.add(mention.uid);
      if (mention?.page?.uid) refs.add(mention.page.uid);
      for (const ref of mention?.refs ?? []) {
        const uid = topicRefUid(ref);
        if (uid) refs.add(uid);
      }
    }
    return refs;
  }

  function renderDrawingParts(element, box) {
    const api = plexus();
    revokePartUrls();
    const list = el("div", "compass-parts");
    list.style.top = `${box.h}px`;
    element.append(list);
    if (typeof api?.framesOf !== "function") return;
    let frames = [];
    let regions = [];
    try {
      frames = api.framesOf(current) ?? [];
      regions = typeof api.regionsOf === "function" ? (api.regionsOf(current) ?? []) : [];
    } catch (error) {
      console.error("[compass] parts", error);
      return;
    }
    for (const frame of frames) {
      if (!frame?.elementId) continue;
      const row = button("compass-part", frame.name || "Frame");
      row.dataset.kind = "frame";
      row.dataset.id = frame.elementId;
      list.append(row);
    }
    for (const region of regions) {
      if (!region?.uid) continue;
      const row = button("compass-part", region.label || region.uid);
      row.dataset.kind = "region";
      row.dataset.uid = region.uid;
      list.append(row);
      if (typeof api.thumbnail !== "function") continue;
      const uid = region.uid;
      Promise.resolve(api.thumbnail(uid, { maxWidth: THUMB_WIDTH })).then((blob) => {
        if (!blob || !row.isConnected) return;
        const url = globalThis.URL.createObjectURL(blob);
        partUrls.add(url);
        const img = el("img", "compass-part-thumb");
        img.alt = "";
        img.src = url;
        row.prepend(img);
      }).catch((error) => console.error("[compass] part thumb", error));
    }
  }

  function drawLinkEdges(boxes) {
    if (!canDrawings) return;
    const api = plexus();
    if (typeof api?.linksOf !== "function" || !current || !geometry) return;
    let rows = [];
    try {
      rows = api.linksOf(current) ?? [];
    } catch (error) {
      console.error("[compass] links", error);
      return;
    }
    const prepared = [];
    for (const row of rows) {
      const uid = resolveRef(row?.ref);
      if (!uid || uid === current || !boxes.has(uid)) continue;
      prepared.push({ uid, text: typeof row.text === "string" ? row.text : "" });
    }
    for (const edge of drawingLinkEdges(prepared)) {
      const box = boxes.get(edge.uid);
      if (!box) continue;
      const shape = edgeFromCenter(box);
      const group = svg("g", "compass-edge");
      group.dataset.uid = edge.uid;
      group.dataset.style = "link";
      const hit = svg("path", "compass-edge-hit");
      hit.setAttribute("d", shape.d);
      const line = svg("path", "compass-edge-line");
      line.setAttribute("d", shape.d);
      group.append(hit, line);
      if (edge.text) {
        const text = svg("text", "compass-edge-label");
        text.setAttribute("x", String(shape.mid[0]));
        text.setAttribute("y", String(shape.mid[1] - 4));
        text.textContent = edge.text.length > 48 ? `${edge.text.slice(0, 47)}…` : edge.text;
        group.append(text);
      }
      edgeLayer.append(group);
    }
  }

  function edgeBetween(a, b) {
    return { d: `M${a.x},${a.y} L${b.x},${b.y}` };
  }

  function renderCross(boxes) {
    if (!settings?.crossLinks || typeof host.crossRows !== "function") return;
    const uids = hood.nodes.map((node) => node.uid);
    let rows = [];
    try {
      rows = host.crossRows(uids);
    } catch (error) {
      console.error("[compass] cross links", error);
      return;
    }
    for (const edge of crossEdges(rows, uids, 40)) {
      const from = boxes.get(edge.source);
      const to = boxes.get(edge.target);
      if (!from || !to) continue;
      const shape = edgeBetween(from, to);
      const group = svg("g", "compass-edge compass-cross");
      group.dataset.source = edge.source;
      group.dataset.target = edge.target;
      const line = svg("path", "compass-edge-line");
      line.setAttribute("d", shape.d);
      group.append(line);
      edgeLayer.append(group);
    }
  }

  function markCross(uid) {
    for (const edge of edgeLayer.querySelectorAll(".compass-cross")) {
      edge.classList.toggle("compass-edge-hot", Boolean(uid) && (edge.dataset.source === uid || edge.dataset.target === uid));
    }
  }

  function renderZoneCounts(hidden) {
    const capInfo = features.get("busy")?.capInfo?.() ?? null;
    for (const side of ["north", "south", "west", "east", "siblings"]) {
      const members = hood.allByZone?.[side]
        ? hood.allByZone[side]
        : hood.nodes.filter((node) => node.zone === side);
      const label = zoneCounts[side];
      const total = members.length;
      const shown = members.filter((node) => !hidden.has(node.uid)).length;
      const name = SIDE_NAME[side];
      const loadedOnly = capInfo?.sides.has(side) ? " loaded" : "";
      label.title = loadedOnly ? capInfo.text : "";
      label.hidden = side === "siblings" && total === 0;
      label.classList.toggle("compass-zone-count-empty", total === 0);
      if (total === 0) label.textContent = name;
      else if (shown === total) label.textContent = `${name} ${formatCount(total)}${loadedOnly}`;
      else label.textContent = `${name} ${formatCount(shown)} of ${formatCount(total)}${loadedOnly}`;
    }
  }

  function outlineStrings(nodes, out) {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (typeof node?.string === "string") out.push(node.string);
      outlineStrings(node.children, out);
    }
  }

  function renderUrls() {
    urls.replaceChildren();
    const strings = [];
    outlineStrings(snapshot?.outline, strings);
    if (hood?.center?.plexus === "drawing") {
      const api = plexus();
      if (typeof api?.linksOf === "function") {
        try {
          for (const row of api.linksOf(current) ?? []) {
            if (typeof row?.ref === "string") strings.push(row.ref);
            if (typeof row?.text === "string") strings.push(row.text);
          }
        } catch (error) {
          console.error("[compass] urls", error);
        }
      }
    }
    const groups = urlGroups(strings);
    urls.hidden = groups.length === 0;
    for (const group of groups) {
      const block = el("div", "compass-url-host", group.host);
      for (const url of group.urls) {
        const link = el("a", "compass-url", url);
        link.href = url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        block.append(link);
      }
      urls.append(block);
    }
  }

  function openZonePop(zone, clientX, clientY, opener = null) {
    const anchor = Number.isFinite(clientX) && Number.isFinite(clientY)
      ? { x: clientX, y: clientY }
      : (opener ?? zoneAdds[zone] ?? null);
    features.get("add")?.open?.({
      side: zone,
      anchor,
      opener: opener ?? zoneAdds[zone] ?? null,
    });
  }

  async function sendToDrawing() {
    if (!hood) return;
    const nodes = [
      { uid: hood.center.uid, title: hood.center.title, zone: "center" },
      ...hood.nodes.map((node) => ({ uid: node.uid, title: node.title, zone: node.zone })),
    ];
    const edges = hood.nodes.map((node) => ({ source: hood.center.uid, target: node.uid }));
    const mode = linksMode ? "links" : "plain";
    const api = plexus();
    if (typeof api?.dropSubgraph !== "function") {
      setStatus("This needs the Roam Plexus extension.");
      return;
    }
    try {
      await api.dropSubgraph({ nodes, edges, mode });
      setStatus("Sent to the open drawing.");
    } catch (error) {
      const message = String(error?.message || error);
      if (/not open/i.test(message)) setStatus("Open a drawing first.");
      else setStatus("Could not send the snapshot.");
    }
  }

  function renderRelated() {
    related.replaceChildren();
    related.hidden = true;
    if (!canDrawings) return;
    const api = plexus();
    if (!settings?.relatedDrawings || typeof api?.linksOf !== "function" || !current || typeof host.drawingRows !== "function") return;
    const refs = centreRefs();
    let rows = [];
    try {
      rows = host.drawingRows(current, [...refs]) ?? [];
    } catch (error) {
      console.error("[compass] related", error);
      return;
    }
    for (const row of rows) {
      try {
        for (const link of api.linksOf(row.uid) ?? []) {
          const uid = resolveRef(link?.ref);
          if (uid && refs.has(uid) && !row.refs.includes(uid)) row.refs.push(uid);
        }
      } catch (error) {
        console.error("[compass] related links", error);
      }
    }
    const ranked = rankDrawings(refs, rows).filter((row) => row.uid && row.uid !== current);
    if (!ranked.length) return;
    related.hidden = false;
    related.append(el("div", "compass-related-title", "Related drawings"));
    for (const row of ranked) {
      const item = button("compass-related-item", row.title || row.uid);
      item.dataset.uid = row.uid;
      related.append(item);
    }
  }

  function clearHover() {
    hoverToken += 1;
    hoverUid = null;
    hover.hidden = true;
    hover.replaceChildren();
    if (hoverUrl) {
      try { globalThis.URL.revokeObjectURL(hoverUrl); } catch { /* already gone */ }
      hoverUrl = null;
    }
  }

  function placeHover(clientX, clientY) {
    hover.style.left = `${clientX + 12}px`;
    hover.style.top = `${clientY + 12}px`;
  }

  function attachDiagramThumb(element, node) {
    const api = diagramApi();
    if (settings?.boards === false || !api || typeof api.thumbnail !== "function") {
      dropThumb(node.uid);
      return;
    }
    const held = thumbUrls.get(node.uid);
    if (held && held.string === "board") {
      const refresh = held.stale && held.left;
      held.left = false;
      showThumb(element, node.uid, "board", held.url, held);
      if (refresh) wantBoardThumb(node.uid);
      return;
    }
    dropThumb(node.uid);
    if (!boardThumbMissed.has(node.uid)) wantBoardThumb(node.uid);
  }

  function wantBoardThumb(uid) {
    boardThumbWanted.add(uid);
    if (boardThumbTimer != null) return;
    boardThumbTimer = later(askBoardThumbs, BOARD_THUMB_MS);
  }

  function boardThumbArrived(uid, blob) {
    if (lifecycle.disposed || root.hidden) return;
    if (!blob) {
      boardThumbMissed.add(uid);
      return;
    }
    const element = nodeEls.get(uid);
    const url = typeof blob === "string" ? blob : globalThis.URL.createObjectURL(blob);
    if (!element || !element.isConnected) {
      if (typeof blob !== "string") {
        try { globalThis.URL.revokeObjectURL(url); } catch { /* already gone */ }
      }
      return;
    }
    const img = element.querySelector(".compass-node-thumb");
    const old = thumbUrls.get(uid);
    if (img && old && old.string === "board") {
      img.src = url;
      thumbUrls.set(uid, { url, string: "board", left: false, stale: false });
      try { globalThis.URL.revokeObjectURL(old.url); } catch { /* already gone */ }
    } else if (!img) {
      showThumb(element, uid, "board", url);
    } else {
      try { globalThis.URL.revokeObjectURL(url); } catch { /* already gone */ }
      return;
    }
    capBoardThumbs();
  }

  function askBoardThumbs() {
    boardThumbTimer = null;
    const uids = [...boardThumbWanted];
    boardThumbWanted.clear();
    if (root.hidden || settings?.boards === false) return;
    const api = diagramApi();
    if (!api || typeof api.thumbnail !== "function") return;
    for (const uid of uids) {
      const element = nodeEls.get(uid);
      if (!element || !element.isConnected || boardThumbMissed.has(uid)) continue;
      const held = thumbUrls.get(uid);
      if (held) held.stale = false;
      let pending = null;
      try { pending = api.thumbnail(uid, { maxWidth: THUMB_WIDTH }); } catch { pending = null; }
      Promise.resolve(pending)
        .then((blob) => { boardThumbArrived(uid, blob); })
        .catch((error) => {
          boardThumbMissed.add(uid);
          console.error("[compass] board thumb", error);
        });
    }
  }

  function showHoverImage(url, clientX, clientY) {
    const img = el("img", "compass-hover-img");
    img.alt = "";
    img.src = url;
    hover.replaceChildren(img);
    placeHover(clientX, clientY);
    hover.hidden = false;
  }

  function showHover(uid, clientX, clientY) {
    const node = uid === hood?.center?.uid ? snapshot?.center : nodeByUid.get(uid);
    const boardNode = node?.style === "board";
    const api = boardNode ? diagramApi() : plexus();
    const allowed = boardNode ? settings?.boards !== false : Boolean(node && isDrawingLike(node));
    if (!node || !allowed || typeof api?.thumbnail !== "function") {
      if (hoverUid) clearHover();
      return;
    }
    if (hoverUid === uid) {
      placeHover(clientX, clientY);
      return;
    }
    const token = ++hoverToken;
    hoverUid = uid;
    hover.hidden = true;
    hover.replaceChildren();
    const kept = boardNode ? boardHoverUrls.get(uid) : null;
    if (kept) {
      showHoverImage(kept, clientX, clientY);
      return;
    }
    const epoch = boardHoverEpoch;
    let pending;
    try {
      pending = api.thumbnail(uid, { maxWidth: HOVER_WIDTH });
    } catch (error) {
      console.error("[compass] hover", error);
      return;
    }
    Promise.resolve(pending).then((blob) => {
      if (token !== hoverToken) return;
      if (!blob) {
        hover.hidden = true;
        return;
      }
      if (hoverUrl) {
        try { globalThis.URL.revokeObjectURL(hoverUrl); } catch { /* already gone */ }
        hoverUrl = null;
      }
      const url = typeof blob === "string" ? blob : globalThis.URL.createObjectURL(blob);
      if (boardNode && epoch === boardHoverEpoch) {
        boardHoverUrls.set(uid, url);
        while (boardHoverUrls.size > BOARD_HOVER_CAP) {
          const oldest = boardHoverUrls.keys().next().value;
          try { globalThis.URL.revokeObjectURL(boardHoverUrls.get(oldest)); } catch { /* already gone */ }
          boardHoverUrls.delete(oldest);
        }
      } else {
        hoverUrl = url;
      }
      showHoverImage(url, clientX, clientY);
    }).catch((error) => console.error("[compass] hover", error));
  }

  function plexusChanged() {
    if (plexusFramePending || lifecycle.disposed) return;
    plexusFramePending = true;
    frame(() => {
      plexusFramePending = false;
      dropAllThumbs();
      thumbRenderTried.clear();
      repullIfOpen();
    });
  }

  function subscribePlexus() {
    const api = plexus();
    if (plexusOff && plexusApi === api) return;
    if (plexusOff) plexusOff();
    if (!api || typeof api.addEventListener !== "function") return;
    api.addEventListener("change", plexusChanged);
    plexusApi = api;
    plexusOff = () => {
      try {
        api.removeEventListener?.("change", plexusChanged);
      } catch {
        // Plexus may already be gone.
      }
      plexusOff = null;
      plexusApi = null;
    };
  }

  function onPlexusReady() {
    subscribePlexus();
    if (titleCache) titleCache = null;
    repullIfOpen();
  }

  function onPlexusUnload() {
    if (plexusOff) plexusOff();
    subscribePlexus();
    dropAllThumbs();
    thumbRenderTried.clear();
    for (const img of root.querySelectorAll(".compass-node-thumb")) img.remove();
    repullIfOpen();
  }

  function renderOmittedNote() {
    const n = Number(snapshot?.excludedLinks) || 0;
    if (n > 0) {
      omittedNote.textContent = n === 1 ? "1 link to a page not included" : `${n} links to pages not included`;
      omittedNote.hidden = false;
    } else {
      omittedNote.textContent = "";
      omittedNote.hidden = true;
    }
  }

  function render({ navigate = false } = {}) {
    if (!hood) return;
    renderOmittedNote();
    const custom = features.first("renderView", { hood, settings, navigate });
    if (custom) {
      if (customView && customView !== custom.view) {
        for (const feature of features.list()) {
          if (feature.name !== custom.view && typeof feature.clearView === "function") {
            try {
              feature.clearView();
            } catch (error) {
              console.error("[compass] feature", feature.name, "clearView", error);
            }
          }
        }
      }
      customView = custom.view;
      root.dataset.view = custom.view;
      for (const [uid, element] of nodeEls) {
        element.remove();
        leaveThumb(uid);
      }
      nodeEls.clear();
      for (const element of chipEls.values()) element.remove();
      chipEls.clear();
      edgeLayer.replaceChildren();
      empty.hidden = true;
      for (const label of Object.values(zoneCounts)) label.hidden = true;
      urls.hidden = true;
      related.hidden = true;
      geometry = custom.geometry;
      updateButtons();
      features.each("afterRender", { hood, geometry, boxes: new Map(), nodeEls, view: custom.view });
      if (navigate) fit(true);
      return;
    }
    if (customView) {
      customView = "";
      features.each("clearView");
    }
    root.dataset.view = "compass";
    const open = rowsFor(current);
    const rows = settings?.outline ? visibleRows(hood.outline, open) : [];
    geometry = layout(hood, features.pipe("layoutOptions", { rows }));
    const boxes = new Map(geometry.items.map((item) => [item.uid, item]));
    const keep = new Set([hood.center.uid, ...boxes.keys()]);

    for (const [uid, element] of nodeEls) {
      if (keep.has(uid) || element.closest?.(".compass-stack")) continue;
      element.remove();
      nodeEls.delete(uid);
      leaveThumb(uid);
    }

    const factMap = facts(hood.nodes);
    const showLabels = settings?.labels !== false;
    const entering = [];
    const place = (uid, box, isCenter, node) => {
      let element = nodeEls.get(uid);
      if (element?.closest?.(".compass-stack")) element = null;
      if (!element) {
        element = el("div");
        element.dataset.uid = uid;
        element.tabIndex = 0;
        element.setAttribute("role", "button");
        world.append(element);
        nodeEls.set(uid, element);
        const [dx, dy] = ENTER_FROM[box.zone] ?? [0, 0];
        element.style.opacity = "0";
        placeElement(element, { ...box, x: box.x + dx, y: box.y + dy });
        entering.push(element);
      }
      element.className = nodeClass(node, isCenter);
      element.dataset.zone = isCenter ? "center" : box.zone;
      element.dataset.style = isCenter ? "center" : node.style;
      element.dataset.kind = isCenter ? hood.center.kind : node.kind;
      const task = isCenter ? hood.center.task : node.task;
      if (task === "todo" || task === "done") element.dataset.task = task;
      else delete element.dataset.task;
      if (isCenter) {
        applyHue(element, null);
        renderCenterContent(element, box, factMap);
        element.setAttribute("aria-label", `Center: ${hood.center.title}`);
        element.title = hood.center.title;
      } else {
        const hasAlias = showLabels && typeof node.alias === "string" && node.alias.length > 0;
        const visible = hasAlias ? node.alias : node.title;
        const info = typeInfo(node, factMap);
        applyHue(element, info.hue);
        const isTask = node.task === "todo" || node.task === "done";
        const iconEl = iconSpan(info.icon, isTask ? "compass-node-icon compass-task-icon" : "compass-node-icon");
        const titleEl = fillLabel(el("span", "compass-node-title"), visible, hasAlias ? null : node.parts);
        element.replaceChildren(iconEl, titleEl);
        if (canSidebar && canWrite && emptyNode(node)) {
          const start = iconButton("compass-start", "edit", "Start writing");
          start.dataset.uid = node.uid;
          element.append(start);
        }
        const why = node.label ? ` — ${node.label}` : "";
        element.setAttribute("aria-label", `${node.title}, ${SIDE_NAME[box.zone]}${why}`);
        element.title = `${node.title}${why}`;
        attachThumb(element, node);
      }
      if (!entering.includes(element)) {
        if ("target" in element.dataset) {
          delete element.dataset.target;
          element.style.opacity = "";
        }
        placeElement(element, box);
      } else {
        element.dataset.target = JSON.stringify(box);
      }
    };

    place(hood.center.uid, { ...geometry.center, zone: "center" }, true, null);
    for (const node of hood.nodes) {
      const box = boxes.get(node.uid);
      if (box) place(node.uid, box, false, node);
    }
    if (entering.length) {
      frame(() => {
        for (const element of entering) {
          if (!element.isConnected) continue;
          const box = JSON.parse(element.dataset.target ?? "null");
          delete element.dataset.target;
          element.style.opacity = "";
          if (box) placeElement(element, box);
        }
      });
    }

    renderChips();
    renderEdges(boxes);
    drawLinkEdges(boxes);
    renderCross(boxes);
    const hidden = new Set(features.pipe("hiddenUids", hiddenUids(hood.nodes, lens), hood));
    for (const node of hood.nodes) {
      const element = nodeEls.get(node.uid);
      if (!element) continue;
      element.classList.toggle("compass-fade", hidden.has(node.uid));
      const empty = emptyNode(node);
      element.classList.toggle("compass-empty-page", empty);
      if (empty) element.title = `${node.title} — Empty page`;
    }
    renderZoneCounts(hidden);
    renderUrls();
    renderRelated();
    empty.hidden = hood.nodes.length > 0;
    if (!empty.hidden) {
      empty.textContent = canWrite
        ? "Nothing is connected here yet. Write Name:: [[Page]] in this outline, or link a page, and it appears here."
        : "No connected pages were included here.";
      empty.style.transform = `translate(-50%, ${geometry.center.h / 2 + 36}px)`;
    }
    updateButtons();
    features.each("afterRender", { hood, geometry, boxes, nodeEls, view: "compass", hidden });
    if (navigate) fit(true);
  }

  function renderChips() {
    const keep = new Set();
    for (const chip of geometry.chips) {
      keep.add(chip.zone);
      let element = chipEls.get(chip.zone);
      if (!element) {
        element = button("compass-chip");
        element.dataset.zone = chip.zone;
        world.append(element);
        chipEls.set(chip.zone, element);
      }
      const info = hood.overflow[chip.zone];
      const loaded = features.get("busy")?.capInfo?.()?.sides.has(chip.zone) ? " loaded" : "";
      element.textContent = info.shown < info.total ? `Show all ${formatCount(info.total)}${loaded}` : "Show fewer";
      element.style.transform = `translate(${chip.x}px, ${chip.y}px) translate(-50%, -50%)`;
    }
    for (const [zone, element] of chipEls) {
      if (keep.has(zone)) continue;
      element.remove();
      chipEls.delete(zone);
    }
  }

  function anchorRow(uid) {
    if (!settings?.outline || !geometry.rows.length) return null;
    const visible = new Set(geometry.rows.map((row) => row.uid));
    let at = uid;
    while (at) {
      if (visible.has(at)) return at;
      at = hood.outlineIndex.get(at)?.parentUid ?? null;
    }
    return null;
  }

  function edgeFromCenter(box) {
    const c = geometry.center;
    const straight = geometry?.edges === "straight";
    const draw = (sx, sy, ex, ey, vertical) => (straight ? straightLine(sx, sy, ex, ey) : curve(sx, sy, ex, ey, vertical));
    if (box.zone === "north") {
      return draw(clamp(box.x, -c.w / 2 + 16, c.w / 2 - 16), -c.h / 2, box.x, box.y + box.h / 2, true);
    }
    if (box.zone === "south") {
      return draw(clamp(box.x, -c.w / 2 + 16, c.w / 2 - 16), c.h / 2, box.x, box.y - box.h / 2, true);
    }
    if (box.x < 0) {
      return draw(-c.w / 2, clamp(box.y, -c.h / 2 + 12, c.h / 2 - 12), box.x + box.w / 2, box.y, false);
    }
    return draw(c.w / 2, clamp(box.y, -c.h / 2 + 12, c.h / 2 - 12), box.x - box.w / 2, box.y, false);
  }

  // Leaves the card at the row's height, on the side facing the node.
  function edgeFromRow(row, box) {
    const c = geometry.center;
    const sign = box.x < 0 ? -1 : 1;
    const sx = sign * (c.w / 2);
    if (box.zone === "north" || box.zone === "south") {
      const dir = box.zone === "north" ? -1 : 1;
      const end = [box.x, box.y - dir * (box.h / 2)];
      if (geometry?.edges === "straight") return straightLine(sx, row.y, end[0], end[1]);
      // Run down (or up) the card's side, then swing into the gap before the node.
      const side = sx + sign * 18;
      const c1 = [side, dir * (c.h / 2 + 20)];
      const c2 = [end[0], end[1] - dir * 30];
      return {
        d: `M${sx},${row.y} L${side},${row.y} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${end[0]},${end[1]}`,
        mid: [(side + 3 * c1[0] + 3 * c2[0] + end[0]) / 8, (row.y + 3 * c1[1] + 3 * c2[1] + end[1]) / 8],
      };
    }
    const end = [box.x - sign * (box.w / 2), box.y];
    if (geometry?.edges === "straight") return straightLine(sx, row.y, end[0], end[1]);
    const c1 = [sx + sign * 48, row.y];
    const c2 = [end[0] - sign * 48, end[1]];
    return {
      d: `M${sx},${row.y} C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${end[0]},${end[1]}`,
      mid: [(sx + 3 * c1[0] + 3 * c2[0] + end[0]) / 8, (row.y + 3 * c1[1] + 3 * c2[1] + end[1]) / 8],
    };
  }

  // Arcs over the north band from the shared parent's top edge.
  function edgeToSibling(via, box) {
    const sign = box.x < 0 ? -1 : 1;
    const sx = via.x;
    const sy = via.y - via.h / 2;
    const ex = box.x - sign * (box.w / 2);
    if (geometry?.edges === "straight") return straightLine(sx, sy, ex, box.y);
    const lift = Math.min(sy, box.y) - 36;
    return {
      d: `M${sx},${sy} C${sx},${lift} ${ex - sign * 36},${lift} ${ex},${box.y}`,
      mid: [(sx + ex) / 2, lift],
    };
  }

  function drawCardLinks(boxes) {
    if (!openBoardUid) return;
    let kids = [];
    try { kids = readConnectionChildren(openBoardUid); } catch { kids = []; }
    const alias = new Map();
    for (const node of hood?.nodes || []) {
      if (node.style !== "card") continue;
      alias.set(node.uid, node.uid);
      const target = embeddedTarget(node.uid);
      if (target) alias.set(target, node.uid);
      if (node.kind === "page" && node.title) alias.set(node.title, node.uid);
    }
    const resolveEnd = (token) => {
      if (boxes.has(token)) return { uid: token, box: boxes.get(token) };
      const mapped = alias.get(token);
      if (mapped && boxes.has(mapped)) return { uid: mapped, box: boxes.get(mapped) };
      return null;
    };
    for (const edge of connectionEdges(kids)) {
      const fromEnd = resolveEnd(edge.from);
      const toEnd = resolveEnd(edge.to);
      if (!fromEnd || !toEnd || fromEnd.box === toEnd.box) continue;
      const from = fromEnd.box;
      const to = toEnd.box;
      const shape = { d: `M${from.x},${from.y} L${to.x},${to.y}`, mid: [(from.x + to.x) / 2, (from.y + to.y) / 2] };
      const group = svg("g", "compass-edge");
      group.dataset.uid = edge.to;
      group.dataset.style = "card";
      group.dataset.source = fromEnd.uid;
      if (toEnd.uid !== edge.to) group.dataset.target = toEnd.uid;
      const hit = svg("path", "compass-edge-hit");
      hit.setAttribute("d", shape.d);
      const line = svg("path", "compass-edge-line");
      line.setAttribute("d", shape.d);
      group.append(hit, line);
      if (edge.label) {
        const text = svg("text", "compass-edge-label");
        text.setAttribute("x", String(shape.mid[0]));
        text.setAttribute("y", String(shape.mid[1] - 4));
        text.textContent = edge.label.length > 48 ? `${edge.label.slice(0, 47)}…` : edge.label;
        group.append(text);
      }
      edgeLayer.append(group);
    }
  }

  function boxesOverlap(a, b, padX = 6, padY = 4) {
    return a.left < b.right + padX && a.right + padX > b.left && a.top < b.bottom + padY && a.bottom + padY > b.top;
  }

  function renderEdges(boxes) {
    edgeLayer.replaceChildren();
    hideEdgeTip();
    const rowBoxes = new Map(geometry.rows.map((row) => [row.uid, row]));
    const placedLabels = [];
    const nodeRects = [];
    if (geometry?.center) {
      const cx = geometry.center.x ?? 0;
      const cy = geometry.center.y ?? 0;
      nodeRects.push({
        left: cx - geometry.center.w / 2,
        right: cx + geometry.center.w / 2,
        top: cy - geometry.center.h / 2,
        bottom: cy + geometry.center.h / 2,
      });
    }
    for (const box of boxes.values()) {
      nodeRects.push({
        left: box.x - box.w / 2,
        right: box.x + box.w / 2,
        top: box.y - box.h / 2,
        bottom: box.y + box.h / 2,
      });
    }
    const draw = (node, shape, label, sourceUid = "") => {
      const group = svg("g", "compass-edge");
      group.dataset.uid = node.uid;
      group.dataset.style = node.style;
      group.dataset.side = edgeSideFor(node);
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      if (node.style === "typed") {
        const primary = node.evidence?.find?.((item) => item?.kind === "typed");
        const wordsFeature = features.get("words");
        const wordColor = (primary?.attribute && wordsFeature?.describe?.(primary.attribute)?.color)
          || (primary?.caption && wordsFeature?.describe?.(primary.caption)?.color)
          || "";
        if (isHue(wordColor)) group.dataset.wordHue = wordColor.toLowerCase();
      }
      const tip = edgeTooltipText(node, { centerTitle: hood?.center?.title ?? "", titleOf });
      if (tip) {
        group.dataset.tip = tip;
        group.setAttribute("aria-label", tip);
      }
      if (sourceUid) group.dataset.source = sourceUid;
      const hit = svg("path", "compass-edge-hit");
      hit.setAttribute("d", shape.d);
      const line = svg("path", "compass-edge-line");
      line.setAttribute("d", shape.d);
      group.append(hit, line);
      let labelEl = null;
      let shownLabel = "";
      if (label) {
        shownLabel = label.length > 48 ? `${label.slice(0, 47)}…` : label;
        labelEl = svg("text", "compass-edge-label");
        labelEl.setAttribute("x", String(shape.mid[0]));
        labelEl.setAttribute("y", String(shape.mid[1] - 4));
        labelEl.textContent = shownLabel;
        group.append(labelEl);
      }
      edgeLayer.append(group);
      if (labelEl) {
        let bbox = null;
        if (typeof labelEl.getBBox === "function") {
          try {
            const b = labelEl.getBBox();
            if (b && b.width > 0 && b.height > 0) {
              bbox = { left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height };
            }
          } catch {
            bbox = null;
          }
        }
        if (!bbox) {
          const estW = Math.max(24, shownLabel.length * 6.4 + 6);
          const estH = 15;
          bbox = {
            left: shape.mid[0] - estW / 2,
            right: shape.mid[0] + estW / 2,
            top: shape.mid[1] - 4 - estH,
            bottom: shape.mid[1] - 4,
          };
        }
        const overlapsNode = nodeRects.some((rect) => boxesOverlap(rect, bbox, 4, 3));
        const overlapsLabel = !overlapsNode && placedLabels.some((prev) => boxesOverlap(prev, bbox, 6, 4));
        if (overlapsNode) {
          labelEl.classList.add("compass-edge-label-covered");
        } else if (overlapsLabel) {
          labelEl.classList.add("compass-edge-label-hidden");
        } else {
          placedLabels.push(bbox);
        }
      }
    };
    drawCardLinks(boxes);
    for (const node of hood.nodes) {
      const box = boxes.get(node.uid);
      if (!box) continue;
      if (node.zone === "siblings") {
        const via = node.via ? boxes.get(node.via) : null;
        if (via) draw(node, edgeToSibling(via, box), "", node.via);
        continue;
      }
      const anchors = new Set();
      for (const item of node.evidence) {
        const row = item.sourceUid ? anchorRow(item.sourceUid) : null;
        if (row && (item.kind === "link" || (item.kind === "typed" && item.direction === "out"))) anchors.add(row);
        else anchors.add("");
      }
      let labeled = false;
      for (const anchor of anchors) {
        const shape = anchor ? edgeFromRow(rowBoxes.get(anchor), box) : edgeFromCenter(box);
        draw(node, shape, labeled ? "" : node.label);
        labeled = true;
      }
    }
  }

  function renderPins() {
    const pins = settings?.pins ?? [];
    pinRow.replaceChildren();
    const pinFacts = facts(pins.map((pin) => ({ uid: pin.uid, kind: "page", title: pin.title })));
    for (const pin of pins) {
      const chip = el("span", "compass-pin-chip");
      const info = typeInfo({ uid: pin.uid, kind: "page", title: pin.title }, pinFacts);
      const jump = button("compass-pin-jump");
      jump.dataset.uid = pin.uid;
      const ic = iconSpan(info.icon, "compass-type-icon");
      applyHue(ic, info.hue);
      jump.append(ic, el("span", "compass-pin-jump-title", pin.title));
      if (canWrite) {
        const remove = button("compass-pin-remove", "×", `Unpin ${pin.title}`);
        remove.dataset.uid = pin.uid;
        chip.append(jump, remove);
      } else {
        chip.append(jump);
      }
      pinRow.append(chip);
    }
    features.each("afterPins", { pinRow, pins });
    pinRow.hidden = pinRow.childElementCount === 0;
  }

  async function savePins(pins) {
    await writeSetting(extensionAPI, SETTING_IDS.pins, pins);
    if (settings) settings.pins = pins;
    renderPins();
    updateButtons();
  }

  async function togglePin(uid = current) {
    if (!uid || !settings) return;
    const pins = settings.pins ?? [];
    if (pins.some((pin) => pin.uid === uid)) {
      await savePins(pins.filter((pin) => pin.uid !== uid));
      return;
    }
    await savePins([...pins, { uid, title: titleOf(uid) || uid }]);
  }

  async function toggleOutline() {
    if (!settings) return;
    settings.outline = !settings.outline;
    await writeSetting(extensionAPI, SETTING_IDS.outline, settings.outline);
    render();
  }

  async function toggleLabels() {
    if (!settings) settings = readSettings();
    if (!settings) return;
    settings.labels = settings.labels === false;
    await writeSetting(extensionAPI, SETTING_IDS.labels, settings.labels);
    render();
  }

  async function toggleSidecar() {
    if (!settings) settings = readSettings();
    if (!settings) return;
    settings.sidecar = settings.sidecar === false;
    await writeSetting(extensionAPI, SETTING_IDS.sidecar, settings.sidecar);
    updateButtons();
    if (current && !root.hidden) {
      try {
        if (settings.sidecar) await host.syncSidecar(current, true);
        else host.releaseSidecar();
      } catch (error) {
        console.error("[compass] sidecar", error);
      }
      placeFrame();
    }
  }

  // ---- floating UI ----

  function hideEdgeTip() {
    if (hoverEdge) {
      hoverEdge.classList.remove("compass-edge-hovered");
      hoverEdge = null;
    }
    edgeTip.hidden = true;
    edgeTip.textContent = "";
  }

  function showEdgeTip(edgeEl, clientX, clientY) {
    const tip = edgeEl?.dataset?.tip;
    if (!tip) {
      hideEdgeTip();
      return;
    }
    if (hoverEdge && hoverEdge !== edgeEl) hoverEdge.classList.remove("compass-edge-hovered");
    hoverEdge = edgeEl;
    edgeEl.classList.add("compass-edge-hovered");
    edgeTip.textContent = tip;
    const rect = root.getBoundingClientRect();
    edgeTip.hidden = false;
    const width = edgeTip.offsetWidth || 200;
    const height = edgeTip.offsetHeight || 28;
    const left = clamp(clientX - rect.left + 12, 8, Math.max(8, rect.width - width - 8));
    const top = clamp(clientY - rect.top - height - 10, 8, Math.max(8, rect.height - height - 8));
    edgeTip.style.left = `${left}px`;
    edgeTip.style.top = `${top}px`;
  }

  function hideFloating() {
    menu.hidden = true;
    menu.replaceChildren();
    details.hidden = true;
    details.replaceChildren();
    hideEdgeTip();
    hideResults();
    features.get("add")?.close?.();
  }

  function placeFloating(element, clientX, clientY) {
    const rect = root.getBoundingClientRect();
    element.hidden = false;
    const width = element.offsetWidth || 240;
    const height = element.offsetHeight || 160;
    element.style.left = `${clamp(clientX - rect.left, 8, Math.max(8, rect.width - width - 8))}px`;
    element.style.top = `${clamp(clientY - rect.top + 6, 8, Math.max(8, rect.height - height - 8))}px`;
  }

  function nodeKind(uid) {
    if (uid === hood?.center?.uid) return hood.center.kind;
    return nodeByUid.get(uid)?.kind ?? "page";
  }

  function plexusOpenKind(uid) {
    const entity = uid === hood?.center?.uid ? hood.center : nodeByUid.get(uid) ?? hood?.outline?.find((row) => row.uid === uid);
    return entity?.plexus !== undefined ? entity.plexus : plexusKind(entity);
  }

  const { openSidebar, openMain } = createPlexusOpener({
    plexus: () => {
      const api = plexus();
      if (!api || typeof api.open !== "function") return api;
      return {
        apiVersion: api.apiVersion,
        open(...args) {
          compassNavUntil = Date.now() + 800;
          return api.open(...args);
        },
      };
    },
    close,
    host,
    plexusKindOf: plexusOpenKind,
    nodeKind,
  });

  function menuItem(text, action, { icon = "", keepOpen = false } = {}) {
    const item = button("compass-menu-item", text);
    item.setAttribute("role", "menuitem");
    if (icon) item.prepend(iconSpan(icon, "compass-menu-icon"));
    item.addEventListener("click", (event) => {
      if (keepOpen) {
        event.preventDefault();
        event.stopPropagation();
        guard(action)(event);
        return;
      }
      hideFloating();
      guard(action)();
    });
    menu.append(item);
    return item;
  }

  function renderMenu(entries) {
    for (const row of arrangeMenu(entries)) {
      if (row.separator) {
        const rule = el("div", "compass-menu-separator");
        rule.setAttribute("role", "separator");
        menu.append(rule);
        continue;
      }
      menuItem(row.title, row.run, { icon: row.icon, keepOpen: row.keepOpen === true });
    }
  }

  function showEdgeMenu(uid, clientX, clientY) {
    hideFloating();
    const node = nodeByUid.get(uid);
    if (!node) return;
    renderMenu([
      { title: "Why is this here?", run: () => showDetails(uid, clientX, clientY) },
      ...features.collect("edgeMenu", uid, node),
    ]);
    placeFloating(menu, clientX, clientY);
    menu.querySelector("button")?.focus();
  }

  function showMenu(uid, clientX, clientY) {
    hideFloating();
    const node = nodeByUid.get(uid);
    if (node?.kind === "group") {
      renderMenu(features.collect("nodeMenu", uid, node));
      if (menu.childElementCount > 0) {
        placeFloating(menu, clientX, clientY);
        menu.querySelector("button")?.focus();
      }
      return;
    }
    const isCenter = uid === hood?.center?.uid;
    const entity = isCenter ? hood?.center : node;
    const entries = [];
    if (!isCenter) entries.push({ title: "Focus here", run: () => focusUid(uid) });
    if (canBoards) entries.push(...showOnBoardEntries(uid));
    if (canBoards && node?.style === "card" && openBoardUid && typeof diagramApi()?.open === "function") {
      entries.push({
        title: "Open on board",
        run: () => {
          const args = openArgs(openBoardUid, uid, false);
          openBoard(args.boardUid, { card: args.card, sidebar: args.sidebar });
        },
      });
    }
    if (canSidebar) {
      entries.push({ title: "Open in sidebar", run: () => openSidebar(uid) });
      entries.push({ title: "Open in main window", run: () => openMain(uid) });
    }
    const linkText = linkTextForNode(entity ?? { uid, kind: nodeKind(uid), title: titleOf(uid) });
    if (linkText) {
      entries.push({
        title: "Copy link",
        run: async () => {
          const ok = await copyText(linkText);
          setStatus(ok ? "Copied" : "Could not copy.");
        },
      });
    }
    const pinned = (settings?.pins ?? []).some((pin) => pin.uid === uid);
    if (canWrite && (nodeKind(uid) === "page" || isCenter)) {
      entries.push({ title: pinned ? "Unpin" : "Pin", run: () => togglePin(uid) });
    }
    if (canWrite && canRenameNode(entity, settings)) {
      entries.push({
        title: "Rename…",
        keepOpen: true,
        run: () => openRenameMenu(uid, entity.title || titleOf(uid), clientX, clientY),
      });
    }
    const wanderFeature = features.get("wander");
    if (
      typeof wanderFeature?.start === "function"
      && entity?.style !== "board"
      && (entity?.kind === "page" || entity?.kind === "block")
    ) {
      entries.push({
        title: "Wander from here",
        run: () => {
          if (!isCenter) focusUid(uid);
          wanderFeature.start();
        },
      });
    }
    if (canSidebar && canWrite && node && emptyNode(node)) entries.push({ title: "Start writing", run: () => openMain(uid) });
    if (node) entries.push({ title: "Why is this here?", run: () => showDetails(uid, clientX, clientY) });
    if (canWrite && node?.writable) {
      for (const side of ["north", "south", "west", "east"]) {
        if (side === node.zone) continue;
        const attribute = targetAttribute(node, side);
        if (attribute) entries.push({ title: `Move to ${SIDE_NAME[side]} (${attribute}::)`, run: () => moveNode(node, side) });
      }
    }
    entries.push(...features.collect("nodeMenu", uid, node));
    renderMenu(entries);
    if (menu.childElementCount === 0) return;
    placeFloating(menu, clientX, clientY);
    menu.querySelector("button")?.focus();
  }

  function boardsHolding(uid) {
    const api = diagramApi();
    if (!api || !uid) return [];
    try {
      const found = api.boardsWith(uid);
      return Array.isArray(found) ? found : [];
    } catch (error) {
      console.error("[compass] board", error);
      return [];
    }
  }

  function openShownBoard(board) {
    if (board?.uid) openBoard(board.uid, { card: board.card });
  }

  function openRenameMenu(uid, currentTitle, clientX, clientY) {
    menu.replaceChildren();
    const form = el("div", "compass-rename-form");
    const label = el("label", "compass-rename-label", "Rename page");
    const input = el("input", "compass-rename-input");
    input.type = "text";
    input.value = currentTitle || "";
    input.setAttribute("aria-label", "New page title");
    const err = el("p", "compass-rename-error");
    err.hidden = true;
    err.setAttribute("role", "alert");

    const actions = el("div", "compass-panel-actions");
    const cancelBtn = button("compass-rename-cancel", "Cancel");
    const saveBtn = button("compass-rename-save compass-btn-primary", "Rename");
    actions.append(cancelBtn, saveBtn);
    form.append(label, input, err, actions);
    menu.append(form);
    placeFloating(menu, clientX, clientY);
    input.focus();
    input.select?.();

    const showErr = (message) => {
      err.textContent = message;
      err.hidden = false;
      placeFloating(menu, clientX, clientY);
      input.focus();
    };

    let submitting = false;
    const submit = async () => {
      if (submitting) return;
      const next = input.value.trim();
      if (!next) {
        showErr(renameReasonMessage("empty"));
        return;
      }
      if (periodicKind({ uid, kind: "page" }, settings) === "day") {
        showErr(renameReasonMessage("daily"));
        return;
      }
      if (next === currentTitle) {
        hideFloating();
        return;
      }
      submitting = true;
      saveBtn.disabled = true;
      try {
        const result = await host.renamePage(uid, next);
        if (result?.ok) {
          titleCache = null;
          recentCache = null;
          hideFloating();
          setStatus(`Renamed to ${result.title}`);
          load();
        } else {
          const msg = renameReasonMessage(result?.reason);
          showErr(msg);
          if (result?.reason === "unverified") setStatus(msg);
        }
      } finally {
        submitting = false;
        if (saveBtn.isConnected) saveBtn.disabled = false;
      }
    };

    cancelBtn.addEventListener("click", () => {
      hideFloating();
      stage.focus({ preventScroll: true });
    });
    saveBtn.addEventListener("click", () => {
      void submit();
    });
    input.addEventListener("input", () => {
      if (!err.hidden) {
        err.hidden = true;
        err.textContent = "";
      }
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        void submit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        hideFloating();
        stage.focus({ preventScroll: true });
      }
    });
  }

  function showOnBoardEntries(uid) {
    const plan = showBoardPlan(boardsHolding(uid));
    if (plan.mode === "open") return [{ title: "Show on board…", run: () => openShownBoard(plan.board) }];
    if (plan.mode !== "picker") return [];
    return [{
      title: "Show on board…",
      keepOpen: true,
      run: () => {
        menu.replaceChildren();
        for (const board of plan.boards) {
          const title = typeof board?.title === "string" && board.title ? board.title : "Untitled board";
          menuItem(title, () => openShownBoard(board));
        }
      },
    }];
  }

  function showDetails(uid, clientX, clientY) {
    hideFloating();
    const node = nodeByUid.get(uid);
    if (!node) return;
    details.append(el("p", "compass-details-title compass-panel-title", node.title));
    details.append(el("p", "compass-details-side", `${SIDE_NAME[node.zone]}${canWrite && node.writable ? " · drag to another side to rewrite" : ""}`));
    const list = el("ul", "compass-details-list");
    const seen = new Set();
    for (const item of node.evidence) {
      const key = `${item.kind}:${item.attribute ?? ""}:${item.sourceUid ?? ""}:${item.note ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const entry = el("li", "compass-details-item");
      entry.append(el("span", "", describe({ ...item, via: node.via }, titleOf)));
      const extraActions = features.collect("evidenceActions", { node, item });
      const openReplacement = extraActions.find((action) => action?.replaces === "open-block" && typeof action.run === "function");
      if (openReplacement) {
        const open = button("compass-details-open", openReplacement.title || "Open block");
        open.addEventListener("click", () => {
          hideFloating();
          guard(openReplacement.run)();
        });
        entry.append(open);
      } else if (canSidebar && item.sourceUid) {
        const open = button("compass-details-open", "Open block");
        open.addEventListener("click", () => { void openSidebar(item.sourceUid, "block"); });
        entry.append(open);
      }
      for (const action of extraActions) {
        if (action === openReplacement || !action?.title || typeof action.run !== "function") continue;
        const extra = button("compass-details-open", action.title);
        extra.addEventListener("click", () => {
          hideFloating();
          guard(action.run)();
        });
        entry.append(extra);
      }
      list.append(entry);
    }
    details.append(list);
    const actions = el("div", "compass-details-actions compass-panel-actions");
    if (canSidebar) {
      const side = button("", "Open in sidebar");
      side.addEventListener("click", () => { void openSidebar(uid); });
      actions.append(side);
    }
    const focus = button("compass-btn-primary", "Focus here");
    focus.addEventListener("click", () => focusUid(uid));
    actions.append(focus);
    details.append(actions);
    placeFloating(details, clientX, clientY);
  }

  // ---- rewriting ----

  function targetAttribute(node, side) {
    const edge = node?.writable;
    const role = DROP_ROLE[side];
    if (!edge || !role || !hood) return null;
    return attributeForRole(edge.direction === "out" ? role : inverseRole(role), hood.settings);
  }

  async function moveNode(node, side) {
    const edge = node.writable;
    const attribute = targetAttribute(node, side);
    if (!attribute) {
      setStatus(`No attribute is set for ${SIDE_NAME[side]}. Add one under Settings → Compass.`);
      return;
    }
    const value = edge.direction === "out"
      ? (node.kind === "page" ? { uid: node.uid, title: node.title } : { uid: node.uid })
      : (hood.center.kind === "page" ? { uid: hood.center.uid, title: hood.center.title } : { uid: hood.center.uid });
    node.zone = side;
    render();
    setStatus(`Writing ${attribute}::`, true);
    let result;
    try {
      result = await host.move({
        sourceUid: edge.sourceUid,
        fromAttribute: edge.attribute,
        toAttribute: attribute,
        value,
        expectedString: edge.sourceString,
      });
    } catch (error) {
      console.error("[compass] write failed", error);
      result = { ok: false, reason: "failed" };
    }
    if (result?.ok) setStatus(`Moved to ${SIDE_NAME[side]} as ${attribute}::`);
    else setStatus(REASONS[result?.reason] ?? "The write failed. Compass reloaded.");
    load();
  }

  function handleDrop(uid, side) {
    const node = nodeByUid.get(uid);
    if (!node || !side || side === node.zone) return;
    if (node.writable) {
      void moveNode(node, side);
      return;
    }
    const typed = node.evidence.filter((item) => item.kind === "typed");
    if (typed.length > 1) {
      setStatus("Several blocks make this edge. Pick one to edit.");
      const rect = stage.getBoundingClientRect();
      showDetails(uid, rect.left + rect.width / 2, rect.top + 60);
      return;
    }
    const source = node.evidence.find((item) => item.sourceUid)?.sourceUid;
    if (typed.length === 1) {
      setStatus("That attribute belongs to another plugin, so Compass opened its block instead.");
    } else if (source) {
      setStatus("Plain links are not rewritten. Compass opened the block that links them.");
    } else {
      setStatus("This edge comes from the page structure. There is no block to rewrite.");
      return;
    }
    if (source) void openSidebar(source, "block");
  }

  // ---- pointer ----

  function hintText(side, node) {
    const attribute = node?.writable ? targetAttribute(node, side) : null;
    return attribute ? `${SIDE_NAME[side]} · ${attribute}::` : SIDE_NAME[side];
  }

  function startDrag(state) {
    state.dragging = true;
    root.classList.add("compass-dragging");
    const node = nodeByUid.get(state.uid);
    for (const side of Object.keys(hints)) hints[side].textContent = hintText(side, node);
    ghost.textContent = node?.title ?? "";
    ghost.hidden = false;
    nodeEls.get(state.uid)?.classList.add("compass-lifted");
  }

  function nodeAtClientPoint(clientX, clientY, excludeUid) {
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
    for (const [uid, element] of nodeEls) {
      if (uid === excludeUid || !element || element.hidden) continue;
      if (element.dataset.kind === "group") continue;
      if (typeof element.getBoundingClientRect !== "function") continue;
      const r = element.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return uid;
      }
    }
    return null;
  }

  function endpointForUid(uid) {
    if (!uid || !hood) return null;
    if (uid === hood.center.uid) {
      return { uid: hood.center.uid, kind: hood.center.kind === "block" ? "block" : "page", title: hood.center.title };
    }
    const node = nodeByUid.get(uid);
    if (!node || node.kind === "group") return null;
    return { uid: node.uid, kind: node.kind === "block" ? "block" : "page", title: node.title };
  }

  function endDrag() {
    root.classList.remove("compass-dragging");
    ghost.hidden = true;
    for (const hint of Object.values(hints)) hint.classList.remove("compass-hint-hot");
    for (const element of nodeEls.values()) {
      element.classList.remove("compass-lifted");
      element.classList.remove("compass-drop-target");
    }
  }

  function onPointerDown(event) {
    if (root.hidden || event.button !== 0 || pointer) return;
    const target = event.target;
    const addFeature = features.get("add");
    if (addFeature?.isOpen?.() && !addFeature.contains?.(target) && !target.closest?.(".compass-zone-add")) {
      addFeature.close();
    }
    if (!menu.hidden && !menu.contains(target)) hideFloating();
    if (!details.hidden && !details.contains(target)) {
      details.hidden = true;
      details.replaceChildren();
    }
    if (target.closest?.(".compass-zone-add, .compass-start, .compass-zone-pop, .compass-add-pop, .compass-center-actions, .compass-center-handle, .compass-stack-head, .compass-stack-filter, .compass-stack-resize, .compass-node-peek, .compass-peek")) return;
    if (!stage.contains(target) || target.closest?.(".compass-chip, .compass-caret, .compass-row")) return;
    const element = target.closest?.(".compass-node");
    const directionalView = !root.dataset.view || root.dataset.view === "compass";
    if (canWrite && directionalView && element && !element.classList.contains("compass-node-center") && element.dataset.kind !== "group") {
      pointer = { type: "node", uid: element.dataset.uid, x: event.clientX, y: event.clientY, dragging: false };
      return;
    }
    if (element || target.closest?.(".compass-edge")) return;
    pointer = { type: "pan", x: event.clientX, y: event.clientY, panX, panY, dragging: false };
  }

  function onPointerMove(event) {
    if (!pointer) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    if (!pointer.dragging && Math.hypot(dx, dy) < 5) return;
    if (pointer.type === "pan") {
      pointer.dragging = true;
      panX = pointer.panX + dx;
      panY = pointer.panY + dy;
      autoFitted = false;
      applyCamera(false);
      return;
    }
    if (!pointer.dragging) startDrag(pointer);
    const rect = root.getBoundingClientRect();
    ghost.style.left = `${event.clientX - rect.left + 10}px`;
    ghost.style.top = `${event.clientY - rect.top + 10}px`;
    const dropTargetUid = nodeAtClientPoint(event.clientX, event.clientY, pointer.uid);
    for (const [uid, element] of nodeEls) {
      element.classList.toggle("compass-drop-target", Boolean(dropTargetUid && uid === dropTargetUid));
    }
    const side = dropTargetUid
      ? null
      : (geometry ? sideAt(clientToWorld(event.clientX, event.clientY), geometry.center, geometry.flip === true) : null);
    for (const [name, hint] of Object.entries(hints)) hint.classList.toggle("compass-hint-hot", name === side);
  }

  function onPointerUp(event) {
    if (!pointer) return;
    const state = pointer;
    pointer = null;
    if (!state.dragging) return;
    suppressClick = true;
    later(() => { suppressClick = false; }, 0);
    if (state.type !== "node") return;
    endDrag();
    if (event.type === "pointercancel" || !geometry) return;
    const dropTargetUid = nodeAtClientPoint(event.clientX, event.clientY, state.uid);
    if (dropTargetUid) {
      const owner = endpointForUid(state.uid);
      const target = endpointForUid(dropTargetUid);
      if (owner && target) {
        features.get("add")?.open?.({
          owner,
          target,
          anchor: { x: event.clientX, y: event.clientY },
        });
      }
      return;
    }
    handleDrop(state.uid, sideAt(clientToWorld(event.clientX, event.clientY), geometry.center, geometry.flip === true));
  }

  function onWheel(event) {
    if (root.hidden) return;
    if (features.any("onWheel", event)) return;
    event.preventDefault();
    const rect = stage.getBoundingClientRect();
    const ox = event.clientX - rect.left - rect.width / 2;
    const oy = event.clientY - rect.top - rect.height / 2;
    const wx = (ox - panX) / zoom;
    const wy = (oy - panY) / zoom;
    const step = event.ctrlKey ? 1.04 : 1.12;
    zoom = clamp(zoom * (event.deltaY < 0 ? step : 1 / step), 0.25, 2.5);
    panX = ox - wx * zoom;
    panY = oy - wy * zoom;
    autoFitted = false;
    applyCamera(false);
  }

  // ---- clicks ----

  function openPart(part) {
    const api = plexus();
    if (typeof api?.open !== "function" || !part) return;
    compassNavUntil = Date.now() + 800;
    const work = part.dataset.kind === "frame"
      ? api.open(current, { frame: part.dataset.id })
      : api.open(part.dataset.uid);
    Promise.resolve(work).catch((error) => console.error("[compass] part", error));
  }

  function onStageClick(event) {
    if (suppressClick) return;
    if (features.any("onStageClick", event)) return;
    const target = event.target;
    const add = target.closest?.(".compass-zone-add");
    if (add) {
      if (!canWrite) return;
      event.preventDefault();
      openZonePop(add.dataset.zone, undefined, undefined, add);
      return;
    }
    const start = target.closest?.(".compass-start");
    if (start) {
      if (!canSidebar) return;
      event.preventDefault();
      event.stopPropagation();
      void openMain(start.dataset.uid);
      return;
    }
    const part = target.closest?.(".compass-part");
    if (part) {
      event.preventDefault();
      event.stopPropagation();
      openPart(part);
      return;
    }
    const chip = target.closest?.(".compass-chip");
    if (chip) {
      const zones = expandedFor(current);
      if (zones.has(chip.dataset.zone)) zones.delete(chip.dataset.zone);
      else zones.add(chip.dataset.zone);
      rebuild();
      render();
      return;
    }
    if (target.closest?.(".compass-row-more")) {
      if (canSidebar) void openSidebar(current);
      return;
    }
    const caret = target.closest?.(".compass-caret");
    if (caret) {
      const open = rowsFor(current);
      if (open.has(caret.dataset.uid)) open.delete(caret.dataset.uid);
      else open.add(caret.dataset.uid);
      render();
      return;
    }
    const row = target.closest?.(".compass-row[data-uid]");
    const element = target.closest?.(".compass-node");
    const edge = target.closest?.(".compass-edge");
    if (edge) {
      showDetails(edge.dataset.uid, event.clientX, event.clientY);
      return;
    }
    if (!row && !element) {
      hideFloating();
      return;
    }
    const uid = row ? row.dataset.uid : element.dataset.uid;
    if (!row && element.classList.contains("compass-node-center")) return;
    if (!row && nodeByUid.get(uid)?.style === "board") {
      openBoardUid = uid;
      rebuild();
      render();
      return;
    }
    if (event.shiftKey) {
      if (canSidebar) void openSidebar(uid, row ? "block" : nodeKind(uid));
      return;
    }
    clickTimer = cancel(clickTimer);
    clickTimer = later(() => {
      clickTimer = null;
      focusUid(uid);
    }, CLICK_DELAY);
  }

  function onStageDoubleClick(event) {
    clickTimer = cancel(clickTimer);
    if (features.any("onStageDoubleClick", event)) return;
    if (!canSidebar) return;
    const target = event.target;
    if (target.closest?.(".compass-part, .compass-caret, .compass-chip, .compass-start, .compass-zone-add, .compass-center-actions, .compass-node-peek")) return;
    const row = target.closest?.(".compass-row[data-uid]");
    const element = target.closest?.(".compass-node");
    if (!row && !element) return;
    event.preventDefault();
    if (row) void openSidebar(row.dataset.uid, "block");
    else void openSidebar(element.dataset.uid);
  }

  function onContextMenu(event) {
    if (event.target.closest?.(".compass-part")) {
      event.preventDefault();
      return;
    }
    const element = event.target.closest?.(".compass-node, .compass-edge, .compass-row[data-uid]");
    if (!element) {
      if (!stage.contains(event.target)) return;
      event.preventDefault();
      hideFloating();
      let added = 0;
      for (const item of features.collect("stageMenu", event)) {
        if (!item?.title || typeof item.run !== "function") continue;
        menuItem(item.title, item.run);
        added += 1;
      }
      if (added > 0) {
        placeFloating(menu, event.clientX, event.clientY);
        menu.querySelector("button")?.focus();
      }
      return;
    }
    event.preventDefault();
    if (element.classList.contains("compass-row")) {
      hideFloating();
      renderMenu([
        { title: "Focus here", run: () => focusUid(element.dataset.uid) },
        ...(canSidebar ? [{ title: "Open in sidebar", run: () => openSidebar(element.dataset.uid, "block") }] : []),
      ]);
      placeFloating(menu, event.clientX, event.clientY);
      return;
    }
    if (element.classList.contains("compass-edge")) showEdgeMenu(element.dataset.uid, event.clientX, event.clientY);
    else showMenu(element.dataset.uid, event.clientX, event.clientY);
  }

  // ---- search ----

  function hideResults() {
    results.hidden = true;
    results.replaceChildren();
    activeResult = 0;
  }

  function cachedRecents() {
    if (recentCache) return recentCache;
    try {
      recentCache = host.recents();
    } catch (error) {
      console.error("[compass] recents", error);
      recentCache = { pages: [], drawings: [] };
    }
    if (!recentCache || typeof recentCache !== "object") recentCache = { pages: [], drawings: [] };
    return recentCache;
  }

  function todayPage(pages) {
    const scope = globalThis.window ?? globalThis;
    const dateToPageUid = (scope.roamAlphaAPI ?? globalThis.roamAlphaAPI)?.util?.dateToPageUid;
    if (typeof dateToPageUid !== "function") return null;
    let uid;
    try {
      uid = dateToPageUid(new Date());
    } catch (error) {
      console.error("[compass] today", error);
      return null;
    }
    if (typeof uid !== "string") return null;
    const match = (pages ?? []).find((row) => row?.uid === uid);
    const title = typeof match?.title === "string" && match.title ? match.title : uid;
    return { uid, title };
  }

  function showEmptyQuery() {
    const cache = cachedRecents();
    const rows = emptyQueryRows({
      pins: settings?.pins ?? [],
      today: todayPage(cache.pages),
      pages: cache.pages,
      drawings: cache.drawings,
      limit: 8,
    });
    if (!rows.length) {
      hideResults();
      return;
    }
    results.replaceChildren();
    activeResult = 0;
    const rowFacts = facts(rows.map((row) => ({ uid: row.uid, kind: "page", title: row.title })));
    for (const [index, row] of rows.entries()) {
      const info = typeInfo({ uid: row.uid, kind: "page", title: row.title }, rowFacts);
      const item = button(`compass-result${index === 0 ? " compass-result-active" : ""}`);
      const ic = iconSpan(info.icon, "compass-type-icon");
      applyHue(ic, info.hue);
      item.append(ic, el("span", "compass-result-title", row.title));
      item.dataset.uid = row.uid;
      item.setAttribute("role", "option");
      results.append(item);
    }
    results.hidden = false;
  }

  function markResult() {
    const items = [...results.querySelectorAll(".compass-result")];
    items.forEach((item, index) => item.classList.toggle("compass-result-active", index === activeResult));
    items[activeResult]?.scrollIntoView?.({ block: "nearest" });
  }

  function runSearch() {
    const text = searchInput.value.trim();
    if (!text) {
      showEmptyQuery();
      return;
    }
    if (!titleCache) titleCache = host.titles();
    const found = rankTitles(titleCache, text, 20);
    results.replaceChildren();
    activeResult = 0;
    const canDraw = canDrawings && Boolean(settings?.drawings ?? readSettings()?.drawings) && Boolean(plexus());
    if (!found.length) activeResult = -1;
    if (!found.length && !canDraw) results.append(el("div", "compass-result-none", "No page by that name"));
    const rowFacts = facts(found.map((row) => ({ uid: row.uid, kind: "page", title: row.title })));
    for (const [index, row] of found.entries()) {
      const info = typeInfo({ uid: row.uid, kind: "page", title: row.title }, rowFacts);
      const item = button(`compass-result${index === 0 ? " compass-result-active" : ""}`);
      const ic = iconSpan(info.icon, "compass-type-icon");
      applyHue(ic, info.hue);
      item.append(ic, el("span", "compass-result-title", row.title));
      item.dataset.uid = row.uid;
      item.setAttribute("role", "option");
      results.append(item);
    }
    if (canDraw) {
      const item = button("compass-result compass-result-drawing", `New drawing: ${text}`);
      item.dataset.newDrawing = text;
      item.setAttribute("role", "option");
      results.append(item);
    }
    results.hidden = false;
  }

  function chooseResult(uid) {
    if (!uid) return;
    hideResults();
    searchInput.value = "";
    stage.focus({ preventScroll: true });
    focusUid(uid);
  }

  async function newDrawing(title) {
    const api = plexus();
    if (!api || !title) return;
    hideResults();
    searchInput.value = "";
    stage.focus({ preventScroll: true });
    try {
      const made = await api.create({ title });
      titleCache = null;
      if (made?.pageUid && !lifecycle.disposed) focusUid(made.pageUid);
    } catch (error) {
      console.error("[compass] new drawing", error);
      setStatus("Plexus could not create the drawing.");
    }
  }

  function chooseItem(item) {
    if (item?.dataset.newDrawing) void newDrawing(searchInput.value.trim() || item.dataset.newDrawing);
    else chooseResult(item?.dataset.uid);
  }

  function onSearchKey(event) {
    const items = [...results.querySelectorAll(".compass-result")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!items.length) return;
      activeResult = clamp(activeResult + (event.key === "ArrowDown" ? 1 : -1), 0, items.length - 1);
      markResult();
    } else if (event.key === "Enter") {
      event.preventDefault();
      chooseItem(items[activeResult]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!results.hidden) hideResults();
      else stage.focus({ preventScroll: true });
    }
  }

  // ---- keyboard ----

  function firstIn(zone) {
    return hood?.nodes.find((node) => node.zone === zone)?.uid ?? null;
  }

  function onKey(event) {
    if (root.hidden) return;
    const peekFeature = features.get("peek");
    const peekKey = peekFeature?.guardKey?.(event) ?? "outside";
    if (peekKey === "pass") return;
    if (peekKey === "close-peek") {
      event.preventDefault();
      void peekFeature.close({ restoreFocus: true });
      return;
    }
    if ((event.key === "Control" || event.key === "Meta") && hoverNode?.dataset?.uid) {
      showHover(hoverNode.dataset.uid, hoverX, hoverY);
    }
    if (event.key === "Alt" && hoverNode?.dataset?.uid && settings?.hoverDim === "alt") {
      markHover(root, hoverNode, { mode: "alt", altKey: true });
    }
    // Keys typed in Roam itself (the sidecar, a block) belong to Roam.
    if (!root.contains(event.target) && event.target !== document.body) return;
    const typing = isTypingTarget(event.target);
    const addFeature = features.get("add");
    const addOpen = Boolean(addFeature?.isOpen?.());
    if (event.key === "Escape") {
      if (pointer?.dragging) {
        pointer = null;
        endDrag();
      } else {
        const floating = {
          id: "menu",
          layer: "popover",
          close: () => {
            if (menu.hidden && details.hidden && results.hidden) return false;
            hideFloating();
            return true;
          },
        };
        if (!features.escape(event, [floating]) && !standalone) close();
      }
      event.preventDefault();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      if (addOpen) addFeature.close();
      searchInput.focus();
      searchInput.select();
      return;
    }
    if (addOpen) return;
    if (typing) return;
    if (features.any("onKey", event)) {
      event.preventDefault();
      return;
    }
    if (event.altKey && event.key === "ArrowLeft") {
      event.preventDefault();
      goBack();
      return;
    }
    if (event.altKey && event.key === "ArrowRight") {
      event.preventDefault();
      goForward();
      return;
    }
    const element = event.target.closest?.(".compass-node");
    if (
      element
      && element.dataset.kind !== "group"
      && !event.altKey
      && !event.ctrlKey
      && !event.metaKey
      && (event.key === "Enter" || (event.key === " " && !event.shiftKey))
    ) {
      event.preventDefault();
      if (event.shiftKey) {
        if (canSidebar) void openSidebar(element.dataset.uid);
      } else if (!element.classList.contains("compass-node-center")) focusUid(element.dataset.uid);
      return;
    }
    const focusedEdge = event.target.closest?.(".compass-edge");
    if (focusedEdge?.dataset?.uid && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      const rect = focusedEdge.getBoundingClientRect();
      showEdgeMenu(focusedEdge.dataset.uid, rect.left + rect.width / 2, rect.top + rect.height / 2);
      return;
    }
    if (element && (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))) {
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      showMenu(element.dataset.uid, rect.left + 8, rect.bottom);
      return;
    }
    const arrows = { ArrowUp: "north", ArrowDown: "south", ArrowLeft: "west", ArrowRight: "east" };
    if (arrows[event.key] && !event.altKey && (event.target === stage || element?.classList.contains("compass-node-center"))) {
      const uid = firstIn(arrows[event.key]);
      if (uid) {
        event.preventDefault();
        nodeEls.get(uid)?.focus({ preventScroll: true });
      }
    }
  }

  function onKeyUp(event) {
    if (features.get("peek")?.contains?.(event.target)) return;
    if (event.key === "Alt" && hoverNode?.dataset?.uid && settings?.hoverDim === "alt") {
      markHover(root, hoverNode, { mode: "alt", altKey: false });
      return;
    }
    if (event.key !== "Control" && event.key !== "Meta") return;
    clearHover();
  }

  const dom = Object.freeze({
    root,
    bar,
    stage,
    world,
    edgeLayer,
    pinRow,
    menu,
    details,
    status,
    searchInput,
  });
  const state = Object.freeze({
    get current() { return current; },
    get hood() { return hood; },
    get geometry() { return geometry; },
    get settings() { return settings; },
    get snapshot() { return snapshot; },
    get zoom() { return zoom; },
    get panX() { return panX; },
    get panY() { return panY; },
    get isOpen() { return !root.hidden; },
    get lens() { return { ...lens }; },
    nodeEls,
    back,
    forward,
  });
  function openBoard(boardUid, opts) {
    const api = diagramApi();
    if (!boardUid || typeof api?.open !== "function") return;
    compassNavUntil = Date.now() + 800;
    const options = opts && typeof opts === "object" ? opts : {};
    // The overlay covers the main window, so a board opened there would stay hidden behind it.
    if (!options.sidebar) close();
    try {
      Promise.resolve(api.open(boardUid, options)).catch((error) => console.error("[compass] board", error));
    } catch (error) {
      console.error("[compass] board", error);
    }
  }

  const ctx = Object.freeze({
    extensionAPI,
    lifecycle,
    host,
    features,
    dom,
    el,
    button,
    iconSpan,
    iconButton,
    applyHue,
    typeInfo,
    cachedTypeInfo,
    centerTypeName,
    emptyNode,
    edgeFromCenter,
    isZoneExpanded,
    svg,
    guard,
    clamp,
    curve,
    later,
    cancel,
    boardsStale,
    frame,
    state,
    titleOf,
    nodeKind,
    focusUid,
    goBack,
    goForward,
    load,
    rebuild,
    render,
    fit,
    close,
    setStatus,
    placeFloating,
    hideFloating,
    menuItem,
    showMenu,
    showEdgeMenu,
    showDetails,
    openZonePop,
    openSidebar,
    openMain,
    openBoard,
    togglePin,
    toggleOutline,
    savePins,
    clientToWorld,
    setCamera,
    setGeometry,
    setLens,
    saveSetting,
    addBarButton,
    commands,
    facts,
    cachedFacts,
    sessionAttrs: () => sessionPageAttrs,
    hiddenHere,
  });
  for (const create of FEATURES) features.add(create(ctx));

  // ---- wiring ----

  lifecycle.node(root, document.body);
  lifecycle.event(closeButton, "click", () => close());
  lifecycle.event(backButton, "click", () => goBack());
  lifecycle.event(forwardButton, "click", () => goForward());
  lifecycle.event(viewSeg, "click", (event) => {
    const segBtn = event.target.closest?.(".compass-view-seg-btn");
    if (!segBtn?.dataset?.view) return;
    guard(() => features.get("views")?.set?.(segBtn.dataset.view))();
  });
  lifecycle.event(labelsButton, "click", guard(() => toggleLabels()));
  lifecycle.event(sidecarButton, "click", guard(() => toggleSidecar()));
  lifecycle.event(pinButton, "click", guard(() => togglePin()));
  lifecycle.event(outlineButton, "click", guard(() => toggleOutline()));
  lifecycle.event(related, "click", (event) => {
    const item = event.target.closest?.(".compass-related-item");
    if (!item?.dataset.uid) return;
    event.preventDefault();
    event.stopPropagation();
    const uid = item.dataset.uid;
    const api = plexus();
    if (typeof api?.open === "function") {
      compassNavUntil = Date.now() + 800;
      Promise.resolve(api.open(uid)).catch((error) => console.error("[compass] related open", error));
      return;
    }
    void host.openInMain(uid);
  });
  lifecycle.event(stage, "pointerover", (event) => {
    const edge = event.target.closest?.(".compass-edge");
    if (edge) {
      showEdgeTip(edge, event.clientX, event.clientY);
      return;
    }
    const node = event.target.closest?.(".compass-node");
    if (!node?.dataset.uid) return;
    hideEdgeTip();
    markHover(root, node, { mode: settings?.hoverDim ?? "always", altKey: event.altKey });
    hoverNode = node;
    hoverX = event.clientX;
    hoverY = event.clientY;
    if (event.ctrlKey || event.metaKey) showHover(node.dataset.uid, event.clientX, event.clientY);
    else clearHover();
    markCross(node.dataset.uid);
  });
  lifecycle.event(stage, "pointermove", (event) => {
    const edge = event.target.closest?.(".compass-edge");
    if (edge && !pointer?.dragging) {
      showEdgeTip(edge, event.clientX, event.clientY);
    } else if (hoverEdge && !edge) {
      hideEdgeTip();
    }
  });
  lifecycle.event(stage, "pointerout", (event) => {
    if (hoverEdge && !event.relatedTarget?.closest?.(".compass-edge")) {
      hideEdgeTip();
    }
    if (event.relatedTarget?.closest?.(".compass-node")) return;
    clearHover();
    markHover(root, null);
    markCross(null);
    hoverNode = null;
  });
  lifecycle.event(globalThis, "hashchange", () => { void onHashChange(); });
  lifecycle.event(pinRow, "click", (event) => {
    const remove = event.target.closest?.(".compass-pin-remove");
    if (remove) {
      void savePins((settings?.pins ?? []).filter((pin) => pin.uid !== remove.dataset.uid))
        .catch((error) => console.error("[compass]", error));
      return;
    }
    const jump = event.target.closest?.(".compass-pin-jump");
    if (jump) focusUid(jump.dataset.uid);
  });
  lifecycle.event(searchInput, "focus", () => {
    if (!searchInput.value.trim()) showEmptyQuery();
  });
  lifecycle.event(searchInput, "input", () => {
    searchTimer = cancel(searchTimer);
    searchTimer = later(() => {
      searchTimer = null;
      runSearch();
    }, 60);
  });
  lifecycle.event(searchInput, "keydown", onSearchKey);
  lifecycle.event(results, "mousedown", (event) => event.preventDefault());
  lifecycle.event(results, "click", (event) => chooseItem(event.target.closest?.(".compass-result")));
  lifecycle.event(stage, "click", onStageClick);
  lifecycle.event(stage, "dblclick", onStageDoubleClick);
  lifecycle.event(stage, "contextmenu", onContextMenu);
  lifecycle.event(stage, "wheel", onWheel, { passive: false });
  lifecycle.event(root, "pointerdown", onPointerDown);
  lifecycle.event(globalThis, "pointermove", onPointerMove);
  lifecycle.event(globalThis, "pointerup", onPointerUp);
  lifecycle.event(globalThis, "pointercancel", onPointerUp);
  lifecycle.event(globalThis, "resize", () => { if (!root.hidden) placeFrame(); });
  if (typeof globalThis.ResizeObserver === "function") {
    frameObserver = new globalThis.ResizeObserver(() => {
      syncFrameObservers();
      if (!root.hidden) placeFrame(false);
    });
    stageObserver = new globalThis.ResizeObserver(() => {
      if (!root.hidden) {
        refitIfResized();
        repositionAddPop();
      }
    });
    syncFrameObservers();
    stageObserver.observe(stage);
  }
  lifecycle.add(detachKeyListeners);
  lifecycle.event(globalThis, "roam-plexus:ready", onPlexusReady);
  lifecycle.event(globalThis, "roam-plexus:unload", onPlexusUnload);
  subscribePlexus();
  lifecycle.add(() => {
    const peekClose = features.get("peek")?.close?.({ restoreFocus: false });
    frameObserver?.disconnect();
    frameObserver = null;
    stageObserver?.disconnect();
    stageObserver = null;
    observedMain = null;
    observedSidebar = null;
    if (plexusOff) plexusOff();
    dropAllThumbs();
    dropBoardHovers();
    revokePartUrls();
    clearHover();
    for (const id of timers) globalThis.clearTimeout(id);
    timers.clear();
    root.hidden = true;
    return peekClose;
  });
  applyCamera(false);
  updateButtons();

  const view = {
    repullIfOpen,
    toggle,
    focusPage,
    focusBlock,
    openView,
    openWander,
    openRelationWord,
    openWordPicker,
    focusUid,
    isOpen,
    hideResults,
  };
  return { ...view, ctx, features, installCommands: () => registerCommands({ extensionAPI, lifecycle, host, view }) };
}

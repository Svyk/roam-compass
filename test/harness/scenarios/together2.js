import { BACKLINK_PULL_CAP } from "../../../src/host.js";

const NOW = 1_760_000_000_000;
const MENTION_COUNT = 1100;
const PARTNER_COUNT = 30;

function waitFor(predicate, timeoutMs = 4000, stepMs = 40) {
  return new Promise((resolve) => {
    const start = Date.now();
    const tick = () => {
      try {
        const val = predicate();
        if (val) {
          resolve(val);
          return;
        }
      } catch {
        // Keep polling until ready.
      }
      if (Date.now() - start >= timeoutMs) {
        resolve(null);
        return;
      }
      setTimeout(tick, stepMs);
    };
    tick();
  });
}

// One hub with more than 1,000 backlinks, a crowded friends side whose pages all carry a Status, and
// the extra pages the Mind Map branches need. Everything is made up and neutral.
function buildSession(graph) {
  const block = (uid, string, order, children = []) => ({
    uid, string, order, editTime: NOW, createTime: NOW, children,
  });
  const partnerBlocks = [];
  for (let i = 1; i <= PARTNER_COUNT; i += 1) {
    const num = String(i).padStart(2, "0");
    graph.pages.push({
      uid: `p-partner-${num}`,
      title: `Partner ${num}`,
      editTime: NOW - i,
      createTime: NOW - i - 1000,
      children: [block(`b-partner-${num}-status`, "Status:: Todo", 0)],
    });
    partnerBlocks.push(block(`b-alpha-partner-${num}`, `[[Partner ${num}]]`, i - 1));
  }
  const alpha = graph.pages.find((page) => page.uid === "p-alpha");
  alpha.children.push(block("b-alpha-partners", "Friend::", alpha.children.length, partnerBlocks));

  const mentionBlocks = [];
  for (let i = 1; i <= MENTION_COUNT; i += 1) {
    mentionBlocks.push(block(`b-field-${i}`, `Entry ${i} on [[Project Alpha]]`, i - 1));
  }
  graph.pages.push({ uid: "p-field-notes", title: "Field Notes", editTime: NOW, createTime: NOW, children: mentionBlocks });

  for (const [uid, title, parentUid, attribute] of [
    ["p-portfolio", "Portfolio", "p-programs", "Parent"],
    ["p-partner-team", "Partner Team", "p-beta", "Friend"],
    ["p-audit", "Audit Findings", "p-risk", "Challenger"],
  ]) {
    graph.pages.push({ uid, title, editTime: NOW, createTime: NOW, children: [] });
    const parent = graph.pages.find((page) => page.uid === parentUid);
    parent.children.push(block(`b-link-${uid}`, `${attribute}:: [[${title}]]`, parent.children.length));
  }
  const taskOne = graph.pages.find((page) => page.uid === "p-task-1");
  taskOne.children.push(block("b-t1-friend-two", "Friend:: [[Task Two]]", taskOne.children.length));
  const detail = graph.pages.find((page) => page.uid === "p-detail-a1");
  detail.children.push(block("b-da1-child-one", "Child:: [[Task One]]", detail.children.length));
  graph._notify?.();
}

function titleOf(el) {
  return el?.querySelector?.(".compass-node-title")?.textContent?.trim() ?? "";
}

function pointerDrag(source, target, win = window, doc = document) {
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const sx = from.left + from.width / 2;
  const sy = from.top + from.height / 2;
  const ex = to.left + to.width / 2;
  const ey = to.top + to.height / 2;
  source.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: sx, clientY: sy }));
  doc.dispatchEvent(new win.PointerEvent("pointermove", { bubbles: true, cancelable: true, buttons: 1, pointerId: 1, isPrimary: true, clientX: (sx + ex) / 2, clientY: (sy + ey) / 2 }));
  doc.dispatchEvent(new win.PointerEvent("pointermove", { bubbles: true, cancelable: true, buttons: 1, pointerId: 1, isPrimary: true, clientX: ex, clientY: ey }));
  doc.dispatchEvent(new win.PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, buttons: 0, pointerId: 1, isPrimary: true, clientX: ex, clientY: ey }));
}

export const SCENARIOS = {
  async together2(h) {
    const isDark = new URLSearchParams(window.location.search).get("theme") === "dark";
    const api = h.harness.host.roamApi;
    const graph = h.harness.graph;
    buildSession(graph);

    // Roam API reads for the whole session, by phase. A phase starts from zero counters.
    const ledger = [];
    const mark = (phase) => {
      const { pull, pull_many: pullMany, q } = api.counts;
      ledger.push({ phase, pull, pullMany, q });
      api.resetCounts();
    };
    const readsSince = () => api.counts.pull + api.counts.pull_many + api.counts.q;

    // 1. The hub: more than 1,000 backlinks, an honest total, a crowded friends side.
    api.resetCounts();
    await h.open("p-alpha");
    mark("open the hub");
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "the session opens on the hub");
    let backlinks = 0;
    for (const page of graph.pages) {
      const walk = (blocks) => { for (const b of blocks ?? []) { if ((b.string ?? "").includes("[[Project Alpha]]")) backlinks += 1; walk(b.children); } };
      walk(page.children);
    }
    h.assert(backlinks > BACKLINK_PULL_CAP, `the hub has more than ${BACKLINK_PULL_CAP} backlinks (${backlinks})`);
    h.equal(h.text(".compass-hub-total"), `Showing ${BACKLINK_PULL_CAP.toLocaleString("en-US")} of ${backlinks.toLocaleString("en-US")} links to this page`, "the hub line gives the honest total");
    const westStack = h.q('.compass-stack[data-side="west"]');
    h.assert(Boolean(westStack), "the friends side becomes a stack");
    const stackCount = h.text('.compass-stack[data-side="west"] .compass-stack-count');
    h.assert(stackCount.startsWith("12 of 3"), `the stack header counts every friend (got "${stackCount}")`);

    // Wheel, hover and keys on the crowded map read nothing, apart from one delayed, cached count read.
    api.resetCounts();
    const southBefore = h.q('.compass-stack[data-side="west"] .compass-node')?.dataset?.uid;
    h.wheel('.compass-stack[data-side="west"]', { deltaY: 400 });
    await h.wait(40);
    h.assert(h.q('.compass-stack[data-side="west"] .compass-node')?.dataset?.uid !== southBefore, "the wheel scrolls the stack");
    h.equal(readsSince(), 0, "scrolling the stack reads nothing from Roam");
    mark("wheel");
    h.q(".compass-stage").focus();
    for (const key of ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"]) h.key(key);
    h.equal(readsSince(), 0, "arrow keys read nothing from Roam");
    await h.wait(450);
    h.assert(readsSince() <= 1, `the selected card's counts come in one delayed read (got ${readsSince()})`);
    mark("keys");
    const hoverNodes = h.qa('.compass-stack[data-side="west"] .compass-node').slice(0, 4);
    for (const nodeEl of hoverNodes) {
      nodeEl.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
      await h.wait(15);
      nodeEl.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: h.q(".compass-stage") }));
    }
    h.equal(readsSince(), 0, "a quick pass over four cards reads nothing before the delay");
    mark("quick hover");
    const holdNode = h.q('.compass-node[data-uid="p-task-2"]');
    holdNode.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
    await h.wait(450);
    h.assert(readsSince() <= 1, `a held hover makes one delayed read (got ${readsSince()})`);
    holdNode.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: h.q(".compass-stage") }));
    mark("held hover");
    holdNode.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
    await h.wait(450);
    h.equal(readsSince(), 0, "hovering the same card again reads nothing (cached)");
    holdNode.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: h.q(".compass-stage") }));
    mark("cached hover");

    // 2. Filter the crowded side, then hide one neighbor here.
    h.click('.compass-stack[data-side="west"] .compass-stack-count');
    await h.wait(30);
    const filter = h.q('.compass-stack[data-side="west"] .compass-stack-filter:not([hidden])');
    h.assert(Boolean(filter), "the stack header opens the filter");
    h.type(filter, "partner 07");
    await h.wait(40);
    h.equal(h.qa('.compass-stack[data-side="west"] .compass-node').length, 1, "the filter narrows the side to one card");
    h.equal(titleOf(h.q('.compass-stack[data-side="west"] .compass-node')), "Partner 07", "the match is Partner 07");
    h.key("Escape");
    await h.wait(40);
    h.assert(h.text('.compass-stack[data-side="west"] .compass-stack-count').startsWith("12 of 3"), "Escape clears the filter");
    h.assert(!h.q(".compass-root").hidden, "Escape on the filter leaves Compass open");

    const hideTarget = h.qa('.compass-stack[data-side="west"] .compass-node').find((el) => titleOf(el).startsWith("Partner"));
    const hiddenUid = hideTarget.dataset.uid;
    const hiddenTitle = titleOf(hideTarget);
    h.contextmenu(hideTarget);
    await h.wait(30);
    const hideItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => h.text(el) === "Hide here");
    h.assert(Boolean(hideItem), "the node menu offers Hide here");
    h.click(hideItem);
    await h.wait(80);
    h.equal(h.q(`.compass-node[data-uid="${hiddenUid}"]`), null, `Hide here removes ${hiddenTitle} from the map`);
    h.assert(h.text('.compass-stack[data-side="west"] .compass-stack-count').startsWith("12 of 3"), "the stack count follows the hidden card");

    // 3. Peek a node with Space, type in its editor, close it without leaving the map.
    const riskNode = h.q('.compass-node[data-uid="p-risk"]');
    h.assert(Boolean(riskNode), "Risk Register is drawn");
    riskNode.focus();
    h.key(" ");
    await h.wait(30);
    h.assert(h.features("peek").isOpen(), "Space opens the peek card");
    h.equal(h.text(".compass-peek-title"), "Risk Register", "the card shows Risk Register");
    const peekEditor = h.q(".compass-peek-body .compass-fake-textarea");
    h.assert(Boolean(peekEditor), "the card holds an editor");
    h.type(peekEditor, "Reviewed in the weekly check");
    h.equal(graph.pages.find((page) => page.uid === "p-risk").children[0].string, "Reviewed in the weekly check", "typing reaches the page behind the card");
    h.assert(h.features("peek").isOpen(), "typing keeps the card open");
    h.key("Escape");
    await h.wait(20);
    h.assert(h.features("peek").isOpen(), "the first Escape in the editor belongs to Roam and leaves the editor");
    h.key("Escape");
    await h.wait(30);
    h.assert(!h.features("peek").isOpen(), "the next Escape closes the card");
    h.assert(!h.q(".compass-root").hidden, "closing the card leaves the overlay open");
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "the center did not change");
    mark("filter, hide and peek");

    // 4. Types: give Task a star and a purple hue, then set that type on Risk Register.
    h.click(".compass-more");
    await h.wait(30);
    h.click('.compass-menu-item[data-command="words"]');
    await h.wait(40);
    h.click('.compass-words-tab[data-tab="types"]');
    await h.wait(40);
    h.click('tr.compass-types-row[data-type="Task"] .compass-types-icon-btn');
    await h.wait(30);
    h.click('.compass-types-icon-choice[data-icon="star"]');
    await h.wait(60);
    h.click('tr.compass-types-row[data-type="Task"] .compass-words-swatch[data-hue="purple"]');
    await h.wait(60);
    h.click(".compass-words-close");
    await h.wait(30);
    h.contextmenu('.compass-node[data-uid="p-risk"]');
    await h.wait(30);
    h.click(h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => h.text(el) === "Set type…"));
    await h.wait(40);
    h.click('.compass-set-type-item[data-type="Task"]');
    await h.wait(120);
    const typedRisk = h.q('.compass-node[data-uid="p-risk"]');
    h.assert(Boolean(typedRisk?.querySelector(".bp3-icon-star")), "Risk Register shows the star icon of its new type");
    h.equal(typedRisk?.dataset?.hue, "purple", "Risk Register takes the purple hue of its new type");
    h.equal(h.harness.host.pageAttributes(["p-risk"])["p-risk"]?.type?.values?.length, 1, "Risk Register holds one type block");

    // 5. Trail: drag a strip item to the north side; the add popover opens filled in, and cancels.
    await h.open("p-task-1");
    await h.open("p-alpha");
    const strip = h.q(".compass-trail-strip:not([hidden])");
    h.assert(Boolean(strip), "the trail strip is drawn");
    const stripItem = h.q('.compass-trail-strip-item[data-uid="p-task-1"]');
    h.equal(stripItem?.dataset?.draggable, "true", "the strip item can be dragged");
    const stage = h.rect(".compass-stage");
    const writesBefore = h.calls("writeAttribute").length + h.calls("createPage").length;
    const itemRect = h.rect(stripItem);
    stripItem.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: itemRect.left + 8, clientY: itemRect.top + 8,
    }));
    document.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, cancelable: true, buttons: 1, clientX: stage.left + stage.width / 2, clientY: stage.top + 40,
    }));
    document.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: stage.left + stage.width / 2, clientY: stage.top + 40,
    }));
    await h.wait(80);
    h.assert(Boolean(h.q(".compass-add-pop:not([hidden])")), "dropping the strip item on the north side opens the add popover");
    h.equal(h.text(".compass-add-owner"), "Project Alpha", "the popover owner is the center");
    h.equal(h.text(".compass-add-target"), "Task One", "the popover target is the dragged page");
    h.equal(h.q(".compass-add-word")?.dataset?.side, "north", "the popover side is north");
    h.key("Escape");
    await h.wait(40);
    h.assert(!h.q(".compass-add-pop:not([hidden])"), "Escape cancels the add popover");
    h.equal(h.calls("writeAttribute").length + h.calls("createPage").length, writesBefore, "the cancelled drop wrote nothing");

    // 6. Layout: density and node width, and the stacked side follows both.
    h.click(".compass-layout-btn");
    await h.wait(40);
    h.assert(Boolean(h.q(".compass-layout-panel:not([hidden])")), "the layout popover opens");
    const stackRowBefore = h.rect('.compass-stack[data-side="west"] .compass-node');
    const stackBefore = h.rect('.compass-stack[data-side="west"]');
    const zoomBefore = h.harness.overlay.ctx.state.zoom;
    h.click('.compass-layout-seg-btn[data-density="compact"]');
    await h.wait(100);
    const stackRowCompact = h.rect('.compass-stack[data-side="west"] .compass-node');
    h.assert(stackRowCompact.height < stackRowBefore.height, `compact density shrinks the stacked cards (${Math.round(stackRowCompact.height)} < ${Math.round(stackRowBefore.height)})`);
    const widthSlider = h.q('input[data-layout-input="nodeWidth"]');
    widthSlider.value = "240";
    widthSlider.dispatchEvent(new Event("input", { bubbles: true }));
    widthSlider.dispatchEvent(new Event("change", { bubbles: true }));
    await h.wait(120);
    h.equal(h.q('.compass-node[data-zone="south"]')?.style?.width, "240px", "a south card takes the 240px width");
    const stackAfter = h.rect('.compass-stack[data-side="west"]');
    h.assert(stackAfter.width / h.harness.overlay.ctx.state.zoom > stackBefore.width / zoomBefore + 30, `the stacked side grows with the node width (${Math.round(stackAfter.width / h.harness.overlay.ctx.state.zoom)} > ${Math.round(stackBefore.width / zoomBefore)})`);
    h.equal(h.q('.compass-stack[data-side="west"] .compass-node')?.style?.width, "240px", "stacked cards take the new width");
    h.click(".compass-layout-reset-all");
    await h.wait(100);
    h.key("Escape");
    await h.wait(30);
    h.assert(!h.q(".compass-layout-panel:not([hidden])"), "Escape closes the layout popover");
    mark("types, trail and layout");

    // 7. Facets: Status categories, the hidden neighbor stays hidden, filter one category, drag, confirm, Undo.
    await h.setting("compass-max-zone", "40");
    await h.setting("compass-facets-presets", [
      {
        id: "status-explicit",
        name: "Status stages",
        source: "attribute",
        attribute: "Status",
        layout: "horizontal",
        categories: [
          { id: "todo", label: "Todo", values: ["Todo"], color: "blue" },
          { id: "doing", label: "Doing", values: ["Doing"], color: "amber" },
          { id: "done", label: "Done", values: ["Done"], color: "green" },
        ],
      },
    ]);
    await h.features("views").set("facets", "status-explicit");
    await h.wait(250);
    const region = (id) => h.q(`.compass-facets .compass-facet-region[data-region="${id}"]`);
    const cards = (id) => h.qa(`.compass-facets .compass-facet-card[data-region="${id}"] .compass-node-title`).map((el) => el.textContent.trim());
    h.assert(Boolean(region("todo")?.classList.contains("compass-stack")), `the crowded Todo category is a stack (${h.qa(".compass-facets [data-paint=region]").map((el) => el.className + "|" + el.dataset.region).join(" ; ")})`);
    const todoHead = region("todo")?.querySelector(".compass-stack-head .compass-stack-head-btn");
    const expectedTodo = PARTNER_COUNT - 1 + 1;
    h.assert(Boolean(todoHead?.textContent.includes(`of ${expectedTodo}`)), `the Todo header counts the visible pages (got "${todoHead?.textContent}")`);
    h.equal(h.q(`.compass-facets .compass-facet-card[data-uid="${hiddenUid}"]`), null, `${hiddenTitle} stays hidden in Facets`);
    h.click(todoHead);
    await h.wait(40);
    const facetFilter = h.q(".compass-facets .compass-stack-filter");
    h.assert(Boolean(facetFilter), "the category header opens the same filter");
    h.type(facetFilter, "partner 1");
    await h.wait(40);
    h.equal(cards("todo").length, 10, "the filter narrows Todo to Partner 10 to 19");
    h.key("Escape");
    await h.wait(60);
    h.assert(!h.q(".compass-root").hidden, "Escape on the category filter leaves Compass open");
    h.assert(h.q(`.compass-facets .compass-facet-card[data-uid="${hiddenUid}"]`) === null, "the hidden neighbor is still hidden after the filter");

    const task1 = h.q('.compass-facets .compass-facet-card[data-uid="p-task-1"]');
    const doneRegion = region("done");
    h.assert(Boolean(task1 && doneRegion), "Task One and the Done category are drawn");
    const statusBefore = graph.pages.find((page) => page.uid === "p-task-1").children.find((b) => b.uid === "b-t1-status").string;
    pointerDrag(task1, doneRegion);
    await h.wait(80);
    h.assert(Boolean(h.q(".compass-facets-confirm-backdrop:not([hidden])")), "dragging a card to another category asks to confirm");
    h.equal(h.text(".compass-facets-confirm-after .compass-facets-confirm-code"), "Status:: Done", "the confirm shows the new value");
    h.click(".compass-facets-confirm-save");
    await h.wait(300);
    h.assert(cards("done").includes("Task One"), "Task One moves to Done after the write");
    h.click(".compass-facets-undo");
    await h.wait(300);
    h.assert(cards("doing").includes("Task One"), "Undo returns Task One to Doing");
    h.equal(graph.pages.find((page) => page.uid === "p-task-1").children.find((b) => b.uid === "b-t1-status").string, statusBefore, "Undo restores the exact block text");
    mark("facets");

    // 8. Mind Map: unfold a branch in each direction, see a repeat and a cross-link.
    await h.setting("compass-cross-links", true);
    await h.features("views").set("mindmap");
    await h.wait(250);
    const mm = (title) => h.qa(".compass-mindmap .compass-node").find((el) => titleOf(el) === title) ?? null;
    h.equal(h.q(`.compass-mindmap .compass-node[data-uid="${hiddenUid}"]`), null, `${hiddenTitle} stays hidden in the Mind Map`);
    for (const [from, expectTitle, zone] of [
      ["Programs", "Portfolio", "north"],
      ["Project Beta", "Partner Team", "west"],
      ["Risk Register", "Audit Findings", "east"],
      ["Subtask A", "Detail A1", "south"],
    ]) {
      const chevron = mm(from)?.querySelector(".compass-mm-chevron");
      h.assert(Boolean(chevron), `${from} has an unfold chevron`);
      h.click(chevron);
      await h.wait(60);
      h.assert(Boolean(mm(expectTitle)), `${expectTitle} appears after unfolding ${from}`);
      void zone;
    }
    h.click(mm("Detail A1")?.querySelector(".compass-mm-chevron"));
    await h.wait(60);
    h.equal(h.qa('.compass-mindmap .compass-node[data-uid="p-task-1"]').length, 2, "Task One is drawn twice");
    h.assert(Boolean(h.q(".compass-mindmap .compass-node.compass-mm-repeat .compass-mm-repeat-caption")), "the later copy carries the Repeated caption");
    h.assert(h.count(".compass-mm-cross") >= 1, `a cross-link line is drawn (got ${h.count(".compass-mm-cross")})`);
    h.assert(h.rect(mm("Portfolio")).bottom < h.rect(mm("Programs")).top, "Portfolio unfolds upward");
    h.assert(h.rect(mm("Partner Team")).right < h.rect(mm("Project Beta")).left, "Partner Team unfolds to the left");
    h.assert(h.rect(mm("Audit Findings")).right < h.rect(mm("Risk Register")).left, "Audit Findings unfolds further out on its side");
    const fit = h.q(".compass-corner-fit");
    if (fit) {
      h.click(fit);
      await h.wait(60);
    }
    h.noOverlap(".compass-node");
    mark("mind map");

    // 9. Export: build a pack for the hub, read it offline, check the reader offers no write action.
    await h.features("views").set("compass");
    await h.wait(150);
    const exp = h.features("export");
    exp.openInteractive();
    await waitFor(() => h.q('.compass-export-dialog-interactive[role="dialog"]') && !h.q(".compass-export-cancel-collect"));
    await h.wait(40);
    const next = () => h.click(h.q(".compass-export-next"));
    next();
    await h.wait(30);
    const statusAttr = h.q('input[data-attr="Status"]');
    if (statusAttr && !statusAttr.checked) statusAttr.click();
    next();
    await h.wait(30);
    h.assert(Boolean(h.q('[data-step-pane="3"]')), "the export reaches Review");
    next();
    await h.wait(30);
    h.type(".compass-export-reader-title", "Alpha Map");
    const themeButton = h.q(`button[data-reader-theme="${isDark ? "dark" : "light"}"]`);
    if (themeButton) h.click(themeButton);
    next();
    await h.wait(30);
    h.click(h.q(".compass-export-save-html"));
    const saved = await waitFor(() => exp.getLastInteractiveExport(), 6000);
    await h.wait(40);
    h.assert(Boolean(saved?.html), "the pack is built into one HTML file");
    mark("export");
    h.equal(saved.html.includes("Reviewed in the weekly check"), false, "page text typed in the session is not in the file");
    h.assert(!/Entry 1 on \[\[Project Alpha\]\]/.test(saved.html), "backlink text is not in the file");

    const probe = "<script>window.__compassReaderErrors=[];(function(){var e=console.error;console.error=function(){window.__compassReaderErrors.push([].map.call(arguments,String).join(' '));e.apply(console,arguments)};window.addEventListener('error',function(x){window.__compassReaderErrors.push('error: '+x.message)});window.addEventListener('unhandledrejection',function(x){window.__compassReaderErrors.push('rejection: '+x.reason)})})();</script>";
    const iframe = document.createElement("iframe");
    iframe.className = "compass-harness-reader-frame";
    iframe.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99999;background:#fbfbfa;";
    iframe.srcdoc = saved.html.replace("</head>", `${probe}</head>`);
    document.body.append(iframe);
    const reader = await waitFor(() => {
      const readerApi = iframe.contentWindow?.CompassReader;
      return readerApi && iframe.contentDocument?.querySelector(".compass-node-center") ? readerApi : null;
    }, 6000);
    h.assert(Boolean(reader), "the file boots the reader offline");
    await h.wait(150);
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    h.equal(doc.querySelector(".compass-root")?.dataset?.tone, isDark ? "dark" : "light", "the reader matches the session theme");
    reader.overlay.focusUid("p-task-1");
    await h.wait(120);
    h.equal(doc.querySelector(".compass-node-center .compass-node-title")?.textContent?.trim(), "Task One", "the reader's first step reaches Task One");
    reader.overlay.focusUid("p-task-2");
    await h.wait(120);
    h.equal(doc.querySelector(".compass-node-center .compass-node-title")?.textContent?.trim(), "Task Two", "the reader's second step reaches Task Two");
    h.assert(win.location.hash.includes("page=p-task-2"), `the reader hash follows the page (${win.location.hash})`);
    reader.overlay.focusUid("p-alpha");
    await h.wait(120);

    const READER_WRITE = /^(Peek|Hide here|Unlink|Rename|Set type|Add relation|Add another relation|Assign side|Pin|Unpin|Open in sidebar|Start writing|Link to (previous|next) day|Move to|Flip)/;
    h.equal(Object.values(reader.host.can).every((value) => value === false), true, "every reader capability is false");
    h.equal(doc.querySelectorAll(".compass-zone-add:not([hidden])").length, 0, "the reader has no add buttons");
    h.equal(doc.querySelectorAll(".compass-peek, .compass-node-peek:not([hidden]), .compass-center-peek:not([hidden])").length, 0, "the reader has no peek control");
    h.equal(doc.querySelector(".compass-export-btn"), null, "the reader has no export button");
    h.equal(doc.querySelectorAll('.compass-trail-strip-item[data-draggable="true"]').length, 0, "reader trail items cannot be dragged");
    h.equal(doc.querySelectorAll(".compass-hub-total").length, 0, "the reader draws no hub total");
    h.equal(doc.querySelector(`.compass-node[data-uid="${hiddenUid}"]:not(.compass-fade)`), null, "the reader keeps the hidden neighbor hidden");
    for (const element of [doc.querySelector(".compass-node:not(.compass-node-center)"), doc.querySelector(".compass-node-center"), doc.querySelector(".compass-stage")]) {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(new win.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rect.left + 8, clientY: rect.top + 8 }));
      await h.wait(40);
      const items = [...doc.querySelectorAll(".compass-menu:not([hidden]) .compass-menu-item")].map((el) => el.textContent.trim());
      h.equal(items.filter((item) => READER_WRITE.test(item)).length, 0, `a reader menu offers no write action (${items.join(" | ")})`);
      doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await h.wait(20);
    }
    const stripFirst = doc.querySelector(".compass-trail-strip-item");
    if (stripFirst) {
      const from = stripFirst.getBoundingClientRect();
      stripFirst.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: from.left + 6, clientY: from.top + 6 }));
      doc.dispatchEvent(new win.PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: from.left + 60, clientY: from.top - 200 }));
      doc.dispatchEvent(new win.PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: from.left + 60, clientY: from.top - 200 }));
      await h.wait(40);
    }
    h.equal(doc.querySelectorAll(".compass-add-pop:not([hidden])").length, 0, "a trail drag in the reader opens no popover");
    h.equal(JSON.stringify(win.__compassReaderErrors ?? ["missing probe"]), "[]", "the reader logged no error");

    const total = ledger.reduce((sum, row) => sum + row.pull + row.pullMany + row.q, 0);
    h.assert(true, `Roam API calls by phase (pull, pull_many, q): ${ledger.map((row) => `${row.phase} ${row.pull}/${row.pullMany}/${row.q}`).join("; ")}; total ${total}`);
  },
};

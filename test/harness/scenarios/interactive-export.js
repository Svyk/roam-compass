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

function mountReaderIframe(html) {
  const iframe = document.createElement("iframe");
  iframe.className = "compass-harness-reader-frame";
  iframe.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;z-index:99999;background:#fbfbfa;";
  iframe.srcdoc = html;
  document.body.append(iframe);
  return {
    iframe,
    cleanup() {
      iframe.remove();
    },
  };
}

async function runExportWizard(h, { excludeUid = "p-risk", readerTheme = "light", includeText = true, scope = null } = {}) {
  await h.open("p-alpha");

  const exp = h.features("export");
  h.assert(Boolean(exp?.openInteractive), "export.openInteractive is available");
  exp.openInteractive();

  await waitFor(() => h.q('.compass-export-dialog-interactive[role="dialog"]') && !h.q(".compass-export-cancel-collect"));
  await h.wait(60);

  if (scope) {
    // The Map scope follows what is drawn, so a page hidden here is not collected; Steps reaches it.
    h.click(`[data-scope-mode="${scope}"]`);
    await h.wait(60);
    await waitFor(() => !h.q(".compass-export-cancel-collect"));
    await h.wait(60);
  }

  const exportBtn = () => h.q(".compass-export-save-html");
  const nextBtn = () => h.q(".compass-export-next");
  const backBtn = () => h.q(".compass-export-back");

  // Step 1: Scope
  h.assert(Boolean(h.q('[data-step-pane="1"]')), "step 1 (Scope) is visible");
  h.equal(exportBtn()?.disabled, true, "Export is disabled on step 1 before Review");

  // Step 2: What goes in
  h.click(nextBtn());
  await h.wait(40);
  h.assert(Boolean(h.q('[data-step-pane="2"]')), "step 2 (What goes in) is visible");
  const textBox = h.q('input[data-opt="includeText"]');
  const dailyBox = h.q('input[data-opt="includeDaily"]');
  h.equal(textBox?.checked, false, "Page text defaults to off");
  h.equal(dailyBox?.checked, false, "Daily pages defaults to off");
  const attrBoxes = h.qa("input[data-attr]");
  h.assert(attrBoxes.every((b) => !b.checked), "attribute allow-list is empty by default");
  h.equal(exportBtn()?.disabled, true, "Export stays disabled on step 2 before Review");

  // Enable Status attribute so Facets Status board works in the reader.
  const statusAttr = h.q('input[data-attr="Status"]');
  if (statusAttr && !statusAttr.checked) {
    statusAttr.click();
    await h.wait(30);
  }
  if (includeText && textBox && !textBox.checked) {
    textBox.click();
    await h.wait(30);
  }

  // Step 3: Review
  h.click(nextBtn());
  await h.wait(40);
  h.assert(Boolean(h.q('[data-step-pane="3"]')), "step 3 (Review) is visible");
  h.equal(exportBtn()?.disabled, false, "Export enables once Review is shown");
  h.assert(h.qa(".compass-export-type-pill").length > 0, "Review shows counts per type");
  h.assert(
    h.qa(".compass-export-review-warnings .compass-export-warning").some((el) => /mention/i.test(el.textContent || "")),
    "Review warns about pages reached only through a mention",
  );

  // Verify review gate re-disables Export when step 2 changes.
  h.click(backBtn());
  await h.wait(30);
  const textBoxAgain = h.q('input[data-opt="includeText"]');
  textBoxAgain.click();
  await h.wait(30);
  h.equal(exportBtn()?.disabled, true, "Export re-disables when step 2 changes");
  textBoxAgain.click();
  await h.wait(30);
  h.click(nextBtn());
  await h.wait(40);
  h.equal(exportBtn()?.disabled, false, "Export re-enables after returning to Review");

  // Uncheck the excluded page (Risk Register) in Review.
  const excludeCheckbox = h.q(`.compass-export-review-row input[data-uid="${excludeUid}"]`);
  h.assert(Boolean(excludeCheckbox), `Review lists ${excludeUid} with a checkbox`);
  if (excludeCheckbox?.checked) {
    excludeCheckbox.click();
    await h.wait(40);
  }
  h.equal(h.q(`.compass-export-review-row input[data-uid="${excludeUid}"]`)?.checked, false, "excluded page is unchecked");

  // Step 4: Reader
  h.click(nextBtn());
  await h.wait(40);
  h.assert(Boolean(h.q('[data-step-pane="4"]')), "step 4 (Reader) is visible");
  h.type(".compass-export-reader-title", "Project Alpha Map");
  await h.wait(20);
  const themeBtn = h.q(`button[data-reader-theme="${readerTheme}"]`);
  if (themeBtn) {
    h.click(themeBtn);
    await h.wait(20);
  }
  // Ensure start page pin is checked so pins show in the reader.
  const startPinBox = h.q('.compass-export-reader-pins input[data-pin-uid="p-alpha"]');
  if (startPinBox && !startPinBox.checked) {
    startPinBox.click();
    await h.wait(20);
  }

  // Step 5: Save
  h.click(nextBtn());
  await h.wait(40);
  h.assert(Boolean(h.q('[data-step-pane="5"]')), "step 5 (Save) is visible");
  h.click(exportBtn());

  const saved = await waitFor(() => exp.getLastInteractiveExport(), 4000);
  await h.wait(60);
  h.assert(Boolean(saved?.html), "HTML file was assembled and saved");
  const savedMsg = h.text(".compass-export-saved-msg");
  h.assert(
    /^Saved\. The file holds \d+ pages? and makes no network requests\.$/.test(savedMsg),
    `save confirmation matches expected text (got "${savedMsg}")`,
  );

  return saved;
}

async function verifyOfflineReader(h, html) {
  const frame = mountReaderIframe(html);
  try {
    const reader = await waitFor(() => {
      const api = frame.iframe.contentWindow?.CompassReader;
      const doc = frame.iframe.contentDocument;
      return api && doc?.querySelector(".compass-node-center") ? api : null;
    }, 5000);
    h.assert(Boolean(reader), "assembled HTML boots standalone CompassReader offline");
    const doc = frame.iframe.contentDocument;
    const win = frame.iframe.contentWindow;
    await h.wait(150);

    // Check read-only UI: no write/sidebar/export controls.
    h.equal(doc.querySelectorAll(".compass-zone-add:not([hidden])").length, 0, "reader hides + add buttons");
    h.equal(doc.querySelector(".compass-sidecar")?.hidden, true, "reader hides Sidecar button");
    h.equal(doc.querySelector(".compass-pin")?.hidden, true, "reader hides Pin toggle button");
    h.equal(doc.querySelector(".compass-export-btn"), null, "reader omits Export button");
    h.equal(doc.querySelector(".compass-close")?.hidden, true, "reader hides Close button");

    // Quiet excluded-link count on Project Alpha (Risk Register was unchecked).
    const omittedText = doc.querySelector(".compass-center-omitted")?.textContent?.trim() ?? "";
    h.assert(
      /not included/i.test(omittedText),
      `reader shows quiet omitted-links notice (got "${omittedText}")`,
    );

    // Compass view: navigate to Task One by clicking it.
    h.equal(doc.querySelector(".compass-root")?.dataset?.view, "compass", "starts in Compass view");
    const taskOne = doc.querySelector('.compass-node[data-uid="p-task-1"]');
    h.assert(Boolean(taskOne), "Task One node visible in Compass view");
    reader.overlay.focusUid("p-task-1");
    await h.wait(120);
    h.equal(
      doc.querySelector(".compass-node-center .compass-node-title")?.textContent?.trim(),
      "Task One",
      "navigated to Task One in Compass view",
    );
    h.assert(win.location.hash.includes("page=p-task-1"), `hash updated with page (${win.location.hash})`);
    h.assert(doc.querySelectorAll(".compass-trail-strip-item").length > 1, "reader shows the trail strip with two pages");
    h.equal(
      doc.querySelectorAll('.compass-trail-strip-item[data-draggable="true"]').length,
      0,
      "reader trail strip items are not draggable to a side",
    );
    const menuNode = doc.querySelector(".compass-node:not(.compass-node-center)");
    const menuRect = menuNode?.getBoundingClientRect();
    menuNode?.dispatchEvent(new win.MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: (menuRect?.left ?? 0) + 8,
      clientY: (menuRect?.top ?? 0) + 8,
    }));
    await h.wait(60);
    const readerMenu = [...doc.querySelectorAll(".compass-menu:not([hidden]) .compass-menu-item")].map((el) => el.textContent.trim());
    h.assert(readerMenu.length > 0, "reader node menu opens");
    for (const label of ["Set type…", "Rename…", "Add relation…", "Pin", "Open in sidebar"]) {
      h.equal(readerMenu.includes(label), false, `reader node menu has no ${label}`);
    }
    doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await h.wait(40);

    // Mind Map view.
    doc.querySelector('.compass-view-seg-btn[data-view="mindmap"]')?.click();
    await h.wait(160);
    h.equal(doc.querySelector(".compass-root")?.dataset?.view, "mindmap", "switched to Mind Map view");
    h.assert(win.location.hash.includes("view=mindmap"), `hash updated with mindmap view (${win.location.hash})`);

    // Facets view.
    doc.querySelector('.compass-view-seg-btn[data-view="facets"]')?.click();
    await h.wait(160);
    h.equal(doc.querySelector(".compass-root")?.dataset?.view, "facets", "switched to Facets view");
    h.assert(win.location.hash.includes("view=facets"), `hash updated with facets view (${win.location.hash})`);
    h.assert(doc.querySelectorAll(".compass-facet-card").length > 0, "reader Facets draws neighbor cards");
    h.equal(doc.querySelectorAll('.compass-facet-card[data-writable="true"]').length, 0, "reader Facets cards are not draggable");
    h.equal(doc.querySelectorAll(".compass-facet-resize").length, 0, "reader Facets has no resize handles");
    h.equal(doc.querySelectorAll(".compass-facets-gear, .compass-facets-toast, .compass-facets-confirm-backdrop").length, 0, "reader Facets has no preset editor, undo toast or confirm dialog");

    // Search in reader.
    const search = doc.querySelector(".compass-search");
    h.assert(Boolean(search), "reader has search input");
    search.focus();
    search.value = "Project Beta";
    search.dispatchEvent(new win.Event("input", { bubbles: true }));
    await h.wait(120);
    const result = doc.querySelector('.compass-result[data-uid="p-beta"]');
    h.assert(Boolean(result), "search finds exported page Project Beta");
    result?.click();
    await h.wait(120);
    h.equal(
      doc.querySelector(".compass-node-center .compass-node-title")?.textContent?.trim(),
      "Project Beta",
      "search selection centers Project Beta",
    );

    // Light & dark theme switch in reader.
    reader.setTheme("dark");
    await h.wait(40);
    h.equal(doc.querySelector(".compass-root")?.dataset?.tone, "dark", "reader switches to dark theme");
    reader.setTheme("light");
    await h.wait(40);
    h.equal(doc.querySelector(".compass-root")?.dataset?.tone, "light", "reader switches to light theme");

    // Hash link navigation: jumping to #page=p-task-1&view=mindmap restores page & view.
    win.location.hash = "#page=p-task-1&view=mindmap";
    win.dispatchEvent(new win.HashChangeEvent("hashchange"));
    await h.wait(160);
    h.equal(reader.overlay.ctx.state.current, "p-task-1", "hash link restores Task One");
    h.equal(doc.querySelector(".compass-root")?.dataset?.view, "mindmap", "hash link restores Mind Map view");
  } finally {
    frame.cleanup();
  }
}


const READER_WRITE_ITEM = /^(Peek|Hide here|Unlink|Rename|Set type|Add relation|Add another relation|Assign side|Pin|Unpin|Open in sidebar|Start writing|Link to (previous|next) day|Move to|Flip)/;

function same(h, actual, expected, message) {
  h.equal(JSON.stringify(actual), JSON.stringify(expected), message);
}

function readerMenuItems(doc) {
  return [...doc.querySelectorAll(".compass-menu:not([hidden]) .compass-menu-item")].map((el) => el.textContent.trim());
}

async function readerContextMenu(h, doc, win, element) {
  const rect = element.getBoundingClientRect();
  element.dispatchEvent(new win.MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: rect.left + 8,
    clientY: rect.top + 8,
  }));
  await h.wait(50);
  const items = readerMenuItems(doc);
  doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await h.wait(30);
  return items;
}

// Everything the reader must not offer or show, asserted on the live DOM of the exported file.
async function assertReaderCapabilities(h, frame, reader, saved, expected) {
  const doc = frame.iframe.contentDocument;
  const win = frame.iframe.contentWindow;
  const ctx = reader.overlay.ctx;
  const features = reader.overlay.features;
  const host = reader.host;

  // The static host has every capability off and answers the read-only ones from the pack.
  h.equal(Object.isFrozen(host.can), true, "reader capability object is frozen");
  h.equal(Object.values(host.can).every((value) => value === false), true, "every reader capability is false");
  for (const name of [
    "renamePage", "mountPage", "mountBlock", "canMount", "writeAttribute", "undoAttributeWrite",
    "typeUsage", "attributeInfo", "applyPlan", "move", "createPage",
  ]) {
    h.equal(typeof host[name], "undefined", `reader host has no ${name}`);
  }
  h.equal(typeof host.neighborCounts, "function", "reader host answers neighbor counts from the pack");
  h.equal(typeof host.visibleRelations, "function", "reader host answers visible relations from the pack");

  // Exported display settings and the hidden-here list reach the reader.
  const settings = ctx.state.settings;
  h.equal(settings.layoutDensity, expected.density, "reader keeps the layout density");
  h.equal(settings.layoutEdges, expected.edges, "reader keeps the edge style");
  h.equal(settings.layoutNodeWidth, expected.nodeWidth, "reader keeps the node width");
  h.equal(doc.querySelector(".compass-root")?.dataset?.density, expected.density, "reader root carries the density");
  same(h, 
    settings.hiddenHere?.centers,
    { "p-alpha": ["p-beta"] },
    "reader hidden-here list holds only the pair between exported pages",
  );
  same(h, reader.pack.settings.hiddenHere.centers, { "p-alpha": ["p-beta"] }, "pack carries the filtered hidden-here list");
  h.equal(saved.html.includes("p-risk"), false, "hidden-here pair that names an excluded page is not in the file");
  const hiddenHereNode = doc.querySelector('.compass-node[data-uid="p-beta"]');
  h.equal(!hiddenHereNode || hiddenHereNode.classList.contains("compass-fade"), true, "reader hides the neighbor hidden here");
  h.assert(Boolean(host.entity("p-beta")), "the hidden neighbor is still an exported page");

  // Menus: no write action on a node, the center, an edge or the stage.
  const nodes = [...doc.querySelectorAll(".compass-node")];
  const northNode = nodes.find((el) => el.dataset.zone === "north");
  const southNode = nodes.find((el) => el.dataset.zone === "south");
  const centerNode = doc.querySelector(".compass-node-center");
  for (const [label, element] of [["north node", northNode], ["south node", southNode], ["center", centerNode]]) {
    h.assert(Boolean(element), `reader has a ${label} to open a menu on`);
    const items = await readerContextMenu(h, doc, win, element);
    h.assert(items.length > 0, `reader ${label} menu opens`);
    same(h, items.filter((item) => READER_WRITE_ITEM.test(item)), [], `reader ${label} menu offers no write action`);
  }
  const edge = doc.querySelector(".compass-edge[data-uid]");
  h.assert(Boolean(edge), "reader has an edge to open a menu on");
  ctx.showEdgeMenu(edge.dataset.uid, 200, 200);
  await h.wait(40);
  same(h, readerMenuItems(doc).filter((item) => READER_WRITE_ITEM.test(item)), [], "reader edge menu offers no write action");
  doc.dispatchEvent(new win.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await h.wait(30);
  const stage = doc.querySelector(".compass-stage");
  const stageItems = await readerContextMenu(h, doc, win, stage);
  same(h, stageItems.filter((item) => READER_WRITE_ITEM.test(item) || /^(New drawing|Send to|Create)/.test(item)), [], "reader stage menu offers no write action");

  // Peek: hidden through host.can.mount, Space does not open it, no hover button is shown.
  h.equal(features.get("peek"), null, "reader has no peek feature");
  h.equal(doc.querySelectorAll(".compass-node-peek:not([hidden]), .compass-center-peek:not([hidden]), .compass-peek").length, 0, "reader shows no Peek control or card");
  if (southNode) {
    southNode.focus();
    southNode.dispatchEvent(new win.KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true }));
    await h.wait(60);
  }
  h.equal(doc.querySelectorAll(".compass-peek").length, 0, "Space does not open a peek card in the reader");

  // Relation words, Types tab and Set type are absent; lens and preset Paste are not offered.
  const words = features.get("words");
  words.open();
  await h.wait(40);
  h.equal(words.isOpen(), false, "reader has no Relation words panel or Types tab");
  h.equal(typeof words.nodeMenu, "undefined", "reader words feature adds no node menu item such as Set type");
  h.equal(doc.querySelectorAll(".compass-words-panel, .compass-assign-pop, .compass-settype-pop").length, 0, "reader draws no words, assign or type popover");
  features.get("lenses").open();
  await h.wait(60);
  const visibleButtons = [...doc.querySelectorAll("button")].filter((el) => !el.hidden && !el.closest("[hidden]"));
  same(h, 
    visibleButtons.map((el) => el.textContent.trim()).filter((text) => /^(Paste|Copy prompt|Import|New lens|Add examples|Show all)$/.test(text)),
    [],
    "reader Look panel has no Paste, Copy prompt, Import, New lens, Add examples or Show all",
  );
  h.equal(doc.querySelectorAll(".compass-hh-show:not([hidden])").length, 0, "reader Look panel has no unhide control");
  features.get("lenses").close();
  await h.wait(30);

  // Add popover and the trail drag that would open it.
  h.equal(typeof features.get("add")?.open, "undefined", "reader has no add popover to open");
  h.equal(doc.querySelectorAll(".compass-add-pop:not([hidden])").length, 0, "reader draws no add popover");
  const stripItem = doc.querySelector(".compass-trail-strip-item");
  if (stripItem) {
    const from = stripItem.getBoundingClientRect();
    stripItem.dispatchEvent(new win.PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 1, clientX: from.left + 6, clientY: from.top + 6 }));
    doc.dispatchEvent(new win.PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX: from.left + 60, clientY: from.top - 200 }));
    doc.dispatchEvent(new win.PointerEvent("pointerup", { bubbles: true, pointerId: 1, clientX: from.left + 60, clientY: from.top - 200 }));
    await h.wait(60);
  }
  h.equal(doc.querySelectorAll(".compass-add-pop:not([hidden])").length, 0, "trail drag does not open the add popover in the reader");
  h.equal(doc.querySelectorAll('.compass-trail-strip-item[data-draggable="true"]').length, 0, "reader trail items are not draggable");

  // Hub total and counts: nothing is drawn that the pack cannot back.
  h.equal(doc.querySelectorAll(".compass-hub-total").length, 0, "reader draws no hub total line");
  h.equal(JSON.stringify(reader.pack).includes("backlinkTotal"), false, "pack carries no backlink total");
  const model = ctx.state.settings.model;
  const hiddenFor = (uid) => new Set(ctx.state.settings.hiddenHere?.centers?.[uid] ?? []);
  const countNode = nodes
    .filter((el) => !el.classList.contains("compass-node-center") && el.dataset.kind !== "group" && el.isConnected)
    .find((el) => Object.values(host.neighborCounts(el.dataset.uid, model, hiddenFor(el.dataset.uid))).some((n) => n > 0));
  h.assert(Boolean(countNode), "reader has a node whose neighbors the pack can count");
  const southUid = countNode.dataset.uid;
  countNode.dispatchEvent(new win.PointerEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
  await h.wait(480);
  const badges = [...countNode.querySelectorAll(".compass-node-counts .compass-nc")];
  const hostCounts = host.neighborCounts(southUid, model, hiddenFor(southUid));
  h.assert(badges.length > 0, "hovering a node shows counts from the pack");
  for (const badge of badges) {
    h.equal(Number(badge.textContent), hostCounts[badge.dataset.side], `${badge.dataset.side} count comes from the pack (${southUid} ${JSON.stringify(hostCounts)} ${badge.textContent})`);
  }
  countNode.dispatchEvent(new win.PointerEvent("pointerout", { bubbles: true, relatedTarget: stage }));
  reader.overlay.focusUid(southUid);
  await h.wait(150);
  for (const side of ["north", "south", "west", "east"]) {
    const drawn = (ctx.state.hood.allByZone?.[side] ?? []).length;
    h.equal(hostCounts[side], drawn, `${southUid} ${(ctx.state.hood.allByZone?.[side] ?? []).map((n) => n.uid)} count for ${side} equals the neighbors the pack draws when that page is centered`);
  }
  reader.overlay.focusUid("p-alpha");
  await h.wait(150);

  // Mind Map cross-links come from the pack's relations.
  const typed = reader.pack.relations.find((rel) => rel.kind === "typed" && rel.from !== rel.to);
  h.assert(Boolean(typed), "pack has a typed relation between exported pages");
  const rels = host.visibleRelations([typed.from, typed.to]);
  h.assert(
    rels.some((row) => row.source === typed.from && row.target === typed.to && row.kind === "typed" && row.attribute === typed.attribute),
    "visibleRelations answers a typed relation from the pack",
  );
  same(h, host.visibleRelations(["p-alpha"]), [], "visibleRelations needs two shown pages");
  doc.querySelector('.compass-view-seg-btn[data-view="mindmap"]')?.click();
  await h.wait(200);
  h.equal(doc.querySelector(".compass-root")?.dataset?.view, "mindmap", "reader opens Mind Map");
  h.assert(doc.querySelectorAll(".compass-mm-cross").length > 0, "reader Mind Map draws cross-links from the pack");
  doc.querySelector('.compass-view-seg-btn[data-view="facets"]')?.click();
  await h.wait(200);
  h.equal(doc.querySelectorAll('.compass-facet-card[data-writable="true"], .compass-facet-resize, .compass-facets-gear, .compass-facets-toast').length, 0, "reader Facets offers no drag, resize, editor or undo");
  h.equal(typeof features.get("facets").openPresetEditor, "undefined", "reader Facets has no preset editor");
  doc.querySelector('.compass-view-seg-btn[data-view="compass"]')?.click();
  await h.wait(200);

  // Nothing threw and nothing logged an error while the reader booted and ran.
  same(h, win.__compassReaderErrors ?? ["missing probe"], [], "reader logged no error");
}

export const SCENARIOS = {
  "interactive-export": async (h) => {
    // Verify stage menu includes the new Interactive map (HTML) item.
    await h.open("p-alpha");
    const stageRect = h.rect(".compass-stage");
    h.contextmenu(".compass-stage", {
      clientX: stageRect.left + 80,
      clientY: stageRect.top + 80,
    });
    await h.wait(40);
    const menuItems = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(
      menuItems.includes("Export interactive map (HTML)…"),
      "Export menu lists Export interactive map (HTML)…",
    );

    const saved = await runExportWizard(h, { excludeUid: "p-risk", readerTheme: "light", includeText: true });

    // Search the raw HTML bytes: excluded page title & uid must be completely absent.
    h.equal(saved.html.includes("Risk Register"), false, "excluded page title is absent from saved HTML bytes");
    h.equal(saved.html.includes("p-risk"), false, "excluded page uid is absent from saved HTML bytes");
    h.assert(
      saved.html.includes("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"),
      "saved HTML includes strict offline CSP meta tag",
    );
    const dataMatch = /<script id="compass-pack" type="application\/json">([\s\S]*?)<\/script>/.exec(saved.html);
    h.assert(Boolean(dataMatch), "saved HTML embeds JSON pack script block");
    h.equal(dataMatch?.[1]?.includes("</script>"), false, "no </script> inside data block");

    // Open the assembled file offline and verify all three views, search, hash link reopen, light & dark.
    await verifyOfflineReader(h, saved.html);

    // Return to Step 3 (Review) so the screenshot of `interactive-export` displays the 5-step panel clearly.
    h.click('.compass-export-step-btn[data-step="3"]');
    await h.wait(80);
    h.assert(Boolean(h.q('[data-step-pane="3"]')), "panel stays open on Review for screenshot");
  },

  "interactive-export-reader": async (h) => {
    const isDark = new URLSearchParams(window.location.search).get("theme") === "dark";
    // A hidden-here pair that names the excluded page must not reach the file; the other pair must.
    await h.setting("hiddenHere", JSON.stringify({
      version: 1,
      centers: { "p-alpha": ["p-beta", "p-risk"], "p-risk": ["p-alpha"] },
    }));
    await h.setting("layoutDensity", "compact");
    await h.setting("layoutEdges", "straight");
    await h.setting("layoutNodeWidth", "180");
    await h.setting("crossLinks", true);
    const saved = await runExportWizard(h, {
      excludeUid: "p-risk",
      readerTheme: isDark ? "dark" : "light",
      includeText: true,
      scope: "steps",
    });

    const probe = "<script>window.__compassReaderErrors=[];(function(){var e=console.error;console.error=function(){window.__compassReaderErrors.push([].map.call(arguments,String).join(' '));e.apply(console,arguments)};window.addEventListener('error',function(x){window.__compassReaderErrors.push('error: '+x.message)});window.addEventListener('unhandledrejection',function(x){window.__compassReaderErrors.push('rejection: '+x.reason)})})();</script>";
    const frame = mountReaderIframe(saved.html.replace("</head>", `${probe}</head>`));
    const reader = await waitFor(() => {
      const api = frame.iframe.contentWindow?.CompassReader;
      const doc = frame.iframe.contentDocument;
      return api && doc?.querySelector(".compass-node-center") ? api : null;
    }, 5000);
    h.assert(Boolean(reader), "reader mounted full-window for screenshot");
    await h.wait(220);
    const doc = frame.iframe.contentDocument;
    h.equal(
      doc.querySelector(".compass-root")?.dataset?.tone,
      isDark ? "dark" : "light",
      `reader matches ${isDark ? "dark" : "light"} theme`,
    );
    h.assert(doc.querySelectorAll(".compass-node").length >= 5, "reader renders center and neighbors");
    reader.overlay.focusUid("p-task-1");
    await h.wait(120);
    reader.overlay.focusUid("p-alpha");
    await h.wait(150);
    await assertReaderCapabilities(h, frame, reader, saved, { density: "compact", edges: "straight", nodeWidth: 180 });
    // Leave the full-window reader frame mounted so the screenshot captures the reader itself.
  },
};

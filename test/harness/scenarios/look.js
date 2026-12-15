function hoverElement(el, init = {}) {
  const rect = el.getBoundingClientRect();
  const clientX = init.clientX ?? (rect.left + rect.width / 2);
  const clientY = init.clientY ?? (rect.top + rect.height / 2);
  el.dispatchEvent(new PointerEvent("pointerover", {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    clientX,
    clientY,
    ...init,
  }));
}

function leaveElement(el) {
  el.dispatchEvent(new PointerEvent("pointerout", {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    relatedTarget: document.body,
  }));
}

function rectsOverlap(a, b, pad = 0) {
  return a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top;
}

function seedLookGraph(h) {
  const g = h.harness.graph;
  // Add Name:: label on Task One so we can verify the Labels toolbar toggle.
  g.addBlock("p-task-1", "Name:: Ship Alpha");
  // Add descender & CJK titled pages to verify vertical text clipping never happens.
  const descUid = g.addPage("Typography gjpqy", { uid: "p-look-desc" });
  g.addBlock(descUid, "Type:: Guide");
  const cjkUid = g.addPage("日本語テスト・中文标题", { uid: "p-look-cjk" });
  g.addBlock(cjkUid, "Type:: Note");
  // Add a second Friend block so Project Beta has 2 blocks in edge tooltip ("Friend · declared on Project Alpha · 2 blocks").
  g.addBlock("p-alpha", "Friend:: [[Project Beta]]");
  // Connect descender and CJK pages to Project Alpha.
  g.addBlock("p-alpha", "Child:: [[Typography gjpqy]]");
  g.addBlock("p-alpha", "Parent:: [[日本語テスト・中文标题]]");
  // Add a weekly periodic page as parent so timeline-events icon shows up.
  const weekUid = g.addPage("2026-W50", { uid: "p-look-week" });
  g.addBlock("p-alpha", "Parent:: [[2026-W50]]");
  return { descUid, cjkUid, weekUid };
}

function assertNoVerticalClipping(h, selector, label) {
  const els = h.qa(selector);
  h.assert(els.length > 0, `${label}: elements found`);
  for (const el of els) {
    const style = window.getComputedStyle(el);
    const fontSize = parseFloat(style.fontSize) || 13;
    const rect = el.getBoundingClientRect();
    h.assert(
      rect.height >= fontSize * 1.15 && el.scrollHeight <= el.clientHeight + 2,
      `${label}: "${el.textContent?.trim()}" not vertically clipped (h=${Math.round(rect.height)}, scrollH=${el.scrollHeight}, clientH=${el.clientHeight})`,
    );
  }
}

export const SCENARIOS = {
  async look(h) {
    seedLookGraph(h);
    await h.open("p-alpha");
    await h.wait(120);

    // 1. Default deterministic hues (no saved compass-type-styles): same type gets the same hue across Compass, Mind Map, and Facets.
    const compassHues = {
      projectCenter: h.q(".compass-node-center .compass-type-chip")?.dataset.hue,
      projectBeta: h.q('.compass-node[data-uid="p-beta"]')?.dataset.hue,
      task1: h.q('.compass-node[data-uid="p-task-1"]')?.dataset.hue,
      task2: h.q('.compass-node[data-uid="p-task-2"]')?.dataset.hue,
      task3: h.q('.compass-node[data-uid="p-task-3"]')?.dataset.hue,
      source: h.q('.compass-node[data-uid="p-budget"]')?.dataset.hue,
      guide: h.q('.compass-node[data-uid="p-look-desc"]')?.dataset.hue,
      note: h.q('.compass-node[data-uid="p-look-cjk"]')?.dataset.hue,
    };
    h.assert(Boolean(compassHues.projectCenter), "Project center chip has a deterministic hue");
    h.equal(compassHues.projectBeta, compassHues.projectCenter, "Project Beta matches center Project hue");
    h.assert(Boolean(compassHues.task1), "Task One has a deterministic hue");
    h.equal(compassHues.task2, compassHues.task1, "Task Two matches Task One hue");
    h.equal(compassHues.task3, compassHues.task1, "Task Three matches Task One hue");

    h.click('.compass-view-seg-btn[data-view="mindmap"]');
    await h.wait(120);
    h.equal(h.q(".compass-mindmap .compass-node-center .compass-type-chip")?.dataset.hue, compassHues.projectCenter, "Mind Map center Project matches Compass hue");
    h.equal(h.q('.compass-mindmap .compass-node[data-uid="p-beta"]')?.dataset.hue, compassHues.projectBeta, "Mind Map Project Beta matches Compass hue");
    h.equal(h.q('.compass-mindmap .compass-node[data-uid="p-task-1"]')?.dataset.hue, compassHues.task1, "Mind Map Task One matches Compass hue");
    h.equal(h.q('.compass-mindmap .compass-node[data-uid="p-budget"]')?.dataset.hue, compassHues.source, "Mind Map Source matches Compass hue");
    h.equal(h.q('.compass-mindmap .compass-node[data-uid="p-look-desc"]')?.dataset.hue, compassHues.guide, "Mind Map Guide matches Compass hue");
    h.equal(h.q('.compass-mindmap .compass-node[data-uid="p-look-cjk"]')?.dataset.hue, compassHues.note, "Mind Map Note matches Compass hue");

    h.click('.compass-view-seg-btn[data-view="facets"]');
    await h.wait(120);
    h.equal(h.q(".compass-facets .compass-node-center .compass-type-chip")?.dataset.hue, compassHues.projectCenter, "Facets center Project matches Compass hue");
    h.equal(h.q('.compass-facets .compass-facet-card[data-uid="p-beta"]')?.dataset.hue, compassHues.projectBeta, "Facets Project Beta matches Compass hue");
    h.equal(h.q('.compass-facets .compass-facet-card[data-uid="p-task-1"]')?.dataset.hue, compassHues.task1, "Facets Task One matches Compass hue");
    h.equal(h.q('.compass-facets .compass-facet-card[data-uid="p-budget"]')?.dataset.hue, compassHues.source, "Facets Source matches Compass hue");
    h.equal(h.q('.compass-facets .compass-facet-card[data-uid="p-look-desc"]')?.dataset.hue, compassHues.guide, "Facets Guide matches Compass hue");
    h.equal(h.q('.compass-facets .compass-facet-card[data-uid="p-look-cjk"]')?.dataset.hue, compassHues.note, "Facets Note matches Compass hue");

    h.click('.compass-view-seg-btn[data-view="compass"]');
    await h.wait(120);

    // 2. Saved compass-type-styles overrides icon and hue; clearing restores default hash.
    await h.setting("compass-type-styles", JSON.stringify({
      version: 1,
      types: {
        project: { icon: "projects", hue: "blue" },
        task: { icon: "tick-circle", hue: "teal" },
      },
    }));
    await h.wait(60);
    h.equal(h.q(".compass-node-center .compass-type-chip")?.dataset.hue, "blue", "saved type style sets Project chip hue");
    h.assert(Boolean(h.q(".compass-node-center .compass-type-chip .bp3-icon-projects")), "saved type style sets Project Blueprint icon");
    h.equal(h.q('.compass-node[data-uid="p-task-1"]')?.dataset.hue, "teal", "saved type style sets Task One hue");
    h.assert(Boolean(h.q('.compass-node[data-uid="p-task-1"] .bp3-icon-tick-circle')), "saved type style sets Task One Blueprint icon");
    h.click(".compass-pin");
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-pins .compass-pin-user .bp3-icon-projects")), "pinned Project Alpha chip displays configured type icon");
    h.type(".compass-search", "task");
    await h.wait(100);
    h.assert(Boolean(h.q(".compass-results .compass-result .bp3-icon-tick-circle")), "search results display configured type icons");
    h.key("Escape");
    const searchEl = h.q(".compass-search");
    if (searchEl) {
      searchEl.value = "";
      searchEl.blur();
    }
    await h.wait(40);
    await h.setting("compass-type-styles", '{"version":1,"types":{}}');
    await h.wait(60);
    h.equal(h.q(".compass-node-center .compass-type-chip")?.dataset.hue, compassHues.projectCenter, "resetting type styles restores deterministic Project hue");
    h.equal(h.q('.compass-node[data-uid="p-task-1"]')?.dataset.hue, compassHues.task1, "resetting type styles restores deterministic Task hue");

    // 3. Center card: type chip + Outline button visible on hover, Peek hidden when feature absent.
    h.equal(h.text(".compass-node-center .compass-type-name"), "Project", "center card shows Project type chip");
    const peekHidden = h.q(".compass-center-peek");
    h.assert(Boolean(peekHidden && peekHidden.hidden), "Peek button is hidden when peek feature is absent");
    const outlineBtn = h.q(".compass-center-outline");
    h.assert(Boolean(outlineBtn && !outlineBtn.hidden), "Center Outline button exists");

    h.click(outlineBtn);
    await h.wait(120);
    h.assert(h.count(".compass-row") > 0, "Center Outline button expands outline rows");
    h.click(h.q(".compass-center-outline"));
    await h.wait(120);
    h.equal(h.count(".compass-row"), 0, "Center Outline button collapses outline rows");

    const peekCalls = [];
    h.harness.overlay.features.add({
      name: "peek",
      open(center) { peekCalls.push(center?.uid); },
    });
    h.harness.overlay.ctx.render();
    await h.wait(60);
    const peekShown = h.q(".compass-center-peek");
    h.assert(Boolean(peekShown && !peekShown.hidden), "Peek button appears when peek feature is registered");
    h.click(peekShown);
    h.equal(peekCalls[0], "p-alpha", "clicking Peek calls features.get('peek').open(center)");

    // 4. Node cards: built-in periodic icons, 8px radius, empty hatch, descender & CJK vertical clearance.
    const taskOne = h.q('.compass-node[data-uid="p-task-1"]');
    h.equal(window.getComputedStyle(taskOne).borderRadius, "8px", "node card has 8px border-radius");
    const weekNode = h.q('.compass-node[data-uid="p-look-week"]');
    h.assert(Boolean(weekNode?.querySelector(".bp3-icon-timeline-events")), "week page gets built-in timeline-events icon");
    const dailyNode = h.qa('.compass-node[data-zone="north"]').find((el) => /2026/.test(el.textContent) && el.dataset.uid !== "p-look-week");
    h.assert(Boolean(dailyNode?.querySelector(".bp3-icon-calendar")), "daily page gets built-in calendar icon");
    const emptyNode = h.q('.compass-node[data-uid="p-empty"]');
    h.assert(emptyNode?.classList.contains("compass-empty-page"), "Empty Page has dashed/hatched empty class");
    h.assert((emptyNode?.title ?? "").includes("Empty Page"), "Empty Page tooltip retains full title");
    assertNoVerticalClipping(h, '.compass-node[data-uid="p-look-desc"] .compass-node-title', "descender title");
    assertNoVerticalClipping(h, '.compass-node[data-uid="p-look-cjk"] .compass-node-title', "CJK title");

    // 5. Labels toolbar toggle switches between Name:: label and page title.
    h.equal(h.text('.compass-node[data-uid="p-task-1"] .compass-node-title'), "Ship Alpha", "Labels on shows Name:: alias");
    h.click(".compass-labels");
    await h.wait(80);
    h.equal(h.q(".compass-labels")?.getAttribute("aria-pressed"), "false", "Labels button reflects off state");
    h.equal(h.text('.compass-node[data-uid="p-task-1"] .compass-node-title'), "Task One", "Labels off shows page title");
    h.click(".compass-labels");
    await h.wait(80);
    h.equal(h.text('.compass-node[data-uid="p-task-1"] .compass-node-title'), "Ship Alpha", "Labels back on restores alias");

    // 6. Sidecar toolbar toggle flips compass-sidecar setting.
    const initialSidecar = h.q(".compass-sidecar")?.getAttribute("aria-pressed");
    h.click(".compass-sidecar");
    await h.wait(60);
    h.assert(h.q(".compass-sidecar")?.getAttribute("aria-pressed") !== initialSidecar, "Sidecar button toggles aria-pressed");
    h.click(".compass-sidecar");
    await h.wait(60);

    // 7. Edges: side hues, plain link dashed, hover tooltip text.
    const friendEdge = h.q('.compass-edge[data-uid="p-beta"]');
    h.equal(friendEdge?.dataset.side, "west", "Friend edge has data-side=west");
    const prevEdge = h.q('.compass-edge[data-uid="p-kickoff"]');
    h.equal(prevEdge?.dataset.side, "seq", "Previous edge has data-side=seq");
    const plainEdge = h.q('.compass-edge[data-uid="p-budget"]');
    h.equal(plainEdge?.dataset.style, "link", "Budget edge is plain link");

    hoverElement(friendEdge);
    await h.wait(40);
    const tip = h.q(".compass-edge-tip:not([hidden])");
    h.equal(tip?.textContent?.trim(), "Friend · declared on Project Alpha · 2 blocks", "typed edge tooltip shows word, owner, and block count");
    hoverElement(plainEdge);
    await h.wait(40);
    h.equal(h.q(".compass-edge-tip:not([hidden])")?.textContent?.trim(), "Plain link from Project Alpha", "plain link tooltip reads Plain link from Project Alpha");
    leaveElement(plainEdge);
    await h.wait(40);

    // 8. Filtered side count reads "X of Y".
    h.click(".compass-vl-btn");
    await h.wait(60);
    h.type(".compass-qf-keyword", "task");
    await h.wait(80);
    h.assert(/Children \d+ of \d+/.test(h.text(".compass-zone-count-south")), `filtered south count uses "of" (got "${h.text(".compass-zone-count-south")}")`);
    h.click(".compass-qf-clear");
    h.click(".compass-vl-close");
    await h.wait(60);

    // 9. Hover dimming setting modes (never, alt, always).
    await h.setting("hoverDim", "never");
    const taskOneNow = h.q('.compass-node[data-uid="p-task-1"]');
    hoverElement(taskOneNow);
    h.equal(h.q(".compass-root")?.classList.contains("compass-dimming"), false, "hoverDim=never does not dim");
    leaveElement(taskOneNow);
    await h.setting("hoverDim", "alt");
    hoverElement(taskOneNow, { altKey: false });
    h.equal(h.q(".compass-root")?.classList.contains("compass-dimming"), false, "hoverDim=alt without Alt does not dim");
    hoverElement(taskOneNow, { altKey: true });
    h.equal(h.q(".compass-root")?.classList.contains("compass-dimming"), true, "hoverDim=alt with Alt dims");
    leaveElement(taskOneNow);
    await h.setting("hoverDim", "always");

    // 10. Corner cluster zoom buttons (− and +).
    const z0 = h.harness.overlay.ctx.state.zoom;
    h.click(".compass-corner-zoom-in");
    await h.wait(40);
    h.assert(h.harness.overlay.ctx.state.zoom > z0, "corner + button zooms in");
    h.click(".compass-corner-zoom-out");
    await h.wait(40);
    h.click(".compass-corner-fit");
    await h.wait(40);

    // 11. Leave center hover actions and live edge tooltip visible for the final screenshot.
    const centerCard = h.q(".compass-node-center");
    centerCard?.classList.add("compass-center-hover");
    const liveFriendEdge = h.q('.compass-edge[data-uid="p-beta"]');
    if (liveFriendEdge) hoverElement(liveFriendEdge);
    await h.wait(60);
  },

  async "look-overlap"(h) {
    // Create closely-packed typed south children with long labels so edge labels overlap both each other and row-1 cards.
    const g = h.harness.graph;
    for (let i = 1; i <= 4; i += 1) {
      const uid = g.addPage(`Long Child ${i}`, { uid: `p-ov-${i}` });
      g.addBlock(uid, "Type:: Task");
      g.addBlock("p-alpha", `Primary Responsibility:: [[Long Child ${i}]]`, {});
    }
    seedLookGraph(h);
    h.harness.overlay.features.add({ name: "peek", open() {} });
    await h.open("p-alpha");
    await h.wait(120);

    const hiddenLabels = h.qa(".compass-edge-label.compass-edge-label-hidden");
    const coveredLabels = h.qa(".compass-edge-label.compass-edge-label-covered");
    h.assert(hiddenLabels.length >= 1, `overlapping edge labels hide automatically (hidden=${hiddenLabels.length})`);
    h.assert(coveredLabels.length >= 1, `card-covered edge labels hide automatically (covered=${coveredLabels.length})`);

    // Verify zero visible edge labels intersect any node card or another visible edge label.
    const visibleLabels = h.qa(".compass-edge-label:not(.compass-edge-label-hidden):not(.compass-edge-label-covered)");
    const nodeRects = h.qa(".compass-node").map((node) => ({
      title: node.dataset.uid,
      rect: node.getBoundingClientRect(),
    }));
    const labelRects = visibleLabels.map((lbl) => ({
      text: lbl.textContent?.trim(),
      rect: lbl.getBoundingClientRect(),
    }));
    for (const lbl of labelRects) {
      for (const node of nodeRects) {
        h.assert(
          !rectsOverlap(lbl.rect, node.rect, -1),
          `visible edge label "${lbl.text}" does not overlap node card ${node.title}`,
        );
      }
    }
    for (let i = 0; i < labelRects.length; i += 1) {
      for (let j = i + 1; j < labelRects.length; j += 1) {
        h.assert(
          !rectsOverlap(labelRects[i].rect, labelRects[j].rect, -1),
          `visible edge labels "${labelRects[i].text}" and "${labelRects[j].text}" do not overlap each other`,
        );
      }
    }

    // Hovering a card-covered edge keeps its SVG label hidden (no text behind cards) while showing the floating tooltip.
    const coveredEdge = coveredLabels[0]?.closest(".compass-edge");
    if (coveredEdge) {
      hoverElement(coveredEdge);
      await h.wait(40);
      h.equal(window.getComputedStyle(coveredLabels[0]).opacity, "0", "card-covered label stays hidden on edge hover");
      h.assert(Boolean(h.q(".compass-edge-tip:not([hidden])")), "card-covered edge still shows floating hover tooltip");
      leaveElement(coveredEdge);
      await h.wait(40);
    }

    // Hover the edge of a label-overlapped hidden label and verify it becomes revealed cleanly.
    const hiddenEdge = hiddenLabels[0]?.closest(".compass-edge");
    h.assert(Boolean(hiddenEdge), "hidden label belongs to an edge");
    if (hiddenEdge) {
      hoverElement(hiddenEdge);
      await h.wait(60);
      h.equal(hiddenEdge.classList.contains("compass-edge-hovered"), true, "hovering edge marks compass-edge-hovered");
      h.equal(window.getComputedStyle(hiddenLabels[0]).opacity, "1", "overlapping label shows on edge hover");
    }
    h.q(".compass-node-center")?.classList.add("compass-center-hover");
  },

  async "look-narrow"(h) {
    seedLookGraph(h);
    await h.open("p-alpha");
    const root = h.q(".compass-root");
    const sidebar = document.getElementById("right-sidebar");
    // Open a 780px right sidebar (within 60% of 1440px) so placeFrame() naturally narrows the overlay to 660px (< 720px).
    sidebar.style.width = "780px";
    window.dispatchEvent(new Event("resize"));
    await h.wait(120);

    h.assert(root.classList.contains("compass-narrow"), "overlay under 720px sets compass-narrow");
    h.equal(window.getComputedStyle(h.q(".compass-vl-btn")).display, "none", "Views and lenses button folds when narrow");
    h.equal(window.getComputedStyle(h.q(".compass-labels")).display, "none", "Labels button folds when narrow");
    h.equal(window.getComputedStyle(h.q(".compass-sidecar")).display, "none", "Sidecar button folds when narrow");
    h.assert(window.getComputedStyle(h.q(".compass-view-seg")).display !== "none", "Segmented view switch stays visible when narrow");

    const rootRect = root.getBoundingClientRect();
    const moreRect = h.q(".compass-more").getBoundingClientRect();
    const closeRect = h.q(".compass-close").getBoundingClientRect();
    h.assert(moreRect.right <= rootRect.right, "More button is not clipped in narrow mode");
    h.assert(closeRect.right <= rootRect.right, "Close button is not clipped in narrow mode");

    // Verify side labels have opaque paper backing over edges/cards.
    const friendsBg = window.getComputedStyle(h.q(".compass-zone-count-west")).backgroundColor;
    h.assert(friendsBg && friendsBg !== "rgba(0, 0, 0, 0)" && friendsBg !== "transparent", `west side label has opaque paper backing (${friendsBg})`);

    h.click(".compass-more");
    await h.wait(60);
    const items = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(items.includes("Views and lenses"), "More menu includes folded Views and lenses");
    h.assert(items.includes("Layout options"), "More menu includes folded Layout options");
    h.assert(items.some((t) => t.includes("Node labels")), "More menu includes folded Node labels");
    h.assert(items.some((t) => t.includes("Sidecar")), "More menu includes folded Sidecar");
  },

  async "look-mindmap"(h) {
    seedLookGraph(h);
    await h.open("p-alpha");
    h.click('.compass-view-seg-btn[data-view="mindmap"]');
    await h.wait(200);
    h.equal(h.q(".compass-root")?.dataset.view, "mindmap", "segmented control switches to Mind Map");
    h.assert(h.count(".compass-mindmap .compass-node .compass-node-icon") > 0, "Mind Map nodes display type icons");
  },

  async "look-facets"(h) {
    seedLookGraph(h);
    await h.open("p-alpha");
    h.click('.compass-view-seg-btn[data-view="facets"]');
    await h.wait(200);
    h.equal(h.q(".compass-root")?.dataset.view, "facets", "segmented control switches to Facets");
    h.assert(h.count(".compass-facets .compass-facet-card .compass-node-icon") > 0, "Facets cards display type icons");
  },
};

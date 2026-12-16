import { SETTING_IDS } from "../../../src/settings.js";

function regionNameOf(regionEl) {
  return regionEl.querySelector(".compass-region-name")?.textContent?.trim()
    || regionEl.querySelector(".compass-region-label")?.textContent?.trim()
    || "";
}

function cardsInRegion(h, regionId) {
  return h
    .qa(`.compass-facets .compass-facet-card[data-region="${regionId}"] .compass-node-title`)
    .map((el) => el.textContent.trim());
}

function findRegionByName(h, label) {
  return h.qa('.compass-facets [data-paint="region"]').find((el) => regionNameOf(el) === label) ?? null;
}

function pointStrictlyInRect(x, y, rect, pad = 1) {
  return (
    x > rect.left + pad &&
    x < rect.right - pad &&
    y > rect.top + pad &&
    y < rect.bottom - pad
  );
}

function assertRegionsAndCardsClean(h) {
  h.noOverlap('.compass-facets [data-paint="region"]');
  h.noOverlap(".compass-facets .compass-node");
  const centerEl = h.q(".compass-facets .compass-node-center");
  h.assert(Boolean(centerEl), "center card exists in facets view");
  const regions = h.qa('.compass-facets [data-paint="region"]');
  const regionRects = regions.map((reg) => ({ reg, rect: h.rect(reg) }));
  const nodeRects = h.qa(".compass-facets .compass-node").map((node) => ({ node, rect: h.rect(node) }));

  for (const { reg, rect: rRect } of regionRects) {
    h.assert(!h.overlaps(reg, centerEl), `region ${regionNameOf(reg)} does not overlap center`);
    const regionId = reg.dataset.region;
    for (const card of h.qa(`.compass-facets .compass-facet-card[data-region="${regionId}"]`)) {
      const cRect = h.rect(card);
      h.assert(
        cRect.left > rRect.left + 2 &&
        cRect.right < rRect.right - 2 &&
        cRect.top > rRect.top + 2 &&
        cRect.bottom < rRect.bottom - 2,
        `card ${card.textContent.trim()} stays inside region ${regionNameOf(reg)} without touching borders`,
      );
    }
  }

  let crossingError = "";
  for (const pathEl of h.qa(".compass-facets .compass-edge-line")) {
    const total = pathEl.getTotalLength();
    const ctm = pathEl.getScreenCTM();
    h.assert(total > 0 && Boolean(ctm), "facet edge path has positive length");
    for (let step = 1; step < 40 && !crossingError; step += 1) {
      const pt = pathEl.getPointAtLength((total * step) / 40);
      const sx = ctm.a * pt.x + ctm.c * pt.y + ctm.e;
      const sy = ctm.b * pt.x + ctm.d * pt.y + ctm.f;
      for (const { reg, rect } of regionRects) {
        if (pointStrictlyInRect(sx, sy, rect, 1)) {
          crossingError = `edge curve enters region ${regionNameOf(reg)}`;
          break;
        }
      }
      for (const { node, rect } of nodeRects) {
        if (!crossingError && pointStrictlyInRect(sx, sy, rect, 1)) {
          crossingError = `edge curve crosses card ${node.textContent.trim()}`;
          break;
        }
      }
    }
  }
  h.assert(!crossingError, crossingError || "no edge curve enters a region or crosses a card");
}

export const SCENARIOS = {
  "facets-roles": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "roles");
    await h.wait(250);

    const regions = h.qa('.compass-facets [data-paint="region"]');
    const names = regions.map(regionNameOf);
    h.equal(regions.length, 5, "five role regions are drawn");
    for (const expected of ["Parents", "Children", "Friends", "Challengers", "Siblings"]) {
      h.assert(names.includes(expected), `region ${expected} is drawn`);
    }

    const childrenRegion = findRegionByName(h, "Children");
    const childTitles = cardsInRegion(h, childrenRegion.dataset.region);
    for (const task of ["Task One", "Task Two", "Task Three"]) {
      h.assert(childTitles.includes(task), `${task} is under Children`);
    }
    const parentTitles = cardsInRegion(h, findRegionByName(h, "Parents").dataset.region);
    h.assert(parentTitles.includes("Programs"), "Programs is under Parents");
    const friendTitles = cardsInRegion(h, findRegionByName(h, "Friends").dataset.region);
    h.assert(friendTitles.includes("Project Beta") && friendTitles.includes("Kickoff"), "Friends holds Project Beta and Kickoff");
    const challengerTitles = cardsInRegion(h, findRegionByName(h, "Challengers").dataset.region);
    h.assert(challengerTitles.includes("Risk Register") && challengerTitles.includes("Launch"), "Challengers holds Risk Register and Launch");
    const siblingTitles = cardsInRegion(h, findRegionByName(h, "Siblings").dataset.region);
    h.assert(siblingTitles.includes("Project Gamma"), "Siblings holds Project Gamma");

    const facets = h.features("facets");
    h.equal(facets.presets().length, 3, "three built-in presets listed");
    h.assert(
      facets.commands().some((cmd) => cmd.id === "facets-edit") &&
      facets.commands().some((cmd) => cmd.id === "facets-preset-roles"),
      "facets commands registered",
    );
    h.assert(
      facets.stageMenu().some((item) => item.title.includes("Local roles") && item.title.includes("✓")),
      "stageMenu marks active preset",
    );

    const categoryRegionCount = h.count('.compass-facets [data-paint="region"]:not([data-status])');
    const edgeLineCount = h.count(".compass-facets .compass-edge-line");
    h.equal(edgeLineCount, categoryRegionCount, "one .compass-edge-line per category region in facets-roles");
    h.assert(edgeLineCount !== h.count(".compass-facets .compass-facet-card"), "edge count matches regions, not cards");

    h.equal(findRegionByName(h, "Parents").style.getPropertyValue("--compass-facet-color"), "var(--compass-side-north)", "Parents uses north side token");
    h.equal(findRegionByName(h, "Children").style.getPropertyValue("--compass-facet-color"), "var(--compass-side-south)", "Children uses south side token");
    h.equal(findRegionByName(h, "Friends").style.getPropertyValue("--compass-facet-color"), "var(--compass-side-west)", "Friends uses west side token");
    h.equal(findRegionByName(h, "Challengers").style.getPropertyValue("--compass-facet-color"), "var(--compass-side-east)", "Challengers uses east side token");
    h.equal(findRegionByName(h, "Siblings").style.getPropertyValue("--compass-facet-color"), "var(--compass-hue-grey)", "Siblings uses neutral hue token");

    assertRegionsAndCardsClean(h);
  },

  "facets-status": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "status");
    await h.wait(250);

    const doingReg = findRegionByName(h, "Doing");
    const todoReg = findRegionByName(h, "Todo");
    const doneReg = findRegionByName(h, "Done");
    const unassignedReg = findRegionByName(h, "Unassigned");

    h.assert(Boolean(doingReg), "Doing region exists");
    h.assert(Boolean(todoReg), "Todo region exists");
    h.assert(Boolean(doneReg), "Done region exists");
    h.assert(Boolean(unassignedReg), "Unassigned region exists");

    h.assert(cardsInRegion(h, doingReg.dataset.region).includes("Task One"), "Doing holds Task One");
    h.assert(cardsInRegion(h, todoReg.dataset.region).includes("Task Two"), "Todo holds Task Two");
    h.assert(cardsInRegion(h, doneReg.dataset.region).includes("Task Three"), "Done holds Task Three");

    const unassignedCards = cardsInRegion(h, unassignedReg.dataset.region);
    for (const title of ["Programs", "Project Beta", "Risk Register", "Budget", "Roadmap"]) {
      h.assert(unassignedCards.includes(title), `${title} sits in Unassigned`);
    }

    const statusCategoryCount = h.count('.compass-facets [data-paint="region"]:not([data-status])');
    const statusEdgeCount = h.count(".compass-facets .compass-edge-line");
    h.equal(statusEdgeCount, statusCategoryCount, "one .compass-edge-line per category region in facets-status (none to Unassigned)");
    h.assert(statusEdgeCount !== h.count(".compass-facets .compass-facet-card"), "edge count matches category regions, not cards");

    assertRegionsAndCardsClean(h);
  },

  "facets-types": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "types");
    await h.wait(250);

    const taskReg = findRegionByName(h, "Task");
    const sourceReg = findRegionByName(h, "Source");
    h.assert(Boolean(taskReg), "Task region exists");
    h.assert(Boolean(sourceReg), "Source region exists");

    const taskCards = cardsInRegion(h, taskReg.dataset.region);
    const sourceCards = cardsInRegion(h, sourceReg.dataset.region);
    h.equal(taskCards.length, 3, "Task region has three cards");
    h.equal(sourceCards.length, 2, "Source region has two cards");
    for (const task of ["Task One", "Task Two", "Task Three"]) {
      h.assert(taskCards.includes(task), `Task region includes ${task}`);
    }
    for (const src of ["Budget", "Roadmap"]) {
      h.assert(sourceCards.includes(src), `Source region includes ${src}`);
    }

    assertRegionsAndCardsClean(h);
  },

  "facets-custom": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "roles");
    await h.wait(200);

    const facets = h.features("facets");
    facets.openPresetEditor();
    await h.wait(80);

    // Switch from default Form mode to JSON mode
    h.click(".compass-facets-mode-toggle");
    await h.wait(40);

    const customPreset = {
      id: "project-quadrants",
      name: "Project quadrants",
      help: "Four-way split around the center.",
      source: "role",
      layout: "quadrants",
      edges: true,
      hideEmptyStatus: true,
      categories: [
        { id: "upstream", label: "Upstream", values: ["parent"], color: "#2563eb" },
        { id: "delivery", label: "Delivery", values: ["child"], color: "#16a34a" },
        { id: "allies", label: "Allies", values: ["friend", "previous", "sibling"], color: "#d97706" },
        { id: "risks", label: "Risks", values: ["challenger", "next"], color: "#dc2626" },
      ],
    };

    h.type(".compass-facets-json", JSON.stringify(customPreset, null, 2));
    h.click(".compass-facets-save");
    await h.wait(250);

    h.equal(h.features("views").current().preset, "project-quadrants", "custom preset is selected");
    const stored = h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets);
    h.assert(
      Array.isArray(stored) && stored.some((item) => item?.id === "project-quadrants"),
      "custom preset is persisted in compass-facets-presets",
    );
    h.equal(h.count('.compass-facets [data-paint="region"]'), 4, "four quadrant regions are drawn");

    // Type invalid JSON and assert an error is listed and nothing changes
    h.type(".compass-facets-json", "{ broken json ");
    h.click(".compass-facets-save");
    await h.wait(100);

    const errors = h.qa(".compass-facets-errors:not([hidden]) .compass-facets-error");
    h.assert(errors.length >= 1, "invalid JSON lists an error under the text area");
    h.equal(h.features("views").current().preset, "project-quadrants", "selected preset did not change");
    const storedAfterError = h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets);
    h.equal(storedAfterError.length, stored.length, "saved presets list did not change");
    h.equal(h.count('.compass-facets [data-paint="region"]'), 4, "four quadrant regions remain unchanged");

    // Verify Tab focus trap inside dialog
    h.q(".compass-facets-save").focus();
    h.key("Tab");
    h.equal(h.focused(), h.q(".compass-facets-dialog-close"), "Tab wraps focus inside preset dialog");
    h.key("Tab", { shiftKey: true });
    h.equal(h.focused(), h.q(".compass-facets-save"), "Shift+Tab wraps focus inside preset dialog");

    // Close dialog via Escape so focus returns to gear and screenshot shows the four quadrants cleanly
    h.key("Escape");
    await h.wait(100);
    h.assert(h.q(".compass-facets-backdrop").hidden === true, "Escape closes preset editor");
    h.equal(h.focused(), h.q(".compass-facets-gear"), "focus returns to gear button");

    assertRegionsAndCardsClean(h);
  },

  "facets-form": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "status");
    await h.wait(200);

    h.click(".compass-facets-gear");
    await h.wait(80);
    h.assert(h.q(".compass-facets-form").hidden === false, "preset editor opens in form mode");
    h.assert(h.q(".compass-facets-json-wrap").hidden === true, "JSON view is hidden until requested");

    h.click(".compass-facets-new");
    await h.wait(40);
    h.type(".compass-facets-field-name", "Sprint workflow");
    const formView = h.q(".compass-root").dataset.view;
    for (const k of ["m", "f", "z", "w", "/", "?", "ArrowRight", "ArrowLeft", " "]) h.key(k);
    await h.wait(40);
    h.equal(h.q(".compass-root").dataset.view, formView, "keys typed in the preset form run no Compass shortcut");
    h.assert(h.q(".compass-facets-form").hidden === false, "preset form stays open after those keys");

    const attrChips = h.qa(".compass-facets-cat-row .compass-facets-val-chip").map((el) => el.textContent.trim());
    h.assert(attrChips.includes("Doing") && attrChips.includes("Todo") && attrChips.includes("Done"), "attribute values offered from current neighbors");

    // Fill 2 rows and add a 3rd category
    const setRow = (idx, label, values) => {
      const row = h.qa(".compass-facets-cat-row")[idx];
      h.type(row.querySelector(".compass-facets-cat-label"), label);
      h.type(row.querySelector(".compass-facets-cat-values"), values);
    };
    setRow(0, "Backlog", "Todo");
    setRow(1, "Active", "Doing");
    h.click(".compass-facets-add-cat");
    await h.wait(30);
    h.equal(h.count(".compass-facets-cat-row"), 3, "Add category appends a third row");
    setRow(2, "Shipped", "Done");

    // Recolor row 0 to purple and row 2 to green
    h.click(h.qa(".compass-facets-cat-row")[0].querySelector('.compass-facets-hue-btn[data-hue="purple"]'));
    await h.wait(20);
    h.click(h.qa(".compass-facets-cat-row")[2].querySelector('.compass-facets-hue-btn[data-hue="green"]'));
    await h.wait(20);

    // Drag-reorder row 2 above row 0, verify, then move back
    const dragRow = (fromIdx, toIdx) => {
      const rows = h.qa(".compass-facets-cat-row");
      const handle = rows[fromIdx].querySelector(".compass-facets-cat-handle");
      const fromRect = handle.getBoundingClientRect();
      const toRect = rows[toIdx].getBoundingClientRect();
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: fromRect.left + 8, clientY: fromRect.top + 8 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: toRect.left + 8, clientY: toRect.top + toRect.height / 2 }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: toRect.left + 8, clientY: toRect.top + toRect.height / 2 }));
    };
    dragRow(2, 0);
    await h.wait(40);
    h.equal(h.qa(".compass-facets-cat-label")[0].value, "Shipped", "drag-reorder moves Shipped to first row");
    dragRow(0, 2);
    await h.wait(40);
    h.equal(h.qa(".compass-facets-cat-label")[0].value, "Backlog", "drag-reorder restores Backlog to first row");

    // Enable Show order and add captions between rows
    h.click(".compass-facets-field-flow-ordered");
    await h.wait(40);
    const captionInputs = h.qa(".compass-facets-flow-caption");
    h.equal(captionInputs.length, 2, "two flow caption inputs appear between three rows");
    h.type(captionInputs[0], "Start");
    h.type(captionInputs[1], "Complete");

    // Round-trip through Edit as JSON and back to form
    h.click(".compass-facets-mode-toggle");
    await h.wait(40);
    const jsonVal = JSON.parse(h.q(".compass-facets-json").value);
    h.equal(jsonVal.flow?.ordered, true, "JSON reflects Show order");
    h.equal(JSON.stringify(jsonVal.flow?.captions), JSON.stringify(["Start", "Complete"]), "JSON reflects flow captions");
    h.equal(jsonVal.categories[0].color, "purple", "JSON reflects recolored category");
    jsonVal.help = "Ordered sprint stages.";
    h.type(".compass-facets-json", JSON.stringify(jsonVal, null, 2));
    h.click(".compass-facets-mode-toggle");
    await h.wait(40);
    h.assert(h.q(".compass-facets-form").hidden === false, "valid JSON switches back to form");

    h.click(".compass-facets-save");
    await h.wait(250);
    h.key("Escape");
    await h.wait(100);

    h.equal(h.count(".compass-facet-flow-line"), 2, "two flow arrows drawn for three ordered categories");
    const renderedCaptions = h.qa(".compass-facet-flow-caption").map((el) => el.textContent.trim());
    h.assert(renderedCaptions.includes("Start") && renderedCaptions.includes("Complete"), "flow captions rendered on arrows");

    // Verify no flow arrow crosses any category card
    const cardRects = h.qa(".compass-facets .compass-facet-card").map((el) => ({ el, rect: h.rect(el) }));
    for (const pathEl of h.qa(".compass-facet-flow-line")) {
      const total = pathEl.getTotalLength();
      const ctm = pathEl.getScreenCTM();
      for (let step = 1; step < 30; step += 1) {
        const pt = pathEl.getPointAtLength((total * step) / 30);
        const sx = ctm.a * pt.x + ctm.c * pt.y + ctm.e;
        const sy = ctm.b * pt.x + ctm.d * pt.y + ctm.f;
        for (const { el, rect } of cardRects) {
          h.assert(!pointStrictlyInRect(sx, sy, rect, 1), `flow arrow does not cross card ${el.textContent.trim()}`);
        }
      }
    }
    assertRegionsAndCardsClean(h);
  },

  "facets-drag": async (h) => {
    const g = h.harness.graph;
    g.addPage("Mixed Note", { uid: "p-mixed" });
    g.addBlock("p-mixed", "Status:: Working on [[Doing]] right now");
    g.addBlock("p-alpha", "Child:: [[Mixed Note]]");

    const dragCardToRegion = (cardEl, targetRegEl) => {
      const from = cardEl.getBoundingClientRect();
      const to = targetRegEl.getBoundingClientRect();
      const sx = from.left + from.width / 2;
      const sy = from.top + from.height / 2;
      const ex = to.left + to.width / 2;
      const ey = to.top + to.height / 2;
      cardEl.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: sx, clientY: sy }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: (sx + ex) / 2, clientY: (sy + ey) / 2 }));
      window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: ex, clientY: ey }));
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: ex, clientY: ey }));
    };

    // 1. Role preset stays read-only (no draggable cards, no drop targets)
    await h.open("p-alpha");
    await h.features("views").set("facets", "roles");
    await h.wait(200);
    h.equal(h.count('.compass-facet-card[data-writable="true"]'), 0, "role preset cards are read-only");

    // 2. Read-only attribute preset (BT_attrDue) stays read-only
    await h.setting("compass-facets-presets", [
      {
        id: "ro-bt",
        name: "Read-only BT",
        source: "attribute",
        attribute: "BT_attrDue",
        layout: "horizontal",
        categories: [
          { id: "a", label: "A", values: ["A"], color: "blue" },
          { id: "b", label: "B", values: ["B"], color: "teal" },
        ],
      },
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
    await h.features("views").set("facets", "ro-bt");
    await h.wait(200);
    h.equal(h.count('.compass-facet-card[data-writable="true"]'), 0, "BT_attr* preset cards are read-only");

    // 3. Attribute preset: mixed sentence refusal
    await h.features("views").set("facets", "status-explicit");
    await h.wait(250);
    const mixedCard = h.q('.compass-facet-card[data-uid="p-mixed"]');
    const doneReg = findRegionByName(h, "Done");
    h.assert(Boolean(mixedCard && doneReg), "Mixed Note card and Done region present");
    dragCardToRegion(mixedCard, doneReg);
    await h.wait(80);
    h.equal(h.status(), "This value is written inside a sentence. Edit it in Roam.", "mixed sentence refused with exact copy");
    h.assert(!h.q(".compass-facets-confirm-backdrop:not([hidden])"), "no confirm shown on mixed sentence refusal");

    // 4. Drag Task One (Status:: Doing) to Done -> confirm shows title, Now, After -> Undo restores
    const task1Card = h.q('.compass-facet-card[data-uid="p-task-1"]');
    dragCardToRegion(task1Card, doneReg);
    await h.wait(80);
    h.assert(Boolean(h.q(".compass-facets-confirm-backdrop:not([hidden])")), "confirm dialog opens on valid drag");
    h.assert(h.text(".compass-facets-confirm-page").includes("Task One"), "confirm shows page title");
    h.equal(h.text(".compass-facets-confirm-now .compass-facets-confirm-code"), "Status:: Doing", "confirm shows Now block");
    h.equal(h.text(".compass-facets-confirm-after .compass-facets-confirm-code"), "Status:: Done", "confirm shows After block");

    // Re-read check: change block in Roam while confirm is open -> write stops
    g.setBlock("b-t1-status", "Status:: Paused");
    h.click(".compass-facets-confirm-save");
    await h.wait(200);
    h.assert(h.status().includes("changed"), "re-read before write stops when block changed");
    g.setBlock("b-t1-status", "Status:: Doing");
    await h.wait(350);

    // Clean drag -> Save -> Undo -> verifies exact restore
    dragCardToRegion(h.q('.compass-facet-card[data-uid="p-task-1"]'), findRegionByName(h, "Done"));
    await h.wait(80);
    h.click(".compass-facets-confirm-save");
    await h.wait(350);
    h.assert(cardsInRegion(h, "done").includes("Task One"), "Task One moved into Done after save");
    h.assert(Boolean(h.q(".compass-facets-toast:not([hidden])")), "Undo toast is shown after write");

    h.click(".compass-facets-undo");
    await h.wait(350);
    h.assert(cardsInRegion(h, "doing").includes("Task One"), "Undo restores Task One to Doing");

    // Drag Programs (no Status:: block yet) into Todo -> Save -> Undo deletes created block -> then drag Task One once more to leave toast visible in screenshot
    dragCardToRegion(h.q('.compass-facet-card[data-uid="p-programs"]'), findRegionByName(h, "Todo"));
    await h.wait(80);
    h.click(".compass-facets-confirm-save");
    await h.wait(350);
    h.assert(cardsInRegion(h, "todo").includes("Programs"), "Programs created Status:: Todo and moved to Todo");
    h.click(".compass-facets-undo");
    await h.wait(350);
    h.assert(!cardsInRegion(h, "todo").includes("Programs"), "Undo deleted created Status:: block on Programs");

    dragCardToRegion(h.q('.compass-facet-card[data-uid="p-task-1"]'), findRegionByName(h, "Done"));
    await h.wait(80);
    h.click(".compass-facets-confirm-save");
    await h.wait(350);
    h.assert(Boolean(h.q(".compass-facets-toast:not([hidden])")), "Undo toast visible for screenshot");

    // 5. A category that stands for several values refuses the drop: nothing is written, no confirm opens
    await h.setting("compass-facets-presets", [
      {
        id: "status-multi",
        name: "Status groups",
        source: "attribute",
        attribute: "Status",
        layout: "horizontal",
        categories: [
          { id: "open", label: "Open", values: ["Todo", "Doing"], color: "blue" },
          { id: "closed", label: "Closed", values: ["Done"], color: "green" },
        ],
      },
    ]);
    await h.features("views").set("facets", "status-multi");
    await h.wait(250);
    const before = h.q('.compass-facet-card[data-uid="p-task-3"]');
    dragCardToRegion(before, findRegionByName(h, "Open"));
    await h.wait(80);
    h.equal(h.status(), "Drop on a single category to set a value.", "multi-value category refuses the drop with a short line");
    h.assert(!h.q(".compass-facets-confirm-backdrop:not([hidden])"), "no confirm opens on a multi-value category");
    h.equal(h.harness.host.blockInfo("b-t3-status")?.string, "Status:: Done", "nothing was written");
  },

  "facets-resize-filter": async (h) => {
    const g = h.harness.graph;
    g.addPage("Backlog Hub", { uid: "p-backlog-hub" });
    for (let i = 1; i <= 20; i += 1) {
      const num = String(i).padStart(2, "0");
      const uid = `p-item-${num}`;
      g.addPage(`Work Item ${num}`, { uid });
      g.addBlock(uid, "Status:: Todo");
      g.addBlock("p-backlog-hub", `Child:: [[Work Item ${num}]]`);
    }
    g.addPage("Finished Item", { uid: "p-item-done" });
    g.addBlock("p-item-done", "Status:: Done");
    g.addBlock("p-backlog-hub", "Child:: [[Finished Item]]");

    await h.setting("compass-max-zone", "40");
    await h.setting("compass-facets-presets", [
      {
        id: "backlog-board",
        name: "Backlog board",
        source: "attribute",
        attribute: "Status",
        layout: "horizontal",
        categories: [
          { id: "todo", label: "Todo", values: ["Todo"], color: "blue" },
          { id: "done", label: "Done", values: ["Done"], color: "green" },
        ],
      },
    ]);
    await h.open("p-backlog-hub");
    await h.features("views").set("facets", "backlog-board");
    await h.wait(300);

    const todoReg = findRegionByName(h, "Todo");
    h.assert(Boolean(todoReg?.classList.contains("compass-stack")), "crowded Todo category renders as scrolling compass-stack");
    const headBtn = todoReg.querySelector(".compass-stack-head .compass-stack-head-btn");
    h.assert(Boolean(headBtn && headBtn.textContent.includes("of 20")), `quiet header shows N of 20 (got ${headBtn?.textContent})`);

    // Click header -> turns into filter field -> type -> Esc clears
    h.click(headBtn);
    await h.wait(50);
    const filterInput = h.q(".compass-stack-filter");
    h.assert(Boolean(filterInput), "clicking stack header opens .compass-stack-filter input");
    h.equal(h.focused(), filterInput, "filter input receives focus");
    h.type(filterInput, "Item 05");
    await h.wait(60);
    const filteredCards = h.qa('.compass-facet-region[data-region="todo"] .compass-facet-card .compass-node-title').map((el) => el.textContent.trim());
    h.equal(filteredCards.length, 1, "per-category filter narrows stack to 1 match");
    h.equal(filteredCards[0], "Work Item 05", "matching card is Work Item 05");

    const viewBefore = h.q(".compass-root").dataset.view;
    for (const k of ["m", "f", "z", "w", "/", "?", "ArrowRight", "ArrowLeft"]) h.key(k);
    await h.wait(60);
    h.equal(h.q(".compass-root").dataset.view, viewBefore, "letters and arrows typed in the filter field run no Compass shortcut");
    h.equal(h.focused(), h.q(".compass-stack-filter"), "filter input keeps focus after those keys");

    h.key("Escape");
    await h.wait(80);
    h.assert(h.q(".compass-root").hidden === false, "Escape clears category filter without closing Compass");
    h.equal(h.qa('.compass-facet-region[data-region="todo"] .compass-facet-card').length, 20, "all 20 cards restored after Escape");

    // Drag resize border on Done region, verify persisted sizes, then double-click to reset
    const doneReg = findRegionByName(h, "Done");
    const origW = parseFloat(doneReg.style.width);
    const handle = doneReg.querySelector(".compass-facet-resize-se");
    const hRect = handle.getBoundingClientRect();
    handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: hRect.left + 4, clientY: hRect.top + 4 }));
    window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: hRect.left + 90, clientY: hRect.top + 60 }));
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: hRect.left + 90, clientY: hRect.top + 60 }));
    await h.wait(150);

    const resizedDone = findRegionByName(h, "Done");
    const resizedW = parseFloat(resizedDone.style.width);
    h.assert(resizedW > origW + 20, `Done region grew after border drag (${origW} -> ${resizedW})`);
    const savedPresets = h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets);
    const savedBoard = savedPresets.find((p) => p.id === "backlog-board");
    h.assert(Boolean(savedBoard?.sizes?.done?.w), "resized category size saved in preset.sizes");

    h.dblclick(resizedDone.querySelector(".compass-facet-resize-se"));
    await h.wait(150);
    const resetDone = findRegionByName(h, "Done");
    h.equal(parseFloat(resetDone.style.width), origW, "double-click on border resets category size");
  },

  "facets-back": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "roles");
    await h.wait(200);
    h.assert(h.count('.compass-facets [data-paint="region"]') === 5, "facets regions drawn while active");
    h.assert(h.features("facets").classified() !== null, "classified() returns data while active");

    await h.features("views").set("compass");
    await h.wait(250);

    const layer = h.q(".compass-facets");
    h.assert(Boolean(layer), ".compass-facets container exists");
    h.equal(layer.childElementCount, 0, ".compass-facets is empty after switching to Compass");
    h.equal(h.features("facets").classified(), null, "classified() is null when inactive");
    for (const zone of ["north", "south", "west", "east", "siblings"]) {
      h.assert(h.count(`.compass-node[data-zone="${zone}"]`) >= 1, `Compass ${zone} nodes are back`);
    }
  },

  "facets-prompt": async (h) => {
    await h.open("p-alpha");
    await h.features("views").set("facets", "roles");
    await h.wait(200);
    h.features("facets").openPresetEditor();
    await h.wait(80);

    let clipWritten = "";
    let clipRead = "";
    let clipRefuse = false;
    const prevClip = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(text) { clipWritten = String(text ?? ""); },
        async readText() {
          if (clipRefuse) throw new Error("Clipboard denied");
          return clipRead;
        },
      },
    });

    try {
      // 1. Copy prompt puts ready Facets schema + examples + graph context on clipboard.
      h.click(".compass-facets-copy-prompt");
      await h.wait(60);
      h.assert(clipWritten.includes('"source"') && clipWritten.includes('"categories"') && clipWritten.includes("JSON only"), "copied preset prompt includes schema and JSON-only rule");
      h.assert(clipWritten.includes("Parent") && clipWritten.includes("Task"), "copied preset prompt includes session words and types");

      // 2. Paste valid fenced JSON -> shows preview, saves nothing until Add.
      const validPreset = {
        id: "work-lanes",
        name: "Work lanes",
        help: "Group neighbors by Status::",
        source: "attribute",
        attribute: "Status",
        layout: "horizontal",
        categories: [
          { id: "doing", label: "Doing", values: ["Doing"], color: "teal" },
          { id: "done", label: "Done", values: ["Done"], color: "green" },
        ],
      };
      clipRead = `\`\`\`json\n${JSON.stringify(validPreset, null, 2)}\n\`\`\``;
      h.click(".compass-facets-paste");
      await h.wait(80);
      h.assert(Boolean(h.q(".compass-facets-paste-panel:not([hidden])")), "Facets paste preview opens");
      h.equal(h.text(".compass-facets-preview-name"), "Work lanes", "preview shows preset name");
      h.assert(h.text('.compass-facets-paste-panel [data-preview="matches"]').includes("Status::"), "preview shows what preset matches");
      h.assert(h.text('.compass-facets-paste-panel [data-preview="does"]').includes("Horizontal layout"), "preview shows what preset does");
      h.equal((h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets) ?? []).length, 0, "nothing saved before clicking Add");

      h.click(".compass-facets-paste-add");
      await h.wait(150);
      h.equal((h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets) ?? []).length, 1, "Add persists pasted preset");
      h.equal(h.features("views").current().preset, "work-lanes", "added preset becomes active");

      // 3. Paste invalid JSON -> lists plain-word errors, Add disabled, nothing saved.
      clipRead = '{"id":"BAD ID","name":"","source":"bogus"}';
      h.click(".compass-facets-paste");
      await h.wait(80);
      h.assert(h.qa(".compass-facets-paste-panel .compass-facets-error").length >= 2, "invalid preset lists validation errors");
      h.equal(h.q(".compass-facets-paste-add")?.disabled, true, "Add disabled on invalid preset");
      h.click(".compass-facets-paste-cancel");
      await h.wait(60);

      // 4. Name clash -> Replace and Keep both.
      clipRead = JSON.stringify({ ...validPreset, layout: "circular" });
      h.click(".compass-facets-paste");
      await h.wait(80);
      h.assert(Boolean(h.q(".compass-facets-preview-clash")), "clash notice shown for duplicate preset");
      h.assert(Boolean(h.q(".compass-facets-paste-replace")) && Boolean(h.q(".compass-facets-paste-keep-both")), "Replace and Keep both offered");
      h.click(".compass-facets-paste-keep-both");
      await h.wait(150);
      h.equal((h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets) ?? []).length, 2, "Keep both keeps two custom presets");

      h.click(".compass-facets-paste");
      await h.wait(80);
      h.click(".compass-facets-paste-replace");
      await h.wait(150);
      const afterReplace = h.harness.extensionAPI.settings.get(SETTING_IDS.facetsPresets) ?? [];
      h.equal(afterReplace.length, 2, "Replace keeps count at 2");
      h.equal(afterReplace[0]?.layout, "circular", "Replace updates existing preset");

      // 5. Clipboard refused -> shows textarea fallback with live preview.
      clipRefuse = true;
      h.click(".compass-facets-paste");
      await h.wait(80);
      h.assert(Boolean(h.q(".compass-facets-paste-input")), "refused clipboard shows fallback textarea");
      h.type(".compass-facets-paste-input", JSON.stringify({
        id: "focus-quads",
        name: "Focus quads",
        source: "role",
        layout: "circular",
        categories: [
          { id: "up", label: "Upstream", values: ["parent"], color: "blue" },
          { id: "down", label: "Downstream", values: ["child"], color: "teal" },
        ],
      }));
      await h.wait(60);
      h.equal(h.text(".compass-facets-preview-name"), "Focus quads", "typing into fallback textarea renders live preview");
      h.q(".compass-facets-paste-input")?.blur?.();
    } finally {
      if (prevClip) Object.defineProperty(navigator, "clipboard", prevClip);
      else delete navigator.clipboard;
    }
  },
};

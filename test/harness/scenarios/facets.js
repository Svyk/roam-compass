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
    h.q(".compass-facets-import").focus();
    h.key("Tab");
    h.equal(h.focused(), h.q(".compass-facets-dialog-close"), "Tab wraps focus inside preset dialog");
    h.key("Tab", { shiftKey: true });
    h.equal(h.focused(), h.q(".compass-facets-import"), "Shift+Tab wraps focus inside preset dialog");

    // Close dialog via Escape so focus returns to gear and screenshot shows the four quadrants cleanly
    h.key("Escape");
    await h.wait(100);
    h.assert(h.q(".compass-facets-backdrop").hidden === true, "Escape closes preset editor");
    h.equal(h.focused(), h.q(".compass-facets-gear"), "focus returns to gear button");

    assertRegionsAndCardsClean(h);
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

function centerX(rect) {
  return rect.left + rect.width / 2;
}

function centerY(rect) {
  return rect.top + rect.height / 2;
}

function parseTransform(transform) {
  const translate = /translate\(\s*([-\d.]+)px,\s*([-\d.]+)px\s*\)/.exec(transform ?? "");
  const scale = /scale\(\s*([-\d.]+)\s*\)/.exec(transform ?? "");
  return {
    tx: translate ? Number(translate[1]) : 0,
    ty: translate ? Number(translate[2]) : 0,
    scale: scale ? Number(scale[1]) : 1,
  };
}

export const SCENARIOS = {
  async group(h) {
    await h.setting("group", true);
    await h.open("p-alpha");
    h.equal(h.q(".compass-group")?.getAttribute("aria-pressed"), "true", "Group bar toggle is pressed");

    const southGroups = h.qa('.compass-node[data-zone="south"][data-kind="group"]');
    const taskGroups = southGroups.filter((el) => h.text(el.querySelector(".compass-node-title")) === "Task");
    h.equal(taskGroups.length, 1, "south side shows one Task group");
    const taskGroup = taskGroups[0];
    h.equal(h.text(taskGroup?.querySelector(".compass-group-count")), "3", "Task group has count 3");
    h.assert(
      (taskGroup?.title ?? "").includes("Task One") && (taskGroup?.title ?? "").includes("Task Three"),
      "group tooltip lists member titles",
    );

    const southUngrouped = h.qa('.compass-node[data-zone="south"]:not([data-kind="group"])');
    h.assert(southUngrouped.length >= 1, "ungrouped south nodes stay visible alongside groups");

    h.contextmenu(taskGroup);
    await h.wait(40);
    const groupMenu = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    const onlyUnfold = groupMenu.length === 1 && groupMenu[0] === "Unfold group";
    h.assert(onlyUnfold, `group menu has only Unfold group (got ${JSON.stringify(groupMenu)})`);
    h.key("Escape");
    await h.wait(30);

    h.click(taskGroup);
    await h.wait(100);
    const afterUnfoldGroups = h.qa('.compass-node[data-zone="south"][data-kind="group"]')
      .filter((el) => h.text(el.querySelector(".compass-node-title")) === "Task");
    h.equal(afterUnfoldGroups.length, 0, "Task group is gone after click");

    const southTitles = h.qa('.compass-node[data-zone="south"] .compass-node-title').map((el) => el.textContent.trim());
    for (const name of ["Task One", "Task Two", "Task Three"]) {
      h.assert(southTitles.includes(name), `${name} is restored after unfolding`);
    }

    const taskOne = h.qa('.compass-node[data-zone="south"]').find((el) => h.text(el.querySelector(".compass-node-title")) === "Task One");
    h.assert(Boolean(taskOne), "Task One element found");
    h.contextmenu(taskOne);
    await h.wait(40);
    const memberMenu = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(memberMenu.includes("Fold group"), "unfolded member context menu offers Fold group");
    h.key("Escape");
    await h.wait(30);

    h.click(taskOne);
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Task One", "navigated to Task One");

    h.key("ArrowLeft", { altKey: true });
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "returned to Project Alpha");

    const refolded = h.qa('.compass-node[data-zone="south"][data-kind="group"]')
      .filter((el) => h.text(el.querySelector(".compass-node-title")) === "Task");
    h.equal(refolded.length, 1, "Task group is folded again after returning");
    h.equal(h.text(refolded[0]?.querySelector(".compass-group-count")), "3", "refolded Task group shows count 3");
    h.noOverlap(".compass-node");
  },

  async expanded(h) {
    await h.setting("expanded", true);
    await h.open("p-alpha");
    h.equal(h.q(".compass-expanded")?.getAttribute("aria-pressed"), "true", "Expanded bar toggle is pressed");

    const taskOne = h.qa('.compass-node[data-zone="south"]')
      .find((el) => h.text(el.querySelector(".compass-node-title")) === "Task One");
    h.assert(Boolean(taskOne), "Task One sits in south");
    const subRows = taskOne ? Array.from(taskOne.querySelectorAll(".compass-sub")) : [];
    const subTitles = subRows.map((el) => el.textContent.trim());
    h.assert(subTitles.includes("Subtask A"), "Task One shows Subtask A sub-row");
    h.assert(subTitles.includes("Subtask B"), "Task One shows Subtask B sub-row");
    h.noOverlap(".compass-node");

    // Hide here on the center also hides a sub-row.
    await h.features("busy").hideHere("p-subtask-a");
    await h.wait(300);
    const taskOneAfter = h.qa('.compass-node[data-zone="south"]')
      .find((el) => h.text(el.querySelector(".compass-node-title")) === "Task One");
    const subAfter = Array.from(taskOneAfter?.querySelectorAll(".compass-sub") ?? []).map((el) => el.textContent.trim());
    h.assert(!subAfter.includes("Subtask A"), "Subtask A hidden on the center has no sub-row");
    h.assert(subAfter.includes("Subtask B"), "Subtask B keeps its sub-row");
    await h.features("busy").unhideHere("p-subtask-a");
    await h.wait(300);

    const subtaskA = Array.from(h.qa('.compass-node[data-zone="south"]')
      .find((el) => h.text(el.querySelector(".compass-node-title")) === "Task One")
      ?.querySelectorAll(".compass-sub") ?? []).find((el) => el.textContent.trim() === "Subtask A");
    h.assert(Boolean(subtaskA), "Subtask A sub-row is clickable");
    h.click(subtaskA);
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Subtask A", "Subtask A becomes the center");
    h.noOverlap(".compass-node");

    h.key("ArrowLeft", { altKey: true });
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "returns to Project Alpha with expanded cards");
    h.noOverlap(".compass-node");
  },

  async flip(h) {
    await h.open("p-alpha");
    const cBefore = h.rect(".compass-node-center");
    const beforeOffsets = new Map();
    for (const el of h.qa('.compass-node[data-zone="north"], .compass-node[data-zone="south"]')) {
      const r = h.rect(el);
      beforeOffsets.set(el.dataset.uid, {
        dx: centerX(r) - centerX(cBefore),
        dy: centerY(r) - centerY(cBefore),
      });
    }

    await h.setting("flip", true);
    h.equal(h.q(".compass-root")?.dataset?.flip, "true", "root carries data-flip=true");
    const cAfter = h.rect(".compass-node-center");

    const westNodes = h.qa('.compass-node[data-zone="west"]');
    const eastNodes = h.qa('.compass-node[data-zone="east"]');
    h.assert(westNodes.length >= 1 && eastNodes.length >= 1, "west and east nodes exist");
    for (const el of westNodes) {
      h.assert(centerX(h.rect(el)) > cAfter.right, `west node ${el.dataset.uid} sits right of center card`);
    }
    for (const el of eastNodes) {
      h.assert(centerX(h.rect(el)) < cAfter.left, `east node ${el.dataset.uid} sits left of center card`);
    }

    for (const el of h.qa('.compass-node[data-zone="north"], .compass-node[data-zone="south"]')) {
      const prev = beforeOffsets.get(el.dataset.uid);
      const r = h.rect(el);
      const dx = centerX(r) - centerX(cAfter);
      const dy = centerY(r) - centerY(cAfter);
      h.assert(
        prev && Math.abs(dx - prev.dx) < 1.5 && Math.abs(dy - prev.dy) < 1.5,
        `${el.dataset.zone} node ${el.dataset.uid} did not move relative to center`,
      );
    }
    h.noOverlap(".compass-node");
  },

  "one-sided": async (h) => {
    await h.setting("oneSided", true);
    await h.open("p-alpha");
    h.equal(h.q(".compass-root")?.dataset?.oneSided, "true", "root carries data-one-sided=true");

    const westNodes = h.qa('.compass-node[data-zone="west"]');
    const eastNodes = h.qa('.compass-node[data-zone="east"]');
    h.assert(westNodes.length >= 1 && eastNodes.length >= 1, "both west and east nodes exist");

    const sharedX = centerX(h.rect(westNodes[0]));
    const centerRect = h.rect(".compass-node-center");
    h.assert(sharedX < centerRect.left, "shared column sits left of center card");
    for (const el of [...westNodes, ...eastNodes]) {
      const x = centerX(h.rect(el));
      h.assert(Math.abs(x - sharedX) < 1, `node ${el.dataset.uid} shares column x`);
    }
    h.noOverlap(".compass-node");
  },

  async trackpad(h) {
    await h.setting("trackpad", true);
    await h.open("p-alpha");

    const world = h.q(".compass-world");
    const before = parseTransform(world.style.transform);

    h.wheel(".compass-stage", { deltaY: 120 });
    await h.wait(30);
    const panned = parseTransform(world.style.transform);
    h.assert(Math.abs((before.ty - panned.ty) - 120) < 1, `wheel deltaY pans world translate (before=${before.ty}, after=${panned.ty})`);
    h.equal(panned.scale, before.scale, "plain wheel does not change scale");

    h.wheel(".compass-stage", { deltaY: -120, ctrlKey: true });
    await h.wait(30);
    const zoomed = parseTransform(world.style.transform);
    h.assert(zoomed.scale !== panned.scale && zoomed.scale > panned.scale, `ctrlKey wheel zooms world scale (before=${panned.scale}, after=${zoomed.scale})`);
  },

  "layout-off": async (h) => {
    await h.open("p-alpha");
    h.equal(h.count('.compass-node[data-kind="group"]'), 0, "no group nodes when grouping is off");
    h.equal(h.count(".compass-sub"), 0, "no sub-rows when expanded is off");
    h.equal(h.q(".compass-root")?.dataset?.flip, undefined, "data-flip is unset");
    h.equal(h.q(".compass-root")?.dataset?.oneSided, undefined, "data-one-sided is unset");

    const centerRect = h.rect(".compass-node-center");
    const westNodes = h.qa('.compass-node[data-zone="west"]');
    const eastNodes = h.qa('.compass-node[data-zone="east"]');
    h.assert(westNodes.length >= 1 && eastNodes.length >= 1, "west and east nodes exist");
    for (const el of westNodes) {
      h.assert(centerX(h.rect(el)) < centerRect.left, `west node ${el.dataset.uid} sits on the left`);
    }
    for (const el of eastNodes) {
      h.assert(centerX(h.rect(el)) > centerRect.right, `east node ${el.dataset.uid} sits on the right`);
    }
    h.noOverlap(".compass-node");
  },

  "layout-popover": async (h) => {
    const descUid = h.harness.graph.addPage("Typography jumping: gjpqy", { uid: "p-wrap-desc" });
    h.harness.graph.addBlock(descUid, "Descender test note");
    const cjkUid = h.harness.graph.addPage("日本語テスト改行表示確認", { uid: "p-wrap-cjk" });
    h.harness.graph.addBlock(cjkUid, "CJK wrap test note");
    h.harness.graph.addBlock("p-alpha", "Child:: [[Typography jumping: gjpqy]]");
    h.harness.graph.addBlock("p-alpha", "Child:: [[日本語テスト改行表示確認]]");
    // Ensure enough north items to observe parent column count changes.
    h.harness.graph.addPage("Division North", { uid: "p-div-n" });
    h.harness.graph.addPage("Strategy North", { uid: "p-strat-n" });
    h.harness.graph.addBlock("p-alpha", "Parent:: [[Division North]] [[Strategy North]]");

    await h.open("p-alpha");

    h.click(".compass-layout-btn");
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-layout-panel:not([hidden])")), "Layout popover opens");
    h.equal(h.q(".compass-layout-reset-all")?.disabled, true, "Reset all is disabled at defaults");

    // 1. Density: compact & roomy + reset.
    const regularH = Math.round(h.rect('.compass-node[data-zone="south"]').height);
    h.click('.compass-layout-seg-btn[data-density="compact"]');
    await h.wait(120);
    const compactH = Math.round(h.rect('.compass-node[data-zone="south"]').height);
    h.assert(compactH < regularH, `compact shrinks card height (${compactH} < ${regularH})`);
    h.click('.compass-layout-seg-btn[data-density="roomy"]');
    await h.wait(120);
    const roomyH = Math.round(h.rect('.compass-node[data-zone="south"]').height);
    h.assert(roomyH > regularH, `roomy grows card height (${roomyH} > ${regularH})`);
    h.click('.compass-layout-reset[data-reset="density"]');
    await h.wait(120);
    h.equal(h.q('.compass-layout-seg-btn[data-density="regular"]')?.getAttribute("aria-pressed"), "true", "density resets to regular");

    // 2. Parent & child columns + per-control reset.
    const northDec = h.q('[data-control="northColumns"] button[data-step="down"]');
    h.click(northDec);
    await h.wait(80);
    h.click(northDec);
    await h.wait(120);
    const northRowCount = new Set(h.qa('.compass-node[data-zone="north"]').map((el) => Math.round(h.rect(el).top))).size;
    h.assert(northRowCount >= 3, `north columns=1 stacks parents vertically (rows=${northRowCount})`);
    h.click('.compass-layout-reset[data-reset="northColumns"]');
    await h.wait(120);
    h.equal(h.text('[data-control="northColumns"] .compass-layout-value'), "3", "parent columns reset to 3");

    const southDec = h.q('[data-control="southColumns"] button[data-step="down"]');
    h.click(southDec);
    await h.wait(60);
    h.click(southDec);
    await h.wait(120);
    h.equal(h.text('[data-control="southColumns"] .compass-layout-value'), "2", "child columns updated to 2");
    h.click('.compass-layout-reset[data-reset="southColumns"]');
    await h.wait(120);
    h.equal(h.text('[data-control="southColumns"] .compass-layout-value'), "4", "child columns reset to 4");

    // 3. Node width + per-control reset.
    const widthSlider = h.q('input[data-layout-input="nodeWidth"]');
    widthSlider.value = "240";
    widthSlider.dispatchEvent(new Event("input", { bubbles: true }));
    widthSlider.dispatchEvent(new Event("change", { bubbles: true }));
    await h.wait(150);
    h.equal(h.text('[data-control="nodeWidth"] .compass-layout-value'), "240px", "node width readout updates");
    const wideNodeStyleW = h.q('.compass-node[data-zone="south"]')?.style?.width;
    h.equal(wideNodeStyleW, "240px", "neighbor card width becomes 240px");
    h.click('.compass-layout-reset[data-reset="nodeWidth"]');
    await h.wait(150);
    h.equal(h.q('.compass-node[data-zone="south"]')?.style?.width, "180px", "node width resets to 180px");

    // 4. Wrap labels to two lines -> check descenders & CJK have zero vertical clipping.
    h.click('.compass-layout-toggle[data-option="wrapLabels"]');
    await h.wait(150);
    h.equal(h.q(".compass-root")?.dataset?.wrapLabels, "true", "root carries data-wrap-labels=true");
    for (const uid of [descUid, cjkUid]) {
      const card = h.q(`.compass-node[data-uid="${uid}"]`);
      const titleEl = card?.querySelector(".compass-node-title");
      h.assert(Boolean(card && titleEl), `wrapped card ${uid} exists`);
      const cardRect = h.rect(card);
      const titleRect = h.rect(titleEl);
      h.assert(
        titleRect.top >= cardRect.top && titleRect.bottom <= cardRect.bottom + 1,
        `wrapped title ${uid} stays within card vertical bounds`,
      );
      h.assert(
        titleEl.scrollHeight <= titleEl.clientHeight + 2,
        `wrapped title ${uid} does not clip vertically (scrollH=${titleEl.scrollHeight}, clientH=${titleEl.clientHeight})`,
      );
    }
    h.noOverlap(".compass-node");

    // 5. Straight vs curved edges + hit area unchanged + labels readable.
    const curvedPaths = h.qa(".compass-edge-line").map((el) => el.getAttribute("d") || "");
    h.assert(curvedPaths.length > 0 && curvedPaths.every((d) => d.includes(" C")), "default curved edges use smooth cubic C curves");
    h.click('.compass-layout-seg-btn[data-edges="straight"]');
    await h.wait(120);
    const straightLines = h.qa(".compass-edge-line").map((el) => el.getAttribute("d") || "");
    const straightHits = h.qa(".compass-edge-hit").map((el) => el.getAttribute("d") || "");
    h.assert(straightLines.length > 0 && straightLines.every((d) => d.includes(" L")), "straight edges use L segments");
    h.equal(JSON.stringify(straightHits), JSON.stringify(straightLines), "hit path matches straight edge path");
    h.assert(h.count(".compass-edge-label") > 0, "edge labels remain present with straight edges");

    // 6. Reset all resets every option back to defaults.
    h.click(".compass-layout-reset-all");
    await h.wait(160);
    h.equal(h.q(".compass-root")?.dataset?.wrapLabels, undefined, "Reset all turns off wrapLabels");
    h.equal(h.q('.compass-layout-seg-btn[data-edges="curved"]')?.getAttribute("aria-pressed"), "true", "Reset all restores curved edges");
    h.equal(h.q(".compass-layout-reset-all")?.disabled, true, "Reset all disables after resetting");

    // Leave wrapLabels ON and popover open for visual inspection in screenshot.
    h.click('.compass-layout-toggle[data-option="wrapLabels"]');
    await h.wait(160);
    h.noOverlap(".compass-node");
  },
};

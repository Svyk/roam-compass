import { SETTING_IDS } from "../../../src/settings.js";

function findNeighbor(h, title) {
  return h.qa(".compass-node[data-uid]:not(.compass-node-center)").find(
    (el) => h.text(el.querySelector(".compass-node-title")) === title,
  ) ?? null;
}

export const SCENARIOS = {
  async types(h) {
    // Add a multi-typed child page under Project Alpha to test multi-value "Add" behavior.
    const multiUid = h.harness.graph.addPage("Multi Typed", { uid: "p-multi-type" });
    const multiBlkUid = h.harness.graph.addBlock(multiUid, "Type:: Project");
    const multiBlk2Uid = h.harness.graph.addBlock(multiUid, "Type:: Area");
    h.harness.graph.addBlock("p-alpha", "Child:: [[Multi Typed]]");

    await h.open("p-alpha");

    // 1. Open Relation words panel from More menu and switch to Types tab.
    h.click(".compass-more");
    await h.wait(40);
    h.click('.compass-menu-item[data-command="words"]');
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-words-panel:not([hidden])")), "Relation words panel opens");

    h.click('.compass-words-tab[data-tab="types"]');
    await h.wait(60);
    h.equal(h.q('.compass-words-tab[data-tab="types"]')?.getAttribute("aria-selected"), "true", "Types tab is selected");

    // Built-in types listed read-only at top.
    const builtinRows = h.qa(".compass-types-row-builtin");
    h.equal(builtinRows.length, 7, "seven built-in read-only types listed");
    h.equal(
      JSON.stringify(builtinRows.map((tr) => tr.dataset.builtinType)),
      JSON.stringify(["daily", "week", "month", "year", "block", "drawing", "board"]),
      "built-in types appear in expected order",
    );

    // Session user types listed below before scan.
    const userTypesBefore = h.qa("tr.compass-types-row[data-type]").map((tr) => tr.dataset.type);
    h.assert(userTypesBefore.includes("Task") && userTypesBefore.includes("Project"), "session user types appear in Types tab");

    // Click Scan graph -> counts every type in the graph.
    h.click(".compass-words-scan");
    await h.wait(100);
    const taskRow = h.q('tr.compass-types-row[data-type="Task"]');
    h.assert(Boolean(taskRow), "Task row exists in Types tab");
    h.equal(h.text(taskRow?.querySelector(".compass-types-col-uses")), "3", "Scan graph counts 3 Task uses");
    h.assert(h.text(".compass-words-scan-status").includes("Scanned"), "scan status shows Scanned");

    // Pick icon from TYPE_ICONS popover -> saves to compass-type-styles & redraws map immediately.
    h.click('tr.compass-types-row[data-type="Task"] .compass-types-icon-btn');
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-types-icon-pop:not([hidden])")), "icon popover opens");
    h.assert(h.count(".compass-types-icon-choice") >= 44, "icon grid lists ~48 Blueprint icons");
    h.click('.compass-types-icon-choice[data-icon="star"]');
    await h.wait(120);
    h.assert(Boolean(h.q(".compass-types-icon-pop[hidden]")), "icon popover closes after pick");

    const taskOneAfterIcon = findNeighbor(h, "Task One");
    h.assert(Boolean(taskOneAfterIcon?.querySelector(".bp3-icon-star")), "Task One card redraws with star icon immediately");

    // Pick color swatch -> saves & redraws map immediately.
    h.click('tr.compass-types-row[data-type="Task"] .compass-words-swatch[data-hue="purple"]');
    await h.wait(120);
    const taskOneAfterHue = findNeighbor(h, "Task One");
    h.equal(taskOneAfterHue?.dataset?.hue, "purple", "Task One card redraws with purple hue immediately");
    const savedRaw = h.harness.extensionAPI.settings.get(SETTING_IDS.typeStyles);
    h.assert(String(savedRaw).includes('"star"') && String(savedRaw).includes('"purple"'), "icon and hue saved to compass-type-styles");

    // Clear with Default button on color swatch.
    h.click('tr.compass-types-row[data-type="Task"] .compass-words-color-default');
    await h.wait(100);
    const afterDefaultRaw = h.harness.extensionAPI.settings.get(SETTING_IDS.typeStyles);
    h.assert(!String(afterDefaultRaw).includes('"purple"'), "Default clears saved hue");

    // Re-apply purple hue for nice visual state and close Relation words panel to test Set type…
    h.click('tr.compass-types-row[data-type="Task"] .compass-words-swatch[data-hue="purple"]');
    await h.wait(100);
    h.click(".compass-words-close");
    await h.wait(60);

    // 2. Set type… on page node with single existing type -> replaces in place + Undo restores exact text.
    const taskOne = findNeighbor(h, "Task One");
    h.assert(Boolean(taskOne), "Task One neighbor exists");
    h.contextmenu(taskOne);
    await h.wait(50);
    const menuItems = h.qa(".compass-menu:not([hidden]) .compass-menu-item");
    const setTypeItem = menuItems.find((el) => h.text(el) === "Set type…");
    h.assert(Boolean(setTypeItem), "page node context menu offers Set type…");
    h.click(setTypeItem);
    await h.wait(60);

    h.assert(Boolean(h.q(".compass-set-type-pop:not([hidden])")), "Set type popover opens");
    const setTypeChoices = h.qa(".compass-set-type-item[data-type]").map((el) => el.dataset.type);
    h.assert(setTypeChoices.includes("Project") && setTypeChoices.includes("Task"), "Set type lists in-use types");
    h.assert(Boolean(h.q(".compass-set-type-new")), "Set type ends with New type option");

    const origTaskOneType = h.harness.host.blockInfo("b-t1-type")?.string;
    h.equal(origTaskOneType, "Type:: Task", "Task One starts as Type:: Task");

    // Pick Project -> fixture uses text form (Type:: Project) most, so replaces in place as text.
    h.click('.compass-set-type-item[data-type="Project"]');
    await h.wait(150);
    h.equal(h.harness.host.blockInfo("b-t1-type")?.string, "Type:: Project", "single type replaced in place using graph's dominant form");
    h.assert(Boolean(h.q(".compass-toast:not([hidden])")), "toast appears after Set type");
    h.assert(Boolean(h.q(".compass-toast-undo:not([hidden])")), "toast offers Undo button");

    // Press Undo -> restores exact previous block text.
    h.click(".compass-toast-undo");
    await h.wait(150);
    h.equal(h.harness.host.blockInfo("b-t1-type")?.string, origTaskOneType, "Undo restores exact previous block text");

    // 3. Set type… on page node with multiple existing types -> adds and says "Added. This page now has 3 types."
    const multiNode = findNeighbor(h, "Multi Typed");
    h.assert(Boolean(multiNode), "Multi Typed neighbor exists");
    h.contextmenu(multiNode);
    await h.wait(50);
    const multiSetType = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => h.text(el) === "Set type…");
    h.click(multiSetType);
    await h.wait(60);
    h.type(".compass-set-type-input", "Milestone");
    await h.wait(40);
    h.click(".compass-set-type-new");
    await h.wait(160);
    h.equal(h.text(".compass-toast-text"), "Added. This page now has 3 types.", "multi-type add reports new total count");
    h.equal(h.harness.host.blockInfo(multiBlkUid)?.string, "Type:: Project", "first existing type block kept intact");
    h.equal(h.harness.host.blockInfo(multiBlk2Uid)?.string, "Type:: Area", "second existing type block kept intact");

    // Undo deletes the newly added 3rd type block cleanly.
    h.click(".compass-toast-undo");
    await h.wait(150);
    const multiAfterUndo = h.harness.host.pageAttributes([multiUid])[multiUid]?.type?.values ?? [];
    h.equal(multiAfterUndo.length, 2, "Undo removes the newly added 3rd type");

    // 4. Block nodes must NOT offer Set type…
    await h.open("b-alpha-budget");
    h.contextmenu(".compass-node-center");
    await h.wait(50);
    const blockMenuTitles = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => h.text(el));
    h.assert(!blockMenuTitles.includes("Set type…"), "block node context menu omits Set type…");
    h.key("Escape");
    await h.wait(40);

    // Return to Project Alpha and reopen Types tab for a clean screenshot.
    await h.open("p-alpha");
    h.click(".compass-more");
    await h.wait(40);
    h.click('.compass-menu-item[data-command="words"]');
    await h.wait(60);
    h.click('.compass-words-tab[data-tab="types"]');
    await h.wait(80);
  },
};

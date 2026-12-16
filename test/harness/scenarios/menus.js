import { MENU_GROUPS, MENU_ICONS, menuMeta } from "../../../src/model/menu.js";

const GROUP_INDEX = new Map(MENU_GROUPS.map((group, index) => [group, index]));

function readMenu(h) {
  return h.qa(".compass-menu:not([hidden]) > *").map((el) => {
    if (el.getAttribute("role") === "separator") return { separator: true };
    const icon = [...(el.querySelector(".bp3-icon")?.classList ?? [])]
      .find((name) => name.startsWith("bp3-icon-") && name !== "bp3-icon");
    return { title: el.textContent.trim(), icon: icon ? icon.slice("bp3-icon-".length) : "" };
  });
}

function assertMenuShape(h, rows, label) {
  const items = rows.filter((row) => !row.separator);
  h.assert(items.length > 0, `${label}: the menu has items`);
  const titles = items.map((row) => row.title);
  h.equal(new Set(titles).size, titles.length, `${label}: no duplicate labels (${titles.join(" | ")})`);
  h.assert(!rows[0]?.separator && !rows[rows.length - 1]?.separator, `${label}: no rule at either end`);
  h.assert(rows.every((row, index) => !row.separator || !rows[index - 1]?.separator), `${label}: no two rules in a row`);
  const withIcon = items.filter((row) => row.icon).length;
  h.assert(withIcon === 0 || withIcon === items.length, `${label}: every item has an icon or none has`);
  h.assert(items.every((row) => !row.icon || MENU_ICONS.includes(row.icon) || row.icon === "grid-view"), `${label}: icons come from the verified menu set`);
  h.assert(titles.every((title) => !/^[A-Z][a-z]+ [A-Z][a-z]+/.test(title) || /^(Project|Task) /.test(title)), `${label}: sentence case`);
  let previous = -1;
  let groupsInOrder = true;
  let ruleCount = 0;
  let expectedRules = 0;
  let lastGroup = null;
  for (const row of rows) {
    if (row.separator) {
      ruleCount += 1;
      continue;
    }
    const group = menuMeta(row.title)?.group ?? (row.title.startsWith("Move to ") ? "relations" : null);
    if (!group) continue;
    const index = GROUP_INDEX.get(group);
    if (index < previous) groupsInOrder = false;
    if (lastGroup && lastGroup !== group) expectedRules += 1;
    previous = index;
    lastGroup = group;
  }
  h.assert(groupsInOrder, `${label}: groups run open, relations, type, visibility, copy, more`);
  h.assert(ruleCount >= 1, `${label}: a rule separates groups`);
  void expectedRules;
}

async function menuFor(h, selector, label) {
  h.contextmenu(selector);
  await h.wait(20);
  const rows = readMenu(h);
  assertMenuShape(h, rows, label);
  return rows;
}

export const SCENARIOS = {
  async menus(h) {
    await h.open("p-alpha");

    // Compass: a friend page, a block, and the center.
    const compassRows = await menuFor(h, '.compass-node[data-uid="p-beta"]', "compass node menu");
    const titles = compassRows.filter((row) => !row.separator).map((row) => row.title);
    for (const expected of ["Focus here", "Peek", "Add relation…", "Set type…", "Hide here", "Copy link", "Rename…", "Wander from here"]) {
      h.assert(titles.includes(expected), `compass node menu has ${expected}`);
    }
    h.assert(titles.indexOf("Peek") < titles.indexOf("Add relation…"), "Peek comes before the relation items");
    h.assert(titles.indexOf("Set type…") < titles.indexOf("Hide here"), "type items come before Hide here");
    h.assert(titles.indexOf("Hide here") < titles.indexOf("Copy link"), "Hide here comes before Copy link");
    h.assert(titles.indexOf("Copy link") < titles.indexOf("Rename…"), "Copy link comes before Rename…");
    h.assert(titles.indexOf("Rename…") < titles.indexOf("Wander from here"), "Rename… comes before Wander from here");
    h.key("Escape");
    await h.wait(20);
    h.assert(!h.q(".compass-menu:not([hidden])"), "Escape closes the node menu");
    h.assert(!h.q(".compass-root").hidden, "Escape on a menu leaves Compass open");

    await menuFor(h, ".compass-node-center", "compass center menu");
    h.key("Escape");

    // Edge menu: same style.
    const edge = h.q('.compass-edge[data-uid="p-beta"]');
    if (edge) {
      const edgeRows = await menuFor(h, edge, "compass edge menu");
      const edgeTitles = edgeRows.filter((row) => !row.separator).map((row) => row.title);
      h.assert(edgeTitles[0] === "Why is this here?", "edge menu starts with Why is this here?");
      h.assert(edgeTitles.includes("Hide here"), "edge menu offers Hide here");
      h.key("Escape");
    }

    // Mind Map and Facets: the same builder, the same Peek button and Space.
    for (const [view, preset, scope] of [["mindmap", undefined, ".compass-mindmap"], ["facets", "roles", ".compass-facets"]]) {
      await h.features("views").set(view, preset);
      await h.wait(250);
      const node = h.qa(`${scope} .compass-node:not(.compass-node-center)`).find((el) => el.dataset.uid === "p-task-1");
      h.assert(Boolean(node), `${view}: Task One is drawn`);
      const viewRows = await menuFor(h, node, `${view} node menu`);
      const viewTitles = viewRows.filter((row) => !row.separator).map((row) => row.title);
      h.assert(viewTitles.includes("Peek") && viewTitles.includes("Copy link"), `${view} node menu has Peek and Copy link`);
      h.key("Escape");
      await h.wait(20);

      node.focus();
      const peekBtn = node.querySelector(".compass-node-peek");
      h.assert(Boolean(peekBtn), `${view}: a focused node shows the Peek button`);
      h.click(peekBtn);
      await h.wait(20);
      h.assert(h.features("peek").isOpen(), `${view}: the node Peek button opens the card`);
      h.equal(h.text(".compass-peek-title"), "Task One", `${view}: the card shows the node's page`);
      h.key("Escape");
      await h.wait(20);
      h.assert(!h.features("peek").isOpen(), `${view}: Escape closes the card`);
      h.assert(!h.q(".compass-root").hidden, `${view}: Escape on the card leaves Compass open`);

      node.focus();
      h.key(" ");
      await h.wait(20);
      h.assert(h.features("peek").isOpen(), `${view}: Space on the selected node opens the card`);
      h.equal(h.text(".compass-peek-title"), "Task One", `${view}: Space opens the selected node's page`);
      h.key("Escape");
      await h.wait(20);

      const centerPeek = h.q(`${scope} .compass-center-peek`);
      h.assert(Boolean(centerPeek && !centerPeek.hidden), `${view}: the center card has a Peek button`);
      h.click(centerPeek);
      await h.wait(20);
      h.equal(h.text(".compass-peek-title"), "Project Alpha", `${view}: the center Peek button opens the center page`);
      await h.features("peek").close();
      await h.wait(20);
    }

    // A text field Compass owns keeps its keys: no shortcut runs, Escape closes only the field's menu.
    await h.open("p-alpha");
    h.contextmenu('.compass-node[data-uid="p-beta"]');
    h.click(h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => h.text(el) === "Rename…"));
    await h.wait(20);
    const renameInput = h.q(".compass-rename-input");
    h.assert(Boolean(renameInput), "Rename… opens its field in the menu");
    renameInput.focus();
    for (const spec of [
      { key: "c", code: "KeyC", altKey: true },
      { key: "b", code: "KeyB", altKey: true },
      { key: "/", code: "Slash", altKey: true },
      { key: "ArrowLeft", altKey: true },
      { key: "Backspace" },
      { key: "t" },
    ]) {
      const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...spec });
      renameInput.dispatchEvent(ev);
      h.equal(ev.defaultPrevented, false, `${spec.ctrlKey ? "Ctrl+" : ""}${spec.altKey ? "Alt+" : ""}${spec.key} in the rename field reaches the field`);
      h.assert(h.focused() === renameInput, `${spec.key} in the rename field keeps focus`);
      h.assert(!h.q(".compass-calendar-pop:not([hidden])") && !h.q(".compass-pins-picker:not([hidden])"), `${spec.key} in the rename field opens no panel`);
    }
    h.assert(h.harness.overlay.ctx.state.current === "p-alpha", "typing in the rename field never navigated");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, key: "Escape" }));
    await h.wait(20);
    h.assert(!h.q(".compass-menu:not([hidden])"), "Escape in the rename field closes the menu");
    h.assert(!h.q(".compass-root").hidden, "Escape in the rename field leaves Compass open");

    // One preview surface: no card or hover text for a plain page node.
    await h.features("views").set("compass");
    await h.wait(250);
    h.assert(h.qa(".compass-hover:not([hidden]) :not(img)").length === 0, "no hover text preview exists");

    // End on an open menu for the screenshot.
    await h.open("p-alpha");
    h.contextmenu('.compass-node[data-uid="p-beta"]');
    await h.wait(20);
  },
};

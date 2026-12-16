import { BACKLINK_COUNT_QUERY, BACKLINK_PULL_CAP } from "../../../src/host.js";

function buildBusyGraph(graph) {
  const hubUid = graph.addPage("Busy Hub", { uid: "p-busy-hub" });
  const now = 1_760_000_000_000;
  const page = graph.pages.find((p) => p.uid === hubUid);

  // Add 300 friends (west) and 3,000 children (south) directly to the in-memory graph for speed.
  const friendChildren = [];
  for (let i = 0; i < 300; i += 1) {
    const num = String(i + 1).padStart(3, "0");
    const uid = `p-bf-${num}`;
    const title = i === 42 ? "Friend Beacon 043" : `Friend Note ${num}`;
    graph.pages.push({
      uid,
      title,
      editTime: now - i,
      createTime: now - i - 1000,
      children: [{ uid: `b-bf-body-${num}`, string: `Summary for ${title}`, order: 0, editTime: now, createTime: now, children: [] }],
    });
    friendChildren.push({
      uid: `b-hub-f-${num}`,
      string: `[[${title}]]`,
      order: i,
      editTime: now,
      createTime: now,
      children: [],
    });
  }

  const childChildren = [];
  for (let i = 0; i < 3000; i += 1) {
    const num = String(i + 1).padStart(4, "0");
    const uid = `p-bc-${num}`;
    const title = i === 77 ? "Child Comet 0078" : `Child Item ${num}`;
    graph.pages.push({
      uid,
      title,
      editTime: now - i,
      createTime: now - i - 1000,
      children: [{ uid: `b-bc-body-${num}`, string: `Details for ${title}`, order: 0, editTime: now, createTime: now, children: [] }],
    });
    childChildren.push({
      uid: `b-hub-c-${num}`,
      string: `[[${title}]]`,
      order: i,
      editTime: now,
      createTime: now,
      children: [],
    });
  }

  // Add parent, challenger (with a custom word color), plain link, empty page, block, and done task for switch checks.
  graph.pages.push({
    uid: "p-busy-parent",
    title: "Atlas Root",
    editTime: now,
    createTime: now,
    children: [
      { uid: "b-bp-1", string: "Child:: [[Atlas Sibling]]", order: 0, editTime: now, createTime: now, children: [] },
    ],
  });
  graph.pages.push({
    uid: "p-busy-sib",
    title: "Atlas Sibling",
    editTime: now,
    createTime: now,
    children: [
      { uid: "b-bs-1", string: "Parent:: [[Atlas Root]]", order: 0, editTime: now, createTime: now, children: [] },
    ],
  });
  graph.pages.push({
    uid: "p-busy-chal",
    title: "Counterpoint",
    editTime: now,
    createTime: now,
    children: [
      { uid: "b-chal-note", string: "Parent:: [[Atlas Root]]", order: 0, editTime: now, createTime: now, children: [] },
      { uid: "b-chal-sub", string: "Child:: [[Friend Note 001]]", order: 1, editTime: now, createTime: now, children: [] },
    ],
  });
  graph.pages.push({
    uid: "p-busy-plain",
    title: "Reference Sheet",
    editTime: now,
    createTime: now,
    children: [{ uid: "b-plain-1", string: "Cross note", order: 0, editTime: now, createTime: now, children: [] }],
  });
  graph.pages.push({
    uid: "p-busy-empty",
    title: "Blank Scratchpad",
    editTime: now,
    createTime: now,
    children: [],
  });
  graph.pages.push({
    uid: "p-busy-mentioner",
    title: "Field Log",
    editTime: now,
    createTime: now,
    children: [
      { uid: "b-bm-1", string: "Checked [[Busy Hub]] today", order: 0, editTime: now, createTime: now, children: [] },
      { uid: "b-bm-todo", string: "{{[[DONE]]}} Archived review", order: 1, editTime: now, createTime: now, children: [
        { uid: "b-bm-todo-p", string: "Parent:: [[Busy Hub]]", order: 0, editTime: now, createTime: now, children: [] },
      ] },
    ],
  });

  page.children = [
    { uid: "b-hub-parent", string: "Parent:: [[Atlas Root]]", order: 0, editTime: now, createTime: now, children: [] },
    { uid: "b-hub-chal", string: "Challenger:: [[Counterpoint]]", order: 1, editTime: now, createTime: now, children: [] },
    { uid: "b-hub-friends", string: "Friend::", order: 2, editTime: now, createTime: now, children: friendChildren },
    { uid: "b-hub-children", string: "Child::", order: 3, editTime: now, createTime: now, children: childChildren },
    { uid: "b-hub-plain", string: "Check [[Reference Sheet]] and [[Blank Scratchpad]]", order: 4, editTime: now, createTime: now, children: [] },
    { uid: "b-hub-blk", string: "See ((b-chal-note))", order: 5, editTime: now, createTime: now, children: [] },
  ];

  graph._notify?.();
  return hubUid;
}

export const SCENARIOS = {
  async busy(h) {
    const hubUid = buildBusyGraph(h.harness.graph);

    // 1. Open Busy Hub with 300 friends and 3,000 children; verify windowed DOM counts.
    await h.open(hubUid);
    await h.wait(100);

    h.equal(h.text(".compass-node-center .compass-node-title"), "Busy Hub", "opens on Busy Hub");
    const westStack = h.q('.compass-stack[data-side="west"]');
    const southStack = h.q('.compass-stack[data-side="south"]');
    h.assert(Boolean(westStack), "west side becomes a scrolling stack for 300 friends");
    h.assert(Boolean(southStack), "south side becomes a scrolling stack for 3,000 children");
    h.assert(
      h.text('.compass-stack[data-side="west"] .compass-stack-count').includes("12 of 300"),
      `west header reads 12 of 300 (got "${h.text('.compass-stack[data-side="west"] .compass-stack-count')}")`,
    );
    h.assert(
      h.text('.compass-stack[data-side="south"] .compass-stack-count').includes("12 of 3,003"),
      `south header reads all 3,003 children, not the 1,000 one plain pull returns (got "${h.text('.compass-stack[data-side="south"] .compass-stack-count')}")`,
    );

    h.assert(
      h.qa(".compass-zone-count").some((el) => /Children\s*3,003/.test(el.textContent)),
      `the Children count reads 3,003 (got ${h.qa(".compass-zone-count").map((el) => el.textContent).join("|")})`,
    );
    h.assert(
      h.qa(".compass-zone-count").every((el) => !el.textContent.endsWith(" loaded")),
      "no side reads loaded while the backlinks are under the pull cap",
    );

    const initialNodeCount = h.count(".compass-node");
    h.assert(initialNodeCount < 80, `windowed rendering bounds total DOM nodes (got ${initialNodeCount})`);

    // 2. Wheel scroll on south stack: map does NOT zoom, scroll moves, DOM stays bounded, ZERO Roam API calls!
    const zoomBefore = h.harness.overlay.ctx.state.zoom;
    h.harness.host.roamApi.resetCounts();
    const firstSouthBefore = h.q('.compass-stack[data-side="south"] .compass-node')?.dataset?.uid;
    h.wheel('.compass-stack[data-side="south"]', { deltaY: 600 });
    await h.wait(40);
    h.wheel('.compass-stack[data-side="south"]', { deltaY: 600 });
    await h.wait(40);
    const firstSouthAfter = h.q('.compass-stack[data-side="south"] .compass-node')?.dataset?.uid;
    h.equal(h.harness.overlay.ctx.state.zoom, zoomBefore, "wheel over crowded stack does not zoom map");
    h.assert(firstSouthAfter !== firstSouthBefore, "wheel scrolls south stack to different items");
    h.assert(h.count(".compass-node") < 80, `DOM node count stays bounded after scroll (got ${h.count(".compass-node")})`);
    const scrollCalls = h.harness.host.roamApi.counts.pull
      + h.harness.host.roamApi.counts.pull_many
      + h.harness.host.roamApi.counts.q;
    h.equal(scrollCalls, 0, "scrolling 3,000-node stack makes zero Roam API calls");

    // 3. Per-side filter on west stack: click header, type query, see "1 of 300 match", Esc clears.
    h.click('.compass-stack[data-side="west"] .compass-stack-count');
    await h.wait(30);
    const westInput = h.q('.compass-stack[data-side="west"] .compass-stack-filter:not([hidden])');
    h.assert(Boolean(westInput), "clicking stack header opens per-side filter input");
    h.type(westInput, "beacon");
    await h.wait(40);
    // The filter field owns the keyboard: no Compass shortcut runs and every key reaches the field.
    westInput.focus();
    const currentBeforeKeys = h.harness.overlay.ctx.state.current;
    for (const spec of [
      { key: "c", code: "KeyC", altKey: true },
      { key: "b", code: "KeyB", altKey: true },
      { key: "h", code: "KeyH", altKey: true },
      { key: "p", code: "KeyP", altKey: true },
      { key: "ArrowLeft", altKey: true },
      { key: "ArrowDown" },
      { key: "PageDown" },
      { key: "Backspace" },
      { key: " " },
      { key: "/" },
    ]) {
      const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...spec });
      westInput.dispatchEvent(ev);
      h.equal(ev.defaultPrevented, false, `${spec.altKey ? "Alt+" : ""}${spec.key} in the stack filter reaches the field`);
      h.assert(h.focused() === westInput, `${spec.key} in the stack filter keeps focus in the field`);
      h.assert(h.qa(".compass-calendar-pop:not([hidden]), .compass-pins-picker:not([hidden]), .compass-trail-panel:not([hidden])").length === 0, `${spec.key} in the stack filter opens no panel`);
    }
    h.equal(h.harness.overlay.ctx.state.current, currentBeforeKeys, "keys in the stack filter never navigate");
    h.equal(h.qa('.compass-stack[data-side="west"] .compass-node').length, 1, "per-side filter narrows west stack to 1 match");
    h.assert(
      h.text('.compass-stack[data-side="west"] .compass-node .compass-node-title') === "Friend Beacon 043",
      "per-side filter shows Friend Beacon 043",
    );
    westInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await h.wait(30);
    h.equal(
      h.text('.compass-stack[data-side="west"] .compass-stack-count'),
      "1 of 300 match",
      "filtered header reads 1 of 300 match",
    );
    // An applied filter that is no longer focused ranks after panels: Esc closes the open panel first.
    h.key("c", { altKey: true });
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-calendar-pop:not([hidden])")), "Alt+C opens the calendar behind an applied filter");
    h.q(".compass-stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
    await h.wait(40);
    h.assert(!h.q(".compass-calendar-pop:not([hidden])"), "Esc closes the calendar first");
    h.equal(
      h.text('.compass-stack[data-side="west"] .compass-stack-count'),
      "1 of 300 match",
      "the applied filter stays while a panel closes",
    );
    h.q(".compass-stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
    await h.wait(40);
    h.equal(
      h.text('.compass-stack[data-side="west"] .compass-stack-count'),
      "12 of 300",
      "with nothing else open Esc clears the applied filter",
    );
    h.q('.compass-stack[data-side="west"] .compass-stack-count').click();
    await h.wait(30);
    h.type(h.q('.compass-stack[data-side="west"] .compass-stack-filter:not([hidden])'), "beacon");
    await h.wait(40);
    h.q('.compass-stack[data-side="west"] .compass-stack-filter')?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    );
    await h.wait(30);
    h.click('.compass-stack[data-side="west"] .compass-stack-count');
    await h.wait(30);
    h.q('.compass-stack[data-side="west"] .compass-stack-filter')?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    await h.wait(40);
    h.equal(
      h.text('.compass-stack[data-side="west"] .compass-stack-count'),
      "12 of 300",
      "Esc clears and closes per-side filter",
    );

    // 4. Resize stack outer edge (drag) and double-click to reset.
    const southResize = h.q('.compass-stack[data-side="south"] .compass-stack-resize');
    h.assert(Boolean(southResize), "south stack has outer-edge resize handle");
    const sr = southResize.getBoundingClientRect();
    const zoom = h.harness.overlay.ctx.state.zoom || 1;
    southResize.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: sr.left + 4, clientY: sr.top + 10,
    }));
    h.q(".compass-root").dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: sr.left + 4 + Math.round(220 * zoom), clientY: sr.top + 10,
    }));
    h.q(".compass-root").dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, button: 0, pointerId: 1, clientX: sr.left + 4 + Math.round(220 * zoom), clientY: sr.top + 10,
    }));
    await h.wait(80);
    const savedSizes = JSON.parse(h.harness.extensionAPI.settings.get("compass-side-sizes") || "{}");
    h.equal(savedSizes?.sides?.south, 5, "dragging south outer edge adds a column and persists compass-side-sizes");
    h.dblclick('.compass-stack[data-side="south"] .compass-stack-resize');
    await h.wait(80);
    const resetSizes = JSON.parse(h.harness.extensionAPI.settings.get("compass-side-sizes") || "{}");
    h.equal(resetSizes?.sides?.south, undefined, "double-clicking resize handle resets side size");

    // 5. Keyboard selection moves through the side and scrolls with ArrowDown & PageDown.
    const firstWestNode = h.q('.compass-stack[data-side="west"] .compass-node');
    firstWestNode.focus();
    await h.wait(30);
    const startWestUid = document.activeElement?.dataset?.uid;
    h.key("PageDown");
    await h.wait(40);
    const afterPageDownUid = document.activeElement?.dataset?.uid;
    h.assert(Boolean(afterPageDownUid && afterPageDownUid !== startWestUid), "PageDown advances selection and scrolls west stack");
    h.key("PageUp");
    await h.wait(40);
    h.equal(document.activeElement?.dataset?.uid, startWestUid, "PageUp returns selection back up");

    // 6. Edge menu: right-click typed edge -> Why is this here?, Unlink, Hide here; left-click still opens Why is this here?
    const chalEdge = h.q('.compass-edge[data-uid="p-busy-chal"]');
    h.assert(Boolean(chalEdge), "Counterpoint edge exists");
    h.contextmenu(chalEdge);
    await h.wait(50);
    const edgeMenuLabels = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(edgeMenuLabels.includes("Why is this here?"), "edge menu has Why is this here?");
    h.assert(edgeMenuLabels.includes("Unlink"), "typed edge menu has Unlink");
    h.assert(edgeMenuLabels.includes("Hide here"), "edge menu has Hide here");

    // Clicking Unlink opens existing edit.js confirmation dialog (cancel to keep Counterpoint).
    const unlinkItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => el.textContent.trim() === "Unlink");
    h.click(unlinkItem);
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-edit-backdrop:not([hidden])")), "edge menu Unlink opens existing edit.js confirm dialog");
    h.click(".compass-edit-cancel");
    await h.wait(40);

    // Left-click edge still opens Why is this here?
    h.click('.compass-edge[data-uid="p-busy-chal"] .compass-edge-hit');
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-details:not([hidden])")), "left-clicking edge opens Why is this here?");
    h.key("Escape");
    await h.wait(40);

    // 7. Hide here from node menu + Views and lenses Hidden here list + Show.
    h.contextmenu('.compass-node[data-uid="p-busy-chal"]');
    await h.wait(50);
    const hideItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => el.textContent.trim() === "Hide here");
    h.assert(Boolean(hideItem), "node menu has Hide here");
    h.click(hideItem);
    await h.wait(80);
    h.equal(h.q('.compass-node[data-uid="p-busy-chal"]') == null, true, "Hide here takes Counterpoint off this center's map");

    // Open Views and lenses -> Hidden here (1) with Show button.
    h.click(".compass-vl-btn");
    await h.wait(60);
    h.assert(
      h.text('.compass-vl-section[data-section="hidden-here"] .compass-vl-heading').includes("Hidden here (1)"),
      "Views and lenses lists Hidden here (1)",
    );
    h.click('.compass-hh-show[data-uid="p-busy-chal"]');
    await h.wait(80);
    h.equal(h.q('.compass-node[data-uid="p-busy-chal"]')?.classList.contains("compass-fade"), false, "Show restores Counterpoint");
    h.equal(h.q('.compass-vl-section[data-section="hidden-here"]')?.hidden, true, "Hidden here section hides when empty");

    // 8. Visibility switches in Views and lenses (Show group) + Plain links side.
    h.assert(Boolean(h.q('.compass-vl-section[data-section="show"]')), "Show section exists in Views and lenses");
    for (const key of ["links", "mentions", "siblings", "crossLinks", "emptyPages", "blocks", "drawings", "boards", "doneTasks"]) {
      h.assert(Boolean(h.q(`.compass-show-chip[data-show="${key}"]`)), `Show switch ${key} exists`);
    }

    // Plain links side -> Friends moves Reference Sheet from south to west!
    h.click('.compass-show-side-btn[data-links-side="friends"]');
    await h.wait(100);
    h.equal(h.harness.extensionAPI.settings.get("compass-links-side"), "friends", "Plain links side switches to friends");
    const busyFeat = h.features("busy");
    h.equal(busyFeat.nodeByUid("p-busy-plain")?.zone, "west", "plain link Reference Sheet moves to west when linksSide=friends");
    h.click('.compass-show-side-btn[data-links-side="children"]');
    await h.wait(100);
    h.equal(busyFeat.nodeByUid("p-busy-plain")?.zone, "south", "plain link Reference Sheet returns to south");

    // Toggle Mentions off -> Field Log disappears from model; toggle back on -> returns.
    h.click('.compass-show-chip[data-show="mentions"]');
    await h.wait(100);
    h.equal(Boolean(h.q('.compass-node[data-uid="p-busy-mentioner"]')), false, "Mentions off hides Field Log in model");
    h.click('.compass-show-chip[data-show="mentions"]');
    await h.wait(100);
    h.equal(Boolean(h.q('.compass-node[data-uid="p-busy-mentioner"]')), true, "Mentions on restores Field Log");

    // Toggle Siblings off -> Atlas Sibling disappears; toggle back on -> returns.
    h.click('.compass-show-chip[data-show="siblings"]');
    await h.wait(100);
    h.equal(Boolean(h.q('.compass-node[data-uid="p-busy-sib"]')), false, "Siblings off hides Atlas Sibling");
    h.click('.compass-show-chip[data-show="siblings"]');
    await h.wait(100);
    h.equal(Boolean(h.q('.compass-node[data-uid="p-busy-sib"]')), true, "Siblings on restores Atlas Sibling");

    // Toggle Empty pages off -> Blank Scratchpad disappears from model; back on -> returns.
    h.click('.compass-show-chip[data-show="emptyPages"]');
    await h.wait(100);
    h.equal(busyFeat.nodeByUid("p-busy-empty"), null, "Empty pages off removes Blank Scratchpad in model");
    h.click('.compass-show-chip[data-show="emptyPages"]');
    await h.wait(100);
    h.assert(Boolean(busyFeat.nodeByUid("p-busy-empty")), "Empty pages on restores Blank Scratchpad");

    // Toggle Done tasks on -> archived task appears; back off -> disappears.
    h.equal(busyFeat.nodeByUid("b-bm-todo"), null, "Done task hidden by default");
    h.click('.compass-show-chip[data-show="doneTasks"]');
    await h.wait(100);
    h.assert(Boolean(busyFeat.nodeByUid("b-bm-todo")), "Done tasks on shows archived task");
    h.click('.compass-show-chip[data-show="doneTasks"]');
    await h.wait(100);

    // Close Views and lenses panel for clean edge color + hover tests.
    h.click(".compass-vl-close");
    await h.wait(40);

    // 9. Word color on edges (line AND label) and relationship Style lens winning over word color!
    await h.setting("words", JSON.stringify({
      version: 1,
      words: { challenger: { label: "", description: "", color: "purple", relation: true } },
    }));
    const chalEdgeWord = h.q('.compass-edge[data-uid="p-busy-chal"]');
    h.equal(chalEdgeWord?.dataset.wordHue, "purple", "Challenger edge carries data-word-hue=purple");
    const wordStroke = window.getComputedStyle(chalEdgeWord.querySelector(".compass-edge-line")).stroke;
    const wordFill = window.getComputedStyle(chalEdgeWord.querySelector(".compass-edge-label")).fill;
    h.equal(wordFill, wordStroke, "edge label takes the same word hue color as edge line");

    // Enable a relationship-scoped Style lens coloring Challengers red -> lens wins over word color!
    await h.setting("lenses", [{
      id: "chal-red",
      name: "Challengers red",
      enabled: true,
      scope: "relationship",
      effect: "style",
      match: { all: [{ field: "role", op: "is", value: "challenger" }] },
      style: { fill: "", border: "red", text: "" },
    }]);
    const chalEdgeLens = h.q('.compass-edge[data-uid="p-busy-chal"]');
    h.equal(chalEdgeLens?.classList.contains("compass-edge-lensed"), true, "relationship Style lens marks edge compass-edge-lensed");
    const lensStroke = window.getComputedStyle(chalEdgeLens.querySelector(".compass-edge-line")).stroke;
    const lensFill = window.getComputedStyle(chalEdgeLens.querySelector(".compass-edge-label")).fill;
    h.assert(lensStroke !== wordStroke, "relationship Style lens overrides word color on edge line");
    h.equal(lensFill, lensStroke, "relationship Style lens colors edge label to match edge line");

    // 10. Counts on hover (400 ms delay, cancelled when moving quickly across 10 nodes -> at most 1 fetch, zero layout shift).
    busyFeat.clearCountsCache();
    h.harness.host.roamApi.resetCounts();
    const tenNodes = h.qa('.compass-stack[data-side="west"] .compass-node').slice(0, 10);
    h.assert(tenNodes.length >= 10, "at least 10 rendered west stack nodes to sweep across");
    for (const nodeEl of tenNodes) {
      nodeEl.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: 10, clientY: 10 }));
      await h.wait(20);
      nodeEl.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: h.q(".compass-stage") }));
    }
    await h.wait(450);
    const sweepPulls = h.harness.host.roamApi.counts.pull;
    h.assert(sweepPulls <= 1, `sweeping across 10 nodes quickly makes at most 1 fetch (got ${sweepPulls})`);

    // Hover Counterpoint for 450 ms -> fetches once, shows counts outside card box with zero layout shift.
    const chalNode = h.q('.compass-node[data-uid="p-busy-chal"]');
    const rectBefore = chalNode.getBoundingClientRect();
    h.harness.host.roamApi.resetCounts();
    chalNode.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: rectBefore.left + 10, clientY: rectBefore.top + 10 }));
    await h.wait(450);
    h.equal(h.harness.host.roamApi.counts.pull, 1, "hovering one neighbor makes exactly 1 pull call");
    h.equal(h.harness.host.roamApi.counts.q, 0, "hovering one neighbor makes 0 queries");
    const countsWrap = chalNode.querySelector(".compass-node-counts");
    h.assert(Boolean(countsWrap), "neighbor counts render on hovered card");
    h.assert(Boolean(countsWrap?.querySelector('.compass-nc-north')), "Counterpoint shows north count");
    h.assert(Boolean(countsWrap?.querySelector('.compass-nc-south')), "Counterpoint shows south count");
    h.equal(Boolean(countsWrap?.querySelector('.compass-nc-west')), false, "zero side shows nothing");
    const rectAfter = chalNode.getBoundingClientRect();
    h.equal(Math.round(rectAfter.width), Math.round(rectBefore.width), "no horizontal layout shift from counts");
    h.equal(Math.round(rectAfter.height), Math.round(rectBefore.height), "no vertical layout shift from counts");
    chalNode.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, relatedTarget: h.q(".compass-stage") }));
    await h.wait(40);

    // 11. Honest hub total line check via patched pull returning 1,000 backlinks.
    const rawPull = h.harness.host.roamApi.data.pull;
    const rawQ = h.harness.host.roamApi.data.q;
    let hubQueryCalls = 0;
    h.harness.host.roamApi.data.pull = (pattern, eid) => {
      const res = rawPull(pattern, eid);
      if (res && pattern.includes(":block/_refs") && String(eid).includes(hubUid)) {
        res[":block/_refs"] = Array.from({ length: BACKLINK_PULL_CAP }, (_, i) => ({
          ":block/uid": `hub-ref-${i}`,
          ":block/string": "Note on [[Busy Hub]]",
          ":block/page": { ":block/uid": "p-busy-mentioner", ":node/title": "Field Log" },
        }));
      }
      return res;
    };
    h.harness.host.roamApi.data.q = (query, ...args) => {
      if (query === BACKLINK_COUNT_QUERY) {
        hubQueryCalls += 1;
        return 34772;
      }
      return rawQ(query, ...args);
    };
    try {
      await h.open(hubUid);
      await h.wait(100);
      h.equal(hubQueryCalls, 1, "hub backlink count query runs once at exactly 1,000 backlinks");
      h.equal(
        h.text(".compass-hub-total"),
        "Showing 1,000 of 34,772 links to this page",
        "quiet line under center card shows honest hub total",
      );
      h.assert(h.qa(".compass-zone-count").some((el) => el.textContent.endsWith(" loaded") && el.title === "Showing 1,000 of 34,772 links to this page"),
        "a side that holds backlinks reads 'loaded' with the hub line as its title: " + h.qa(".compass-zone-count").map((el) => el.textContent).join("|"));
      // Select Counterpoint so counts show cleanly on focus without dimming the whole canvas.
      const chalFinal = h.q('.compass-node[data-uid="p-busy-chal"]');
      chalFinal.focus();
      await h.wait(450);
      h.assert(Boolean(chalFinal.querySelector(".compass-node-counts")), "selecting a neighbor renders its neighbor counts after a reload cleared the cache");
    } finally {
      h.harness.host.roamApi.data.pull = rawPull;
      h.harness.host.roamApi.data.q = rawQ;
    }

    // 12. A wheel or key inside the peek card never reaches the crowded stack.
    await h.open(hubUid);
    await h.wait(100);
    const peekSource = h.q('.compass-node[data-uid="p-busy-chal"]');
    peekSource.focus();
    h.click(peekSource.querySelector(".compass-node-peek"));
    await h.wait(20);
    h.assert(Boolean(h.q(".compass-peek:not([hidden])")), "peek card opens beside the busy map");
    const busyFeature = h.harness.overlay.ctx.features.get("busy");
    const peekBody = h.q(".compass-peek-body");
    const stackRect = h.rect('.compass-stack[data-side="south"]');
    const wheelEvent = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: 600,
      clientX: stackRect.left + stackRect.width / 2,
      clientY: stackRect.top + stackRect.height / 2,
    });
    Object.defineProperty(wheelEvent, "target", { value: peekBody });
    h.equal(busyFeature.onWheel(wheelEvent), false, "busy onWheel ignores a wheel whose target is inside the peek card");
    const peekKey = new KeyboardEvent("keydown", { key: "PageDown", bubbles: true, cancelable: true });
    Object.defineProperty(peekKey, "target", { value: peekBody });
    h.equal(h.harness.overlay.ctx.features.any("onKey", peekKey), false, "no feature onKey runs for a key inside the peek card");
  },
};

export const SCENARIOS = {
  async trail(h) {
    await h.open("p-alpha");
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "initial center is Project Alpha");

    const taskOne = h.qa('.compass-node[data-zone="south"]').find((el) => el.textContent.includes("Task One"));
    h.assert(Boolean(taskOne), "Task One node exists on Project Alpha");
    h.click(taskOne);
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Task One", "Task One becomes center");

    h.click(".compass-back");
    await h.wait(250);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "Back returns to Project Alpha");

    const taskTwo = h.qa('.compass-node[data-zone="south"]').find((el) => el.textContent.includes("Task Two"));
    h.assert(Boolean(taskTwo), "Task Two node exists on Project Alpha");
    h.click(taskTwo);
    await h.wait(450);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Task Two", "Task Two becomes center");

    h.click(".compass-trail-btn");
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-trail-panel:not([hidden])")), "Footprints panel opens");
    h.equal(h.q(".compass-trail-btn")?.getAttribute("aria-pressed"), "true", "Footprints button aria-pressed is true");
    h.equal(h.q(".compass-trail-btn")?.getAttribute("aria-expanded"), "true", "Footprints button aria-expanded is true");
    h.equal(h.text(".compass-trail-count"), "4 visits", "panel header shows 4 visits");

    const rows4 = h.qa(".compass-trail-panel:not([hidden]) .compass-trail-row");
    const titles4 = rows4.map((row) => h.text(row.querySelector(".compass-trail-title")));
    h.equal(
      JSON.stringify(titles4),
      JSON.stringify(["Task Two", "Project Alpha", "Task One", "Project Alpha"]),
      "four rows in order Task Two, Project Alpha, Task One, Project Alpha",
    );
    h.assert(rows4[0].classList.contains("compass-trail-row-current"), "newest row is marked as current center");
    h.equal(h.focused(), rows4[0], "opening focuses newest row");

    h.click(rows4[rows4.length - 1]);
    await h.wait(250);
    h.assert(Boolean(h.q(".compass-trail-panel[hidden]")), "choosing a row closes the panel");
    h.equal(h.text(".compass-node-center .compass-node-title"), "Project Alpha", "choosing last row focuses Project Alpha");

    h.click(".compass-trail-btn");
    await h.wait(60);
    const rows5 = h.qa(".compass-trail-panel:not([hidden]) .compass-trail-row");
    const titles5 = rows5.map((row) => h.text(row.querySelector(".compass-trail-title")));
    h.equal(titles5.length, 5, "list now has five rows");
    h.equal(
      JSON.stringify(titles5),
      JSON.stringify(["Project Alpha", "Task Two", "Project Alpha", "Task One", "Project Alpha"]),
      "choosing a row appends a new visit without erasing history",
    );

    h.click(".compass-trail-start");
    await h.wait(60);
    const rows1 = h.qa(".compass-trail-panel:not([hidden]) .compass-trail-row");
    h.equal(rows1.length, 1, "Start here keeps one row");
    h.equal(h.text(rows1[0].querySelector(".compass-trail-title")), "Project Alpha", "kept row is current center");
    h.equal(h.text(".compass-trail-count"), "1 visit", "header updates to 1 visit");
  },

  "trail-copy": async (h) => {
    await h.open("p-alpha");
    await h.open("b-alpha-budget");
    await h.open("p-task-1");

    const markdown = h.harness.overlay.features.get("trail").markdown();
    h.equal(
      markdown,
      "- [[Task One]]\n- ((b-alpha-budget))\n- [[Project Alpha]]",
      "markdown formats pages as [[Title]] and blocks as ((uid)) newest first",
    );

    h.click(".compass-trail-btn");
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-trail-panel:not([hidden])")), "Footprints panel open for screenshot");
    h.equal(h.count(".compass-trail-panel:not([hidden]) .compass-trail-row"), 3, "three rows in open Footprints panel");
  },

  "trail-keys": async (h) => {
    const tempUid = h.harness.graph.addPage("Ephemeral Page", { uid: "p-ephemeral" });
    await h.open(tempUid);
    await h.open("p-alpha");
    await h.open("p-task-1");

    // Remove Ephemeral Page from the graph so it no longer exists when Footprints renders.
    h.harness.graph.pages = h.harness.graph.pages.filter((page) => page.uid !== tempUid);

    h.key("h", { altKey: true });
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-trail-panel:not([hidden])")), "Alt+H opens Footprints");

    const rows = h.qa(".compass-trail-panel:not([hidden]) .compass-trail-row");
    h.equal(rows.length, 3, "three rows rendered");
    h.equal(rows[2].disabled, true, "deleted page row is disabled");
    h.assert(rows[2].classList.contains("compass-trail-row-missing"), "deleted page row is marked missing");

    h.key("ArrowDown");
    h.equal(h.focused(), rows[1], "ArrowDown moves to second row");
    h.key("End");
    h.equal(h.focused(), rows[1], "End stops on last enabled row");
    h.key("Home");
    h.equal(h.focused(), rows[0], "Home returns to newest row");

    h.key("Escape");
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-trail-panel[hidden]")), "Escape closes Footprints panel");
    h.assert(h.harness.overlay.isOpen(), "Escape did not close Compass while Footprints was open");
    h.equal(h.focused(), h.q(".compass-trail-btn"), "Escape returns focus to Footprints button");
  },

  "trail-strip": async (h) => {
    await h.open("p-alpha");
    await h.open("p-task-1");
    await h.open("p-task-2");
    await h.open("p-alpha");

    const strip = h.q(".compass-trail-strip:not([hidden])");
    h.assert(Boolean(strip), "trail strip is visible along the bottom edge");
    const stripItems = h.qa(".compass-trail-strip-item");
    h.equal(
      JSON.stringify(stripItems.map((el) => h.text(el.querySelector(".compass-trail-strip-title")))),
      JSON.stringify(["Project Alpha", "Task Two", "Task One"]),
      "trail strip is newest-first and de-duplicated after revisiting Project Alpha",
    );
    h.assert(stripItems[0].classList.contains("compass-trail-strip-current"), "current center is marked in trail strip");
    h.equal(stripItems[0].getAttribute("aria-current"), "page", "current center has aria-current=page");

    // Stage shrinks above strip; corner cluster and south controls do not collide with strip.
    const stageRect = h.rect(".compass-stage");
    const stripRect = h.rect(strip);
    h.assert(stageRect.bottom <= stripRect.top + 1, "stage ends above the trail strip");
    const corner = h.q(".compass-corner");
    if (corner) h.assert(!h.overlaps(corner, strip), "corner cluster does not collide with trail strip");
    const southAdd = h.q(".compass-zone-add-south");
    if (southAdd) h.assert(!h.overlaps(southAdd, strip), "south + button does not collide with trail strip");

    // Check Wander strip does not collide with trail strip.
    const wanderFeat = h.features("wander");
    if (typeof wanderFeat?.start === "function") {
      wanderFeat.start();
      await h.wait(80);
      const wanderStrip = h.q(".compass-wander-strip:not([hidden])");
      if (wanderStrip) h.assert(!h.overlaps(wanderStrip, strip), "Wander strip does not collide with trail strip");
      wanderFeat.stop();
      await h.wait(60);
    }

    // Drag a trail strip item onto the north side -> opens Add popover with side=north and item as target.
    const taskOneStrip = h.q('.compass-trail-strip-item[data-uid="p-task-1"]');
    h.equal(taskOneStrip?.dataset?.draggable, "true", "strip item is draggable when add feature is present");
    const writesBeforeDrag = h.calls("writeAttribute").length + h.calls("createPage").length;
    const fromRect = h.rect(taskOneStrip);
    const northX = stageRect.left + stageRect.width / 2;
    const northY = stageRect.top + 40;
    taskOneStrip.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, button: 0, buttons: 1,
      clientX: fromRect.left + fromRect.width / 2, clientY: fromRect.top + fromRect.height / 2,
    }));
    document.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, cancelable: true, buttons: 1, clientX: northX, clientY: northY,
    }));
    document.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: northX, clientY: northY,
    }));
    await h.wait(100);
    h.assert(Boolean(h.q(".compass-add-pop:not([hidden])")), "dropping trail item on north side opens Add popover");
    h.assert(h.text(".compass-add-sentence").includes("Task One"), "Add popover targets dropped trail item");
    h.assert(h.text(".compass-add-sentence").includes("Project Alpha"), "Add popover owner is the center on a side drop");
    h.assert(h.text(".compass-add-pop").includes("Parents") || h.text(".compass-add-pop").includes("parent"), "Add popover has the dropped side filled in");
    h.equal(h.calls("writeAttribute").length + h.calls("createPage").length, writesBeforeDrag, "the drop writes nothing before the popover is confirmed");
    h.key("Escape");
    await h.wait(60);

    // Drag a trail strip item onto a neighbor node -> opens Add popover with that node as owner.
    const taskTwoStrip = h.q('.compass-trail-strip-item[data-uid="p-task-2"]');
    const betaNode = h.qa(".compass-node[data-uid]").find((el) => h.text(el.querySelector(".compass-node-title")) === "Project Beta");
    h.assert(Boolean(betaNode), "Project Beta node exists as drop target");
    const t2Rect = h.rect(taskTwoStrip);
    const betaRect = h.rect(betaNode);
    taskTwoStrip.dispatchEvent(new PointerEvent("pointerdown", {
      bubbles: true, cancelable: true, button: 0, buttons: 1,
      clientX: t2Rect.left + t2Rect.width / 2, clientY: t2Rect.top + t2Rect.height / 2,
    }));
    document.dispatchEvent(new PointerEvent("pointermove", {
      bubbles: true, cancelable: true, buttons: 1,
      clientX: betaRect.left + betaRect.width / 2, clientY: betaRect.top + betaRect.height / 2,
    }));
    document.dispatchEvent(new PointerEvent("pointerup", {
      bubbles: true, cancelable: true, button: 0, buttons: 0,
      clientX: betaRect.left + betaRect.width / 2, clientY: betaRect.top + betaRect.height / 2,
    }));
    await h.wait(100);
    h.assert(Boolean(h.q(".compass-add-pop:not([hidden])")), "dropping trail item on a node opens Add popover");
    h.assert(
      h.text(".compass-add-sentence").includes("Project Beta") && h.text(".compass-add-sentence").includes("Task Two"),
      "dropping on Project Beta uses it as owner and Task Two as target",
    );
    h.equal(h.calls("writeAttribute").length + h.calls("createPage").length, writesBeforeDrag, "dropping on a node writes nothing before the popover is confirmed");
    h.key("Escape");
    await h.wait(60);

    // Without write access the strip offers no drag and a drop opens nothing.
    const liveHost = h.harness.host;
    const realCan = liveHost.can;
    liveHost.can = Object.freeze({ ...realCan, write: false });
    try {
      h.features("trail").onSettings();
      await h.wait(40);
      const readOnlyItem = h.q('.compass-trail-strip-item[data-uid="p-task-1"]');
      h.equal(readOnlyItem?.dataset?.draggable, "false", "strip items are not draggable when host.can.write is false");
      const roRect = h.rect(readOnlyItem);
      readOnlyItem.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, cancelable: true, button: 0, buttons: 1,
        clientX: roRect.left + roRect.width / 2, clientY: roRect.top + roRect.height / 2,
      }));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, cancelable: true, buttons: 1, clientX: northX, clientY: northY }));
      document.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, buttons: 0, clientX: northX, clientY: northY }));
      await h.wait(60);
      h.assert(!h.q(".compass-add-pop:not([hidden])"), "a drag without write access opens no Add popover");
    } finally {
      liveHost.can = realCan;
      h.features("trail").onSettings();
      await h.wait(40);
    }

    // When add feature is absent, items are not draggable.
    const featuresReg = h.harness.overlay.features;
    const origGet = featuresReg.get.bind(featuresReg);
    featuresReg.get = (name) => (name === "add" ? null : origGet(name));
    try {
      h.features("trail").onSettings();
      await h.wait(40);
      const nonDragItem = h.q('.compass-trail-strip-item[data-uid="p-task-1"]');
      h.equal(nonDragItem?.dataset?.draggable, "false", "strip items are not draggable when add is absent");
    } finally {
      featuresReg.get = origGet;
      h.features("trail").onSettings();
      await h.wait(40);
    }

    // Overflow +N opens Footprints.
    for (let i = 1; i <= 10; i += 1) {
      const uid = h.harness.graph.addPage(`Long Trail Page Number ${i}`, { uid: `p-trail-extra-${i}` });
      await h.open(uid);
    }
    await h.open("p-alpha");
    const moreBtn = h.q(".compass-trail-strip-more:not([hidden])");
    h.assert(Boolean(moreBtn) && /^\+\d+$/.test(h.text(moreBtn)), "overflow shows quiet +N button");
    h.click(moreBtn);
    await h.wait(80);
    h.assert(Boolean(h.q(".compass-trail-panel:not([hidden])")), "clicking +N opens Footprints");
    h.key("Escape");
    await h.wait(50);

    // Turning compass-trail-strip off hides strip and expands stage height.
    const heightWithStrip = h.rect(".compass-stage").height;
    await h.setting("trailStrip", false);
    h.assert(Boolean(h.q(".compass-trail-strip[hidden]")), "setting compass-trail-strip false hides strip");
    const heightWithoutStrip = h.rect(".compass-stage").height;
    h.assert(heightWithoutStrip > heightWithStrip + 15, "stage height grows when trail strip is hidden");

    // Restore trail strip for screenshot.
    await h.setting("trailStrip", true);
    h.assert(Boolean(h.q(".compass-trail-strip:not([hidden])")), "trail strip returns when setting is enabled");
  },
};

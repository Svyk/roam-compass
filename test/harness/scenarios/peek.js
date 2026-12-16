export const SCENARIOS = {
  async peek(h) {
    // Capture clipboard writes cleanly in headless Chrome.
    const copiedTexts = [];
    const origClipboard = navigator.clipboard;
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          async writeText(text) {
            copiedTexts.push(String(text));
          },
        },
      });
    } catch {
      // Fall back to execCommand if clipboard property is non-configurable.
    }

    const nav = async (uid) => {
      h.harness.overlay.focusUid(uid);
      h.harness.overlay.hideResults();
      await h.wait(20);
    };

    const counts = h.harness.host.roamApi.counts;
    const totalMounts = () => counts.renderPage + counts.renderBlock;
    const assertInsideOverlay = (label) => {
      const rootRect = h.rect(".compass-root");
      const cardRect = h.rect(".compass-peek");
      h.assert(cardRect.left >= rootRect.left + 11, `${label}: left stays inside overlay`);
      h.assert(cardRect.top >= rootRect.top + 11, `${label}: top stays inside overlay`);
      h.assert(cardRect.right <= rootRect.right - 11, `${label}: right stays inside overlay`);
      h.assert(cardRect.bottom <= rootRect.bottom - 11, `${label}: bottom stays inside overlay`);
      h.assert(cardRect.width <= rootRect.width - 23, `${label}: width <= overlay - 24`);
      h.assert(cardRect.height <= rootRect.height - 23, `${label}: height <= overlay - 24`);
    };

    const drag = (selector, dx, dy) => {
      const target = h.q(selector);
      const r = target.getBoundingClientRect();
      const sx = r.left + r.width / 2;
      const sy = r.top + r.height / 2;
      target.dispatchEvent(new PointerEvent("pointerdown", {
        bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: sx, clientY: sy,
      }));
      window.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, isPrimary: true, clientX: sx + dx, clientY: sy + dy,
      }));
      window.dispatchEvent(new PointerEvent("pointerup", {
        bubbles: true, cancelable: true, button: 0, buttons: 0, pointerId: 1, isPrimary: true, clientX: sx + dx, clientY: sy + dy,
      }));
    };

    await h.open("p-alpha");

    // 1. Open from a neighbor node via hover/focus Peek button.
    const taskOne = h.q('.compass-node[data-uid="p-task-1"]');
    h.assert(Boolean(taskOne), "Task One neighbor is rendered");
    taskOne.focus();
    const nodePeekBtn = taskOne.querySelector(".compass-node-peek");
    h.assert(Boolean(nodePeekBtn), "focused node shows Peek button");
    h.equal(nodePeekBtn.getAttribute("aria-label"), "Peek", "node Peek button has aria-label Peek");
    h.assert(Boolean(nodePeekBtn.querySelector(".bp3-icon-document-open")), "node Peek button uses bp3-icon-document-open");

    h.click(nodePeekBtn);
    await h.wait(0);
    h.assert(Boolean(h.q(".compass-peek.compass-panel:not([hidden])")), "Peek card opens with compass-panel class");
    h.equal(h.text(".compass-peek-title"), "Task One", "Peek header shows page title as plain text");
    h.assert(Boolean(h.q(".compass-peek-icon-host .bp3-icon")), "Peek header shows type icon");
    h.assert(Boolean(h.q('.compass-peek-pin[aria-label="Keep open"]')), "Peek header has Keep open toggle");
    h.assert(Boolean(h.q('.compass-peek-center[aria-label="Center this"]')), "Peek header has Center this button");
    h.assert(Boolean(h.q('.compass-peek-sidebar[aria-label="Open in sidebar"]')), "Peek header has Open in sidebar button");
    h.assert(Boolean(h.q('.compass-peek-close[aria-label="Close"]')), "Peek header has Close button");
    h.assert(!h.overlaps(".compass-peek", taskOne), "Peek card does not overlap the node it was opened from");
    assertInsideOverlay("initial open from node");
    h.equal(totalMounts(), 1, "first open mounted 1 editor");
    h.equal(counts.unmountNode, 0, "no unmounts yet");

    // 2. Replace content by clicking the center card's Peek button.
    const centerPeekBtn = h.q(".compass-center-peek");
    h.assert(Boolean(centerPeekBtn && !centerPeekBtn.hidden), "center card Peek button is visible");
    h.click(centerPeekBtn);
    await h.wait(0);
    h.equal(h.text(".compass-peek-title"), "Project Alpha", "second open replaces card content with Project Alpha");
    h.equal(totalMounts(), 2, "replace mounted a 2nd editor");
    h.equal(counts.unmountNode, 1, "replace unmounted the previous editor");

    // Close via header Close button -> returns focus to overlay.
    h.click(".compass-peek-close");
    await h.wait(0);
    h.assert(!h.features("peek").isOpen(), "Close button closes the peek card");
    h.equal(counts.unmountNode, 2, "closing unmounts the card");
    h.assert(Boolean(h.q(".compass-root")?.contains(h.focused())), "closing returns focus to the overlay");

    // 3. Open fresh from center -> opens beside center without overlapping it.
    h.click(".compass-center-peek");
    await h.wait(0);
    h.equal(h.text(".compass-peek-title"), "Project Alpha", "center Peek button opens Project Alpha");
    h.assert(!h.overlaps(".compass-peek", ".compass-node-center"), "Peek opened from center does not overlap center card");
    assertInsideOverlay("open from center");

    // Close via Escape while focus is on the card itself (not editor).
    h.q(".compass-peek").focus();
    h.key("Escape");
    await h.wait(0);
    h.assert(!h.features("peek").isOpen(), "Escape on card closes the peek card");
    h.assert(!h.q(".compass-root").hidden, "Escape never closes Compass while closing peek");

    // 4. Open by Space on selected node, while Space still extends an active type-to-select phrase.
    h.q(".compass-stage").focus();
    for (const ch of "task o") h.key(ch);
    h.assert(!h.features("peek").isOpen(), "Space inside a type-to-select phrase extends phrase instead of opening peek");
    h.assert(h.text(".compass-select-pill").includes("task o"), "phrase pill kept Space");
    h.key("Escape");
    h.key(" ");
    await h.wait(0);
    h.assert(h.features("peek").isOpen(), "Space on selected node with no phrase opens peek card");
    h.equal(h.text(".compass-peek-title"), "Task One", "Space opened peek on Task One");

    // 5. Drag to every overlay edge -> stays inside overlay.
    drag(".compass-peek-head", -2000, -2000);
    assertInsideOverlay("drag top-left");
    drag(".compass-peek-head", 3000, -2000);
    assertInsideOverlay("drag top-right");
    drag(".compass-peek-head", 3000, 3000);
    assertInsideOverlay("drag bottom-right");
    drag(".compass-peek-head", -3000, 3000);
    assertInsideOverlay("drag bottom-left");

    // 6. Resize past edge and below minimum -> stays clamped.
    drag(".compass-peek-head", -2000, -2000);
    drag(".compass-peek-resize", 2500, 2500);
    assertInsideOverlay("resize past bottom-right");

    drag(".compass-peek-resize", -2500, -2500);
    const minRect = h.rect(".compass-peek");
    h.equal(Math.round(minRect.width), 280, "resize clamps width to minimum 280");
    h.equal(Math.round(minRect.height), 200, "resize clamps height to minimum 200");

    // Set a distinct session size/pos and verify session memory + resize clamp on sidebar shrink.
    drag(".compass-peek-head", 80, 60);
    drag(".compass-peek-resize", 100, 120);
    const remembered = h.rect(".compass-peek");
    h.click(".compass-peek-close");
    await h.wait(0);
    await h.features("peek").open({ uid: "p-task-1", kind: "page", title: "Task One" });
    const reopened = h.rect(".compass-peek");
    h.equal(Math.round(reopened.width), Math.round(remembered.width), "session remembers width");
    h.equal(Math.round(reopened.height), Math.round(remembered.height), "session remembers height");
    h.equal(Math.round(reopened.left), Math.round(remembered.left), "session remembers x position");
    h.equal(Math.round(reopened.top), Math.round(remembered.top), "session remembers y position");

    // Shrink overlay by widening #right-sidebar -> card clamps inside shrunk overlay.
    drag(".compass-peek-head", 2000, 2000);
    const sidebar = document.getElementById("right-sidebar");
    sidebar.style.width = "420px";
    window.dispatchEvent(new Event("resize"));
    await h.wait(20);
    assertInsideOverlay("after overlay shrinks");
    sidebar.style.width = "0";
    window.dispatchEvent(new Event("resize"));
    await h.wait(20);

    // 7. Wheel and pointer inside peek do not zoom or pan the map.
    const zoomBefore = h.harness.overlay.ctx.state.zoom;
    const panXBefore = h.harness.overlay.ctx.state.panX;
    const panYBefore = h.harness.overlay.ctx.state.panY;
    h.wheel(".compass-peek-body", { deltaY: -240 });
    drag(".compass-peek-body", 90, 70);
    h.equal(h.harness.overlay.ctx.state.zoom, zoomBefore, "wheel inside peek does not zoom map");
    h.equal(h.harness.overlay.ctx.state.panX, panXBefore, "pointer drag inside peek does not pan map X");
    h.equal(h.harness.overlay.ctx.state.panY, panYBefore, "pointer drag inside peek does not pan map Y");

    // 8. Keep open across center changes.
    await nav("p-task-1");
    h.assert(!h.features("peek").isOpen(), "changing center closes peek when Keep open is off");
    await nav("p-alpha");
    await h.features("peek").open({ uid: "p-task-1", kind: "page", title: "Task One" });
    h.click(".compass-peek-pin");
    h.equal(h.q(".compass-peek-pin").getAttribute("aria-pressed"), "true", "Keep open toggle activates");
    await nav("p-beta");
    h.assert(h.features("peek").isOpen(), "Keep open keeps peek card open across center change");
    h.equal(h.text(".compass-peek-title"), "Task One", "pinned peek keeps its content across navigation");
    h.click(".compass-peek-pin");
    h.equal(h.q(".compass-peek-pin").getAttribute("aria-pressed"), "false", "Keep open toggle deactivates");
    await nav("p-alpha");
    h.assert(!h.features("peek").isOpen(), "unpinned peek closes on next center change");

    // 9. Why is this here? Open block routes to peek when open, sidebar when closed.
    const sidebarCountBefore = h.calls("openInSidebar").length;
    const renderBlockBefore = counts.renderBlock;
    await h.features("peek").open({ uid: "p-task-1", kind: "page", title: "Task One" });
    h.click('.compass-edge[data-uid="p-beta"]');
    const openBlkInCard = h.qa(".compass-details:not([hidden]) .compass-details-open")
      .find((b) => b.textContent.trim() === "Open block");
    h.assert(Boolean(openBlkInCard), "Why is this here? shows Open block while peek is open");
    h.click(openBlkInCard);
    await h.wait(0);
    h.equal(counts.renderBlock, renderBlockBefore + 1, "Open block mounts zoomed block in peek card when card is open");
    h.equal(h.calls("openInSidebar").length, sidebarCountBefore, "Open block does not open sidebar when card is open");
    h.equal(h.q(".compass-fake-editor")?.dataset?.zoomPath, "true", "mountBlock passes zoom-path?: true");

    h.click(".compass-peek-close");
    await h.wait(0);
    h.click('.compass-edge[data-uid="p-beta"]');
    const openBlkSidebar = h.qa(".compass-details:not([hidden]) .compass-details-open")
      .find((b) => b.textContent.trim() === "Open block");
    h.click(openBlkSidebar);
    await h.wait(0);
    h.equal(h.calls("openInSidebar").length, sidebarCountBefore + 1, "Open block opens sidebar when peek card is closed");
    h.equal(counts.renderBlock, renderBlockBefore + 1, "Open block does not mount peek when card is closed");
    h.key("Escape");

    // 10. Editing inside the card refreshes the map after 600 ms.
    await h.features("peek").open({ uid: "p-alpha", kind: "page", title: "Project Alpha" });
    const alphaTextarea = h.q(".compass-peek-body .compass-fake-textarea");
    h.assert(Boolean(alphaTextarea), "fake textarea is present inside peek card");
    const origAlphaBlock0 = alphaTextarea.value;
    alphaTextarea.value = `${origAlphaBlock0} [[Peek Added Note]]`;
    alphaTextarea.dispatchEvent(new Event("input", { bubbles: true }));
    await h.wait(650);
    h.assert(
      h.qa(".compass-node .compass-node-title").some((el) => el.textContent.trim() === "Peek Added Note"),
      "editing inside peek card refreshes the map after 600 ms",
    );
    h.harness.graph.setBlock("b-alpha-parent", origAlphaBlock0);
    h.click(".compass-peek-close");
    await h.wait(0);

    // 11. Keyboard ownership matrix on real fake editors (<textarea> and contenteditable).
    await nav("p-task-1");
    await nav("p-alpha");
    h.q('.compass-node[data-uid="p-task-1"]').focus();
    await h.features("peek").open({ uid: "p-task-2", kind: "page", title: "Task Two" });

    const keyMatrix = [
      { key: "t" },
      { key: "ArrowLeft" },
      { key: "ArrowDown" },
      { key: "Enter" },
      { key: "Backspace" },
      { key: "Tab" },
      { key: " " },
      { key: "/" },
      { key: "?" },
      { key: "." },
      { key: "0" },
      { key: "/", code: "Slash", altKey: true },
      { key: "?", code: "Slash", altKey: true, shiftKey: true },
      { key: ".", code: "Period", altKey: true },
      { key: "0", code: "Digit0", altKey: true },
      { key: "ArrowUp", ctrlKey: true },
      { key: "f", ctrlKey: true },
      // Keys the other units added: calendar, pins, Footprints, pin, node menu, history, stack paging (G), main window, Mind Map fold (H), context menu.
      { key: "c", code: "KeyC", altKey: true },
      { key: "b", code: "KeyB", altKey: true },
      { key: "h", code: "KeyH", altKey: true },
      { key: "p", code: "KeyP", altKey: true },
      { key: "m", code: "KeyM", altKey: true },
      { key: "ArrowLeft", altKey: true },
      { key: "ArrowRight", altKey: true },
      { key: "PageDown" },
      { key: "PageUp" },
      { key: "Enter", ctrlKey: true },
      { key: "Enter", altKey: true },
      { key: "Enter", shiftKey: true },
      { key: "ContextMenu" },
      { key: "F10", shiftKey: true },
      { key: "ArrowLeft", ctrlKey: true },
      { key: "ArrowRight", ctrlKey: true },
    ];
    // Everything the other units open from the keyboard must stay shut while the card owns the keys.
    const ownedSurfaces = [
      [".compass-calendar-pop", "Calendar"],
      [".compass-pins-picker", "Pins"],
      [".compass-trail-panel", "Footprints"],
      [".compass-layout-panel", "Layout popover"],
      [".compass-words-panel", "Relation words and Types"],
      [".compass-export-backdrop", "Export panel"],
      [".compass-vl-panel", "Views and lenses"],
      [".compass-facets-backdrop", "Facets form"],
      [".compass-menu", "Node menu"],
      [".compass-stack-filter", "Stack filter"],
    ];
    const sidebarCallsBefore = h.calls("openInSidebar").length;

    const editors = [
      ["textarea", h.q(".compass-peek-body .compass-fake-textarea")],
      ["contenteditable", h.q('.compass-peek-body [contenteditable="true"]')],
    ];

    for (const [label, editor] of editors) {
      h.assert(Boolean(editor), `${label} editor mounted in peek card`);
      editor.focus();
      const centerBefore = h.harness.overlay.ctx.state.current;
      const trailBefore = h.features("trail").entries().length;
      const backBefore = h.harness.overlay.ctx.state.back.length;

      for (const spec of keyMatrix) {
        const ev = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, ...spec });
        editor.dispatchEvent(ev);
        h.equal(ev.defaultPrevented, false, `${label} ${spec.ctrlKey ? "Ctrl+" : ""}${spec.altKey ? "Alt+" : ""}${spec.key}: defaultPrevented is false`);
        h.equal(h.harness.overlay.ctx.state.current, centerBefore, `${label} ${spec.key}: center unchanged`);
        h.equal(h.features("trail").entries().length, trailBefore, `${label} ${spec.key}: trail unchanged`);
        h.equal(h.harness.overlay.ctx.state.back.length, backBefore, `${label} ${spec.key}: back history unchanged`);
        h.assert(!h.features("add").isOpen(), `${label} ${spec.key}: Add popover did not open`);
        h.assert(Boolean(h.q(".compass-help-backdrop")?.hidden), `${label} ${spec.key}: Help did not open`);
        h.assert(Boolean(h.q(".compass-palette-backdrop")?.hidden), `${label} ${spec.key}: Palette did not open`);
        h.assert(Boolean(h.q(".compass-select-pill")?.hidden), `${label} ${spec.key}: type-to-select did not trigger`);
        h.assert(h.focused() !== h.q(".compass-search"), `${label} ${spec.key}: search input not focused`);
        for (const [selector, name] of ownedSurfaces) {
          const open = h.qa(`${selector}:not([hidden])`);
          h.assert(open.length === 0, `${label} ${spec.key}: ${name} stayed closed`);
        }
        h.equal(h.calls("openInSidebar").length, sidebarCallsBefore, `${label} ${spec.key}: no block opened in a sidebar`);
        h.assert(h.features("peek").isOpen(), `${label} ${spec.key}: peek card stayed open`);
      }
    }

    // Two-step Escape from textarea: 1st belongs to Roam (leaves textarea), 2nd closes peek card.
    const editorTa = h.q(".compass-peek-body .compass-fake-textarea");
    editorTa.focus();
    editorTa.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, key: "Escape" }));
    await h.wait(0);
    h.assert(h.features("peek").isOpen(), "1st Escape in textarea belongs to Roam (peek stays open)");
    h.assert(!h.q(".compass-root").hidden, "1st Escape never closes Compass");
    h.assert(h.focused() !== editorTa, "fake editor moved focus out of textarea on 1st Escape");

    h.focused().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, composed: true, key: "Escape" }));
    await h.wait(0);
    h.assert(!h.features("peek").isOpen(), "2nd Escape closes the peek card");
    h.assert(!h.q(".compass-root").hidden, "2nd Escape leaves Compass open");
    h.assert(Boolean(h.q(".compass-root")?.contains(h.focused())), "focus returns to overlay after Escape close");

    // Prove the same keys on the map still work after closing peek!
    h.q(".compass-stage").focus();
    h.key("ArrowDown");
    h.equal(h.focused()?.dataset?.zone, "south", "map ArrowDown still selects south node");
    h.key("ArrowLeft");
    h.assert(Boolean(h.focused()?.classList?.contains("compass-node")), "map ArrowLeft still moves node selection");
    h.key("0", { code: "Digit0", altKey: true });
    h.assert(Boolean(h.focused()?.classList?.contains("compass-node-center")), "map Alt+0 still selects center");
    h.key("/", { code: "Slash", altKey: true });
    h.equal(h.focused(), h.q(".compass-search"), "map Alt+/ still focuses search");
    h.key("Escape");
    h.key("Escape");
    h.key("?", { code: "Slash", altKey: true, shiftKey: true });
    h.assert(!h.q(".compass-help-backdrop").hidden, "map Alt+? still opens help");
    h.key("Escape");
    h.key("0", { code: "Digit0", altKey: true });
    h.key(".", { code: "Period", altKey: true });
    h.assert(!h.q(".compass-palette-backdrop").hidden, "map Alt+. still opens palette");
    h.key("Escape");
    h.key("ArrowUp", { ctrlKey: true });
    h.assert(h.features("add").isOpen(), "map Ctrl+ArrowUp still opens Add popover");
    h.key("Escape");
    h.key("t");
    h.assert(!h.q(".compass-select-pill").hidden, "map letter 't' still starts type-to-select");
    h.key("Tab");
    h.assert(h.text(".compass-select-pill").includes("2 of"), "map Tab still cycles type-to-select");
    h.key("Escape");
    h.key("Backspace");
    await h.wait(20);
    h.equal(h.harness.overlay.ctx.state.current, "p-task-1", "map Backspace still navigates back");
    h.key("ArrowUp");
    h.key("Enter");
    await h.wait(20);
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "map Enter still centers focused node");

    // 11b. Controls: the same keys on the map open the surfaces the matrix kept shut.
    await nav("p-alpha");
    h.q(".compass-stage").focus();
    for (const [spec, selector, name] of [
      [{ key: "c", code: "KeyC", altKey: true }, ".compass-calendar-pop", "Calendar"],
      [{ key: "b", code: "KeyB", altKey: true }, ".compass-pins-picker", "Pins"],
      [{ key: "h", code: "KeyH", altKey: true }, ".compass-trail-panel", "Footprints"],
    ]) {
      h.key(spec.key, spec);
      await h.wait(20);
      h.assert(h.qa(`${selector}:not([hidden])`).length === 1, `map Alt+${spec.key.toUpperCase()} opens ${name}`);
      h.key("Escape");
      await h.wait(20);
      h.assert(h.qa(`${selector}:not([hidden])`).length === 0, `Escape closes ${name}`);
      h.assert(!h.q(".compass-root").hidden, `Escape on ${name} leaves Compass open`);
    }

    // 11c. One Escape chain, innermost first: peek card, then a menu or popover, then a panel, then the overlay.
    await nav("p-alpha");
    h.q(".compass-stage").focus();
    h.features("words").open();
    await h.wait(20);
    h.contextmenu('.compass-node[data-uid="p-task-1"]');
    await h.features("peek").open({ uid: "p-task-2", kind: "page", title: "Task Two" });
    h.q(".compass-peek").focus();
    const layersOpen = () => ({
      peek: h.features("peek").isOpen(),
      menu: Boolean(h.q(".compass-menu:not([hidden])")),
      panel: h.features("words").isOpen(),
      overlay: !h.q(".compass-root").hidden,
    });
    h.equal(JSON.stringify(layersOpen()), JSON.stringify({ peek: true, menu: true, panel: true, overlay: true }), "chain starts with all four layers open");
    h.key("Escape");
    await h.wait(20);
    h.equal(JSON.stringify(layersOpen()), JSON.stringify({ peek: false, menu: true, panel: true, overlay: true }), "1st Escape closes the peek card only");
    h.key("Escape");
    await h.wait(20);
    h.equal(JSON.stringify(layersOpen()), JSON.stringify({ peek: false, menu: false, panel: true, overlay: true }), "2nd Escape closes the menu only");
    h.key("Escape");
    await h.wait(20);
    h.equal(JSON.stringify(layersOpen()), JSON.stringify({ peek: false, menu: false, panel: false, overlay: true }), "3rd Escape closes the panel only");
    h.key("Escape");
    await h.wait(20);
    h.equal(JSON.stringify(layersOpen()), JSON.stringify({ peek: false, menu: false, panel: false, overlay: false }), "4th Escape closes the overlay");
    await h.open("p-alpha");

    // With focus outside the card, an open menu closes first and the card stays.
    await h.features("peek").open({ uid: "p-task-2", kind: "page", title: "Task Two" });
    h.q(".compass-stage").focus();
    h.contextmenu('.compass-node[data-uid="p-task-1"]');
    await h.wait(20);
    h.assert(Boolean(h.q(".compass-menu:not([hidden])")) && h.features("peek").isOpen(), "menu and peek card are both open");
    h.q(".compass-stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
    await h.wait(20);
    h.assert(!h.q(".compass-menu:not([hidden])"), "Escape outside the card closes the menu first");
    h.assert(h.features("peek").isOpen(), "the peek card stays while the menu closes");
    h.q(".compass-stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, composed: true }));
    await h.wait(20);
    h.assert(!h.features("peek").isOpen(), "the next Escape closes the card");

    // A type picker opened from the node menu closes with one Escape and leaves Compass open.
    h.contextmenu('.compass-node[data-uid="p-task-1"]');
    const setTypeItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => h.text(el) === "Set type…");
    h.assert(Boolean(setTypeItem), "node menu offers Set type…");
    h.click(setTypeItem);
    await h.wait(20);
    h.assert(Boolean(h.q(".compass-set-type-pop:not([hidden])")), "Set type… opens the type picker");
    h.key("Escape");
    await h.wait(20);
    h.assert(!h.q(".compass-set-type-pop:not([hidden])"), "Escape closes the type picker");
    h.assert(!h.q(".compass-root").hidden, "Escape on the type picker leaves Compass open");

    // A wheel inside the card never moves the map, trackpad mode included.
    await h.setting("trackpad", true);
    await h.features("peek").open({ uid: "p-task-2", kind: "page", title: "Task Two" });
    const trackZoom = h.harness.overlay.ctx.state.zoom;
    const trackPanX = h.harness.overlay.ctx.state.panX;
    const trackPanY = h.harness.overlay.ctx.state.panY;
    h.wheel(".compass-peek-body", { deltaY: -240 });
    h.wheel(".compass-peek-body", { deltaX: 80, deltaY: 40, ctrlKey: true });
    h.equal(h.harness.overlay.ctx.state.zoom, trackZoom, "trackpad mode: wheel inside peek does not zoom");
    h.equal(h.harness.overlay.ctx.state.panX, trackPanX, "trackpad mode: wheel inside peek does not pan X");
    h.equal(h.harness.overlay.ctx.state.panY, trackPanY, "trackpad mode: wheel inside peek does not pan Y");
    await h.features("peek").close();
    await h.setting("trackpad", false);

    // 12. Header buttons: Center this, Open in sidebar, and Compass close unmounts pinned card.
    await h.features("peek").open({ uid: "p-task-2", kind: "page", title: "Task Two" });
    const sbBefore = h.calls("openInSidebar").length;
    h.click(".compass-peek-sidebar");
    await h.wait(0);
    h.equal(h.calls("openInSidebar").length, sbBefore + 1, "header Open in sidebar calls host.openInSidebar");
    h.click(".compass-peek-center");
    await h.wait(20);
    h.equal(h.harness.overlay.ctx.state.current, "p-task-2", "header Center this centers the peeked page");

    await h.features("peek").open({ uid: "p-alpha", kind: "page", title: "Project Alpha" });
    h.click(".compass-peek-pin");
    h.harness.overlay.ctx.close();
    await h.wait(0);
    h.assert(!h.features("peek").isOpen(), "closing Compass closes even a pinned peek card");

    // 13. Section 5 node menu additions: Peek, Copy link, Rename…, Wander from here (and no Delete).
    await nav("p-alpha");
    h.contextmenu('.compass-node[data-uid="p-beta"]');
    const menuTitles = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(menuTitles.includes("Peek"), "node menu has Peek");
    h.assert(menuTitles.includes("Copy link"), "node menu has Copy link");
    h.assert(menuTitles.includes("Rename…"), "node menu has Rename…");
    h.assert(menuTitles.includes("Wander from here"), "node menu has Wander from here");
    h.assert(!menuTitles.some((t) => /delete/i.test(t)), "node menu never offers Delete");

    // Copy link on page -> [[Project Beta]] + "Copied".
    h.click(h.qa(".compass-menu .compass-menu-item").find((el) => el.textContent.trim() === "Copy link"));
    await h.wait(20);
    h.equal(h.status(), "Copied", "Copy link shows Copied status");
    if (copiedTexts.length) {
      h.equal(copiedTexts[copiedTexts.length - 1], "[[Project Beta]]", "Copy link copies [[Title]] for page");
    }

    // Copy link on block node -> ((b-rem-todo-1)) + "Copied".
    await nav("03-27-2026");
    h.contextmenu('.compass-node[data-uid="b-rem-todo-1"]');
    const blockMenuTitles = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(!blockMenuTitles.includes("Rename…"), "block node menu does not offer Rename…");
    h.click(h.qa(".compass-menu .compass-menu-item").find((el) => el.textContent.trim() === "Copy link"));
    await h.wait(20);
    h.equal(h.status(), "Copied", "Copy link on block shows Copied status");
    if (copiedTexts.length) {
      h.equal(copiedTexts[copiedTexts.length - 1], "((b-rem-todo-1))", "Copy link copies ((uid)) for block");
    }

    // Daily page menu does not offer Rename….
    h.contextmenu(".compass-node-center");
    const dailyMenuTitles = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(!dailyMenuTitles.includes("Rename…"), "daily page menu refuses Rename…");
    h.key("Escape");

    // Reserved page menu (BT_attrDue, roam/js) does not offer Rename….
    const reservedUid = h.harness.graph.addPage("roam/js", { uid: "p-reserved-roam-js" });
    await nav(reservedUid);
    h.contextmenu(".compass-node-center");
    const reservedMenuTitles = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(!reservedMenuTitles.includes("Rename…"), "reserved page menu does not offer Rename…");
    h.key("Escape");

    // Rename… inline validation & success on Project Beta.
    await nav("p-alpha");
    h.contextmenu('.compass-node[data-uid="p-beta"]');
    h.click(h.qa(".compass-menu .compass-menu-item").find((el) => el.textContent.trim() === "Rename…"));
    const renameInput = h.q(".compass-rename-input");
    h.assert(Boolean(renameInput), "Rename… shows inline input in menu place");
    h.equal(renameInput.value, "Project Beta", "Rename input starts with current title");

    // Empty title refused.
    h.type(renameInput, "   ");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await h.wait(0);
    h.assert(!h.q(".compass-rename-error").hidden, "empty rename title is refused");

    // Reserved target title refused with exact message and field stays open.
    h.type(renameInput, "BT_attrDue");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await h.wait(20);
    h.equal(
      h.text(".compass-rename-error"),
      "This page belongs to Roam or another extension.",
      "reserved target title shows exact refusal message",
    );
    h.assert(Boolean(h.q(".compass-rename-input") && !h.q(".compass-menu").hidden), "rename field stays open after reserved refusal");

    // Existing title refused with exact message.
    h.type(renameInput, "Project Gamma");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await h.wait(20);
    h.equal(h.text(".compass-rename-error"), "A page with that name exists", "duplicate title shows exact refusal message");

    // Valid rename succeeds and updates map.
    h.type(renameInput, "Project Beta Revised");
    renameInput.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    await h.wait(30);
    h.equal(h.text('.compass-node[data-uid="p-beta"] .compass-node-title'), "Project Beta Revised", "renamed page title updates on map");

    // Wander from here starts Wander on the chosen node.
    h.contextmenu('.compass-node[data-uid="p-task-1"]');
    h.click(h.qa(".compass-menu .compass-menu-item").find((el) => el.textContent.trim() === "Wander from here"));
    await h.wait(20);
    h.equal(h.harness.overlay.ctx.state.current, "p-task-1", "Wander from here centers the target node");
    h.assert(h.features("wander").isActive(), "Wander from here starts Wander");
    h.features("wander").stop();

    // 14. Verify mount/unmount exact balance while closed!
    h.assert(!h.features("peek").isOpen(), "peek is closed before balance check");
    h.assert(totalMounts() >= 6, `exercised multiple mounts (got ${totalMounts()})`);
    h.equal(counts.unmountNode, totalMounts(), "mounts and unmounts balance across all operations");

    // 15. Open clean final view on Project Alpha peeking Task One for light/dark screenshots.
    await h.open("p-alpha");
    await h.features("peek").open({ uid: "p-task-1", kind: "page", title: "Task One" });
    // Size to default 420x480 and place cleanly on the right for visual inspection.
    drag(".compass-peek-head", -2000, -2000);
    drag(".compass-peek-resize", -2000, -2000);
    drag(".compass-peek-resize", 140, 280);
    drag(".compass-peek-head", 1000, 180);
    h.q('.compass-node[data-uid="p-task-1"]').focus();
    assertInsideOverlay("final screenshot layout");
    h.equal(counts.unmountNode, totalMounts() - 1, "one active mount open for screenshot");

    if (origClipboard !== undefined) {
      try { Object.defineProperty(navigator, "clipboard", { configurable: true, value: origClipboard }); } catch { /* noop */ }
    }
  },
};

function dispatchPointer(target, type, clientX, clientY, buttons = 1) {
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
    pointerId: 1,
    isPrimary: true,
    button: 0,
    buttons,
    clientX,
    clientY,
  }));
}

function makeDragEvent(type, { clientX = 0, clientY = 0, uri = "" } = {}) {
  const init = { bubbles: true, cancelable: true, composed: true, clientX, clientY };
  const event = typeof DragEvent === "function"
    ? new DragEvent(type, init)
    : new Event(type, { bubbles: true, cancelable: true, composed: true });
  if (typeof DragEvent !== "function") {
    Object.defineProperty(event, "clientX", { value: clientX, configurable: true });
    Object.defineProperty(event, "clientY", { value: clientY, configurable: true });
  }
  const dt = {
    dropEffect: "none",
    effectAllowed: "all",
    getData(fmt) {
      if (!uri) return "";
      if (fmt === "text/uri-list" || fmt === "URL" || fmt === "text/plain") return uri;
      return "";
    },
  };
  try {
    Object.defineProperty(event, "dataTransfer", { value: dt, configurable: true });
  } catch {
    // Fallback if browser DragEvent defines non-configurable dataTransfer.
  }
  return event;
}

export const SCENARIOS = {
  async "add-popup"(h) {
    // Seed 22 pages so we can verify the popup stays inside root with 20 results.
    for (let i = 1; i <= 22; i += 1) {
      h.harness.graph.addPage(`Popup Option ${String(i).padStart(2, "0")}`);
    }

    // Visit p-budget first so history is non-empty when we verify Backspace does not navigate while popup is open.
    await h.open("p-budget");
    await h.open("p-alpha");

    // Verify + tooltips read "Add a parent" etc.
    h.equal(h.q(".compass-zone-add-north")?.title, "Add a parent", "north + tooltip reads Add a parent");
    h.equal(h.q(".compass-zone-add-south")?.title, "Add a child", "south + tooltip reads Add a child");
    h.equal(h.q(".compass-zone-add-west")?.title, "Add a friend", "west + tooltip reads Add a friend");
    h.equal(h.q(".compass-zone-add-east")?.title, "Add a challenger", "east + tooltip reads Add a challenger");

    // Open south +
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "add popup opens");
    h.equal(h.text(".compass-zone-title"), "Add a child", "heading reads Add a child");
    h.equal(h.text(".compass-add-owner"), "Project Alpha", "sentence owner reads Project Alpha");
    h.equal(h.text(".compass-add-word"), "Child", "sentence word defaults to first south word (Child)");
    h.equal(h.q(".compass-zone-input")?.placeholder, "Find a page", "input placeholder reads Find a page");

    // Word chips: click and arrow/Tab navigation update the live sentence.
    const chips = h.qa(".compass-add-chip");
    h.assert(chips.length >= 3, `south side shows all assigned word chips (got ${chips.length})`);
    h.equal(chips[0].textContent.trim(), "Child", "first chip is Child");
    chips[0].focus();
    h.key("ArrowRight");
    await h.wait(20);
    h.equal(h.text(".compass-add-word"), "Has part", "ArrowRight on chip row selects Has part and updates sentence");
    h.key("Tab");
    await h.wait(20);
    h.equal(h.text(".compass-add-word"), "Contains", "Tab on chip row selects Contains and updates sentence");
    h.key("ArrowLeft");
    h.key("ArrowLeft");
    await h.wait(20);
    h.equal(h.text(".compass-add-word"), "Child", "ArrowLeft returns to Child");

    // All words searchable list & New word inline creation.
    h.click(".compass-add-all-words-btn");
    await h.wait(30);
    h.assert(!h.q(".compass-add-all-words").hidden, "All words expands inline");
    h.type(".compass-add-word-search", "prev");
    await h.wait(30);
    const wordOpts = h.qa(".compass-add-word-option");
    h.equal(wordOpts.length, 1, "All words search filters down to Previous");
    h.equal(wordOpts[0].textContent.trim(), "Previous", "filtered word option is Previous");
    h.click(wordOpts[0]);
    await h.wait(30);
    h.equal(h.text(".compass-add-word"), "Previous", "choosing word from All words updates sentence");

    // New word adds to settings and selects it.
    h.click(".compass-add-new-word-btn");
    await h.wait(30);
    h.assert(!h.q(".compass-add-new-word").hidden, "New word opens inline");
    h.type(".compass-add-new-name", "Deliverable");
    h.click(".compass-add-new-submit");
    await h.wait(80);
    h.equal(h.text(".compass-add-word"), "Deliverable", "New word selects Deliverable");
    h.assert(
      String(h.harness.extensionAPI.settings.get("compass-south") ?? "").includes("Deliverable"),
      "New word was added to compass-south setting",
    );
    // Switch back to Child chip for the next test.
    h.click('.compass-add-chip[data-word="Child"]');
    await h.wait(20);

    // Type a known title not yet south of Project Alpha; Enter adds it.
    h.type(".compass-zone-input", "Project Gamma");
    await h.wait(50);
    h.equal(h.text(".compass-add-target"), "Project Gamma", "sentence target follows highlighted search match");
    h.assert(
      h.q(".compass-zone-results .compass-result-active")?.textContent?.trim() === "Project Gamma",
      "first matching row is highlighted by default",
    );
    h.assert(h.count(".compass-zone-create-drawing") === 0, "no Create drawing row without Plexus");
    h.key("Enter");
    await h.wait(250);
    const southAfterKnown = h.qa('.compass-node[data-zone="south"] .compass-node-title').map((el) => el.textContent.trim());
    h.assert(southAfterKnown.includes("Project Gamma"), "Enter adds known page to south");
    h.assert(!h.status().includes("Plexus"), `status never says Plexus (got ${JSON.stringify(h.status())})`);

    // Custom first word on a side replaces ZONE_ATTR default; empty side opens New word with old name suggested.
    await h.setting("south", "Includes, Child");
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.equal(h.text(".compass-add-word"), "Includes", "first word in south list replaces fixed ZONE_ATTR");
    h.key("Escape");
    await h.wait(30);

    await h.setting("east", "");
    await h.setting("next", "");
    h.click(".compass-zone-add-east");
    await h.wait(50);
    h.assert(!h.q(".compass-add-new-word").hidden, "empty east side opens New word inline");
    h.equal(h.q(".compass-add-new-name")?.value, "Challenger", "empty east side suggests old fixed name Challenger");
    h.key("Escape");
    await h.wait(30);
    await h.setting("south", "Child, Has part, Contains");
    await h.setting("east", "Challenger, Opposes, Contradicts");
    await h.setting("next", "Next");

    // Type an unknown title: Create page row appears, no Create drawing row, Enter links it.
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "Fresh Milestone");
    await h.wait(50);
    const createRow = h.q(".compass-zone-create-page");
    h.assert(Boolean(createRow), "Create page row appears for unknown title");
    h.equal(createRow?.textContent?.trim(), 'Create page "Fresh Milestone"', "Create page row reads expected text");
    h.equal(h.count(".compass-zone-create-drawing"), 0, "still no Create drawing row without Plexus");
    h.key("Enter");
    await h.wait(250);
    const southAfterNew = h.qa('.compass-node[data-zone="south"] .compass-node-title').map((el) => el.textContent.trim());
    h.assert(southAfterNew.includes("Fresh Milestone"), "Enter links new page through writeAttribute");
    h.assert(!h.status().includes("Plexus"), `status never says Plexus after create (got ${JSON.stringify(h.status())})`);

    // 20 results: verify ArrowDown/ArrowUp and that popup stays strictly inside .compass-root.
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "Popup Option");
    await h.wait(50);
    const items = h.qa(".compass-zone-results .compass-result");
    h.assert(items.length >= 20, `at least 20 result rows rendered (got ${items.length})`);
    h.assert(items[0].classList.contains("compass-result-active"), "first row highlighted initially");
    h.key("ArrowDown");
    await h.wait(20);
    h.assert(items[1].classList.contains("compass-result-active"), "ArrowDown moves highlight to second row");
    h.key("ArrowUp");
    await h.wait(20);
    h.assert(items[0].classList.contains("compass-result-active"), "ArrowUp moves highlight back to first row");

    const rootRect = h.rect(".compass-root");
    const popRect = h.rect(".compass-zone-pop");
    h.assert(
      popRect.left >= rootRect.left
        && popRect.right <= rootRect.right + 1
        && popRect.top >= rootRect.top
        && popRect.bottom <= rootRect.bottom + 1,
      `popup rect stays inside root rect (pop=${JSON.stringify(popRect)}, root=${JSON.stringify(rootRect)})`,
    );

    // Esc closes popup and returns focus to south + button.
    h.key("Escape");
    await h.wait(40);
    h.assert(h.q(".compass-zone-pop").hidden, "Escape closes add popup");
    h.equal(h.focused(), h.q(".compass-zone-add-south"), "Escape returns focus to the + button that opened it");

    // Un-linkable title without Plexus: no Create rows, muted unselectable warning line.
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "[Draft]");
    await h.wait(50);
    h.equal(h.count(".compass-zone-create-page"), 0, "no Create page row for [Draft]");
    h.equal(h.count(".compass-zone-create-drawing"), 0, "no Create drawing row for [Draft]");
    h.equal(
      h.text(".compass-zone-results .compass-result-none"),
      "A page title cannot contain [ or ].",
      "muted notice explains why [Draft] cannot be linked",
    );
    h.key("Enter");
    await h.wait(40);
    h.assert(!h.q(".compass-zone-pop").hidden, "Enter on unselectable notice does not close popup");

    // Ctrl+F with popup open closes popup before focusing search input.
    h.key("f", { ctrlKey: true });
    await h.wait(40);
    h.assert(h.q(".compass-zone-pop").hidden, "Ctrl+F closes add popup");
    h.equal(h.focused(), h.q(".compass-search"), "Ctrl+F moves focus to search input");

    // With RoamPlexus stub: Create drawing row appears, is not default Enter pick, and is absent for bad titles.
    const createdDrawings = [];
    window.RoamPlexus = {
      apiVersion: 2,
      create(opts) {
        createdDrawings.push(opts);
        return Promise.resolve({ pageUid: "p-drawing-stub" });
      },
    };
    try {
      h.click(".compass-zone-add-south");
      await h.wait(50);
      h.type(".compass-zone-input", "Arch Diagram");
      await h.wait(50);
      const drawRow = h.q(".compass-zone-create-drawing");
      h.assert(Boolean(drawRow), "Create drawing row appears when RoamPlexus is present");
      h.equal(drawRow?.textContent?.trim(), 'Create drawing "Arch Diagram"', "Create drawing row text matches");
      h.assert(!drawRow.classList.contains("compass-result-active"), "Create drawing is not what Enter picks by default");
      h.assert(
        h.q(".compass-zone-create-page")?.classList.contains("compass-result-active"),
        "Create page row is highlighted by default",
      );
      h.key("Enter");
      await h.wait(250);
      h.equal(createdDrawings.length, 0, "Enter creates page rather than calling RoamPlexus.create");
      const southAfterArch = h.qa('.compass-node[data-zone="south"] .compass-node-title').map((el) => el.textContent.trim());
      h.assert(southAfterArch.includes("Arch Diagram"), "Enter linked Arch Diagram as a page");

      h.click(".compass-zone-add-south");
      await h.wait(50);
      h.type(".compass-zone-input", "foo]bar");
      await h.wait(50);
      h.equal(h.count(".compass-zone-create-page"), 0, "Create page absent for foo]bar with Plexus");
      h.equal(h.count(".compass-zone-create-drawing"), 0, "Create drawing absent for foo]bar with Plexus");
      h.equal(
        h.text(".compass-zone-results .compass-result-none"),
        "A page title cannot contain [ or ].",
        "muted notice shown for foo]bar with Plexus",
      );
      h.key("Enter");
      await h.wait(40);
      h.equal(createdDrawings.length, 0, "Enter on foo]bar never calls RoamPlexus.create");
      h.key("Escape");
      await h.wait(40);
    } finally {
      delete window.RoamPlexus;
    }

    // Reopen with 20 results for shortcut-isolation checks and visual inspection in the screenshot.
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "Popup Option");
    await h.wait(50);

    const zoneInputEl = h.q(".compass-zone-input");
    const tabEv = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    zoneInputEl.dispatchEvent(tabEv);
    h.equal(tabEv.defaultPrevented, true, "Tab keydown on popup input is defaultPrevented");
    h.equal(h.focused(), zoneInputEl, "Tab leaves focus in popup input");

    const firstResultBtn = h.q(".compass-zone-results .compass-result");
    h.equal(firstResultBtn.tabIndex, -1, "popup result row has tabIndex -1");
    firstResultBtn.focus();
    firstResultBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    await h.wait(30);
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "Backspace on popup result button keeps center unchanged");
    h.assert(!h.q(".compass-zone-pop").hidden, "Backspace on popup result button keeps popup open");
    firstResultBtn.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true, cancelable: true }));
    await h.wait(30);
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "letter key on popup result button keeps center unchanged");

    document.activeElement?.blur?.();
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    await h.wait(30);
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "Backspace on document.body keeps center unchanged while popup is open");
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "p", bubbles: true, cancelable: true }));
    await h.wait(30);
    h.equal(h.harness.overlay.ctx.state.current, "p-alpha", "letter key on document.body keeps center unchanged while popup is open");

    zoneInputEl.focus();
  },

  async "add-rules"(h) {
    await h.open("p-alpha");

    // 1. Swap with paired word (Child <-> Parent) and unpaired word (Has part).
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "Bob");
    await h.wait(40);
    h.equal(h.text(".compass-add-owner"), "Project Alpha", "owner starts as Project Alpha");
    h.equal(h.text(".compass-add-word"), "Child", "word starts as Child");
    h.equal(h.text(".compass-add-target"), "Bob", "target starts as Bob");
    h.equal(h.q(".compass-add-swap").disabled, false, "swap enabled for paired word Child");

    h.click(".compass-add-swap");
    await h.wait(30);
    h.equal(h.text(".compass-add-owner"), "Bob", "swap exchanges owner to Bob");
    h.equal(h.text(".compass-add-word"), "Parent", "swap changes word to paired Parent");
    h.equal(h.text(".compass-add-target"), "Project Alpha", "swap exchanges target to Project Alpha");

    // Swap back, select unpaired word "Has part" -> swap disabled with tooltip.
    h.click(".compass-add-swap");
    await h.wait(20);
    h.click('.compass-add-chip[data-word="Has part"]');
    await h.wait(20);
    h.equal(h.q(".compass-add-swap").disabled, true, "swap disabled for unpaired word Has part");
    h.equal(h.q(".compass-add-swap").title, "This word has no paired word.", "disabled swap has expected tooltip");
    h.key("Escape");
    await h.wait(30);

    // 2. Already linked: same word disables Enter/Add; different word allows with notice.
    h.click(".compass-zone-add-west");
    await h.wait(50);
    h.type(".compass-zone-input", "Project Beta");
    await h.wait(40);
    h.equal(h.text(".compass-add-relation-status"), "Already linked as Friend", "already-linked message shown for Friend -> Project Beta");
    h.equal(h.q(".compass-add-submit").disabled, true, "Add button disabled when already linked");
    h.key("Enter");
    await h.wait(60);
    h.assert(!h.q(".compass-zone-pop").hidden, "Enter does not submit when already linked");

    // Switch word to Related (different word) -> allowed with "Also linked as Friend".
    h.click('.compass-add-chip[data-word="Related"]');
    await h.wait(30);
    h.equal(h.text(".compass-add-relation-status"), "Also linked as Friend", "different word shows Also linked as Friend");
    h.equal(h.q(".compass-add-submit").disabled, false, "Add button enabled for different word");
    h.key("Escape");
    await h.wait(30);

    // 3. In today's note: writes under [[Project Alpha]] on today's daily page.
    h.click(".compass-zone-add-west");
    await h.wait(50);
    h.click('.compass-add-chip[data-word="Related"]');
    h.type(".compass-zone-input", "Bob");
    await h.wait(40);
    h.click('.compass-add-seg-btn[data-where="today"]');
    h.key("Enter");
    await h.wait(260);
    const todayInfo = h.harness.host.dailyPage(new Date());
    const todayPage = h.harness.graph.pages.find((p) => p.uid === todayInfo.uid);
    const alphaOnToday = todayPage?.children?.find((b) => b.string === "[[Project Alpha]]");
    h.assert(Boolean(alphaOnToday), "today's note gained [[Project Alpha]] block");
    h.assert(
      alphaOnToday?.children?.some((c) => c.string === "Related:: [[Bob]]"),
      "today's note holds Related:: [[Bob]] under [[Project Alpha]]",
    );
    h.assert(
      h.qa('.compass-node[data-zone="west"] .compass-node-title').some((el) => el.textContent.trim() === "Bob"),
      "Bob appears west of Project Alpha after writing in today's note",
    );

    // When owner IS today's daily page, Where row is hidden.
    await h.open(todayInfo.uid);
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.assert(h.q(".compass-add-where").hidden, "Where row is hidden when owner is today's daily page");
    h.key("Escape");
    await h.wait(30);

    // 4. Hidden result with Show button clearing Quick Filter.
    await h.open("p-alpha");
    h.harness.overlay.ctx.setLens({ keyword: "Task" });
    await h.wait(50);
    h.click(".compass-zone-add-south");
    await h.wait(50);
    h.type(".compass-zone-input", "Project Gamma");
    await h.wait(40);
    h.key("Enter");
    await h.wait(260);
    h.assert(
      h.status().includes("Added. Hidden by the current filter."),
      `status reports hidden result (got ${JSON.stringify(h.status())})`,
    );
    const showBtn = h.q(".compass-status-show");
    h.assert(Boolean(showBtn), "Show button appears in status bar for hidden result");
    h.click(showBtn);
    await h.wait(120);
    const gammaEl = h.q('.compass-node[data-uid="p-gamma"]');
    h.assert(Boolean(gammaEl) && !gammaEl.classList.contains("compass-fade"), "Show button clears Quick Filter so Project Gamma is visible");

    // 5. After saving: Go there centers the target and is remembered for the session.
    h.click(".compass-zone-add-east");
    await h.wait(50);
    h.type(".compass-zone-input", "Jane");
    await h.wait(40);
    h.click('.compass-add-seg-btn[data-after="go"]');
    h.key("Enter");
    await h.wait(350);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Jane", "Go there centers Jane after saving");
    // Reopen popover and verify Go there is remembered.
    h.click(".compass-zone-add-south");
    await h.wait(40);
    h.equal(h.q('.compass-add-seg-btn[data-after="go"]')?.getAttribute("aria-pressed"), "true", "Go there choice is remembered for the session");
    h.click('.compass-add-seg-btn[data-after="stay"]');
    h.key("Escape");
    await h.wait(30);

    // 6. Empty owner: opens already swapped with notice; user can swap back; leave open for screenshot.
    await h.open("p-empty");
    h.features("add").open({
      side: "south",
      target: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    });
    await h.wait(60);
    h.equal(h.text(".compass-add-owner"), "Project Alpha", "empty owner opens swapped with Project Alpha as owner");
    h.equal(h.text(".compass-add-word"), "Parent", "empty owner opens swapped with Parent as word");
    h.equal(h.text(".compass-add-target"), "Empty Page", "empty owner opens swapped with Empty Page as target");
    h.equal(
      h.text(".compass-add-notice"),
      "Written on Project Alpha because Empty Page is empty.",
      "empty owner shows explanation line",
    );
    // Swap back clears notice, swap again restores swapped state for screenshot.
    h.click(".compass-add-swap");
    await h.wait(20);
    h.equal(h.text(".compass-add-owner"), "Empty Page", "user can swap back to Empty Page as owner");
    h.assert(h.q(".compass-add-notice").hidden, "swapping back hides empty-owner notice");
    h.key("Escape");
    await h.wait(30);
    h.features("add").open({
      side: "south",
      target: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    });
    await h.wait(60);
  },

  async "add-entries"(h) {
    await h.setting("compass-pins", [
      { uid: "p-gamma", title: "Project Gamma" },
      { uid: "p-bob", title: "Bob" },
    ]);
    await h.open("p-alpha");

    // 1. Center handle drag: drag north handle upward onto north side -> opens north popover.
    const handleNorth = h.q(".compass-center-handle-north");
    h.assert(Boolean(handleNorth), "center card has north edge handle");
    const hRect = h.rect(handleNorth);
    const stageRect = h.rect(".compass-stage");
    dispatchPointer(handleNorth, "pointerdown", hRect.left + 5, hRect.top + 5, 1);
    dispatchPointer(window, "pointermove", stageRect.left + stageRect.width / 2, stageRect.top + 30, 1);
    await h.wait(30);
    h.assert(Boolean(h.q(".compass-handle-line")), "dragging center handle draws dashed SVG line");
    h.assert(h.q(".compass-hint-north")?.classList?.contains("compass-hint-hot"), "dragging toward north highlights north side");
    // Esc cancels handle drag without opening popover.
    h.key("Escape");
    await h.wait(30);
    h.equal(h.q(".compass-handle-line"), null, "Esc cancels handle drag and removes dashed line");
    h.assert(h.q(".compass-zone-pop").hidden, "Esc during handle drag does not open popover");

    // Drag again and release over north side -> opens north popover.
    dispatchPointer(handleNorth, "pointerdown", hRect.left + 5, hRect.top + 5, 1);
    dispatchPointer(window, "pointermove", stageRect.left + stageRect.width / 2, stageRect.top + 30, 1);
    await h.wait(20);
    dispatchPointer(window, "pointerup", stageRect.left + stageRect.width / 2, stageRect.top + 30, 0);
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "releasing center handle on north opens popover");
    h.equal(h.text(".compass-zone-title"), "Add a parent", "center handle release opens north (Add a parent)");
    h.key("Escape");
    await h.wait(30);

    // 2. Node onto node: drag Task One onto Project Beta -> owner = Task One, target = Project Beta, no side.
    const taskOneEl = h.q('.compass-node[data-uid="p-task-1"]');
    const betaEl = h.q('.compass-node[data-uid="p-beta"]');
    const centerEl = h.q(".compass-node-center");
    h.assert(Boolean(taskOneEl && betaEl && centerEl), "Task One, Project Beta, and center exist");
    const tRect = h.rect(taskOneEl);
    const bRect = h.rect(betaEl);
    dispatchPointer(taskOneEl, "pointerdown", tRect.left + tRect.width / 2, tRect.top + tRect.height / 2, 1);
    dispatchPointer(window, "pointermove", bRect.left + bRect.width / 2, bRect.top + bRect.height / 2, 1);
    await h.wait(30);
    h.assert(betaEl.classList.contains("compass-drop-target"), "target node highlights during node-onto-node drag");
    dispatchPointer(window, "pointerup", bRect.left + bRect.width / 2, bRect.top + bRect.height / 2, 0);
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "dropping neighbor on neighbor opens popover");
    h.equal(h.text(".compass-add-owner"), "Task One", "node-onto-node sets owner to dragged node");
    h.equal(h.text(".compass-add-target"), "Project Beta", "node-onto-node sets target to dropped-on node");
    h.assert(!h.q(".compass-add-all-words").hidden, "node-onto-node offers all words grouped by side");
    h.equal(h.text(".compass-add-word"), "Choose a word", "node-onto-node has no word preselected");
    h.assert(h.q(".compass-add-target-section").hidden, "target field is skipped when target is present");
    h.key("Escape");
    await h.wait(30);

    // Dropping a neighbor onto the center: owner = dragged node, target = center.
    const cRect = h.rect(centerEl);
    dispatchPointer(taskOneEl, "pointerdown", tRect.left + tRect.width / 2, tRect.top + tRect.height / 2, 1);
    dispatchPointer(window, "pointermove", cRect.left + cRect.width / 2, cRect.top + cRect.height / 2, 1);
    await h.wait(20);
    dispatchPointer(window, "pointerup", cRect.left + cRect.width / 2, cRect.top + cRect.height / 2, 0);
    await h.wait(50);
    h.equal(h.text(".compass-add-owner"), "Task One", "node-onto-center sets owner to dragged node");
    h.equal(h.text(".compass-add-target"), "Project Alpha", "node-onto-center sets target to center");
    h.key("Escape");
    await h.wait(30);

    // 3. Drop from fake Roam link (page of this graph) onto north side and onto middle; foreign graph ignored.
    const sidebar = document.getElementById("right-sidebar");
    const root = h.q(".compass-root");
    const roamLink = document.createElement("a");
    roamLink.href = "https://roamresearch.com/#/app/fixture-graph/page/p-bob";
    roamLink.textContent = "Bob";
    const foreignLink = document.createElement("a");
    foreignLink.href = "https://roamresearch.com/#/app/other-graph/page/p-bob";
    foreignLink.textContent = "Other Bob";
    sidebar.append(roamLink, foreignLink);

    // Foreign graph link is ignored without error.
    foreignLink.dispatchEvent(makeDragEvent("dragstart"));
    const foreignOver = makeDragEvent("dragover", { clientX: stageRect.left + stageRect.width / 2, clientY: stageRect.top + 30 });
    root.dispatchEvent(foreignOver);
    h.equal(foreignOver.defaultPrevented, false, "link from another graph is ignored");
    foreignLink.dispatchEvent(makeDragEvent("dragend"));

    // Same-graph link onto north side opens popover with north + Bob as target.
    roamLink.dispatchEvent(makeDragEvent("dragstart"));
    const linkOverNorth = makeDragEvent("dragover", { clientX: stageRect.left + stageRect.width / 2, clientY: stageRect.top + 28 });
    root.dispatchEvent(linkOverNorth);
    h.equal(linkOverNorth.defaultPrevented, true, "same-graph Roam link dragover is accepted");
    h.assert(!h.q(".compass-drop-hint").hidden, "drop hints visible for Roam link");
    root.dispatchEvent(makeDragEvent("drop", { clientX: stageRect.left + stageRect.width / 2, clientY: stageRect.top + 28 }));
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "dropping Roam link on north side opens popover");
    h.equal(h.text(".compass-zone-title"), "Add a parent", "Roam link dropped on north sets side to north");
    h.equal(h.text(".compass-add-target"), "Bob", "Roam link sets target to Bob");
    h.key("Escape");
    await h.wait(30);

    // Same-graph link onto middle centers Bob.
    roamLink.dispatchEvent(makeDragEvent("dragstart"));
    root.dispatchEvent(makeDragEvent("dragover", { clientX: stageRect.left + stageRect.width / 2, clientY: stageRect.top + stageRect.height / 2 }));
    root.dispatchEvent(makeDragEvent("drop", { clientX: stageRect.left + stageRect.width / 2, clientY: stageRect.top + stageRect.height / 2 }));
    await h.wait(300);
    h.equal(h.text(".compass-node-center .compass-node-title"), "Bob", "dropping Roam link in the middle centers Bob");

    // 4. Drop from fake Roam block bullet onto south side -> opens popover with block target and saves ((uid)).
    await h.open("p-alpha");
    const container = document.createElement("div");
    container.className = "roam-block-container";
    container.setAttribute("data-block-uid", "b-sb-note");
    const bullet = document.createElement("span");
    bullet.className = "rm-bullet";
    container.append(bullet);
    sidebar.append(container);

    const sRect2 = h.rect(".compass-stage");
    bullet.dispatchEvent(makeDragEvent("dragstart"));
    root.dispatchEvent(makeDragEvent("dragover", { clientX: sRect2.left + sRect2.width / 2, clientY: sRect2.bottom - 24 }));
    root.dispatchEvent(makeDragEvent("drop", { clientX: sRect2.left + sRect2.width / 2, clientY: sRect2.bottom - 24 }));
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "dropping block bullet on south side opens popover");
    h.equal(h.text(".compass-add-target"), "Verify edge cases for Subtask B", "block bullet drop sets block as target");
    h.click(".compass-add-submit");
    await h.wait(260);
    const alphaBlocks = h.harness.graph.pages.find((p) => p.uid === "p-alpha")?.children ?? [];
    const childBlk = alphaBlocks.find((b) => b.uid === "b-alpha-child");
    h.assert(
      childBlk?.children?.some((c) => c.string === "((b-sb-note))"),
      "saving dropped block writes ((b-sb-note)) under Child::",
    );

    // 5. Pin drag onto east side opens popover with pin as target.
    const bobPin = h.qa(".compass-pins .compass-pin-user").find((el) => el.dataset.pinUid === "p-bob");
    h.assert(Boolean(bobPin), "Bob user pin exists");
    const pinRect = h.rect(bobPin);
    const sRect3 = h.rect(".compass-stage");
    dispatchPointer(bobPin, "pointerdown", pinRect.left + 8, pinRect.top + 8, 1);
    dispatchPointer(window, "pointermove", sRect3.right - 28, sRect3.top + sRect3.height / 2, 1);
    await h.wait(30);
    h.assert(h.q(".compass-hint-east")?.classList?.contains("compass-hint-hot"), "dragging pin onto east highlights east side");
    dispatchPointer(window, "pointerup", sRect3.right - 28, sRect3.top + sRect3.height / 2, 0);
    await h.wait(50);
    h.assert(!h.q(".compass-zone-pop").hidden, "dropping pin onto east side opens popover");
    h.equal(h.text(".compass-zone-title"), "Add a challenger", "pin dropped on east sets side to east");
    h.equal(h.text(".compass-add-target"), "Bob", "pin drop sets target to Bob");
    h.key("Escape");
    await h.wait(30);

    // 6. Node menu "Add relation…" on a neighbor: owner = that node, no side, no target.
    const betaNode2 = h.q('.compass-node[data-uid="p-beta"]');
    h.contextmenu(betaNode2);
    await h.wait(40);
    const addRelItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item")
      .find((el) => el.textContent.trim() === "Add relation…");
    h.assert(Boolean(addRelItem), "node context menu offers Add relation…");
    h.click(addRelItem);
    await h.wait(50);
    h.equal(h.text(".compass-add-owner"), "Project Beta", "node menu Add relation… sets owner to Project Beta");
    h.assert(!h.q(".compass-add-target-section").hidden, "node menu Add relation… shows target input");
    h.assert(!h.q(".compass-add-all-words").hidden, "node menu Add relation… shows all words grouped");
    h.key("Escape");
    await h.wait(30);

    // 7. "Why is this here?" -> "Add another relation…": owner & target filled in, no side. Leave open for screenshot.
    h.contextmenu(betaNode2);
    await h.wait(40);
    const whyItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item")
      .find((el) => el.textContent.trim() === "Why is this here?");
    h.click(whyItem);
    await h.wait(50);
    const addAnotherBtn = h.qa(".compass-details:not([hidden]) .compass-details-open")
      .find((el) => el.textContent.trim() === "Add another relation…");
    h.assert(Boolean(addAnotherBtn), "Why is this here? offers Add another relation…");
    h.click(addAnotherBtn);
    await h.wait(60);
    h.equal(h.text(".compass-add-owner"), "Project Alpha", "Add another relation… fills owner as Project Alpha");
    h.equal(h.text(".compass-add-target"), "Project Beta", "Add another relation… fills target as Project Beta");
    h.assert(h.q(".compass-add-target-section").hidden, "Add another relation… skips target field");
    h.assert(!h.q(".compass-add-all-words").hidden, "Add another relation… offers all words grouped");
  },
};

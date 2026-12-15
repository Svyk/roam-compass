function findNodeByTitle(h, title) {
  return h.qa(".compass-node[data-uid]:not(.compass-node-center)").find(
    (el) => el.querySelector(".compass-node-title")?.textContent?.trim() === title,
  ) ?? null;
}

function setInputAndChange(element, value) {
  element.focus();
  element.value = value;
  element.dispatchEvent(new Event("input", { bubbles: true, cancelable: true }));
  element.dispatchEvent(new Event("change", { bubbles: true, cancelable: true }));
}

export const SCENARIOS = {
  async words(h) {
    await h.open("p-alpha");

    // Initially Owner is unassigned, so Jane sits in south (Children).
    const janeBefore = findNodeByTitle(h, "Jane");
    h.assert(Boolean(janeBefore), "Jane node is on the map");
    h.equal(janeBefore?.dataset?.zone, "south", "unassigned Owner puts Jane on south initially");

    // Open Relation words from More menu and prove no scan ran on open.
    const qBeforeOpen = h.harness.host.roamApi.counts.q;
    h.click(".compass-more");
    await h.wait(40);
    const wordsMenuItem = h.q('.compass-menu-item[data-command="words"]');
    h.assert(Boolean(wordsMenuItem), "Relation words appears in More menu");
    h.click(wordsMenuItem);
    await h.wait(60);

    const panel = h.q(".compass-words-panel:not([hidden])");
    h.assert(Boolean(panel), "Relation words panel opens");
    h.equal(h.text(".compass-words-scan-status"), "Not scanned", "scan does not run on panel open");
    h.equal(h.harness.host.roamApi.counts.q, qBeforeOpen, "opening panel runs zero Roam queries");

    // Layout checks: compact <= 34px single-line rows, 8 chips on one line, no header overlap on first row, no color button on row.
    const headRect = h.rect(".compass-words-table thead");
    const firstRow = h.q("tr.compass-words-row");
    const firstRowRect = h.rect(firstRow);
    h.assert(
      firstRowRect.top >= headRect.bottom - 1,
      `header does not cover first row (header bottom ${Math.round(headRect.bottom)}, row top ${Math.round(firstRowRect.top)})`,
    );
    h.assert(
      firstRowRect.height <= 34.5,
      `word row is at most 34 px tall (got ${Math.round(firstRowRect.height)}px)`,
    );
    const firstChips = [...firstRow.querySelectorAll(".compass-words-chip")];
    h.equal(firstChips.length, 8, "each row has 8 side chips");
    const chipTops = firstChips.map((el) => Math.round(el.getBoundingClientRect().top));
    h.assert(
      Math.max(...chipTops) - Math.min(...chipTops) <= 1,
      `all 8 side chips sit on one line (tops ${JSON.stringify(chipTops)})`,
    );
    const wrap = h.q(".compass-words-table-wrap");
    h.assert(
      wrap.scrollWidth <= wrap.clientWidth + 1,
      `table fits without horizontal clipping at desktop width (${wrap.scrollWidth} <= ${wrap.clientWidth})`,
    );
    h.equal(h.count(".compass-words-color-btn"), 0, "no radio-like color button in rows");

    // Read-only word shows lock mark.
    const btRow = h.q('tr.compass-words-row[data-word="BT_attrProject"]');
    h.assert(Boolean(btRow), "BT_attrProject is listed");
    h.assert(Boolean(btRow?.querySelector(".compass-words-lock")), "BT_attrProject shows lock mark");

    // Click Scan graph.
    h.click(".compass-words-scan");
    await h.wait(120);
    const scanText = h.text(".compass-words-scan-status");
    h.assert(/^Scanned \d{2}:\d{2}, \d+ words?$/.test(scanText), `scan status updated (${scanText})`);

    // Filter Unassigned.
    h.click('.compass-words-filter[data-filter="unassigned"]');
    await h.wait(50);
    const unassignedNames = h.qa("tr.compass-words-row").map((tr) => tr.dataset.word);
    h.assert(unassignedNames.includes("Owner"), "Owner appears under Unassigned");
    h.assert(unassignedNames.includes("Status"), "Status appears under Unassigned");
    h.assert(unassignedNames.includes("Priority"), "single-use Priority appears under Unassigned");
    h.assert(
      unassignedNames.indexOf("Owner") < unassignedNames.indexOf("Priority"),
      "multi-use unassigned word sorts before single-use word",
    );

    // Assign Owner to Friends and see Jane move to west on the map behind.
    const ownerFriendsChip = h.q('tr.compass-words-row[data-word="Owner"] .compass-words-chip[data-side="friends"]');
    h.assert(Boolean(ownerFriendsChip), "Owner row has Friends chip");
    h.click(ownerFriendsChip);
    await h.wait(120);

    const janeAfter = findNodeByTitle(h, "Jane");
    h.equal(janeAfter?.dataset?.zone, "west", "Jane moves to west (Friends) after assigning Owner to Friends");
    h.equal(h.status(), "Owner now sits with Friends", "status announces assignment");

    // Switch back to All, open Owner detail row by clicking the row, set label "Lead" and color "teal".
    h.click('.compass-words-filter[data-filter="all"]');
    await h.wait(50);

    // Clicking another row first then Owner proves only one detail row stays open at a time.
    h.click('tr.compass-words-row[data-word="Friend"] .compass-words-toggle');
    await h.wait(40);
    h.equal(h.count("tr.compass-words-detail-row"), 1, "one detail row opens");
    h.equal(h.q('tr.compass-words-row[data-word="Friend"] .compass-words-toggle')?.getAttribute("aria-expanded"), "true", "Friend toggle has aria-expanded=true");

    h.click('tr.compass-words-row[data-word="Owner"] .compass-words-toggle');
    await h.wait(40);
    h.equal(h.count("tr.compass-words-detail-row"), 1, "only one detail row open at a time");
    h.equal(h.q('tr.compass-words-row[data-word="Friend"] .compass-words-toggle')?.getAttribute("aria-expanded"), "false", "previous detail row collapses");
    h.equal(h.q('tr.compass-words-row[data-word="Owner"] .compass-words-toggle')?.getAttribute("aria-expanded"), "true", "Owner toggle has aria-expanded=true");

    // Verify Default + 8 shared hues in detail row.
    const swatchColors = h.qa(".compass-words-detail-row .compass-words-swatch").map((el) => el.dataset.color);
    h.equal(
      JSON.stringify(swatchColors),
      JSON.stringify(["blue", "teal", "green", "amber", "orange", "red", "purple", "grey"]),
      "detail row offers the 8 shared hues",
    );
    h.assert(Boolean(h.q(".compass-words-detail-row .compass-words-color-default")), "detail row offers Default color button");

    const ownerLabelInput = h.q('tr.compass-words-detail-row[data-word="Owner"] .compass-words-label-input');
    h.assert(Boolean(ownerLabelInput), "Owner label input exists inside detail row");
    setInputAndChange(ownerLabelInput, "Lead");
    await h.wait(120);
    h.click('tr.compass-words-detail-row[data-word="Owner"] .compass-words-swatch[data-color="teal"]');
    await h.wait(80);
    h.equal(h.features("words")?.describe("Owner")?.label, "Lead", "describe() reports updated label");
    h.equal(h.features("words")?.describe("Owner")?.color, "teal", "describe() reports updated color");
    const janeEdgeLabel = h.q('.compass-edge[data-uid="p-jane"] .compass-edge-label')?.textContent?.trim() ?? "";
    h.assert(janeEdgeLabel.includes("Lead"), `edge label reflects custom label (${janeEdgeLabel})`);
    h.assert(
      Boolean(h.q('tr.compass-words-row[data-word="Owner"] .compass-words-detail-mark:not(.compass-words-detail-mark-empty)')),
      "word with details shows quiet detail mark at end of its line",
    );

    // Mark Next as Not a relation -> Launch disappears as neighbor and shows as center badge.
    const launchBefore = findNodeByTitle(h, "Launch");
    h.assert(Boolean(launchBefore), "Launch is initially a neighbor via Next::");
    const nextNoneChip = h.q('tr.compass-words-row[data-word="Next"] .compass-words-chip[data-side="none"]');
    h.assert(Boolean(nextNoneChip), "Next row has Not a relation chip");
    h.click(nextNoneChip);
    await h.wait(120);

    h.equal(findNodeByTitle(h, "Launch"), null, "Launch no longer places a neighbor when Next is Not a relation");
    const badgeTexts = h.qa(".compass-badge").map((el) => el.textContent.trim());
    h.assert(badgeTexts.includes("Next: Launch"), `center card shows Next: Launch badge (${JSON.stringify(badgeTexts)})`);

    // Add a new word inline.
    h.click(".compass-words-add-btn");
    await h.wait(40);
    h.type(".compass-words-add-input", "Mentor");
    h.click(".compass-words-add-submit");
    await h.wait(100);
    h.assert(Boolean(h.q('tr.compass-words-row[data-word="Mentor"]')), "newly added word Mentor appears in table");

    // Keyboard: Enter on word toggle opens/closes detail row, `/` focuses search, Esc closes panel.
    const ownerToggle = h.q('tr.compass-words-row[data-word="Owner"] .compass-words-toggle');
    ownerToggle?.focus();
    h.key("Enter");
    await h.wait(40);
    h.equal(h.q('tr.compass-words-row[data-word="Owner"] .compass-words-toggle')?.getAttribute("aria-expanded"), "false", "Enter on word toggle collapses detail row");
    h.key("Enter");
    await h.wait(40);
    h.equal(h.q('tr.compass-words-row[data-word="Owner"] .compass-words-toggle')?.getAttribute("aria-expanded"), "true", "Enter on word toggle expands detail row");

    const activeChip = h.q('tr.compass-words-row[data-word="Owner"] .compass-words-chip-active');
    activeChip?.focus();
    h.key("/");
    h.equal(h.focused(), h.q(".compass-words-search"), "/ focuses search box");
    h.key("Escape");
    await h.wait(40);
    h.equal(h.features("words")?.isOpen(), false, "Esc closes Relation words panel");

    // Reopen at top and expand Owner so light and dark screenshots show compact rows, clean header, and open detail row.
    h.features("words")?.open();
    await h.wait(40);
    h.click('tr.compass-words-row[data-word="Owner"] .compass-words-toggle');
    await h.wait(80);
  },

  async "words-assign-map"(h) {
    // Add a second unassigned word connecting p-alpha to Jane so Jane has two unassigned words.
    h.harness.graph.addBlock("p-alpha", "Sponsor:: [[Jane]]");
    await h.open("p-alpha");

    const janeNode = findNodeByTitle(h, "Jane");
    h.assert(Boolean(janeNode), "Jane node exists");
    h.equal(janeNode?.dataset?.zone, "south", "Jane starts on south");

    // Open node context menu -> Assign side… -> verify one chip row per unassigned word.
    h.contextmenu(janeNode);
    await h.wait(50);
    const assignItem = h.qa(".compass-menu-item").find((el) => el.textContent.trim() === "Assign side…");
    h.assert(Boolean(assignItem), "Assign side… appears in node menu");
    h.click(assignItem);
    await h.wait(60);

    const assignRows = h.qa(".compass-words-assign-row").map((el) => el.dataset.word);
    h.assert(assignRows.includes("Owner"), "Owner chip row shown");
    h.assert(assignRows.includes("Sponsor"), "Sponsor chip row shown");

    // Assign Owner to Friends from the inline chip row.
    h.click('.compass-words-assign-row[data-word="Owner"] .compass-words-chip[data-side="friends"]');
    await h.wait(120);
    h.equal(h.status(), "Owner now sits with Friends", "status says Owner now sits with Friends");
    h.equal(findNodeByTitle(h, "Jane")?.dataset?.zone, "west", "Jane moved to west");

    // Open "Why is this here?" -> Sponsor is still unassigned and offers Assign side…
    const janeAfter = findNodeByTitle(h, "Jane");
    h.contextmenu(janeAfter);
    await h.wait(40);
    const whyItem = h.qa(".compass-menu-item").find((el) => el.textContent.trim() === "Why is this here?");
    h.click(whyItem);
    await h.wait(60);
    const evidenceAssign = h.qa(".compass-details-open").find((el) => el.textContent.trim() === "Assign side…");
    h.assert(Boolean(evidenceAssign), "Assign side… appears in Why is this here?");
    h.click(evidenceAssign);
    await h.wait(60);
    h.click('.compass-words-assign-row[data-word="Sponsor"] .compass-words-chip[data-side="parents"]');
    await h.wait(120);
    h.equal(h.status(), "Sponsor now sits with Parents", "status says Sponsor now sits with Parents");

    // Block context menu entry "Compass: Relation word…" opens panel at attribute word or empty.
    const menuCmd = h.harness.host.roamApi.ui.blockContextMenu.commands.get("Compass: Relation word…");
    h.assert(Boolean(menuCmd), "Compass: Relation word… registered in block context menu");
    menuCmd.callback({ "block-uid": "b-alpha-owner" });
    await h.wait(150);
    h.assert(Boolean(h.q('tr.compass-words-row[data-word="Owner"].compass-words-row-highlight')), "block menu opens panel highlighted at Owner");
  },

  async "word-picker"(h) {
    // Keep Compass closed the whole scenario.
    h.equal(h.harness.overlay.isOpen(), false, "Compass starts closed");

    // Add a description to Parent so the picker displays paired word and description.
    await h.harness.extensionAPI.settings.set(
      "compass-words",
      JSON.stringify({
        version: 1,
        words: {
          parent: { label: "", description: "Broader topic or container", color: "", relation: true },
        },
      }),
    );

    // 1. No focused block -> shows toast and does not open picker.
    h.harness.host.roamApi.ui.setFocusedBlock(null);
    const openedNone = h.harness.overlay.openWordPicker();
    h.equal(openedNone, false, "picker does not open with no focused block");
    h.assert(Boolean(document.querySelector(".compass-roam-toast")), "toast shown when no block is focused");

    // Mount a fake Roam block textarea in document.body to anchor the picker.
    const textarea = document.createElement("textarea");
    textarea.className = "rm-block-input";
    textarea.style.position = "fixed";
    textarea.style.left = "120px";
    textarea.style.top = "90px";
    textarea.style.width = "420px";
    textarea.style.height = "34px";
    document.body.append(textarea);

    // 2. Empty block -> Enter writes "Friend:: " in place and focuses it.
    const emptyUid = h.harness.graph.addBlock("p-alpha", "");
    h.harness.host.roamApi.ui.setFocusedBlock(emptyUid, "main-win");
    textarea.value = "";
    textarea.focus();
    h.equal(h.harness.overlay.openWordPicker(), true, "picker opens with Compass closed");

    const pickerEl = document.querySelector(".compass-word-picker");
    h.assert(Boolean(pickerEl), "picker mounts in Roam document");
    h.assert(pickerEl.querySelectorAll(".compass-wp-group-label").length >= 4, "words are grouped by side");
    const parentItem = pickerEl.querySelector('.compass-wp-item[data-word="Parent"]');
    h.assert(Boolean(parentItem?.querySelector(".compass-wp-partner")?.textContent.includes("Child")), "row shows paired word");
    h.assert(
      Boolean(parentItem?.querySelector(".compass-wp-desc")?.textContent.includes("Broader topic")),
      "row shows description",
    );
    h.equal(pickerEl.querySelector('.compass-wp-item[data-word="BT_attrProject"]'), null, "read-only word omitted from picker");

    const wpInput = pickerEl.querySelector(".compass-wp-input");
    h.type(wpInput, "Friend");
    await h.wait(40);
    h.key("Enter");
    await h.wait(80);
    h.equal(document.querySelector(".compass-word-picker"), null, "picker closes after Enter");
    h.equal(h.harness.host.blockInfo(emptyUid)?.string, "Friend:: ", "empty block becomes Friend:: ");
    h.equal(h.harness.host.roamApi.ui.getLastFocusCall()?.selection?.start, "Friend:: ".length, "cursor placed at end");

    // 3. Non-empty block -> Enter adds a child block last under it.
    const taskUid = h.harness.graph.addBlock("p-alpha", "Review release notes");
    h.harness.host.roamApi.ui.setFocusedBlock(taskUid, "main-win");
    textarea.value = "Review release notes";
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(40);
    h.type(document.querySelector(".compass-wp-input"), "Up");
    await h.wait(40);
    h.key("Enter");
    await h.wait(80);
    const taskChildren = h.harness.host.sourceBlock(taskUid)?.children ?? [];
    h.equal(taskChildren.length, 1, "child block added under non-empty block");
    h.equal(taskChildren[0]?.string, "Up:: ", "child block text is Up:: ");
    h.equal(h.harness.host.roamApi.ui.getLastFocusCall()?.location?.["block-uid"], taskChildren[0]?.uid, "new child focused");

    // 4. Shift+Enter with existing attribute inside roam/meta:: -> focuses existing block.
    // Assign Status to Friends temporarily so it appears in the picker.
    await h.harness.extensionAPI.settings.set("compass-west", "Friend, Related, See also, Status");
    h.harness.host.roamApi.ui.setFocusedBlock("b-meta-summary", "main-win");
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(40);
    h.type(document.querySelector(".compass-wp-input"), "Status");
    await h.wait(40);
    h.key("Enter", { shiftKey: true });
    await h.wait(80);
    h.equal(
      h.harness.host.roamApi.ui.getLastFocusCall()?.location?.["block-uid"],
      "b-meta-status",
      "Shift+Enter focuses existing Status:: inside roam/meta::",
    );

    // 5. Shift+Enter without existing attribute on page WITH roam/meta:: -> creates inside roam/meta::.
    h.harness.host.roamApi.ui.setFocusedBlock("b-meta-summary", "main-win");
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(40);
    h.type(document.querySelector(".compass-wp-input"), "Friend");
    await h.wait(40);
    h.key("Enter", { shiftKey: true });
    await h.wait(80);
    const metaChildren = h.harness.host.sourceBlock("b-meta-wrap")?.children ?? [];
    h.assert(
      metaChildren.some((c) => c.string === "Friend:: "),
      "Shift+Enter creates Friend:: inside roam/meta:: when present",
    );

    // 6. Shift+Enter without existing attribute on page WITHOUT roam/meta:: -> creates last on page.
    const plainUid = h.harness.graph.addPage("Picker Target");
    const plainBlk = h.harness.graph.addBlock(plainUid, "Opening note");
    h.harness.host.roamApi.ui.setFocusedBlock(plainBlk, "main-win");
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(40);
    h.type(document.querySelector(".compass-wp-input"), "Parent");
    await h.wait(40);
    h.key("Enter", { shiftKey: true });
    await h.wait(80);
    const plainLastUid = h.harness.host.roamApi.ui.getLastFocusCall()?.location?.["block-uid"];
    h.equal(h.harness.host.blockInfo(plainLastUid)?.string, "Parent:: ", "Shift+Enter creates Parent:: last on page");

    // 7. Open picker and test Escape returns focus, then reopen for screenshot.
    h.harness.host.roamApi.ui.setFocusedBlock(taskUid, "main-win");
    textarea.value = "Review release notes";
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(40);
    h.key("ArrowDown");
    h.key("Escape");
    await h.wait(40);
    h.equal(document.querySelector(".compass-word-picker"), null, "Esc closes picker");
    h.equal(h.harness.host.roamApi.ui.getLastFocusCall()?.location?.["block-uid"], taskUid, "Esc returns focus to block");

    // Reopen picker for visual screenshot in light and dark themes.
    textarea.focus();
    h.harness.overlay.openWordPicker();
    await h.wait(60);
    h.equal(h.harness.overlay.isOpen(), false, "Compass remains closed while picker is shown");
  },
};

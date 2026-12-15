export const SCENARIOS = {
  async together(h) {
    // 1. Open a daily page (March 18th, 2026) and verify computed structural time links + period icons.
    await h.open("03-18-2026");
    h.equal(h.text(".compass-node-center .compass-node-title"), "March 18th, 2026", "opens on daily page March 18th, 2026");

    const weekNode = h.q('.compass-node[data-uid="p-week-2026-w12"]');
    const weekEdge = h.q('.compass-edge[data-uid="p-week-2026-w12"]');
    h.assert(Boolean(weekNode?.querySelector(".bp3-icon-timeline-events")), "week page uses timeline-events icon via parsePeriodTitle");
    h.equal(weekEdge?.dataset.style, "structural", "computed week link draws as structural edge");
    h.equal(weekEdge?.querySelector(".compass-edge-label")?.textContent?.trim(), "Week", "week edge carries D label");

    const prevEdge = h.q('.compass-edge[data-uid="03-12-2026"]');
    h.equal(prevEdge?.dataset.style, "structural", "skip-empty-days edge draws as structural edge");
    h.equal(prevEdge?.querySelector(".compass-edge-label")?.textContent?.trim(), "6 days earlier", "skip-empty-days edge carries D label");

    const yearAgoEdge = h.q('.compass-edge[data-uid="03-18-2025"]');
    h.equal(yearAgoEdge?.dataset.style, "structural", "A year ago edge draws as structural edge");
    h.equal(yearAgoEdge?.querySelector(".compass-edge-label")?.textContent?.trim(), "A year ago", "A year ago edge carries D label");

    // Daily page context menu -> "Link to previous day with notes…" opens the real Add popover.
    h.contextmenu(".compass-node-center");
    await h.wait(40);
    const linkPrevItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item")
      .find((el) => el.textContent.trim() === "Link to previous day with notes…");
    h.assert(Boolean(linkPrevItem), "daily page menu offers Link to previous day with notes…");
    h.click(linkPrevItem);
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-add-pop.compass-panel:not([hidden])")), "Link to previous day opens real Add popover with shared panel class");
    h.equal(h.text(".compass-add-owner"), "March 18th, 2026", "Add popover owner prefilled with centered daily page");
    h.equal(h.text(".compass-add-target"), "March 12th, 2026", "Add popover target prefilled with nearest earlier day");
    h.equal(h.q(".compass-add-word")?.dataset.side, "west", "Add popover side prefilled as west");
    h.key("Escape");
    await h.wait(40);

    // 2. Open calendar (shared panel class), visit March 27 to check single checkbox task icon, then jump to March 24.
    h.click(".compass-calendar-btn");
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-calendar-pop.compass-panel:not([hidden])")), "calendar popover opens with shared panel class");
    h.click('.compass-cal-day[data-uid="03-27-2026"]');
    await h.wait(350);
    h.equal(h.text(".compass-node-center .compass-node-title"), "March 27th, 2026", "calendar navigates to March 27th, 2026");

    const todoNode = h.q('.compass-node[data-uid="b-rem-todo-1"]');
    h.assert(Boolean(todoNode), "reminder task appears on March 27");
    h.equal(todoNode.querySelectorAll(".bp3-icon").length, 1, "task node shows exactly one icon (no duplicate icon + task mark)");
    h.assert(Boolean(todoNode.querySelector(".compass-node-icon.compass-task-icon.bp3-icon-square")), "task checkbox sits in E node icon slot");

    // Go to March 24th, 2026 via calendar.
    h.click(".compass-calendar-btn");
    await h.wait(50);
    h.click('.compass-cal-day[data-uid="03-24-2026"]');
    await h.wait(350);
    h.equal(h.text(".compass-node-center .compass-node-title"), "March 24th, 2026", "calendar navigates to March 24th, 2026");

    // 3. Give "Friend" a description in Relation words so the Add popover reads it via words.describe().
    h.features("words").open({ word: "Friend" });
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-words-panel.compass-panel:not([hidden])")), "Relation words panel uses shared panel class");
    const friendChevron = h.q('tr.compass-words-row[data-word="Friend"] .compass-words-chevron');
    h.assert(
      Boolean(friendChevron?.classList?.contains("bp3-icon-chevron-right") || friendChevron?.classList?.contains("bp3-icon-chevron-down")),
      "Relation words row chevron uses Blueprint icon instead of text glyph",
    );
    h.click('tr.compass-words-row[data-word="Friend"] .compass-words-toggle');
    await h.wait(40);
    const descInput = h.q('tr.compass-words-detail-row[data-word="Friend"] .compass-words-desc-input');
    h.type(descInput, "Peer note with mutual context");
    descInput.dispatchEvent(new Event("change", { bubbles: true }));
    await h.wait(60);
    h.key("Escape");
    await h.wait(40);

    // 4. Open Add popover from west +, verify Friend tooltip from Relation words, create New word "Buddy".
    h.click(".compass-zone-add-west");
    await h.wait(50);
    const friendChip = h.q('.compass-add-chip[data-word="Friend"]');
    h.assert(Boolean(friendChip), "west Add popover shows Friend chip");
    h.equal(friendChip.dataset.side, "west", "Add popover chip carries side attribute for side hue");
    h.assert(
      (friendChip.title || "").includes("Peer note with mutual context"),
      "Add popover chip tooltip reads description from Relation words",
    );
    h.click(friendChip);
    await h.wait(30);
    h.assert(
      (h.q(".compass-add-word")?.title || "").includes("Peer note with mutual context"),
      "picking Friend propagates description tooltip to sentence word",
    );

    // Create a new word "Buddy" inline and confirm it immediately appears in Relation words panel.
    h.click(".compass-add-new-word-btn");
    await h.wait(30);
    h.type(".compass-add-new-name", "Buddy");
    h.click(".compass-add-new-submit");
    await h.wait(120);
    h.equal(h.text(".compass-add-word"), "Buddy", "New word Buddy selected in Add popover");

    h.features("words").open({});
    await h.wait(60);
    const buddyRow = h.q('tr.compass-words-row[data-word="Buddy"]');
    h.assert(Boolean(buddyRow), "new word created in Add popover appears in Relation words panel at once");
    h.equal(
      buddyRow?.querySelector('.compass-words-chip-active')?.dataset.side,
      "friends",
      "new word Buddy sits on Friends in Relation words panel",
    );
    h.key("Escape");
    await h.wait(40);

    // 5. Write relation with "Buddy" to Project Beta "In today's note" and verify edge in side hue + label.
    h.click(".compass-zone-add-west");
    await h.wait(50);
    h.click('.compass-add-chip[data-word="Buddy"]');
    await h.wait(30);
    h.type(".compass-add-input", "Project Beta");
    await h.wait(50);
    const betaResult = h.q('.compass-add-results .compass-result[data-uid="p-beta"]');
    h.assert(Boolean(betaResult), "target search lists Project Beta");
    h.assert(Boolean(betaResult?.querySelector(".compass-type-icon")), "Add popover search result shows E type icon");
    h.click('.compass-add-seg-btn[data-where="today"]');
    await h.wait(30);
    h.click(".compass-add-submit");
    await h.wait(350);

    const betaNode = h.q('.compass-node[data-uid="p-beta"]');
    const betaEdge = h.q('.compass-edge[data-uid="p-beta"]');
    h.assert(Boolean(betaNode), "Project Beta appears on March 24 map after writing In today's note");
    h.equal(betaNode?.dataset.zone, "west", "Project Beta sits on west side");
    h.equal(betaEdge?.dataset.style, "typed", "new Buddy edge is typed");
    h.equal(betaEdge?.dataset.side, "west", "new Buddy edge carries west side hue");
    h.equal(betaEdge?.querySelector(".compass-edge-label")?.textContent?.trim(), "Buddy", "new edge carries Buddy label");

    // Verify block actually landed on today's daily page under [[March 24th, 2026]].
    const todayUid = h.harness.host.dailyPage(new Date())?.uid;
    const todayPage = h.harness.graph.pages.find((p) => p.uid === todayUid);
    const proxyBlock = todayPage?.children?.find((b) => b.string === "[[March 24th, 2026]]");
    const attrBlock = proxyBlock?.children?.find((b) => b.string.startsWith("Buddy::"));
    h.assert(Boolean(attrBlock && attrBlock.string.includes("[[Project Beta]]")), "relation written In today's note under [[March 24th, 2026]]");

    // 6. Open Project Alpha where Owner:: [[Jane]] is unassigned (south), assign Friends from "Why is this here?" and see Jane move west.
    await h.open("p-alpha");
    h.equal(h.q('.compass-node[data-uid="p-jane"]')?.dataset.zone, "south", "unassigned Owner puts Jane on south initially");
    h.contextmenu('.compass-node[data-uid="p-jane"]');
    await h.wait(40);
    const whyItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item")
      .find((el) => el.textContent.trim() === "Why is this here?");
    h.assert(Boolean(whyItem), "Jane menu has Why is this here?");
    h.click(whyItem);
    await h.wait(50);
    const assignBtn = h.qa(".compass-details:not([hidden]) button")
      .find((el) => el.textContent.trim() === "Assign side…");
    h.assert(Boolean(assignBtn), "Why is this here? shows Assign side… for unassigned word Owner");
    h.click(assignBtn);
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-words-assign-pop.compass-panel:not([hidden])")), "inline assign popover uses shared panel class");
    h.click('.compass-words-assign-row[data-word="Owner"] .compass-words-chip[data-side="friends"]');
    await h.wait(350);

    h.equal(h.q('.compass-node[data-uid="p-jane"]')?.dataset.zone, "west", "Jane moved from south to west after assigning Owner to Friends");
    h.equal(h.q('.compass-edge[data-uid="p-jane"]')?.dataset.side, "west", "Jane edge updated to west side hue");
  },
};

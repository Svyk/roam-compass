function edgeLabelFor(h, uid) {
  const edge = h.qa(`.compass-edge[data-uid="${uid}"]`).find((el) => el.querySelector(".compass-edge-label"));
  return edge?.querySelector(".compass-edge-label")?.textContent?.trim() ?? "";
}

export const SCENARIOS = {
  async calendar(h) {
    // 1. Open on March 18th, 2026 (gap of 6 days on both sides, week + month parents, A year ago).
    await h.open("03-18-2026");

    // Verify calendar trigger button at start of pins row.
    const calBtn = h.q(".compass-pins .compass-calendar-btn");
    h.assert(Boolean(calBtn), "calendar button appears in pins row");
    h.equal(calBtn.getAttribute("aria-label"), "Calendar", "calendar button has accessible name Calendar");
    h.assert(Boolean(calBtn.querySelector(".bp3-icon.bp3-icon-calendar")), "calendar button uses Blueprint calendar icon");
    h.equal(h.q(".compass-pins").firstElementChild, calBtn, "calendar button sits at the start of the pins row");

    // Verify west/east skip-empty-days neighbors, labels, week & month parents, and A year ago.
    h.equal(h.text('.compass-node[data-uid="03-12-2026"] .compass-node-title'), "March 12th, 2026", "west neighbor skips empty days to March 12");
    h.equal(edgeLabelFor(h, "03-12-2026"), "6 days earlier", "west edge label says 6 days earlier");
    h.equal(h.text('.compass-node[data-uid="03-24-2026"] .compass-node-title'), "March 24th, 2026", "east neighbor skips empty days to March 24");
    h.equal(edgeLabelFor(h, "03-24-2026"), "6 days later", "east edge label says 6 days later");
    h.assert(!h.q('.compass-node[data-uid="03-17-2026"]'), "empty adjacent March 17 is skipped");
    h.assert(!h.q('.compass-node[data-uid="03-19-2026"]'), "empty adjacent March 19 is skipped");

    h.equal(h.q('.compass-node[data-uid="p-week-2026-w12"]')?.dataset.zone, "north", "week page is a parent");
    h.equal(edgeLabelFor(h, "p-week-2026-w12"), "Week", "week parent labelled Week");
    h.equal(h.q('.compass-node[data-uid="p-month-2026-03"]')?.dataset.zone, "north", "month page is a parent");
    h.equal(edgeLabelFor(h, "p-month-2026-03"), "Month", "month parent labelled Month");

    h.equal(h.q('.compass-node[data-uid="03-18-2025"]')?.dataset.zone, "west", "same date last year is a friend");
    h.equal(edgeLabelFor(h, "03-18-2025"), "A year ago", "same date last year labelled A year ago");

    // Verify "Why is this here?" explains computed link in one line and offers no Unlink/Flip/Move.
    const prevNode = h.q('.compass-node[data-uid="03-12-2026"]');
    h.contextmenu(prevNode);
    await h.wait(40);
    const menuItems = h.qa(".compass-menu:not([hidden]) .compass-menu-item").map((el) => el.textContent.trim());
    h.assert(!menuItems.some((t) => t.startsWith("Move to") || t.startsWith("Unlink") || t.startsWith("Flip")), "computed day link offers no Move/Unlink/Flip");
    const whyItem = h.qa(".compass-menu:not([hidden]) .compass-menu-item").find((el) => el.textContent.trim() === "Why is this here?");
    h.click(whyItem);
    await h.wait(40);
    h.assert(
      h.text(".compass-details-list").includes("Nearest earlier day with notes"),
      "Why is this here? explains nearest earlier day with notes",
    );
    h.key("Escape");
    await h.wait(30);

    // 2. Open calendar via Alt+C, verify 1-pull_many / 0-query bound, dots (filled & hollow), and centered highlight.
    h.harness.host.roamApi.resetCounts();
    h.key("c", { altKey: true });
    await h.wait(50);
    h.assert(Boolean(h.q(".compass-calendar-pop:not([hidden])")), "Alt+C opens calendar popover");
    h.equal(h.harness.host.roamApi.counts.q, 0, "opening calendar runs 0 queries");
    h.equal(h.harness.host.roamApi.counts.pull, 0, "opening calendar runs 0 single pulls");
    h.equal(h.harness.host.roamApi.counts.pull_many, 1, "opening calendar runs exactly 1 pull_many");
    h.equal(h.text(".compass-cal-month"), "March 2026", "calendar opens on centered day's month");
    h.equal(h.q('.compass-cal-day[data-uid="03-18-2026"]')?.dataset.centered, "true", "centered day is filled");
    h.equal(h.q('.compass-cal-day[data-uid="03-18-2026"]')?.dataset.state, "content", "day with content has filled dot");
    h.equal(h.q('.compass-cal-day[data-uid="03-12-2026"]')?.dataset.state, "content", "March 12 has filled dot");
    h.equal(h.q('.compass-cal-day[data-uid="03-27-2026"]')?.dataset.state, "mentions", "future reminder-only day has hollow dot");
    h.equal(h.q('.compass-cal-day[data-uid="03-17-2026"]')?.dataset.state, "empty", "empty day has no dot");

    // Verify PageDown changes month in 1 pull_many / 0 queries, then PageUp returns to March 2026.
    h.harness.host.roamApi.resetCounts();
    h.key("PageDown");
    await h.wait(40);
    h.equal(h.text(".compass-cal-month"), "April 2026", "PageDown advances to next month");
    h.equal(h.harness.host.roamApi.counts.q, 0, "month change runs 0 queries");
    h.equal(h.harness.host.roamApi.counts.pull, 0, "month change runs 0 single pulls");
    h.equal(h.harness.host.roamApi.counts.pull_many, 1, "month change runs exactly 1 pull_many");
    h.key("PageUp");
    await h.wait(40);
    h.equal(h.text(".compass-cal-month"), "March 2026", "PageUp returns to March 2026");

    // Esc closes calendar and returns focus to the calendar button.
    h.key("Escape");
    await h.wait(40);
    h.assert(Boolean(h.q(".compass-calendar-pop[hidden]")), "Esc closes calendar popover");
    h.equal(h.focused(), h.q(".compass-calendar-btn"), "Esc returns focus to calendar button");

    // Re-open, click a missing day (March 20) -> confirm chip without silent page creation, then cancel.
    const createsBefore = h.calls("createPage").length;
    h.click(".compass-calendar-btn");
    await h.wait(40);
    h.click('.compass-cal-day[data-uid="03-20-2026"]');
    await h.wait(40);
    h.assert(Boolean(h.q(".compass-pins .compass-pin-confirm")), "clicking missing day opens inline confirm");
    h.equal(h.text(".compass-pin-confirm-text"), "Create [[March 20th, 2026]]?", "confirm names missing daily page");
    h.equal(h.calls("createPage").length, createsBefore, "missing day is not created before confirm");
    h.click(".compass-pin-confirm-cancel");
    await h.wait(40);

    // Open calendar, click month title ("March 2026") -> centers March 2026 with year parent and week/day children.
    h.click(".compass-calendar-btn");
    await h.wait(40);
    h.click(".compass-cal-month");
    await h.wait(350);
    h.equal(h.text(".compass-node-center .compass-node-title"), "March 2026", "clicking month title centers March 2026");
    h.equal(h.q('.compass-node[data-uid="p-year-2026"]')?.dataset.zone, "north", "month page shows year parent");

    // Re-open on March 18th, open calendar with Alt+C, move by keyboard to March 27 -> Enter centers March 27.
    await h.open("03-18-2026");
    h.key("c", { altKey: true });
    await h.wait(40);
    h.key("ArrowDown");
    h.key("ArrowRight");
    h.key("ArrowRight");
    h.equal(h.focused()?.dataset?.uid, "03-27-2026", "arrow keys move calendar focus to March 27");
    h.key("Enter");
    await h.wait(350);

    h.assert(Boolean(h.q(".compass-calendar-pop[hidden]")), "Enter closes calendar popover");
    h.equal(h.text(".compass-node-center .compass-node-title"), "March 27th, 2026", "Enter centers March 27");

    // 3. Check reminders on the future day: 2 open tasks visible without TODO macro, done task hidden by default.
    const todo1El = h.q('.compass-node[data-uid="b-rem-todo-1"]');
    const todo2El = h.q('.compass-node[data-uid="b-rem-todo-2"]');
    h.assert(Boolean(todo1El), "Due on:: task appears on March 27");
    h.assert(Boolean(todo2El), "BT_attrDue:: task appears on March 27");
    h.equal(todo1El.dataset.task, "todo", "Due on task has data-task=todo");
    h.equal(todo2El.dataset.task, "todo", "BT_attrDue task has data-task=todo");
    h.equal(h.text(todo1El.querySelector(".compass-node-title")), "Send the revised sketch", "TODO macro stripped from label");
    h.equal(h.text(todo2El.querySelector(".compass-node-title")), "Review color proofs", "BT_attrDue task label stripped");
    h.assert(Boolean(todo1El.querySelector(".bp3-icon.bp3-icon-square")), "open task renders square icon");
    h.assert(!h.q('.compass-node[data-uid="b-rem-done-1"]'), "done task is hidden when compass-done-tasks is off");

    // Turn compass-done-tasks ON -> done task appears with tick icon.
    await h.setting("compass-done-tasks", true);
    const doneEl = h.q('.compass-node[data-uid="b-rem-done-1"]');
    h.assert(Boolean(doneEl), "done task appears when compass-done-tasks is turned on");
    h.equal(doneEl.dataset.task, "done", "done task has data-task=done");
    h.equal(h.text(doneEl.querySelector(".compass-node-title")), "Draft initial outline", "DONE macro stripped from label");
    h.assert(Boolean(doneEl.querySelector(".bp3-icon.bp3-icon-tick")), "done task renders tick icon");

    // 4. Re-open on March 18th and open the calendar popover so the screenshot captures both
    //    the gap-labelled time map (Week, Month, 6 days earlier/later, A year ago) AND the calendar popover with filled & hollow dots.
    await h.open("03-18-2026");
    h.click(".compass-calendar-btn");
    await h.wait(60);
    h.assert(Boolean(h.q(".compass-calendar-pop:not([hidden])")), "calendar open for screenshot");
  },
};

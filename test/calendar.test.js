import assert from "node:assert/strict";
import test from "node:test";

import { createLifecycle } from "../src/lifecycle.js";
import {
  dayLabel,
  formatDayUid,
  monthGrid,
  nearestWithContent,
  parseDayUid,
  shiftDayUid,
  yearAgoUid,
} from "../src/model/calendar.js";
import { buildNeighborhood, modelSettings } from "../src/model/neighborhood.js";
import { createCalendar } from "../src/view/features/calendar.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

// ---- 1. Pure calendar model ----

test("monthGrid covers the month in 7-day weeks with correct week numbers for Monday and Sunday starts", () => {
  // February 2026 starts on Sunday Feb 1 and ends on Saturday Feb 28:
  // Sunday start -> exactly 4 rows; Monday start -> 5 rows (starts Mon Jan 26).
  const febSun = monthGrid(2026, 2, { weekStart: "sunday" });
  assert.equal(febSun.length, 4);
  assert.equal(febSun[0].days[0].uid, "02-01-2026");
  assert.equal(febSun[0].days[0].inMonth, true);
  assert.equal(febSun[3].days[6].uid, "02-28-2026");
  assert.equal(febSun[0].week, 6);

  const febMon = monthGrid(2026, 2, { weekStart: "monday" });
  assert.equal(febMon.length, 5);
  assert.equal(febMon[0].days[0].uid, "01-26-2026");
  assert.equal(febMon[0].days[0].inMonth, false);
  assert.equal(febMon[0].days[6].uid, "02-01-2026");
  assert.equal(febMon[0].days[6].inMonth, true);
  assert.equal(febMon[0].week, 5);
  assert.equal(febMon[4].days[6].uid, "03-01-2026");
  assert.equal(febMon[4].days[6].inMonth, false);

  // Leap February 2024 includes 02-29-2024
  const feb2024 = monthGrid(2024, 2, { weekStart: "monday" });
  const all2024 = feb2024.flatMap((w) => w.days).filter((d) => d.inMonth);
  assert.equal(all2024.length, 29);
  assert.equal(all2024[28].uid, "02-29-2024");

  // January 2027 starts on Friday Jan 1 (ISO week 53 of 2026)
  const jan2027 = monthGrid(2027, 1, { weekStart: "monday" });
  assert.equal(jan2027[0].week, 53);
  assert.equal(jan2027[0].weekYear, 2026);
  assert.equal(jan2027[1].week, 1);
  assert.equal(jan2027[1].weekYear, 2027);
});

test("dayLabel formats Yesterday, Tomorrow, N days earlier/later, and A year ago", () => {
  assert.equal(dayLabel("03-18-2026", "03-17-2026"), "Yesterday");
  assert.equal(dayLabel("03-18-2026", "03-19-2026"), "Tomorrow");
  assert.equal(dayLabel("03-18-2026", "03-13-2026"), "5 days earlier");
  assert.equal(dayLabel("03-18-2026", "03-30-2026"), "12 days later");
  assert.equal(dayLabel("03-18-2026", "03-18-2025"), "A year ago");
  // Leap-year span (366 days between 2024-03-01 and 2025-03-01)
  assert.equal(dayLabel(new Date(2025, 2, 1), new Date(2024, 2, 1)), "A year ago");
  // Month and year boundary
  assert.equal(dayLabel("01-01-2026", "12-31-2025"), "Yesterday");
  assert.equal(dayLabel("12-31-2025", "01-01-2026"), "Tomorrow");
  assert.equal(dayLabel("03-01-2024", "02-29-2024"), "Yesterday");
  assert.equal(dayLabel("03-18-2026", "03-18-2026"), "");
});

test("parseDayUid, shiftDayUid, yearAgoUid, and nearestWithContent handle boundaries and leap days", () => {
  assert.equal(parseDayUid("02-29-2024")?.getDate(), 29);
  assert.equal(parseDayUid("02-29-2026"), null);
  assert.equal(parseDayUid("not-a-day"), null);
  assert.equal(formatDayUid(new Date(2026, 2, 18)), "03-18-2026");
  assert.equal(shiftDayUid("03-01-2024", -1), "02-29-2024");
  assert.equal(shiftDayUid("02-28-2026", 1), "03-01-2026");
  assert.equal(yearAgoUid("03-18-2026"), "03-18-2025");
  assert.equal(yearAgoUid("02-29-2024"), null);

  const present = new Set(["03-12-2026", "03-24-2026"]);
  assert.equal(nearestWithContent("03-18-2026", "previous", (u) => present.has(u)), "03-12-2026");
  assert.equal(nearestWithContent("03-18-2026", "next", (u) => present.has(u)), "03-24-2026");
  assert.equal(nearestWithContent("03-18-2026", "previous", (u) => present.has(u), { maxDays: 3 }), null);
});

// ---- 2. Host dayStates, nearestDay, and snapshot.days API-call bounds ----

test("host.dayStates returns content and mentions presence in one pull_many and zero queries for a whole month", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph);
  const weeks = monthGrid(2026, 3, { weekStart: "monday" });
  const uids = weeks.flatMap((w) => w.days.map((d) => d.uid));

  host.roamApi.resetCounts();
  const states = host.dayStates(uids);
  assert.equal(host.roamApi.counts.q, 0, "dayStates must run 0 datalog queries");
  assert.equal(host.roamApi.counts.pull, 0, "dayStates must run 0 single pulls");
  assert.equal(host.roamApi.counts.pull_many, 1, "dayStates must cost exactly 1 pull_many for a whole month");

  assert.equal(states["03-18-2026"].content, 1);
  assert.equal(states["03-17-2026"].content, 0);
  assert.equal(states["03-17-2026"].mentions, 0);
  // 03-27-2026 has 0 content blocks, 3 reminder attribute blocks referencing it (capped presence mark = 1)
  assert.equal(states["03-27-2026"].content, 0);
  assert.equal(states["03-27-2026"].mentions, 1);

  // Calling dayStates with a 7-day slice vs a 42-day month grid uses the exact same 1 pull_many.
  host.roamApi.resetCounts();
  host.dayStates(uids.slice(0, 7));
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
});

test("host.nearestDay searches in 31-day windows via pull_many with zero queries for 1-day, 40-day, and empty gaps", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  // Add isolated test dates in 2020 so nothing else interferes
  graph.addPage("June 1st, 2020", { uid: "06-01-2020" });
  graph.addBlock("06-01-2020", "Anchor day");
  graph.addPage("May 31st, 2020", { uid: "05-31-2020" });
  graph.addBlock("05-31-2020", "1 day earlier");
  graph.addPage("July 11th, 2020", { uid: "07-11-2020" });
  graph.addBlock("07-11-2020", "40 days later");
  // Isolated day in 2015 with no neighbors within 372 days
  graph.addPage("January 15th, 2015", { uid: "01-15-2015" });
  graph.addBlock("01-15-2015", "Alone");

  const host = createFakeHost(graph);

  // Gap of 1 day -> 1 window pull_many + 1 page meta pull, 0 queries
  host.roamApi.resetCounts();
  const oneDay = host.nearestDay("06-01-2020", "previous");
  assert.equal(oneDay?.uid, "05-31-2020");
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 1 });

  // Gap of 40 days -> 2 window pull_many calls (window 1: 1..31, window 2: 32..62) + 1 page meta pull, 0 queries
  host.roamApi.resetCounts();
  const fortyDays = host.nearestDay("06-01-2020", "next");
  assert.equal(fortyDays?.uid, "07-11-2020");
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 2 });

  // No result -> stops at 12 window pull_many calls, 0 queries, 0 single pulls
  host.roamApi.resetCounts();
  const none = host.nearestDay("01-15-2015", "previous");
  assert.equal(none, null);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 12 });
});

test("snapshot.days stays within the API-call bound on daily, today-like, isolated, week, month, year, and ordinary pages", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  graph.addPage("Plain Page", { uid: "p-plain-bench" });
  graph.addBlock("p-plain-bench", "Just a plain note");
  // Today-like page: yesterday has notes, forward has none (common case)
  graph.addPage("December 14th, 2026", { uid: "12-14-2026" });
  graph.addBlock("12-14-2026", "Yesterday's notes");
  // Worst-case daily page with NO neighbors in 372 days on either side
  graph.addPage("January 15th, 2012", { uid: "01-15-2012" });
  graph.addBlock("01-15-2012", "Isolated day");

  for (const harcs of [false, true]) {
    const host = createFakeHost(graph, { harcs });
    const settings = modelSettings({});

    // Baseline: ordinary page with 1 plain block
    host.roamApi.resetCounts();
    const plainSnap = host.snapshot("p-plain-bench", settings);
    const baseline = { ...host.roamApi.counts };
    assert.equal(plainSnap.days, null);
    assert.deepEqual(baseline, { q: 2, pull: 2, pull_many: 1 });

    // Daily page with content within 31 days on both sides: 1 window + day meta + period meta = 3 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    const dailySnap = host.snapshot("03-18-2026", settings);
    assert.equal(host.roamApi.counts.q, baseline.q, `daily page adds 0 q calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull, baseline.pull, `daily page adds 0 pull calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 3, `daily page within 31d adds 3 pull_many calls (harcs=${harcs})`);
    assert.equal(dailySnap.days.previous?.uid, "03-17-2026");
    assert.equal(dailySnap.days.next?.uid, "03-19-2026");
    assert.equal(dailySnap.days.previousWithContent?.uid, "03-12-2026");
    assert.equal(dailySnap.days.nextWithContent?.uid, "03-24-2026");
    assert.equal(dailySnap.days.week?.title, "2026-W12");
    assert.equal(dailySnap.days.month?.title, "March 2026");
    assert.equal(dailySnap.days.year?.title, "2026");
    assert.equal(dailySnap.days.yearAgo?.uid, "03-18-2025");

    // Today's page (yesterday has content, forward search finds nothing): exactly 3 window pull_many + day meta + period meta = 5 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    const todaySnap = host.snapshot("12-15-2026", settings);
    assert.equal(host.roamApi.counts.q, baseline.q, `today page adds 0 q calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull, baseline.pull, `today page adds 0 pull calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 5, `today page adds 5 pull_many calls: 3 windows + 2 meta (harcs=${harcs})`);
    assert.equal(todaySnap.days.previousWithContent?.uid, "12-14-2026");
    assert.equal(todaySnap.days.nextWithContent, null);

    // Worst-case isolated daily page: at most 3 windows + 2 meta = 5 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    host.snapshot("01-15-2012", settings);
    assert.equal(host.roamApi.counts.q, baseline.q, `isolated daily page adds 0 q calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull, baseline.pull, `isolated daily page adds 0 pull calls (harcs=${harcs})`);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 5, `isolated daily page adds 5 pull_many calls (harcs=${harcs})`);

    // Week page: 1 child presence + 1 page meta = 2 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    const weekSnap = host.snapshot("p-week-2026-w12", settings);
    assert.equal(host.roamApi.counts.q, baseline.q);
    assert.equal(host.roamApi.counts.pull, baseline.pull);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 2);
    assert.deepEqual(weekSnap.days.days.map((d) => d.uid), ["03-18-2026"]);

    // Month page: 1 title meta + 1 child presence + 1 day meta = 3 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    const monthSnap = host.snapshot("p-month-2026-03", settings);
    assert.equal(host.roamApi.counts.q, baseline.q);
    assert.equal(host.roamApi.counts.pull, baseline.pull);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 3);
    assert.equal(monthSnap.days.year?.title, "2026");
    assert.deepEqual(monthSnap.days.weeks.map((w) => w.title), ["2026-W12"]);
    assert.deepEqual(monthSnap.days.days.map((d) => d.uid), ["03-12-2026", "03-18-2026", "03-24-2026"]);

    // Year page: 1 title meta = 1 extra pull_many, 0 extra q/pull
    host.roamApi.resetCounts();
    const yearSnap = host.snapshot("p-year-2026", settings);
    assert.equal(host.roamApi.counts.q, baseline.q);
    assert.equal(host.roamApi.counts.pull, baseline.pull);
    assert.equal(host.roamApi.counts.pull_many - baseline.pull_many, 1);
    assert.deepEqual(yearSnap.days.months.map((m) => m.title), ["March 2026"]);
  }
});

// ---- 3. Neighborhood time navigation & precedence ----

test("buildNeighborhood places daily, week, month, and year time neighbors with labels and structural evidence", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph);
  const snap = host.snapshot("03-18-2026", modelSettings({}));

  // Skip empty days ON, On this day ON
  const hood = buildNeighborhood(snap, modelSettings({ skipEmptyDays: true, onThisDay: true }));
  const byUid = Object.fromEntries(hood.nodes.map((n) => [n.uid, n]));

  assert.equal(byUid["03-12-2026"]?.zone, "west");
  assert.equal(byUid["03-12-2026"]?.label, "6 days earlier");
  assert.equal(byUid["03-12-2026"]?.style, "structural");
  assert.equal(byUid["03-12-2026"]?.writable, null);
  assert.equal(byUid["03-17-2026"], undefined, "empty adjacent day skipped");

  assert.equal(byUid["03-24-2026"]?.zone, "east");
  assert.equal(byUid["03-24-2026"]?.label, "6 days later");
  assert.equal(byUid["03-24-2026"]?.writable, null);
  assert.equal(byUid["03-19-2026"], undefined, "empty adjacent day skipped");

  assert.equal(byUid["p-week-2026-w12"]?.zone, "north");
  assert.equal(byUid["p-week-2026-w12"]?.label, "Week");
  assert.equal(byUid["p-month-2026-03"]?.zone, "north");
  assert.equal(byUid["p-month-2026-03"]?.label, "Month");

  assert.equal(byUid["03-18-2025"]?.zone, "west");
  assert.equal(byUid["03-18-2025"]?.label, "A year ago");
  assert.equal(byUid["03-18-2025"]?.writable, null);

  // Skip empty days OFF -> strict adjacent days, On this day OFF -> no yearAgo
  const strict = buildNeighborhood(snap, modelSettings({ skipEmptyDays: false, onThisDay: false }));
  const strictByUid = Object.fromEntries(strict.nodes.map((n) => [n.uid, n]));
  assert.equal(strictByUid["03-17-2026"]?.zone, "west");
  assert.equal(strictByUid["03-19-2026"]?.zone, "east");
  assert.equal(strictByUid["03-12-2026"], undefined);
  assert.equal(strictByUid["03-18-2025"], undefined);

  // Month page: year parent, weeks then days in date order
  const monthSnap = host.snapshot("p-month-2026-03", modelSettings({}));
  const monthHood = buildNeighborhood(monthSnap, modelSettings({}));
  const north = monthHood.nodes.filter((n) => n.zone === "north");
  const south = monthHood.nodes.filter((n) => n.zone === "south");
  assert.deepEqual(north.map((n) => n.title), ["2026"]);
  assert.deepEqual(
    south.map((n) => n.uid),
    ["p-week-2026-w12", "03-12-2026", "03-18-2026", "03-24-2026"],
    "month children are weeks first, then days in chronological order",
  );
});

test("typed relation beats computed structural time link between the same two pages", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  graph.addBlock("03-18-2026", "Challenger:: [[March 12th, 2026]]");
  const host = createFakeHost(graph);
  const snap = host.snapshot("03-18-2026", modelSettings({}));
  const hood = buildNeighborhood(snap, modelSettings({}));
  const march12 = hood.nodes.find((n) => n.uid === "03-12-2026");
  assert.equal(march12?.zone, "east");
  assert.equal(march12?.style, "typed");
  assert.equal(march12?.label, "Challenger");
  assert.ok(march12?.writable, "typed relation remains writable");
});

// ---- 4. Reminders & task state ----

test("reminders on a future day appear as task block nodes without TODO macro and respect compass-done-tasks in both modes", () => {
  for (const harcs of [false, true]) {
    const graph = createGraph(new Date(2026, 11, 15));
    const host = createFakeHost(graph, { harcs });
    const snap = host.snapshot("03-27-2026", modelSettings({}));

    // Default: doneTasks off -> only 2 open tasks, both on north (unassigned incoming -> inverse of child = parent)
    const hoodOff = buildNeighborhood(snap, modelSettings({ doneTasks: false }));
    const blockNodesOff = hoodOff.nodes.filter((n) => n.kind === "block");
    assert.equal(blockNodesOff.length, 2, `expected 2 open tasks (harcs=${harcs})`);
    const todo1 = blockNodesOff.find((n) => n.uid === "b-rem-todo-1");
    const todo2 = blockNodesOff.find((n) => n.uid === "b-rem-todo-2");
    assert.equal(todo1?.title, "Send the revised sketch");
    assert.equal(todo1?.task, "todo");
    assert.equal(todo1?.zone, "north");
    assert.equal(todo2?.title, "Review color proofs");
    assert.equal(todo2?.task, "todo");
    assert.equal(todo2?.zone, "north");
    assert.equal(hoodOff.nodes.find((n) => n.uid === "b-rem-done-1"), undefined, "done task hidden when off");

    // Assign Due on to friend -> Due on tasks move to west while BT_attrDue stays north
    const hoodAssigned = buildNeighborhood(snap, modelSettings({ friend: "Friend, Due on", doneTasks: false }));
    assert.equal(hoodAssigned.nodes.find((n) => n.uid === "b-rem-todo-1")?.zone, "west");
    assert.equal(hoodAssigned.nodes.find((n) => n.uid === "b-rem-todo-2")?.zone, "north");

    // doneTasks on -> done task appears with task: "done" and label without DONE macro
    const hoodOn = buildNeighborhood(snap, modelSettings({ doneTasks: true }));
    const done1 = hoodOn.nodes.find((n) => n.uid === "b-rem-done-1");
    assert.ok(done1, `done task should show when doneTasks is on (harcs=${harcs})`);
    assert.equal(done1.title, "Draft initial outline");
    assert.equal(done1.task, "done");
    assert.equal(done1.zone, "north");
  }
});

// ---- 5 & 6. Calendar feature API-call bound and Link to day with notes menu ----

test("calendar feature nodeMenu hides link items without add feature and invokes add.open with stub feature", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph);
  const snap = host.snapshot("03-18-2026", modelSettings({}));
  const opened = [];
  let addFeature = null;

  const cal = createCalendar({
    host,
    features: {
      get: (name) => (name === "add" ? addFeature : null),
    },
    state: {
      current: "03-18-2026",
      snapshot: snap,
      hood: { center: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" } },
      settings: { calendar: true, weekStart: "monday" },
    },
    titleOf: (uid) => (uid === "03-18-2026" ? "March 18th, 2026" : ""),
  });

  // Without add feature: both items hidden
  assert.deepEqual(cal.nodeMenu("03-18-2026", undefined), []);
  assert.deepEqual(cal.nodeMenu("03-12-2026", { uid: "03-12-2026", kind: "page", title: "March 12th, 2026" }), []);

  // With stub add feature: center menu gets both items with 0 extra queries
  addFeature = { open: (payload) => opened.push(payload) };
  host.roamApi.resetCounts();
  const centerItems = cal.nodeMenu("03-18-2026", undefined);
  assert.equal(host.roamApi.counts.q, 0, "center menu reuses snapshot.days with 0 extra queries");
  assert.deepEqual(
    centerItems.map((i) => i.title),
    ["Link to previous day with notes…", "Link to next day with notes…"],
  );
  centerItems[0].run();
  centerItems[1].run();
  assert.deepEqual(opened, [
    {
      owner: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" },
      target: { uid: "03-12-2026", kind: "page", title: "March 12th, 2026" },
      side: "west",
    },
    {
      owner: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" },
      target: { uid: "03-24-2026", kind: "page", title: "March 24th, 2026" },
      side: "east",
    },
  ]);

  // Neighbor daily page menu uses nearestDay
  opened.length = 0;
  const neighborItems = cal.nodeMenu("03-12-2026", { uid: "03-12-2026", kind: "page", title: "March 12th, 2026" });
  const nextItem = neighborItems.find((i) => i.title === "Link to next day with notes…");
  assert.ok(nextItem);
  nextItem.run();
  assert.deepEqual(opened[0], {
    owner: { uid: "03-12-2026", kind: "page", title: "March 12th, 2026" },
    target: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" },
    side: "east",
  });

  // Ordinary page gets no items even when add feature exists
  assert.deepEqual(cal.nodeMenu("p-alpha", { uid: "p-alpha", kind: "page", title: "Project Alpha" }), []);
});

test("calendar open and month change each cost one pull_many and zero queries", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const host = createFakeHost(graph);
  const lifecycle = createLifecycle();

  // Minimal DOM stub sufficient to exercise open() and stepMonth() in Node
  const makeNode = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      title: "",
      hidden: false,
      tabIndex: -1,
      dataset: {},
      style: {},
      children: [],
      isConnected: true,
      attributes: {},
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      append(...items) { this.children.push(...items); },
      prepend(...items) { this.children.unshift(...items); },
      replaceChildren(...items) { this.children = [...items]; },
      remove() {},
      contains() { return false; },
      focus() {},
      getBoundingClientRect() { return { left: 10, top: 10, right: 40, bottom: 34, width: 30, height: 24 }; },
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll(sel) {
        const cls = sel.startsWith(".") ? sel.slice(1) : null;
        const out = [];
        const walk = (el) => {
          for (const child of el.children ?? []) {
            if (cls && String(child.className).split(/\s+/).includes(cls)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
    };
    return node;
  };

  const root = makeNode("div");
  const pinRow = makeNode("div");
  const bar = makeNode("div");
  const stage = makeNode("div");

  const cal = createCalendar({
    host,
    lifecycle,
    dom: { root, pinRow, bar, stage },
    el: (tag, cls, text) => {
      const n = makeNode(tag);
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      return n;
    },
    button: (cls, text, label) => {
      const n = makeNode("button");
      if (cls) n.className = cls;
      if (text != null) n.textContent = text;
      if (label) n.setAttribute("aria-label", label);
      return n;
    },
    placeFloating: (el) => { el.hidden = false; },
    hideFloating: () => {},
    features: { get: () => null },
    state: {
      current: "03-18-2026",
      hood: { center: { uid: "03-18-2026", kind: "page", title: "March 18th, 2026" } },
      settings: { calendar: true, weekStart: "monday", weekFormat: "YYYY-[W]WW", monthFormat: "MMMM YYYY" },
    },
  });

  host.roamApi.resetCounts();
  cal.open("03-18-2026");
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 }, "opening calendar popover must cost 1 pull_many and 0 queries");

  host.roamApi.resetCounts();
  cal.stepMonth(1);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 }, "changing month must cost 1 pull_many and 0 queries");

  host.roamApi.resetCounts();
  cal.stepMonth(-1);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 }, "changing month back must cost 1 pull_many and 0 queries");

  lifecycle.dispose();
});

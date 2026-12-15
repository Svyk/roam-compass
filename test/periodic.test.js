import assert from "node:assert/strict";
import test from "node:test";

import {
  daysOfPeriod,
  formatPeriod,
  monthsOfYear,
  movePin,
  parsePeriodTitle,
  periodTitle,
  periodicPins,
  periodsOfDay,
  reorderPins,
  weeksOfMonth,
} from "../src/model/periodic.js";
import { createPins } from "../src/view/features/pins.js";

test("formatPeriod formats calendar tokens, ordinals, and bracketed literals in one pass", () => {
  const march5 = new Date(2026, 2, 5);
  assert.equal(formatPeriod(march5, "YYYY-MM-DD"), "2026-03-05");
  assert.equal(formatPeriod(march5, "YY/M/D"), "26/3/5");
  assert.equal(formatPeriod(march5, "MMMM Do, YYYY (MMM)"), "March 5th, 2026 (Mar)");
  assert.equal(
    formatPeriod(new Date(2026, 11, 25), "[Month of] MMMM [YYYY-MM-DD] D"),
    "Month of December YYYY-MM-DD 25",
  );
  assert.equal(formatPeriod(march5, "Q1: [literal] & plain!"), "Q1: literal & plain!");

  const expectedOrdinals = [
    [1, "1st"],
    [2, "2nd"],
    [3, "3rd"],
    [4, "4th"],
    [10, "10th"],
    [11, "11th"],
    [12, "12th"],
    [13, "13th"],
    [14, "14th"],
    [20, "20th"],
    [21, "21st"],
    [22, "22nd"],
    [23, "23rd"],
    [24, "24th"],
    [30, "30th"],
    [31, "31st"],
  ];
  for (const [day, expected] of expectedOrdinals) {
    assert.equal(formatPeriod(new Date(2026, 0, day), "Do"), expected, `ordinal for day ${day}`);
  }
});

test("formatPeriod computes ISO 8601 week and week-year when weekStart is monday", () => {
  const cases = [
    [new Date(2026, 11, 31), "2026-W53 (53 / 2026)"],
    [new Date(2027, 0, 1), "2026-W53 (53 / 2026)"],
    [new Date(2027, 0, 3), "2026-W53 (53 / 2026)"],
    [new Date(2027, 0, 4), "2027-W01 (1 / 2027)"],
    [new Date(2024, 11, 30), "2025-W01 (1 / 2025)"],
    [new Date(2024, 11, 29), "2024-W52 (52 / 2024)"],
    [new Date(2021, 0, 3), "2020-W53 (53 / 2020)"],
    [new Date(2021, 0, 4), "2021-W01 (1 / 2021)"],
  ];
  for (const [date, expected] of cases) {
    assert.equal(
      formatPeriod(date, "GGGG-[W]WW (W / gggg)", { weekStart: "monday" }),
      expected,
      `ISO week for ${date.toDateString()}`,
    );
  }
});

test("formatPeriod computes Sunday-start week and Saturday week-year when weekStart is sunday", () => {
  const cases = [
    [new Date(2026, 11, 31), "2027-W01 (1 / 2027)"],
    [new Date(2027, 0, 1), "2027-W01 (1 / 2027)"],
    [new Date(2027, 0, 2), "2027-W01 (1 / 2027)"],
    [new Date(2027, 0, 3), "2027-W02 (2 / 2027)"],
    [new Date(2024, 11, 28), "2024-W52 (52 / 2024)"],
    [new Date(2024, 11, 29), "2025-W01 (1 / 2025)"],
    [new Date(2024, 11, 30), "2025-W01 (1 / 2025)"],
    [new Date(2021, 0, 2), "2021-W01 (1 / 2021)"],
    [new Date(2021, 0, 3), "2021-W02 (2 / 2021)"],
    [new Date(2022, 11, 31), "2022-W53 (53 / 2022)"],
    [new Date(2023, 0, 1), "2023-W01 (1 / 2023)"],
  ];
  for (const [date, expected] of cases) {
    assert.equal(
      formatPeriod(date, "GGGG-[W]WW (W / gggg)", { weekStart: "sunday" }),
      expected,
      `Sunday week for ${date.toDateString()}`,
    );
  }
});

test("periodTitle formats week and month using settings and defaults", () => {
  const jan1 = new Date(2027, 0, 1);
  assert.equal(
    periodTitle("week", jan1, { weekFormat: "GGGG-[W]WW", weekStart: "monday" }),
    "2026-W53",
  );
  assert.equal(
    periodTitle("week", jan1, { weekFormat: "GGGG-[W]WW", weekStart: "sunday" }),
    "2027-W01",
  );
  assert.equal(
    periodTitle("month", new Date(2026, 10, 11), { monthFormat: "YYYY-MM (MMMM)" }),
    "2026-11 (November)",
  );
  assert.equal(periodTitle("month", new Date(2026, 10, 11), {}), "November 2026");
  assert.equal(periodTitle("other", jan1, {}), "");
});

test("periodicPins returns enabled pins in Today, This week, This month order", () => {
  const now = new Date(2026, 10, 11);
  const daily = { uid: "11-11-2026", title: "November 11th, 2026" };

  assert.deepEqual(
    periodicPins({
      settings: {
        pinToday: true,
        pinWeek: true,
        pinMonth: true,
        weekFormat: "GGGG-[W]WW",
        monthFormat: "MMMM YYYY",
        weekStart: "monday",
      },
      now,
      daily,
    }),
    [
      { id: "today", label: "Today", title: "November 11th, 2026", uid: "11-11-2026" },
      { id: "week", label: "This week", title: "2026-W46", uid: null },
      { id: "month", label: "This month", title: "November 2026", uid: null },
    ],
  );

  assert.deepEqual(
    periodicPins({
      settings: { pinToday: false, pinWeek: true, pinMonth: false, weekFormat: "YYYY-[W]WW" },
      now,
      daily,
    }),
    [{ id: "week", label: "This week", title: "2026-W46", uid: null }],
  );

  assert.deepEqual(
    periodicPins({
      settings: { pinToday: false, pinWeek: false, pinMonth: false },
      now,
      daily,
    }),
    [],
  );
});

test("movePin moves by delta, clamps to ends, and preserves reference when unchanged", () => {
  const pins = [
    { uid: "a", title: "Alpha" },
    { uid: "b", title: "Beta" },
    { uid: "c", title: "Gamma" },
  ];

  assert.deepEqual(movePin(pins, "b", -1).map((p) => p.uid), ["b", "a", "c"]);
  assert.deepEqual(movePin(pins, "b", 1).map((p) => p.uid), ["a", "c", "b"]);
  assert.deepEqual(movePin(pins, "a", 10).map((p) => p.uid), ["b", "c", "a"]);
  assert.deepEqual(movePin(pins, "c", -10).map((p) => p.uid), ["c", "a", "b"]);

  assert.equal(movePin(pins, "a", -1), pins);
  assert.equal(movePin(pins, "c", 1), pins);
  assert.equal(movePin(pins, "b", 0), pins);
  assert.equal(movePin(pins, "unknown", 1), pins);
  const empty = [];
  assert.equal(movePin(empty, "a", 1), empty);
});

test("reorderPins places pin before target or at end and preserves reference when unchanged", () => {
  const pins = [
    { uid: "a", title: "Alpha" },
    { uid: "b", title: "Beta" },
    { uid: "c", title: "Gamma" },
    { uid: "d", title: "Delta" },
  ];

  assert.deepEqual(reorderPins(pins, "d", "a").map((p) => p.uid), ["d", "a", "b", "c"]);
  assert.deepEqual(reorderPins(pins, "a", "c").map((p) => p.uid), ["b", "a", "c", "d"]);
  assert.deepEqual(reorderPins(pins, "b", null).map((p) => p.uid), ["a", "c", "d", "b"]);

  // Unchanged cases must return the exact same array instance.
  assert.equal(reorderPins(pins, "a", "b"), pins);
  assert.equal(reorderPins(pins, "d", null), pins);
  assert.equal(reorderPins(pins, "b", "b"), pins);
  assert.equal(reorderPins(pins, "missing", "a"), pins);
  assert.equal(reorderPins(pins, "a", "missing"), pins);
  const empty = [];
  assert.equal(reorderPins(empty, "a", null), empty);
});

test("pins feature resolves periodic exists flags, filters commands by enabled settings, and manages midnight timer", () => {
  let settings = {
    pinToday: true,
    pinWeek: false,
    pinMonth: true,
    weekFormat: "YYYY-[W]WW",
    monthFormat: "MMMM YYYY",
    weekStart: "monday",
    pins: [],
  };
  let isOpen = false;
  const scheduled = [];
  const cancelled = [];

  const feature = createPins({
    state: {
      get settings() {
        return settings;
      },
      get isOpen() {
        return isOpen;
      },
    },
    host: {
      dailyPage() {
        return { uid: "11-11-2026", title: "November 11th, 2026" };
      },
      entity(uid) {
        return uid === "11-11-2026" ? { uid, kind: "page", title: "November 11th, 2026" } : null;
      },
      pageByTitle() {
        return null;
      },
    },
    later(fn, ms) {
      const id = scheduled.length + 1;
      scheduled.push({ id, fn, ms });
      return id;
    },
    cancel(id) {
      if (id != null) cancelled.push(id);
      return null;
    },
  });

  assert.equal(feature.name, "pins");
  const list = feature.periodic();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, "today");
  assert.equal(list[0].exists, true);
  assert.equal(list[1].id, "month");
  assert.equal(list[1].exists, false);

  // Commands only expose week/month when enabled.
  assert.deepEqual(
    feature.commands().map((cmd) => cmd.id),
    ["pins-open", "pin-today", "pin-month"],
  );
  settings = { ...settings, pinWeek: true, pinMonth: false };
  assert.deepEqual(
    feature.commands().map((cmd) => cmd.id),
    ["pins-open", "pin-today", "pin-week"],
  );

  // Midnight timer arms on open and cancels on close.
  isOpen = true;
  feature.onOpen();
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].ms >= 1_000, true);
  feature.onClose();
  assert.deepEqual(cancelled, [1]);
});

test("parsePeriodTitle recognizes week, month, and four-digit year pages and rejects invalid ones", () => {
  // Default patterns (YYYY-[W]WW and MMMM YYYY, monday start)
  assert.deepEqual(parsePeriodTitle("2026-W12"), { kind: "week", year: 2026, week: 12, weekStart: "monday" });
  assert.deepEqual(parsePeriodTitle("2026-W53"), { kind: "week", year: 2026, week: 53, weekStart: "monday" });
  // 2025 has only 52 ISO weeks -> W53 must be rejected
  assert.equal(parsePeriodTitle("2025-W53"), null);
  assert.equal(parsePeriodTitle("2026-W00"), null);
  assert.equal(parsePeriodTitle("2026-W54"), null);
  assert.deepEqual(parsePeriodTitle("March 2026"), { kind: "month", year: 2026, month: 3 });
  assert.deepEqual(parsePeriodTitle("2026"), { kind: "year", year: 2026 });
  assert.equal(parsePeriodTitle("2026 "), null);
  assert.equal(parsePeriodTitle("202"), null);
  assert.equal(parsePeriodTitle("20265"), null);
  assert.equal(parsePeriodTitle("Project Alpha"), null);

  // Sunday week start: 2022 has 53 weeks, 2023 has 52 weeks
  assert.deepEqual(
    parsePeriodTitle("2022-W53", { weekStart: "sunday" }),
    { kind: "week", year: 2022, week: 53, weekStart: "sunday" },
  );
  assert.equal(parsePeriodTitle("2023-W53", { weekStart: "sunday" }), null);

  // Settings-key form (compass-week-format / compass-month-format / compass-week-start)
  assert.deepEqual(
    parsePeriodTitle("Week 1, 2025", { "compass-week-format": "[Week] W, GGGG", "compass-week-start": "monday" }),
    { kind: "week", year: 2025, week: 1, weekStart: "monday" },
  );
  assert.deepEqual(
    parsePeriodTitle("2024-02", { "compass-month-format": "YYYY-MM" }),
    { kind: "month", year: 2024, month: 2 },
  );
});

test("formatPeriod and parsePeriodTitle round-trip for every supported pattern across boundaries", () => {
  const weekPatterns = [
    "GGGG-[W]WW",
    "gggg-[W]W",
    "[Week] W, GGGG",
    "[W]WW/GGGG",
    "YYYY-MM-DD",
  ];
  const boundaryDates = [
    new Date(2024, 1, 29), // leap day
    new Date(2024, 11, 30), // ISO 2025-W01
    new Date(2026, 0, 1),
    new Date(2026, 11, 31), // ISO 2026-W53, Sunday 2027-W01
    new Date(2027, 0, 1), // ISO 2026-W53, Sunday 2027-W01
    new Date(2027, 0, 4), // ISO 2027-W01
    new Date(2022, 11, 31), // Sunday 2022-W53
  ];
  for (const weekStart of ["monday", "sunday"]) {
    for (const pattern of weekPatterns) {
      for (const date of boundaryDates) {
        const title = formatPeriod(date, pattern, { weekStart });
        const parsed = parsePeriodTitle(title, { weekFormat: pattern, weekStart });
        assert.ok(parsed && parsed.kind === "week", `round-trip failed for ${pattern} (${weekStart}) on ${title}`);
        const uids = daysOfPeriod(parsed, { weekStart });
        assert.equal(uids.length, 7);
        const dayUid = `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}-${date.getFullYear()}`;
        assert.ok(uids.includes(dayUid), `${dayUid} must be inside daysOfPeriod for ${title} (${pattern}, ${weekStart})`);
      }
    }
  }

  // YYYY-[W]WW round-trips for dates where calendar year matches week year
  for (const date of [new Date(2024, 1, 29), new Date(2026, 2, 18), new Date(2026, 11, 31)]) {
    const title = formatPeriod(date, "YYYY-[W]WW", { weekStart: "monday" });
    const parsed = parsePeriodTitle(title, { weekFormat: "YYYY-[W]WW", weekStart: "monday" });
    assert.ok(parsed && parsed.kind === "week");
    const dayUid = `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}-${date.getFullYear()}`;
    assert.ok(daysOfPeriod(parsed).includes(dayUid));
  }

  const monthPatterns = [
    "MMMM YYYY",
    "MMM YYYY",
    "YYYY-MM",
    "YYYY/M",
    "MMM YY",
    "[Month of] MMMM, YYYY",
    "YYYY-MM-DD",
    "MMMM Do, YYYY",
  ];
  for (const pattern of monthPatterns) {
    for (const date of [new Date(2024, 1, 29), new Date(2026, 0, 1), new Date(2026, 11, 31)]) {
      const title = formatPeriod(date, pattern);
      // Skip week match collision if month pattern looks like week pattern by setting distinct weekFormat
      const parsed = parsePeriodTitle(title, { weekFormat: "GGGG-[W]WW", monthFormat: pattern });
      assert.deepEqual(
        parsed,
        { kind: "month", year: date.getFullYear(), month: date.getMonth() + 1 },
        `month round-trip failed for ${pattern} -> ${title}`,
      );
    }
  }
});

test("periodsOfDay, daysOfPeriod, weeksOfMonth, and monthsOfYear handle leap days and year boundaries", () => {
  assert.deepEqual(periodsOfDay("03-18-2026"), {
    week: "2026-W12",
    month: "March 2026",
    year: "2026",
  });
  assert.deepEqual(
    periodsOfDay(new Date(2027, 0, 1), { weekFormat: "GGGG-[W]WW", monthFormat: "YYYY-MM", weekStart: "monday" }),
    { week: "2026-W53", month: "2027-01", year: "2027" },
  );
  assert.equal(periodsOfDay("02-29-2026"), null);

  // Leap Feb 2024 has 29 days; non-leap Feb 2026 has 28 days
  const feb2024 = daysOfPeriod({ kind: "month", year: 2024, month: 2 });
  assert.equal(feb2024.length, 29);
  assert.equal(feb2024[0], "02-01-2024");
  assert.equal(feb2024[28], "02-29-2024");

  const feb2026 = daysOfPeriod({ kind: "month", year: 2026, month: 2 });
  assert.equal(feb2026.length, 28);
  assert.equal(feb2026[27], "02-28-2026");

  // ISO week 53 of 2026 crosses into Jan 2027 (Mon Dec 28, 2026 .. Sun Jan 3, 2027)
  const w53 = daysOfPeriod({ kind: "week", year: 2026, week: 53, weekStart: "monday" });
  assert.deepEqual(w53, [
    "12-28-2026", "12-29-2026", "12-30-2026", "12-31-2026",
    "01-01-2027", "01-02-2027", "01-03-2027",
  ]);

  // Sunday week 1 of 2027 starts Sun Dec 27, 2026 .. Sat Jan 2, 2027
  const sunW1 = daysOfPeriod({ kind: "week", year: 2027, week: 1, weekStart: "sunday" });
  assert.deepEqual(sunW1, [
    "12-27-2026", "12-28-2026", "12-29-2026", "12-30-2026",
    "12-31-2026", "01-01-2027", "01-02-2027",
  ]);

  // weeksOfMonth for Jan 2027 under Monday start begins with 2026-W53
  const jan2027Weeks = weeksOfMonth(2027, 1, { weekFormat: "GGGG-[W]WW", weekStart: "monday" });
  assert.deepEqual(jan2027Weeks.map((w) => w.title), ["2026-W53", "2027-W01", "2027-W02", "2027-W03", "2027-W04"]);

  const dec2026SunWeeks = weeksOfMonth(2026, 12, { weekFormat: "GGGG-[W]WW", weekStart: "sunday" });
  assert.equal(dec2026SunWeeks[dec2026SunWeeks.length - 1].title, "2027-W01");

  const months = monthsOfYear(2026);
  assert.equal(months.length, 12);
  assert.equal(months[0].title, "January 2026");
  assert.equal(months[11].title, "December 2026");
});


import assert from "node:assert/strict";
import test from "node:test";

import {
  BUILTIN_TYPES,
  DEFAULT_TYPE_STYLES_JSON,
  HUES,
  TYPE_HUES,
  TYPE_ICONS,
  cleanTypeName,
  edgeSideFor,
  edgeTooltipText,
  hashHue,
  hueFor,
  iconFor,
  isHue,
  mergeTypeRows,
  parseTypeStyles,
  periodicKind,
  serializeTypeStyles,
  setTypeStyle,
  summarizeSessionTypes,
} from "../src/model/types.js";
import { WORD_COLORS } from "../src/model/words.js";

const BANNED_ICONS = [
  "target",
  "rocket",
  "graduation-cap",
  "medal",
  "cup",
  "cycle",
  "route",
  "sidebar",
  "leaf",
  "note",
  "sticky-note",
  "attachment",
  "lightning",
];

test("TYPE_ICONS exports ~48 unique Blueprint icons and none of the nonexistent names", () => {
  assert.ok(TYPE_ICONS.length >= 44 && TYPE_ICONS.length <= 52, `expected ~48 icons, got ${TYPE_ICONS.length}`);
  assert.equal(new Set(TYPE_ICONS).size, TYPE_ICONS.length);
  for (const bad of BANNED_ICONS) {
    assert.equal(TYPE_ICONS.includes(bad), false, `banned icon "${bad}" must not be in TYPE_ICONS`);
  }
  assert.deepEqual([...TYPE_HUES], ["blue", "teal", "green", "amber", "orange", "red", "purple", "grey"]);
});

test("built-in iconFor handles daily, periodic, block, drawing, board, group, and default pages", () => {
  assert.equal(iconFor({ uid: "12-15-2026", kind: "page", title: "December 15th, 2026" }), "calendar");
  assert.equal(iconFor({ uid: "daily-by-title", kind: "page", title: "January 1st, 2026" }), "calendar");
  assert.equal(iconFor({ uid: "w1", kind: "page", title: "2026-W50" }), "timeline-events");
  assert.equal(iconFor({ uid: "m1", kind: "page", title: "December 2026" }), "timeline-events");
  assert.equal(iconFor({ uid: "y1", kind: "page", title: "2026" }), "timeline-events");
  assert.equal(
    iconFor({ uid: "w-custom", kind: "page", title: "Week 50 / 2026" }, { weekFormat: "[Week] WW / YYYY" }),
    "timeline-events",
  );
  assert.equal(
    iconFor({ uid: "m-custom", kind: "page", title: "2026-12" }, { monthFormat: "YYYY-MM" }),
    "timeline-events",
  );
  assert.equal(iconFor({ uid: "b1", kind: "block", title: "A bullet" }), "paragraph");
  assert.equal(iconFor({ uid: "d1", kind: "block", string: "{{[[excalidraw]]}} spec", plexus: "drawing" }), "draw");
  assert.equal(iconFor({ uid: "r1", kind: "block", string: "{{[[plexus-region]] d=abc}}", plexus: "region" }), "draw");
  assert.equal(iconFor({ uid: "bd1", kind: "page", title: "Board", style: "board" }), "grid-view");
  assert.equal(iconFor({ uid: "g1", kind: "group", title: "Untyped" }), "layers");
  assert.equal(iconFor({ uid: "p1", kind: "page", title: "Project Alpha" }), "document");
});

test("periodicKind detects day, week, month, and year pages and ignores blocks", () => {
  assert.equal(periodicKind({ uid: "03-02-2026", kind: "page", title: "March 2nd, 2026" }), "day");
  assert.equal(periodicKind({ uid: "w", kind: "page", title: "2026-W04" }), "week");
  assert.equal(periodicKind({ uid: "m", kind: "page", title: "March 2026" }), "month");
  assert.equal(periodicKind({ uid: "y", kind: "page", title: "2026" }), "year");
  assert.equal(periodicKind({ uid: "b", kind: "block", title: "2026" }), null);
  assert.equal(periodicKind({ uid: "p", kind: "page", title: "Project Alpha" }), null);
});

test("hueFor returns null for untyped pages and a stable hash hue for typed pages", () => {
  assert.equal(hueFor({ uid: "p1", kind: "page", title: "Untyped" }), null);
  const projectHue = hueFor({ uid: "p2", kind: "page", title: "Project Alpha", type: "Project" });
  assert.ok(TYPE_HUES.includes(projectHue));
  assert.equal(hueFor({ uid: "p3", kind: "page", title: "Project Beta", type: "project" }), projectHue);
  assert.equal(hueFor({ uid: "p4", kind: "page", title: "Project Gamma", type: "  PROJECT " }), projectHue);
  assert.equal(
    hueFor({ uid: "other", kind: "block", title: "Different", zone: "south", style: "link", type: "Project" }),
    projectHue,
  );
  assert.equal(hashHue("Project"), projectHue);
  // Common fixture types spread across distinct hues without saved styles.
  assert.notEqual(hashHue("Project"), hashHue("Task"));
  assert.notEqual(hashHue("Task"), hashHue("Source"));
  // Group nodes: typed groups take the type hue, untyped kind groups stay neutral.
  assert.equal(hueFor({ uid: "g-pages", kind: "group", title: "Pages" }), null);
  assert.equal(hueFor({ uid: "g-untyped", kind: "group", title: "Untyped" }), null);
  assert.equal(hueFor({ uid: "g-task", kind: "group", title: "Task" }), hashHue("Task"));
});

test("parseTypeStyles validates compass-type-styles and falls back safely on bad input", () => {
  assert.deepEqual(parseTypeStyles(DEFAULT_TYPE_STYLES_JSON), { version: 1, types: {} });
  assert.deepEqual(parseTypeStyles("{bad json"), { version: 1, types: {} });
  assert.deepEqual(parseTypeStyles(null), { version: 1, types: {} });
  assert.deepEqual(parseTypeStyles({ version: 2, types: { project: { icon: "projects", hue: "blue" } } }), {
    version: 1,
    types: {},
  });

  const mixed = parseTypeStyles(JSON.stringify({
    version: 1,
    types: {
      Project: { icon: "projects", hue: "teal" },
      BadIcon: { icon: "rocket", hue: "amber" },
      BadHue: { icon: "book", hue: "magenta" },
      Empty: { icon: "target", hue: "nope" },
    },
  }));
  assert.deepEqual(mixed, {
    version: 1,
    types: {
      project: { icon: "projects", hue: "teal" },
      badicon: { hue: "amber" },
      badhue: { icon: "book" },
    },
  });

  const settings = { typeStyles: mixed };
  assert.equal(iconFor({ uid: "p1", kind: "page", title: "Alpha", type: "Project" }, settings), "projects");
  assert.equal(hueFor({ uid: "p1", kind: "page", title: "Alpha", type: "Project" }, settings), "teal");
  // BadIcon had an invalid icon ("rocket") so icon falls back to default ("document") while valid hue ("amber") applies.
  assert.equal(iconFor({ uid: "p2", kind: "page", title: "Beta", type: "BadIcon" }, settings), "document");
  assert.equal(hueFor({ uid: "p2", kind: "page", title: "Beta", type: "BadIcon" }, settings), "amber");
  // BadHue had an invalid hue so hue falls back to stable hash while valid icon ("book") applies.
  assert.equal(iconFor({ uid: "p3", kind: "page", title: "Gamma", type: "BadHue" }, settings), "book");
  assert.equal(hueFor({ uid: "p3", kind: "page", title: "Gamma", type: "BadHue" }, settings), hashHue("BadHue"));
});

test("edgeSideFor maps previous/next to seq and other roles to their zone", () => {
  assert.equal(edgeSideFor({ role: "previous", zone: "west" }), "seq");
  assert.equal(edgeSideFor({ role: "next", zone: "east" }), "seq");
  assert.equal(edgeSideFor({ role: "friend", zone: "west" }), "west");
  assert.equal(edgeSideFor({ role: "challenger", zone: "east" }), "east");
  assert.equal(edgeSideFor({ role: "parent", zone: "north" }), "north");
  assert.equal(edgeSideFor({ role: "child", zone: "south" }), "south");
});

test("edgeTooltipText formats typed, plain link, mention, structural, and sibling edges", () => {
  assert.equal(
    edgeTooltipText(
      {
        title: "Project Beta",
        style: "typed",
        label: "Friend",
        evidence: [
          { kind: "typed", attribute: "Friend", caption: "Friend", direction: "out", sourceUid: "b1" },
          { kind: "typed", attribute: "Friend", caption: "Friend", direction: "out", sourceUid: "b2" },
        ],
      },
      { centerTitle: "Project Alpha" },
    ),
    "Friend · declared on Project Alpha · 2 blocks",
  );
  assert.equal(
    edgeTooltipText(
      {
        title: "Programs",
        style: "typed",
        label: "Parent",
        evidence: [{ kind: "typed", attribute: "Child", caption: "Parent", direction: "in", sourceUid: "b9" }],
      },
      { centerTitle: "Project Alpha" },
    ),
    "Parent · declared on Programs · 1 block",
  );
  assert.equal(
    edgeTooltipText({ title: "Budget", style: "link", evidence: [{ kind: "link" }] }, { centerTitle: "Project Alpha" }),
    "Plain link from Project Alpha",
  );
  assert.equal(
    edgeTooltipText({ title: "Meeting Notes", style: "mention", evidence: [{ kind: "mention" }] }, { centerTitle: "Project Alpha" }),
    "Plain link from Meeting Notes",
  );
  assert.equal(
    edgeTooltipText({ title: "Project Alpha/Notes", style: "structural", evidence: [{ kind: "structural", note: "namespace" }] }),
    "Namespace",
  );
  assert.equal(
    edgeTooltipText(
      { title: "Project Gamma", style: "sibling", via: "p-prog", evidence: [{ kind: "sibling" }] },
      { titleOf: () => "Programs" },
    ),
    "Sibling via Programs",
  );
  assert.equal(
    edgeTooltipText({
      title: "March 12th, 2026",
      style: "structural",
      label: "6 days earlier",
      evidence: [{ kind: "structural", note: "nearest-prev-day" }],
    }),
    "6 days earlier · nearest earlier day with notes",
  );
  assert.equal(
    edgeTooltipText({
      title: "2026-W12",
      style: "structural",
      label: "Week",
      evidence: [{ kind: "structural", note: "week-of-day" }],
    }),
    "Week page for this day",
  );
  assert.equal(
    edgeTooltipText({
      title: "March 18th, 2025",
      style: "structural",
      label: "A year ago",
      evidence: [{ kind: "structural", note: "year-ago" }],
    }),
    "Same day one year earlier",
  );
});

test("HUES is shared across types and words, task nodes map to checkbox icons, and periodicKind uses parsePeriodTitle", () => {
  assert.equal(TYPE_HUES, HUES);
  assert.equal(WORD_COLORS, HUES);
  assert.equal(isHue("teal"), true);
  assert.equal(isHue("magenta"), false);
  assert.equal(iconFor({ uid: "b-todo", kind: "block", title: "Send sketch", task: "todo" }), "square");
  assert.equal(iconFor({ uid: "b-done", kind: "block", title: "Draft outline", task: "done" }), "tick");
  // parsePeriodTitle rejects out-of-range week 53 in a 52-week year (2025).
  assert.equal(periodicKind({ uid: "w-bad", kind: "page", title: "2025-W53" }), null);
  assert.equal(periodicKind({ uid: "w-ok", kind: "page", title: "2026-W53" }), "week");
});

test("BUILTIN_TYPES lists all 7 read-only built-in types with valid icons", () => {
  assert.deepEqual(
    BUILTIN_TYPES.map((item) => item.id),
    ["daily", "week", "month", "year", "block", "drawing", "board"],
  );
  for (const item of BUILTIN_TYPES) {
    assert.ok(item.label && item.icon);
  }
});

test("setTypeStyle and serializeTypeStyles update, validate, clear, and prune empty entries", () => {
  assert.equal(cleanTypeName("  Project  "), "Project");
  assert.equal(cleanTypeName("Bad::Name"), "");
  assert.equal(cleanTypeName("[[Bracketed]]"), "");

  let styles = parseTypeStyles(DEFAULT_TYPE_STYLES_JSON);
  styles = setTypeStyle(styles, "Project", { icon: "projects", hue: "teal" });
  assert.deepEqual(styles.types.project, { icon: "projects", hue: "teal" });

  // Clearing icon keeps hue.
  styles = setTypeStyle(styles, "project", { icon: "" });
  assert.deepEqual(styles.types.project, { hue: "teal" });

  // Clearing hue too removes the entry completely.
  styles = setTypeStyle(styles, "PROJECT", { hue: "" });
  assert.equal("project" in styles.types, false);

  // Serialized JSON round-trips through parseTypeStyles cleanly.
  const updated = setTypeStyle(styles, "Person", { icon: "person", hue: "blue" });
  const roundTripped = parseTypeStyles(serializeTypeStyles(updated));
  assert.deepEqual(roundTripped, updated);
});

test("summarizeSessionTypes chooses write form (ref vs text) from session evidence and defaults to ref", () => {
  // No evidence -> ref.
  assert.equal(summarizeSessionTypes(new Map(), "Type").preferredForm, "ref");

  // Majority text -> text.
  const textMajority = new Map([
    ["p1", { type: { name: "Type", values: [{ text: "Project" }] } }],
    ["p2", { type: { name: "Type", values: [{ text: "Task" }] } }],
    ["p3", { type: { name: "Type", values: [{ uid: "u-person", title: "Person" }] } }],
  ]);
  const textRes = summarizeSessionTypes(textMajority, "Type");
  assert.equal(textRes.preferredForm, "text");
  assert.equal(textRes.textCount, 2);
  assert.equal(textRes.refCount, 1);

  // Majority page ref -> ref.
  const refMajority = new Map([
    ["p1", { type: { name: "Type", values: [{ uid: "u-proj", title: "Project" }] } }],
    ["p2", { type: { name: "Type", values: [{ uid: "u-task", title: "Task" }] } }],
    ["p3", { type: { name: "Type", values: [{ text: "Source" }] } }],
  ]);
  const refRes = summarizeSessionTypes(refMajority, "Type");
  assert.equal(refRes.preferredForm, "ref");
  assert.equal(refRes.refCount, 2);
  assert.equal(refRes.textCount, 1);

  // Tie -> ref.
  const tie = new Map([
    ["p1", { type: { name: "Type", values: [{ uid: "u-proj", title: "Project" }] } }],
    ["p2", { type: { name: "Type", values: [{ text: "Task" }] } }],
  ]);
  assert.equal(summarizeSessionTypes(tie, "Type").preferredForm, "ref");
});

test("mergeTypeRows combines session types, scanned usage, and saved styles sorted by uses desc", () => {
  const savedStyles = parseTypeStyles({
    version: 1,
    types: {
      person: { icon: "person", hue: "purple" },
      savedonly: { icon: "star", hue: "amber" },
    },
  });
  const rows = mergeTypeRows({
    sessionTypes: [{ name: "Task", uses: 2 }, { name: "Person", uses: 1 }],
    scannedTypes: [{ name: "Project", uses: 5 }, { name: "Task", uses: 3 }],
    savedStyles,
  });
  assert.deepEqual(
    rows.map((r) => [r.name, r.uses, r.icon, r.hue]),
    [
      ["Project", 5, "", ""],
      ["Task", 3, "", ""],
      ["Person", 1, "person", "purple"],
      ["Savedonly", 0, "star", "amber"],
    ],
  );
});

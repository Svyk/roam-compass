import assert from "node:assert/strict";
import test from "node:test";

import { buildNeighborhood, modelSettings, roleOf } from "../src/model/neighborhood.js";
import {
  DEFAULT_WORDS_JSON,
  DESCRIPTION_MAX,
  WORD_COLORS,
  assignSide,
  mergeUsage,
  parseExtras,
  readWords,
  setColor,
  setDescription,
  setLabel,
  setPartner,
} from "../src/model/words.js";

test("parseExtras validates JSON, strips bad fields, caps description, and never throws on malformed input", () => {
  assert.deepEqual(parseExtras(null), { version: 1, words: {} });
  assert.deepEqual(parseExtras(undefined), { version: 1, words: {} });
  assert.deepEqual(parseExtras(""), { version: 1, words: {} });
  assert.deepEqual(parseExtras("{not json"), { version: 1, words: {} });
  assert.deepEqual(parseExtras("[]"), { version: 1, words: {} });
  assert.deepEqual(parseExtras("42"), { version: 1, words: {} });
  assert.deepEqual(parseExtras('{"version":2,"words":{"a":{"label":"x"}}}'), { version: 1, words: {} });
  assert.deepEqual(parseExtras('{"version":1,"words":[]}'), { version: 1, words: {} });
  assert.deepEqual(parseExtras(DEFAULT_WORDS_JSON), { version: 1, words: {} });

  const longDesc = "x".repeat(DESCRIPTION_MAX + 50);
  const parsed = parseExtras(JSON.stringify({
    version: 1,
    words: {
      " Owner ": { label: " Lead ", description: longDesc, color: "BLUE", relation: true, name: "Owner" },
      status: { label: 123, description: null, color: "neon-pink", relation: false },
      bad: "not-an-object",
      __proto__: { label: "nope" },
    },
  }));
  assert.deepEqual(parsed.words.owner, {
    label: "Lead",
    description: "x".repeat(DESCRIPTION_MAX),
    color: "blue",
    relation: true,
    name: "Owner",
  });
  assert.deepEqual(parsed.words.status, {
    label: "",
    description: "",
    color: "",
    relation: false,
  });
  assert.equal("bad" in parsed.words, false);
});

test("readWords reads six role lists, Hidden, pairs, and extras keeping stored spelling", () => {
  const settings = {
    "compass-north": "Parent, Guide|Explains, Up",
    "compass-south": "Child, Has part",
    "compass-west": "Friend",
    "compass-east": "Challenger",
    "compass-previous": "Previous",
    "compass-next": "Next",
    "compass-hidden": "Hidden, Secret",
    "compass-words": JSON.stringify({
      version: 1,
      words: {
        guide: { label: "Handbook", description: "Points to a guide", color: "teal", relation: true },
        status: { name: "Status", label: "State", description: "Lifecycle", color: "amber", relation: false },
      },
    }),
  };

  const words = readWords(settings);
  const byName = new Map(words.map((w) => [w.name, w]));

  assert.deepEqual(byName.get("Parent"), {
    name: "Parent",
    side: "parents",
    partner: "Child",
    label: "",
    description: "",
    color: "",
    relation: true,
  });
  assert.deepEqual(byName.get("Guide"), {
    name: "Guide",
    side: "parents",
    partner: "Explains",
    label: "Handbook",
    description: "Points to a guide",
    color: "teal",
    relation: true,
  });
  assert.deepEqual(byName.get("Explains"), {
    name: "Explains",
    side: "children",
    partner: "Guide",
    label: "",
    description: "",
    color: "",
    relation: true,
  });
  assert.deepEqual(byName.get("Secret"), {
    name: "Secret",
    side: "hidden",
    partner: "",
    label: "",
    description: "",
    color: "",
    relation: true,
  });
  assert.deepEqual(byName.get("Status"), {
    name: "Status",
    side: "none",
    partner: "",
    label: "State",
    description: "Lifecycle",
    color: "amber",
    relation: false,
  });
  // Verify side ordering: parents < children < friends < challengers < previous < next < hidden < none.
  const sideSequence = words.map((w) => w.side);
  const rank = ["parents", "children", "friends", "challengers", "previous", "next", "hidden", "none", "unassigned"];
  for (let i = 1; i < sideSequence.length; i += 1) {
    assert.ok(rank.indexOf(sideSequence[i - 1]) <= rank.indexOf(sideSequence[i]));
  }
});

test("assignSide moves words between lists, moves pairs together, and marks none as relation: false", () => {
  const base = {
    "compass-north": "Parent, Guide|Explains, Up",
    "compass-south": "Child",
    "compass-west": "Friend",
    "compass-east": "Challenger",
    "compass-previous": "Previous",
    "compass-next": "Next",
    "compass-hidden": "Hidden",
    "compass-words": DEFAULT_WORDS_JSON,
  };

  // Assign a new unassigned word to Friends.
  const withOwner = assignSide(base, "Owner", "friends");
  assert.equal(withOwner["compass-west"], "Friend, Owner");
  assert.equal(readWords(withOwner).find((w) => w.name === "Owner")?.side, "friends");

  // Move single word case-insensitively while keeping stored spelling.
  const movedOwner = assignSide(withOwner, "owner", "challengers");
  assert.equal(movedOwner["compass-west"], "Friend");
  assert.equal(movedOwner["compass-east"], "Challenger, Owner");
  assert.equal(readWords(movedOwner).find((w) => w.name === "Owner")?.side, "challengers");

  // Move a Name|Partner pair to Previous -> pair moves as a pair, partner lands on Next.
  const movedPair = assignSide(base, "Guide", "previous");
  assert.equal(movedPair["compass-north"], "Parent, Up");
  assert.equal(movedPair["compass-previous"], "Previous, Guide|Explains");
  const pairWords = readWords(movedPair);
  assert.equal(pairWords.find((w) => w.name === "Guide")?.side, "previous");
  assert.equal(pairWords.find((w) => w.name === "Guide")?.partner, "Explains");
  assert.equal(pairWords.find((w) => w.name === "Explains")?.side, "next");
  assert.equal(pairWords.find((w) => w.name === "Explains")?.partner, "Guide");

  // Move a pair from the partner end to Parents -> flips pair cleanly.
  const flippedPair = assignSide(base, "Explains", "parents");
  const flippedWords = readWords(flippedPair);
  assert.equal(flippedWords.find((w) => w.name === "Explains")?.side, "parents");
  assert.equal(flippedWords.find((w) => w.name === "Guide")?.side, "children");
  assert.equal(flippedWords.find((w) => w.name === "Explains")?.partner, "Guide");

  // Move built-in Parent|Child pair together.
  const movedBuiltin = assignSide(base, "Parent", "friends");
  const builtinWords = readWords(movedBuiltin);
  assert.equal(builtinWords.find((w) => w.name === "Parent")?.side, "friends");
  assert.equal(builtinWords.find((w) => w.name === "Child")?.side, "friends");
  assert.equal(builtinWords.find((w) => w.name === "Parent")?.partner, "Child");

  // Assign none: removes from every list and sets relation: false in extras.
  const noneOwner = assignSide(movedOwner, "Owner", "none");
  assert.equal(noneOwner["compass-east"], "Challenger");
  assert.equal(parseExtras(noneOwner["compass-words"]).words.owner.relation, false);
  const ownerRec = readWords(noneOwner).find((w) => w.name === "Owner");
  assert.equal(ownerRec?.side, "none");
  assert.equal(ownerRec?.relation, false);

  // Re-assigning from none back to Friends restores relation: true.
  const backToFriends = assignSide(noneOwner, "Owner", "friends");
  assert.equal(backToFriends["compass-west"], "Friend, Owner");
  assert.equal(readWords(backToFriends).find((w) => w.name === "Owner")?.relation, true);
  assert.equal(parseExtras(backToFriends["compass-words"]).words.owner, undefined);

  // Moving a pair to none removes both and sets relation: false on both.
  const nonePair = assignSide(base, "Guide", "none");
  assert.equal(nonePair["compass-north"], "Parent, Up");
  assert.equal(parseExtras(nonePair["compass-words"]).words.guide.relation, false);
  assert.equal(parseExtras(nonePair["compass-words"]).words.explains.relation, false);
});

test("setPartner, setLabel, setDescription, setColor update settings and enforce limits", () => {
  const base = {
    "compass-north": "Parent, Up",
    "compass-south": "Child",
    "compass-west": "Friend, Owner",
    "compass-east": "Challenger",
    "compass-previous": "Previous",
    "compass-next": "Next",
    "compass-hidden": "Hidden",
    "compass-words": DEFAULT_WORDS_JSON,
  };

  // setPartner adds and clears pairs.
  const paired = setPartner(base, "Up", "Down");
  assert.equal(paired["compass-north"], "Parent, Up|Down");
  const pairedWords = readWords(paired);
  assert.equal(pairedWords.find((w) => w.name === "Up")?.partner, "Down");
  assert.equal(pairedWords.find((w) => w.name === "Down")?.side, "children");

  const cleared = setPartner(paired, "Up", "");
  assert.equal(cleared["compass-north"], "Parent, Up");
  assert.equal(readWords(cleared).find((w) => w.name === "Up")?.partner, "");

  // setLabel sets and clears label.
  const labeled = setLabel(base, "Owner", "Project Lead");
  assert.equal(readWords(labeled).find((w) => w.name === "Owner")?.label, "Project Lead");
  const unlabeled = setLabel(labeled, "Owner", "");
  assert.equal(readWords(unlabeled).find((w) => w.name === "Owner")?.label, "");

  // setDescription caps at 300 characters.
  const longText = "a".repeat(350);
  const described = setDescription(base, "Owner", longText);
  const descVal = readWords(described).find((w) => w.name === "Owner")?.description;
  assert.equal(descVal?.length, DESCRIPTION_MAX);

  // setColor accepts only the 8 named hues or empty.
  assert.deepEqual(WORD_COLORS, ["blue", "teal", "green", "amber", "orange", "red", "purple", "grey"]);
  for (const hue of WORD_COLORS) {
    const colored = setColor(base, "Owner", hue);
    assert.equal(readWords(colored).find((w) => w.name === "Owner")?.color, hue);
  }
  const withBlue = setColor(base, "Owner", "blue");
  const invalidIgnored = setColor(withBlue, "Owner", "rose");
  assert.equal(readWords(invalidIgnored).find((w) => w.name === "Owner")?.color, "blue");
  const clearedColor = setColor(withBlue, "Owner", "");
  assert.equal(readWords(clearedColor).find((w) => w.name === "Owner")?.color, "");
});

test("mergeUsage attaches counts, appends unassigned attributes, and sorts words used once last", () => {
  const words = readWords({
    "compass-north": "Parent, Up",
    "compass-south": "Child",
    "compass-west": "Friend",
    "compass-east": "",
    "compass-previous": "",
    "compass-next": "",
    "compass-hidden": "Hidden",
    "compass-words": JSON.stringify({ version: 1, words: { status: { name: "Status", relation: false } } }),
  });

  const merged = mergeUsage(words, [
    { name: "Parent", uses: 4 },
    { name: "TypoOne", uses: 1 },
    { name: "Owner", uses: 12 },
    { name: "AlphaOnce", uses: 1 },
    { name: "Reviewer", uses: 5 },
    { name: "Status", uses: 9 },
  ]);

  assert.deepEqual(
    merged.map((w) => [w.name, w.side, w.uses]),
    [
      ["Parent", "parents", 4],
      ["Up", "parents", 0],
      ["Child", "children", 0],
      ["Friend", "friends", 0],
      ["Hidden", "hidden", 0],
      ["Status", "none", 9],
      ["Owner", "unassigned", 12],
      ["Reviewer", "unassigned", 5],
      ["AlphaOnce", "unassigned", 1],
      ["TypoOne", "unassigned", 1],
    ],
  );
});

test("Not a relation: outgoing assertion skips neighbor placement and shows page title as badge", () => {
  const wordsJson = JSON.stringify({
    version: 1,
    words: {
      owner: { name: "Owner", label: "", description: "", color: "", relation: false },
    },
  });
  const snap = {
    center: { uid: "p-a", kind: "page", title: "Alpha" },
    outline: [
      { uid: "b-1", string: "Owner:: [[Jane]]", refs: [{ uid: "p-jane", title: "Jane" }], children: [] },
    ],
    out: [
      {
        uid: "h-1",
        attribute: "Owner",
        source: { uid: "b-1", string: "Owner:: [[Jane]]", children: [] },
        values: [{ uid: "p-jane", title: "Jane" }],
        labels: [],
      },
    ],
    in: [],
    mentions: [],
  };

  const settings = modelSettings({ words: wordsJson });
  assert.equal(roleOf("Owner", settings), null);
  const hood = buildNeighborhood(snap, settings);
  assert.equal(hood.nodes.some((n) => n.uid === "p-jane"), false, "outgoing Not a relation never places a neighbor");
  assert.deepEqual(hood.center.badges, [{ attribute: "Owner", text: "Jane" }]);
});

test("Not a relation: incoming assertion never places a neighbor or mention", () => {
  const wordsJson = JSON.stringify({
    version: 1,
    words: {
      owner: { name: "Owner", label: "", description: "", color: "", relation: false },
    },
  });
  const snap = {
    center: { uid: "p-jane", kind: "page", title: "Jane" },
    outline: [],
    out: [],
    in: [
      {
        uid: "h-1",
        attribute: "Owner",
        entity: { uid: "p-a", title: "Alpha" },
        source: { uid: "b-1", string: "Owner:: [[Jane]]", children: [] },
        valueSourceUids: ["b-1"],
        labels: [],
      },
    ],
    mentions: [
      { uid: "b-1", string: "Owner:: [[Jane]]", page: { uid: "p-a", title: "Alpha" }, refs: [] },
    ],
  };

  const hood = buildNeighborhood(snap, { words: wordsJson });
  assert.equal(hood.nodes.some((n) => n.uid === "p-a"), false, "incoming Not a relation never places a neighbor");
});

test("Not a relation: text and page values both become center badges, respecting custom label", () => {
  const wordsJson = JSON.stringify({
    version: 1,
    words: {
      status: { name: "Status", label: "State", description: "", color: "", relation: false },
      owner: { name: "Owner", label: "Lead", description: "", color: "", relation: false },
    },
  });
  const snap = {
    center: { uid: "p-a", kind: "page", title: "Alpha" },
    outline: [
      { uid: "b-1", string: "Status:: Active", refs: [], children: [] },
      { uid: "b-2", string: "Owner:: [[Jane]]", refs: [{ uid: "p-jane", title: "Jane" }], children: [] },
    ],
    out: [
      {
        uid: "h-1",
        attribute: "Status",
        source: { uid: "b-1", string: "Status:: Active", children: [] },
        values: [{ text: "Active" }],
        labels: [],
      },
      {
        uid: "h-2",
        attribute: "Owner",
        source: { uid: "b-2", string: "Owner:: [[Jane]]", children: [] },
        values: [{ uid: "p-jane", title: "Jane" }],
        labels: [],
      },
    ],
    in: [],
    mentions: [],
  };

  const hood = buildNeighborhood(snap, { words: wordsJson });
  assert.equal(hood.nodes.length, 0);
  assert.deepEqual(hood.center.badges, [
    { attribute: "Status", text: "Active", label: "State" },
    { attribute: "Owner", text: "Jane", label: "Lead" },
  ]);
});

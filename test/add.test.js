import assert from "node:assert/strict";
import test from "node:test";

import { createHost } from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import {
  allWordsGrouped,
  appendWordToList,
  checkExistingRelation,
  defaultWordForSide,
  emptyOwnerNotice,
  initialAddPlan,
  isSymmetricWord,
  outcomeStatus,
  sideOfWord,
  swapPlan,
  validateNewWord,
  wordsForSide,
} from "../src/model/add.js";
import { planAttributeWrite } from "../src/model/batch7.js";
import { modelSettings } from "../src/model/neighborhood.js";
import { createFakeHost, createFakeRoamApi, createGraph } from "./harness/fixture.js";

test("wordsForSide returns assigned words in attributeForRole order and omits read-only and hidden words", () => {
  const settings = modelSettings({
    parent: "Guide|Explains, Parent, BT_attrProject, Aliases, roam/meta, HiddenWord",
    child: "Child, Contains",
    friend: "Friend, Related",
    previous: "Previous, Earlier",
    challenger: "Challenger",
    next: "Next",
    hidden: "HiddenWord",
  });

  assert.deepEqual(
    wordsForSide("north", settings).map((w) => w.name),
    ["Guide", "Parent"],
  );
  assert.equal(defaultWordForSide("north", settings), "Guide");

  assert.deepEqual(
    wordsForSide("south", settings).map((w) => w.name),
    ["Child", "Contains", "Explains"],
  );
  assert.deepEqual(
    wordsForSide("west", settings).map((w) => w.name),
    ["Friend", "Related", "Previous", "Earlier"],
  );
  assert.deepEqual(
    wordsForSide("east", settings).map((w) => w.name),
    ["Challenger", "Next"],
  );
});

test("allWordsGrouped groups by side and filters by query", () => {
  const settings = modelSettings({});
  const all = allWordsGrouped(settings);
  assert.deepEqual(all.map((g) => g.side), ["north", "south", "west", "east"]);
  assert.equal(all[0].words.some((w) => w.name === "BT_attrProject"), false);

  const filtered = allWordsGrouped(settings, "prev");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].side, "west");
  assert.deepEqual(filtered[0].words.map((w) => w.name), ["Previous"]);
});

test("swapPlan pairs paired words, keeps symmetric words, and disables unpaired asymmetric words", () => {
  const settings = modelSettings({
    parent: "Guide|Explains, Parent, Up",
    child: "Child, Has part",
    friend: "Friend, Related",
    challenger: "Challenger, Opposes",
    previous: "Previous, Before",
    next: "Next",
  });

  assert.deepEqual(swapPlan("Parent", settings), { canSwap: true, word: "Child", symmetric: false, reason: null });
  assert.deepEqual(swapPlan("Child", settings), { canSwap: true, word: "Parent", symmetric: false, reason: null });
  assert.deepEqual(swapPlan("Guide", settings), { canSwap: true, word: "Explains", symmetric: false, reason: null });
  assert.deepEqual(swapPlan("Explains", settings), { canSwap: true, word: "Guide", symmetric: false, reason: null });
  assert.deepEqual(swapPlan("Previous", settings), { canSwap: true, word: "Next", symmetric: false, reason: null });

  assert.deepEqual(swapPlan("Friend", settings), { canSwap: true, word: "Friend", symmetric: true, reason: null });
  assert.deepEqual(swapPlan("Related", settings), { canSwap: true, word: "Related", symmetric: true, reason: null });
  assert.deepEqual(swapPlan("Opposes", settings), { canSwap: true, word: "Opposes", symmetric: true, reason: null });

  const unpairedParent = swapPlan("Up", settings);
  assert.equal(unpairedParent.canSwap, false);
  assert.equal(unpairedParent.reason, "This word has no paired word.");

  const unpairedChild = swapPlan("Has part", settings);
  assert.equal(unpairedChild.canSwap, false);
  assert.equal(unpairedChild.reason, "This word has no paired word.");

  const unpairedPrev = swapPlan("Before", settings);
  assert.equal(unpairedPrev.canSwap, false);
  assert.equal(unpairedPrev.reason, "This word has no paired word.");

  assert.equal(isSymmetricWord("Related", settings), true);
  assert.equal(isSymmetricWord("Parent", settings), false);
  assert.equal(sideOfWord("Previous", settings), "west");
  assert.equal(sideOfWord("Next", settings), "east");
});

test("initialAddPlan chooses side default, suggests fallback on empty side, and auto-swaps empty owner", () => {
  const custom = modelSettings({
    parent: "Up, Parent",
    child: "",
    friend: "Ally",
    challenger: "Rival",
    previous: "",
    next: "",
  });

  // First word on north is Up (not fixed ZONE_ATTR "Parent").
  const north = initialAddPlan({ side: "north", ontology: custom });
  assert.equal(north.word, "Up");
  assert.equal(north.swapped, false);
  assert.equal(north.needsNewWord, false);

  // Empty south side opens on New word with old fixed name suggested.
  const emptySouth = initialAddPlan({ side: "south", ontology: custom });
  assert.equal(emptySouth.needsNewWord, true);
  assert.equal(emptySouth.suggestedNewWord, "Child");
  assert.equal(emptySouth.word, "");

  // No side -> no preselected word.
  const noSide = initialAddPlan({ side: null, ontology: custom });
  assert.equal(noSide.word, "");
  assert.equal(noSide.needsNewWord, false);

  // Empty owner with paired word -> opens already swapped.
  const defaults = modelSettings({});
  const swappedEmpty = initialAddPlan({ side: "south", ownerEmpty: true, ontology: defaults });
  assert.equal(swappedEmpty.swapped, true);
  assert.equal(swappedEmpty.autoSwappedEmpty, true);
  assert.equal(swappedEmpty.word, "Parent");
  assert.equal(
    emptyOwnerNotice({
      autoSwappedEmpty: swappedEmpty.autoSwappedEmpty,
      swapped: swappedEmpty.swapped,
      originalOwner: { uid: "p-empty", title: "Empty Page" },
      otherTitle: "Project Alpha",
    }),
    "Written on Project Alpha because Empty Page is empty.",
  );
  // Notice disappears when swapped back.
  assert.equal(
    emptyOwnerNotice({
      autoSwappedEmpty: true,
      swapped: false,
      originalOwner: { uid: "p-empty", title: "Empty Page" },
      otherTitle: "Project Alpha",
    }),
    "",
  );

  // Empty owner with unpaired word ("Up") -> does NOT auto-swap.
  const unpairedEmpty = initialAddPlan({ side: "north", ownerEmpty: true, ontology: custom });
  assert.equal(unpairedEmpty.swapped, false);
  assert.equal(unpairedEmpty.word, "Up");

  // Both empty -> does NOT auto-swap.
  const bothEmpty = initialAddPlan({ side: "south", ownerEmpty: true, targetEmpty: true, ontology: defaults });
  assert.equal(bothEmpty.swapped, false);
  assert.equal(bothEmpty.word, "Child");
});

test("checkExistingRelation detects same word, symmetric reverse direction, and other words", () => {
  const settings = modelSettings({});
  const snapshot = {
    center: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    out: [
      { attribute: "Friend", values: [{ uid: "p-beta", title: "Project Beta" }] },
      { attribute: "Parent", values: [{ uid: "p-programs", title: "Programs" }] },
    ],
    in: [
      { attribute: "Friend", entity: { uid: "p-gamma", title: "Project Gamma" } },
      { attribute: "Child", entity: { uid: "p-parent2", title: "Parent Two" } },
    ],
  };

  // Direct outgoing same word.
  const sameOut = checkExistingRelation({
    snapshot,
    owner: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    target: { uid: "p-beta", kind: "page", title: "Project Beta" },
    word: "Friend",
    ontology: settings,
  });
  assert.equal(sameOut.alreadyLinked, true);
  assert.equal(sameOut.message, "Already linked as Friend");

  // Symmetric reverse direction (p-gamma has Friend:: [[Project Alpha]]).
  const sameSym = checkExistingRelation({
    snapshot,
    owner: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    target: { uid: "p-gamma", kind: "page", title: "Project Gamma" },
    word: "Friend",
    ontology: settings,
  });
  assert.equal(sameSym.alreadyLinked, true);
  assert.equal(sameSym.message, "Already linked as Friend");

  // Linked through a different word -> allowed with info message.
  const diffWord = checkExistingRelation({
    snapshot,
    owner: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    target: { uid: "p-beta", kind: "page", title: "Project Beta" },
    word: "Child",
    ontology: settings,
  });
  assert.equal(diffWord.alreadyLinked, false);
  assert.equal(diffWord.message, "Also linked as Friend");

  // Swapped owner/target: owner is p-parent2, target is center p-alpha, word is Child -> already linked!
  const swappedSame = checkExistingRelation({
    snapshot,
    owner: { uid: "p-parent2", kind: "page", title: "Parent Two" },
    target: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    word: "Child",
    ontology: settings,
  });
  assert.equal(swappedSame.alreadyLinked, true);
  assert.equal(swappedSame.message, "Already linked as Child");

  // Unlinked pair.
  const fresh = checkExistingRelation({
    snapshot,
    owner: { uid: "p-alpha", kind: "page", title: "Project Alpha" },
    target: { uid: "p-new", kind: "page", title: "Fresh" },
    word: "Child",
    ontology: settings,
  });
  assert.equal(fresh.alreadyLinked, false);
  assert.equal(fresh.message, "");
});

test("validateNewWord, appendWordToList, and outcomeStatus handle edge cases", () => {
  assert.deepEqual(validateNewWord("  Theme  "), { ok: true, name: "Theme" });
  assert.equal(validateNewWord("").ok, false);
  assert.equal(validateNewWord("BT_attrDue").ok, false);
  assert.equal(validateNewWord("Aliases").ok, false);
  assert.equal(validateNewWord("roam/meta").ok, false);
  assert.equal(validateNewWord("Bad::Word").ok, false);
  assert.equal(validateNewWord("A, B").ok, false);
  assert.equal(validateNewWord("A|B").ok, false);

  assert.equal(appendWordToList("Parent, Up", "Theme"), "Parent, Up, Theme");
  assert.equal(appendWordToList("Parent, Up", "parent"), "Parent, Up");
  assert.equal(appendWordToList("", "Parent"), "Parent");

  assert.deepEqual(outcomeStatus({ ok: true }), { text: "Added.", showClear: false });
  assert.deepEqual(outcomeStatus({ ok: true, hiddenByFilter: true }), {
    text: "Added. Hidden by the current filter.",
    showClear: true,
  });
  assert.equal(outcomeStatus({ ok: false, reason: "have", word: "Friend" }).text, "Already linked as Friend.");
  assert.ok(outcomeStatus({ ok: false, reason: "changed" }).text.includes("changed"));
  assert.ok(outcomeStatus({ ok: false, reason: "unverified" }).text.includes("verify"));
});

test("planAttributeWrite supports block targets via targetUid", () => {
  assert.deepEqual(
    planAttributeWrite({ attribute: "Child", targetUid: "b-sb-note", existing: null }),
    { ops: [{ op: "create", string: "Child:: ((b-sb-note))" }] },
  );
  assert.deepEqual(
    planAttributeWrite({
      attribute: "Child",
      targetUid: "b-sb-note",
      existing: { uid: "b1", string: "Child:: [[Task One]]" },
    }),
    { ops: [{ op: "update", uid: "b1", string: "Child:: [[Task One]] ((b-sb-note))" }] },
  );
  assert.deepEqual(
    planAttributeWrite({
      attribute: "Child",
      targetUid: "b-sb-note",
      existing: { uid: "b1", string: "Child:: ((b-sb-note))" },
    }),
    { ops: [], reason: "have" },
  );
  assert.deepEqual(
    planAttributeWrite({
      attribute: "Child",
      targetUid: "b-sb-note",
      existing: { uid: "b1", string: "Child::", children: [{ uid: "c1", string: "[[Task One]]" }] },
    }),
    { ops: [{ op: "create", parentUid: "b1", order: "last", string: "((b-sb-note))" }] },
  );
});

test("host.writeAttribute where: 'today' covers all 6 required cases", async () => {
  const fixedNow = new Date();
  const graph = createGraph(fixedNow);
  const host = createFakeHost(graph, { harcs: false });
  const today = host.dailyPage(fixedNow);
  const findToday = () => graph.pages.find((p) => p.uid === today.uid);

  // 1. New parent block on today's page.
  const r1 = await host.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Related",
    title: "Bob",
    where: "today",
  });
  assert.deepEqual(r1, { ok: true });
  const todayPage = findToday();
  const alphaHolder = todayPage.children.find((b) => b.string === "[[Project Alpha]]");
  assert.ok(alphaHolder, "created [[Project Alpha]] top-level block on today's page");
  assert.equal(alphaHolder.children.length, 1);
  assert.equal(alphaHolder.children[0].string, "Related:: [[Bob]]");
  // Verify snapshot of Project Alpha derives it as an outgoing assertion.
  const snap1 = host.snapshot("p-alpha", modelSettings({}));
  assert.ok(
    snap1.out.some((a) => a.attribute === "Related" && a.values.some((v) => v.title === "Bob")),
    "relation written in today's note derives as being about Project Alpha",
  );

  // 2. Reused parent block (same [[Project Alpha]] block reused, new attribute added under it).
  const holderCountBefore = todayPage.children.filter((b) => b.string === "[[Project Alpha]]").length;
  const r2 = await host.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Friend",
    title: "Jane",
    where: "today",
  });
  assert.deepEqual(r2, { ok: true });
  assert.equal(
    todayPage.children.filter((b) => b.string === "[[Project Alpha]]").length,
    holderCountBefore,
    "reused existing [[Project Alpha]] block",
  );
  assert.ok(alphaHolder.children.some((c) => c.string === "Friend:: [[Jane]]"));

  // 3. Existing references-only block under reused parent block -> appended inline.
  const r3 = await host.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Related",
    title: "Jane",
    where: "today",
  });
  assert.deepEqual(r3, { ok: true });
  assert.equal(alphaHolder.children[0].string, "Related:: [[Bob]] [[Jane]]");

  // 4. Existing blank-tailed block with value children under reused parent block -> new child block last.
  const bareUid = graph.addBlock(today.uid, "Child::", { parentUid: alphaHolder.uid });
  graph.addBlock(today.uid, "[[Task One]]", { parentUid: bareUid });
  const r4 = await host.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Child",
    title: "Bob",
    where: "today",
  });
  assert.deepEqual(r4, { ok: true });
  const bareBlk = alphaHolder.children.find((c) => c.uid === bareUid);
  assert.equal(bareBlk.string, "Child::");
  assert.deepEqual(bareBlk.children.map((c) => c.string), ["[[Task One]]", "[[Bob]]"]);

  // 5. Owner is a block -> top-level block ((uid)) on today's page.
  const r5 = await host.writeAttribute({
    centerUid: "b-sb-note",
    attribute: "Friend",
    title: "Bob",
    where: "today",
  });
  assert.deepEqual(r5, { ok: true });
  const blkHolder = todayPage.children.find((b) => b.string === "((b-sb-note))");
  assert.ok(blkHolder, "created ((b-sb-note)) top-level block on today's page");
  assert.equal(blkHolder.children[0].string, "Friend:: [[Bob]]");
  const blkSnap = host.snapshot("b-sb-note", modelSettings({}));
  assert.ok(
    blkSnap.out.some((a) => a.attribute === "Friend" && a.values.some((v) => v.title === "Bob")),
    "relation written in today's note derives as being about the block owner",
  );

  // 6. Today's page missing -> creates today's daily page, then parent block and child attribute.
  const graphMissing = createGraph(fixedNow);
  graphMissing.pages = graphMissing.pages.filter((p) => p.uid !== today.uid);
  const hostMissing = createFakeHost(graphMissing, { harcs: false });
  assert.equal(graphMissing.pages.find((p) => p.uid === today.uid), undefined);
  const r6 = await hostMissing.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Related",
    title: "Bob",
    where: "today",
  });
  assert.deepEqual(r6, { ok: true });
  const createdToday = graphMissing.pages.find((p) => p.uid === today.uid);
  assert.ok(createdToday, "today's daily page was created");
  assert.equal(createdToday.title, today.title);
  assert.equal(createdToday.children.length, 1);
  assert.equal(createdToday.children[0].string, "[[Project Alpha]]");
  assert.equal(createdToday.children[0].children[0].string, "Related:: [[Bob]]");

  // 7. Read-back verification fails when today write does not persist.
  const baseApi = createFakeRoamApi(createGraph(fixedNow), { harcs: false });
  const silentApi = {
    ...baseApi,
    data: {
      ...baseApi.data,
      block: {
        async create() {},
        async update() {},
        async move() {},
        async delete() {},
      },
    },
  };
  const silentHost = createHost({ lifecycle: createLifecycle(), api: silentApi });
  const bad = await silentHost.writeAttribute({
    centerUid: "p-alpha",
    attribute: "Related",
    title: "Bob",
    where: "today",
  });
  assert.deepEqual(bad, { ok: false, reason: "unverified" });
});

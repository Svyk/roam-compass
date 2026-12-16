import assert from "node:assert/strict";
import test from "node:test";

import {
  FACET_WRITE_REASONS,
  MIXED_SENTENCE_MESSAGE,
  isMixedSentence,
  isWritableFacetPreset,
  planFacetSet,
  planFacetUndo,
  selectExistingBlock,
} from "../src/model/facet-write.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

test("isWritableFacetPreset allows writable attribute presets and rejects role, kind, rule, type, and read-only attributes", () => {
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "Status" }), true);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "Priority" }), true);
  assert.equal(isWritableFacetPreset({ source: "role" }), false);
  assert.equal(isWritableFacetPreset({ source: "kind" }), false);
  assert.equal(isWritableFacetPreset({ source: "rule" }), false);
  assert.equal(isWritableFacetPreset({ source: "type" }), false);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "BT_attrDue" }), false);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "Aliases" }), false);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "roam/meta" }), false);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "roam/css" }), false);
  assert.equal(isWritableFacetPreset({ source: "attribute", attribute: "  " }), false);
});

test("isMixedSentence distinguishes pure text, refs-only, class tags, and mixed sentences", () => {
  assert.equal(isMixedSentence("Doing"), false);
  assert.equal(isMixedSentence("Doing #.draft"), false);
  assert.equal(isMixedSentence("[[Doing]]"), false);
  assert.equal(isMixedSentence("[[Doing]] [[Blocked]] #.tag"), false);
  assert.equal(isMixedSentence("  #.hidden  "), false);
  assert.equal(isMixedSentence(""), false);

  assert.equal(isMixedSentence("Currently [[Doing]] this task"), true);
  assert.equal(isMixedSentence("[[Doing]] with extra commentary"), true);
  assert.equal(isMixedSentence("#Doing since Monday"), true);
  assert.equal(isMixedSentence("See ((blk-1)) for status"), true);
});

test("planFacetSet row 1: creates a new attribute block inside roam/meta:: when present, else last on page", () => {
  const plain = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: null,
    oldValues: [],
    newValue: "Done",
    preferRef: false,
  });
  assert.equal(plain.ok, true);
  assert.equal(plain.mode, "create");
  assert.deepEqual(plain.ops, [{ op: "create", parentUid: "p-1", order: "last", string: "Status:: Done" }]);
  assert.equal(plain.before, null);
  assert.equal(plain.after, "Status:: Done");

  const withMeta = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: null,
    metaBlockUid: "b-meta",
    oldValues: [],
    newValue: "Done",
    preferRef: true,
  });
  assert.equal(withMeta.ok, true);
  assert.deepEqual(withMeta.ops, [{ op: "create", parentUid: "b-meta", order: "last", string: "Status:: [[Done]]" }]);
});

test("planFacetSet row 2: refs-only tail keeps page ref, moves only dragged category value, or appends when adding", () => {
  // Single ref move stays page ref
  const single = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: [[Doing]]" },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(single.ok, true);
  assert.deepEqual(single.ops, [{ op: "update", uid: "b-1", string: "Status:: [[Done]]" }]);
  assert.deepEqual(single.guards, [{ uid: "b-1", string: "Status:: [[Doing]]" }]);

  // Multi-value refs move replaces only dragged category value and leaves other values untouched
  const multi = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: [[Blocked]] [[Doing]] [[Urgent]] #.flag" },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(multi.ok, true);
  assert.deepEqual(multi.ops, [{ op: "update", uid: "b-1", string: "Status:: [[Blocked]] [[Done]] [[Urgent]] #.flag" }]);

  // Multi-value when target is already present deduplicates by removing oldToken
  const dedup = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: [[Doing]] [[Done]]" },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(dedup.ok, true);
  assert.deepEqual(dedup.ops, [{ op: "update", uid: "b-1", string: "Status:: [[Done]]" }]);

  // Adding to refs-only tail when oldValues not present appends [[Page]]
  const append = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: [[Blocked]]" },
    oldValues: [],
    newValue: "Done",
  });
  assert.equal(append.ok, true);
  assert.deepEqual(append.ops, [{ op: "update", uid: "b-1", string: "Status:: [[Blocked]] [[Done]]" }]);
});

test("planFacetSet row 3: bare tail with value children updates matching child (preserving ref vs text) or appends child", () => {
  // Ref child move leaves sibling children intact
  const moveRefChild = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-attr",
      string: "Status::",
      children: [
        { uid: "c-1", string: "[[Blocked]]", order: 0 },
        { uid: "c-2", string: "[[Doing]]", order: 1 },
        { uid: "c-lbl", string: "Note:: Keep label", order: 2 },
      ],
    },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(moveRefChild.ok, true);
  assert.deepEqual(moveRefChild.ops, [{ op: "update", uid: "c-2", string: "[[Done]]" }]);
  assert.deepEqual(moveRefChild.guards, [
    { uid: "b-attr", string: "Status::" },
    { uid: "c-2", string: "[[Doing]]" },
  ]);

  // Text child move stays text and preserves class tags
  const moveTextChild = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-attr",
      string: "Status::",
      children: [
        { uid: "c-1", string: "Doing #.draft", order: 0 },
        { uid: "c-2", string: "Blocked", order: 1 },
      ],
    },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(moveTextChild.ok, true);
  assert.deepEqual(moveTextChild.ops, [{ op: "update", uid: "c-1", string: "Done #.draft" }]);

  // Adding a new child under bare attribute with ref children creates [[Done]] last
  const addRefChild = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-attr",
      string: "Status::",
      children: [{ uid: "c-1", string: "[[Blocked]]", order: 0 }],
    },
    oldValues: [],
    newValue: "Done",
  });
  assert.equal(addRefChild.ok, true);
  assert.equal(addRefChild.mode, "create");
  assert.deepEqual(addRefChild.ops, [{ op: "create", parentUid: "b-attr", order: "last", string: "[[Done]]" }]);

  // Adding a new child under bare attribute with text children creates text child last
  const addTextChild = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-attr",
      string: "Status::",
      children: [{ uid: "c-1", string: "Blocked", order: 0 }],
    },
    oldValues: [],
    newValue: "Done",
  });
  assert.equal(addTextChild.ok, true);
  assert.deepEqual(addTextChild.ops, [{ op: "create", parentUid: "b-attr", order: "last", string: "Done" }]);
});

test("planFacetSet row 4: bare tail with no value children writes inline tail", () => {
  const bareText = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-attr",
      string: "Status::",
      children: [{ uid: "c-lbl", string: "Note:: label only", order: 0 }],
    },
    oldValues: [],
    newValue: "Done",
    preferRef: false,
  });
  assert.equal(bareText.ok, true);
  assert.deepEqual(bareText.ops, [{ op: "update", uid: "b-attr", string: "Status:: Done" }]);

  const bareRef = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-attr", string: "Status::", children: [] },
    oldValues: [],
    newValue: "Done",
    preferRef: true,
  });
  assert.equal(bareRef.ok, true);
  assert.deepEqual(bareRef.ops, [{ op: "update", uid: "b-attr", string: "Status:: [[Done]]" }]);
});

test("planFacetSet row 5: text tail replaces value on move and creates sibling block after on unrelated add", () => {
  const moveText = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: Doing #.draft", order: 2, parentUid: "p-1" },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(moveText.ok, true);
  assert.equal(moveText.mode, "update");
  assert.deepEqual(moveText.ops, [{ op: "update", uid: "b-1", string: "Status:: Done #.draft" }]);
  assert.deepEqual(moveText.guards, [{ uid: "b-1", string: "Status:: Doing #.draft" }]);

  const addAfterText = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: Legacy", order: 2, parentUid: "p-1" },
    oldValues: [],
    newValue: "Done",
    preferRef: false,
  });
  assert.equal(addAfterText.ok, true);
  assert.equal(addAfterText.mode, "create");
  assert.deepEqual(addAfterText.ops, [{ op: "create", parentUid: "p-1", order: 3, string: "Status:: Done" }]);
  assert.deepEqual(addAfterText.guards, [{ uid: "b-1", string: "Status:: Legacy" }]);
});

test("planFacetSet refuses mixed sentences, read-only, invalid inputs, changed, have, and forbidden writes", () => {
  // Mixed sentence on inline tail
  const mixedInline = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: { uid: "b-1", string: "Status:: Working on [[Doing]] right now" },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(mixedInline.ok, false);
  assert.equal(mixedInline.reason, "mixed-sentence");
  assert.equal(mixedInline.message, MIXED_SENTENCE_MESSAGE);
  assert.equal(mixedInline.message, "This value is written inside a sentence. Edit it in Roam.");

  // Mixed sentence on child block under bare attribute
  const mixedChild = planFacetSet({
    entityUid: "p-1",
    attribute: "Status",
    existing: {
      uid: "b-1",
      string: "Status::",
      children: [{ uid: "c-1", string: "Still [[Doing]] this item", order: 0 }],
    },
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(mixedChild.ok, false);
  assert.equal(mixedChild.reason, "mixed-sentence");
  assert.equal(mixedChild.message, MIXED_SENTENCE_MESSAGE);

  // Read-only attributes
  for (const attr of ["BT_attrDue", "Aliases", "roam/meta", "roam/js"]) {
    const res = planFacetSet({ entityUid: "p-1", attribute: attr, existing: null, newValue: "X" });
    assert.equal(res.ok, false);
    assert.equal(res.reason, "read-only");
  }

  // Missing entityUid
  assert.equal(planFacetSet({ entityUid: "", attribute: "Status", existing: null, newValue: "Done" }).reason, "missing");

  // Invalid attribute
  assert.equal(planFacetSet({ entityUid: "p-1", attribute: "Bad::Name", existing: null, newValue: "Done" }).reason, "attribute");

  // Invalid value (empty, newline, brackets in ref mode)
  assert.equal(planFacetSet({ entityUid: "p-1", attribute: "Status", existing: null, newValue: "  " }).reason, "value");
  assert.equal(planFacetSet({ entityUid: "p-1", attribute: "Status", existing: null, newValue: "A\nB" }).reason, "value");
  assert.equal(
    planFacetSet({ entityUid: "p-1", attribute: "Status", existing: { uid: "b-1", string: "Status:: [[Doing]]" }, oldValues: ["Doing"], newValue: "Bad[Val]" }).reason,
    "value",
  );

  // Changed attribute block
  assert.equal(
    planFacetSet({ entityUid: "p-1", attribute: "Status", existing: { uid: "b-1", string: "Priority:: High" }, oldValues: ["Doing"], newValue: "Done" }).reason,
    "changed",
  );

  // Already has value
  assert.equal(
    planFacetSet({ entityUid: "p-1", attribute: "Status", existing: { uid: "b-1", string: "Status:: Done" }, oldValues: ["Doing"], newValue: "Done" }).reason,
    "have",
  );
  assert.equal(
    planFacetSet({ entityUid: "p-1", attribute: "Status", existing: { uid: "b-1", string: "Status:: [[Done]]" }, oldValues: [], newValue: "Done" }).reason,
    "have",
  );

  // Forbidden tokens
  assert.equal(
    planFacetSet({ entityUid: "p-1", attribute: "Status", existing: null, newValue: ":harc/v" }).reason,
    "forbidden",
  );
  assert.ok(FACET_WRITE_REASONS["mixed-sentence"]);
});

test("selectExistingBlock picks the block holding oldValues among multiple attribute blocks", () => {
  const blocks = [
    { uid: "b-other", string: "Status:: Blocked" },
    { uid: "b-match", string: "Status:: Doing" },
  ];
  assert.equal(selectExistingBlock(blocks, ["Doing"]).uid, "b-match");
  assert.equal(selectExistingBlock(blocks, []).uid, "b-other");
});

test("planFacetUndo builds guarded restore and guarded delete plans and fails when block changed in Roam", async () => {
  const graph = createGraph();
  const host = createFakeHost(graph);

  // 1. Update Task One's Status:: Doing -> Status:: Done, then Undo restores exact previous string
  const info1 = host.attributeInfo("p-task-1", "Status");
  assert.equal(info1.blocks.length, 1);
  assert.equal(info1.blocks[0].string, "Status:: Doing");

  const setPlan = planFacetSet({
    entityUid: "p-task-1",
    attribute: "Status",
    blocks: info1.blocks,
    metaBlockUid: info1.metaBlockUid,
    oldValues: ["Doing"],
    newValue: "Done",
  });
  assert.equal(setPlan.ok, true);

  const writeRes = await host.applyPlan({
    lockUid: "p-task-1",
    guards: setPlan.guards,
    ops: setPlan.ops,
    verify: {
      kind: "facet-set",
      entityUid: "p-task-1",
      attribute: "Status",
      targetUid: setPlan.targetUid,
      expectedString: setPlan.expectedString,
      expectedValue: setPlan.expectedValue,
    },
  });
  assert.equal(writeRes.ok, true);
  assert.equal(host.attributeInfo("p-task-1", "Status").blocks[0].string, "Status:: Done");

  // Re-read before undo: if someone edited the block in Roam, Undo refuses with "changed"
  graph.setBlock("b-t1-status", "Status:: Reviewed");
  const blockedUndo = planFacetUndo({
    mode: "update",
    uid: "b-t1-status",
    previousString: "Status:: Doing",
    writtenString: "Status:: Done",
  });
  const blockedRes = await host.applyPlan({
    lockUid: "p-task-1",
    guards: blockedUndo.guards,
    ops: blockedUndo.ops,
    verify: blockedUndo.verify,
  });
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.reason, "changed");
  assert.equal(host.attributeInfo("p-task-1", "Status").blocks[0].string, "Status:: Reviewed");

  // Restore to Done, then real Undo succeeds and restores Status:: Doing
  graph.setBlock("b-t1-status", "Status:: Done");
  const okUndoRes = await host.applyPlan({
    lockUid: "p-task-1",
    guards: blockedUndo.guards,
    ops: blockedUndo.ops,
    verify: blockedUndo.verify,
  });
  assert.equal(okUndoRes.ok, true);
  assert.equal(host.attributeInfo("p-task-1", "Status").blocks[0].string, "Status:: Doing");

  // 2. Create on a page with no Status:: block (Programs), then Undo deletes the created block
  const infoProg = host.attributeInfo("p-programs", "Status");
  assert.equal(infoProg.blocks.length, 0);
  const createPlan = planFacetSet({
    entityUid: "p-programs",
    attribute: "Status",
    blocks: infoProg.blocks,
    metaBlockUid: infoProg.metaBlockUid,
    oldValues: [],
    newValue: "Doing",
  });
  const createRes = await host.applyPlan({
    lockUid: "p-programs",
    guards: createPlan.guards,
    ops: createPlan.ops,
    verify: {
      kind: "facet-set",
      entityUid: "p-programs",
      attribute: "Status",
      expectedString: createPlan.expectedString,
      expectedValue: createPlan.expectedValue,
    },
  });
  assert.equal(createRes.ok, true);
  const createdUid = createRes.ops[0].uid;
  assert.equal(host.attributeInfo("p-programs", "Status").blocks.length, 1);

  const undoDeletePlan = planFacetUndo({
    mode: "create",
    uid: createdUid,
    writtenString: "Status:: Doing",
  });
  const undoDeleteRes = await host.applyPlan({
    lockUid: "p-programs",
    guards: undoDeletePlan.guards,
    ops: undoDeletePlan.ops,
    verify: undoDeletePlan.verify,
  });
  assert.equal(undoDeleteRes.ok, true);
  assert.equal(host.attributeInfo("p-programs", "Status").blocks.length, 0);
});

test("planFacetUndo guards a created block against children and the host refuses the delete once one was added", async () => {
  const plan = planFacetUndo({ mode: "create", uid: "b-x", writtenString: "Status:: Doing" });
  assert.equal(plan.guards[0].noChildren, true);

  const graph = createGraph();
  const host = createFakeHost(graph);
  const info = host.attributeInfo("p-programs", "Status");
  const createPlan = planFacetSet({
    entityUid: "p-programs",
    attribute: "Status",
    blocks: info.blocks,
    metaBlockUid: info.metaBlockUid,
    oldValues: [],
    newValue: "Doing",
  });
  const createRes = await host.applyPlan({
    lockUid: "p-programs",
    guards: createPlan.guards,
    ops: createPlan.ops,
    verify: { kind: "facet-set", entityUid: "p-programs", attribute: "Status", expectedString: createPlan.expectedString, expectedValue: createPlan.expectedValue },
  });
  assert.equal(createRes.ok, true);
  const createdUid = createRes.ops[0].uid;
  const childUid = graph.addBlock("p-programs", "My own note", { parentUid: createdUid });

  const undo = planFacetUndo({ mode: "create", uid: createdUid, writtenString: "Status:: Doing" });
  const deletes = [];
  const origCall = host.roamApi.data.block?.delete;
  assert.equal(typeof origCall, "function", "fake Roam api exposes block.delete");
  host.roamApi.data.block.delete = async (arg) => {
    deletes.push(arg);
    return origCall.call(host.roamApi.data.block, arg);
  };
  const res = await host.applyPlan({ lockUid: "p-programs", guards: undo.guards, ops: undo.ops, verify: undo.verify });
  assert.deepEqual(res, { ok: false, reason: "changed" });
  assert.equal(deletes.length, 0);
  assert.equal(host.attributeInfo("p-programs", "Status").blocks.length, 1);
  const kids = host.blockStrings([childUid]);
  assert.equal(kids[childUid], "My own note");
});

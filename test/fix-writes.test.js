import assert from "node:assert/strict";
import test from "node:test";

import { createLifecycle } from "../src/lifecycle.js";
import { planMove } from "../src/model/rewrite.js";
import { createFakeHost, createGraph } from "./harness/fixture.js";

function setup(now = new Date()) {
  const graph = createGraph(now);
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });
  return { graph, lifecycle, host };
}

test("insert relation word on an empty block with children adds a child and leaves the children as they are", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Quiet Notes");
  const empty = graph.addBlock(page, "");
  const c1 = graph.addBlock(page, "call Anna", { parentUid: empty });
  const c2 = graph.addBlock(page, "[[Project Alpha]]", { parentUid: empty });
  const res = await host.insertRelationWord({ mode: "block", word: "Friend", blockUid: empty, windowId: "w1" });
  assert.equal(res.ok, true);
  assert.equal(res.action, "created-child");
  assert.equal(host.blockInfo(empty)?.string, "");
  assert.equal(host.blockInfo(res.uid)?.string, "Friend:: ");
  assert.equal(host.blockInfo(c1)?.string, "call Anna");
  assert.equal(host.blockInfo(c2)?.string, "[[Project Alpha]]");
  await lifecycle.dispose();
});

test("insert relation word still fills an empty block that has no children", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Quiet Notes");
  const empty = graph.addBlock(page, "");
  const res = await host.insertRelationWord({ mode: "block", word: "Friend", blockUid: empty });
  assert.equal(res.action, "updated");
  assert.equal(host.blockInfo(empty)?.string, "Friend:: ");
  await lifecycle.dispose();
});

test("In today's note on a hub owner is verified from the holder block, not the owner's backlinks", async () => {
  const now = new Date();
  const { graph, lifecycle, host } = setup(now);
  const hub = graph.addPage("Hub Page");
  graph.addPage("Someone");
  const realPull = host.roamApi.data.pull;
  host.roamApi.data.pull = (pattern, eid) => {
    const out = realPull(pattern, eid);
    if (out && typeof out === "object" && Array.isArray(out[":block/_refs"])) {
      return { ...out, ":block/_refs": [] };
    }
    return out;
  };
  const res = await host.writeAttribute({ centerUid: hub, attribute: "Friend", title: "Someone", where: "today" });
  assert.deepEqual(res, { ok: true });
  const today = graph.pages.find((p) => p.uid === host.dailyPage(now).uid);
  const holder = today.children.find((b) => b.string === "[[Hub Page]]");
  assert.equal(holder.children[0].string, "Friend:: [[Someone]]");
  await lifecycle.dispose();
});

test("In today's note verification still fails when the holder does not carry the value", async () => {
  const now = new Date();
  const { graph, lifecycle, host } = setup(now);
  const hub = graph.addPage("Hub Page");
  graph.addPage("Someone");
  const realCreate = host.roamApi.data.block.create;
  host.roamApi.data.block.create = async (arg) => {
    if (String(arg?.block?.string ?? "").startsWith("Friend::")) {
      return realCreate({ ...arg, block: { ...arg.block, string: "Friend:: [[Other Person]]" } });
    }
    return realCreate(arg);
  };
  const res = await host.writeAttribute({ centerUid: hub, attribute: "Friend", title: "Someone", where: "today" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "unverified");
  await lifecycle.dispose();
});

test("In today's note removes the new holder when the attribute child fails and the holder is untouched", async () => {
  const now = new Date();
  const { graph, lifecycle, host } = setup(now);
  const hub = graph.addPage("Hub Page");
  graph.addPage("Someone");
  const realCreate = host.roamApi.data.block.create;
  host.roamApi.data.block.create = async (arg) => {
    if (String(arg?.block?.string ?? "").startsWith("Friend::")) throw new Error("boom");
    return realCreate(arg);
  };
  const res = await host.writeAttribute({ centerUid: hub, attribute: "Friend", title: "Someone", where: "today" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "failed");
  assert.equal(res.holderLeft, false);
  const today = graph.pages.find((p) => p.uid === host.dailyPage(now).uid);
  assert.equal((today?.children ?? []).some((b) => b.string === "[[Hub Page]]"), false);
  await lifecycle.dispose();
});

test("In today's note leaves the new holder and says so when it gained a child", async () => {
  const now = new Date();
  const { graph, lifecycle, host } = setup(now);
  const hub = graph.addPage("Hub Page");
  graph.addPage("Someone");
  const realCreate = host.roamApi.data.block.create;
  host.roamApi.data.block.create = async (arg) => {
    if (String(arg?.block?.string ?? "").startsWith("Friend::")) {
      const today = graph.pages.find((p) => p.uid === host.dailyPage(now).uid);
      const holder = today.children.find((b) => b.string === "[[Hub Page]]");
      graph.addBlock(today.uid, "typed meanwhile", { parentUid: holder.uid });
      throw new Error("boom");
    }
    return realCreate(arg);
  };
  const res = await host.writeAttribute({ centerUid: hub, attribute: "Friend", title: "Someone", where: "today" });
  assert.equal(res.ok, false);
  assert.equal(res.reason, "failed");
  assert.equal(res.holderLeft, true);
  const today = graph.pages.find((p) => p.uid === host.dailyPage(now).uid);
  const holder = today.children.find((b) => b.string === "[[Hub Page]]");
  assert.equal(holder.children[0].string, "typed meanwhile");
  await lifecycle.dispose();
});

test("undo of an update refuses when the block gained a child after the write", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Typed Page");
  const block = graph.addBlock(page, "Type:: [[Article]]");
  const res = await host.writeAttribute({
    centerUid: page, attribute: "Type", title: "Book", form: "text", replaceSingle: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.undo?.op, "update");
  graph.addBlock(page, "kept thought", { parentUid: block });
  const undone = await host.undoAttributeWrite(res.undo);
  assert.equal(undone.ok, false);
  assert.equal(undone.reason, "changed");
  assert.equal(host.blockInfo(block)?.string, "Type:: Book");
  await lifecycle.dispose();
});

test("undo of an update refuses when children that existed at write time are gone", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Typed Page");
  const block = graph.addBlock(page, "Type:: Book");
  const child = graph.addBlock(page, "side note", { parentUid: block });
  const res = await host.writeAttribute({
    centerUid: page, attribute: "Type", title: "Article", form: "text", replaceSingle: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.undo?.op, "update");
  await host.roamApi.data.block.delete({ block: { uid: child } });
  const undone = await host.undoAttributeWrite(res.undo);
  assert.equal(undone.ok, false);
  assert.equal(undone.reason, "changed");
  await lifecycle.dispose();
});

test("undo of an update still restores when the children are unchanged", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Typed Page");
  const block = graph.addBlock(page, "Type:: [[Article]]");
  const res = await host.writeAttribute({
    centerUid: page, attribute: "Type", title: "Book", form: "text", replaceSingle: true,
  });
  const undone = await host.undoAttributeWrite(res.undo);
  assert.equal(undone.ok, true);
  assert.equal(host.blockInfo(block)?.string, "Type:: [[Article]]");
  await lifecycle.dispose();
});

test("Set type with an empty Type block and one valued Type block replaces the valued block", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Mixed Types");
  graph.addPage("Article");
  const empty = graph.addBlock(page, "Type::");
  const valued = graph.addBlock(page, "Type:: Book");
  const res = await host.writeAttribute({
    centerUid: page, attribute: "Type", title: "Article", form: "ref", replaceSingle: true,
  });
  assert.equal(res.ok, true);
  assert.equal(res.action, "replaced");
  assert.equal(res.count, 1);
  assert.equal(host.blockInfo(valued)?.string, "Type:: [[Article]]");
  assert.equal(host.blockInfo(empty)?.string, "Type::");
  await lifecycle.dispose();
});

test("planMove creates the new attribute block before it removes the token from the source", () => {
  const source = { uid: "src", string: "Friend:: [[A]] [[B]]", order: 3, parentUid: "page", children: [] };
  const plan = planMove({ source, fromAttribute: "Friend", toAttribute: "Parent", value: { uid: "a", title: "A" }, newUid: "new-uid" });
  assert.deepEqual(plan.ops.map((op) => op.op), ["create", "update"]);
  assert.equal(plan.ops[0].string, "Parent:: [[A]]");
  assert.equal(plan.ops[1].string, "Friend:: [[B]]");
  const holderSource = {
    uid: "src", string: "Friend::", order: 3, parentUid: "page",
    children: [{ uid: "v1", string: "[[A]] [[B]]", order: 0 }, { uid: "v2", string: "[[C]]", order: 1 }],
  };
  const child = planMove({ source: holderSource, fromAttribute: "Friend", toAttribute: "Parent", value: { uid: "a", title: "A" }, newUid: "new-uid" });
  assert.deepEqual(child.ops.map((op) => op.op), ["create", "update"]);
});

test("a failed create while moving a tail value leaves the value in its source block", async () => {
  const { graph, lifecycle, host } = setup();
  const page = graph.addPage("Mover Page");
  graph.addPage("Alpha Two");
  graph.addPage("Beta Two");
  const src = graph.addBlock(page, "Friend:: [[Alpha Two]] [[Beta Two]]");
  const realCreate = host.roamApi.data.block.create;
  host.roamApi.data.block.create = async () => { throw new Error("boom"); };
  await assert.rejects(host.move({
    sourceUid: src, fromAttribute: "Friend", toAttribute: "Parent", value: { title: "Alpha Two" },
  }));
  host.roamApi.data.block.create = realCreate;
  assert.equal(host.blockInfo(src)?.string, "Friend:: [[Alpha Two]] [[Beta Two]]");
  await lifecycle.dispose();
});

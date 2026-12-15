import assert from "node:assert/strict";
import test from "node:test";

import { draggedBlockUid, draggedLinkItem, roamUidFromUrl } from "../src/view/features/drop.js";

function makeTarget({ bullet = null, container = null, main = null, windowHeaders = false } = {}) {
  const target = {
    closest(selector) {
      if (selector === ".window-headers") return windowHeaders ? {} : null;
      if (selector === "span.rm-bullet") return bullet;
      return null;
    },
  };
  if (bullet) {
    bullet.closest = (selector) => {
      if (selector === ".roam-block-container") return container;
      if (selector === ".rm-block-main") return main;
      return null;
    };
  }
  return target;
}

test("draggedBlockUid reads data-block-uid from closest .roam-block-container", () => {
  const target = makeTarget({
    bullet: {},
    container: { getAttribute: (name) => (name === "data-block-uid" ? "l8we40Z2I" : null) },
  });
  assert.equal(draggedBlockUid(target), "l8we40Z2I");
});

test("draggedBlockUid falls back to the last 9 chars of .rm-block__input id only when preceded by -", () => {
  const target = makeTarget({
    bullet: {},
    container: { getAttribute: () => null },
    main: {
      querySelector: (sel) => (sel === ".rm-block__input" ? { id: "block-input-sidebar-block-l8we40Z2I-l8we40Z2I" } : null),
    },
  });
  assert.equal(draggedBlockUid(target), "l8we40Z2I");

  const longCustom = makeTarget({
    bullet: {},
    container: { getAttribute: () => null },
    main: {
      querySelector: (sel) => (sel === ".rm-block__input" ? { id: "block-input-customlonguid12345" } : null),
    },
  });
  assert.equal(draggedBlockUid(longCustom), null);
});

test("draggedBlockUid ignores window-headers and non-bullet drags", () => {
  assert.equal(draggedBlockUid(makeTarget({ windowHeaders: true })), null);
  assert.equal(draggedBlockUid(makeTarget({ bullet: null })), null);
  assert.equal(draggedBlockUid(null), null);
});

test("roamUidFromUrl recognises page and block URLs for the current graph only", () => {
  assert.deepEqual(
    roamUidFromUrl("https://roamresearch.com/#/app/mygraph/page/p-beta", "mygraph"),
    { uid: "p-beta", kind: "page" },
  );
  assert.deepEqual(
    roamUidFromUrl("https://roamresearch.com/#/app/mygraph/block/b-123", "mygraph"),
    { uid: "b-123", kind: "block" },
  );
  assert.deepEqual(
    roamUidFromUrl("https://roamresearch.com/#/offline/mygraph/page/p-beta", "mygraph"),
    { uid: "p-beta", kind: "page" },
  );
  assert.deepEqual(
    roamUidFromUrl("#/app/mygraph/page/p-beta", "mygraph"),
    { uid: "p-beta", kind: "page" },
  );
  assert.deepEqual(
    roamUidFromUrl("#/page/p-beta", "mygraph"),
    { uid: "p-beta", kind: "page" },
  );
  assert.deepEqual(
    roamUidFromUrl("# comment\nhttps://roamresearch.com/#/app/mygraph/page/p-beta\n", "mygraph"),
    { uid: "p-beta", kind: "page" },
  );
  // Different graph is ignored.
  assert.equal(roamUidFromUrl("https://roamresearch.com/#/app/other/page/p-beta", "mygraph"), null);
  // External sites and non-Roam text are ignored.
  assert.equal(roamUidFromUrl("https://example.com/page/p-beta", "mygraph"), null);
  assert.equal(roamUidFromUrl("just plain text", "mygraph"), null);
  assert.equal(roamUidFromUrl("", "mygraph"), null);
});

test("draggedLinkItem reads anchor href outside Compass and window-headers", () => {
  const link = { getAttribute: (name) => (name === "href" ? "#/app/mygraph/page/p-beta" : null) };
  const target = {
    closest(selector) {
      if (selector === "a[href]") return link;
      return null;
    },
  };
  assert.deepEqual(draggedLinkItem(target, "mygraph"), { uid: "p-beta", kind: "page" });
  assert.equal(draggedLinkItem(target, "other-graph"), null);

  const insideCompass = {
    closest(selector) {
      if (selector === ".window-headers, .compass-root") return {};
      if (selector === "a[href]") return link;
      return null;
    },
  };
  assert.equal(draggedLinkItem(insideCompass, "mygraph"), null);
});

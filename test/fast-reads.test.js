import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALIAS_PULL,
  CENTER_PULL,
  CHILD_PRESENCE_PULL,
  createHost,
  DAY_STATE_PULL,
  DRAWING_REF_PULL,
  entityOf,
  INCOMING_ATTR_PULL,
  OUTLINE_PULL,
  REFS_TEXT_PULL,
} from "../src/host.js";
import { createLifecycle } from "../src/lifecycle.js";
import { deriveBlockAssertion, isProxyAttribute } from "../src/model/attrs.js";
import { CROSS_PULL } from "../src/model/batch7.js";
import { monthGrid } from "../src/model/calendar.js";
import { modelSettings } from "../src/model/neighborhood.js";
import { parseAttribute, tailShape, tokenMatches } from "../src/model/text.js";
import { isRoamBlockEditor, mountOverlay } from "../src/view/overlay.js";
import { createFakeHost, createFakeRoamApi, createGraph } from "./harness/fixture.js";

const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const SRC_DIR = join(ROOT_DIR, "src");

// ---- 1. Static guard: zero list-input datalog queries anywhere in src/ ----

const LIST_QUERY_ALLOWLIST = [];

function walkJsFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) files.push(...walkJsFiles(full));
    else if (entry.endsWith(".js")) files.push(full);
  }
  return files;
}

// Extract string and template literal contents from JS source.
function extractStringLiterals(source) {
  const literals = [];
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < n && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      let out = "";
      i += 1;
      while (i < n) {
        const c = source[i];
        if (c === "\\") {
          out += source.slice(i, i + 2);
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        out += c;
        i += 1;
      }
      literals.push(out);
      continue;
    }
    i += 1;
  }
  return literals;
}

function hasCollectionBindingInQuery(query) {
  if (typeof query !== "string" || !query.includes(":find") || !query.includes(":in")) return false;
  const inStart = query.indexOf(":in");
  const whereStart = query.indexOf(":where", inStart);
  const inClause = whereStart > inStart ? query.slice(inStart, whereStart) : query.slice(inStart);
  return /\.\.\.\s*\]/.test(inClause);
}

test("no query string anywhere in src/ contains a collection binding in :in", () => {
  // Prove the detector catches a list-input query if one were added back.
  assert.equal(
    hasCollectionBindingInQuery("[:find ?uid ?s :in $ [?uid ...] :where [?p :block/uid ?uid]]"),
    true,
  );
  assert.equal(
    hasCollectionBindingInQuery("[:find ?uid :in $ ?title :where [?p :node/title ?title]]"),
    false,
  );

  const violations = [];
  for (const file of walkJsFiles(SRC_DIR)) {
    const rel = relative(ROOT_DIR, file);
    if (LIST_QUERY_ALLOWLIST.includes(rel)) continue;
    const source = readFileSync(file, "utf8");
    for (const literal of extractStringLiterals(source)) {
      if (hasCollectionBindingInQuery(literal)) {
        violations.push({ file: rel, query: literal.slice(0, 120) });
      }
    }
  }
  assert.deepEqual(violations, [], `Found list-input datalog queries in src/: ${JSON.stringify(violations)}`);
});

// ---- 2. Fixture strict pull & pull_many semantics ----

test("fixture pull_many preserves input order, returns null for missing entities, honors :limit and default 1000 cap, and throws on unsupported patterns", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const api = createFakeRoamApi(graph, { harcs: false });

  // Input order + null for missing + lookup refs by :block/uid and :node/title
  const res = api.data.pull_many(
    CHILD_PRESENCE_PULL,
    [
      [":block/uid", "p-empty"],
      [":block/uid", "does-not-exist"],
      [":block/uid", "p-alpha"],
      [":node/title", "Task One"],
      [":node/title", "No Such Page"],
    ],
  );
  assert.equal(res.length, 5);
  assert.equal(res[0][":block/uid"], "p-empty");
  assert.equal(res[0][":block/children"], undefined);
  assert.equal(res[1], null);
  assert.equal(res[2][":block/uid"], "p-alpha");
  assert.equal(res[2][":block/children"].length, 1, ":limit 1 returns at most 1 child");
  assert.equal(res[3][":block/uid"], "p-task-1");
  assert.equal(res[3][":block/children"].length, 1);
  assert.equal(res[4], null);

  // :limit 0, :limit 2, :limit nil, and reverse attribute :block/_refs with :limit 1
  const lim0 = api.data.pull("[:block/uid {(:block/children :limit 0) [:block/uid]}]", '[:block/uid "p-alpha"]');
  assert.equal(lim0[":block/children"], undefined);
  const lim2 = api.data.pull("[:block/uid {(:block/children :limit 2) [:block/uid]}]", '[:block/uid "p-alpha"]');
  assert.equal(lim2[":block/children"].length, 2);
  const rev1 = api.data.pull(DAY_STATE_PULL, '[:block/uid "03-27-2026"]');
  assert.equal(rev1[":block/children"], undefined);
  assert.equal(rev1[":block/_refs"].length, 1, "reverse :block/_refs honors :limit 1");

  // Default 1,000 cap on unlimited many-valued relation vs :limit nil returning all
  const bigUid = graph.addPage("Big Page", { uid: "p-big" });
  const bigPage = graph.pages.find((p) => p.uid === bigUid);
  for (let i = 0; i < 1050; i += 1) {
    bigPage.children.push({
      uid: `b-big-${i}`,
      string: `Item ${i}`,
      order: i,
      editTime: 1_700_000_000_000,
      createTime: 1_700_000_000_000,
      children: [],
    });
  }
  const bigApi = createFakeRoamApi(graph, { harcs: false });
  const capped = bigApi.data.pull("[:block/uid {:block/children [:block/uid]}]", '[:block/uid "p-big"]');
  assert.equal(capped[":block/children"].length, 1000, "omitting :limit caps at 1000 like Roam");
  const uncapped = bigApi.data.pull("[:block/uid {(:block/children :limit nil) [:block/uid]}]", '[:block/uid "p-big"]');
  assert.equal(uncapped[":block/children"].length, 1050, ":limit nil returns all entries");

  // Unsupported pull patterns and lookup refs must throw
  const badPatterns = [
    "",
    "[]",
    "[foo]",
    "[:block/uid",
    "[:block/uid] extra",
    "[:block/uid {}]",
    "[:block/uid {:block/string [:block/uid]}]",
    "[:block/uid {:block/children :block/uid}]",
    "[:block/uid {(:block/children :default 0) [:block/uid]}]",
    "[:block/uid {(:block/children :limit -1) [:block/uid]}]",
    "[:block/uid {(:block/children :limit abc) [:block/uid]}]",
    "[:block/uid {(:block/children :limit 1) ...}]",
    "[:block/uid {(:block/string :limit 1) [:block/uid]}]",
  ];
  for (const bad of badPatterns) {
    assert.throws(
      () => api.data.pull(bad, '[:block/uid "p-alpha"]'),
      `expected unsupported pull pattern to throw: ${bad}`,
    );
  }
  assert.throws(() => api.data.pull("[:block/uid]", "p-alpha"), "bare string lookup ref must throw");
  assert.throws(() => api.data.pull("[:block/uid]", [":block/string", "x"]), "unsupported lookup ref attr must throw");
  assert.throws(() => api.data.pull_many("[:block/uid]", "not-an-array"), "non-array pull_many eids must throw");
});

// ---- 3. Hub incoming relations: old read vs new read field-by-field in both modes ----

function oldReadIncoming(api, center, pulled, proxyNames, harcInSourceUids) {
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
  const rawToTree = (raw, parentUid = null) => {
    const uid = raw?.[":block/uid"];
    if (typeof uid !== "string" || !uid) return null;
    const out = { uid };
    if (typeof raw[":node/title"] === "string") out.title = raw[":node/title"];
    if (typeof raw[":block/string"] === "string") out.string = raw[":block/string"];
    if (Number.isFinite(raw[":block/order"])) out.order = raw[":block/order"];
    if (Number.isFinite(raw[":edit/time"])) out.editTime = raw[":edit/time"];
    if (Number.isFinite(raw[":create/time"])) out.createTime = raw[":create/time"];
    if (typeof parentUid === "string") out.parentUid = parentUid;
    if (raw[":block/refs"] != null) {
      const refs = asList(raw[":block/refs"]).map(entityOf).filter(Boolean);
      if (refs.length) out.refs = refs;
    }
    if (raw[":block/children"] != null) {
      out.children = asList(raw[":block/children"]).map((c) => rawToTree(c, uid)).filter(Boolean).sort(byOrder);
    }
    return out;
  };
  const OLD_PARENT_UID_PULL = "[:block/uid {:block/_children [:block/uid]}]";
  const OLD_ATTR_PARENT_PULL = `[:block/uid :node/title :block/string :block/order :edit/time :create/time {:block/refs [:block/uid :node/title :edit/time :create/time :block/string ${REFS_TEXT_PULL}]} {:block/_children [:block/uid]}]`;
  const OLD_REF_CAND_PULL = "[:block/uid {:block/_children [:block/uid :block/string]} {:block/children [:block/uid]}]";

  const target = center.kind === "page" ? { uid: center.uid, title: center.title } : { uid: center.uid };
  const sorted = [...asList(pulled?.[":block/_refs"])]
    .filter((b) => typeof b?.[":block/uid"] === "string" && b[":block/uid"] && typeof b?.[":block/string"] === "string")
    .sort((a, b) => (a[":block/uid"] < b[":block/uid"] ? -1 : a[":block/uid"] > b[":block/uid"] ? 1 : 0));

  const refCandidates = [];
  const inlineInUids = [];
  for (const block of sorted) {
    const uid = block[":block/uid"];
    const string = block[":block/string"];
    const parsed = parseAttribute(string);
    if (parsed) {
      if (inlineInUids.length >= 500 || isProxyAttribute(parsed.name, proxyNames)) continue;
      const shape = tailShape(parsed.tail);
      if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, target))) inlineInUids.push(uid);
    } else {
      if (refCandidates.length >= 500) continue;
      const shape = tailShape(string);
      if (shape.kind === "refs" && shape.values.some((token) => tokenMatches(token, target))) {
        refCandidates.push({ uid, string, isSingleRef: shape.values.length === 1 });
      }
    }
  }

  const bareInParentUids = [];
  if (refCandidates.length) {
    const rows = api.pull_many(OLD_REF_CAND_PULL, refCandidates.map((c) => [":block/uid", c.uid])) ?? [];
    for (let i = 0; i < refCandidates.length; i += 1) {
      const parent = asList(rows[i]?.[":block/_children"])[0];
      const pUid = parent?.[":block/uid"];
      const pStr = parent?.[":block/string"];
      if (typeof pUid === "string" && pUid && typeof pStr === "string") {
        const parsed = parseAttribute(pStr);
        if (parsed && !isProxyAttribute(parsed.name, proxyNames) && tailShape(parsed.tail).kind === "bare") {
          bareInParentUids.push(pUid);
        }
      }
    }
  }
  if (
    center.kind === "block"
    && !parseAttribute(center.string)
    && tailShape(center.string).kind !== "refs"
    && typeof center.parent?.uid === "string"
    && typeof center.parent?.string === "string"
  ) {
    const parsed = parseAttribute(center.parent.string);
    if (parsed && !isProxyAttribute(parsed.name, proxyNames) && tailShape(parsed.tail).kind === "bare") {
      bareInParentUids.push(center.parent.uid);
    }
  }

  const incomingAttrUids = [...new Set([...inlineInUids, ...bareInParentUids])]
    .filter((uid) => !harcInSourceUids.has(uid))
    .sort()
    .slice(0, 500);
  if (!incomingAttrUids.length) return [];

  const details = api.pull_many(OUTLINE_PULL, incomingAttrUids.map((u) => [":block/uid", u])) ?? [];
  const pLinks = api.pull_many(OLD_PARENT_UID_PULL, incomingAttrUids.map((u) => [":block/uid", u])) ?? [];
  const directParents = [];
  const pByAttr = new Map();
  for (let i = 0; i < incomingAttrUids.length; i += 1) {
    const pUid = asList(pLinks[i]?.[":block/_children"])[0]?.[":block/uid"];
    if (typeof pUid === "string" && pUid) {
      pByAttr.set(incomingAttrUids[i], pUid);
      directParents.push(pUid);
    }
  }

  const rawByUid = new Map();
  let frontier = [...new Set(directParents)];
  const seen = new Set(frontier);
  for (let depth = 0; depth < 16 && frontier.length > 0; depth += 1) {
    const fetched = api.pull_many(OLD_ATTR_PARENT_PULL, frontier.map((u) => [":block/uid", u])) ?? [];
    const next = [];
    for (let i = 0; i < frontier.length; i += 1) {
      const uid = frontier[i];
      const raw = fetched[i];
      rawByUid.set(uid, raw);
      if (!raw || typeof raw[":block/string"] !== "string") continue;
      const parsed = parseAttribute(raw[":block/string"]);
      if (parsed && isProxyAttribute(parsed.name, proxyNames)) {
        const upUid = asList(raw[":block/_children"])[0]?.[":block/uid"];
        if (typeof upUid === "string" && upUid && !seen.has(upUid)) {
          seen.add(upUid);
          next.push(upUid);
        }
      }
    }
    frontier = next;
  }
  const nodeByUid = new Map();
  const build = (uid, active = new Set()) => {
    if (!uid || active.has(uid)) return null;
    if (nodeByUid.has(uid)) return nodeByUid.get(uid);
    const raw = rawByUid.get(uid);
    if (!raw) return null;
    const node = rawToTree(raw);
    if (!node) return null;
    const nextActive = new Set(active);
    nextActive.add(uid);
    const upUid = asList(raw[":block/_children"])[0]?.[":block/uid"];
    if (typeof upUid === "string" && upUid && rawByUid.has(upUid)) node.parent = build(upUid, nextActive);
    nodeByUid.set(uid, node);
    return node;
  };
  for (const uid of rawByUid.keys()) build(uid);

  const out = [];
  for (let i = 0; i < incomingAttrUids.length; i += 1) {
    const raw = details[i];
    const pUid = pByAttr.get(incomingAttrUids[i]);
    if (!raw || !pUid) continue;
    const treeNode = rawToTree(raw, pUid);
    if (!treeNode) continue;
    treeNode.parent = nodeByUid.get(pUid) ?? null;
    const assertion = deriveBlockAssertion(treeNode, { proxyNames });
    if (!assertion || !assertion.values.some((v) => v?.uid === center.uid)) continue;
    out.push({
      uid: assertion.uid,
      attribute: assertion.attribute,
      entity: assertion.entity,
      source: assertion.source,
      valueSourceUids: assertion.valueSourceUids,
      labels: assertion.labels,
    });
  }
  return out;
}

test("hub incoming relations match the old OUTLINE_PULL read field-by-field in both modes and avoid recursive pulls on ordinary attrs", async () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const hubUid = graph.addPage("Rich Hub", { uid: "p-rich-hub" });

  // 1. Direct page inline attr with deep 4-level prose subtree (must not be traversed deeply).
  const pDirect = graph.addPage("Direct Source", { uid: "p-src-direct" });
  const bDirect = graph.addBlock(pDirect, "Parent:: [[Rich Hub]]", { uid: "b-hub-direct" });
  const bNote1 = graph.addBlock(pDirect, "Direct prose child mentioning [[Budget]]", { parentUid: bDirect, uid: "b-hub-d1" });
  const bNote2 = graph.addBlock(pDirect, "Deep grandchild mentioning [[Roadmap]]", { parentUid: bNote1, uid: "b-hub-d2" });
  graph.addBlock(pDirect, "Deep great-grandchild", { parentUid: bNote2, uid: "b-hub-d3" });

  // 2. Bare-tail attr with value children, inline label, bare-tail label, and roam/meta:: label.
  const pBare = graph.addPage("Bare Source", { uid: "p-src-bare" });
  const bBare = graph.addBlock(pBare, "Owner::", { uid: "b-hub-bare" });
  graph.addBlock(pBare, "[[Rich Hub]]", { parentUid: bBare, uid: "b-hub-bare-v1" });
  graph.addBlock(pBare, "[[Project Beta]]", { parentUid: bBare, uid: "b-hub-bare-v2" });
  graph.addBlock(pBare, "Role:: Lead", { parentUid: bBare, uid: "b-hub-bare-lbl1" });
  const bBareLbl = graph.addBlock(pBare, "Scope::", { parentUid: bBare, uid: "b-hub-bare-lbl2" });
  graph.addBlock(pBare, "Global", { parentUid: bBareLbl, uid: "b-hub-bare-lbl2-val" });
  const bMetaLbl = graph.addBlock(pBare, "roam/meta::", { parentUid: bBare, uid: "b-hub-bare-meta" });
  graph.addBlock(pBare, "Since:: 2026", { parentUid: bMetaLbl, uid: "b-hub-bare-since" });

  // 3. Nested inside roam/meta:: and CustomProxy:: on a page.
  const pProxy = graph.addPage("Proxy Source", { uid: "p-src-proxy" });
  const bWrap1 = graph.addBlock(pProxy, "roam/meta::", { uid: "b-hub-pmeta" });
  const bWrap2 = graph.addBlock(pProxy, "CustomProxy::", { parentUid: bWrap1, uid: "b-hub-pcustom" });
  graph.addBlock(pProxy, "Friend:: [[Rich Hub]]", { parentUid: bWrap2, uid: "b-hub-pfriend" });

  // 4. Single-reference page parent AND single-reference block parent.
  const pSingle = graph.addPage("Single Ref Log", { uid: "p-src-single" });
  const bSinglePage = graph.addBlock(pSingle, "[[Project Alpha]] #.daily", { uid: "b-hub-sp" });
  graph.addBlock(pSingle, "Related:: [[Rich Hub]]", { parentUid: bSinglePage, uid: "b-hub-sp-attr" });
  const bSingleBlk = graph.addBlock(pSingle, "((b-tb-slot))", { uid: "b-hub-sb" });
  graph.addBlock(pSingle, "Related:: [[Rich Hub]]", { parentUid: bSingleBlk, uid: "b-hub-sb-attr" });

  // 5. Ordinary block parent carrying a nested block reference.
  const pBlk = graph.addPage("Task Source", { uid: "p-src-task" });
  const bTask = graph.addBlock(pBlk, "{{[[TODO]]}} Follow up on ((b-tb-slot))", { uid: "b-hub-task" });
  graph.addBlock(pBlk, "Due on:: [[Rich Hub]]", { parentUid: bTask, uid: "b-hub-task-attr" });

  // 6. Plain-text value child block as center.
  const pPlain = graph.addPage("Plain Val Source", { uid: "p-src-plain" });
  const bPlainAttr = graph.addBlock(pPlain, "Notes::", { uid: "b-hub-plain-attr" });
  const bPlainCenter = graph.addBlock(pPlain, "Plain value target", { parentUid: bPlainAttr, uid: "b-hub-plain-val" });

  const settings = modelSettings({});
  const proxyNames = new Set(["roam/meta", "CustomProxy"]);
  const refNoHarcApi = createFakeRoamApi(graph, { harcs: false });

  for (const harcs of [false, true]) {
    const host = createFakeHost(graph, { harcs });
    for (const targetUid of [hubUid, bPlainCenter]) {
      const snap = host.snapshot(targetUid, settings);
      const pulled = refNoHarcApi.data.pull(CENTER_PULL, `[:block/uid "${targetUid}"]`);
      const oldIn = oldReadIncoming(refNoHarcApi.data, snap.center, pulled, proxyNames, new Set());
      assert.deepEqual(snap.in, oldIn, `incoming assertions mismatch for ${targetUid} (harcs=${harcs})`);
    }
  }

  // Verify an ordinary hub (without proxy/bare-label children) NEVER calls OUTLINE_PULL via pull_many on incoming attrs.
  const simpleGraph = createGraph(new Date(2026, 11, 15));
  const simpleHub = simpleGraph.addPage("Simple Hub", { uid: "p-simple-hub" });
  const bulkPage = simpleGraph.addPage("Bulk Hub Links", { uid: "p-simple-bulk" });
  for (let i = 0; i < 40; i += 1) {
    const aUid = simpleGraph.addBlock(bulkPage, "Parent:: [[Simple Hub]]", { uid: `b-sh-${i}` });
    const d1 = simpleGraph.addBlock(bulkPage, `Child note ${i}`, { parentUid: aUid, uid: `b-sh-c1-${i}` });
    simpleGraph.addBlock(bulkPage, `Deep note ${i}`, { parentUid: d1, uid: `b-sh-c2-${i}` });
  }
  const baseApi = createFakeRoamApi(simpleGraph, { harcs: false });
  const pullManyPatterns = [];
  const wrappedApi = {
    ...baseApi,
    data: {
      ...baseApi.data,
      pull_many(pattern, refs) {
        pullManyPatterns.push(pattern);
        return baseApi.data.pull_many(pattern, refs);
      },
    },
  };
  const lifecycle = createLifecycle();
  try {
    const host = createHost({ lifecycle, api: wrappedApi });
    const snap = host.snapshot(simpleHub, settings);
    assert.equal(snap.in.length, 40);
    assert.ok(pullManyPatterns.includes(INCOMING_ATTR_PULL), "uses shallow INCOMING_ATTR_PULL");
    assert.equal(pullManyPatterns.includes(OUTLINE_PULL), false, "must NOT pull incoming attrs with recursive OUTLINE_PULL");
    assert.equal(
      pullManyPatterns.includes("[:block/uid {:block/_children [:block/uid]}]"),
      false,
      "parent uids are fetched in INCOMING_ATTR_PULL without a separate PARENT_UID_PULL call",
    );
  } finally {
    await lifecycle.dispose();
  }
});

// ---- 4. Typing-aware reload delay with fake clock ----

function makeStubDom() {
  const listeners = new Map();
  const makeNode = (tag) => {
    const attrs = new Map();
    const classes = new Set();
    const nodeListeners = [];
    const node = {
      tagName: String(tag).toUpperCase(),
      nodeType: 1,
      hidden: false,
      tabIndex: 0,
      textContent: "",
      value: "",
      title: "",
      type: "",
      autocomplete: "",
      placeholder: "",
      dataset: {},
      style: {
        props: {},
        setProperty(k, v) { this.props[k] = v; },
        removeProperty(k) { delete this.props[k]; },
      },
      children: [],
      parentNode: null,
      isConnected: true,
      _listeners: nodeListeners,
      get className() { return [...classes].join(" "); },
      set className(val) {
        classes.clear();
        for (const token of String(val ?? "").split(/\s+/).filter(Boolean)) classes.add(token);
      },
      classList: {
        add(...items) { for (const c of items) if (c) classes.add(c); },
        remove(...items) { for (const c of items) classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          if (force === true) { classes.add(c); return true; }
          if (force === false) { classes.delete(c); return false; }
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c);
          return true;
        },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
        if (k === "class") node.className = v;
      },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      matches(selector) {
        if (selector === "textarea.rm-block-input") {
          return node.tagName === "TEXTAREA" && classes.has("rm-block-input");
        }
        return false;
      },
      append(...items) {
        for (const item of items) {
          if (!item || typeof item !== "object") continue;
          item.parentNode = node;
          node.children.push(item);
        }
      },
      prepend(...items) {
        for (const item of items.reverse()) {
          if (!item || typeof item !== "object") continue;
          item.parentNode = node;
          node.children.unshift(item);
        }
      },
      insertBefore(item, ref) {
        if (!item) return item;
        item.parentNode = node;
        const idx = node.children.indexOf(ref);
        if (idx >= 0) node.children.splice(idx, 0, item);
        else node.children.push(item);
        return item;
      },
      replaceChildren(...items) {
        node.children = [];
        node.append(...items);
      },
      remove() {
        if (!node.parentNode) return;
        node.parentNode.children = node.parentNode.children.filter((c) => c !== node);
        node.parentNode = null;
      },
      contains(target) {
        if (target === node) return true;
        return node.children.some((c) => typeof c.contains === "function" && c.contains(target));
      },
      focus() {},
      blur() {},
      select() {},
      getBoundingClientRect() { return { left: 0, top: 0, right: 1200, bottom: 800, width: 1200, height: 800 }; },
      addEventListener(type, fn, opts) { nodeListeners.push({ type, fn, opts }); },
      removeEventListener(type, fn) {
        const idx = nodeListeners.findIndex((l) => l.type === type && l.fn === fn);
        if (idx >= 0) nodeListeners.splice(idx, 1);
      },
      querySelectorAll(selector) {
        const out = [];
        const matchCls = selector.startsWith(".") ? selector.slice(1) : null;
        const walk = (el) => {
          for (const child of el.children ?? []) {
            if (matchCls && child.classList?.contains(matchCls)) out.push(child);
            walk(child);
          }
        };
        walk(node);
        return out;
      },
      querySelector(selector) { return node.querySelectorAll(selector)[0] ?? null; },
    };
    return node;
  };

  const body = makeNode("body");
  const documentElement = makeNode("html");
  const doc = {
    body,
    documentElement,
    activeElement: null,
    _listeners: listeners,
    createElement: (tag) => makeNode(tag),
    createElementNS: (_ns, tag) => makeNode(tag),
    getElementById: () => null,
    querySelector: (sel) => body.querySelector(sel),
    querySelectorAll: (sel) => body.querySelectorAll(sel),
    addEventListener(type, fn, opts) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, opts });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.findIndex((item) => item.fn === fn);
      if (idx >= 0) list.splice(idx, 1);
    },
  };
  return { doc, makeNode };
}

function createFakeClock() {
  let now = 0;
  let nextId = 1;
  const scheduled = new Map();
  return {
    get now() { return now; },
    setTimeout(fn, ms = 0) {
      const id = nextId++;
      scheduled.set(id, { id, fn, at: now + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      scheduled.delete(id);
    },
    advance(ms) {
      const target = now + ms;
      while (true) {
        let earliest = null;
        for (const item of scheduled.values()) {
          if (item.at <= target && (!earliest || item.at < earliest.at || (item.at === earliest.at && item.id < earliest.id))) {
            earliest = item;
          }
        }
        if (!earliest) break;
        scheduled.delete(earliest.id);
        now = earliest.at;
        earliest.fn();
      }
      now = target;
    },
  };
}

test("scheduleReload waits 300 ms normally, waits 800 ms without changes while typing in textarea.rm-block-input, and adds no listeners", async () => {
  assert.equal(isRoamBlockEditor(null), false);
  assert.equal(isRoamBlockEditor({ tagName: "TEXTAREA", className: "rm-block-input" }), true);
  assert.equal(isRoamBlockEditor({ tagName: "TEXTAREA", className: "other" }), false);
  assert.equal(isRoamBlockEditor({ tagName: "INPUT", className: "rm-block-input" }), false);

  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevComputed = globalThis.getComputedStyle;
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevAdd = globalThis.addEventListener;
  const prevRemove = globalThis.removeEventListener;

  const { doc, makeNode } = makeStubDom();
  const clock = createFakeClock();

  globalThis.document = doc;
  globalThis.window = globalThis;
  globalThis.getComputedStyle = () => ({ backgroundColor: "rgb(255, 255, 255)", color: "rgb(0, 0, 0)" });
  globalThis.setTimeout = (fn, ms) => clock.setTimeout(fn, ms);
  globalThis.clearTimeout = (id) => clock.clearTimeout(id);
  globalThis.requestAnimationFrame = (fn) => clock.setTimeout(fn, 16);
  globalThis.addEventListener = () => {};
  globalThis.removeEventListener = () => {};

  const graph = createGraph(new Date(2026, 11, 15));
  const lifecycle = createLifecycle();
  const host = createFakeHost(graph, { lifecycle });

  let watchCallback = null;
  let snapshotCount = 0;
  const origSnapshot = host.snapshot;
  host.snapshot = (...args) => {
    snapshotCount += 1;
    return origSnapshot(...args);
  };
  host.watch = (_uid, cb) => {
    watchCallback = cb;
  };
  host.unwatch = () => {
    watchCallback = null;
  };

  const extensionAPI = {
    settings: {
      canSet: true,
      get: () => null,
      set: async () => {},
    },
  };

  const overlay = mountOverlay({ extensionAPI, lifecycle, host });
  try {
    overlay.focusUid("p-alpha");
    assert.equal(snapshotCount, 1);
    assert.equal(typeof watchCallback, "function");

    const editor = makeNode("textarea");
    editor.className = "rm-block-input rm-block__input";
    const plainTextarea = makeNode("textarea");
    plainTextarea.className = "other-input";
    const searchInput = makeNode("input");
    searchInput.className = "compass-search";

    const docListenerCount = () => [...doc._listeners.values()].reduce((sum, list) => sum + list.length, 0);
    const listenersBefore = docListenerCount();

    // 1. Not typing in Roam editor -> reloads at 300 ms
    doc.activeElement = null;
    watchCallback();
    clock.advance(299);
    assert.equal(snapshotCount, 1, "does not reload before 300 ms");
    clock.advance(1);
    assert.equal(snapshotCount, 2, "reloads at 300 ms when not focused on block editor");

    // Plain textarea (not .rm-block-input) still reloads at 300 ms
    doc.activeElement = plainTextarea;
    watchCallback();
    clock.advance(300);
    assert.equal(snapshotCount, 3, "plain textarea does not extend delay");

    // Compass search input still reloads at 300 ms
    doc.activeElement = searchInput;
    watchCallback();
    clock.advance(300);
    assert.equal(snapshotCount, 4, "compass search input does not extend delay");

    // 2. Focused in textarea.rm-block-input -> waits until 800 ms have passed without another change
    doc.activeElement = editor;
    watchCallback();
    clock.advance(300);
    assert.equal(snapshotCount, 4, "does NOT reload at 300 ms while focused on textarea.rm-block-input");
    clock.advance(499);
    assert.equal(snapshotCount, 4, "does NOT reload at 799 ms while focused on textarea.rm-block-input");
    clock.advance(1);
    assert.equal(snapshotCount, 5, "reloads at 800 ms after last change while focused on textarea.rm-block-input");

    // 3. Continuous typing resets the wait so no reload happens until 800 ms after the final keystroke
    watchCallback(); // t + 0
    clock.advance(200);
    watchCallback(); // t + 200
    clock.advance(200);
    watchCallback(); // t + 400
    clock.advance(200);
    watchCallback(); // t + 600
    clock.advance(799); // t + 1399 (799 ms after last change)
    assert.equal(snapshotCount, 5, "continuous typing suppresses reload until 800 ms of quiet");
    clock.advance(1); // t + 1400 (800 ms after last change)
    assert.equal(snapshotCount, 6, "reloads once 800 ms of quiet passes after continuous typing");

    // 4. Another change arriving during the 300..800 ms extension resets the full 800 ms quiet window
    watchCallback(); // t + 0
    clock.advance(500); // past the 300 ms check, inside the 500 ms extension
    assert.equal(snapshotCount, 6);
    watchCallback(); // new edit at t + 500
    clock.advance(300); // t + 800 (300 ms after new edit)
    assert.equal(snapshotCount, 6, "edit during extension delays reload");
    clock.advance(499); // t + 1299
    assert.equal(snapshotCount, 6, "still waiting until 800 ms after the later edit");
    clock.advance(1); // t + 1300
    assert.equal(snapshotCount, 7, "reloads 800 ms after the later edit");

    // 5. Blurring the editor before 300 ms fires at 300 ms
    watchCallback();
    clock.advance(150);
    doc.activeElement = null;
    clock.advance(150);
    assert.equal(snapshotCount, 8, "reloads at 300 ms if editor lost focus before the timer fired");

    // 6. Zero listeners added to document or editor
    assert.equal(docListenerCount(), listenersBefore, "scheduleReload adds no document listeners");
    assert.equal(editor._listeners.length, 0, "scheduleReload adds no listeners on the block editor");
  } finally {
    await lifecycle.dispose();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.getComputedStyle = prevComputed;
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.addEventListener = prevAdd;
    globalThis.removeEventListener = prevRemove;
  }
});

// ---- 5. Tight API-call bounds across every hot path ----

test("hot paths stay constant in q, pull, and pull_many and preserve exact semantics", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  // Add an alias on direct child and a nested grandchild Name:: (grandchild must be ignored!).
  const pDirectAlias = graph.addPage("Aliased Page", { uid: "p-aliased" });
  graph.addBlock(pDirectAlias, "Name:: Direct Label");
  const pNestedAlias = graph.addPage("Nested Only", { uid: "p-nested-alias" });
  const bParent = graph.addBlock(pNestedAlias, "Container");
  graph.addBlock(pNestedAlias, "Name:: Should Be Ignored", { parentUid: bParent });
  graph.addBlock("p-alpha", "Check [[Aliased Page]] and [[Nested Only]]");

  // Add a drawing referencing p-alpha and p-task-1
  const pDraws = graph.addPage("Drawings/Alpha Map", { uid: "p-draw-alpha" });
  graph.addBlock(pDraws, "{{[[excalidraw]]}} [[Project Alpha]] [[Task One]]", { uid: "b-draw-alpha" });

  // Add 50 extra pages to test that call counts do not scale with input length
  const manyUids = [];
  for (let i = 0; i < 50; i += 1) {
    const u = graph.addPage(`Extra Page ${i}`, { uid: `p-extra-${i}` });
    graph.addBlock(u, `Links to [[Project Alpha]]`);
    manyUids.push(u);
  }

  const host = createFakeHost(graph, { harcs: false });
  const settings = modelSettings({});

  // Aliases semantics: direct child Name:: wins, nested grandchild Name:: is ignored
  const alphaSnap = host.snapshot("p-alpha", settings);
  assert.equal(alphaSnap.aliases["p-aliased"], "Direct Label");
  assert.equal(alphaSnap.aliases["p-nested-alias"], undefined);

  // childCounts: 5 vs 50 uids -> always q=0, pull=0, pull_many=1
  host.roamApi.resetCounts();
  const c5 = host.childCounts(manyUids.slice(0, 5));
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
  assert.equal(c5["p-extra-0"], 1);
  host.roamApi.resetCounts();
  host.childCounts(manyUids);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });

  // dayStates: 7 vs 42 days -> always q=0, pull=0, pull_many=1
  const marchUids = monthGrid(2026, 3, { weekStart: "monday" }).flatMap((w) => w.days.map((d) => d.uid));
  host.roamApi.resetCounts();
  host.dayStates(marchUids.slice(0, 7));
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
  host.roamApi.resetCounts();
  host.dayStates(marchUids);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });

  // crossRows: 5 vs 50 uids -> always q=0, pull=0, pull_many=1, direct children only
  host.roamApi.resetCounts();
  const x5 = host.crossRows(["p-alpha", "p-task-1", "p-budget", "p-nested-alias", "p-extra-0"]);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
  assert.ok(x5.some(([s, d]) => s === "p-alpha" && d === "p-budget"));
  assert.ok(x5.some(([s, d]) => s === "p-extra-0" && d === "p-alpha"));
  host.roamApi.resetCounts();
  host.crossRows(manyUids);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });

  // drawingRows: 5 vs 50 uids -> always q=0, pull=0, pull_many=1
  host.roamApi.resetCounts();
  const d5 = host.drawingRows("p-alpha", ["p-task-1", "p-task-2", "p-budget", "p-roadmap"]);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
  const drawHit = d5.find((row) => row.uid === "b-draw-alpha");
  assert.ok(drawHit);
  assert.deepEqual([...drawHit.refs].sort(), ["p-alpha", "p-task-1"]);
  host.roamApi.resetCounts();
  host.drawingRows("p-alpha", manyUids);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });

  // pageAttributes: 5 vs 50 uids -> constant q=1, pull=0, pull_many=1 (no single-ref/proxy children on extras)
  host.roamApi.resetCounts();
  host.pageAttributes(manyUids.slice(0, 5));
  assert.deepEqual(host.roamApi.counts, { q: 1, pull: 0, pull_many: 1 });
  host.roamApi.resetCounts();
  host.pageAttributes(manyUids);
  assert.deepEqual(host.roamApi.counts, { q: 1, pull: 0, pull_many: 1 });

  // attributeBlock: q=1, pull=1, pull_many=0 on ordinary page without proxy/single-ref children
  host.roamApi.resetCounts();
  const ab = host.attributeBlock("p-alpha", "child");
  assert.equal(ab?.uid, "b-alpha-child");
  assert.deepEqual(host.roamApi.counts, { q: 1, pull: 1, pull_many: 0 });

  // blockStrings: 5 vs 50 uids -> always q=0, pull=0, pull_many=1
  host.roamApi.resetCounts();
  const bs = host.blockStrings(["b-alpha-parent", "b-alpha-friend"]);
  assert.equal(bs["b-alpha-parent"], "Parent:: [[Programs]]");
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 0, pull_many: 1 });
});

test("aliasesOf returns {} gracefully when pull_many throws", async () => {
  const lifecycle = createLifecycle();
  const host = createHost({
    lifecycle,
    api: {
      data: {
        pull(pattern) {
          if (pattern === CENTER_PULL) return { ":block/uid": "p1", ":node/title": "P1" };
          return null;
        },
        pull_many(pattern) {
          if (pattern === ALIAS_PULL) throw new Error("pull_many failed");
          return [];
        },
        q: () => [],
      },
    },
  });
  try {
    const snap = host.snapshot("p1", {});
    assert.deepEqual(snap.aliases, {});
  } finally {
    await lifecycle.dispose();
  }
});

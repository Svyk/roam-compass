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
  DRAWING_ON_PAGE_PULL,
  DRAWING_REF_PULL,
  entityOf,
  EXCALIDRAW_FALLBACK_PULL,
  INCOMING_ATTR_PULL,
  OUTLINE_PULL,
  PREFIX_QUERY,
  prefixPages,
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

const QUERY_REGISTER_RULE =
  "In Roam's datalog engine, any pattern clause joining on a variable with two or more values scans the entire attribute index (~22 ms per clause). "
  + "Stop hot-path queries at the first multi-row clause to return entity ids and read other fields via pull_many, or register a user-started scan in QUERY_REGISTER.";

const QUERY_REGISTER = [
  {
    file: "src/extension-tools.js",
    name: "compass_get_neighborhood",
    kind: "single",
    hostFn: "compass_get_neighborhood",
    query: "[:find ?uid . :in $ ?title :where [?p :node/title ?title] [?p :block/uid ?uid]]",
  },
  {
    file: "src/host.js",
    name: "PROXY_ATTRS_QUERY",
    kind: "single",
    hostFn: "proxyAttributeNames",
    query: "[:find ?title :where [?p :attr/proxy true] [?p :node/title ?title]]",
  },
  {
    file: "src/host.js",
    name: "BACKLINK_COUNT_QUERY",
    kind: "single",
    hostFn: "snapshot",
    query: "[:find (count ?b) . :in $ ?uid :where [?p :block/uid ?uid] [?b :block/refs ?p]]",
  },
  {
    file: "src/host.js",
    name: "TYPE_BLOCKS_QUERY",
    kind: "user-scan",
    hostFn: "typeUsage",
    query: `[:find ?b
 :in $ ?attr
 :where [?p :node/title ?attr]
        [?b :block/refs ?p]]`,
  },
  {
    file: "src/host.js",
    name: "PREFIX_QUERY",
    kind: "ends-at-filter",
    hostFn: "prefixPages",
    query: `[:find ?page ?title
 :in $ ?prefix
 :where
  [?page :node/title ?title]
  [(clojure.string/starts-with? ?title ?prefix)]]`,
  },
  {
    file: "src/host.js",
    name: "TITLES_QUERY",
    kind: "user-scan",
    hostFn: "titles",
    query: "[:find ?uid ?title :where [?page :node/title ?title] [?page :block/uid ?uid]]",
  },
  {
    file: "src/host.js",
    name: "RECENT_PAGES_QUERY",
    kind: "user-scan",
    hostFn: "recents",
    query: "[:find ?uid ?title ?edit ?create :where [?e :node/title ?title] [?e :block/uid ?uid] [?e :edit/time ?edit] [?e :create/time ?create]]",
  },
  {
    file: "src/host.js",
    name: "RECENT_DRAWINGS_QUERY",
    kind: "user-scan",
    hostFn: "recents",
    query: '[:find ?uid ?edit :where [?b :block/uid ?uid] [?b :block/string ?s] [(clojure.string/includes? ?s "excalidraw")] [?b :edit/time ?edit]]',
  },
  {
    file: "src/host.js",
    name: "ATTRIBUTE_USAGE_QUERY",
    kind: "user-scan",
    hostFn: "attributeUsage",
    query: `[:find ?title (count ?b)
 :where [?b :block/refs ?p]
        [?p :node/title ?title]
        [?b :block/string ?s]
        [(str ?title "::") ?prefix]
        [(clojure.string/starts-with? ?s ?prefix)]]`,
  },
];

function extractFunctionBody(source, fnName) {
  const re = new RegExp(`(?:export\\s+)?(?:async\\s+)?function\\s+${fnName}\\s*\\(`);
  const match = re.exec(source);
  assert.ok(match, `expected function ${fnName} to exist`);
  const braceStart = source.indexOf("{", match.index + match[0].length);
  assert.ok(braceStart > 0, `expected body for function ${fnName}`);
  let depth = 0;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart, i + 1);
    }
  }
  throw new Error(`Unclosed function body for ${fnName}`);
}

test("every :find query in src/ is registered with its class, text, and reachability bounds", () => {
  const found = [];
  for (const file of walkJsFiles(SRC_DIR)) {
    const rel = relative(ROOT_DIR, file);
    const source = readFileSync(file, "utf8");
    for (const literal of extractStringLiterals(source)) {
      if (literal.includes(":find")) found.push({ file: rel, query: literal });
    }
  }

  const remaining = new Map(QUERY_REGISTER.map((entry) => [`${entry.file}::${entry.query}`, entry]));
  for (const item of found) {
    const key = `${item.file}::${item.query}`;
    const entry = remaining.get(key);
    assert.ok(
      entry,
      `Unregistered or modified :find query in ${item.file}: ${JSON.stringify(item.query)}\n${QUERY_REGISTER_RULE}`,
    );
    remaining.delete(key);
  }
  assert.equal(
    remaining.size,
    0,
    `Stale entries in QUERY_REGISTER no longer present in src/: ${[...remaining.values()].map((e) => e.name).join(", ")}\n${QUERY_REGISTER_RULE}`,
  );

  const hostSource = readFileSync(join(SRC_DIR, "host.js"), "utf8");
  const overlaySource = readFileSync(join(SRC_DIR, "view/overlay.js"), "utf8");
  const hotBodies = [
    ["src/host.js:snapshot", extractFunctionBody(hostSource, "snapshot")],
    ["src/host.js:daysOf", extractFunctionBody(hostSource, "daysOf")],
    ["src/host.js:dayStates", extractFunctionBody(hostSource, "dayStates")],
    ["src/host.js:nearestDay", extractFunctionBody(hostSource, "nearestDay")],
    ["src/host.js:childCounts", extractFunctionBody(hostSource, "childCounts")],
    ["src/host.js:crossRows", extractFunctionBody(hostSource, "crossRows")],
    ["src/host.js:drawingRows", extractFunctionBody(hostSource, "drawingRows")],
    ["src/host.js:pageAttributes", extractFunctionBody(hostSource, "pageAttributes")],
    ["src/view/overlay.js:scheduleReload", extractFunctionBody(overlaySource, "scheduleReload")],
    ["src/view/overlay.js:load", extractFunctionBody(overlaySource, "load")],
  ];

  for (const entry of QUERY_REGISTER) {
    assert.ok(
      entry.kind === "single" || entry.kind === "ends-at-filter" || entry.kind === "user-scan",
      `unknown query class ${entry.kind} for ${entry.name}`,
    );
    assert.equal(hasCollectionBindingInQuery(entry.query), false, `${entry.name} must not bind a collection`);
    if (entry.kind === "ends-at-filter") {
      // Must have no pattern clause ([?var :attr ...]) after the predicate filter [(...)].
      const predEnd = entry.query.lastIndexOf(")]");
      assert.ok(predEnd > 0, `${entry.name} (ends-at-filter) must contain a filter predicate`);
      const afterPred = entry.query.slice(predEnd + 2);
      assert.equal(
        /\[\s*\?[a-zA-Z0-9_-]+\s+:[a-zA-Z0-9_/-]+/.test(afterPred),
        false,
        `${entry.name} has a pattern clause after its filter predicate.\n${QUERY_REGISTER_RULE}`,
      );
    }
    if (entry.kind === "user-scan") {
      const fnCallRe = new RegExp(`\\b${entry.hostFn}\\s*\\(`);
      for (const [loc, body] of hotBodies) {
        assert.equal(
          fnCallRe.test(body),
          false,
          `user-scan function ${entry.hostFn} (${entry.name}) must not be called from hot path ${loc}.\n${QUERY_REGISTER_RULE}`,
        );
      }
    }
  }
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

// ---- 6. Numeric entity ids in fixture, prefixPages, findDrawingBlock, and drawingRows >1000 fallback ----

test("fixture pull_many accepts numeric entity ids and [:node/title title] lookup refs and rejects invalid ids", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const api = createFakeRoamApi(graph, { harcs: false });

  const prefixRows = api.data.q(PREFIX_QUERY, "Project Alpha/");
  assert.equal(prefixRows.length, 1);
  const [notesEid, notesTitle] = prefixRows[0];
  assert.equal(typeof notesEid, "number");
  assert.equal(notesTitle, "Project Alpha/Notes");

  const pulled = api.data.pull_many(
    "[:block/uid :node/title :edit/time :create/time]",
    [notesEid, 999999, [":node/title", "Project Alpha"], [":node/title", "No Such Page"]],
  );
  assert.equal(pulled.length, 4);
  assert.equal(pulled[0][":block/uid"], "p-alpha-notes");
  assert.equal(pulled[0][":node/title"], "Project Alpha/Notes");
  assert.equal(pulled[1], null);
  assert.equal(pulled[2][":block/uid"], "p-alpha");
  assert.equal(pulled[2][":node/title"], "Project Alpha");
  assert.equal(pulled[3], null);

  for (const badId of [0, -5, 1.5, Number.NaN]) {
    assert.throws(() => api.data.pull("[:block/uid]", badId), `invalid numeric eid ${badId} must throw`);
  }
});

test("prefixPages matches zero, one, and many namespace children, filters grandchildren, and caps at 200 before pull_many", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  // Add an unsorted set of >200 direct children plus grandchildren under "BigNS/"
  for (let i = 205; i >= 1; i -= 1) {
    const label = String(i).padStart(3, "0");
    graph.addPage(`BigNS/Item ${label}`, { uid: `p-bigns-${label}` });
  }
  graph.addPage("BigNS/Item 001/Deep", { uid: "p-bigns-deep" });

  const api = createFakeRoamApi(graph, { harcs: false });

  // Zero matches: 1 query, 0 pull_many
  api.resetCounts();
  assert.deepEqual(prefixPages(api.data, "NoMatches/"), []);
  assert.deepEqual(api.counts, { q: 1, pull: 0, pull_many: 0 });

  // One match: Project Alpha/Notes with exact shape
  api.resetCounts();
  const one = prefixPages(api.data, "Project Alpha/");
  assert.deepEqual(api.counts, { q: 1, pull: 0, pull_many: 1 });
  assert.equal(one.length, 1);
  assert.equal(one[0].uid, "p-alpha-notes");
  assert.equal(one[0].title, "Project Alpha/Notes");
  assert.equal(Number.isFinite(one[0].editTime), true);
  assert.equal(Number.isFinite(one[0].createTime), true);

  // Many matches (>200): grandchildren excluded, sorted by title, capped at 200 BEFORE pull_many
  let pulledCount = 0;
  const origPullMany = api.data.pull_many;
  const wrappedData = {
    ...api.data,
    pull_many(pattern, eids) {
      pulledCount = eids.length;
      return origPullMany(pattern, eids);
    },
  };
  api.resetCounts();
  const many = prefixPages(wrappedData, "BigNS/");
  assert.deepEqual(api.counts, { q: 1, pull: 0, pull_many: 1 });
  assert.equal(pulledCount, 200, "NAMESPACE_CAP (200) must be applied before pull_many");
  assert.equal(many.length, 200);
  assert.equal(many[0].title, "BigNS/Item 001");
  assert.equal(many[199].title, "BigNS/Item 200");
  assert.equal(many.some((p) => p.title.includes("/Deep")), false);
});

test("findDrawingBlock reads Drawings/<title> via one pull and zero queries", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  const pDraw = graph.addPage("Drawings/System", { uid: "p-draw-sys" });
  graph.addBlock(pDraw, "{{[[plexus-region]] main}}", { uid: "b-sys-reg" });
  graph.addBlock(pDraw, "{{[[excalidraw]]}} system map", { uid: "b-sys-draw" });
  const pPlain = graph.addPage("Drawings/Plain", { uid: "p-draw-plain" });
  graph.addBlock(pPlain, "Just notes", { uid: "b-plain-note" });

  const host = createFakeHost(graph, { harcs: false });

  host.roamApi.resetCounts();
  assert.equal(host.findDrawingBlock("System"), "b-sys-draw");
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 0 });

  host.roamApi.resetCounts();
  assert.equal(host.findDrawingBlock("Plain"), null);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 0 });

  host.roamApi.resetCounts();
  assert.equal(host.findDrawingBlock("Missing"), null);
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 0 });
});

test("drawingRows finds drawings past the 1,000-backlink cap with exactly one fallback pull across all capped uids", () => {
  const graph = createGraph(new Date(2026, 11, 15));
  graph.addPage("excalidraw", { uid: "p-excalidraw" });
  const hub1 = graph.addPage("Big Hub One", { uid: "p-bighub-1" });
  const hub2 = graph.addPage("Big Hub Two", { uid: "p-bighub-2" });

  // Add 1,000 non-drawing backlinks to BOTH hub1 and hub2 so both hit Roam's 1,000 pull cap.
  const bulk1 = [];
  const bulk2 = [];
  for (let i = 0; i < 1000; i += 1) {
    bulk1.push({
      uid: `b-h1-${i}`,
      string: `Note ${i} on [[Big Hub One]]`,
      order: i,
      editTime: 1_700_000_000_000,
      createTime: 1_700_000_000_000,
      children: [],
    });
    bulk2.push({
      uid: `b-h2-${i}`,
      string: `Note ${i} on [[Big Hub Two]]`,
      order: i,
      editTime: 1_700_000_000_000,
      createTime: 1_700_000_000_000,
      children: [],
    });
  }
  graph.pages.push(
    { uid: "p-bulk-h1", title: "Bulk H1", editTime: 1_700_000_000_000, createTime: 1_700_000_000_000, children: bulk1 },
    { uid: "p-bulk-h2", title: "Bulk H2", editTime: 1_700_000_000_000, createTime: 1_700_000_000_000, children: bulk2 },
  );

  // Add drawings AFTER the 1,000 prose backlinks (links #1,001 and #1,002)
  const pDrawings = graph.addPage("Drawings/Late", { uid: "p-draw-late" });
  graph.addBlock(pDrawings, "{{[[excalidraw]]}} [[Big Hub One]]", { uid: "b-draw-1001" });
  graph.addBlock(pDrawings, "{{[[excalidraw]]}} [[Big Hub One]] [[Big Hub Two]]", { uid: "b-draw-1002" });
  // A non-drawing block referencing excalidraw? No, string has "excalidraw" so test a plain block without it:
  graph.addBlock(pDrawings, "Plain link [[Big Hub One]] [[Big Hub Two]]", { uid: "b-not-draw" });

  const host = createFakeHost(graph, { harcs: false });
  host.roamApi.resetCounts();
  const rows = host.drawingRows(hub1, [hub2]);

  // Exactly 1 pull_many + 1 fallback pull for excalidraw (NOT 1 per capped uid!), 0 queries.
  assert.deepEqual(host.roamApi.counts, { q: 0, pull: 1, pull_many: 1 });
  const r1 = rows.find((r) => r.uid === "b-draw-1001");
  const r2 = rows.find((r) => r.uid === "b-draw-1002");
  assert.ok(r1, "drawing at link #1,001 must be found via excalidraw fallback");
  assert.ok(r2, "drawing at link #1,002 must be found via excalidraw fallback");
  assert.deepEqual(r1.refs, [hub1]);
  assert.deepEqual([...r2.refs].sort(), [hub1, hub2]);
  assert.equal(rows.find((r) => r.uid === "b-not-draw"), undefined);

  // When the excalidraw page does not exist, fallback returns no extra rows cleanly.
  const noExcalGraph = createGraph(new Date(2026, 11, 15));
  const capped = noExcalGraph.addPage("Capped No Excal", { uid: "p-capped-no-excal" });
  const bulk = [];
  for (let i = 0; i < 1005; i += 1) {
    bulk.push({
      uid: `b-ne-${i}`,
      string: `Note ${i} [[Capped No Excal]]`,
      order: i,
      editTime: 1_700_000_000_000,
      createTime: 1_700_000_000_000,
      children: [],
    });
  }
  noExcalGraph.pages.push({ uid: "p-bulk-ne", title: "Bulk NE", editTime: 1_700_000_000_000, createTime: 1_700_000_000_000, children: bulk });
  const noExcalHost = createFakeHost(noExcalGraph, { harcs: false });
  noExcalHost.roamApi.resetCounts();
  assert.deepEqual(noExcalHost.drawingRows(capped, []), []);
  assert.deepEqual(noExcalHost.roamApi.counts, { q: 0, pull: 1, pull_many: 1 });

  // Confirm constants have expected pull patterns
  assert.equal(DRAWING_ON_PAGE_PULL, "[{:block/children [:block/uid :block/string :block/order]}]");
  assert.equal(EXCALIDRAW_FALLBACK_PULL, "[{(:block/_refs :limit nil) [:block/uid :block/string :edit/time {:block/refs [:block/uid]}]}]");
});

// ---- 6. The merged tree reads no more than unit P's own branch did ----

test("snapshots on the merged tree make the same calls as unit P's branch, plus the one hub count query", () => {
  // { q, pull, pull_many } measured on unit P's branch tip with the same graphs.
  const EXPECTED = {
    false: {
      "p-alpha": [2, 2, 7],
      "p-beta": [2, 2, 3],
      "12-15-2026": [2, 2, 6],
      "hub 30 prose": [2, 2, 1],
      "hub 3000 prose": [2, 2, 1],
      "hub 30 refs": [2, 2, 4],
      "hub 3000 refs": [2, 2, 4],
    },
    true: {
      "p-alpha": [2, 2, 5],
      "p-beta": [2, 2, 1],
      "12-15-2026": [2, 2, 6],
      "hub 30 prose": [2, 2, 1],
      "hub 3000 prose": [2, 2, 1],
      "hub 30 refs": [2, 2, 2],
      "hub 3000 refs": [2, 2, 4],
    },
  };
  // Only a page with exactly 1,000 pulled backlinks (here: 3,000 linking blocks) adds G's count query.
  const COUNT_QUERY_PAGES = new Set(["hub 3000 prose", "hub 3000 refs"]);

  const hubGraph = (count, kind) => {
    const graph = createGraph(new Date(2026, 11, 15));
    const hubUid = graph.addPage("Hub Page", { uid: "p-hub" });
    const blocks = [];
    for (let i = 0; i < count; i += 1) {
      const string = kind === "prose"
        ? `Discussed [[Hub Page]] in note ${i}`
        : (i % 2 === 0 ? "Parent:: [[Hub Page]]" : "[[Hub Page]]");
      blocks.push({ uid: `b-bulk-${i}`, string, order: i, editTime: 1_700_000_000_000, createTime: 1_700_000_000_000, children: [] });
    }
    graph.pages.push({ uid: "p-bulk", title: "Bulk Notes", editTime: 1_700_000_000_000, createTime: 1_700_000_000_000, children: blocks });
    return { graph, hubUid };
  };

  for (const harcs of [false, true]) {
    const settings = modelSettings({});
    const measured = {};
    const plain = createFakeHost(createGraph(new Date(2026, 11, 15)), { harcs });
    for (const uid of ["p-alpha", "p-beta", "12-15-2026"]) {
      plain.roamApi.resetCounts();
      plain.snapshot(uid, settings);
      measured[uid] = { ...plain.roamApi.counts };
    }
    for (const [count, kind] of [[30, "prose"], [3000, "prose"], [30, "refs"], [3000, "refs"]]) {
      const { graph, hubUid } = hubGraph(count, kind);
      const host = createFakeHost(graph, { harcs });
      host.roamApi.resetCounts();
      host.snapshot(hubUid, settings);
      measured[`hub ${count} ${kind}`] = { ...host.roamApi.counts };
    }
    for (const [name, [q, pull, pullMany]] of Object.entries(EXPECTED[harcs])) {
      const got = measured[name];
      const extraQuery = COUNT_QUERY_PAGES.has(name) ? 1 : 0;
      assert.deepEqual(
        [got.q, got.pull, got.pull_many],
        [q + extraQuery, pull, pullMany],
        `snapshot(${name}) harcs=${harcs}`,
      );
    }
  }
});

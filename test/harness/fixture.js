// Scenario graph helpers on `h.harness.graph` (safe to call before `h.open(...)` or live mid-scenario;
// each mutates the in-memory graph, auto-creates any referenced `[[Page]]`s, and fires `watch`):
//   graph.addPage(title, { uid, proxy } = {})           -> pageUid (adds or updates a page)
//   graph.addBlock(pageUid, string, { parentUid } = {}) -> blockUid (adds a plain or `Attr:: val` block under parentUid ?? pageUid)
//   graph.setBlock(uid, string)                         -> blockUid (updates an existing block's string)

import { createHost } from "../../src/host.js";
import { createLifecycle } from "../../src/lifecycle.js";
import { parseAttribute, removeToken, scanRefs, tailShape } from "../../src/model/text.js";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function ordinal(day) {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

function formatDailyPage(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const yyyy = d.getFullYear();
  return {
    uid: `${mm}-${dd}-${yyyy}`,
    title: `${MONTHS[d.getMonth()]} ${ordinal(d.getDate())}, ${yyyy}`,
  };
}

function byOrder(a, b) {
  return (a.order ?? 0) - (b.order ?? 0) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

function makeBlock(uid, string, children = [], baseTime = 1_700_000_000_000, order = 0) {
  return {
    uid,
    string,
    order,
    editTime: baseTime,
    createTime: baseTime - 3_600_000,
    children: children.map((child, idx) => ({ ...child, order: idx })),
  };
}

export function createGraph(now = new Date()) {
  const today = formatDailyPage(now);
  const base = now instanceof Date && !Number.isNaN(now.getTime()) ? now.getTime() : 1_762_900_000_000;
  let step = 0;
  const stamp = () => {
    step += 1;
    return base - step * 60_000;
  };
  const b = (uid, string, children = []) => makeBlock(uid, string, children, stamp());
  const p = (uid, title, children = [], extra = {}) => {
    const t = stamp();
    return {
      uid,
      title,
      editTime: t,
      createTime: t - 86_400_000,
      ...extra,
      children: children.map((child, idx) => ({ ...child, order: idx })),
    };
  };

  const pages = [
    p("p-alpha", "Project Alpha", [
      b("b-alpha-parent", "Parent:: [[Programs]]"),
      b("b-alpha-child", "Child::", [
        b("b-alpha-c1", "[[Task One]]"),
        b("b-alpha-c2", "[[Task Two]]"),
        b("b-alpha-c3", "[[Task Three]]"),
      ]),
      b("b-alpha-friend", "Friend:: [[Project Beta]]"),
      b("b-alpha-challenger", "Challenger:: [[Risk Register]]"),
      b("b-alpha-prev", "Previous:: [[Kickoff]]"),
      b("b-alpha-next", "Next:: [[Launch]]"),
      b("b-alpha-owner", "Owner:: [[Jane]]", [
        b("b-alpha-owner-role", "Role:: Lead"),
      ]),
      b("b-alpha-status", "Status:: Active"),
      b("b-alpha-type", "Type:: Project"),
      b("b-alpha-budget", "Review [[Budget]] numbers"),
      b("b-alpha-roadmap", "Align milestones with [[Roadmap]]"),
      b("b-alpha-empty", "Scratchpad: [[Empty Page]]"),
      b("b-alpha-url", "Architecture spec at https://example.com/project-alpha/spec"),
    ]),
    p("p-task-1", "Task One", [
      b("b-t1-child", "Child::", [
        b("b-t1-c1", "[[Subtask A]]"),
        b("b-t1-c2", "[[Subtask B]]"),
      ]),
      b("b-t1-type", "Type:: Task"),
      b("b-t1-status", "Status:: Doing"),
    ]),
    p("p-task-2", "Task Two", [
      b("b-t2-type", "Type:: Task"),
      b("b-t2-status", "Status:: Todo"),
    ]),
    p("p-task-3", "Task Three", [
      b("b-t3-type", "Type:: Task"),
      b("b-t3-status", "Status:: Done"),
    ]),
    p("p-subtask-a", "Subtask A", [
      b("b-sa-child", "Child:: [[Detail A1]]"),
    ]),
    p("p-subtask-b", "Subtask B", [
      b("b-sb-note", "Verify edge cases for Subtask B"),
    ]),
    p("p-detail-a1", "Detail A1", [
      b("b-da1-note", "Concrete checklist for Detail A1"),
    ]),
    p("p-budget", "Budget", [
      b("b-budget-type", "Type:: Source"),
    ]),
    p("p-roadmap", "Roadmap", [
      b("b-roadmap-type", "Type:: Source"),
    ]),
    p("p-programs", "Programs", [
      b("b-prog-child", "Child:: [[Project Gamma]]"),
    ]),
    p("p-gamma", "Project Gamma", [
      b("b-gamma-type", "Type:: Project"),
      b("b-gamma-status", "Status:: Planned"),
    ]),
    p("p-beta", "Project Beta", [
      b("b-beta-type", "Type:: Project"),
    ]),
    p("p-risk", "Risk Register", [
      b("b-risk-note", "Track open delivery risks"),
    ]),
    p("p-kickoff", "Kickoff", [
      b("b-kickoff-note", "Kickoff goals and charter"),
    ]),
    p("p-launch", "Launch", [
      b("b-launch-note", "Launch readiness checklist"),
    ]),
    p("p-jane", "Jane", [
      b("b-jane-note", "Engineering lead"),
    ]),
    p("p-meeting", "Meeting Notes", [
      b("b-meeting-1", "Synced on [[Project Alpha]] with [[Jane]]"),
    ]),
    p("p-alpha-notes", "Project Alpha/Notes", [
      b("b-anotes-1", "Working notes for Project Alpha"),
    ]),
    p("p-empty", "Empty Page", []),
    p(today.uid, today.title, [
      b("b-today-1", "Daily check-in on [[Project Alpha]]"),
    ]),
    p("p-smartblock", "SmartBlock Log", [
      b("b-sb-1", "21:13 {{⇥🕞:SmartBlock:Elapsed time}}   [[League Of Legends/16.3]] and watching random youtube videos. ", [
        b("b-sb-child-ref", "Child:: ((b-sb-2))"),
        b("b-sb-2", "{{🕗↦:SmartBlock:Double timestamp buttons2}}"),
      ]),
    ]),
    p("p-lol", "League Of Legends/16.3", []),
    p("p-timeblock", "Schedule", [
      b("b-tb-parent", "Evening block", [
        b("b-tb-child-attr", "Child:: ((b-tb-slot))"),
        b("b-tb-slot", "19:15 - 19:45 (30') ((b-sb-note))"),
      ]),
    ]),
    // Attribute-model coverage pages (kept separate from Project Alpha so existing scenarios stay clean).
    p("p-custom-proxy", "CustomProxy", [], { proxy: true }),
    p("p-bob", "Bob", [
      b("b-bob-note", "Staff reviewer"),
    ]),
    p("p-tag-a", "Tag Alpha", []),
    p("p-tag-b", "Tag Beta", []),
    p("p-world", "world", []),
    p("p-hello-world", "hello [[world]]", []),
    p("p-meta-demo", "Meta Demo", [
      b("b-meta-wrap", "roam/meta:: ignored annotation", [
        b("b-meta-status", "Status:: Active #.draft"),
        b("b-meta-proxy", "CustomProxy:: also ignored", [
          b("b-meta-priority", "Priority:: High"),
        ]),
      ]),
      b("b-meta-owner", "Owner:: [[Bob]] [[Tag Alpha]]", [
        b("b-meta-owner-role", "Role:: Lead"),
      ]),
      b("b-meta-empty", "EmptyAttr::"),
      b("b-meta-tagged", "Tagged:: #.hidden", [
        b("b-meta-plain", "Plain note value"),
        b("b-meta-two", "[[Tag Alpha]] [[Tag Beta]]"),
        b("b-meta-label", "Note:: Nested label"),
      ]),
      b("b-meta-summary", "Summary:: Brief text #.tag", [
        b("b-meta-sub", "Sub-bullet not a value"),
        b("b-meta-author", "Author:: [[Bob]]"),
      ]),
      b("b-meta-nested-name", "[[hello [[world]]]]:: [[Tag Alpha]]"),
    ]),
    p("p-meta-log", "Meta Log", [
      b("b-log-ref", "[[Meta Demo]] #.daily", [
        b("b-log-rev", "Reviewer:: [[Bob]]"),
      ]),
      b("b-log-blk-ref", "((b-meta-plain))", [
        b("b-log-chk", "Checked:: Yes"),
      ]),
    ]),
    // Time-navigation and reminders fixture pages (kept in March 2026 so current-week/month pins stay missing).
    p("03-12-2026", "March 12th, 2026", [
      b("b-d0312-1", "Earlier daily log entry"),
    ]),
    p("03-17-2026", "March 17th, 2026", []),
    p("03-18-2026", "March 18th, 2026", [
      b("b-d0318-1", "Mid-month reflection and sprint check-in"),
    ]),
    p("03-19-2026", "March 19th, 2026", []),
    p("03-24-2026", "March 24th, 2026", [
      b("b-d0324-1", "Follow-up notes after gap"),
    ]),
    p("03-27-2026", "March 27th, 2026", []),
    p("03-18-2025", "March 18th, 2025", [
      b("b-d0318-prev", "Same day last year notes"),
    ]),
    p("p-week-2026-w12", "2026-W12", [
      b("b-w12-1", "Weekly review for W12"),
    ]),
    p("p-month-2026-03", "March 2026", [
      b("b-m03-1", "March monthly goals"),
    ]),
    p("p-year-2026", "2026", [
      b("b-y2026-1", "Annual themes for 2026"),
    ]),
    p("p-design-tasks", "Design Tasks", [
      b("b-rem-todo-1", "{{[[TODO]]}} Send the revised sketch", [
        b("b-rem-todo-1-due", "Due on:: [[March 27th, 2026]]"),
      ]),
      b("b-rem-todo-2", "{{[[TODO]]}} Review color proofs", [
        b("b-rem-todo-2-due", "BT_attrDue:: [[March 27th, 2026]]"),
      ]),
      b("b-rem-done-1", "{{[[DONE]]}} Draft initial outline", [
        b("b-rem-done-1-due", "Due on:: [[March 27th, 2026]]"),
      ]),
    ]),
  ];

  const watchers = new Set();
  const notifyGraph = () => {
    for (const listener of watchers) listener();
  };

  const graph = {
    defaultCenterUid: "p-alpha",
    nextId: 1,
    pages,

    addPage(title, { uid, proxy } = {}) {
      const clean = String(title ?? "").trim();
      if (!clean) throw new Error("addPage requires a non-empty title");
      const index = buildGraphIndex(graph, false);
      const nowMs = Date.now();

      if (uid && index.pagesByUid.has(uid)) {
        const page = index.pagesByUid.get(uid);
        page.title = clean;
        if (proxy != null) page.proxy = Boolean(proxy);
        page.editTime = nowMs;
        notifyGraph();
        return page.uid;
      }

      if (index.pagesByTitle.has(clean)) {
        const existing = index.pagesByTitle.get(clean);
        if (uid && uid !== existing.uid) {
          if (index.pagesByUid.has(uid) || index.blocksByUid.has(uid)) {
            throw new Error(`UID already in use: ${uid}`);
          }
          existing.uid = uid;
        }
        if (proxy != null) existing.proxy = Boolean(proxy);
        existing.editTime = nowMs;
        notifyGraph();
        return existing.uid;
      }

      const pageUid = uid || nextUid(graph);
      if (index.blocksByUid.has(pageUid)) {
        throw new Error(`UID already in use: ${pageUid}`);
      }
      const created = {
        uid: pageUid,
        title: clean,
        editTime: nowMs,
        createTime: nowMs,
        children: [],
      };
      if (proxy) created.proxy = true;
      graph.pages.push(created);
      notifyGraph();
      return pageUid;
    },

    addBlock(pageUid, string, { parentUid, uid, order } = {}) {
      const targetUid = parentUid || pageUid;
      const index = buildGraphIndex(graph, false);
      const parent = index.pagesByUid.get(targetUid) ?? index.blocksByUid.get(targetUid)?.block;
      if (!parent) throw new Error(`Unknown parent uid: ${String(targetUid)}`);
      if (uid && (index.pagesByUid.has(uid) || index.blocksByUid.has(uid))) {
        throw new Error(`UID already in use: ${uid}`);
      }
      if (!Array.isArray(parent.children)) parent.children = [];
      const blockUid = uid || nextUid(graph);
      const nowMs = Date.now();
      const text = String(string ?? "");
      const block = {
        uid: blockUid,
        string: text,
        order: 0,
        editTime: nowMs,
        createTime: nowMs,
        children: [],
      };
      insertAtOrder(parent.children, block, order ?? "last");
      parent.editTime = nowMs;
      ensureReferencedPages(graph, text);
      notifyGraph();
      return blockUid;
    },

    setBlock(uid, string) {
      const index = buildGraphIndex(graph, false);
      const hit = index.blocksByUid.get(uid);
      if (!hit) throw new Error(`Unknown block uid: ${String(uid)}`);
      const text = String(string ?? "");
      hit.block.string = text;
      hit.block.editTime = Date.now();
      ensureReferencedPages(graph, text);
      notifyGraph();
      return hit.block.uid;
    },
  };

  Object.defineProperty(graph, "_watchers", { value: watchers });
  Object.defineProperty(graph, "_notify", { value: notifyGraph });
  return graph;
}

function nextUid(graph) {
  graph.nextId = (graph.nextId ?? 1) + 1;
  let candidate = `u-${graph.nextId}`;
  const used = new Set();
  for (const page of graph.pages ?? []) {
    used.add(page.uid);
    const walk = (blocks) => {
      for (const block of blocks ?? []) {
        used.add(block.uid);
        walk(block.children);
      }
    };
    walk(page.children);
  }
  while (used.has(candidate)) {
    graph.nextId += 1;
    candidate = `u-${graph.nextId}`;
  }
  return candidate;
}

function ensureReferencedPages(graph, string) {
  const index = buildGraphIndex(graph, false);
  for (const token of scanRefs(string)) {
    if (token.type !== "page" || token.classTag) continue;
    const title = token.title.trim();
    if (!title || index.pagesByTitle.has(title)) continue;
    const nowMs = Date.now();
    const uid = nextUid(graph);
    const created = { uid, title, editTime: nowMs, createTime: nowMs, children: [] };
    graph.pages.push(created);
    index.pagesByTitle.set(title, created);
    index.pagesByUid.set(uid, created);
  }
}

function normalizeOrders(children) {
  for (let i = 0; i < children.length; i += 1) {
    children[i].order = i;
  }
}

function insertAtOrder(children, block, order) {
  children.sort(byOrder);
  let index;
  if (order === "last" || order == null || !Number.isFinite(order) || order >= children.length) {
    index = children.length;
  } else if (order === "first" || order <= 0) {
    index = 0;
  } else {
    index = Math.floor(order);
  }
  children.splice(index, 0, block);
  normalizeOrders(children);
}

function stripClassTagsRaw(input) {
  let text = String(input ?? "");
  const tags = scanRefs(text, { nested: false })
    .filter((token) => token.classTag)
    .sort((a, b) => b.start - a.start);
  for (const tag of tags) text = removeToken(text, tag);
  return text.trim();
}

// Independent DataScript-like graph index + harc fabrication (only built when `includeHarcs` is true).
function buildGraphIndex(graph, includeHarcs = false) {
  const pagesByUid = new Map();
  const pagesByTitle = new Map();
  const blocksByUid = new Map();
  const eidByUid = new Map();
  const entitiesByEid = new Map();
  const proxyTitles = new Set(["roam/meta"]);
  let nextEid = 1;

  for (const page of graph.pages ?? []) {
    if (!page?.uid) continue;
    pagesByUid.set(page.uid, page);
    const pageEid = nextEid++;
    eidByUid.set(page.uid, pageEid);
    entitiesByEid.set(pageEid, { _type: "page", page });
    if (typeof page.title === "string") {
      pagesByTitle.set(page.title, page);
      if (page.proxy === true) proxyTitles.add(page.title);
    }
    const walk = (children, parent) => {
      const sorted = [...(children ?? [])].sort(byOrder);
      for (const block of sorted) {
        if (!block?.uid) continue;
        const hit = { block, parent, page };
        blocksByUid.set(block.uid, hit);
        const blockEid = nextEid++;
        eidByUid.set(block.uid, blockEid);
        entitiesByEid.set(blockEid, { _type: "block", ...hit });
        walk(block.children, block);
      }
    };
    walk(page.children, page);
  }

  const pageRef = (page) => ({ _type: "page", page });
  const blockRef = (uid) => {
    const hit = blocksByUid.get(uid);
    return hit ? { _type: "block", ...hit } : null;
  };
  const entityByUid = (uid) => {
    const page = pagesByUid.get(uid);
    if (page) return pageRef(page);
    return blockRef(uid);
  };

  function resolveTokenEntity(token) {
    if (!token) return null;
    if (token.type === "block") return blockRef(token.uid);
    if (token.type === "page") {
      const page = pagesByTitle.get(token.title);
      return page ? pageRef(page) : null;
    }
    return null;
  }

  // :block/refs and reverse :block/_refs
  const refsByBlockUid = new Map();
  const backlinksByTargetUid = new Map();

  for (const hit of blocksByUid.values()) {
    const refs = [];
    const seen = new Set();
    const addRef = (ent) => {
      if (!ent) return;
      const uid = ent._type === "page" ? ent.page.uid : ent.block.uid;
      if (seen.has(uid)) return;
      seen.add(uid);
      refs.push(ent);
      let back = backlinksByTargetUid.get(uid);
      if (!back) {
        back = [];
        backlinksByTargetUid.set(uid, back);
      }
      back.push({ _type: "block", ...hit });
    };
    const parsedAttr = parseAttribute(hit.block.string ?? "");
    if (parsedAttr) {
      const attrPage = pagesByTitle.get(parsedAttr.name);
      if (attrPage) addRef(pageRef(attrPage));
    }
    if ((hit.block.string ?? "").includes("{{[[excalidraw]]}}")) {
      const excalPage = pagesByTitle.get("excalidraw");
      if (excalPage) addRef(pageRef(excalPage));
    }
    for (const token of scanRefs(hit.block.string ?? "")) {
      addRef(resolveTokenEntity(token));
    }
    refsByBlockUid.set(hit.block.uid, refs);
  }

  const harcsByUid = new Map();
  const harcsByEntityUid = new Map();
  const harcsByTargetUid = new Map();

  if (includeHarcs) {
    // Fabricate harc entities strictly following Roam's Attributes Data Model (new).
    const isProxy = (name) => proxyTitles.has(name);

    const resolveHarcEntity = (startParent, ownerPage) => {
      const eSources = [];
      let cursor = startParent;
      const seen = new Set();
      while (cursor && !seen.has(cursor.uid)) {
        seen.add(cursor.uid);
        if (cursor === ownerPage) {
          const ent = pageRef(ownerPage);
          eSources.push(ent);
          return { entity: ent, entityUid: ownerPage.uid, eSources, external: false };
        }
        const hit = blocksByUid.get(cursor.uid);
        if (!hit) return null;
        const parsed = parseAttribute(hit.block.string ?? "");
        if (parsed && isProxy(parsed.name)) {
          eSources.push({ _type: "block", ...hit });
          cursor = hit.parent;
          continue;
        }
        if (parsed) {
          const parentHarcUid = `h-${hit.block.uid}`;
          eSources.push({ _type: "block", ...hit });
          return { entity: { _type: "harc-ref", uid: parentHarcUid }, entityUid: parentHarcUid, eSources, external: false };
        }
        const blockEnt = { _type: "block", ...hit };
        eSources.push(blockEnt);
        const shape = tailShape(hit.block.string ?? "");
        if (shape.kind === "refs" && shape.values.length === 1) {
          const target = resolveTokenEntity(shape.values[0]);
          if (target) {
            const tUid = target._type === "page" ? target.page.uid : target.block.uid;
            return { entity: target, entityUid: tUid, eSources, external: true };
          }
        }
        return { entity: blockEnt, entityUid: hit.block.uid, eSources, external: false };
      }
      return null;
    };

    const rawHarcs = [];

    // Walk every page in outline order so direct harcs naturally preserve document order.
    for (const page of graph.pages ?? []) {
      const visit = (children, parent) => {
        for (const block of [...(children ?? [])].sort(byOrder)) {
          const hit = blocksByUid.get(block.uid);
          if (!hit) continue;
          const parsed = parseAttribute(block.string ?? "");
          if (parsed && !isProxy(parsed.name)) {
            const resolved = resolveHarcEntity(parent, page);
            if (resolved) {
              const harcUid = `h-${block.uid}`;
              const shape = tailShape(parsed.tail);
              const values = [];
              const seenValUids = new Set();
              const vSources = [];
              const seenVSrc = new Set();
              const addVal = (ent, srcHit) => {
                if (!ent) return;
                const vUid = ent._type === "page" ? ent.page.uid : ent._type === "block" ? ent.block.uid : ent.uid;
                if (!seenValUids.has(vUid)) {
                  seenValUids.add(vUid);
                  values.push(ent);
                }
                if (srcHit && !seenVSrc.has(srcHit.block.uid)) {
                  seenVSrc.add(srcHit.block.uid);
                  vSources.push({ _type: "block", ...srcHit });
                }
              };

              if (shape.kind === "refs") {
                for (const token of shape.values) addVal(resolveTokenEntity(token), hit);
              } else if (shape.kind === "text") {
                const text = stripClassTagsRaw(parsed.tail);
                if (text) addVal({ _type: "text", uid: `v-${harcUid}`, text }, hit);
              } else {
                for (const child of [...(block.children ?? [])].sort(byOrder)) {
                  const cHit = blocksByUid.get(child.uid);
                  if (!cHit) continue;
                  if (parseAttribute(child.string ?? "")) continue;
                  const cShape = tailShape(child.string ?? "");
                  if (cShape.kind === "refs") {
                    for (const token of cShape.values) addVal(resolveTokenEntity(token), cHit);
                  } else {
                    addVal({ _type: "block", ...cHit }, cHit);
                  }
                }
              }

              const existingAttrPage = pagesByTitle.get(parsed.name);
              const attrPage = existingAttrPage
                ? pageRef(existingAttrPage)
                : { _type: "page", page: { uid: `attr-${parsed.name}`, title: parsed.name, children: [] } };

              const harc = {
                _type: "harc",
                uid: harcUid,
                attributePage: attrPage,
                entity: resolved.entity,
                entityUid: resolved.entityUid,
                external: resolved.external,
                eSources: resolved.eSources,
                aSource: { _type: "block", ...hit },
                values,
                vSources,
                nestedHarcs: [],
              };
              harcsByUid.set(harcUid, harc);
              rawHarcs.push(harc);
            }
          }
          visit(block.children, block);
        }
      };
      visit(page.children, page);
    }

    // Link harc-on-harc entities and index :harc/_e and :harc/_v.
    const directByEntity = new Map();
    const extByEntity = new Map();
    for (const harc of rawHarcs) {
      if (harc.entity._type === "harc-ref") {
        const parentHarc = harcsByUid.get(harc.entity.uid);
        if (parentHarc) {
          harc.entity = parentHarc;
          parentHarc.nestedHarcs.push(harc);
        }
      } else {
        const bucket = harc.external ? extByEntity : directByEntity;
        let list = bucket.get(harc.entityUid);
        if (!list) {
          list = [];
          bucket.set(harc.entityUid, list);
        }
        list.push(harc);
      }

      const seenTargets = new Set();
      for (const val of harc.values) {
        if (val._type === "text") continue;
        const tUid = val._type === "page" ? val.page.uid : val.block.uid;
        if (seenTargets.has(tUid)) continue;
        seenTargets.add(tUid);
        let inList = harcsByTargetUid.get(tUid);
        if (!inList) {
          inList = [];
          harcsByTargetUid.set(tUid, inList);
        }
        inList.push(harc);
      }
    }

    const allEntityUids = new Set([...directByEntity.keys(), ...extByEntity.keys()]);
    for (const eUid of allEntityUids) {
      const direct = directByEntity.get(eUid) ?? [];
      const ext = (extByEntity.get(eUid) ?? []).sort((a, b) => (
        a.aSource.block.uid < b.aSource.block.uid ? -1 : a.aSource.block.uid > b.aSource.block.uid ? 1 : 0
      ));
      harcsByEntityUid.set(eUid, [...direct, ...ext]);
    }
    for (const [tUid, list] of harcsByTargetUid) {
      list.sort((a, b) => (
        a.aSource.block.uid < b.aSource.block.uid ? -1 : a.aSource.block.uid > b.aSource.block.uid ? 1 : 0
      ));
      harcsByTargetUid.set(tUid, list);
    }
  }

  return {
    pagesByUid,
    pagesByTitle,
    blocksByUid,
    eidByUid,
    entitiesByEid,
    proxyTitles,
    refsByBlockUid,
    backlinksByTargetUid,
    harcsByUid,
    harcsByEntityUid,
    harcsByTargetUid,
    entityByUid,
    pageRef,
    blockRef,
  };
}

// ---- Strict DataScript Pull parser & evaluator ----

const pullSpecCache = new Map();
const DEFAULT_MANY_LIMIT = 1000;
const KEYWORD_RE = /^:[a-zA-Z_][a-zA-Z0-9_.-]*\/[a-zA-Z_][a-zA-Z0-9_.-]*$/;
const RELATION_KEYS = new Set([
  ":block/children",
  ":block/_children",
  ":block/page",
  ":block/refs",
  ":block/_refs",
  ":harc/a",
  ":harc/e",
  ":harc/v",
  ":harc/a-source",
  ":harc/e-source",
  ":harc/v-source",
  ":harc/_e",
  ":harc/_v",
]);

function tokenizePull(pattern) {
  if (typeof pattern !== "string" || !pattern.trim()) {
    throw new Error(`Invalid pull pattern: ${String(pattern)}`);
  }
  const tokens = [];
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (/\s|,/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "[" || ch === "]" || ch === "{" || ch === "}" || ch === "(" || ch === ")") {
      tokens.push(ch);
      i += 1;
      continue;
    }
    if (pattern.startsWith("...", i)) {
      tokens.push("...");
      i += 3;
      continue;
    }
    let end = i + 1;
    while (end < pattern.length && !/[\s[\]{}(),]/.test(pattern[end])) end += 1;
    tokens.push(pattern.slice(i, end));
    i = end;
  }
  return tokens;
}

function parsePullPattern(pattern) {
  if (pullSpecCache.has(pattern)) return pullSpecCache.get(pattern);
  const tokens = tokenizePull(pattern);
  let pos = 0;

  const parseLimitExpr = () => {
    if (tokens[pos] !== "(") throw new Error(`Invalid pull expression in pattern: ${pattern}`);
    pos += 1;
    const key = tokens[pos++];
    if (!key || !KEYWORD_RE.test(key) || !RELATION_KEYS.has(key)) {
      throw new Error(`Unsupported pull limit attribute "${String(key)}" in pattern: ${pattern}`);
    }
    const opt = tokens[pos++];
    if (opt !== ":limit") {
      throw new Error(`Unsupported pull option "${String(opt)}" in pattern: ${pattern}`);
    }
    const rawLimit = tokens[pos++];
    let limit;
    if (rawLimit === "nil") {
      limit = null;
    } else if (typeof rawLimit === "string" && /^\d+$/.test(rawLimit)) {
      limit = Number(rawLimit);
    } else {
      throw new Error(`Unsupported pull limit value "${String(rawLimit)}" in pattern: ${pattern}`);
    }
    if (tokens[pos] !== ")") {
      throw new Error(`Unclosed pull expression in pattern: ${pattern}`);
    }
    pos += 1;
    return { key, limit };
  };

  const parseVector = () => {
    if (tokens[pos] !== "[") throw new Error(`Invalid pull pattern: ${pattern}`);
    pos += 1;
    const entries = [];
    while (pos < tokens.length && tokens[pos] !== "]") {
      const tok = tokens[pos];
      if (tok === "{") {
        pos += 1;
        let mapCount = 0;
        while (pos < tokens.length && tokens[pos] !== "}") {
          let key;
          let limit;
          if (tokens[pos] === "(") {
            ({ key, limit } = parseLimitExpr());
          } else {
            key = tokens[pos++];
            if (!key || !KEYWORD_RE.test(key)) {
              throw new Error(`Unsupported pull map key "${String(key)}" in pattern: ${pattern}`);
            }
            if (!RELATION_KEYS.has(key)) {
              throw new Error(`Unsupported pull join attribute "${key}" in pattern: ${pattern}`);
            }
          }
          if (tokens[pos] === "...") {
            if (limit !== undefined) {
              throw new Error(`Unsupported limit on recursive pull "${key}" in pattern: ${pattern}`);
            }
            pos += 1;
            entries.push({ kind: "recurse", key });
          } else if (tokens[pos] === "[") {
            entries.push({ kind: "join", key, limit, spec: parseVector() });
          } else {
            throw new Error(`Unsupported pull join spec "${String(tokens[pos])}" for "${key}" in pattern: ${pattern}`);
          }
          mapCount += 1;
        }
        if (tokens[pos] !== "}" || mapCount === 0) {
          throw new Error(`Malformed pull map in pattern: ${pattern}`);
        }
        pos += 1;
      } else if (tok === "(") {
        const { key, limit } = parseLimitExpr();
        entries.push({ kind: "attr", key, limit });
      } else if (KEYWORD_RE.test(tok)) {
        pos += 1;
        entries.push({ kind: "attr", key: tok });
      } else {
        throw new Error(`Unsupported pull token "${String(tok)}" in pattern: ${pattern}`);
      }
    }
    if (tokens[pos] !== "]" || entries.length === 0) {
      throw new Error(`Malformed pull vector in pattern: ${pattern}`);
    }
    pos += 1;
    return entries;
  };

  const parsed = parseVector();
  if (pos !== tokens.length) {
    throw new Error(`Unexpected trailing token "${tokens[pos]}" in pull pattern: ${pattern}`);
  }
  pullSpecCache.set(pattern, parsed);
  return parsed;
}

function resolveLookupRef(eid, index) {
  if (typeof eid === "number") {
    if (!Number.isInteger(eid) || eid <= 0) {
      throw new Error(`Unsupported entity id: ${String(eid)}`);
    }
    return index.entitiesByEid.get(eid) ?? null;
  }
  let attr = null;
  let value = null;
  if (Array.isArray(eid) && eid.length === 2) {
    [attr, value] = eid;
  } else if (typeof eid === "string") {
    const match = /^\[\s*(:[a-zA-Z0-9_/-]+)\s+"((?:\\.|[^"\\])*)"\s*\]$/.exec(eid.trim());
    if (match) {
      attr = match[1];
      value = match[2].replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    }
  }
  if (attr === ":block/uid" && typeof value === "string") {
    return index.entityByUid(value) ?? index.harcsByUid.get(value) ?? null;
  }
  if (attr === ":node/title" && typeof value === "string") {
    const page = index.pagesByTitle.get(value);
    return page ? index.pageRef(page) : null;
  }
  throw new Error(`Unsupported lookup ref: ${JSON.stringify(eid)}`);
}

function readScalar(ent, key) {
  if (ent._type === "page") {
    const p = ent.page;
    if (key === ":block/uid") return p.uid;
    if (key === ":node/title") return p.title;
    if (key === ":edit/time" && Number.isFinite(p.editTime)) return p.editTime;
    if (key === ":create/time" && Number.isFinite(p.createTime)) return p.createTime;
    if (key === ":attr/proxy" && p.proxy === true) return true;
    return undefined;
  }
  if (ent._type === "block") {
    const b = ent.block;
    if (key === ":block/uid") return b.uid;
    if (key === ":block/string") return b.string ?? "";
    if (key === ":block/order" && Number.isFinite(b.order)) return b.order;
    if (key === ":edit/time" && Number.isFinite(b.editTime)) return b.editTime;
    if (key === ":create/time" && Number.isFinite(b.createTime)) return b.createTime;
    return undefined;
  }
  if (ent._type === "harc") {
    if (key === ":block/uid") return ent.uid;
    return undefined;
  }
  if (ent._type === "text") {
    if (key === ":block/uid") return ent.uid;
    if (key === ":harc/v-string") return ent.text;
    return undefined;
  }
  return undefined;
}

function readRelation(ent, key, index) {
  if (ent._type === "page") {
    const p = ent.page;
    if (key === ":block/children") {
      return [...(p.children ?? [])].sort(byOrder).map((c) => index.blockRef(c.uid)).filter(Boolean);
    }
    if (key === ":block/_refs") return index.backlinksByTargetUid.get(p.uid) ?? [];
    if (key === ":harc/_e") return index.harcsByEntityUid.get(p.uid) ?? [];
    if (key === ":harc/_v") return index.harcsByTargetUid.get(p.uid) ?? [];
    return null;
  }
  if (ent._type === "block") {
    const b = ent.block;
    if (key === ":block/children") {
      return [...(b.children ?? [])].sort(byOrder).map((c) => index.blockRef(c.uid)).filter(Boolean);
    }
    if (key === ":block/_children") {
      if (ent.parent === ent.page) return [index.pageRef(ent.page)];
      const pRef = ent.parent ? index.blockRef(ent.parent.uid) : null;
      return pRef ? [pRef] : [];
    }
    if (key === ":block/page") return index.pageRef(ent.page);
    if (key === ":block/refs") return index.refsByBlockUid.get(b.uid) ?? [];
    if (key === ":block/_refs") return index.backlinksByTargetUid.get(b.uid) ?? [];
    if (key === ":harc/_e") return index.harcsByEntityUid.get(b.uid) ?? [];
    if (key === ":harc/_v") return index.harcsByTargetUid.get(b.uid) ?? [];
    return null;
  }
  if (ent._type === "harc") {
    if (key === ":harc/a") return [ent.attributePage];
    if (key === ":harc/e") return [ent.entity];
    if (key === ":harc/v") return ent.values;
    if (key === ":harc/a-source") return [ent.aSource];
    if (key === ":harc/e-source") return ent.eSources;
    if (key === ":harc/v-source") return ent.vSources;
    if (key === ":harc/_e") return ent.nestedHarcs;
    return null;
  }
  return null;
}

function sliceLimit(targets, limit) {
  const cap = limit === null ? targets.length : (limit === undefined ? DEFAULT_MANY_LIMIT : limit);
  return cap <= 0 ? [] : targets.slice(0, cap);
}

function evalPull(ent, spec, index, harcs, visited = new Set()) {
  if (!ent) return null;
  const out = {};
  for (const entry of spec) {
    if (!harcs && entry.key.startsWith(":harc/")) continue;
    if (entry.kind === "attr") {
      const val = readScalar(ent, entry.key);
      if (val !== undefined) out[entry.key] = val;
    } else if (entry.kind === "recurse") {
      const targets = readRelation(ent, entry.key, index);
      if (Array.isArray(targets) && targets.length) {
        const mapped = [];
        for (const target of sliceLimit(targets, undefined)) {
          const uid = readScalar(target, ":block/uid");
          if (uid && visited.has(uid)) continue;
          const nextVisited = new Set(visited);
          if (uid) nextVisited.add(uid);
          const item = evalPull(target, spec, index, harcs, nextVisited);
          if (item) mapped.push(item);
        }
        if (mapped.length) out[entry.key] = mapped;
      }
    } else if (entry.kind === "join") {
      const targets = readRelation(ent, entry.key, index);
      if (targets == null) continue;
      if (Array.isArray(targets)) {
        const mapped = sliceLimit(targets, entry.limit)
          .map((t) => evalPull(t, entry.spec, index, harcs))
          .filter(Boolean);
        if (mapped.length) out[entry.key] = mapped;
      } else {
        const item = evalPull(targets, entry.spec, index, harcs);
        if (item) out[entry.key] = item;
      }
    }
  }
  return out;
}

export function createFakeRoamApi(graph = createGraph(), { harcs = false } = {}) {
  const counts = { pull: 0, pull_many: 0, q: 0 };
  // The mount counters stay out of enumeration so call-count assertions on { q, pull, pull_many } keep their shape.
  for (const name of ["renderPage", "renderBlock", "unmountNode"]) {
    Object.defineProperty(counts, name, { value: 0, writable: true, enumerable: false, configurable: true });
  }
  let currentMainUid = graph.defaultCenterUid ?? "p-alpha";
  let currentFocusedBlock = null;
  let currentFocusedWindowId = "main-window";
  let lastFocusCall = null;
  let sidebarWindows = [];
  const watchMap = new Map();

  let cachedIndex = null;
  let cachedPagesRef = null;
  let cachedPagesLen = -1;
  const invalidate = () => {
    cachedIndex = null;
    cachedPagesRef = null;
    cachedPagesLen = -1;
  };
  const getIndex = () => {
    const pages = graph?.pages ?? null;
    const pagesLen = pages?.length ?? 0;
    if (!cachedIndex || cachedPagesRef !== pages || cachedPagesLen !== pagesLen) {
      cachedIndex = buildGraphIndex(graph, harcs);
      cachedPagesRef = pages;
      cachedPagesLen = pagesLen;
    }
    return cachedIndex;
  };
  if (graph?._watchers instanceof Set) {
    graph._watchers.add(invalidate);
  }

  function notify() {
    invalidate();
    if (typeof graph?._notify === "function") graph._notify();
  }

  function pullImpl(pattern, eid, index) {
    const spec = parsePullPattern(pattern);
    const ent = resolveLookupRef(eid, index);
    if (!ent) return null;
    return evalPull(ent, spec, index, harcs);
  }

  function pull(pattern, eid) {
    counts.pull += 1;
    return pullImpl(pattern, eid, getIndex());
  }

  function pull_many(pattern, eids) {
    counts.pull_many += 1;
    const spec = parsePullPattern(pattern);
    if (!Array.isArray(eids)) {
      throw new Error("pull_many requires an array of lookup refs");
    }
    const index = getIndex();
    return eids.map((eid) => {
      const ent = resolveLookupRef(eid, index);
      return ent ? evalPull(ent, spec, index, harcs) : null;
    });
  }

  function q(query, ...args) {
    counts.q += 1;
    const text = String(query ?? "");
    const index = getIndex();

    if (text.includes(":harc/")) {
      if (!harcs) return [];
      if (text.includes("(count ?h)")) return index.harcsByUid.size || null;
      return [...index.harcsByUid.values()].map((h) => [h.uid]);
    }

    if (text.includes(":attr/proxy")) {
      const rows = [];
      for (const page of graph.pages ?? []) {
        if (page?.proxy === true && typeof page.title === "string") rows.push([page.title]);
      }
      return rows;
    }

    if (text.includes("(count ?b)") && text.includes('"::"') && text.includes("starts-with?")) {
      const usage = new Map();
      for (const hit of index.blocksByUid.values()) {
        const str = hit.block.string ?? "";
        const parsed = parseAttribute(str);
        if (!parsed || !str.startsWith(`${parsed.name}::`)) continue;
        usage.set(parsed.name, (usage.get(parsed.name) ?? 0) + 1);
      }
      return [...usage.entries()].map(([title, count]) => [title, count]);
    }

    if (text.includes(":find ?b") && text.includes(":node/title ?attr") && text.includes(":block/refs ?p") && typeof args[0] === "string") {
      const attrLower = args[0].trim().toLowerCase();
      const rows = [];
      for (const hit of index.blocksByUid.values()) {
        const str = hit.block.string ?? "";
        const parsed = parseAttribute(str);
        if (parsed && parsed.name.toLowerCase() === attrLower) {
          rows.push([index.eidByUid.get(hit.block.uid)]);
        }
      }
      return rows;
    }

    if (text.includes("starts-with?") && args.length >= 1) {
      const prefix = String(args[0] ?? "");
      const rows = [];
      const wantsEid = text.includes("?page ?title") && !text.includes("?uid");
      for (const page of graph.pages ?? []) {
        if (typeof page?.title === "string" && page.title.startsWith(prefix)) {
          if (wantsEid) rows.push([index.eidByUid.get(page.uid), page.title]);
          else rows.push([page.uid, page.title, page.editTime, page.createTime]);
        }
      }
      return rows;
    }

    if (text.includes('includes? ?s "Name::"') && Array.isArray(args[0])) {
      const rows = [];
      for (const uid of args[0]) {
        const page = index.pagesByUid.get(uid);
        if (!page) continue;
        for (const child of [...(page.children ?? [])].sort(byOrder)) {
          if (typeof child.string === "string" && child.string.includes("Name::")) {
            rows.push([uid, child.string]);
          }
        }
      }
      return rows;
    }

    if (text.includes("(count ?c)") && Array.isArray(args[0])) {
      const rows = [];
      for (const uid of args[0]) {
        const node = index.pagesByUid.get(uid) ?? index.blocksByUid.get(uid)?.block;
        if (node && (node.children?.length ?? 0) > 0) rows.push([uid, node.children.length]);
      }
      return rows;
    }

    if (text.includes("(count ?b) .") && text.includes(":block/refs") && typeof args[0] === "string") {
      const back = index.backlinksByTargetUid.get(args[0]);
      return back ? back.length : 0;
    }

    if (text.includes("(count ?b)") && text.includes(":block/refs") && Array.isArray(args[0])) {
      const rows = [];
      for (const uid of args[0]) {
        const back = index.backlinksByTargetUid.get(uid);
        if (back && back.length > 0) rows.push([uid, back.length]);
      }
      return rows;
    }

    if (text.includes("?suid ?duid") && Array.isArray(args[0])) {
      const rows = [];
      for (const suid of args[0]) {
        const node = index.pagesByUid.get(suid) ?? index.blocksByUid.get(suid)?.block;
        if (!node) continue;
        for (const child of node.children ?? []) {
          for (const ref of index.refsByBlockUid.get(child.uid) ?? []) {
            const duid = ref._type === "page" ? ref.page.uid : ref.block.uid;
            rows.push([suid, duid]);
          }
        }
      }
      return rows;
    }

    if (text.includes("?uid ?want ?time") && Array.isArray(args[0])) {
      const wants = new Set(args[0]);
      const rows = [];
      for (const hit of index.blocksByUid.values()) {
        if (!(hit.block.string ?? "").includes("excalidraw")) continue;
        for (const ref of index.refsByBlockUid.get(hit.block.uid) ?? []) {
          const rUid = ref._type === "page" ? ref.page.uid : ref.block.uid;
          if (wants.has(rUid)) rows.push([hit.block.uid, rUid, hit.block.editTime ?? 0]);
        }
      }
      return rows;
    }

    if (text.includes(":node/title ?title") && text.includes(":block/children ?b") && typeof args[0] === "string") {
      const page = index.pagesByTitle.get(args[0]);
      if (!page) return [];
      return [...(page.children ?? [])].sort(byOrder).map((c) => [c.uid, c.string ?? ""]);
    }

    if (text.includes('includes? ?s "excalidraw"') && text.includes("?uid ?edit")) {
      const rows = [];
      for (const hit of index.blocksByUid.values()) {
        if ((hit.block.string ?? "").includes("excalidraw") && Number.isFinite(hit.block.editTime)) {
          rows.push([hit.block.uid, hit.block.editTime]);
        }
      }
      return rows;
    }

    if (text.includes("?uid ?title ?edit ?create")) {
      return (graph.pages ?? [])
        .filter((p) => Number.isFinite(p.editTime) && Number.isFinite(p.createTime))
        .map((p) => [p.uid, p.title, p.editTime, p.createTime]);
    }

    if (text.includes("?uid ?title")) {
      return (graph.pages ?? []).map((p) => [p.uid, p.title]);
    }

    return [];
  }

  const blockApi = {
    async update({ block }) {
      const index = getIndex();
      const hit = index.blocksByUid.get(block?.uid);
      if (!hit) throw new Error(`Unknown block uid: ${String(block?.uid)}`);
      hit.block.string = String(block.string ?? "");
      hit.block.editTime = Date.now();
      ensureReferencedPages(graph, hit.block.string);
      notify();
    },
    async create({ location, block }) {
      const index = getIndex();
      const parentUid = location?.["parent-uid"];
      const parent = index.pagesByUid.get(parentUid) ?? index.blocksByUid.get(parentUid)?.block;
      if (!parent) throw new Error(`Unknown parent uid: ${String(parentUid)}`);
      if (!Array.isArray(parent.children)) parent.children = [];
      const uid = block?.uid || nextUid(graph);
      const nowMs = Date.now();
      const text = String(block?.string ?? "");
      const created = {
        uid,
        string: text,
        order: 0,
        editTime: nowMs,
        createTime: nowMs,
        children: [],
      };
      insertAtOrder(parent.children, created, location?.order ?? "last");
      ensureReferencedPages(graph, text);
      notify();
    },
    async move({ location, block }) {
      const index = getIndex();
      const hit = index.blocksByUid.get(block?.uid);
      const destUid = location?.["parent-uid"];
      const dest = index.pagesByUid.get(destUid) ?? index.blocksByUid.get(destUid)?.block;
      if (!hit || !dest) throw new Error(`Move failed: ${String(block?.uid)} -> ${String(destUid)}`);
      if (!Array.isArray(dest.children)) dest.children = [];
      hit.parent.children = (hit.parent.children ?? []).filter((item) => item.uid !== block.uid);
      normalizeOrders(hit.parent.children);
      hit.block.editTime = Date.now();
      insertAtOrder(dest.children, hit.block, location?.order ?? "last");
      notify();
    },
    async delete({ block }) {
      const index = getIndex();
      const hit = index.blocksByUid.get(block?.uid);
      if (!hit) throw new Error(`Unknown block uid: ${String(block?.uid)}`);
      hit.parent.children = (hit.parent.children ?? []).filter((item) => item.uid !== block.uid);
      normalizeOrders(hit.parent.children);
      notify();
    },
  };

  const pageApi = {
    async create({ page }) {
      const clean = String(page?.title ?? "").trim();
      if (!clean) return;
      const index = getIndex();
      if (index.pagesByTitle.has(clean)) return;
      const uid = page?.uid || nextUid(graph);
      const nowMs = Date.now();
      graph.pages.push({
        uid,
        title: clean,
        editTime: nowMs,
        createTime: nowMs,
        children: [],
      });
      notify();
    },
    async update({ page }) {
      const uid = page?.uid;
      const clean = String(page?.title ?? "").trim();
      if (typeof uid !== "string" || !uid || !clean) return;
      const index = getIndex();
      const target = index.pagesByUid.get(uid);
      if (!target) throw new Error(`Unknown page uid: ${String(uid)}`);
      const existing = index.pagesByTitle.get(clean);
      if (existing && existing.uid !== uid) return;
      const oldTitle = target.title;
      if (oldTitle === clean) return;
      target.title = clean;
      target.editTime = Date.now();
      const oldRef = `[[${oldTitle}]]`;
      const newRef = `[[${clean}]]`;
      const rewrite = (blocks) => {
        for (const block of blocks ?? []) {
          if (typeof block.string === "string" && block.string.includes(oldRef)) {
            block.string = block.string.split(oldRef).join(newRef);
          }
          rewrite(block.children);
        }
      };
      for (const item of graph.pages ?? []) rewrite(item.children);
      notify();
    },
  };

  function makeEditorDom(el, { kind, uid, title, zoomPageTitle, blocks, primaryBlock, flagName, flagValue }) {
    const doc = el?.ownerDocument ?? globalThis.document;
    if (!doc?.createElement) return;
    if (typeof el.replaceChildren === "function") el.replaceChildren();
    else el.innerHTML = "";

    const wrapper = doc.createElement("div");
    wrapper.className = kind === "block" ? "rm-block-main compass-fake-editor" : "rm-article-wrapper compass-fake-editor";
    wrapper.tabIndex = -1;
    wrapper.dataset.uid = uid;
    wrapper.dataset.kind = kind;
    if (flagName) wrapper.dataset[flagName] = String(Boolean(flagValue));

    if (zoomPageTitle) {
      const crumb = doc.createElement("div");
      crumb.className = "rm-zoom-path";
      crumb.textContent = zoomPageTitle;
      wrapper.append(crumb);
    }

    const heading = doc.createElement("div");
    heading.className = "rm-title-display";
    heading.textContent = title;
    wrapper.append(heading);

    const initialText = primaryBlock?.string ?? "";
    const textarea = doc.createElement("textarea");
    textarea.className = "rm-block-input compass-fake-textarea";
    textarea.value = initialText;
    textarea.rows = 3;
    textarea.setAttribute("aria-label", "Roam block editor");
    textarea.addEventListener("input", () => {
      if (primaryBlock) {
        primaryBlock.string = textarea.value;
        primaryBlock.editTime = Date.now();
        ensureReferencedPages(graph, textarea.value);
        invalidate();
      }
    });
    textarea.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        textarea.blur?.();
        wrapper.focus?.({ preventScroll: true });
      }
    });

    const editable = doc.createElement("div");
    editable.className = "rm-block__input compass-fake-editable";
    editable.setAttribute("contenteditable", "true");
    editable.textContent = blocks[1]?.string ?? initialText;
    editable.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        editable.blur?.();
        wrapper.focus?.({ preventScroll: true });
      }
    });

    wrapper.append(textarea, editable);

    if (blocks.length) {
      const list = doc.createElement("ul");
      list.className = "compass-fake-outline";
      for (const blk of blocks.slice(0, 8)) {
        const li = doc.createElement("li");
        li.textContent = blk.string ?? "";
        list.append(li);
      }
      wrapper.append(list);
    }

    el.append(wrapper);
  }

  const componentsApi = {
    async renderPage({ uid, el, "hide-mentions?": hideMentions } = {}) {
      counts.renderPage += 1;
      const index = getIndex();
      const page = index.pagesByUid.get(uid);
      const blocks = [...(page?.children ?? [])].sort(byOrder);
      makeEditorDom(el, {
        kind: "page",
        uid: String(uid ?? ""),
        title: page?.title ?? String(uid ?? ""),
        zoomPageTitle: "",
        blocks,
        primaryBlock: blocks[0] ?? null,
        flagName: "hideMentions",
        flagValue: hideMentions,
      });
    },
    async renderBlock({ uid, el, "zoom-path?": zoomPath } = {}) {
      counts.renderBlock += 1;
      const index = getIndex();
      const hit = index.blocksByUid.get(uid);
      const block = hit?.block ?? null;
      const blocks = block ? [block, ...[...(block.children ?? [])].sort(byOrder)] : [];
      makeEditorDom(el, {
        kind: "block",
        uid: String(uid ?? ""),
        title: block?.string ?? String(uid ?? ""),
        zoomPageTitle: zoomPath ? (hit?.page?.title ?? "") : "",
        blocks,
        primaryBlock: block,
        flagName: "zoomPath",
        flagValue: zoomPath,
      });
    },
    async unmountNode({ el } = {}) {
      counts.unmountNode += 1;
      if (!el) return;
      if (typeof el.replaceChildren === "function") el.replaceChildren();
      else el.innerHTML = "";
    },
  };

  const menuCommands = new Map();
  const menuApi = {
    commands: menuCommands,
    async addCommand(config) {
      if (config?.label) menuCommands.set(config.label, config);
    },
    async removeCommand(config) {
      if (config?.label) menuCommands.delete(config.label);
    },
  };

  return {
    harcs,
    counts,
    resetCounts() {
      counts.pull = 0;
      counts.pull_many = 0;
      counts.q = 0;
      counts.renderPage = 0;
      counts.renderBlock = 0;
      counts.unmountNode = 0;
    },
    graph: { name: "fixture-graph" },
    util: {
      generateUID: () => nextUid(graph),
      dateToPageUid: (date) => formatDailyPage(date)?.uid ?? null,
      dateToPageTitle: (date) => formatDailyPage(date)?.title ?? null,
    },
    ui: {
      mainWindow: {
        async getOpenPageOrBlockUid() {
          return currentMainUid;
        },
        async openPage({ page }) {
          if (page?.uid) currentMainUid = page.uid;
        },
        async openBlock({ block }) {
          if (block?.uid) currentMainUid = block.uid;
        },
      },
      rightSidebar: {
        getWindows: () => [...sidebarWindows],
        async addWindow({ window: win }) {
          if (!win?.["block-uid"]) return;
          if (!sidebarWindows.some((item) => item["block-uid"] === win["block-uid"])) {
            sidebarWindows.push({ type: win.type || "outline", "block-uid": win["block-uid"] });
          }
        },
        async removeWindow({ window: win }) {
          sidebarWindows = sidebarWindows.filter((item) => item["block-uid"] !== win?.["block-uid"]);
        },
      },
      getFocusedBlock: () => (currentFocusedBlock
        ? { "block-uid": currentFocusedBlock, "window-id": currentFocusedWindowId }
        : null),
      setFocusedBlock(uid, windowId = "main-window") {
        currentFocusedBlock = uid || null;
        if (windowId) currentFocusedWindowId = windowId;
      },
      async setBlockFocusAndSelection(opts) {
        const uid = opts?.location?.["block-uid"] ?? null;
        const winId = opts?.location?.["window-id"] ?? currentFocusedWindowId;
        currentFocusedBlock = uid;
        if (winId) currentFocusedWindowId = winId;
        lastFocusCall = opts ?? null;
      },
      getLastFocusCall: () => lastFocusCall,
      blockContextMenu: menuApi,
      components: componentsApi,
    },
    data: {
      pull,
      pull_many,
      q,
      async: {
        async q(query, ...args) {
          return q(query, ...args);
        },
      },
      block: blockApi,
      page: pageApi,
      addPullWatch(pattern, entity, callback) {
        const key = `${pattern}::${entity}`;
        if (graph?._watchers instanceof Set) {
          watchMap.set(key, callback);
          graph._watchers.add(callback);
        }
      },
      removePullWatch(pattern, entity, callback) {
        const key = `${pattern}::${entity}`;
        const fn = watchMap.get(key) ?? callback;
        watchMap.delete(key);
        if (graph?._watchers instanceof Set) graph._watchers.delete(fn);
      },
    },
  };
}

export function createFakeHost(graph = createGraph(), { lifecycle = createLifecycle(), harcs = false } = {}) {
  const calls = [];
  const roamApi = createFakeRoamApi(graph, { harcs });
  const realHost = createHost({ lifecycle, api: roamApi });

  const wrapped = { calls, roamApi, harcs };
  for (const [name, value] of Object.entries(realHost)) {
    if (typeof value === "function") {
      wrapped[name] = (...args) => {
        calls.push([name, ...args]);
        return value(...args);
      };
    } else {
      wrapped[name] = value;
    }
  }
  return wrapped;
}

import { ROLES, modelSettings } from "./neighborhood.js";

const DEFAULT_NODE = Object.freeze({ w: 180, h: 34 });
const DEFAULT_ROOT = Object.freeze({ w: 240, h: 56 });
const MORE_SIZE = Object.freeze({ w: 104, h: 26 });
const PARENT_COLUMNS = 3;
const BALANCED_PEER_CAP = 4;
const COL_GAP = 14;
export const CROSS_LINK_CAP = 200;

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value));
}

function cleanNodes(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item || typeof item.uid !== "string" || !item.uid || seen.has(item.uid)) continue;
    seen.add(item.uid);
    out.push(item);
  }
  return out;
}

function normalizeState(state) {
  return {
    folded: state?.folded instanceof Set ? state.folded : new Set(),
    opened: state?.opened instanceof Set ? state.opened : new Set(),
    limits: state?.limits instanceof Map ? state.limits : new Map(),
  };
}

function cloneState(state) {
  const norm = normalizeState(state);
  return {
    folded: new Set(norm.folded),
    opened: new Set(norm.opened),
    limits: new Map(norm.limits),
  };
}

function positiveInt(value, fallback, min = 1) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.trunc(num));
}

function readLimit(limits, key, fallback) {
  const custom = limits.get(key);
  if (typeof custom === "number" && Number.isFinite(custom) && custom >= 0) return Math.trunc(custom);
  return fallback;
}

function peerZone(peer) {
  if (peer?.zone === "east" || peer?.role === "challenger" || peer?.role === "next") return "east";
  return "west";
}

function peerBranch(peer) {
  return peerZone(peer) === "east" ? "challengers" : "friends";
}

export function buildTree({
  root,
  children = [],
  parents = [],
  peers = [],
  childrenOf,
  parentsOf,
  friendsOf,
  challengersOf,
  state,
  generations = 2,
  maxChildren = 12,
  maxNodes = 300,
} = {}) {
  const rootUid = typeof root?.uid === "string" ? root.uid : "";
  const rootNode = {
    ...root,
    uid: rootUid,
    title: typeof root?.title === "string" && root.title ? root.title : rootUid,
    kind: root?.kind === "block" ? "block" : "page",
  };
  const normState = normalizeState(state);
  const genLimit = positiveInt(generations, 2, 1);
  const childCap = positiveInt(maxChildren, 12, 0);
  const nodeCap = positiveInt(maxNodes, 300, 1);
  const fetchChildren = typeof childrenOf === "function" ? childrenOf : () => [];
  const directional = typeof parentsOf === "function"
    || typeof friendsOf === "function"
    || typeof challengersOf === "function";

  const rootOcc = {
    key: rootUid,
    uid: rootUid,
    node: rootNode,
    depth: 0,
    branch: "children",
    zone: "center",
    parentKey: null,
    parentUid: null,
    firstKey: null,
    status: "open",
    children: [],
    childCount: 0,
    hidden: 0,
  };

  const cleanParents = cleanNodes(parents);
  const cleanPeers = cleanNodes(peers);
  const firstKeyByUid = new Map();
  const uidCounts = new Map();
  const registerAppearance = (uid, key) => {
    if (!uid) return { isRepeat: false, firstKey: null };
    uidCounts.set(uid, (uidCounts.get(uid) ?? 0) + 1);
    if (!firstKeyByUid.has(uid)) {
      firstKeyByUid.set(uid, key);
      return { isRepeat: false, firstKey: null };
    }
    return { isRepeat: true, firstKey: firstKeyByUid.get(uid) };
  };
  registerAppearance(rootUid, rootOcc.key);

  const expandedUids = new Set();
  const queue = [{ occ: rootOcc, ancestors: new Set() }];
  let count = 1;
  let truncated = false;

  // When directional unfolding is enabled, seed depth-1 parents and peers before expanding deeper
  // so depth-1 appearances are registered as first appearances before deeper cycles.
  let parentBranches = null;
  let peerBranches = null;

  const seedDepth1Children = () => {
    const kids = cleanNodes(children);
    rootOcc.childCount = kids.length;
    const limit = readLimit(normState.limits, rootOcc.key, childCap);
    const wanted = kids.slice(0, limit);
    const budget = Math.max(0, nodeCap - count);
    if (wanted.length > budget) truncated = true;
    const shown = wanted.slice(0, budget);
    expandedUids.add(rootOcc.uid);
    rootOcc.status = "open";
    rootOcc.hidden = kids.length - shown.length;
    const rootAnc = new Set(rootOcc.uid ? [rootOcc.uid] : []);
    for (const childNode of shown) {
      const key = rootOcc.key ? `${rootOcc.key}/${childNode.uid}` : childNode.uid;
      const app = registerAppearance(childNode.uid, key);
      const childOcc = {
        key,
        uid: childNode.uid,
        node: childNode,
        depth: 1,
        branch: "children",
        zone: "south",
        parentKey: rootOcc.key,
        parentUid: rootOcc.uid,
        firstKey: app.firstKey,
        status: app.isRepeat ? "repeat" : "folded",
        children: [],
        childCount: null,
        hidden: 0,
      };
      rootOcc.children.push(childOcc);
      count += 1;
      queue.push({ occ: childOcc, ancestors: rootAnc });
    }
  };

  seedDepth1Children();

  if (directional) {
    parentBranches = [];
    peerBranches = [];
    const rootAnc = new Set(rootOcc.uid ? [rootOcc.uid] : []);

    for (const parentNode of cleanParents) {
      if (count >= nodeCap) {
        truncated = true;
        break;
      }
      const key = `parent:${parentNode.uid}`;
      const app = registerAppearance(parentNode.uid, key);
      const occ = {
        key,
        uid: parentNode.uid,
        node: parentNode,
        depth: 1,
        branch: "parents",
        zone: "north",
        parentKey: rootOcc.key,
        parentUid: rootOcc.uid,
        firstKey: app.firstKey,
        status: app.isRepeat ? "repeat" : "folded",
        children: [],
        childCount: null,
        hidden: 0,
      };
      parentBranches.push(occ);
      count += 1;
      queue.push({ occ, ancestors: rootAnc });
    }

    for (const peerNode of cleanPeers) {
      if (count >= nodeCap) {
        truncated = true;
        break;
      }
      const key = `peer:${peerNode.uid}`;
      const zone = peerZone(peerNode);
      const branch = peerBranch(peerNode);
      const app = registerAppearance(peerNode.uid, key);
      const occ = {
        key,
        uid: peerNode.uid,
        node: peerNode,
        depth: 1,
        branch,
        zone,
        parentKey: rootOcc.key,
        parentUid: rootOcc.uid,
        firstKey: app.firstKey,
        status: app.isRepeat ? "repeat" : "folded",
        children: [],
        childCount: null,
        hidden: 0,
      };
      peerBranches.push(occ);
      count += 1;
      queue.push({ occ, ancestors: rootAnc });
    }
  } else {
    // Legacy mode (tests passing only childrenOf): track parent/peer uids for duplicateUids without counting in tree.count
    for (const p of cleanParents) registerAppearance(p.uid, `parent:${p.uid}`);
    for (const p of cleanPeers) registerAppearance(p.uid, `peer:${p.uid}`);
  }

  const fetchForBranch = (occ) => {
    if (occ.branch === "parents") {
      return typeof parentsOf === "function" ? parentsOf(occ.uid) : [];
    }
    if (occ.branch === "friends") {
      const raw = typeof friendsOf === "function" ? friendsOf(occ.uid) : [];
      return cleanNodes(raw).filter((item) => item.uid !== occ.parentUid);
    }
    if (occ.branch === "challengers") {
      const raw = typeof challengersOf === "function" ? challengersOf(occ.uid) : [];
      return cleanNodes(raw).filter((item) => item.uid !== occ.parentUid);
    }
    return fetchChildren(occ.uid);
  };

  for (let qIndex = 1; qIndex < queue.length; qIndex += 1) {
    const { occ, ancestors } = queue[qIndex];
    if (occ.status === "repeat" || ancestors.has(occ.uid) || expandedUids.has(occ.uid)) {
      occ.status = "repeat";
      if (!occ.firstKey) occ.firstKey = firstKeyByUid.get(occ.uid) ?? null;
      occ.childCount = null;
      occ.children = [];
      occ.hidden = 0;
      continue;
    }

    const isChildBranch = occ.branch === "children";
    const shouldOpen = isChildBranch
      ? (occ.depth < genLimit ? !normState.folded.has(occ.key) : normState.opened.has(occ.key))
      : (normState.opened.has(occ.key) && !normState.folded.has(occ.key));

    if (!shouldOpen) {
      occ.status = "folded";
      occ.childCount = null;
      occ.children = [];
      occ.hidden = 0;
      continue;
    }

    if (truncated && count >= nodeCap) {
      occ.status = "folded";
      occ.childCount = null;
      occ.children = [];
      occ.hidden = 0;
      continue;
    }

    const kids = cleanNodes(fetchForBranch(occ));
    occ.childCount = kids.length;

    if (kids.length === 0) {
      expandedUids.add(occ.uid);
      occ.status = "leaf";
      occ.children = [];
      occ.hidden = 0;
      continue;
    }

    const limit = readLimit(normState.limits, occ.key, childCap);
    const wanted = kids.slice(0, limit);
    const budget = Math.max(0, nodeCap - count);
    if (wanted.length > budget) truncated = true;
    const shown = wanted.slice(0, budget);

    if (shown.length === 0 && kids.length > 0) {
      occ.status = "folded";
      occ.children = [];
      occ.hidden = 0;
      continue;
    }

    expandedUids.add(occ.uid);
    occ.status = "open";
    occ.hidden = kids.length - shown.length;

    const nextAncestors = new Set(ancestors);
    if (occ.uid) nextAncestors.add(occ.uid);

    for (const childNode of shown) {
      const key = occ.key ? `${occ.key}/${childNode.uid}` : childNode.uid;
      const app = registerAppearance(childNode.uid, key);
      const childOcc = {
        key,
        uid: childNode.uid,
        node: childNode,
        depth: occ.depth + 1,
        branch: occ.branch,
        zone: occ.zone,
        parentKey: occ.key,
        parentUid: occ.uid,
        firstKey: app.firstKey,
        status: app.isRepeat ? "repeat" : "folded",
        children: [],
        childCount: null,
        hidden: 0,
      };
      occ.children.push(childOcc);
      count += 1;
      queue.push({ occ: childOcc, ancestors: nextAncestors });
    }
  }

  const duplicateUids = new Set();
  for (const [uid, total] of uidCounts) {
    if (total > 1) duplicateUids.add(uid);
  }

  return {
    root: rootOcc,
    parents: cleanParents,
    peers: cleanPeers,
    parentBranches,
    peerBranches,
    firstKeyByUid,
    duplicateUids,
    count,
    truncated,
  };
}

function measureSlot(slot, nodeSize, moreSize, vGap) {
  if (slot.kind === "more") {
    return { slot, ownH: moreSize.h, blockH: moreSize.h, childMeasures: [], childrenH: 0 };
  }
  const occ = slot.occ;
  const childSlots = occ.children.map((child) => ({ kind: "node", occ: child }));
  if (occ.hidden > 0) {
    childSlots.push({
      kind: "more",
      key: `${occ.key}#more`,
      uid: occ.uid,
      parentKey: occ.key,
      depth: occ.depth + 1,
      zone: occ.zone,
      hidden: occ.hidden,
    });
  }
  const childMeasures = childSlots.map((child) => measureSlot(child, nodeSize, moreSize, vGap));
  const childrenH = childMeasures.length
    ? childMeasures.reduce((sum, m) => sum + m.blockH, 0) + (childMeasures.length - 1) * vGap
    : 0;
  const blockH = Math.max(nodeSize.h, childrenH);
  return { slot, ownH: nodeSize.h, blockH, childMeasures, childrenH };
}

function measureUpSlot(slot, nodeSize, moreSize, colGap) {
  if (slot.kind === "more") {
    return { slot, ownW: moreSize.w, blockW: moreSize.w, childMeasures: [], childrenW: 0 };
  }
  const occ = slot.occ;
  const childSlots = occ.children.map((child) => ({ kind: "node", occ: child }));
  if (occ.hidden > 0) {
    childSlots.push({
      kind: "more",
      key: `${occ.key}#more`,
      uid: occ.uid,
      parentKey: occ.key,
      depth: occ.depth + 1,
      zone: occ.zone,
      hidden: occ.hidden,
    });
  }
  const childMeasures = childSlots.map((child) => measureUpSlot(child, nodeSize, moreSize, colGap));
  const childrenW = childMeasures.length
    ? childMeasures.reduce((sum, m) => sum + m.blockW, 0) + (childMeasures.length - 1) * colGap
    : 0;
  const blockW = Math.max(nodeSize.w, childrenW);
  return { slot, ownW: nodeSize.w, blockW, childMeasures, childrenW };
}

function placeSide({
  rootKey,
  rootSize,
  nodeSize,
  moreSize,
  hGap,
  vGap,
  side,
  childOccurrences,
  extraMore,
  items,
  links,
  defaultZone = "south",
}) {
  const sign = side === "left" ? -1 : 1;
  const topSlots = childOccurrences.map((occ) => ({ kind: "node", occ }));
  if (extraMore > 0) {
    topSlots.push({
      kind: "more",
      key: `${rootKey}#more`,
      uid: rootKey,
      parentKey: rootKey,
      depth: 1,
      zone: defaultZone,
      hidden: extraMore,
    });
  }
  if (!topSlots.length) return;

  const measures = topSlots.map((slot) => measureSlot(slot, nodeSize, moreSize, vGap));
  const totalH = measures.reduce((sum, m) => sum + m.blockH, 0) + (measures.length - 1) * vGap;

  function emit(measure, blockTop, parentBox, parentKey) {
    const { slot, blockH, childMeasures, childrenH } = measure;
    const depth = slot.kind === "more" ? slot.depth : slot.occ.depth;
    const innerEdge = rootSize.w / 2 + depth * hGap + (depth - 1) * nodeSize.w;

    if (slot.kind === "more") {
      const w = Math.min(moreSize.w, nodeSize.w);
      const h = Math.min(moreSize.h, nodeSize.h);
      const x = sign * (innerEdge + w / 2);
      const y = blockTop + blockH / 2;
      const item = {
        key: slot.key,
        uid: slot.uid,
        parentKey: slot.parentKey,
        hidden: slot.hidden,
        kind: "more",
        zone: slot.zone || defaultZone,
        x,
        y,
        w,
        h,
        depth,
        status: "more",
        side,
      };
      items.push(item);
      links.push({
        fromKey: parentKey,
        toKey: item.key,
        from: { x: parentBox.x + sign * (parentBox.w / 2), y: parentBox.y },
        to: { x: item.x - sign * (item.w / 2), y: item.y },
        side,
      });
      return;
    }

    const occ = slot.occ;
    const w = nodeSize.w;
    const h = nodeSize.h;
    const x = sign * (innerEdge + w / 2);
    const y = blockTop + blockH / 2;
    const item = {
      key: occ.key,
      uid: occ.uid,
      kind: "node",
      zone: occ.zone || defaultZone,
      branch: occ.branch || "children",
      firstKey: occ.firstKey ?? null,
      x,
      y,
      w,
      h,
      depth: occ.depth,
      status: occ.status,
      side,
    };
    items.push(item);
    const fromY = parentKey === rootKey
      ? clamp(item.y, -rootSize.h / 2 + 12, rootSize.h / 2 - 12)
      : parentBox.y;
    links.push({
      fromKey: parentKey,
      toKey: item.key,
      from: { x: parentBox.x + sign * (parentBox.w / 2), y: parentKey === rootKey && occ.branch !== "children" ? fromY : parentBox.y },
      to: { x: item.x - sign * (item.w / 2), y: item.y },
      side,
    });

    if (!childMeasures.length) return;
    let cursor = childrenH < blockH ? y - childrenH / 2 : blockTop;
    for (const childMeasure of childMeasures) {
      emit(childMeasure, cursor, item, occ.key);
      cursor += childMeasure.blockH + vGap;
    }
  }

  const rootBox = { x: 0, y: 0, w: rootSize.w, h: rootSize.h };
  let cursor = -totalH / 2;
  for (const measure of measures) {
    emit(measure, cursor, rootBox, rootKey);
    cursor += measure.blockH + vGap;
  }
}

function placeNorthForest({
  rootKey,
  rootSize,
  nodeSize,
  moreSize,
  vGap,
  baseY,
  levelGap,
  occurrences,
  outItems,
  outLinks,
}) {
  if (!occurrences.length) return;
  const topSlots = occurrences.map((occ) => ({ kind: "node", occ }));
  const measures = topSlots.map((slot) => measureUpSlot(slot, nodeSize, moreSize, COL_GAP));
  const totalW = measures.reduce((sum, m) => sum + m.blockW, 0) + (measures.length - 1) * COL_GAP;

  function emit(measure, blockLeft, yCenter, parentBox, parentKey) {
    const { slot, blockW, childMeasures, childrenW } = measure;
    if (slot.kind === "more") {
      const w = Math.min(moreSize.w, nodeSize.w);
      const h = Math.min(moreSize.h, nodeSize.h);
      const x = blockLeft + blockW / 2;
      const item = {
        key: slot.key,
        uid: slot.uid,
        parentKey: slot.parentKey,
        hidden: slot.hidden,
        kind: "more",
        zone: slot.zone || "north",
        x,
        y: yCenter,
        w,
        h,
        depth: slot.depth,
        status: "more",
        side: "north",
      };
      outItems.push(item);
      outLinks.push({
        fromKey: parentKey,
        toKey: item.key,
        from: { x: clamp(item.x, parentBox.x - parentBox.w / 2 + 16, parentBox.x + parentBox.w / 2 - 16), y: parentBox.y - parentBox.h / 2 },
        to: { x: item.x, y: item.y + item.h / 2 },
        side: "north",
      });
      return;
    }

    const occ = slot.occ;
    const x = blockLeft + blockW / 2;
    const item = {
      key: occ.key,
      uid: occ.uid,
      kind: "node",
      zone: occ.zone || "north",
      branch: occ.branch || "parents",
      firstKey: occ.firstKey ?? null,
      x,
      y: yCenter,
      w: nodeSize.w,
      h: nodeSize.h,
      depth: occ.depth,
      status: occ.status,
      side: "north",
    };
    outItems.push(item);
    const toX = parentKey === rootKey
      ? clamp(item.x * 0.72, item.x - item.w / 2 + 24, item.x + item.w / 2 - 24)
      : item.x;
    const fromX = parentKey === rootKey
      ? clamp(toX, -rootSize.w / 2 + 16, rootSize.w / 2 - 16)
      : clamp(item.x, parentBox.x - parentBox.w / 2 + 16, parentBox.x + parentBox.w / 2 - 16);
    outLinks.push({
      fromKey: parentKey,
      toKey: item.key,
      from: { x: fromX, y: parentBox.y - parentBox.h / 2 },
      to: { x: toX, y: item.y + item.h / 2 },
      side: "north",
    });

    if (!childMeasures.length) return;
    const nextY = yCenter - nodeSize.h - levelGap;
    let cursorX = childrenW < blockW ? x - childrenW / 2 : blockLeft;
    for (const childMeasure of childMeasures) {
      emit(childMeasure, cursorX, nextY, item, occ.key);
      cursorX += childMeasure.blockW + COL_GAP;
    }
  }

  const rootBox = { x: 0, y: 0, w: rootSize.w, h: rootSize.h };
  let cursorX = -totalW / 2;
  for (const measure of measures) {
    emit(measure, cursorX, baseY, rootBox, rootKey);
    cursorX += measure.blockW + COL_GAP;
  }
}

function boxesOverlap(a, b, padX = 0, padY = 0) {
  return Math.abs(a.x - b.x) * 2 < a.w + b.w + padX * 2
    && Math.abs(a.y - b.y) * 2 < a.h + b.h + padY * 2;
}

function rowWidth(count, itemW, gap) {
  return count > 0 ? count * itemW + (count - 1) * gap : 0;
}

function hasExpandedDescendants(branches) {
  return Array.isArray(branches) && branches.some((occ) => (occ?.children?.length ?? 0) > 0 || (occ?.hidden ?? 0) > 0);
}

export function layoutTree(tree, options = {}) {
  const direction = options.direction === "left" || options.direction === "balanced" ? options.direction : "right";
  const nodeSize = {
    w: positiveInt(options.node?.w, DEFAULT_NODE.w, 20),
    h: positiveInt(options.node?.h, DEFAULT_NODE.h, 16),
  };
  const rootSize = {
    w: positiveInt(options.root?.w, DEFAULT_ROOT.w, 40),
    h: positiveInt(options.root?.h, DEFAULT_ROOT.h, 24),
  };
  const hGap = positiveInt(options.hGap, 56, 8);
  const vGap = positiveInt(options.vGap, 10, 2);
  const moreSize = {
    w: Math.min(MORE_SIZE.w, nodeSize.w),
    h: Math.min(MORE_SIZE.h, nodeSize.h),
  };

  const center = { x: 0, y: 0, w: rootSize.w, h: rootSize.h };
  const items = [];
  const links = [];
  const rootOcc = tree?.root;
  const rootKey = rootOcc?.key ?? "";
  const rootChildren = Array.isArray(rootOcc?.children) ? rootOcc.children : [];
  const rootHidden = positiveInt(rootOcc?.hidden, 0, 0);

  if (direction === "balanced") {
    const split = Math.ceil(rootChildren.length / 2);
    const rightChildren = rootChildren.slice(0, split);
    const leftChildren = rootChildren.slice(split);
    const rightMore = leftChildren.length === 0 ? rootHidden : 0;
    const leftMore = leftChildren.length > 0 ? rootHidden : 0;
    placeSide({
      rootKey,
      rootSize,
      nodeSize,
      moreSize,
      hGap,
      vGap,
      side: "right",
      childOccurrences: rightChildren,
      extraMore: rightMore,
      items,
      links,
    });
    placeSide({
      rootKey,
      rootSize,
      nodeSize,
      moreSize,
      hGap,
      vGap,
      side: "left",
      childOccurrences: leftChildren,
      extraMore: leftMore,
      items,
      links,
    });
  } else {
    placeSide({
      rootKey,
      rootSize,
      nodeSize,
      moreSize,
      hGap,
      vGap,
      side: direction,
      childOccurrences: rootChildren,
      extraMore: rootHidden,
      items,
      links,
    });
  }

  const peerBranches = Array.isArray(tree?.peerBranches) ? tree.peerBranches : null;
  const legacyPeers = Array.isArray(tree?.peers) ? tree.peers : [];
  const peerCount = peerBranches ? peerBranches.length : legacyPeers.length;
  let peersOmitted = 0;

  if (peerCount > 0) {
    if (direction === "balanced") {
      const peerGap = Math.max(36, vGap * 3);
      if (peerCount <= BALANCED_PEER_CAP) {
        const candItems = [];
        const candLinks = [];
        if (peerBranches) {
          const baseY = -(rootSize.h / 2 + peerGap + nodeSize.h / 2);
          placeNorthForest({
            rootKey,
            rootSize,
            nodeSize,
            moreSize,
            vGap,
            baseY,
            levelGap: Math.max(36, vGap * 3),
            occurrences: peerBranches,
            outItems: candItems,
            outLinks: candLinks,
          });
        } else {
          const width = rowWidth(legacyPeers.length, nodeSize.w, COL_GAP);
          const y = -(rootSize.h / 2 + peerGap + nodeSize.h / 2);
          legacyPeers.forEach((peer, index) => {
            const item = {
              key: `peer:${peer.uid}`,
              uid: peer.uid,
              kind: "node",
              zone: peerZone(peer),
              branch: peerBranch(peer),
              firstKey: null,
              x: -width / 2 + index * (nodeSize.w + COL_GAP) + nodeSize.w / 2,
              y,
              w: nodeSize.w,
              h: nodeSize.h,
              depth: 1,
              status: "leaf",
              side: "north",
            };
            candItems.push(item);
            candLinks.push({
              fromKey: rootKey,
              toKey: item.key,
              from: { x: clamp(item.x, -rootSize.w / 2 + 16, rootSize.w / 2 - 16), y: -rootSize.h / 2 },
              to: { x: item.x, y: item.y + item.h / 2 },
              side: "north",
            });
          });
        }
        const existing = [center, ...items];
        const collides = candItems.some((cand) => (
          existing.some((box) => boxesOverlap(cand, box, COL_GAP / 2, vGap))
        ));
        if (!collides) {
          items.push(...candItems);
          links.push(...candLinks);
        } else {
          peersOmitted = peerCount;
        }
      } else {
        peersOmitted = peerCount;
      }
    } else {
      const peerSide = direction === "right" ? "left" : "right";
      if (peerBranches) {
        placeSide({
          rootKey,
          rootSize,
          nodeSize,
          moreSize,
          hGap,
          vGap,
          side: peerSide,
          childOccurrences: peerBranches,
          extraMore: 0,
          items,
          links,
          defaultZone: "west",
        });
      } else {
        const sign = peerSide === "left" ? -1 : 1;
        const peerX = sign * (rootSize.w / 2 + hGap + nodeSize.w / 2);
        const totalH = legacyPeers.length * nodeSize.h + (legacyPeers.length - 1) * vGap;
        legacyPeers.forEach((peer, index) => {
          const y = -totalH / 2 + nodeSize.h / 2 + index * (nodeSize.h + vGap);
          const item = {
            key: `peer:${peer.uid}`,
            uid: peer.uid,
            kind: "node",
            zone: peerZone(peer),
            branch: peerBranch(peer),
            firstKey: null,
            x: peerX,
            y,
            w: nodeSize.w,
            h: nodeSize.h,
            depth: 1,
            status: "leaf",
            side: peerSide,
          };
          items.push(item);
          links.push({
            fromKey: rootKey,
            toKey: item.key,
            from: {
              x: sign * (rootSize.w / 2),
              y: clamp(item.y, -rootSize.h / 2 + 12, rootSize.h / 2 - 12),
            },
            to: {
              x: item.x - sign * (item.w / 2),
              y: item.y,
            },
            side: peerSide,
          });
        });
      }
    }
  }

  const parentBranches = Array.isArray(tree?.parentBranches) ? tree.parentBranches : null;
  const legacyParents = Array.isArray(tree?.parents) ? tree.parents : [];
  const parentCount = parentBranches ? parentBranches.length : legacyParents.length;
  if (parentCount > 0) {
    const parentGap = Math.max(40, vGap * 3.5);
    if (parentBranches && hasExpandedDescendants(parentBranches)) {
      const topSlots = parentBranches.map((occ) => ({ kind: "node", occ }));
      const measures = topSlots.map((slot) => measureUpSlot(slot, nodeSize, moreSize, COL_GAP));
      const totalW = measures.reduce((sum, m) => sum + m.blockW, 0) + (measures.length - 1) * COL_GAP;
      const halfSpan = totalW / 2;
      let bandMinY = -rootSize.h / 2;
      for (const existing of items) {
        if (Math.abs(existing.x) - existing.w / 2 <= halfSpan + COL_GAP) {
          bandMinY = Math.min(bandMinY, existing.y - existing.h / 2);
        }
      }
      placeNorthForest({
        rootKey,
        rootSize,
        nodeSize,
        moreSize,
        vGap,
        baseY: bandMinY - parentGap - nodeSize.h / 2,
        levelGap: Math.max(36, vGap * 3),
        occurrences: parentBranches,
        outItems: items,
        outLinks: links,
      });
    } else {
      const list = parentBranches ?? legacyParents;
      const usedCols = Math.min(PARENT_COLUMNS, list.length);
      const maxHalfW = rowWidth(usedCols, nodeSize.w, COL_GAP) / 2;
      let bandMinY = -rootSize.h / 2;
      for (const existing of items) {
        if (Math.abs(existing.x) - existing.w / 2 <= maxHalfW + COL_GAP) {
          bandMinY = Math.min(bandMinY, existing.y - existing.h / 2);
        }
      }
      const rowStep = nodeSize.h + Math.max(12, vGap);
      const totalRows = Math.ceil(list.length / PARENT_COLUMNS);
      list.forEach((entry, index) => {
        const isOcc = Boolean(parentBranches);
        const uid = entry.uid;
        const row = Math.floor(index / PARENT_COLUMNS);
        const col = index % PARENT_COLUMNS;
        const inRow = row === totalRows - 1 ? list.length - row * PARENT_COLUMNS : PARENT_COLUMNS;
        const width = rowWidth(inRow, nodeSize.w, COL_GAP);
        const x = -width / 2 + col * (nodeSize.w + COL_GAP) + nodeSize.w / 2;
        const y = bandMinY - parentGap - nodeSize.h / 2 - row * rowStep;
        const item = {
          key: isOcc ? entry.key : `parent:${uid}`,
          uid,
          kind: "node",
          zone: "north",
          branch: "parents",
          firstKey: isOcc ? (entry.firstKey ?? null) : null,
          x,
          y,
          w: nodeSize.w,
          h: nodeSize.h,
          depth: 1,
          status: isOcc ? entry.status : "leaf",
          side: "north",
        };
        items.push(item);
        const toX = clamp(item.x * 0.72, item.x - item.w / 2 + 24, item.x + item.w / 2 - 24);
        links.push({
          fromKey: rootKey,
          toKey: item.key,
          from: { x: clamp(toX, -rootSize.w / 2 + 16, rootSize.w / 2 - 16), y: -rootSize.h / 2 },
          to: { x: toX, y: item.y + item.h / 2 },
          side: "north",
        });
      });
    }
  }

  let minX = -center.w / 2;
  let maxX = center.w / 2;
  let minY = -center.h / 2;
  let maxY = center.h / 2;
  for (const item of items) {
    minX = Math.min(minX, item.x - item.w / 2);
    maxX = Math.max(maxX, item.x + item.w / 2);
    minY = Math.min(minY, item.y - item.h / 2);
    maxY = Math.max(maxY, item.y + item.h / 2);
  }

  return {
    center,
    items,
    links,
    bounds: { minX, minY, maxX, maxY },
    peersOmitted,
  };
}

export function toggleFold(state, occurrence, generations = 2) {
  const next = cloneState(state);
  if (!occurrence || typeof occurrence.key !== "string" || !occurrence.key) return next;
  const depth = Number(occurrence.depth);
  if (!Number.isFinite(depth) || depth <= 0) return next;
  if (occurrence.status === "repeat" || occurrence.status === "leaf") return next;

  const isChildBranch = !occurrence.branch || occurrence.branch === "children";
  const genLimit = positiveInt(generations, 2, 1);
  const key = occurrence.key;
  const defaultOpen = isChildBranch && depth < genLimit;
  const isOpen = occurrence.status === "open"
    ? true
    : occurrence.status === "folded"
      ? false
      : (defaultOpen ? !next.folded.has(key) : next.opened.has(key));

  if (isOpen) {
    next.opened.delete(key);
    if (defaultOpen) next.folded.add(key);
    else next.folded.delete(key);
  } else {
    next.folded.delete(key);
    if (!defaultOpen) next.opened.add(key);
    else next.opened.delete(key);
  }
  return next;
}

function collectOccurrencesFromList(roots) {
  const out = [];
  const stack = [...(Array.isArray(roots) ? roots : [])].reverse();
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur) continue;
    out.push(cur);
    const kids = Array.isArray(cur.children) ? cur.children : [];
    for (let i = kids.length - 1; i >= 0; i -= 1) {
      if (kids[i]) stack.push(kids[i]);
    }
  }
  return out;
}

export function allOccurrences(tree) {
  if (!tree) return [];
  const roots = [
    ...(tree.root ? [tree.root] : []),
    ...(Array.isArray(tree.parentBranches) ? tree.parentBranches : []),
    ...(Array.isArray(tree.peerBranches) ? tree.peerBranches : []),
  ];
  return collectOccurrencesFromList(roots);
}

export function findOccurrence(tree, key) {
  if (!tree || !key) return null;
  for (const occ of allOccurrences(tree)) {
    if (occ.key === key) return occ;
  }
  return null;
}

export function expandGeneration(tree, state) {
  const next = cloneState(state);
  const all = allOccurrences(tree);
  const folded = all.filter((occ) => occ.depth > 0 && occ.status === "folded");
  if (!folded.length) return next;
  const minDepth = Math.min(...folded.map((occ) => occ.depth));
  for (const occ of folded) {
    if (occ.depth !== minDepth) continue;
    const wasInFolded = next.folded.delete(occ.key);
    if (!wasInFolded) next.opened.add(occ.key);
  }
  return next;
}

export function collapseGeneration(tree, state) {
  const next = cloneState(state);
  const all = allOccurrences(tree);
  const open = all.filter((occ) => occ.depth > 0 && occ.status === "open");
  if (!open.length) return next;
  const maxDepth = Math.max(...open.map((occ) => occ.depth));
  for (const occ of open) {
    if (occ.depth !== maxDepth) continue;
    const wasInOpened = next.opened.delete(occ.key);
    if (!wasInOpened) next.folded.add(occ.key);
  }
  return next;
}

function outlineItemFromOccurrence(occ) {
  const node = occ?.node;
  const uid = occ?.uid ?? node?.uid ?? "";
  return {
    uid,
    title: typeof node?.title === "string" && node.title ? node.title : uid,
    kind: node?.kind === "block" ? "block" : "page",
    label: typeof node?.label === "string" ? node.label : "",
    status: occ?.status ?? "leaf",
    children: Array.isArray(occ?.children) ? occ.children.map(outlineItemFromOccurrence) : [],
  };
}

function outlineItemFromParent(parent) {
  const uid = typeof parent?.uid === "string" ? parent.uid : "";
  return {
    uid,
    title: typeof parent?.title === "string" && parent.title ? parent.title : uid,
    kind: parent?.kind === "block" ? "block" : "page",
    label: typeof parent?.label === "string" ? parent.label : "",
    status: "leaf",
    children: [],
  };
}

export function treeOutline(tree) {
  if (!tree?.root) return null;
  const parents = Array.isArray(tree.parentBranches) && hasExpandedDescendants(tree.parentBranches)
    ? tree.parentBranches.map(outlineItemFromOccurrence)
    : (Array.isArray(tree.parents) ? tree.parents.map(outlineItemFromParent) : []);
  return {
    root: outlineItemFromOccurrence(tree.root),
    parents,
  };
}

// ---- cross-links ----

const ROLE_TO_SIDE = Object.freeze({
  parent: "north",
  child: "south",
  friend: "west",
  challenger: "east",
  previous: "seq",
  next: "seq",
});

function classifyRelationSide(rel, parsedSettings) {
  if (typeof rel?.side === "string" && rel.side) return rel.side;
  if (rel?.kind === "link") {
    return parsedSettings.links === false ? null : "link";
  }
  const attr = typeof rel?.attribute === "string" ? rel.attribute.trim() : "";
  if (!attr) return "south";
  const lower = attr.toLowerCase();
  if (parsedSettings.hidden.some((name) => name.toLowerCase() === lower)) return null;
  if (parsedSettings.notRelations?.has?.(lower)) return null;
  for (const role of ROLES) {
    const list = parsedSettings.lists?.[role] ?? [];
    if (list.some((name) => name.toLowerCase() === lower)) {
      return ROLE_TO_SIDE[role] ?? "south";
    }
  }
  return "south";
}

function pairKey(a, b) {
  return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function crossCurve(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy) || 1;
  const bow = Math.min(44, Math.max(14, dist * 0.14));
  const nx = -dy / dist;
  const ny = dx / dist;
  const cx = Math.round(((from.x + to.x) / 2 + nx * bow) * 10) / 10;
  const cy = Math.round(((from.y + to.y) / 2 + ny * bow) * 10) / 10;
  return `M${from.x},${from.y} Q${cx},${cy} ${to.x},${to.y}`;
}

export function mindMapCrossLinks({
  placed,
  rootUid = "",
  relations = [],
  settings = null,
  cap = CROSS_LINK_CAP,
} = {}) {
  const limit = positiveInt(cap, CROSS_LINK_CAP, 1);
  if (!placed || !Array.isArray(relations) || !relations.length) {
    return { edges: [], total: 0, cap: limit, truncated: false };
  }

  const parsedSettings = modelSettings(settings ?? {});
  const boxByUid = new Map();
  const keyToUid = new Map();
  if (rootUid && placed.center) {
    boxByUid.set(rootUid, placed.center);
    keyToUid.set(rootUid, rootUid);
  }
  for (const item of placed.items ?? []) {
    if (item.kind !== "node" || !item.uid) continue;
    keyToUid.set(item.key, item.uid);
    if (!boxByUid.has(item.uid)) boxByUid.set(item.uid, item);
  }

  const treePairs = new Set();
  for (const link of placed.links ?? []) {
    const u = keyToUid.get(link.fromKey);
    const v = keyToUid.get(link.toKey);
    if (u && v && u !== v) treePairs.add(pairKey(u, v));
  }

  const byPair = new Map();
  const order = [];
  for (const rel of relations) {
    const source = rel?.source;
    const target = rel?.target;
    if (typeof source !== "string" || typeof target !== "string" || !source || !target || source === target) continue;
    if (!boxByUid.has(source) || !boxByUid.has(target)) continue;
    const pk = pairKey(source, target);
    if (treePairs.has(pk)) continue;
    const side = classifyRelationSide(rel, parsedSettings);
    if (!side) continue;
    const kind = rel.kind === "link" ? "link" : "typed";
    const existing = byPair.get(pk);
    if (existing) {
      if (existing.kind === "link" && kind === "typed") {
        existing.kind = kind;
        existing.side = side;
        existing.attribute = rel.attribute ?? null;
      }
      continue;
    }
    const fromBox = boxByUid.get(source);
    const toBox = boxByUid.get(target);
    const entry = {
      source,
      target,
      kind,
      side,
      attribute: rel.attribute ?? null,
      d: crossCurve(fromBox, toBox),
    };
    byPair.set(pk, entry);
    order.push(entry);
  }

  const total = order.length;
  return {
    edges: order.slice(0, limit),
    total,
    cap: limit,
    truncated: total > limit,
  };
}

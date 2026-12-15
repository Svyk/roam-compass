// Pure derivation of Roam's new attribute model from plain block trees.
// No roamAlphaAPI calls, no DOM.

import { parseAttribute, removeToken, scanRefs, tailShape } from "./text.js";

const ALWAYS_PROXY = "roam/meta";

function byOrder(a, b) {
  return (a?.order ?? 0) - (b?.order ?? 0) || (a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);
}

function asProxySet(proxyNames) {
  if (!proxyNames) return null;
  if (proxyNames instanceof Set) return proxyNames;
  return new Set(proxyNames);
}

export function isProxyAttribute(name, proxyNames = null) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  if (!trimmed) return false;
  if (trimmed === ALWAYS_PROXY) return true;
  const set = asProxySet(proxyNames);
  return Boolean(set?.has(trimmed));
}

export function stripClassTags(input) {
  let text = String(input ?? "");
  const tags = scanRefs(text, { nested: false })
    .filter((token) => token.classTag)
    .sort((a, b) => b.start - a.start);
  for (const tag of tags) {
    text = removeToken(text, tag);
  }
  return text.trim();
}

function textRefShape(ref, depth = 2) {
  if (!ref || typeof ref !== "object" || typeof ref.uid !== "string" || !ref.uid) return null;
  if (typeof ref.string !== "string") return { uid: ref.uid };
  const out = { uid: ref.uid, string: ref.string };
  if (depth > 1 && Array.isArray(ref.refs) && ref.refs.length) {
    const nested = ref.refs.map((item) => textRefShape(item, depth - 1)).filter(Boolean);
    if (nested.length) out.refs = nested;
  }
  return out;
}

function withTimes(out, node) {
  if (Number.isFinite(node?.editTime)) out.editTime = node.editTime;
  if (Number.isFinite(node?.createTime)) out.createTime = node.createTime;
  return out;
}

function cleanNodeEntity(node) {
  if (!node || typeof node !== "object" || typeof node.uid !== "string" || !node.uid) return null;
  if (typeof node.title === "string") return withTimes({ uid: node.uid, title: node.title }, node);
  if (typeof node.string === "string") {
    const out = { uid: node.uid, string: node.string };
    if (Array.isArray(node.refs) && node.refs.length) {
      const refs = node.refs.map((item) => textRefShape(item, 2)).filter(Boolean);
      if (refs.length) out.refs = refs;
    }
    return withTimes(out, node);
  }
  return { uid: node.uid };
}

function sourceChildShape(child) {
  if (!child || typeof child !== "object" || typeof child.uid !== "string" || !child.uid) return null;
  if (typeof child.string !== "string") return null;
  const out = { uid: child.uid, string: child.string };
  if (Number.isFinite(child.order)) out.order = child.order;
  if (Array.isArray(child.refs) && child.refs.length) {
    const refs = child.refs.map((item) => textRefShape(item, 2)).filter(Boolean);
    if (refs.length) out.refs = refs;
  }
  return out;
}

export function sourceShape(block, parentUid = null) {
  if (!block || typeof block.uid !== "string" || !block.uid || typeof block.string !== "string") return null;
  const resolvedParent = typeof parentUid === "string"
    ? parentUid
    : (typeof block.parentUid === "string"
      ? block.parentUid
      : (typeof block.parent?.uid === "string" ? block.parent.uid : null));
  const out = {
    uid: block.uid,
    string: block.string,
    order: Number.isFinite(block.order) ? block.order : null,
    parentUid: resolvedParent,
    children: (block.children ?? [])
      .map(sourceChildShape)
      .filter(Boolean)
      .sort(byOrder),
  };
  if (Array.isArray(block.refs) && block.refs.length) {
    const refs = block.refs.map((item) => textRefShape(item, 2)).filter(Boolean);
    if (refs.length) out.refs = refs;
  }
  return out;
}

function resolveRefToken(token, refs) {
  if (!token || !Array.isArray(refs) || !refs.length) return null;
  if (token.type === "block") {
    return refs.find((ref) => ref?.uid === token.uid) ?? null;
  }
  if (token.type === "page") {
    return refs.find((ref) => typeof ref?.title === "string" && ref.title === token.title) ?? null;
  }
  return null;
}

// If a block's string is exactly one non-class-tag reference and nothing else,
// returns the referenced entity; otherwise null.
export function singleRefTarget(block) {
  if (!block || typeof block.string !== "string") return null;
  if (parseAttribute(block.string)) return null;
  const shape = tailShape(block.string);
  if (shape.kind !== "refs" || shape.values.length !== 1) return null;
  const target = resolveRefToken(shape.values[0], block.refs);
  return target ? cleanNodeEntity(target) : null;
}

// Walk up from an attribute block's direct parent to find the entity it describes
// and every block walked through along the way (:harc/e-source).
export function resolveEntity(parent, { proxyNames = null } = {}) {
  const proxies = asProxySet(proxyNames);
  const entitySources = [];
  const seen = new Set();
  let cursor = parent;

  while (cursor && typeof cursor === "object" && typeof cursor.uid === "string" && cursor.uid) {
    if (seen.has(cursor.uid)) return null;
    seen.add(cursor.uid);

    if (typeof cursor.title === "string") {
      entitySources.push(cursor.uid);
      return { entity: cleanNodeEntity(cursor), entitySources, isHarcEntity: false };
    }

    if (typeof cursor.string === "string") {
      const parsed = parseAttribute(cursor.string);
      if (parsed && isProxyAttribute(parsed.name, proxies)) {
        entitySources.push(cursor.uid);
        cursor = cursor.parent ?? null;
        continue;
      }
      if (parsed) {
        entitySources.push(cursor.uid);
        return { entity: { uid: `h-${cursor.uid}` }, entitySources, isHarcEntity: true };
      }
      entitySources.push(cursor.uid);
      const proxied = singleRefTarget(cursor);
      return {
        entity: proxied ?? cleanNodeEntity(cursor),
        entitySources,
        isHarcEntity: false,
      };
    }

    entitySources.push(cursor.uid);
    return { entity: { uid: cursor.uid }, entitySources, isHarcEntity: false };
  }

  return null;
}

function extractValues(block, harcUid) {
  const parsed = parseAttribute(block.string);
  const shape = tailShape(parsed.tail);
  const values = [];
  const seenValues = new Set();
  const valueSourceUids = [];
  const seenSources = new Set();

  const addValue = (entity, srcUid) => {
    if (!entity?.uid) return;
    if (!seenValues.has(entity.uid)) {
      seenValues.add(entity.uid);
      values.push(entity);
    }
    if (srcUid && !seenSources.has(srcUid)) {
      seenSources.add(srcUid);
      valueSourceUids.push(srcUid);
    }
  };

  if (shape.kind === "refs") {
    for (const token of shape.values) {
      const target = resolveRefToken(token, block.refs);
      if (target) addValue(cleanNodeEntity(target), block.uid);
    }
  } else if (shape.kind === "text") {
    const text = stripClassTags(parsed.tail);
    if (text) addValue({ uid: `v-${harcUid}`, text }, block.uid);
  } else {
    const sorted = [...(block.children ?? [])]
      .filter((child) => child && typeof child.uid === "string" && typeof child.string === "string")
      .sort(byOrder);
    for (const child of sorted) {
      if (parseAttribute(child.string)) continue;
      const childShape = tailShape(child.string);
      if (childShape.kind === "refs") {
        for (const token of childShape.values) {
          const target = resolveRefToken(token, child.refs);
          if (target) addValue(cleanNodeEntity(target), child.uid);
        }
      } else {
        addValue(cleanNodeEntity(child), child.uid);
      }
    }
  }

  return { values, valueSourceUids };
}

function valueDisplayText(value) {
  if (value?.text != null) return String(value.text);
  if (typeof value?.title === "string") return value.title;
  if (typeof value?.string === "string") return value.string;
  return "";
}

function extractLabels(block, proxies, seen = new Set()) {
  const labels = [];
  const sorted = [...(block.children ?? [])]
    .filter((child) => child && typeof child.uid === "string" && typeof child.string === "string")
    .sort(byOrder);
  for (const child of sorted) {
    if (seen.has(child.uid)) continue;
    const parsed = parseAttribute(child.string);
    if (!parsed) continue;
    seen.add(child.uid);
    if (isProxyAttribute(parsed.name, proxies)) {
      labels.push(...extractLabels(child, proxies, seen));
      continue;
    }
    const nestedUid = `h-${child.uid}`;
    const { values } = extractValues(child, nestedUid);
    const text = values.map(valueDisplayText).filter(Boolean).join(", ");
    labels.push({ attribute: parsed.name, text });
  }
  return labels;
}

export function deriveBlockAssertion(block, { proxyNames = null } = {}) {
  if (!block || typeof block.uid !== "string" || !block.uid || typeof block.string !== "string") return null;
  const parsed = parseAttribute(block.string);
  if (!parsed) return null;
  const proxies = asProxySet(proxyNames);
  if (isProxyAttribute(parsed.name, proxies)) return null;
  const resolved = resolveEntity(block.parent, { proxyNames: proxies });
  if (!resolved?.entity) return null;
  const uid = `h-${block.uid}`;
  const { values, valueSourceUids } = extractValues(block, uid);
  const labels = extractLabels(block, proxies);
  return {
    uid,
    attribute: parsed.name,
    entity: resolved.entity,
    entitySources: resolved.entitySources,
    source: sourceShape(block),
    values,
    valueSourceUids,
    labels,
    isHarcEntity: resolved.isHarcEntity,
  };
}

// Assertions directly attached to `root` (including through nested pass-through attributes).
// When `root` is a single-reference block, its assertions describe the referenced entity.
export function deriveEntityAssertions(root, { proxyNames = null } = {}) {
  if (!root || typeof root !== "object" || typeof root.uid !== "string" || !root.uid) return [];
  const proxies = asProxySet(proxyNames);
  const out = [];
  const seen = new Set();

  const walk = (parentNode) => {
    const sorted = [...(parentNode.children ?? [])]
      .filter((child) => child && typeof child.uid === "string" && typeof child.string === "string")
      .sort(byOrder);
    for (const child of sorted) {
      if (seen.has(child.uid)) continue;
      const parsed = parseAttribute(child.string);
      if (!parsed) continue;
      seen.add(child.uid);
      const linked = { ...child, parent: parentNode };
      if (isProxyAttribute(parsed.name, proxies)) {
        walk(linked);
        continue;
      }
      const assertion = deriveBlockAssertion(linked, { proxyNames: proxies });
      if (assertion) out.push(assertion);
    }
  };

  walk(root);
  return out;
}

// Every assertion anywhere inside a page or block tree, including nested blocks and relationship labels.
export function deriveAssertions(root, { proxyNames = null } = {}) {
  if (!root || typeof root !== "object" || typeof root.uid !== "string" || !root.uid) return [];
  const proxies = asProxySet(proxyNames);
  const out = [];
  const seen = new Set();

  const walk = (parentNode) => {
    const sorted = [...(parentNode.children ?? [])]
      .filter((child) => child && typeof child.uid === "string" && typeof child.string === "string")
      .sort(byOrder);
    for (const child of sorted) {
      if (seen.has(child.uid)) continue;
      seen.add(child.uid);
      const linked = { ...child, parent: parentNode };
      const assertion = deriveBlockAssertion(linked, { proxyNames: proxies });
      if (assertion) out.push(assertion);
      walk(linked);
    }
  };

  walk(root);
  return out;
}

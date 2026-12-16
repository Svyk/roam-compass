// Pure write planning for Facets drag-to-set and Undo.
// No roamAlphaAPI calls, no DOM.

import { stripClassTags } from "./attrs.js";
import { linkableTitle } from "./batch7.js";
import { isReadOnlyAttribute } from "./neighborhood.js";
import { parseAttribute, removeToken, scanRefs, tailShape } from "./text.js";

const FORBIDDEN_WRITE = [":harc", ":entity/attrs", ":attr/proxy"];

export const MIXED_SENTENCE_MESSAGE = "This value is written inside a sentence. Edit it in Roam.";

export const FACET_WRITE_REASONS = Object.freeze({
  "mixed-sentence": MIXED_SENTENCE_MESSAGE,
  "read-only": "That attribute is read-only and cannot be edited here.",
  attribute: "Invalid attribute name.",
  value: "That value cannot be written as an attribute value.",
  missing: "Could not find that page or block.",
  changed: "That block changed in Roam. Compass reloaded it; try again.",
  have: "Already in that category.",
  forbidden: "Refused a write that touched derived attribute data.",
  locked: "Another Roam tab is writing this block.",
  unverified: "The block was saved, but the value did not read back as expected. Check it in Roam.",
  failed: "The write failed. Compass reloaded.",
});

export function facetWriteMessage(reason) {
  return FACET_WRITE_REASONS[reason] ?? FACET_WRITE_REASONS.failed;
}

function refused(reason, extra = {}) {
  return { ok: false, ops: [], guards: [], reason, message: facetWriteMessage(reason), ...extra };
}

function hasForbidden(text) {
  const s = String(text ?? "");
  return FORBIDDEN_WRITE.some((token) => s.includes(token));
}

function safePlan(plan) {
  for (const op of plan.ops ?? []) {
    if (op?.string != null && hasForbidden(op.string)) return refused("forbidden");
  }
  return plan;
}

// True when `text` contains at least one non-class-tag ref mixed with non-whitespace prose.
export function isMixedSentence(text) {
  const raw = String(text ?? "");
  const allTokens = scanRefs(raw, { nested: false });
  const valueTokens = allTokens.filter((token) => !token.classTag);
  if (!valueTokens.length) return false;
  let leftover = raw;
  for (const token of [...allTokens].sort((a, b) => b.start - a.start)) {
    leftover = leftover.slice(0, token.start) + " " + leftover.slice(token.end);
  }
  return leftover.trim() !== "";
}

export function isWritableFacetPreset(preset) {
  if (!preset || preset.source !== "attribute") return false;
  const attr = typeof preset.attribute === "string" ? preset.attribute.trim() : "";
  if (!attr || attr.includes("::") || /[[\]\r\n]/.test(attr)) return false;
  return !isReadOnlyAttribute(attr);
}

function formatAttributeLine(prefix, tail) {
  const cleanTail = String(tail ?? "").trim();
  return cleanTail ? `${prefix} ${cleanTail}` : prefix;
}

function extractClassTagSuffix(text) {
  const raw = String(text ?? "");
  const tags = scanRefs(raw, { nested: false })
    .filter((token) => token.classTag)
    .map((token) => token.raw);
  return tags.join(" ");
}

function replaceTextKeepingClassTags(rawText, nextValue) {
  const tagSuffix = extractClassTagSuffix(rawText);
  return tagSuffix ? `${nextValue} ${tagSuffix}` : nextValue;
}

function blockHasAnyValue(block, valueSet) {
  if (!block || typeof block.string !== "string" || !valueSet.size) return false;
  const parsed = parseAttribute(block.string);
  if (!parsed) return false;
  if (isMixedSentence(parsed.tail)) {
    const tokens = scanRefs(parsed.tail, { nested: false }).filter((t) => !t.classTag);
    if (tokens.some((t) => t.type === "page" && valueSet.has(t.title))) return true;
    for (const val of valueSet) {
      if (parsed.tail.includes(val)) return true;
    }
    return false;
  }
  const shape = tailShape(parsed.tail);
  if (shape.kind === "refs") {
    return shape.values.some((t) => t.type === "page" && valueSet.has(t.title));
  }
  if (shape.kind === "text") {
    return valueSet.has(stripClassTags(parsed.tail));
  }
  for (const child of block.children ?? []) {
    if (typeof child?.string !== "string" || parseAttribute(child.string)) continue;
    if (isMixedSentence(child.string)) {
      const tokens = scanRefs(child.string, { nested: false }).filter((t) => !t.classTag);
      if (tokens.some((t) => t.type === "page" && valueSet.has(t.title))) return true;
      for (const val of valueSet) {
        if (child.string.includes(val)) return true;
      }
      continue;
    }
    const cShape = tailShape(child.string);
    if (cShape.kind === "refs") {
      if (cShape.values.some((t) => t.type === "page" && valueSet.has(t.title))) return true;
    } else if (valueSet.has(stripClassTags(child.string))) {
      return true;
    }
  }
  return false;
}

export function selectExistingBlock(blocks, oldValues = []) {
  const list = Array.isArray(blocks) ? blocks.filter((b) => b && typeof b.uid === "string" && typeof b.string === "string") : [];
  if (!list.length) return null;
  const oldSet = new Set(
    (Array.isArray(oldValues) ? oldValues : [])
      .map((v) => String(v ?? "").trim())
      .filter(Boolean),
  );
  if (oldSet.size > 0) {
    const withOld = list.find((block) => blockHasAnyValue(block, oldSet));
    if (withOld) return withOld;
  }
  const nonText = list.find((block) => {
    const parsed = parseAttribute(block.string);
    if (!parsed) return false;
    if (isMixedSentence(parsed.tail)) return false;
    return tailShape(parsed.tail).kind !== "text";
  });
  return nonText ?? list[0];
}

function formatValue(value, asRef) {
  if (asRef) {
    if (!linkableTitle(value)) return null;
    return `[[${value}]]`;
  }
  return value;
}

function childHasValue(child, value) {
  if (!child || typeof child.string !== "string") return false;
  if (isMixedSentence(child.string)) return false;
  const cShape = tailShape(child.string);
  if (cShape.kind === "refs") {
    return cShape.values.some((t) => t.type === "page" && t.title === value);
  }
  return stripClassTags(child.string) === value;
}

export function planFacetSet({
  entityUid,
  attribute,
  existing,
  blocks,
  metaBlockUid = null,
  oldValues = [],
  newValue,
  preferRef = false,
} = {}) {
  const ownerUid = typeof entityUid === "string" ? entityUid.trim() : "";
  if (!ownerUid) return refused("missing");

  const attrName = typeof attribute === "string" ? attribute.trim() : "";
  if (!attrName || attrName.includes("::") || /[[\]\r\n]/.test(attrName)) return refused("attribute");
  if (isReadOnlyAttribute(attrName)) return refused("read-only");

  const cleanNew = typeof newValue === "string" ? newValue.trim() : "";
  if (!cleanNew || /[\r\n]/.test(cleanNew)) return refused("value");

  const oldSet = new Set(
    (Array.isArray(oldValues) ? oldValues : [])
      .map((v) => String(v ?? "").trim())
      .filter(Boolean),
  );

  const blockList = Array.isArray(blocks) ? blocks : (existing ? [existing] : []);
  const target = existing !== undefined ? existing : selectExistingBlock(blockList, [...oldSet]);

  // Row 1: No existing block for this attribute on the entity.
  if (target == null) {
    const formatted = formatValue(cleanNew, Boolean(preferRef));
    if (!formatted) return refused("value");
    const string = `${attrName}:: ${formatted}`;
    const parentUid = typeof metaBlockUid === "string" && metaBlockUid ? metaBlockUid : ownerUid;
    return safePlan({
      ok: true,
      mode: "create",
      existed: false,
      initialBlockCount: blockList.length,
      ops: [{ op: "create", parentUid, order: "last", string }],
      guards: [],
      before: null,
      after: string,
      expectedString: string,
      expectedValue: cleanNew,
      attribute: attrName,
      entityUid: ownerUid,
    });
  }

  if (typeof target.uid !== "string" || !target.uid || typeof target.string !== "string") {
    return refused("changed");
  }
  const parsed = parseAttribute(target.string);
  if (!parsed || parsed.name.toLowerCase() !== attrName.toLowerCase()) return refused("changed");
  if (isReadOnlyAttribute(parsed.name)) return refused("read-only");

  // Mixed text + reference tail is never touched.
  if (isMixedSentence(parsed.tail)) return refused("mixed-sentence");

  const shape = tailShape(parsed.tail);

  // Row 2: Tail is only references.
  if (shape.kind === "refs") {
    const formatted = formatValue(cleanNew, true);
    if (!formatted) return refused("value");
    const oldToken = shape.values.find((t) => t.type === "page" && oldSet.has(t.title));
    if (oldToken) {
      if (oldToken.title === cleanNew) return refused("have");
      const alreadyHasNew = shape.values.some((t) => t !== oldToken && t.type === "page" && t.title === cleanNew);
      const nextTail = alreadyHasNew
        ? removeToken(parsed.tail, oldToken)
        : `${parsed.tail.slice(0, oldToken.start)}${formatted}${parsed.tail.slice(oldToken.end)}`;
      const nextString = formatAttributeLine(parsed.prefix, nextTail);
      if (nextString === target.string) return refused("have");
      return safePlan({
        ok: true,
        mode: "update",
        existed: true,
        targetUid: target.uid,
        ops: [{ op: "update", uid: target.uid, string: nextString }],
        guards: [{ uid: target.uid, string: target.string }],
        before: target.string,
        after: nextString,
        previousString: target.string,
        expectedString: nextString,
        expectedValue: cleanNew,
        attribute: parsed.name,
        entityUid: ownerUid,
      });
    }
    if (shape.values.some((t) => t.type === "page" && t.title === cleanNew)) return refused("have");
    const nextString = `${target.string.trimEnd()} ${formatted}`;
    return safePlan({
      ok: true,
      mode: "update",
      existed: true,
      targetUid: target.uid,
      ops: [{ op: "update", uid: target.uid, string: nextString }],
      guards: [{ uid: target.uid, string: target.string }],
      before: target.string,
      after: nextString,
      previousString: target.string,
      expectedString: nextString,
      expectedValue: cleanNew,
      attribute: parsed.name,
      entityUid: ownerUid,
    });
  }

  // Row 3 & Row 4: Bare tail (empty or class tags only).
  if (shape.kind === "bare") {
    const children = Array.isArray(target.children) ? target.children : [];
    const valueChildren = children.filter((child) => typeof child?.string === "string" && !parseAttribute(child.string));

    // Row 4: Empty tail, no value children -> write inline tail.
    if (valueChildren.length === 0) {
      const formatted = formatValue(cleanNew, Boolean(preferRef));
      if (!formatted) return refused("value");
      const nextString = `${target.string.trimEnd()} ${formatted}`;
      return safePlan({
        ok: true,
        mode: "update",
        existed: true,
        targetUid: target.uid,
        ops: [{ op: "update", uid: target.uid, string: nextString }],
        guards: [{ uid: target.uid, string: target.string }],
        before: target.string,
        after: nextString,
        previousString: target.string,
        expectedString: nextString,
        expectedValue: cleanNew,
        attribute: parsed.name,
        entityUid: ownerUid,
      });
    }

    // Row 3: Empty tail, value children.
    for (const child of valueChildren) {
      if (isMixedSentence(child.string)) {
        const tokens = scanRefs(child.string, { nested: false }).filter((t) => !t.classTag);
        const touchesOld = oldSet.size > 0 && (
          tokens.some((t) => t.type === "page" && oldSet.has(t.title))
          || [...oldSet].some((v) => child.string.includes(v))
        );
        if (touchesOld) return refused("mixed-sentence");
        continue;
      }
      const cShape = tailShape(child.string);
      if (cShape.kind === "refs") {
        const oldToken = cShape.values.find((t) => t.type === "page" && oldSet.has(t.title));
        if (!oldToken) continue;
        const formatted = formatValue(cleanNew, true);
        if (!formatted) return refused("value");
        if (oldToken.title === cleanNew) return refused("have");
        const alreadyInSameChild = cShape.values.some((t) => t !== oldToken && t.type === "page" && t.title === cleanNew);
        const nextChildString = alreadyInSameChild
          ? removeToken(child.string, oldToken)
          : `${child.string.slice(0, oldToken.start)}${formatted}${child.string.slice(oldToken.end)}`;
        if (nextChildString === child.string) return refused("have");
        return safePlan({
          ok: true,
          mode: "update",
          existed: true,
          targetUid: child.uid,
          ops: [{ op: "update", uid: child.uid, string: nextChildString }],
          guards: [
            { uid: target.uid, string: target.string },
            { uid: child.uid, string: child.string },
          ],
          before: `${target.string}\n  ${child.string}`,
          after: `${target.string}\n  ${nextChildString}`,
          previousString: child.string,
          expectedString: nextChildString,
          expectedValue: cleanNew,
          attribute: parsed.name,
          entityUid: ownerUid,
        });
      }
      const childText = stripClassTags(child.string);
      if (oldSet.has(childText)) {
        if (childText === cleanNew) return refused("have");
        const nextChildString = replaceTextKeepingClassTags(child.string, cleanNew);
        return safePlan({
          ok: true,
          mode: "update",
          existed: true,
          targetUid: child.uid,
          ops: [{ op: "update", uid: child.uid, string: nextChildString }],
          guards: [
            { uid: target.uid, string: target.string },
            { uid: child.uid, string: child.string },
          ],
          before: `${target.string}\n  ${child.string}`,
          after: `${target.string}\n  ${nextChildString}`,
          previousString: child.string,
          expectedString: nextChildString,
          expectedValue: cleanNew,
          attribute: parsed.name,
          entityUid: ownerUid,
        });
      }
    }

    // Adding a new value child to a bare attribute that already has value children.
    if (valueChildren.some((child) => childHasValue(child, cleanNew))) return refused("have");
    const hasRefChild = valueChildren.some((child) => !isMixedSentence(child.string) && tailShape(child.string).kind === "refs");
    const hasTextChild = valueChildren.some((child) => !isMixedSentence(child.string) && tailShape(child.string).kind === "text");
    const asRef = hasRefChild ? true : (hasTextChild ? false : Boolean(preferRef));
    const formatted = formatValue(cleanNew, asRef);
    if (!formatted) return refused("value");
    return safePlan({
      ok: true,
      mode: "create",
      existed: true,
      ops: [{ op: "create", parentUid: target.uid, order: "last", string: formatted }],
      guards: [{ uid: target.uid, string: target.string }],
      before: target.string,
      after: `${target.string}\n  ${formatted}`,
      expectedString: formatted,
      expectedValue: cleanNew,
      attribute: parsed.name,
      entityUid: ownerUid,
    });
  }

  // Row 5: Pure text tail.
  const currentText = stripClassTags(parsed.tail);
  if (currentText === cleanNew) return refused("have");
  if (oldSet.has(currentText)) {
    const nextTail = replaceTextKeepingClassTags(parsed.tail, cleanNew);
    const nextString = formatAttributeLine(parsed.prefix, nextTail);
    return safePlan({
      ok: true,
      mode: "update",
      existed: true,
      targetUid: target.uid,
      ops: [{ op: "update", uid: target.uid, string: nextString }],
      guards: [{ uid: target.uid, string: target.string }],
      before: target.string,
      after: nextString,
      previousString: target.string,
      expectedString: nextString,
      expectedValue: cleanNew,
      attribute: parsed.name,
      entityUid: ownerUid,
    });
  }

  // Existing text tail holds a different value -> leave it, create a new attribute block right after it.
  const formatted = formatValue(cleanNew, Boolean(preferRef));
  if (!formatted) return refused("value");
  const string = `${parsed.name}:: ${formatted}`;
  const parentUid = typeof target.parentUid === "string" && target.parentUid ? target.parentUid : ownerUid;
  const order = Number.isFinite(target.order) ? target.order + 1 : "last";
  return safePlan({
    ok: true,
    mode: "create",
    existed: true,
    ops: [{ op: "create", parentUid, order, string }],
    guards: [{ uid: target.uid, string: target.string }],
    before: target.string,
    after: `${target.string}\n${string}`,
    expectedString: string,
    expectedValue: cleanNew,
    attribute: parsed.name,
    entityUid: ownerUid,
  });
}

export function planFacetUndo(record) {
  if (!record || typeof record !== "object") return refused("missing");
  const uid = typeof record.uid === "string" ? record.uid.trim() : "";
  const writtenString = typeof record.writtenString === "string" ? record.writtenString : null;
  if (!uid || writtenString == null) return refused("missing");

  if (record.mode === "create") {
    return {
      ok: true,
      mode: "delete",
      guards: [{ uid, string: writtenString, noChildren: true }],
      ops: [{ op: "delete", uid }],
      verify: { kind: "facet-undo", mode: "create", uid },
    };
  }
  if (record.mode === "update" && typeof record.previousString === "string") {
    return safePlan({
      ok: true,
      mode: "restore",
      guards: [{ uid, string: writtenString }],
      ops: [{ op: "update", uid, string: record.previousString }],
      verify: { kind: "facet-undo", mode: "update", uid, expectedString: record.previousString },
    });
  }
  return refused("missing");
}

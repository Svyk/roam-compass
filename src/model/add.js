// Pure planning, word selection, swap rules, and relation checks for the Add popover.
// No roamAlphaAPI calls, no DOM.

import { ZONE_ATTR } from "./batch7.js";
import { isReadOnlyAttribute, ZONE_OF } from "./neighborhood.js";
import { inverseAttribute } from "./ontology.js";

export const SIDES = Object.freeze(["north", "south", "west", "east"]);

export const SIDE_LABELS = Object.freeze({
  north: "Parents",
  south: "Children",
  west: "Friends",
  east: "Challengers",
});

export const SIDE_ADD_LABELS = Object.freeze({
  north: "Add a parent",
  south: "Add a child",
  west: "Add a friend",
  east: "Add a challenger",
});

export const SIDE_ROLES = Object.freeze({
  north: Object.freeze(["parent"]),
  south: Object.freeze(["child"]),
  west: Object.freeze(["friend", "previous"]),
  east: Object.freeze(["challenger", "next"]),
});

export const SIDE_SETTING_ID = Object.freeze({
  north: "compass-north",
  south: "compass-south",
  west: "compass-west",
  east: "compass-east",
});

const ROLE_ORDER = Object.freeze(["parent", "child", "friend", "challenger", "previous", "next"]);
const SYMMETRIC_ROLES = new Set(["friend", "challenger"]);

function sameName(a, b) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

export function isValidSide(side) {
  return typeof side === "string" && Object.prototype.hasOwnProperty.call(SIDE_ROLES, side);
}

export function isWritableWord(name) {
  if (typeof name !== "string") return false;
  const clean = name.trim();
  if (!clean || clean.includes("::") || /[[\]\r\n]/.test(clean)) return false;
  return !isReadOnlyAttribute(clean);
}

export function validateNewWord(raw) {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) return { ok: false, reason: "Enter a word name." };
  if (isReadOnlyAttribute(name)) return { ok: false, reason: "That word belongs to another plugin." };
  if (name.includes("::") || /[[\]\r\n,|]/.test(name)) {
    return { ok: false, reason: "Word names cannot contain ::, [, ], | or commas." };
  }
  return { ok: true, name };
}

function isHiddenWord(name, ontology) {
  const hidden = Array.isArray(ontology?.hidden) ? ontology.hidden : [];
  return hidden.some((item) => sameName(item, name));
}

export function wordsForSide(side, ontology) {
  if (!isValidSide(side)) return [];
  const lists = ontology?.lists ?? {};
  const out = [];
  const seen = new Set();
  for (const role of SIDE_ROLES[side]) {
    for (const raw of lists[role] ?? []) {
      const name = typeof raw === "string" ? raw.trim() : "";
      if (!isWritableWord(name) || isHiddenWord(name, ontology)) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name, role, side });
    }
  }
  return out;
}

export function defaultWordForSide(side, ontology) {
  return wordsForSide(side, ontology)[0]?.name ?? null;
}

export function allWordsGrouped(ontology, query = "") {
  const needle = String(query ?? "").trim().toLowerCase();
  const groups = [];
  for (const side of SIDES) {
    const words = wordsForSide(side, ontology).filter(
      (item) => !needle || item.name.toLowerCase().includes(needle),
    );
    if (words.length) {
      groups.push({ side, label: SIDE_LABELS[side], words });
    }
  }
  return groups;
}

export function roleOfWord(word, ontology) {
  const clean = typeof word === "string" ? word.trim() : "";
  if (!clean || isHiddenWord(clean, ontology)) return null;
  const lists = ontology?.lists ?? {};
  for (const role of ROLE_ORDER) {
    if ((lists[role] ?? []).some((item) => sameName(item, clean))) return role;
  }
  return null;
}

export function sideOfWord(word, ontology) {
  const role = roleOfWord(word, ontology);
  if (!role) return null;
  const zone = ZONE_OF[role];
  return isValidSide(zone) ? zone : null;
}

export function isSymmetricWord(word, ontology) {
  const clean = typeof word === "string" ? word.trim() : "";
  if (!clean) return false;
  const key = clean.toLowerCase();
  if (ontology?.pairs instanceof Map && ontology.pairs.has(key)) {
    return ontology.pairs.get(key).toLowerCase() === key;
  }
  const role = roleOfWord(clean, ontology);
  return Boolean(role && SYMMETRIC_ROLES.has(role));
}

export function swapPlan(word, ontology) {
  const clean = typeof word === "string" ? word.trim() : "";
  if (!clean) {
    return { canSwap: false, word: null, symmetric: false, reason: "Select a word first." };
  }
  if (!isWritableWord(clean)) {
    return { canSwap: false, word: null, symmetric: false, reason: "This word has no paired word." };
  }
  const key = clean.toLowerCase();
  const role = roleOfWord(clean, ontology);
  if (ontology?.pairs instanceof Map && ontology.pairs.has(key)) {
    const paired = inverseAttribute(clean, role, ontology);
    if (paired && isWritableWord(paired)) {
      return {
        canSwap: true,
        word: paired,
        symmetric: paired.toLowerCase() === key,
        reason: null,
      };
    }
    return { canSwap: false, word: null, symmetric: false, reason: "This word has no paired word." };
  }
  if (role && SYMMETRIC_ROLES.has(role)) {
    return { canSwap: true, word: clean, symmetric: true, reason: null };
  }
  return { canSwap: false, word: null, symmetric: false, reason: "This word has no paired word." };
}

export function initialAddPlan({
  side = null,
  word = null,
  ownerEmpty = false,
  targetEmpty = false,
  ontology = {},
  fallbackWords = ZONE_ATTR,
} = {}) {
  const validSide = isValidSide(side) ? side : null;
  const sideWords = validSide ? wordsForSide(validSide, ontology) : [];
  const requestedWord = typeof word === "string" && isWritableWord(word) ? word.trim() : "";
  const needsNewWord = Boolean(validSide && sideWords.length === 0 && !requestedWord);
  const suggestedNewWord = needsNewWord ? (fallbackWords[validSide] ?? "") : "";
  const baseWord = requestedWord || (validSide ? (sideWords[0]?.name ?? "") : "");

  if (ownerEmpty && !targetEmpty && baseWord) {
    const swap = swapPlan(baseWord, ontology);
    if (swap.canSwap && swap.word) {
      return {
        side: validSide,
        word: swap.word,
        swapped: true,
        autoSwappedEmpty: true,
        needsNewWord,
        suggestedNewWord,
      };
    }
  }

  return {
    side: validSide,
    word: baseWord,
    swapped: false,
    autoSwappedEmpty: false,
    needsNewWord,
    suggestedNewWord,
  };
}

export function emptyOwnerNotice({ autoSwappedEmpty, swapped, originalOwner, otherTitle } = {}) {
  if (!autoSwappedEmpty || !swapped || !originalOwner?.title) return "";
  const holder = typeof otherTitle === "string" && otherTitle.trim() ? otherTitle.trim() : "the other page";
  return `Written on ${holder} because ${originalOwner.title} is empty.`;
}

function endpointMatches(entity, endpoint) {
  if (!entity || !endpoint) return false;
  if (typeof endpoint.uid === "string" && endpoint.uid && typeof entity.uid === "string" && entity.uid === endpoint.uid) {
    return true;
  }
  if (
    endpoint.kind !== "block"
    && typeof endpoint.title === "string"
    && endpoint.title
    && typeof entity.title === "string"
    && entity.title === endpoint.title
  ) {
    return true;
  }
  return false;
}

export function checkExistingRelation({ snapshot, owner, target, word, ontology } = {}) {
  const empty = { alreadyLinked: false, sameWord: null, otherWords: [], message: "" };
  if (!snapshot?.center?.uid || !owner || !target) return empty;

  const sameDir = [];
  const reverseDir = [];

  if (endpointMatches(snapshot.center, owner)) {
    for (const harc of snapshot.out ?? []) {
      if (!harc?.attribute) continue;
      if ((harc.values ?? []).some((val) => endpointMatches(val, target))) {
        sameDir.push(harc.attribute);
      }
    }
    for (const harc of snapshot.in ?? []) {
      if (!harc?.attribute) continue;
      if (endpointMatches(harc.entity, target)) {
        reverseDir.push(harc.attribute);
      }
    }
  } else if (endpointMatches(snapshot.center, target)) {
    for (const harc of snapshot.in ?? []) {
      if (!harc?.attribute) continue;
      if (endpointMatches(harc.entity, owner)) {
        sameDir.push(harc.attribute);
      }
    }
    for (const harc of snapshot.out ?? []) {
      if (!harc?.attribute) continue;
      if ((harc.values ?? []).some((val) => endpointMatches(val, owner))) {
        reverseDir.push(harc.attribute);
      }
    }
  } else {
    return empty;
  }

  const cleanWord = typeof word === "string" ? word.trim() : "";
  const wordLower = cleanWord.toLowerCase();
  const symmetric = wordLower ? isSymmetricWord(cleanWord, ontology) : false;

  if (wordLower) {
    const directHit = sameDir.find((attr) => attr.toLowerCase() === wordLower);
    const reverseHit = symmetric ? reverseDir.find((attr) => attr.toLowerCase() === wordLower) : null;
    const hit = directHit ?? reverseHit;
    if (hit) {
      return {
        alreadyLinked: true,
        sameWord: hit,
        otherWords: [],
        message: `Already linked as ${hit}`,
      };
    }
  }

  const otherWords = [];
  const seen = new Set();
  for (const attr of [...sameDir, ...reverseDir]) {
    const key = attr.toLowerCase();
    if (wordLower && key === wordLower) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    otherWords.push(attr);
  }
  if (otherWords.length > 0) {
    return {
      alreadyLinked: false,
      sameWord: null,
      otherWords,
      message: `Also linked as ${otherWords.join(", ")}`,
    };
  }

  return empty;
}

export function appendWordToList(rawSetting, newWord) {
  const clean = typeof newWord === "string" ? newWord.trim() : "";
  const existing = String(rawSetting ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!clean) return existing.join(", ");
  const already = existing.some((item) => {
    const primary = item.split("|")[0]?.trim() ?? "";
    return sameName(primary, clean);
  });
  if (already) return existing.join(", ");
  return [...existing, clean].join(", ");
}

export function outcomeStatus({ ok, reason, word, hiddenByFilter = false, holderLeft = false } = {}) {
  if (ok) {
    if (hiddenByFilter) {
      return { text: "Added. Hidden by the current filter.", showClear: true };
    }
    return { text: "Added.", showClear: false };
  }
  if (reason === "have") {
    const clean = typeof word === "string" ? word.trim() : "";
    return { text: clean ? `Already linked as ${clean}.` : "Already linked.", showClear: false };
  }
  if (reason === "changed") {
    return { text: "That block changed while you were editing. Compass reloaded; try again.", showClear: false };
  }
  if (reason === "unverified") {
    return { text: "Could not verify the write. Check the block in Roam.", showClear: false };
  }
  if (reason === "read-only") {
    return { text: "That attribute belongs to another plugin.", showClear: false };
  }
  if (reason === "title") {
    return { text: "That title cannot be written as a link.", showClear: false };
  }
  if (reason === "locked") {
    return { text: "Another Roam tab is writing this block.", showClear: false };
  }
  if (reason === "forbidden") {
    return { text: "Refused a write that touched derived attribute data.", showClear: false };
  }
  if (holderLeft) {
    return { text: "Could not save the relation. A block was left in today's note; check it in Roam.", showClear: false };
  }
  return { text: "Could not save the relation.", showClear: false };
}

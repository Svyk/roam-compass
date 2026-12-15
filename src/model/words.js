import { buildOntology, parseRoleList } from "./ontology.js";
import { splitNames } from "./text.js";

export const ROLE_SIDES = Object.freeze([
  "parents",
  "children",
  "friends",
  "challengers",
  "previous",
  "next",
]);

export const SIDES = Object.freeze([
  ...ROLE_SIDES,
  "hidden",
  "none",
]);

export const SIDE_LABELS = Object.freeze({
  parents: "Parents",
  children: "Children",
  friends: "Friends",
  challengers: "Challengers",
  previous: "Previous",
  next: "Next",
  hidden: "Hidden",
  none: "Not a relation",
  unassigned: "Unassigned",
});

export const SIDE_TO_ROLE = Object.freeze({
  parents: "parent",
  children: "child",
  friends: "friend",
  challengers: "challenger",
  previous: "previous",
  next: "next",
});

export const ROLE_TO_SIDE = Object.freeze({
  parent: "parents",
  child: "children",
  friend: "friends",
  challenger: "challengers",
  previous: "previous",
  next: "next",
});

export const SIDE_SETTING_ID = Object.freeze({
  parents: "compass-north",
  children: "compass-south",
  friends: "compass-west",
  challengers: "compass-east",
  previous: "compass-previous",
  next: "compass-next",
  hidden: "compass-hidden",
});

const INVERSE_SIDE = Object.freeze({
  parents: "children",
  children: "parents",
  friends: "friends",
  challengers: "challengers",
  previous: "next",
  next: "previous",
});

export const WORD_COLORS = Object.freeze([
  "slate",
  "blue",
  "teal",
  "green",
  "amber",
  "orange",
  "rose",
  "violet",
]);

const COLOR_SET = new Set(WORD_COLORS);
const SIDE_RANK = new Map([...SIDES, "unassigned"].map((side, index) => [side, index]));
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export const DESCRIPTION_MAX = 300;
export const DEFAULT_WORDS_JSON = '{"version":1,"words":{}}';

function sameName(a, b) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

function keyOf(name) {
  return String(name ?? "").trim().toLowerCase();
}

export function cleanWordName(name) {
  if (typeof name !== "string") return "";
  const clean = name.trim();
  if (!clean || clean.includes("::") || clean.includes(",") || clean.includes("|") || /[[\]\n\r]/.test(clean)) {
    return "";
  }
  return clean;
}

export function parseExtras(json) {
  const empty = { version: 1, words: {} };
  if (json == null || json === "") return empty;
  let parsed = json;
  if (typeof json === "string") {
    try {
      parsed = JSON.parse(json);
    } catch {
      return empty;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
  if (parsed.version !== 1) return empty;
  const rawWords = parsed.words;
  if (!rawWords || typeof rawWords !== "object" || Array.isArray(rawWords)) return empty;

  const words = {};
  for (const [rawKey, rawEntry] of Object.entries(rawWords)) {
    const key = keyOf(rawKey);
    if (!key || FORBIDDEN_KEYS.has(key)) continue;
    if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) continue;
    const label = typeof rawEntry.label === "string" ? rawEntry.label.trim() : "";
    const description = typeof rawEntry.description === "string"
      ? rawEntry.description.trim().slice(0, DESCRIPTION_MAX)
      : "";
    const rawColor = typeof rawEntry.color === "string" ? rawEntry.color.trim().toLowerCase() : "";
    const color = COLOR_SET.has(rawColor) ? rawColor : "";
    const relation = rawEntry.relation === false ? false : true;
    const entry = { label, description, color, relation };
    if (typeof rawEntry.name === "string" && keyOf(rawEntry.name) === key) {
      entry.name = rawEntry.name.trim();
    }
    words[key] = entry;
  }

  return { version: 1, words };
}

export function serializeExtras(extras) {
  const normalized = parseExtras(extras);
  return JSON.stringify(normalized);
}

export function notRelationSet(rawWords) {
  const extras = parseExtras(rawWords);
  const out = new Set();
  for (const [key, entry] of Object.entries(extras.words)) {
    if (entry.relation === false) out.add(key);
  }
  return out;
}

export function wordLabelMap(rawWords) {
  const extras = parseExtras(rawWords);
  const out = new Map();
  for (const [key, entry] of Object.entries(extras.words)) {
    if (entry.label) out.set(key, entry.label);
  }
  return out;
}

function readListValue(settings, side) {
  if (!settings || typeof settings !== "object") return "";
  const settingId = SIDE_SETTING_ID[side];
  if (settingId && settings[settingId] != null) return settings[settingId];
  const roleKey = SIDE_TO_ROLE[side] ?? side;
  if (settings.model && settings.model[roleKey] != null) return settings.model[roleKey];
  if (settings[roleKey] != null) return settings[roleKey];
  if (settings[side] != null) return settings[side];
  return "";
}

function readExtrasValue(settings) {
  if (!settings || typeof settings !== "object") return DEFAULT_WORDS_JSON;
  if (settings["compass-words"] != null) return settings["compass-words"];
  if (settings.words != null) return settings.words;
  if (settings.model?.words != null) return settings.model.words;
  return DEFAULT_WORDS_JSON;
}

function parseRawEntries(value) {
  const raw = Array.isArray(value) ? value : String(value ?? "").split(",");
  const entries = [];
  for (const item of raw) {
    const parts = String(item ?? "")
      .split("|")
      .map((part) => part.trim())
      .filter(Boolean);
    if (!parts.length) continue;
    if (parts.length >= 2) entries.push({ name: parts[0], partner: parts[1] });
    else entries.push({ name: parts[0], partner: "" });
  }
  return entries;
}

function formatEntries(entries) {
  return entries
    .map((entry) => (entry.partner ? `${entry.name}|${entry.partner}` : entry.name))
    .join(", ");
}

function extractState(settings) {
  const rawLists = {};
  const entries = {};
  for (const side of ROLE_SIDES) {
    const val = readListValue(settings, side);
    rawLists[SIDE_TO_ROLE[side]] = val;
    entries[side] = parseRawEntries(val);
  }
  const hiddenRaw = readListValue(settings, "hidden");
  const hidden = splitNames(hiddenRaw);
  const extras = parseExtras(readExtrasValue(settings));
  const ontology = buildOntology(rawLists);
  return { entries, hidden, extras, ontology };
}

function buildSettingsPatch(entries, hidden, extras) {
  return {
    "compass-north": formatEntries(entries.parents),
    "compass-south": formatEntries(entries.children),
    "compass-west": formatEntries(entries.friends),
    "compass-east": formatEntries(entries.challengers),
    "compass-previous": formatEntries(entries.previous),
    "compass-next": formatEntries(entries.next),
    "compass-hidden": hidden.join(", "),
    "compass-words": serializeExtras(extras),
  };
}

function isDefaultEntry(entry) {
  return !entry.label && !entry.description && !entry.color && entry.relation !== false;
}

function upsertExtra(extras, name, patch) {
  const key = keyOf(name);
  if (!key || FORBIDDEN_KEYS.has(key)) return;
  const prev = extras.words[key] ?? { label: "", description: "", color: "", relation: true };
  const next = {
    label: patch.label !== undefined ? patch.label : prev.label,
    description: patch.description !== undefined ? patch.description : prev.description,
    color: patch.color !== undefined ? patch.color : prev.color,
    relation: patch.relation !== undefined ? patch.relation : prev.relation,
  };
  const storedName = patch.name ?? prev.name ?? (name.trim() !== key ? name.trim() : undefined);
  if (storedName && keyOf(storedName) === key && storedName !== key) {
    next.name = storedName;
  }
  if (isDefaultEntry(next)) {
    delete extras.words[key];
  } else {
    extras.words[key] = next;
  }
}

export function readWords(settings = {}) {
  const { hidden, extras, ontology } = extractState(settings);
  const byKey = new Map();

  const addRecord = (name, side, partner = "") => {
    const clean = String(name ?? "").trim();
    const key = keyOf(clean);
    if (!key || byKey.has(key)) return;
    const extra = extras.words[key];
    const isNotRel = extra?.relation === false;
    byKey.set(key, {
      name: clean,
      side: isNotRel ? "none" : side,
      partner: isNotRel ? "" : partner,
      label: extra?.label ?? "",
      description: extra?.description ?? "",
      color: extra?.color ?? "",
      relation: !isNotRel,
    });
  };

  // Hidden overrides role lists in roleOf; reserve hidden keys first (unless marked relation: false).
  const hiddenKeys = new Set(hidden.map(keyOf));
  for (const name of hidden) {
    addRecord(name, "hidden", "");
  }

  for (const side of ROLE_SIDES) {
    const role = SIDE_TO_ROLE[side];
    for (const name of ontology.lists[role] ?? []) {
      const key = keyOf(name);
      if (hiddenKeys.has(key)) continue;
      const partner = ontology.pairs.get(key) ?? "";
      addRecord(name, side, sameName(partner, name) ? "" : partner);
    }
  }

  for (const [key, extra] of Object.entries(extras.words)) {
    if (byKey.has(key)) continue;
    const spelling = extra.name || key;
    byKey.set(key, {
      name: spelling,
      side: extra.relation === false ? "none" : "unassigned",
      partner: "",
      label: extra.label ?? "",
      description: extra.description ?? "",
      color: extra.color ?? "",
      relation: extra.relation !== false,
    });
  }

  const ordered = [...byKey.values()].map((record, index) => ({ record, index }));
  ordered.sort((a, b) => {
    const ra = SIDE_RANK.get(a.record.side) ?? SIDE_RANK.size;
    const rb = SIDE_RANK.get(b.record.side) ?? SIDE_RANK.size;
    if (ra !== rb) return ra - rb;
    return a.index - b.index;
  });
  return ordered.map((item) => item.record);
}

function removeNamesFromAll(entries, hidden, removeKeys) {
  const nextEntries = {};
  for (const side of ROLE_SIDES) {
    const kept = [];
    for (const entry of entries[side]) {
      const nameHit = removeKeys.has(keyOf(entry.name));
      const partnerHit = entry.partner ? removeKeys.has(keyOf(entry.partner)) : false;
      if (nameHit && partnerHit) continue;
      if (nameHit) {
        if (entry.partner) kept.push({ name: entry.partner, partner: "" });
        continue;
      }
      if (partnerHit) {
        kept.push({ name: entry.name, partner: "" });
        continue;
      }
      kept.push({ ...entry });
    }
    nextEntries[side] = kept;
  }
  const nextHidden = hidden.filter((item) => !removeKeys.has(keyOf(item)));
  return { nextEntries, nextHidden };
}

function storedSpelling(name, words, fallback) {
  const key = keyOf(name);
  const hit = words.find((item) => keyOf(item.name) === key);
  return hit?.name || fallback || name.trim();
}

export function assignSide(settings = {}, name, side) {
  const cleanName = cleanWordName(name);
  if (!cleanName || !SIDES.includes(side)) {
    const { entries, hidden, extras } = extractState(settings);
    return buildSettingsPatch(entries, hidden, extras);
  }

  const { entries, hidden, extras, ontology } = extractState(settings);
  const currentWords = readWords(settings);
  const key = keyOf(cleanName);
  const existingRecord = currentWords.find((item) => keyOf(item.name) === key);
  const spelling = existingRecord?.name ?? cleanName;

  const rawPartner = ontology.pairs.get(key) ?? "";
  const hasPartner = Boolean(rawPartner) && !sameName(rawPartner, spelling);
  const partnerSpelling = hasPartner ? storedSpelling(rawPartner, currentWords, rawPartner) : "";
  const partnerKey = hasPartner ? keyOf(partnerSpelling) : "";

  if (existingRecord && existingRecord.side === side && (side === "none" ? !existingRecord.relation : existingRecord.relation)) {
    return buildSettingsPatch(entries, hidden, extras);
  }

  const removeKeys = new Set([key]);
  if (hasPartner) removeKeys.add(partnerKey);
  const { nextEntries, nextHidden } = removeNamesFromAll(entries, hidden, removeKeys);

  if (side === "none") {
    upsertExtra(extras, spelling, { name: spelling, relation: false });
    if (hasPartner) upsertExtra(extras, partnerSpelling, { name: partnerSpelling, relation: false });
    return buildSettingsPatch(nextEntries, nextHidden, extras);
  }

  upsertExtra(extras, spelling, { relation: true });
  if (hasPartner) upsertExtra(extras, partnerSpelling, { relation: true });

  if (side === "hidden") {
    nextHidden.push(spelling);
    if (hasPartner) nextHidden.push(partnerSpelling);
    return buildSettingsPatch(nextEntries, nextHidden, extras);
  }

  if (hasPartner) {
    nextEntries[side].push({ name: spelling, partner: partnerSpelling });
  } else {
    nextEntries[side].push({ name: spelling, partner: "" });
  }
  return buildSettingsPatch(nextEntries, nextHidden, extras);
}

export function setPartner(settings = {}, name, partner) {
  const cleanName = cleanWordName(name);
  const { entries, hidden, extras, ontology } = extractState(settings);
  if (!cleanName) return buildSettingsPatch(entries, hidden, extras);

  const currentWords = readWords(settings);
  const key = keyOf(cleanName);
  const record = currentWords.find((item) => keyOf(item.name) === key);
  if (!record || !ROLE_SIDES.includes(record.side)) {
    return buildSettingsPatch(entries, hidden, extras);
  }

  const spelling = record.name;
  const side = record.side;
  const inverseSide = INVERSE_SIDE[side];
  const rawPartner = typeof partner === "string" ? partner.trim() : "";
  const cleanPartner = rawPartner ? cleanWordName(rawPartner) : "";
  if (rawPartner && !cleanPartner) {
    return buildSettingsPatch(entries, hidden, extras);
  }
  if (cleanPartner && sameName(cleanPartner, spelling)) {
    return buildSettingsPatch(entries, hidden, extras);
  }

  const nextEntries = {};
  for (const s of ROLE_SIDES) {
    nextEntries[s] = entries[s].map((entry) => ({ ...entry }));
  }
  let nextHidden = [...hidden];

  // Clear any existing explicit pair involving `spelling`.
  let foundIndex = -1;
  for (const s of ROLE_SIDES) {
    for (let i = 0; i < nextEntries[s].length; i += 1) {
      const entry = nextEntries[s][i];
      if (sameName(entry.name, spelling)) {
        entry.partner = "";
        if (s === side && foundIndex < 0) foundIndex = i;
      } else if (entry.partner && sameName(entry.partner, spelling)) {
        entry.partner = "";
      }
    }
  }

  // If `spelling` was only present implicitly as a partner of another entry on the inverse side,
  // ensure `spelling` now exists explicitly on `side`.
  if (foundIndex < 0) {
    nextEntries[side].push({ name: spelling, partner: "" });
    foundIndex = nextEntries[side].length - 1;
  }

  if (!cleanPartner) {
    return buildSettingsPatch(nextEntries, nextHidden, extras);
  }

  const partnerKey = keyOf(cleanPartner);
  const partnerSpelling = storedSpelling(cleanPartner, currentWords, cleanPartner);

  // Remove partner from hidden and from any non-inverse role side; also clear any prior pairing on partner.
  nextHidden = nextHidden.filter((item) => keyOf(item) !== partnerKey);
  for (const s of ROLE_SIDES) {
    const filtered = [];
    for (const entry of nextEntries[s]) {
      if (sameName(entry.name, partnerSpelling)) {
        if (s === inverseSide && !sameName(entry.name, spelling)) {
          filtered.push({ name: entry.name, partner: "" });
        } else if (entry.partner && !sameName(entry.partner, spelling)) {
          filtered.push({ name: entry.partner, partner: "" });
        }
        continue;
      }
      if (entry.partner && sameName(entry.partner, partnerSpelling)) {
        filtered.push({ name: entry.name, partner: "" });
        continue;
      }
      filtered.push(entry);
    }
    nextEntries[s] = filtered;
  }

  // Re-locate `spelling` on `side` and attach `partnerSpelling`.
  const target = nextEntries[side].find((entry) => sameName(entry.name, spelling));
  if (target) {
    target.partner = partnerSpelling;
  } else {
    nextEntries[side].push({ name: spelling, partner: partnerSpelling });
  }

  // Ensure neither word is marked relation: false.
  upsertExtra(extras, spelling, { relation: true });
  upsertExtra(extras, partnerSpelling, { relation: true });

  // Dedupe any accidental duplicates on each side via parseRoleList semantics.
  for (const s of ROLE_SIDES) {
    const seen = new Set();
    const deduped = [];
    for (const entry of nextEntries[s]) {
      const k = keyOf(entry.name);
      if (seen.has(k)) continue;
      seen.add(k);
      deduped.push(entry);
    }
    nextEntries[s] = deduped;
  }
  void ontology;
  void parseRoleList;

  return buildSettingsPatch(nextEntries, nextHidden, extras);
}

export function setLabel(settings = {}, name, label) {
  const cleanName = cleanWordName(name);
  const { entries, hidden, extras } = extractState(settings);
  if (!cleanName) return buildSettingsPatch(entries, hidden, extras);
  const currentWords = readWords(settings);
  const spelling = storedSpelling(cleanName, currentWords, cleanName);
  const cleanLabel = typeof label === "string" ? label.trim() : "";
  upsertExtra(extras, spelling, { name: spelling, label: cleanLabel });
  return buildSettingsPatch(entries, hidden, extras);
}

export function setDescription(settings = {}, name, description) {
  const cleanName = cleanWordName(name);
  const { entries, hidden, extras } = extractState(settings);
  if (!cleanName) return buildSettingsPatch(entries, hidden, extras);
  const currentWords = readWords(settings);
  const spelling = storedSpelling(cleanName, currentWords, cleanName);
  const cleanDesc = typeof description === "string" ? description.trim().slice(0, DESCRIPTION_MAX) : "";
  upsertExtra(extras, spelling, { name: spelling, description: cleanDesc });
  return buildSettingsPatch(entries, hidden, extras);
}

export function setColor(settings = {}, name, color) {
  const cleanName = cleanWordName(name);
  const { entries, hidden, extras } = extractState(settings);
  if (!cleanName) return buildSettingsPatch(entries, hidden, extras);
  const rawColor = typeof color === "string" ? color.trim().toLowerCase() : "";
  if (rawColor !== "" && !COLOR_SET.has(rawColor)) {
    return buildSettingsPatch(entries, hidden, extras);
  }
  const currentWords = readWords(settings);
  const spelling = storedSpelling(cleanName, currentWords, cleanName);
  upsertExtra(extras, spelling, { name: spelling, color: rawColor });
  return buildSettingsPatch(entries, hidden, extras);
}

export function mergeUsage(words = [], usageRows = []) {
  const usageByKey = new Map();
  for (const row of Array.isArray(usageRows) ? usageRows : []) {
    const rawName = typeof row?.name === "string" ? row.name.trim() : "";
    const uses = Number(row?.uses);
    if (!rawName || !Number.isFinite(uses) || uses < 0) continue;
    const key = keyOf(rawName);
    const prev = usageByKey.get(key);
    if (prev) {
      prev.uses += Math.floor(uses);
    } else {
      usageByKey.set(key, { name: rawName, uses: Math.floor(uses) });
    }
  }

  const seen = new Set();
  const merged = [];

  for (let index = 0; index < (Array.isArray(words) ? words.length : 0); index += 1) {
    const word = words[index];
    if (!word || typeof word.name !== "string") continue;
    const key = keyOf(word.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const usage = usageByKey.get(key);
    merged.push({
      record: {
        name: word.name,
        side: word.side,
        partner: word.partner ?? "",
        label: word.label ?? "",
        description: word.description ?? "",
        color: word.color ?? "",
        relation: word.relation !== false,
        uses: usage ? usage.uses : 0,
      },
      index,
    });
  }

  let extraIndex = merged.length;
  for (const [key, usage] of usageByKey.entries()) {
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push({
      record: {
        name: usage.name,
        side: "unassigned",
        partner: "",
        label: "",
        description: "",
        color: "",
        relation: true,
        uses: usage.uses,
      },
      index: extraIndex++,
    });
  }

  merged.sort((a, b) => {
    const ra = SIDE_RANK.get(a.record.side) ?? SIDE_RANK.size;
    const rb = SIDE_RANK.get(b.record.side) ?? SIDE_RANK.size;
    if (ra !== rb) return ra - rb;
    if (a.record.side === "unassigned") {
      const aOnce = a.record.uses === 1;
      const bOnce = b.record.uses === 1;
      if (aOnce !== bOnce) return aOnce ? 1 : -1;
      if (a.record.uses !== b.record.uses) return b.record.uses - a.record.uses;
      const ak = keyOf(a.record.name);
      const bk = keyOf(b.record.name);
      return ak < bk ? -1 : ak > bk ? 1 : 0;
    }
    return a.index - b.index;
  });

  return merged.map((item) => item.record);
}

import { FACET_SCHEMA, validatePreset } from "./facets.js";
import { EXAMPLE_LENSES, LENS_SCHEMA, slugLensId, validateLens } from "./lens.js";
import { SIDE_LABELS } from "./words.js";

const PRESET_EXAMPLES = Object.freeze([
  Object.freeze({
    id: "priority-lanes",
    name: "Priority lanes",
    help: "Sort neighbors into Priority:: columns.",
    source: "attribute",
    attribute: "Priority",
    layout: "horizontal",
    edges: true,
    focusInCategory: false,
    hideEmptyStatus: true,
    categories: Object.freeze([
      Object.freeze({ id: "high", label: "High", values: Object.freeze(["High", "Urgent"]), color: "red" }),
      Object.freeze({ id: "medium", label: "Medium", values: Object.freeze(["Medium"]), color: "amber" }),
      Object.freeze({ id: "low", label: "Low", values: Object.freeze(["Low"]), color: "blue" }),
    ]),
  }),
  Object.freeze({
    id: "work-split",
    name: "Work split",
    help: "Split active tasks from supporting sources using rules.",
    source: "rule",
    layout: "circular",
    edges: true,
    focusInCategory: false,
    hideEmptyStatus: true,
    categories: Object.freeze([
      Object.freeze({
        id: "active-tasks",
        label: "Active tasks",
        color: "teal",
        match: Object.freeze({
          all: Object.freeze([
            Object.freeze({ field: "type", op: "is", value: "Task" }),
            Object.freeze({ field: "attr:Status", op: "is-not", value: "Done" }),
          ]),
        }),
      }),
      Object.freeze({
        id: "sources",
        label: "Sources",
        color: "purple",
        match: Object.freeze({
          all: Object.freeze([
            Object.freeze({ field: "type", op: "is", value: "Source" }),
          ]),
        }),
      }),
    ]),
  }),
]);

function quotedList(values) {
  return (Array.isArray(values) ? values : []).map((v) => `"${v}"`).join(", ");
}

function formatGraphContext({ words = [], types = [] } = {}) {
  const lines = ["Graph vocabulary known in this session (names only):"];

  const bySide = new Map();
  for (const word of Array.isArray(words) ? words : []) {
    const name = typeof word?.name === "string" ? word.name.trim() : "";
    const side = typeof word?.side === "string" ? word.side.trim() : "";
    if (!name) continue;
    const label = SIDE_LABELS[side] ?? (side || "Unassigned");
    if (!bySide.has(label)) bySide.set(label, []);
    const bucket = bySide.get(label);
    if (!bucket.includes(name)) bucket.push(name);
  }
  if (bySide.size > 0) {
    lines.push("Relation words by side:");
    for (const [sideLabel, names] of bySide.entries()) {
      lines.push(`- ${sideLabel}: ${names.join(", ")}`);
    }
  } else {
    lines.push("Relation words: none observed yet.");
  }

  const cleanTypes = [];
  const seenTypes = new Set();
  for (const item of Array.isArray(types) ? types : []) {
    const name = typeof item === "string" ? item.trim() : (typeof item?.name === "string" ? item.name.trim() : "");
    const key = name.toLowerCase();
    if (!key || seenTypes.has(key)) continue;
    seenTypes.add(key);
    cleanTypes.push(name);
  }
  if (cleanTypes.length > 0) {
    lines.push(`Types: ${cleanTypes.join(", ")}`);
  } else {
    lines.push("Types: none observed yet.");
  }

  return lines.join("\n");
}

export function buildLensPrompt({
  words = [],
  types = [],
  schema = LENS_SCHEMA,
  examples = EXAMPLE_LENSES.slice(0, 2),
} = {}) {
  const s = schema ?? LENS_SCHEMA;
  const worked = (Array.isArray(examples) && examples.length >= 2 ? examples : EXAMPLE_LENSES).slice(0, 2);
  const sections = [
    "Write a Roam Compass Lens in JSON.",
    "",
    "What a lens is:",
    "A lens is a saved rule that shows, hides, or styles matching nodes on the Compass map without modifying the Roam graph.",
    "",
    "JSON format (every field and allowed value):",
    `- "id" (optional string): lowercase letters, digits, and hyphens (${s.idPattern}).`,
    '- "name" (required string): short human-readable label.',
    '- "enabled" (optional boolean): true or false (default false).',
    `- "scope" (optional string): ${quotedList(s.scopes)} (default "${s.scopes[0]}").`,
    `- "effect" (required string): ${quotedList(s.effects)}.`,
    `- "match" (required object): at least one non-empty array under ${quotedList(s.matchModes)}.`,
    "  Each condition is { field, op, value }:",
    `  - Node fields: ${quotedList(s.nodeFields)}`,
    `  - Relationship fields: ${quotedList(s.relationshipFields)}`,
    `  - Operators ("op"): ${quotedList(s.operators)}`,
    `  - Operators that omit "value": ${quotedList(s.noValueOperators)}; all other operators require a non-empty string "value".`,
    `- "style" (optional object, used when effect is "style"): keys ${quotedList(s.styleKeys)} with valid CSS hex or color function values, or "".`,
    "",
    "Worked examples:",
    "Example 1:",
    "```json",
    JSON.stringify(worked[0], null, 2),
    "```",
    "Example 2:",
    "```json",
    JSON.stringify(worked[1], null, 2),
    "```",
    "",
    formatGraphContext({ words, types }),
    "",
    "Instructions:",
    "Answer with JSON only (one lens object or a JSON array of lens objects). Do not include any explanation outside the JSON.",
  ];
  return sections.join("\n");
}

export function buildFacetPresetPrompt({
  words = [],
  types = [],
  schema = FACET_SCHEMA,
  examples = PRESET_EXAMPLES,
} = {}) {
  const s = schema ?? FACET_SCHEMA;
  const lim = s.sizeLimits ?? FACET_SCHEMA.sizeLimits;
  const worked = (Array.isArray(examples) && examples.length >= 2 ? examples : PRESET_EXAMPLES).slice(0, 2);
  const noValueOps = s.ruleOperators.filter((op) => !s.valueOperators.includes(op));
  const sections = [
    "Write a Roam Compass Facets preset in JSON.",
    "",
    "What a Facets preset is:",
    "A Facets preset sorts the center page's direct neighbors into labelled regions on the canvas without modifying the Roam graph.",
    "",
    "JSON format (every field and allowed value):",
    `- "id" (required string): lowercase letters, digits, and hyphens (${s.idPattern}).`,
    '- "name" (required string): short human-readable preset name.',
    '- "help" (optional string): one-line description.',
    `- "source" (required string): ${quotedList(s.sources)}.`,
    '- "attribute" (required when source is "attribute"): Roam attribute name without "::".',
    `- "layout" (optional string): ${quotedList(s.layouts)} (default "${s.layouts[0]}").`,
    '- "edges" (optional boolean): draw edges from center to regions (default true).',
    '- "focusInCategory" (optional boolean): place the center inside its matching category (default false).',
    '- "hideEmptyStatus" (optional boolean): hide empty Unassigned/Conflicting regions (default true).',
    `- "sizes" (optional object): category id to { "w": width, "h": height } in pixels (width ${lim.minWidth} to ${lim.maxWidth}, height ${lim.minHeight} to ${lim.maxHeight}).`,
    '- "flow" (optional object): { "ordered": true, "captions": [short strings] } draws arrows from each category to the next, with a caption between categories.',
    `- "categories" (required): either "auto" (only when source is ${quotedList(s.autoSources)}) or an array of ${s.minCategories} to ${s.maxCategories} category objects:`,
    `  - "id" (optional string): ${s.idPattern}; cannot be ${quotedList(s.reservedCategoryIds)}.`,
    '  - "label" (required string): region heading.',
    `  - "color" (optional string): named hue (${quotedList(s.colors)}) or hex/rgb/hsl color.`,
    '  - "values" (required unless source is "rule"): non-empty array of strings.',
    `    - When source is "role", allowed values: ${quotedList(s.roles)}.`,
    `    - When source is "kind", allowed values: ${quotedList(s.kinds)}.`,
    '  - "match" (required when source is "rule"): { all: [...], any: [...] } with conditions { field, op, value }:',
    `    - Allowed fields: ${quotedList(s.ruleFields)}, or "attr:<AttributeName>".`,
    `    - Allowed operators: ${quotedList(s.ruleOperators)} (${quotedList(noValueOps)} omit "value").`,
    "",
    "Worked examples:",
    "Example 1:",
    "```json",
    JSON.stringify(worked[0], null, 2),
    "```",
    "Example 2:",
    "```json",
    JSON.stringify(worked[1], null, 2),
    "```",
    "",
    formatGraphContext({ words, types }),
    "",
    "Instructions:",
    "Answer with JSON only (one preset object or a JSON array of preset objects). Do not include any explanation outside the JSON.",
  ];
  return sections.join("\n");
}

function scanBalancedJson(source, startIndex) {
  const open = source[startIndex];
  const stack = [open === "{" ? "}" : "]"];
  let inString = false;
  let escaped = false;
  for (let i = startIndex + 1; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      stack.push("}");
    } else if (ch === "[") {
      stack.push("]");
    } else if (ch === "}" || ch === "]") {
      if (stack[stack.length - 1] !== ch) return -1;
      stack.pop();
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

export function extractFirstJson(rawText) {
  if (typeof rawText !== "string" || !rawText.trim()) {
    return { ok: false, error: "Paste JSON text first." };
  }
  const text = rawText.trim();

  // Prefer fenced code block if present, then fall back to whole text.
  const candidates = [];
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fenceMatch;
  while ((fenceMatch = fenceRe.exec(text)) !== null) {
    if (fenceMatch[1]?.trim()) candidates.push(fenceMatch[1].trim());
  }
  candidates.push(text);

  let sawDelimiter = false;
  for (const chunk of candidates) {
    for (let i = 0; i < chunk.length; i += 1) {
      const ch = chunk[i];
      if (ch !== "{" && ch !== "[") continue;
      sawDelimiter = true;
      const end = scanBalancedJson(chunk, i);
      if (end < 0) continue;
      const slice = chunk.slice(i, end + 1);
      try {
        const value = JSON.parse(slice);
        if (value && typeof value === "object") {
          return { ok: true, value, raw: slice };
        }
      } catch {
        // Keep scanning for a valid JSON block, or report syntax error below.
      }
    }
  }

  return {
    ok: false,
    error: sawDelimiter
      ? "Invalid JSON. Check quotes, commas, and brackets."
      : "No JSON object or array found in the pasted text.",
  };
}

function describeCondition(cond) {
  if (!cond || typeof cond !== "object") return "invalid condition";
  const field = typeof cond.field === "string"
    ? (cond.field.startsWith("attr:") ? `${cond.field.slice(5)}::` : cond.field)
    : "?";
  const op = typeof cond.op === "string" ? cond.op : "?";
  if (op === "exists" || op === "missing") return `${field} ${op}`;
  return `${field} ${op} "${cond.value ?? ""}"`;
}

function describeLensMatch(raw) {
  const scopeLabel = raw?.scope === "relationship" ? "Relationships" : "Nodes";
  const all = Array.isArray(raw?.match?.all) ? raw.match.all : [];
  const any = Array.isArray(raw?.match?.any) ? raw.match.any : [];
  const parts = [];
  if (all.length) parts.push(all.map(describeCondition).join(" and "));
  if (any.length) parts.push(any.map(describeCondition).join(" or "));
  if (!parts.length) return `${scopeLabel} (no conditions)`;
  return `${scopeLabel} where ${parts.join("; ")}`;
}

function describeLensEffect(raw) {
  const effect = typeof raw?.effect === "string" ? raw.effect.trim() : "";
  if (effect === "show") return "Show only matching items";
  if (effect === "hide") return "Hide matching items";
  if (effect === "style") {
    const colors = [];
    if (raw?.style?.fill) colors.push(`fill ${raw.style.fill}`);
    if (raw?.style?.border) colors.push(`border ${raw.style.border}`);
    if (raw?.style?.text) colors.push(`text ${raw.style.text}`);
    return colors.length ? `Style matching items (${colors.join(", ")})` : "Style matching items";
  }
  return effect ? `Effect: ${effect}` : "Unknown effect";
}

export function parsePastedLenses(rawText) {
  const extracted = extractFirstJson(rawText);
  if (!extracted.ok) {
    return { ok: false, errors: [extracted.error], items: [] };
  }
  const rawList = Array.isArray(extracted.value) ? extracted.value : [extracted.value];
  if (!rawList.length) {
    return { ok: false, errors: ["The pasted JSON array is empty."], items: [] };
  }
  const items = rawList.map((entry) => {
    const result = validateLens(entry);
    const source = result.ok ? result.lens : (entry && typeof entry === "object" ? entry : {});
    return {
      ok: result.ok,
      name: typeof source?.name === "string" && source.name.trim() ? source.name.trim() : "(unnamed)",
      matches: describeLensMatch(source),
      does: describeLensEffect(source),
      errors: result.ok ? [] : result.errors,
      item: result.ok ? result.lens : null,
    };
  });
  const errors = items.flatMap((entry) => entry.errors);
  return {
    ok: items.every((entry) => entry.ok),
    errors,
    items,
  };
}

function describePresetMatch(raw) {
  const source = typeof raw?.source === "string" ? raw.source.trim() : "";
  let base = source || "unknown source";
  if (source === "attribute") base = raw?.attribute ? `Attribute ${raw.attribute}::` : "Attribute";
  else if (source === "type") base = "Node type";
  else if (source === "role") base = "Relationship role";
  else if (source === "kind") base = "Node kind";
  else if (source === "rule") base = "Custom rules";

  if (raw?.categories === "auto") return `${base} · automatic categories`;
  if (Array.isArray(raw?.categories)) {
    const labels = raw.categories
      .map((cat) => (typeof cat?.label === "string" ? cat.label.trim() : ""))
      .filter(Boolean);
    const count = raw.categories.length;
    const summary = labels.length ? ` (${labels.join(", ")})` : "";
    return `${base} · ${count} ${count === 1 ? "category" : "categories"}${summary}`;
  }
  return base;
}

function describePresetEffect(raw) {
  const layout = typeof raw?.layout === "string" && raw.layout.trim() ? raw.layout.trim() : "circular";
  const capLayout = layout.charAt(0).toUpperCase() + layout.slice(1);
  const parts = [`${capLayout} layout`];
  parts.push(raw?.edges === false ? "edges off" : "edges on");
  if (raw?.focusInCategory) parts.push("center inside category");
  return parts.join(", ");
}

export function parsePastedPresets(rawText) {
  const extracted = extractFirstJson(rawText);
  if (!extracted.ok) {
    return { ok: false, errors: [extracted.error], items: [] };
  }
  const rawList = Array.isArray(extracted.value) ? extracted.value : [extracted.value];
  if (!rawList.length) {
    return { ok: false, errors: ["The pasted JSON array is empty."], items: [] };
  }
  const items = rawList.map((entry) => {
    const result = validatePreset(entry);
    const source = result.ok ? result.preset : (entry && typeof entry === "object" ? entry : {});
    return {
      ok: result.ok,
      name: typeof source?.name === "string" && source.name.trim() ? source.name.trim() : "(unnamed)",
      matches: describePresetMatch(source),
      does: describePresetEffect(source),
      errors: result.ok ? [] : result.errors,
      item: result.ok ? result.preset : null,
    };
  });
  const errors = items.flatMap((entry) => entry.errors);
  return {
    ok: items.every((entry) => entry.ok),
    errors,
    items,
  };
}

export function detectNameClash(incoming, existingList = []) {
  if (!incoming || typeof incoming !== "object") return null;
  const incomingName = String(incoming.name ?? "").trim().toLowerCase();
  const incomingId = String(incoming.id ?? "").trim().toLowerCase();
  for (const existing of Array.isArray(existingList) ? existingList : []) {
    if (!existing || typeof existing !== "object") continue;
    const existingName = String(existing.name ?? "").trim().toLowerCase();
    const existingId = String(existing.id ?? "").trim().toLowerCase();
    if ((incomingName && existingName === incomingName) || (incomingId && existingId === incomingId)) {
      return existing;
    }
  }
  return null;
}

function uniqueName(baseName, existingList) {
  const taken = new Set(
    (Array.isArray(existingList) ? existingList : [])
      .map((item) => String(item?.name ?? "").trim().toLowerCase())
      .filter(Boolean),
  );
  const clean = String(baseName ?? "").trim() || "Item";
  if (!taken.has(clean.toLowerCase())) return clean;
  let suffix = 2;
  while (taken.has(`${clean} (${suffix})`.toLowerCase())) suffix += 1;
  return `${clean} (${suffix})`;
}

export function resolveNameClash(incoming, existingList = [], mode = "keep-both", allKnownIds = null) {
  const list = Array.isArray(existingList) ? existingList : [];
  const clash = detectNameClash(incoming, list);
  const takenIds = new Set(
    [
      ...list.map((item) => item?.id),
      ...(Array.isArray(allKnownIds) ? allKnownIds : []),
    ].filter((id) => typeof id === "string" && id),
  );

  if (mode === "replace" && clash) {
    const replaced = { ...incoming, id: clash.id || incoming.id };
    const nextList = list.map((item) => (item === clash ? replaced : item));
    return { list: nextList, saved: replaced };
  }

  if (mode === "replace" && !clash) {
    return { list: [...list, incoming], saved: incoming };
  }

  // keep-both
  const nextName = clash ? uniqueName(incoming.name, list) : incoming.name;
  const nextId = takenIds.has(incoming.id) ? slugLensId(nextName, takenIds) : incoming.id;
  const added = { ...incoming, id: nextId, name: nextName };
  return { list: [...list, added], saved: added };
}

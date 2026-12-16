// One number format and one text match for every count and filter Compass shows.

export function formatCount(value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  return n.toLocaleString("en-US");
}

// Quick Filter matching: case-insensitive, over the text a card shows (title, alias, edge word).
export function matchesKeyword(node, keyword) {
  const needle = String(keyword ?? "").trim().toLowerCase();
  if (!needle) return true;
  if (!node || typeof node !== "object") return false;
  const title = typeof node.title === "string" ? node.title.toLowerCase() : "";
  const alias = typeof node.alias === "string" ? node.alias.toLowerCase() : "";
  const label = typeof node.label === "string" ? node.label.toLowerCase() : "";
  return title.includes(needle) || alias.includes(needle) || label.includes(needle);
}

export function filterByKeyword(nodes, keyword) {
  const list = Array.isArray(nodes) ? nodes : [];
  if (!String(keyword ?? "").trim()) return list;
  return list.filter((node) => matchesKeyword(node, keyword));
}

// The quiet header on a crowded side or category: "12 of 87", or "4 of 87 match" while filtering.
export function stackSummary({ shown = 0, total = 0, matched = 0, filtering = false } = {}) {
  const tot = Math.max(0, Math.floor(Number(total) || 0));
  if (filtering) return `${formatCount(matched)} of ${formatCount(tot)} match`;
  return `${formatCount(Math.min(Math.max(0, Math.floor(Number(shown) || 0)), tot))} of ${formatCount(tot)}`;
}

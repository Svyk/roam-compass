// Shared colorblind-safe hue palette used by type styles, relation words, and Facets categories.
export const HUES = Object.freeze([
  "blue",
  "teal",
  "green",
  "amber",
  "orange",
  "red",
  "purple",
  "grey",
]);

export const HUE_SET = new Set(HUES);

export function isHue(value) {
  return typeof value === "string" && HUE_SET.has(value.trim().toLowerCase());
}

import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const ROOT = resolve(import.meta.dirname, "..");

const SIDE_VARS = [
  "--compass-side-north",
  "--compass-side-south",
  "--compass-side-west",
  "--compass-side-east",
  "--compass-side-seq",
];

const HUE_VARS = [
  "--compass-hue-blue",
  "--compass-hue-teal",
  "--compass-hue-green",
  "--compass-hue-amber",
  "--compass-hue-orange",
  "--compass-hue-red",
  "--compass-hue-purple",
  "--compass-hue-grey",
];

const TEXT_VARS = [
  "--compass-accent",
  "--compass-muted",
  "--compass-error-accent",
  ...SIDE_VARS,
  ...HUE_VARS,
];

const BANNED_ICONS = new Set([
  "target",
  "rocket",
  "graduation-cap",
  "medal",
  "cup",
  "cycle",
  "route",
  "sidebar",
  "leaf",
  "note",
  "sticky-note",
  "attachment",
  "lightning",
]);

function parseHex(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`Expected 6-digit hex color, got: ${JSON.stringify(hex)}`);
  const raw = m[1];
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = parseHex(hex).map((channel) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const la = relativeLuminance(hexA);
  const lb = relativeLuminance(hexB);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function extractVarsFromSelector(css, selectorRegex) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const vars = new Map();
  let match;
  while ((match = selectorRegex.exec(clean)) !== null) {
    const body = match[1];
    const declRe = /(--compass-[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let d;
    while ((d = declRe.exec(body)) !== null) {
      vars.set(d[1].trim(), d[2].trim());
    }
  }
  return vars;
}

async function listJsFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...await listJsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

test("built extension.css color tokens meet WCAG contrast (>= 3:1 line/icon, >= 4.5:1 text) in light and dark themes", async () => {
  const css = await readFile(resolve(ROOT, "extension.css"), "utf8");
  const lightVars = extractVarsFromSelector(css, /(?:^|\})\s*\.compass-root\s*\{([^}]*)\}/g);
  const darkVars = extractVarsFromSelector(css, /(?:^|\})\s*\.compass-root\[data-tone="dark"\]\s*\{([^}]*)\}/g);

  const lightPapers = ["#fbfbfa", "#ffffff"];
  const darkPaper = "#182026";

  for (const name of [...SIDE_VARS, ...HUE_VARS]) {
    const lightHex = lightVars.get(name);
    const darkHex = darkVars.get(name);
    assert.ok(lightHex, `missing light token ${name} in built extension.css`);
    assert.ok(darkHex, `missing dark token ${name} in built extension.css`);

    for (const paper of lightPapers) {
      const ratio = contrastRatio(lightHex, paper);
      assert.ok(ratio >= 3.0, `light ${name} (${lightHex}) vs ${paper} contrast ${ratio.toFixed(2)} < 3.0`);
    }
    const darkRatio = contrastRatio(darkHex, darkPaper);
    assert.ok(darkRatio >= 3.0, `dark ${name} (${darkHex}) vs ${darkPaper} contrast ${darkRatio.toFixed(2)} < 3.0`);
  }

  for (const name of TEXT_VARS) {
    const lightHex = lightVars.get(name);
    const darkHex = darkVars.get(name);
    assert.ok(lightHex, `missing light text token ${name}`);
    assert.ok(darkHex, `missing dark text token ${name}`);
    for (const paper of lightPapers) {
      const ratio = contrastRatio(lightHex, paper);
      assert.ok(ratio >= 4.5, `light text ${name} (${lightHex}) vs ${paper} contrast ${ratio.toFixed(2)} < 4.5`);
    }
    const darkRatio = contrastRatio(darkHex, darkPaper);
    assert.ok(darkRatio >= 4.5, `dark text ${name} (${darkHex}) vs ${darkPaper} contrast ${darkRatio.toFixed(2)} < 4.5`);
  }
});

test("built extension.css never defines bp3-icon glyphs and never relies on prefers-color-scheme", async () => {
  const css = await readFile(resolve(ROOT, "extension.css"), "utf8");
  assert.equal(/\.bp3-icon[^{]*\{[^}]*(?:content\s*:|font-family\s*:)/i.test(css), false, "shipped CSS must not define bp3-icon glyphs");
  assert.equal(/prefers-color-scheme/i.test(css), false, "theme must come from root.dataset.tone, not prefers-color-scheme");
});

test("no banned Blueprint icon names are referenced in src/", async () => {
  const files = await listJsFiles(resolve(ROOT, "src"));
  for (const file of files) {
    const content = await readFile(file, "utf8");
    const classMatches = content.matchAll(/bp3-icon-([a-z0-9-]+)/g);
    for (const m of classMatches) {
      assert.equal(BANNED_ICONS.has(m[1]), false, `banned icon bp3-icon-${m[1]} used in ${file}`);
    }
  }
});

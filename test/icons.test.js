import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { MENU_ICONS } from "../src/model/menu.js";
import { BUILTIN_TYPES, TYPE_ICONS, iconFor } from "../src/model/types.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const known = new Set(
  readFileSync(join(root, "test/fixtures/blueprint-icons-ok.txt"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean),
);

function sourceFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (name.endsWith(".js")) out.push(full);
  }
  return out;
}

// Text of one call argument starting at `from`, up to the comma or bracket that closes it.
function argumentAt(text, from) {
  let depth = 0;
  let quote = "";
  for (let i = from; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === "\\") i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") quote = ch;
    else if (ch === "(" || ch === "[" || ch === "{") depth += 1;
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) return text.slice(from, i);
      depth -= 1;
    } else if (ch === "," && depth === 0) return text.slice(from, i);
  }
  return text.slice(from);
}

function literals(argument) {
  return [...argument.matchAll(/(?<![=!]==?\s*)"([a-z][a-z0-9-]*)"/g)].map((match) => match[1]);
}

function iconNamesIn(text) {
  const names = [];
  for (const match of text.matchAll(/\biconSpan\(/g)) {
    names.push(...literals(argumentAt(text, match.index + match[0].length)));
  }
  for (const match of text.matchAll(/\biconButton\(/g)) {
    const first = argumentAt(text, match.index + match[0].length);
    const start = match.index + match[0].length + first.length + 1;
    names.push(...literals(argumentAt(text, start)));
  }
  for (const match of text.matchAll(/bp3-icon-([a-z][a-z0-9-]*)/g)) names.push(match[1]);
  for (const match of text.matchAll(/\bicon\s*[:=]\s*"([a-z][a-z0-9-]*)"/g)) names.push(match[1]);
  return names;
}

test("every icon name used in src is on the verified Blueprint list", () => {
  const unknown = [];
  let seen = 0;
  for (const file of sourceFiles(join(root, "src"))) {
    if (file.includes("/src/viewer/")) continue;
    for (const name of iconNamesIn(readFileSync(file, "utf8"))) {
      seen += 1;
      if (!known.has(name)) unknown.push(`${file.slice(root.length + 1)}: ${name}`);
    }
  }
  assert.ok(seen > 40, `scanner found only ${seen} icon names`);
  assert.deepEqual(unknown, []);
});

test("the type icon choices and built-in type icons are on the verified list", () => {
  for (const name of TYPE_ICONS) assert.ok(known.has(name), `TYPE_ICONS has unknown ${name}`);
  for (const item of BUILTIN_TYPES) assert.ok(known.has(item.icon), `built-in type ${item.id} has unknown ${item.icon}`);
});

test("menu icons and every icon the type model returns are on the verified list", () => {
  for (const name of MENU_ICONS) assert.ok(known.has(name), `menu icon ${name} is not on the list`);
  const nodes = [
    {},
    { kind: "group", title: "Untyped" },
    { style: "board" },
    { plexus: "drawing" },
    { task: "todo" },
    { task: "done" },
    { kind: "block" },
    { kind: "page", title: "Plain" },
  ];
  for (const node of nodes) {
    const name = iconFor(node, {});
    assert.ok(known.has(name), `iconFor returned ${name}`);
  }
});

test("the icon scanner catches an unknown name in each call shape", () => {
  const sample = 'ctx.iconSpan("nope-a"); ctx.iconButton("c", "nope-b", "t"); iconSpan(x ? "nope-c" : "calendar"); "bp3-icon-nope-d"; { icon: "nope-e" }';
  assert.deepEqual(iconNamesIn(sample).sort(), ["calendar", "nope-a", "nope-b", "nope-c", "nope-d", "nope-e"]);
});

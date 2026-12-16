// Deterministic geometry. Coordinates are box centers; the center card sits at (0, 0).
export const NODE = Object.freeze({ w: 180, h: 34 });
export const SIBLING = Object.freeze({ w: 148, h: 28 });
export const ROW_H = 24;
export const SUB_H = 20;

const COL_GAP = 14;
const ROW_GAP = 12;
const V_GAP = 64;
const H_GAP = 72;
const CHIP_GAP = 22;
const HEADER_H = 56;
const HEADER_TWO_H = 76;
const BADGE_H = 24;
const MAX_ROWS = 40;

function nodeHeight(uid, baseH, sub) {
  const count = sub?.[uid];
  return typeof count === "number" && Number.isFinite(count) && count > 0
    ? baseH + count * SUB_H
    : baseH;
}

function gridWidth(count, columns, width) {
  const used = Math.min(count, columns);
  return used ? used * width + (used - 1) * COL_GAP : 0;
}

function grid(nodes, columns, direction, edge, sub) {
  const rows = Math.ceil(nodes.length / columns);
  const out = [];
  let cursor = edge;
  for (let row = 0; row < rows; row += 1) {
    const start = row * columns;
    const rowNodes = nodes.slice(start, start + columns);
    const inRow = rowNodes.length;
    const width = gridWidth(inRow, columns, NODE.w);
    let rowH = 0;
    for (const node of rowNodes) {
      const h = nodeHeight(node.uid, NODE.h, sub);
      if (h > rowH) rowH = h;
    }
    for (let column = 0; column < inRow; column += 1) {
      const node = rowNodes[column];
      const h = nodeHeight(node.uid, NODE.h, sub);
      out.push({
        uid: node.uid,
        zone: node.zone,
        x: -width / 2 + column * (NODE.w + COL_GAP) + NODE.w / 2,
        y: direction * (cursor + h / 2),
        w: NODE.w,
        h,
      });
    }
    cursor += rowH + ROW_GAP;
  }
  return out;
}

function column(nodes, x, top, size, gap, sub) {
  let cursor = top;
  return nodes.map((node) => {
    const h = nodeHeight(node.uid, size.h, sub);
    const item = {
      uid: node.uid,
      zone: node.zone,
      x,
      y: cursor + h / 2,
      w: size.w,
      h,
    };
    cursor += h + gap;
    return item;
  });
}

function columnHeight(nodes, size, gap, sub) {
  if (!nodes.length) return 0;
  let total = (nodes.length - 1) * gap;
  for (const node of nodes) total += nodeHeight(node.uid, size.h, sub);
  return total;
}

const EMOJI_RE = /\p{Extended_Pictographic}/u;

function isWideChar(ch) {
  if (EMOJI_RE.test(ch)) return true;
  const cp = ch.codePointAt(0);
  return (
    (cp >= 0x1100 && cp <= 0x115f)
    || cp === 0x2329 || cp === 0x232a
    || (cp >= 0x2e80 && cp <= 0x303e)
    || (cp >= 0x3040 && cp <= 0xa4cf)
    || (cp >= 0xac00 && cp <= 0xd7a3)
    || (cp >= 0xf900 && cp <= 0xfaff)
    || (cp >= 0xfe10 && cp <= 0xfe19)
    || (cp >= 0xfe30 && cp <= 0xfe6f)
    || (cp >= 0xff01 && cp <= 0xff60)
    || (cp >= 0xffe0 && cp <= 0xffe6)
    || (cp >= 0x20000 && cp <= 0x3fffd)
  );
}

function displayWidth(text) {
  let width = 0;
  for (const ch of text) {
    width += isWideChar(ch) ? 2 : 1;
  }
  return width;
}

export function headerHeight(title, expanded = false) {
  const text = typeof title === "string" ? title.trim() : "";
  const limit = expanded ? 26 : 20;
  return displayWidth(text) > limit ? HEADER_TWO_H : HEADER_H;
}

export function centerSize({ badges = 0, rows = 0, more = false, title = "" } = {}) {
  const expanded = rows > 0 || more;
  const shown = Math.min(rows, MAX_ROWS) + (more ? 1 : 0);
  const headerH = headerHeight(title, expanded);
  return {
    w: expanded ? 320 : 240,
    h: headerH + (badges ? BADGE_H : 0) + (expanded ? shown * ROW_H + 8 : 0),
    headerH,
  };
}

export function layout(neighborhood, options = {}) {
  const nodes = Array.isArray(neighborhood?.nodes) ? neighborhood.nodes : [];
  const rowsIn = Array.isArray(options.rows) ? options.rows.slice(0, MAX_ROWS) : [];
  const more = rowsIn.length < (options.rows?.length ?? 0);
  const badges = neighborhood?.center?.badges?.length ?? 0;
  const title = neighborhood?.center?.title ?? "";
  const size = centerSize({ badges, rows: rowsIn.length, more, title });
  const cw = size.w;
  const ch = size.h;
  const headH = size.headerH;
  const flip = options.flip === true;
  const oneSided = options.oneSided === true;
  const sub = options.sub && typeof options.sub === "object" ? options.sub : null;
  const stackSpecs = options.stacks && typeof options.stacks === "object" ? options.stacks : null;
  const hasStack = (name) => Boolean(stackSpecs && stackSpecs[name]);
  const zone = (name) => (hasStack(name) ? [] : nodes.filter((node) => node.zone === name));
  const north = zone("north");
  const south = zone("south");
  const west = zone("west");
  const east = zone("east");
  const siblings = zone("siblings");
  const northColumns = 3;
  const southColumns = 4;

  const stacks = {};
  const makeStackFrame = (name, x, y, spec) => {
    const w = spec.frameW;
    const h = spec.frameH;
    const left = x - w / 2;
    const top = y - h / 2;
    const vpLeft = left + spec.padX;
    const vpTop = top + spec.headerH + spec.padY;
    stacks[name] = {
      zone: name,
      x,
      y,
      w,
      h,
      left,
      top,
      right: left + w,
      bottom: top + h,
      viewport: {
        left: vpLeft,
        top: vpTop,
        right: vpLeft + spec.viewportW,
        bottom: vpTop + spec.viewportH,
        w: spec.viewportW,
        h: spec.viewportH,
      },
      ...spec,
    };
  };

  const items = [];
  if (hasStack("north")) {
    const spec = stackSpecs.north;
    const y = -(ch / 2 + V_GAP + spec.frameH / 2);
    makeStackFrame("north", 0, y, spec);
  } else {
    items.push(...grid(north, northColumns, -1, ch / 2 + V_GAP, sub));
  }
  if (hasStack("south")) {
    const spec = stackSpecs.south;
    const y = ch / 2 + V_GAP + spec.frameH / 2;
    makeStackFrame("south", 0, y, spec);
  } else {
    items.push(...grid(south, southColumns, 1, ch / 2 + V_GAP, sub));
  }

  const northHalfW = hasStack("north") ? stackSpecs.north.frameW / 2 : gridWidth(north.length, northColumns, NODE.w) / 2;
  const southHalfW = hasStack("south") ? stackSpecs.south.frameW / 2 : gridWidth(south.length, southColumns, NODE.w) / 2;
  const wideHalf = Math.max(cw / 2, northHalfW, southHalfW);
  // A short lateral column fits between the north and south bands; a tall one moves outside them.
  const lateralX = (height, colW = NODE.w) => {
    const half = height / 2;
    const clear = half <= ch / 2 + V_GAP - ROW_GAP;
    return (clear ? cw / 2 : wideHalf) + H_GAP + colW / 2;
  };

  let eastOuter = 0;
  if (oneSided) {
    const westH = hasStack("west") ? stackSpecs.west.frameH : columnHeight(west, NODE, ROW_GAP, sub);
    const eastH = hasStack("east") ? stackSpecs.east.frameH : columnHeight(east, NODE, ROW_GAP, sub);
    const hasW = hasStack("west") || west.length > 0;
    const hasE = hasStack("east") || east.length > 0;
    const gapBetween = hasW && hasE ? ROW_GAP * 2 : 0;
    const sharedH = westH + gapBetween + eastH;
    const sharedClear = sharedH / 2 <= ch / 2;
    const colW = Math.max(
      NODE.w,
      hasStack("west") ? stackSpecs.west.frameW : 0,
      hasStack("east") ? stackSpecs.east.frameW : 0,
    );
    const sharedX = -((sharedClear ? cw / 2 : wideHalf) + H_GAP + colW / 2);
    const sharedTop = -sharedH / 2;
    if (hasStack("west")) makeStackFrame("west", sharedX, sharedTop + westH / 2, stackSpecs.west);
    else items.push(...column(west, sharedX, sharedTop, NODE, ROW_GAP, sub));
    const eastTop = hasW ? sharedTop + westH + gapBetween : sharedTop;
    if (hasStack("east")) makeStackFrame("east", sharedX, eastTop + eastH / 2, stackSpecs.east);
    else items.push(...column(east, sharedX, eastTop, NODE, ROW_GAP, sub));
  } else {
    const westH = hasStack("west") ? stackSpecs.west.frameH : columnHeight(west, NODE, ROW_GAP, sub);
    const eastH = hasStack("east") ? stackSpecs.east.frameH : columnHeight(east, NODE, ROW_GAP, sub);
    const westW = hasStack("west") ? stackSpecs.west.frameW : NODE.w;
    const eastW = hasStack("east") ? stackSpecs.east.frameW : NODE.w;
    const westX = -lateralX(westH, westW);
    const eastX = lateralX(eastH, eastW);
    if (hasStack("west")) makeStackFrame("west", westX, 0, stackSpecs.west);
    else items.push(...column(west, westX, -westH / 2, NODE, ROW_GAP, sub));
    if (hasStack("east")) makeStackFrame("east", eastX, 0, stackSpecs.east);
    else items.push(...column(east, eastX, -eastH / 2, NODE, ROW_GAP, sub));
    eastOuter = (hasStack("east") || east.length) ? eastX + eastW / 2 : 0;
  }

  const sibW = hasStack("siblings") ? stackSpecs.siblings.frameW : SIBLING.w;
  const siblingX = Math.max(eastOuter, wideHalf) + H_GAP * 0.75 + sibW / 2;
  const siblingTop = -(ch / 2 + V_GAP + NODE.h);
  if (hasStack("siblings")) {
    makeStackFrame("siblings", siblingX, siblingTop + stackSpecs.siblings.frameH / 2, stackSpecs.siblings);
  } else {
    items.push(...column(siblings, siblingX, siblingTop, SIBLING, 8, sub));
  }

  if (flip) {
    for (const item of items) {
      if (item.zone === "west" || item.zone === "east" || item.zone === "siblings") {
        item.x = item.x === 0 ? 0 : -item.x;
      }
    }
    for (const name of ["west", "east", "siblings"]) {
      const st = stacks[name];
      if (!st) continue;
      const nx = st.x === 0 ? 0 : -st.x;
      makeStackFrame(name, nx, st.y, stackSpecs[name]);
    }
  }

  const rowTop = -ch / 2 + headH + (badges ? BADGE_H : 0);
  const rows = rowsIn.map((row, index) => ({
    uid: row.uid,
    depth: row.depth,
    x: 0,
    y: rowTop + ROW_H / 2 + index * ROW_H,
    w: cw - 16,
    h: ROW_H,
  }));

  const chips = [];
  const byZone = (name) => items.filter((item) => item.zone === name);
  for (const name of Object.keys(neighborhood?.overflow ?? {})) {
    const st = stacks[name];
    if (st) {
      const x = name === "north" || name === "south" ? 0 : st.x;
      chips.push({ zone: name, x, y: name === "north" ? st.top - CHIP_GAP : st.bottom + CHIP_GAP });
      continue;
    }
    const members = byZone(name);
    if (!members.length) continue;
    const top = Math.min(...members.map((item) => item.y - item.h / 2));
    const bottom = Math.max(...members.map((item) => item.y + item.h / 2));
    const x = members[0].zone === "north" || members[0].zone === "south" ? 0 : members[0].x;
    chips.push({ zone: name, x, y: name === "north" ? top - CHIP_GAP : bottom + CHIP_GAP });
  }

  let minX = -cw / 2;
  let maxX = cw / 2;
  let minY = -ch / 2;
  let maxY = ch / 2;
  for (const item of items) {
    minX = Math.min(minX, item.x - item.w / 2);
    maxX = Math.max(maxX, item.x + item.w / 2);
    minY = Math.min(minY, item.y - item.h / 2);
    maxY = Math.max(maxY, item.y + item.h / 2);
  }
  for (const st of Object.values(stacks)) {
    minX = Math.min(minX, st.left);
    maxX = Math.max(maxX, st.right);
    minY = Math.min(minY, st.top);
    maxY = Math.max(maxY, st.bottom);
  }
  for (const chip of chips) {
    minY = Math.min(minY, chip.y - 12);
    maxY = Math.max(maxY, chip.y + 12);
  }

  const out = {
    center: { x: 0, y: 0, w: cw, h: ch, headerH: headH },
    items,
    rows,
    more,
    chips,
    bounds: { minX, minY, maxX, maxY },
  };
  if (Object.keys(stacks).length > 0) out.stacks = stacks;
  if (flip) out.flip = true;
  if (oneSided) out.oneSided = true;
  return out;
}

// Which side a point (world coordinates) falls on, for drag-to-reclassify.
export function sideAt(point, center, flip = false) {
  const halfW = center.w / 2;
  const halfH = center.h / 2;
  if (Math.abs(point.x) <= halfW && Math.abs(point.y) <= halfH) return null;
  const nx = point.x / (halfW + H_GAP);
  const ny = point.y / (halfH + V_GAP);
  if (Math.abs(ny) >= Math.abs(nx)) return ny < 0 ? "north" : "south";
  if (flip) return nx < 0 ? "east" : "west";
  return nx < 0 ? "west" : "east";
}

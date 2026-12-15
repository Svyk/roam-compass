import { weekParts } from "./periodic.js";

const MS_PER_DAY = 86_400_000;
const DAILY_UID_RE = /^(\d{2})-(\d{2})-(\d{4})$/;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function pad4(value) {
  const sign = value < 0 ? "-" : "";
  return `${sign}${String(Math.abs(value)).padStart(4, "0")}`;
}

export function parseDayUid(uid) {
  if (typeof uid !== "string") return null;
  const match = DAILY_UID_RE.exec(uid);
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

export function formatDayUid(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}-${pad4(d.getFullYear())}`;
}

function toDayParts(input) {
  if (typeof input === "string") {
    const parsed = parseDayUid(input);
    if (!parsed) return null;
    return { year: parsed.getFullYear(), month: parsed.getMonth() + 1, day: parsed.getDate() };
  }
  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return { year: input.getFullYear(), month: input.getMonth() + 1, day: input.getDate() };
  }
  return null;
}

export function shiftDayUid(uid, deltaDays) {
  const parts = toDayParts(uid);
  if (!parts || !Number.isFinite(deltaDays)) return null;
  const utc = Date.UTC(parts.year, parts.month - 1, parts.day) + Math.trunc(deltaDays) * MS_PER_DAY;
  const d = new Date(utc);
  return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}-${pad4(d.getUTCFullYear())}`;
}

export function yearAgoUid(uid) {
  const parts = toDayParts(uid);
  if (!parts) return null;
  const targetYear = parts.year - 1;
  const maxDay = new Date(Date.UTC(targetYear, parts.month, 0)).getUTCDate();
  if (parts.day > maxDay) return null;
  return `${pad2(parts.month)}-${pad2(parts.day)}-${pad4(targetYear)}`;
}

// Month grid (month is 1-based: 1..12) covering complete 7-day weeks with week numbers.
export function monthGrid(year, month, { weekStart = "monday" } = {}) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return [];
  const normalizedStart = weekStart === "sunday" ? "sunday" : "monday";
  const firstUtc = Date.UTC(year, month - 1, 1);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastUtc = Date.UTC(year, month - 1, lastDay);

  const firstDow = new Date(firstUtc).getUTCDay();
  const lead = normalizedStart === "sunday" ? firstDow : (firstDow === 0 ? 6 : firstDow - 1);
  const startUtc = firstUtc - lead * MS_PER_DAY;

  const lastDow = new Date(lastUtc).getUTCDay();
  const trail = normalizedStart === "sunday" ? (6 - lastDow) : (lastDow === 0 ? 0 : 7 - lastDow);
  const endUtc = lastUtc + trail * MS_PER_DAY;

  const weeks = [];
  for (let rowUtc = startUtc; rowUtc <= endUtc; rowUtc += 7 * MS_PER_DAY) {
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const cellUtc = rowUtc + i * MS_PER_DAY;
      const u = new Date(cellUtc);
      const y = u.getUTCFullYear();
      const m = u.getUTCMonth() + 1;
      const d = u.getUTCDate();
      days.push({
        date: new Date(y, m - 1, d),
        uid: `${pad2(m)}-${pad2(d)}-${pad4(y)}`,
        inMonth: y === year && m === month,
        year: y,
        month: m,
        day: d,
      });
    }
    const anchor = days[normalizedStart === "sunday" ? 6 : 3];
    const { week, weekYear } = weekParts(anchor.year, anchor.month - 1, anchor.day, normalizedStart);
    weeks.push({ week, weekYear, days });
  }
  return weeks;
}

export function dayLabel(fromDate, toDate) {
  const from = toDayParts(fromDate);
  const to = toDayParts(toDate);
  if (!from || !to) return "";
  const fromUtc = Date.UTC(from.year, from.month - 1, from.day);
  const toUtc = Date.UTC(to.year, to.month - 1, to.day);
  const diff = Math.round((toUtc - fromUtc) / MS_PER_DAY);
  if (diff === 0) return "";
  if (diff === -1) return "Yesterday";
  if (diff === 1) return "Tomorrow";
  if (to.year === from.year - 1 && to.month === from.month && to.day === from.day) {
    return "A year ago";
  }
  if (diff < -1) return `${Math.abs(diff)} days earlier`;
  return `${diff} days later`;
}

function directionStep(direction) {
  if (direction === -1 || direction === "previous" || direction === "prev" || direction === "earlier") return -1;
  if (direction === 1 || direction === "next" || direction === "later") return 1;
  return 0;
}

export function nearestWithContent(dateUid, direction, has, { maxDays = 372 } = {}) {
  const step = directionStep(direction);
  if (!step || typeof has !== "function") return null;
  const parts = toDayParts(dateUid);
  if (!parts) return null;
  const limit = Number.isFinite(maxDays) ? Math.max(0, Math.trunc(maxDays)) : 372;
  const baseUtc = Date.UTC(parts.year, parts.month - 1, parts.day);
  for (let offset = 1; offset <= limit; offset += 1) {
    const u = new Date(baseUtc + step * offset * MS_PER_DAY);
    const candidate = `${pad2(u.getUTCMonth() + 1)}-${pad2(u.getUTCDate())}-${pad4(u.getUTCFullYear())}`;
    if (has(candidate)) return candidate;
  }
  return null;
}

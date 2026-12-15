const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const SHORT_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const MS_PER_DAY = 86_400_000;
const DEFAULT_WEEK_FORMAT = "YYYY-[W]WW";
const DEFAULT_MONTH_FORMAT = "MMMM YYYY";
const TOKEN_PATTERN = /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|Do|D|WW|W|GGGG|gggg/g;
const DAILY_UID_RE = /^(\d{2})-(\d{2})-(\d{4})$/;
const YEAR_TITLE_RE = /^(\d{4})$/;

function pad2(value) {
  return String(value).padStart(2, "0");
}

function pad4(value) {
  const sign = value < 0 ? "-" : "";
  return `${sign}${String(Math.abs(value)).padStart(4, "0")}`;
}

function ordinalDay(day) {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

export function weekParts(year, month, day, weekStart = "monday") {
  const utc = Date.UTC(year, month, day);
  const dow = new Date(utc).getUTCDay();
  if (weekStart === "sunday") {
    const sundayUtc = utc - dow * MS_PER_DAY;
    const saturdayUtc = sundayUtc + 6 * MS_PER_DAY;
    const weekYear = new Date(saturdayUtc).getUTCFullYear();
    const jan1Utc = Date.UTC(weekYear, 0, 1);
    const jan1Dow = new Date(jan1Utc).getUTCDay();
    const week1SundayUtc = jan1Utc - jan1Dow * MS_PER_DAY;
    const week = Math.round((sundayUtc - week1SundayUtc) / (7 * MS_PER_DAY)) + 1;
    return { week, weekYear };
  }
  const isoDow = dow === 0 ? 7 : dow;
  const thursdayUtc = utc + (4 - isoDow) * MS_PER_DAY;
  const weekYear = new Date(thursdayUtc).getUTCFullYear();
  const jan1Utc = Date.UTC(weekYear, 0, 1);
  const week = Math.floor((thursdayUtc - jan1Utc) / MS_PER_DAY / 7) + 1;
  return { week, weekYear };
}

function toValidDate(input) {
  if (typeof input === "string") {
    const match = DAILY_UID_RE.exec(input);
    if (match) {
      const m = Number(match[1]);
      const day = Number(match[2]);
      const y = Number(match[3]);
      const d = new Date(y, m - 1, day);
      if (d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day) return d;
      return null;
    }
  }
  const d = input instanceof Date ? input : new Date(input ?? Date.now());
  return Number.isNaN(d.getTime()) ? null : d;
}

function normalizeWeekStart(settings) {
  const rawStart = settings?.weekStart ?? settings?.["compass-week-start"];
  return rawStart === "sunday" ? "sunday" : "monday";
}

function uidFromUtc(utcMs) {
  const d = new Date(utcMs);
  return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}-${pad4(d.getUTCFullYear())}`;
}

export function weeksInYear(weekYear, weekStart = "monday") {
  if (!Number.isInteger(weekYear)) return 0;
  if (weekStart === "sunday") {
    const jan1Utc = Date.UTC(weekYear, 0, 1);
    const week1SundayUtc = jan1Utc - new Date(jan1Utc).getUTCDay() * MS_PER_DAY;
    const week53SaturdayUtc = week1SundayUtc + (52 * 7 + 6) * MS_PER_DAY;
    return new Date(week53SaturdayUtc).getUTCFullYear() === weekYear ? 53 : 52;
  }
  return weekParts(weekYear, 11, 28, "monday").week;
}

function weekStartUtc(weekYear, week, weekStart = "monday") {
  if (!Number.isInteger(weekYear) || !Number.isInteger(week)) return null;
  const maxWeeks = weeksInYear(weekYear, weekStart);
  if (week < 1 || week > maxWeeks) return null;
  if (weekStart === "sunday") {
    const jan1Utc = Date.UTC(weekYear, 0, 1);
    const week1SundayUtc = jan1Utc - new Date(jan1Utc).getUTCDay() * MS_PER_DAY;
    return week1SundayUtc + (week - 1) * 7 * MS_PER_DAY;
  }
  const jan4Utc = Date.UTC(weekYear, 0, 4);
  const jan4Dow = new Date(jan4Utc).getUTCDay() || 7;
  const week1MondayUtc = jan4Utc - (jan4Dow - 1) * MS_PER_DAY;
  return week1MondayUtc + (week - 1) * 7 * MS_PER_DAY;
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compilePattern(pattern) {
  const tokens = [];
  let source = "^";
  let lastIndex = 0;
  TOKEN_PATTERN.lastIndex = 0;
  let match;
  while ((match = TOKEN_PATTERN.exec(pattern)) !== null) {
    if (match.index > lastIndex) {
      source += escapeRegex(pattern.slice(lastIndex, match.index));
    }
    const [raw, literal] = match;
    if (literal !== undefined) {
      source += escapeRegex(literal);
    } else {
      tokens.push(raw);
      switch (raw) {
        case "YYYY":
        case "GGGG":
        case "gggg":
          source += "(\\d{4})";
          break;
        case "YY":
          source += "(\\d{2})";
          break;
        case "MMMM":
          source += `(${MONTHS.join("|")})`;
          break;
        case "MMM":
          source += `(${SHORT_MONTHS.join("|")})`;
          break;
        case "MM":
          source += "(0[1-9]|1[0-2])";
          break;
        case "M":
          source += "(1[0-2]|[1-9])";
          break;
        case "DD":
          source += "(0[1-9]|[12]\\d|3[01])";
          break;
        case "Do":
          source += "((?:3[01]|[12]\\d|[1-9])(?:st|nd|rd|th))";
          break;
        case "D":
          source += "(3[01]|[12]\\d|[1-9])";
          break;
        case "WW":
          source += "(0[1-9]|[1-4]\\d|5[0-3])";
          break;
        case "W":
          source += "(5[0-3]|[1-4]\\d|[1-9])";
          break;
        default:
          source += escapeRegex(raw);
          tokens.pop();
          break;
      }
    }
    lastIndex = TOKEN_PATTERN.lastIndex;
  }
  if (lastIndex < pattern.length) {
    source += escapeRegex(pattern.slice(lastIndex));
  }
  source += "$";
  return { regex: new RegExp(source), tokens };
}

function extractFields(title, pattern) {
  const { regex, tokens } = compilePattern(pattern);
  const match = regex.exec(title);
  if (!match) return null;
  const fields = {
    year: null,
    weekYear: null,
    month: null,
    day: null,
    week: null,
  };
  const assign = (key, value) => {
    if (fields[key] != null && fields[key] !== value) return false;
    fields[key] = value;
    return true;
  };
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    const value = match[i + 1];
    switch (token) {
      case "YYYY":
        if (!assign("year", Number(value))) return null;
        break;
      case "YY":
        if (!assign("year", 2000 + Number(value))) return null;
        break;
      case "GGGG":
      case "gggg":
        if (!assign("weekYear", Number(value))) return null;
        break;
      case "MMMM": {
        const idx = MONTHS.indexOf(value);
        if (idx < 0 || !assign("month", idx + 1)) return null;
        break;
      }
      case "MMM": {
        const idx = SHORT_MONTHS.indexOf(value);
        if (idx < 0 || !assign("month", idx + 1)) return null;
        break;
      }
      case "MM":
      case "M":
        if (!assign("month", Number(value))) return null;
        break;
      case "DD":
      case "D":
        if (!assign("day", Number(value))) return null;
        break;
      case "Do": {
        const num = parseInt(value, 10);
        if (ordinalDay(num) !== value || !assign("day", num)) return null;
        break;
      }
      case "WW":
      case "W":
        if (!assign("week", Number(value))) return null;
        break;
      default:
        break;
    }
  }
  return fields;
}

export function parsePeriodTitle(title, settings = {}) {
  if (typeof title !== "string" || !title) return null;
  const weekStart = normalizeWeekStart(settings);
  const weekPattern = settingText(settings?.weekFormat ?? settings?.["compass-week-format"], DEFAULT_WEEK_FORMAT);
  const monthPattern = settingText(settings?.monthFormat ?? settings?.["compass-month-format"], DEFAULT_MONTH_FORMAT);

  const weekFields = extractFields(title, weekPattern);
  if (weekFields) {
    if (weekFields.week != null) {
      const yr = weekFields.weekYear ?? weekFields.year;
      if (yr != null && weekFields.week >= 1 && weekFields.week <= weeksInYear(yr, weekStart)) {
        return { kind: "week", year: yr, week: weekFields.week, weekStart };
      }
    } else if (weekFields.year != null && weekFields.month != null && weekFields.day != null) {
      const d = new Date(weekFields.year, weekFields.month - 1, weekFields.day);
      if (
        d.getFullYear() === weekFields.year
        && d.getMonth() === weekFields.month - 1
        && d.getDate() === weekFields.day
      ) {
        const { week, weekYear } = weekParts(weekFields.year, weekFields.month - 1, weekFields.day, weekStart);
        return { kind: "week", year: weekYear, week, weekStart };
      }
    }
  }

  const monthFields = extractFields(title, monthPattern);
  if (monthFields) {
    const yr = monthFields.year ?? monthFields.weekYear;
    if (yr != null && monthFields.month != null && monthFields.month >= 1 && monthFields.month <= 12) {
      if (monthFields.day != null) {
        const maxDay = new Date(Date.UTC(yr, monthFields.month, 0)).getUTCDate();
        if (monthFields.day < 1 || monthFields.day > maxDay) return null;
      }
      return { kind: "month", year: yr, month: monthFields.month };
    }
  }

  const yearMatch = YEAR_TITLE_RE.exec(title);
  if (yearMatch) {
    return { kind: "year", year: Number(yearMatch[1]) };
  }

  return null;
}

export function periodsOfDay(date, settings = {}) {
  const d = toValidDate(date);
  if (!d) return null;
  return {
    week: periodTitle("week", d, settings),
    month: periodTitle("month", d, settings),
    year: pad4(d.getFullYear()),
  };
}

export function daysOfPeriod(period, settings = {}) {
  if (!period || typeof period !== "object") return [];
  if (period.kind === "week") {
    const weekStart = period.weekStart === "sunday" || period.weekStart === "monday"
      ? period.weekStart
      : normalizeWeekStart(settings);
    const start = weekStartUtc(period.year, period.week, weekStart);
    if (start == null) return [];
    const uids = [];
    for (let i = 0; i < 7; i += 1) {
      uids.push(uidFromUtc(start + i * MS_PER_DAY));
    }
    return uids;
  }
  if (period.kind === "month") {
    const { year, month } = period;
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return [];
    const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const uids = [];
    for (let day = 1; day <= count; day += 1) {
      uids.push(`${pad2(month)}-${pad2(day)}-${pad4(year)}`);
    }
    return uids;
  }
  return [];
}

export function weeksOfMonth(yearOrPeriod, monthOrSettings, maybeSettings) {
  let year;
  let month;
  let settings;
  if (yearOrPeriod && typeof yearOrPeriod === "object") {
    year = yearOrPeriod.year;
    month = yearOrPeriod.month;
    settings = monthOrSettings ?? {};
  } else {
    year = yearOrPeriod;
    month = monthOrSettings;
    settings = maybeSettings ?? {};
  }
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return [];
  const weekStart = normalizeWeekStart(settings);
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const seen = new Set();
  const out = [];
  for (let day = 1; day <= count; day += 1) {
    const { week, weekYear } = weekParts(year, month - 1, day, weekStart);
    const key = `${weekYear}-${week}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // Anchor date within the week whose calendar year equals weekYear (Thu for ISO, Sat for Sunday-start)
    // so patterns using YYYY or GGGG produce the canonical week title.
    const startUtc = weekStartUtc(weekYear, week, weekStart);
    const anchorUtc = startUtc + (weekStart === "sunday" ? 6 : 3) * MS_PER_DAY;
    const anchor = new Date(anchorUtc);
    const anchorLocal = new Date(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
    out.push({
      year: weekYear,
      week,
      weekStart,
      title: periodTitle("week", anchorLocal, settings),
    });
  }
  return out;
}

export function monthsOfYear(year, settings = {}) {
  if (!Number.isInteger(year)) return [];
  const out = [];
  for (let month = 1; month <= 12; month += 1) {
    out.push({
      year,
      month,
      title: periodTitle("month", new Date(year, month - 1, 1), settings),
    });
  }
  return out;
}

export function formatPeriod(date, pattern, { weekStart = "monday" } = {}) {
  const d = toValidDate(date);
  if (!d || typeof pattern !== "string" || !pattern) return "";
  const year = d.getFullYear();
  const monthIndex = d.getMonth();
  const month = monthIndex + 1;
  const day = d.getDate();
  const normalizedStart = weekStart === "sunday" ? "sunday" : "monday";
  const { week, weekYear } = weekParts(year, monthIndex, day, normalizedStart);

  return pattern.replace(TOKEN_PATTERN, (token, literal) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case "YYYY":
        return pad4(year);
      case "YY":
        return pad2(Math.abs(year) % 100);
      case "MMMM":
        return MONTHS[monthIndex];
      case "MMM":
        return SHORT_MONTHS[monthIndex];
      case "MM":
        return pad2(month);
      case "M":
        return String(month);
      case "DD":
        return pad2(day);
      case "Do":
        return ordinalDay(day);
      case "D":
        return String(day);
      case "WW":
        return pad2(week);
      case "W":
        return String(week);
      case "GGGG":
      case "gggg":
        return pad4(weekYear);
      default:
        return token;
    }
  });
}

function settingText(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

export function periodTitle(kind, date, settings = {}) {
  const rawStart = settings?.weekStart ?? settings?.["compass-week-start"];
  const weekStart = rawStart === "sunday" ? "sunday" : "monday";
  if (kind === "week") {
    const pattern = settingText(settings?.weekFormat ?? settings?.["compass-week-format"], DEFAULT_WEEK_FORMAT);
    return formatPeriod(date, pattern, { weekStart });
  }
  if (kind === "month") {
    const pattern = settingText(settings?.monthFormat ?? settings?.["compass-month-format"], DEFAULT_MONTH_FORMAT);
    return formatPeriod(date, pattern, { weekStart });
  }
  return "";
}

function readFlag(value, fallback) {
  if (value == null || value === "") return fallback;
  if (value === true || value === "on" || value === "true" || value === 1) return true;
  if (value === false || value === "off" || value === "false" || value === 0) return false;
  return Boolean(value);
}

export function periodicPins({ settings = {}, now, daily } = {}) {
  const date = toValidDate(now) ?? new Date();
  const showToday = readFlag(settings?.pinToday ?? settings?.["compass-pin-today"], true);
  const showWeek = readFlag(settings?.pinWeek ?? settings?.["compass-pin-week"], false);
  const showMonth = readFlag(settings?.pinMonth ?? settings?.["compass-pin-month"], false);
  const out = [];

  if (showToday) {
    const fallbackUid = `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}-${pad4(date.getFullYear())}`;
    const uid = typeof daily?.uid === "string" && daily.uid ? daily.uid : fallbackUid;
    const title = typeof daily?.title === "string" && daily.title
      ? daily.title
      : formatPeriod(date, "MMMM Do, YYYY");
    out.push({ id: "today", label: "Today", title, uid });
  }
  if (showWeek) {
    out.push({
      id: "week",
      label: "This week",
      title: periodTitle("week", date, settings),
      uid: null,
    });
  }
  if (showMonth) {
    out.push({
      id: "month",
      label: "This month",
      title: periodTitle("month", date, settings),
      uid: null,
    });
  }
  return out;
}

export function movePin(pins, uid, delta) {
  if (!Array.isArray(pins) || !pins.length || typeof uid !== "string" || !uid || !Number.isFinite(delta)) {
    return pins;
  }
  const from = pins.findIndex((pin) => pin?.uid === uid);
  if (from < 0) return pins;
  const to = Math.max(0, Math.min(pins.length - 1, from + Math.trunc(delta)));
  if (to === from) return pins;
  const next = [...pins];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

export function reorderPins(pins, uid, beforeUid) {
  if (!Array.isArray(pins) || !pins.length || typeof uid !== "string" || !uid) {
    return pins;
  }
  const from = pins.findIndex((pin) => pin?.uid === uid);
  if (from < 0) return pins;

  if (beforeUid == null) {
    if (from === pins.length - 1) return pins;
    const next = [...pins];
    const [moved] = next.splice(from, 1);
    next.push(moved);
    return next;
  }

  if (typeof beforeUid !== "string" || !beforeUid || beforeUid === uid) return pins;
  const beforeIndex = pins.findIndex((pin) => pin?.uid === beforeUid);
  if (beforeIndex < 0 || from + 1 === beforeIndex) return pins;

  const next = [...pins];
  const [moved] = next.splice(from, 1);
  const insertAt = from < beforeIndex ? beforeIndex - 1 : beforeIndex;
  next.splice(insertAt, 0, moved);
  return next;
}

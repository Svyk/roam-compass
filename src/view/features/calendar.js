import { formatDayUid, monthGrid, parseDayUid, shiftDayUid } from "../../model/calendar.js";
import { formatPeriod, parsePeriodTitle, periodTitle } from "../../model/periodic.js";

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS_MONDAY = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const WEEKDAYS_SUNDAY = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

function isAltShortcut(event, letter, code) {
  if (!event?.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
  if (event.code === code) return true;
  return typeof event.key === "string" && event.key.toLowerCase() === letter;
}

function clampDayInMonth(year, month, day) {
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return Math.max(1, Math.min(maxDay, day));
}

export function createCalendar(ctx) {
  const hasDom = Boolean(
    ctx?.dom?.root
    && ctx?.dom?.pinRow
    && typeof ctx?.el === "function"
    && typeof ctx?.button === "function"
    && ctx?.lifecycle?.node
    && ctx?.lifecycle?.event,
  );

  let popover = null;
  let triggerBtn = null;
  let viewYear = null;
  let viewMonth = null;
  let activeUid = null;
  let dayStateMap = {};
  let justOpened = false;

  function currentWeekStart() {
    return ctx?.state?.settings?.weekStart === "sunday" ? "sunday" : "monday";
  }

  function isCalendarEnabled() {
    if (ctx?.state?.settings?.calendar === false) return false;
    if (ctx?.host?.can?.write === false && typeof ctx?.host?.hasDailyPages === "function") {
      return ctx.host.hasDailyPages() === true;
    }
    return true;
  }

  function isOpen() {
    return Boolean(popover && !popover.hidden);
  }

  function syncExpanded() {
    const btn = ctx?.dom?.pinRow?.querySelector?.(".compass-calendar-btn") ?? triggerBtn;
    if (btn) btn.setAttribute("aria-expanded", isOpen() ? "true" : "false");
  }

  function focusCalendarButton() {
    const btn = ctx?.dom?.pinRow?.querySelector?.(".compass-calendar-btn") ?? triggerBtn;
    if (btn?.isConnected) btn.focus({ preventScroll: true });
    else ctx?.dom?.stage?.focus?.({ preventScroll: true });
  }

  function close({ restoreFocus = false } = {}) {
    if (!popover || popover.hidden) return;
    popover.hidden = true;
    popover.replaceChildren();
    syncExpanded();
    if (restoreFocus) focusCalendarButton();
  }

  function activateDay(uid) {
    const date = parseDayUid(uid);
    if (!date) return;
    close({ restoreFocus: false });
    const entity = ctx?.host?.entity?.(uid);
    if (entity) {
      ctx?.focusUid?.(entity.uid || uid);
      return;
    }
    if (ctx?.host?.can?.write === false) {
      ctx?.setStatus?.("That day is not included in this export.");
      return;
    }
    const daily = ctx?.host?.dailyPage?.(date) ?? null;
    const title = (typeof daily?.title === "string" && daily.title && daily.title !== uid)
      ? daily.title
      : formatPeriod(date, "MMMM Do, YYYY");
    const pins = ctx?.features?.get?.("pins");
    if (typeof pins?.openTarget === "function") {
      pins.openTarget({
        id: "calendar",
        title,
        explicitUid: uid,
        restoreFocusSelector: ".compass-calendar-btn",
      });
    } else {
      ctx?.focusUid?.(uid);
    }
  }

  function activatePeriod(title, id) {
    if (typeof title !== "string" || !title.trim()) return;
    close({ restoreFocus: false });
    const found = ctx?.host?.pageByTitle?.(title);
    if (found?.uid) {
      ctx?.focusUid?.(found.uid);
      return;
    }
    if (ctx?.host?.can?.write === false) {
      ctx?.setStatus?.("That period is not included in this export.");
      return;
    }
    const pins = ctx?.features?.get?.("pins");
    if (typeof pins?.openTarget === "function") {
      pins.openTarget({
        id,
        title,
        restoreFocusSelector: ".compass-calendar-btn",
      });
    }
  }

  function updateRovingFocus() {
    if (!popover) return;
    for (const btn of popover.querySelectorAll(".compass-cal-day")) {
      btn.tabIndex = btn.dataset.uid === activeUid ? 0 : -1;
    }
    const target = popover.querySelector(`.compass-cal-day[data-uid="${activeUid}"]`);
    target?.focus?.({ preventScroll: true });
  }

  function loadMonth(year, month) {
    if (!popover || !hasDom) return;
    viewYear = year;
    viewMonth = month;
    const settings = ctx?.state?.settings ?? {};
    const weekStart = currentWeekStart();
    const weeks = monthGrid(year, month, { weekStart });
    const uids = [];
    for (const row of weeks) {
      for (const cell of row.days) uids.push(cell.uid);
    }
    dayStateMap = typeof ctx?.host?.dayStates === "function" ? (ctx.host.dayStates(uids) ?? {}) : {};

    const todayUid = formatDayUid(new Date());
    const centeredUid = ctx?.state?.current ?? "";
    const monthDate = new Date(year, month - 1, 1);
    const monthPageTitle = periodTitle("month", monthDate, settings);

    popover.replaceChildren();

    const head = ctx.el("div", "compass-cal-head");
    const nav = ctx.el("div", "compass-cal-nav");
    const prevBtn = ctx.button("compass-cal-prev", "‹", "Previous month");
    const monthBtn = ctx.button("compass-cal-month", `${MONTH_NAMES[month - 1]} ${year}`);
    monthBtn.dataset.monthTitle = monthPageTitle;
    monthBtn.title = monthPageTitle ? `Open ${monthPageTitle}` : `${MONTH_NAMES[month - 1]} ${year}`;
    const nextBtn = ctx.button("compass-cal-next", "›", "Next month");
    nav.append(prevBtn, monthBtn, nextBtn);

    const todayBtn = ctx.button("compass-cal-today", "Today");
    head.append(nav, todayBtn);

    const weekdaysRow = ctx.el("div", "compass-cal-weekdays");
    weekdaysRow.append(ctx.el("span", "compass-cal-wk-head", "Wk"));
    const labels = weekStart === "sunday" ? WEEKDAYS_SUNDAY : WEEKDAYS_MONDAY;
    for (const name of labels) {
      weekdaysRow.append(ctx.el("span", "compass-cal-wd", name));
    }

    const grid = ctx.el("div", "compass-cal-grid");
    grid.setAttribute("role", "grid");

    for (const row of weeks) {
      const rowEl = ctx.el("div", "compass-cal-row");
      rowEl.setAttribute("role", "row");

      const anchor = row.days[weekStart === "sunday" ? 6 : 3];
      const weekPageTitle = periodTitle("week", anchor.date, settings);
      const weekBtn = ctx.button("compass-cal-week", String(row.week));
      weekBtn.dataset.weekTitle = weekPageTitle;
      weekBtn.title = weekPageTitle;
      weekBtn.setAttribute("aria-label", `Week ${row.week}, ${weekPageTitle}`);
      weekBtn.tabIndex = -1;
      rowEl.append(weekBtn);

      for (const cell of row.days) {
        const st = dayStateMap[cell.uid] ?? { content: 0, mentions: 0 };
        const stateKind = st.content > 0 ? "content" : (st.mentions > 0 ? "mentions" : "empty");
        const dayBtn = ctx.button("compass-cal-day");
        dayBtn.dataset.uid = cell.uid;
        dayBtn.dataset.inMonth = cell.inMonth ? "true" : "false";
        dayBtn.dataset.state = stateKind;
        if (cell.uid === todayUid) {
          dayBtn.dataset.today = "true";
          dayBtn.setAttribute("aria-current", "date");
        }
        if (cell.uid === centeredUid) {
          dayBtn.dataset.centered = "true";
        }
        dayBtn.tabIndex = cell.uid === activeUid ? 0 : -1;
        const spokenDate = formatPeriod(cell.date, "MMMM Do, YYYY");
        const stateHint = stateKind === "content" ? ", has notes" : (stateKind === "mentions" ? ", referenced" : "");
        dayBtn.setAttribute("aria-label", `${spokenDate}${stateHint}`);
        dayBtn.title = spokenDate;
        const num = ctx.el("span", "compass-cal-day-num", String(cell.day));
        const dot = ctx.el("span", "compass-cal-dot");
        dot.setAttribute("aria-hidden", "true");
        dayBtn.append(num, dot);
        rowEl.append(dayBtn);
      }

      grid.append(rowEl);
    }

    popover.append(head, weekdaysRow, grid);
  }

  function focusDay(uid) {
    const parsed = parseDayUid(uid);
    if (!parsed) return;
    activeUid = uid;
    const nextYear = parsed.getFullYear();
    const nextMonth = parsed.getMonth() + 1;
    if (nextYear !== viewYear || nextMonth !== viewMonth) {
      loadMonth(nextYear, nextMonth);
    }
    updateRovingFocus();
  }

  function stepMonth(delta) {
    if (!Number.isFinite(delta) || !delta) return;
    const base = parseDayUid(activeUid) ?? new Date();
    const y = viewYear ?? base.getFullYear();
    const m = viewMonth ?? (base.getMonth() + 1);
    const shifted = new Date(y, (m - 1) + Math.trunc(delta), 1);
    const nextYear = shifted.getFullYear();
    const nextMonth = shifted.getMonth() + 1;
    const clampedDay = clampDayInMonth(nextYear, nextMonth, base.getDate());
    activeUid = formatDayUid(new Date(nextYear, nextMonth - 1, clampedDay));
    loadMonth(nextYear, nextMonth);
    updateRovingFocus();
  }

  function goToToday() {
    const today = new Date();
    focusDay(formatDayUid(today));
  }

  function resolveInitialDate(initial) {
    if (initial instanceof Date && !Number.isNaN(initial.getTime())) return initial;
    if (typeof initial === "string") {
      const parsed = parseDayUid(initial);
      if (parsed) return parsed;
    }
    const centeredDay = parseDayUid(ctx?.state?.current);
    if (centeredDay) return centeredDay;
    const centerTitle = ctx?.state?.hood?.center?.title;
    const period = parsePeriodTitle(centerTitle, ctx?.state?.settings ?? {});
    if (period?.kind === "month") return new Date(period.year, period.month - 1, 1);
    return new Date();
  }

  function open(initial = null) {
    if (!popover || !hasDom) return;
    ctx?.hideFloating?.();
    ctx?.features?.get?.("trail")?.close?.();
    const date = resolveInitialDate(initial);
    activeUid = formatDayUid(date);
    loadMonth(date.getFullYear(), date.getMonth() + 1);

    const anchorEl = ctx.dom.pinRow.querySelector(".compass-calendar-btn")
      ?? (!ctx.dom.pinRow.hidden ? ctx.dom.pinRow : ctx.dom.bar);
    const rect = anchorEl.getBoundingClientRect();
    ctx.placeFloating(popover, rect.left, rect.bottom);
    syncExpanded();
    justOpened = true;
    Promise.resolve().then(() => { justOpened = false; });
    updateRovingFocus();
  }

  function mountTrigger(pinRow = ctx?.dom?.pinRow) {
    if (!pinRow || !hasDom) return;
    for (const old of pinRow.querySelectorAll(".compass-calendar-btn")) old.remove();
    triggerBtn = null;
    if (!isCalendarEnabled()) {
      close({ restoreFocus: false });
      pinRow.hidden = pinRow.childElementCount === 0;
      return;
    }
    const btn = typeof ctx.iconButton === "function"
      ? ctx.iconButton("compass-calendar-btn", "calendar", "Calendar")
      : (() => {
        const b = ctx.button("compass-calendar-btn", "", "Calendar");
        const icon = ctx.el("span", "bp3-icon bp3-icon-calendar");
        icon.setAttribute("aria-hidden", "true");
        b.append(icon);
        return b;
      })();
    btn.title = "Calendar (Alt+C)";
    btn.setAttribute("aria-label", "Calendar");
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", isOpen() ? "true" : "false");
    triggerBtn = btn;
    pinRow.prepend(btn);
    pinRow.hidden = false;
  }

  if (hasDom) {
    popover = ctx.el("div", "compass-calendar-pop compass-panel");
    popover.hidden = true;
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", "Calendar");
    ctx.lifecycle.node(popover, ctx.dom.root);

    ctx.lifecycle.event(ctx.dom.pinRow, "click", (event) => {
      const btn = event.target.closest?.(".compass-calendar-btn");
      if (!btn) return;
      event.preventDefault();
      event.stopPropagation();
      if (isOpen()) close({ restoreFocus: true });
      else open();
    }, true);

    ctx.lifecycle.event(popover, "click", (event) => {
      const prev = event.target.closest?.(".compass-cal-prev");
      if (prev) {
        event.preventDefault();
        event.stopPropagation();
        stepMonth(-1);
        return;
      }
      const next = event.target.closest?.(".compass-cal-next");
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        stepMonth(1);
        return;
      }
      const today = event.target.closest?.(".compass-cal-today");
      if (today) {
        event.preventDefault();
        event.stopPropagation();
        goToToday();
        return;
      }
      const month = event.target.closest?.(".compass-cal-month");
      if (month?.dataset?.monthTitle) {
        event.preventDefault();
        event.stopPropagation();
        activatePeriod(month.dataset.monthTitle, "calendar-month");
        return;
      }
      const week = event.target.closest?.(".compass-cal-week");
      if (week?.dataset?.weekTitle) {
        event.preventDefault();
        event.stopPropagation();
        activatePeriod(week.dataset.weekTitle, "calendar-week");
        return;
      }
      const day = event.target.closest?.(".compass-cal-day");
      if (day?.dataset?.uid) {
        event.preventDefault();
        event.stopPropagation();
        activateDay(day.dataset.uid);
      }
    });

    ctx.lifecycle.event(popover, "keydown", (event) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        const nextUid = shiftDayUid(activeUid, -1);
        if (nextUid) focusDay(nextUid);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        const nextUid = shiftDayUid(activeUid, 1);
        if (nextUid) focusDay(nextUid);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        const nextUid = shiftDayUid(activeUid, -7);
        if (nextUid) focusDay(nextUid);
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        const nextUid = shiftDayUid(activeUid, 7);
        if (nextUid) focusDay(nextUid);
        return;
      }
      if (event.key === "PageUp") {
        event.preventDefault();
        event.stopPropagation();
        stepMonth(-1);
        return;
      }
      if (event.key === "PageDown") {
        event.preventDefault();
        event.stopPropagation();
        stepMonth(1);
        return;
      }
      if (event.key === "Home") {
        event.preventDefault();
        event.stopPropagation();
        goToToday();
        return;
      }
      if (event.key === "Enter") {
        const day = event.target.closest?.(".compass-cal-day");
        if (day?.dataset?.uid) {
          event.preventDefault();
          event.stopPropagation();
          activateDay(day.dataset.uid);
          return;
        }
        const week = event.target.closest?.(".compass-cal-week");
        if (week?.dataset?.weekTitle) {
          event.preventDefault();
          event.stopPropagation();
          activatePeriod(week.dataset.weekTitle, "calendar-week");
          return;
        }
        const month = event.target.closest?.(".compass-cal-month");
        if (month?.dataset?.monthTitle) {
          event.preventDefault();
          event.stopPropagation();
          activatePeriod(month.dataset.monthTitle, "calendar-month");
          return;
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close({ restoreFocus: true });
      }
    });

    const onOutside = (event) => {
      if (!isOpen() || justOpened) return;
      const target = event.target;
      if (popover.contains(target) || target?.closest?.(".compass-calendar-btn")) return;
      close({ restoreFocus: false });
    };
    const doc = globalThis.document ?? ctx.dom.root;
    ctx.lifecycle.event(doc, "pointerdown", onOutside);
    ctx.lifecycle.event(doc, "click", onOutside);
    ctx.lifecycle.event(ctx.dom.root, "focusin", (event) => {
      if (!isOpen() || justOpened) return;
      const target = event.target;
      if (popover.contains(target) || target?.closest?.(".compass-calendar-btn")) return;
      close({ restoreFocus: false });
    });
  }

  function nodeMenu(uid, node) {
    if (ctx?.host?.can?.write === false) return [];
    const add = ctx?.features?.get?.("add");
    if (typeof add?.open !== "function") return [];
    if (!parseDayUid(uid)) return [];
    if (node) {
      if (node.kind !== "page") return [];
    } else if (ctx?.state?.hood?.center?.kind && ctx.state.hood.center.kind !== "page") {
      return [];
    }
    const title = node?.title
      ?? (uid === ctx?.state?.hood?.center?.uid ? ctx.state.hood.center.title : null)
      ?? ctx?.titleOf?.(uid)
      ?? uid;
    const owner = { uid, kind: "page", title };

    let prevTarget = null;
    let nextTarget = null;
    if (uid === ctx?.state?.current && ctx?.state?.snapshot?.days) {
      prevTarget = ctx.state.snapshot.days.previousWithContent ?? null;
      nextTarget = ctx.state.snapshot.days.nextWithContent ?? null;
    } else {
      prevTarget = ctx?.host?.nearestDay?.(uid, "previous") ?? null;
      nextTarget = ctx?.host?.nearestDay?.(uid, "next") ?? null;
    }

    const items = [];
    if (prevTarget?.uid) {
      const target = { uid: prevTarget.uid, kind: "page", title: prevTarget.title || prevTarget.uid };
      items.push({
        title: "Link to previous day with notes…",
        run: () => add.open({ owner, target, side: "west" }),
      });
    }
    if (nextTarget?.uid) {
      const target = { uid: nextTarget.uid, kind: "page", title: nextTarget.title || nextTarget.uid };
      items.push({
        title: "Link to next day with notes…",
        run: () => add.open({ owner, target, side: "east" }),
      });
    }
    return items;
  }

  return {
    name: "calendar",

    open,
    close,
    isOpen,
    stepMonth,
    goToToday,

    afterPins({ pinRow } = {}) {
      mountTrigger(pinRow);
    },

    onSettings() {
      mountTrigger();
    },

    onClose() {
      close({ restoreFocus: false });
    },

    onNavigate({ changed } = {}) {
      if (changed) close({ restoreFocus: false });
    },

    onEscape() {
      if (isOpen()) {
        close({ restoreFocus: true });
        return true;
      }
      return false;
    },

    onKey(event) {
      if (isAltShortcut(event, "c", "KeyC")) {
        if (isOpen()) close({ restoreFocus: true });
        else open();
        return true;
      }
      if (isOpen()) {
        if (event.key === "Tab" || event.key === "Enter" || event.key === " ") return false;
        return true;
      }
      return false;
    },

    nodeMenu,

    commands() {
      return [
        { id: "calendar-open", title: "Open calendar", hint: "Alt+C", run: () => open() },
      ];
    },
  };
}

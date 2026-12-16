function counts(h) {
  const c = h.harness.host.roamApi.counts;
  return { q: c.q, pull: c.pull, pull_many: c.pull_many };
}

async function openIn(h, view, uid) {
  await h.features("views").set(view);
  await h.wait(120);
  h.harness.host.roamApi.resetCounts();
  await h.open(uid);
  return counts(h);
}

function within(h, label, actual, cap) {
  for (const key of ["q", "pull", "pull_many"]) {
    h.assert(actual[key] <= cap[key], `${label}: ${key} stays at or below ${cap[key]} (got ${actual[key]})`);
  }
}

// Ceilings measured on the merged tree; the pre-merge tree ran 6 or 7 queries on each of these opens.
const CAPS = {
  default: {
    compass: { q: 4, pull: 5, pull_many: 11 },
    daily: { q: 4, pull: 5, pull_many: 8 },
    mindmap: { q: 23, pull: 21, pull_many: 46 },
    facets: { q: 4, pull: 3, pull_many: 11 },
  },
  harcs: {
    compass: { q: 4, pull: 5, pull_many: 9 },
    daily: { q: 4, pull: 5, pull_many: 8 },
    mindmap: { q: 23, pull: 21, pull_many: 36 },
    facets: { q: 4, pull: 3, pull_many: 9 },
  },
};

export const SCENARIOS = {
  async reads(h) {
    const caps = h.harness.host.roamApi.harcs ? CAPS.harcs : CAPS.default;

    // 1. A full open of each view stays inside the measured call ceiling and never scans on open.
    await h.open("p-beta");
    within(h, "Compass open", await openIn(h, "compass", "p-alpha"), caps.compass);
    within(h, "daily page open", await openIn(h, "compass", "03-18-2026"), caps.daily);
    await h.setting("crossLinks", true);
    within(h, "Mind Map open with cross-links", await openIn(h, "mindmap", "p-alpha"), caps.mindmap);
    within(h, "Facets open", await openIn(h, "facets", "p-alpha"), caps.facets);
    await h.features("views").set("compass");
    await h.wait(120);
    await h.open("p-alpha");

    // 2. Moving the selection with the keyboard reads at most once, after the delay, and never per step.
    h.features("busy").clearCountsCache();
    const targets = h.qa(".compass-node:not(.compass-node-center)").filter((el) => el.dataset.kind !== "group").slice(0, 8);
    h.assert(targets.length >= 6, "at least six nodes to move the selection across");
    h.harness.host.roamApi.resetCounts();
    for (const el of targets) {
      el.focus();
      await h.wait(25);
    }
    h.equal(counts(h).pull, 0, "moving the selection across eight nodes makes no read before the delay");
    await h.wait(480);
    h.assert(counts(h).pull <= 1, `only the node that keeps the selection is read (got ${counts(h).pull})`);
    h.equal(counts(h).q, 0, "selection counts run no query");

    // 3. The trail strip looks up at most 24 pages and keeps its lookups for re-renders.
    const trail = h.features("trail");
    const visitable = h.harness.graph.pages.map((page) => page.uid).filter((uid) => uid !== "p-alpha");
    const hostApi = h.harness.host;
    const realEntity = hostApi.entity;
    const entityUids = new Set();
    hostApi.entity = (uid, ...rest) => { entityUids.add(uid); return realEntity.call(hostApi, uid, ...rest); };
    try {
      for (const uid of visitable.slice(0, 30)) {
        h.harness.overlay.focusUid(uid);
        await h.wait(40);
      }
    } finally {
      hostApi.entity = realEntity;
    }
    h.assert(trail.uniqueEntries().length > 24, "the trail holds more than 24 pages");
    h.assert(h.qa(".compass-trail-strip-item").length <= 24, "the strip draws at most 24 items");
    const more = h.q(".compass-trail-strip-more:not([hidden])");
    h.assert(Boolean(more), "the strip offers +N for the rest");
    h.equal(Number(more.textContent.replace("+", "")), trail.uniqueEntries().length - h.qa(".compass-trail-strip-item").length, "+N counts every page the strip does not draw");
    entityUids.clear();
    hostApi.entity = (uid, ...rest) => { entityUids.add(uid); return realEntity.call(hostApi, uid, ...rest); };
    try {
      h.harness.overlay.focusUid(visitable[30] ?? visitable[0]);
      await h.wait(40);
    } finally {
      hostApi.entity = realEntity;
    }
    h.assert(entityUids.size <= 3, `one more navigation looks up only the new trail page, not the whole strip (got ${entityUids.size})`);
    h.harness.host.roamApi.resetCounts();
    for (let i = 0; i < 5; i += 1) trail.onSettings();
    h.equal(counts(h).pull, 0, "re-rendering the strip makes no page lookup while the lookups are fresh");
  },
};

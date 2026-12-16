import assert from "node:assert/strict";
import { test } from "node:test";

import { assembleHtml, buildPack, extractGraphFromSnapshots } from "../src/model/export-pack.js";
import { createStaticHost } from "../src/viewer/static-host.js";

function block(uid, string, children) {
  return { uid, string, ...(children ? { children } : {}) };
}

function page(uid, title, outline = [], extra = {}) {
  return {
    center: { uid, title, kind: "page" },
    out: [], in: [], outline, mentions: [], ...extra,
  };
}

// Alpha (pa) and Beta (pb) are exported; Gamma (pg) is collected but not ticked.
function run({ alpha = {}, beta = {}, gamma = {}, attrs = {}, settings = {}, allowed = [], options = {}, extra = [], includedUids } = {}) {
  const snapshots = new Map([
    ["pa", page("pa", "Alpha ZQXA", alpha.outline ?? [], alpha)],
    ["pb", page("pb", "Beta ZQXB", beta.outline ?? [], beta)],
    ["pg", page("pg", "Gamma ZQXG", gamma.outline ?? [block("o-g", "Gamma body ZQXGBODY")], gamma)],
    ...extra.map((snap) => [snap.center.uid, snap]),
  ]);
  const graph = extractGraphFromSnapshots({ snapshots, pageAttributes: attrs, settings });
  const keep = includedUids ?? new Set(["pa", "pb", ...extra.map((snap) => snap.center.uid)]);
  const pack = buildPack({
    pages: graph.pages.map((p) => ({ ...p, included: keep.has(p.uid) })),
    relations: graph.relations,
    settings,
    options: {
      startUid: "pa",
      includeText: true,
      includeDaily: true,
      allowedAttributes: allowed,
      excludedPages: graph.excludedPages,
      ...options,
    },
  });
  const html = assembleHtml({ pack, viewerJs: "/*viewer*/", viewerCss: "/*css*/" });
  return { html, pack, graph };
}

function friend(source, values, labels = []) {
  return { attribute: "Friend", source, values, labels };
}

test("finding 1: the text of a label whose attribute is not ticked stays out, and the attribute is listed for ticking", () => {
  const alpha = {
    out: [friend(block("o-fr", "Friend:: [[Beta ZQXB]]"), [{ uid: "pb", title: "Beta ZQXB" }],
      [{ attribute: "ZQXNOTE", text: "ZQXLABELTEXT" }])],
  };
  const off = run({ alpha });
  assert.equal(off.html.includes("ZQXLABELTEXT"), false);
  assert.equal(off.html.includes("ZQXNOTE"), false);
  assert.ok(off.graph.attributes.includes("ZQXNOTE"), "step 2 lists the label attribute");
  assert.equal(off.pack.relations.length, 1, "the relation itself stays");
  const on = run({ alpha, allowed: ["ZQXNOTE"] });
  assert.ok(on.html.includes("ZQXLABELTEXT"));
});

test("finding 2: an unticked bare attribute does not export its child blocks", () => {
  const outline = [
    block("o-st", "ZQXSTATUS::", [block("o-st-c", "ZQXSTATUSCHILD")]),
    block("o-fr", "ZQXFRIENDS::", [block("o-fr-c", "[[Beta ZQXB]]")]),
    block("o-gr", "ZQXGROUP::", [block("o-gr-c", "[[Gamma ZQXG]]")]),
  ];
  const off = run({ alpha: { outline } });
  assert.equal(off.html.includes("ZQXSTATUSCHILD"), false);
  assert.equal(off.html.includes("ZQXSTATUS"), false);
  assert.equal(off.html.includes("Gamma ZQXG"), false, "a bare attribute that points at an unticked page keeps no trace of that page");
  assert.ok(off.html.includes("ZQXFRIENDS"), "a bare attribute whose values are included pages stays");
  const on = run({ alpha: { outline }, allowed: ["ZQXSTATUS"] });
  assert.ok(on.html.includes("ZQXSTATUSCHILD"));
});

const ADDRESSES = [
  "https://roamresearch.com/#/app/zqxgraph/page/ZQXUIDONE",
  "roamresearch.com/#/offline/zqxgraph/page/ZQXUIDTWO",
  "https://roamresearch.com/#/app/zqxgraph",
  "www.roamresearch.com/#/app/zqxgraph/page/ZQXUIDTHREE",
  "[see this](https://roamresearch.com/#/app/zqxgraph/page/ZQXUIDFOUR)",
];

test("finding 3: a pasted Roam address is replaced in block text, text values, labels and the title", () => {
  const outline = ADDRESSES.map((address, i) => block(`o-a${i}`, `look ${address} end`));
  const result = run({
    alpha: {
      outline,
      out: [friend(block("o-fr", "Friend:: [[Beta ZQXB]]"), [{ uid: "pb", title: "Beta ZQXB" }],
        [{ attribute: "ZQXNOTE", text: `label ${ADDRESSES[0]}` }])],
    },
    attrs: { pa: { zqxtext: { name: "ZQXTEXT", values: [{ text: `val ${ADDRESSES[1]}` }] } } },
    allowed: ["ZQXNOTE", "ZQXTEXT"],
    options: { title: `Map ${ADDRESSES[2]}` },
  });
  for (const needle of ["zqxgraph", "ZQXUID", "roamresearch"]) {
    assert.equal(result.html.includes(needle), false, `${needle} must not be in the file`);
  }
  assert.equal(result.pack.pages[0].outline[0].string, "look (not included) end");
  assert.equal(result.pack.reader.title, "Map (not included)");
});

test("finding 6: a link whose source block sits under a block that is not exported is not a relation", () => {
  const alphaOutline = [
    block("o-sec", "ZQXSECRET:: private", [block("o-sec-c", "ZQXHIDDENKID about [[Beta ZQXB]]")]),
    block("o-plain", "Plain"),
  ];
  const betaMentions = [
    { uid: "o-sec-c", string: "ZQXHIDDENKID about [[Beta ZQXB]]", page: { uid: "pa", title: "Alpha ZQXA" }, refs: [] },
    { uid: "o-bt", string: "BT_attrProject:: see [[Beta ZQXB]]", page: { uid: "pa", title: "Alpha ZQXA" }, refs: [] },
    { uid: "o-st", string: "ZQXSTATUSTEXT:: see [[Beta ZQXB]]", page: { uid: "pa", title: "Alpha ZQXA" }, refs: [] },
  ];
  const result = run({
    alpha: { outline: alphaOutline },
    beta: { mentions: betaMentions },
    settings: { model: { hidden: "Hidden, ZQXSECRET" } },
  });
  assert.deepEqual(result.pack.relations, []);
  for (const needle of ["o-sec-c", "o-bt", "o-st", "ZQXHIDDENKID", "ZQXSECRET"]) {
    assert.equal(result.html.includes(needle), false, `${needle} must not be in the file`);
  }
  const ticked = run({
    alpha: { outline: alphaOutline },
    beta: { mentions: [betaMentions[2]] },
    allowed: ["ZQXSTATUSTEXT"],
  });
  assert.equal(ticked.pack.relations.length, 1, "a ticked text attribute keeps its link");
});

test("finding 7: a block reference to a dropped block becomes (not included), and no relation names it", () => {
  const outline = [
    block("o-ref", "see ((o-hid-c)) and ((o-ok)) and ((o-ghost))"),
    block("o-hid", "ZQXHID:: private", [block("o-hid-c", "inside [[Beta ZQXB]]")]),
    block("o-ok", "kept block"),
  ];
  const result = run({
    alpha: { outline },
    beta: { mentions: [{ uid: "o-hid-c", string: "inside [[Beta ZQXB]]", page: { uid: "pa", title: "Alpha ZQXA" }, refs: [] }] },
    settings: { model: { hidden: "Hidden, ZQXHID" } },
  });
  assert.equal(result.pack.pages[0].outline[0].string, "see (not included) and ((o-ok)) and (not included)");
  assert.equal(result.html.includes("o-hid-c"), false);
  assert.deepEqual(result.pack.relations.filter((r) => r.sourceUid === "o-hid-c"), []);
});

test("finding 8: a type that is a reference to an unticked page stays as plain text for the page, its style and its hue", () => {
  const person = page("pperson", "Person ZQXTYPE", [block("o-p", "ZQXPERSONBODY")]);
  const result = run({
    alpha: {
      out: [{
        attribute: "Type",
        source: block("o-t", "Type:: [[Person ZQXTYPE]]"),
        values: [{ uid: "pperson", title: "Person ZQXTYPE" }],
        labels: [],
      }],
    },
    attrs: { pa: { type: { name: "Type", values: [{ uid: "pperson", title: "Person ZQXTYPE" }] } } },
    settings: { typeAttribute: "Type", typeStyles: JSON.stringify({ version: 1, types: { "person zqxtype": { hue: "blue" } } }) },
    extra: [person],
    includedUids: new Set(["pa", "pb"]),
  });
  assert.equal(result.pack.pages.find((p) => p.uid === "pa").type, "Person ZQXTYPE");
  assert.deepEqual(Object.keys(result.pack.settings.typeStyles.types), ["person zqxtype"]);
  assert.equal(result.html.includes("pperson"), false, "no uid of the type page");
  assert.equal(result.html.includes("ZQXPERSONBODY"), false, "no outline of the type page");
  assert.deepEqual(result.pack.relations, [], "no relation to the type page");
});

test("finding 11: a reference inside inline code or a code block is scrubbed like one outside code", () => {
  const outline = [
    block("o-c", "inline `[[ZQXCODETITLE]]` and `((zqxcodeuid))` and `[[Beta ZQXB]]`"),
    block("o-f", "```\nline [[ZQXFENCETITLE]]\n((zqxfenceuid)) `tick` [[Beta ZQXB]]\n```"),
  ];
  const result = run({ alpha: { outline } });
  for (const needle of ["ZQXCODETITLE", "zqxcodeuid", "ZQXFENCETITLE", "zqxfenceuid"]) {
    assert.equal(result.html.includes(needle), false, `${needle} must not be in the file`);
  }
  assert.equal(
    result.pack.pages[0].outline[0].string,
    "inline `(not included)` and `(not included)` and `[[Beta ZQXB]]`",
  );
  assert.equal(
    result.pack.pages[0].outline[1].string,
    "```\nline (not included)\n(not included) `tick` [[Beta ZQXB]]\n```",
  );
});

test("finding 12: an upload link with no scheme is replaced", () => {
  const bare = "firebasestorage.googleapis.com/v0/b/zqxb.appspot.com/o/imgs%2Fapp%2FZQXSCHEMELESS%2Fa.png?alt=media&token=ZQXTOK";
  const outline = [block("o-1", `shot ${bare} end`), block("o-2", `![x](${bare})`)];
  const result = run({ alpha: { outline } });
  assert.equal(result.html.includes("ZQXSCHEMELESS"), false);
  assert.equal(result.html.includes("firebasestorage"), false);
  assert.equal(result.pack.pages[0].outline[0].string, "shot (file not included) end");
  assert.equal(result.pack.pages[0].outline[1].string, "(file not included)");
});

test("finding 13: week and month formats are the built-in ones unless a daily, week or month page is exported", () => {
  const settings = { model: { weekFormat: "[ZQXWEEKWORD]-WW", monthFormat: "[ZQXMONTHWORD] MM" } };
  const none = run({ settings });
  assert.equal(none.pack.settings.weekFormat, "YYYY-[W]WW");
  assert.equal(none.pack.settings.monthFormat, "MMMM YYYY");
  assert.equal(none.html.includes("ZQXWEEKWORD"), false);
  assert.equal(none.html.includes("ZQXMONTHWORD"), false);

  const dailyOff = run({
    settings,
    extra: [page("12-15-2026", "December 15th, 2026")],
    includedUids: new Set(["pa", "pb"]),
  });
  assert.equal(dailyOff.html.includes("ZQXWEEKWORD"), false, "a daily page that is not ticked does not count");

  const daily = run({ settings, extra: [page("12-15-2026", "December 15th, 2026")] });
  assert.equal(daily.pack.settings.weekFormat, "[ZQXWEEKWORD]-WW");
  assert.equal(daily.pack.settings.monthFormat, "[ZQXMONTHWORD] MM");

  const weekly = run({
    settings: { model: { weekFormat: "gggg-[ZQXW]WW" } },
    extra: [page("pw", "2026-ZQXW12")],
  });
  assert.equal(weekly.pack.settings.weekFormat, "gggg-[ZQXW]WW", "an exported week page needs its pattern");
});

// Shapes the review found correct; they are held here so they stay correct.

test("embeds, embed-path, alias links, hashtags and nested references to an unticked page are scrubbed", () => {
  const outline = [
    block("o-1", "{{[[embed]]: ((o-gone))}}"),
    block("o-2", "{{embed-path: ((o-gone))}}"),
    block("o-3", "[label ZQXALIASLABEL]([[Gamma ZQXG]])"),
    block("o-4", "[label](((o-gone)))"),
    block("o-5", "tag #[[Gamma ZQXG]] and #ZQXGTAG and #[[ZQXHASHSPACED TAG]]"),
    block("o-6", "nested [[wrap [[Gamma ZQXG]] more]]"),
    block("o-7", "{{[[embed]]: [[Gamma ZQXG]]}}"),
  ];
  const result = run({
    alpha: { outline },
    gamma: { outline: [block("o-gone", "ZQXGONEBODY")] },
    options: { excludedPages: [{ uid: "pzqxgtag", title: "ZQXGTAG" }, { uid: "pzqxhash", title: "ZQXHASHSPACED TAG" }] },
  });
  for (const needle of ["Gamma ZQXG", "ZQXGTAG", "ZQXHASHSPACED", "o-gone", "ZQXGONEBODY", "wrap"]) {
    assert.equal(result.html.includes(needle), false, `${needle} must not be in the file`);
  }
});

test("Aliases and roam/meta blocks with child values are dropped whole", () => {
  const outline = [
    block("o-al", "Aliases::", [block("o-al-c", "ZQXALIASVALUE")]),
    block("o-al2", "Aliases:: ZQXALIASTAIL"),
    block("o-rm", "roam/meta::", [block("o-rm-c", "ZQXMETAVALUE")]),
    block("o-ok", "stays"),
  ];
  const result = run({ alpha: { outline } });
  for (const needle of ["ZQXALIASVALUE", "ZQXALIASTAIL", "ZQXMETAVALUE", "Aliases", "roam/meta"]) {
    assert.equal(result.html.includes(needle), false, `${needle} must not be in the file`);
  }
  assert.ok(result.html.includes("stays"));
});

test("script and comment closers and U+2028 in titles and text cannot break out of the file", () => {
  const hostile = "ZQX</script><!--\u2028\u2029</style>";
  const result = run({
    alpha: { outline: [block("o-h", `text ${hostile}`)] },
    options: { title: `Title ${hostile}` },
    beta: { center: { uid: "pb", title: `Beta ${hostile}`, kind: "page" } },
  });
  const { html } = result;
  assert.equal(html.includes("<!--"), false);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 2, "only the two closers the file writes itself");
  assert.equal((html.match(/<\/style>/g) ?? []).length, 1);
  const json = html.match(/<script id="compass-pack" type="application\/json">([\s\S]*?)<\/script>/)[1];
  assert.equal(/[\u2028\u2029<]/.test(json), false, "the data block holds no line separator and no angle bracket");
  assert.equal(JSON.parse(json).pages[0].outline[0].string, `text ${hostile}`);
});

test("daily pages stay out when daily export is off, with their title and outline", () => {
  const daily = page("12-15-2026", "December 15th, 2026", [block("o-d", "ZQXDAILYBODY")]);
  const result = run({
    alpha: { outline: [block("o-a", "met on [[December 15th, 2026]] ((o-d))")] },
    extra: [daily],
    options: { includeDaily: false },
  });
  assert.equal(result.html.includes("December 15th"), false);
  assert.equal(result.html.includes("ZQXDAILYBODY"), false);
  assert.equal(result.html.includes("12-15-2026"), false);
  assert.equal(result.pack.pages.some((p) => p.uid === "12-15-2026"), false);
});

test("the reader's host answers no to every capability", () => {
  const { pack } = run();
  const host = createStaticHost(pack);
  const flags = Object.entries(host.can);
  assert.ok(flags.length > 0);
  for (const [name, value] of flags) assert.equal(value, false, `host.can.${name}`);
});

function bareFriend(children, outlineExtra = []) {
  const src = block("o-fr", "Friend::", children);
  return {
    alpha: { outline: [src, ...outlineExtra], out: [friend(src, [
      { uid: "pb", title: "Beta ZQXB", source: children[0] },
      { uid: "pz", title: "Zed ZQXZ", source: children[1] },
    ])] },
    zed: page("pz", "Zed ZQXZ", [block("o-z", "Zed body ZQXZBODY")]),
  };
}

function typedFriend(pack) {
  return pack.relations.filter((r) => r.kind === "typed" && r.attribute === "Friend" && r.from === "pa" && r.to === "pb");
}

test("follow-up a: a bare relation with one value outside the export keeps the typed relation and scrubs the other value", () => {
  const { alpha, zed } = bareFriend([block("o-fr-b", "[[Beta ZQXB]]"), block("o-fr-z", "[[Zed ZQXZ]]")]);
  for (const includeText of [false, true]) {
    const r = run({ alpha, options: { includeText }, includedUids: new Set(["pa", "pb"]), extra: [zed] });
    assert.equal(typedFriend(r.pack).length, 1, `typed relation kept, text ${includeText}`);
    const json = JSON.stringify(r.pack);
    assert.equal(json.includes("ZQXZ"), false);
    assert.equal(json.includes('"pz"'), false);
    if (includeText) {
      const pa = r.pack.pages.find((p) => p.uid === "pa");
      const fr = pa.outline.find((b) => b.string === "Friend::");
      assert.ok(fr, "Friend:: stays in the outline");
      assert.deepEqual(fr.children.map((c) => c.string), ["[[Beta ZQXB]]", "(not included)"]);
    }
  }
});

test("follow-up b: a bare relation with a prose child keeps the typed relation but not the block or the prose when Friend is not ticked", () => {
  const { alpha } = bareFriend([block("o-fr-b", "[[Beta ZQXB]]"), block("o-fr-p", "met at the conference ZQXPROSE")]);
  alpha.out[0].values.pop();
  const r = run({ alpha, includedUids: new Set(["pa", "pb"]) });
  assert.equal(typedFriend(r.pack).length, 1);
  const json = JSON.stringify(r.pack);
  assert.equal(json.includes("ZQXPROSE"), false);
  assert.equal(json.includes("Friend::"), false);
  assert.equal(r.pack.pages.find((p) => p.uid === "pa").outline, undefined);
});

test("follow-up b2: a plain link taken from the dropped prose child is still dropped", () => {
  const { alpha } = bareFriend([block("o-fr-b", "[[Beta ZQXB]]"), block("o-fr-p", "met [[Beta ZQXB]] at the conference")]);
  alpha.out[0].values.pop();
  alpha.mentions = [];
  const r = run({ alpha, includedUids: new Set(["pa", "pb"]) });
  assert.equal(typedFriend(r.pack).length, 1);
  assert.equal(r.pack.relations.filter((x) => x.kind === "link" && x.sourceUid === "o-fr-p").length, 0);
});

test("follow-up c: with Friend ticked the block and the prose are exported", () => {
  const { alpha } = bareFriend([block("o-fr-b", "[[Beta ZQXB]]"), block("o-fr-p", "met at the conference ZQXPROSE")]);
  alpha.out[0].values.pop();
  const r = run({ alpha, allowed: ["Friend"], includedUids: new Set(["pa", "pb"]) });
  assert.equal(typedFriend(r.pack).length, 1);
  const json = JSON.stringify(r.pack);
  assert.ok(json.includes("ZQXPROSE"));
  assert.ok(json.includes("Friend::"));
});

test("follow-up d: a bare text attribute with only prose children stays withheld", () => {
  const outline = [block("o-st", "ZQXSTATUS::", [block("o-st-c", "ZQXSTATUSCHILD")])];
  const r = run({ alpha: { outline } });
  assert.equal(r.html.includes("ZQXSTATUSCHILD"), false);
});

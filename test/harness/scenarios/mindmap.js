function findNodeByTitle(h, title) {
  return h.qa(".compass-mindmap .compass-node").find((el) => (
    el.querySelector(".compass-node-title")?.textContent?.trim() === title
  )) ?? null;
}

function drawnTitles(h) {
  return h.qa(".compass-mindmap .compass-node .compass-node-title").map((el) => el.textContent.trim());
}

export const SCENARIOS = {
  async mindmap(h) {
    await h.features("views").set("mindmap");
    await h.open("p-alpha");

    h.equal(h.text(".compass-mindmap .compass-node-center .compass-node-title"), "Project Alpha", "root is Project Alpha");

    const initial = drawnTitles(h);
    for (const expected of ["Task One", "Task Two", "Task Three", "Subtask A", "Subtask B"]) {
      h.assert(initial.includes(expected), `${expected} is drawn initially`);
    }
    h.assert(!initial.includes("Detail A1"), "Detail A1 is not drawn before expanding Subtask A");
    h.noOverlap(".compass-node");

    // Hide here on the center applies below the first generation too.
    await h.features("busy").hideHere("p-subtask-a");
    await h.wait(300);
    h.assert(!drawnTitles(h).includes("Subtask A"), "Subtask A hidden on the center is not drawn under Task One");
    h.assert(drawnTitles(h).includes("Subtask B"), "its sibling Subtask B stays");
    await h.features("busy").unhideHere("p-subtask-a");
    await h.wait(300);
    h.assert(drawnTitles(h).includes("Subtask A"), "Subtask A is drawn again after Show");

    const subtaskA = findNodeByTitle(h, "Subtask A");
    const subtaskAChevron = subtaskA?.querySelector(".compass-mm-chevron");
    h.assert(Boolean(subtaskAChevron), "Subtask A has a chevron");
    h.click(subtaskAChevron);
    await h.wait(60);

    h.assert(drawnTitles(h).includes("Detail A1"), "Detail A1 appears after clicking Subtask A chevron");
    h.noOverlap(".compass-node");

    const taskOne = findNodeByTitle(h, "Task One");
    const taskOneChevron = taskOne?.querySelector(".compass-mm-chevron");
    h.assert(Boolean(taskOneChevron), "Task One has a chevron");
    h.click(taskOneChevron);
    await h.wait(60);

    const afterFold = drawnTitles(h);
    for (const gone of ["Subtask A", "Subtask B", "Detail A1"]) {
      h.assert(!afterFold.includes(gone), `${gone} is gone after folding Task One`);
    }

    const programs = findNodeByTitle(h, "Programs");
    h.assert(Boolean(programs), "Programs is drawn");
    const rootRect = h.rect(".compass-mindmap .compass-node-center");
    const programsRect = h.rect(programs);
    h.assert(programsRect.bottom < rootRect.top, "Programs is drawn above the root");

    h.noOverlap(".compass-node");
  },

  async "mindmap-root"(h) {
    await h.features("views").set("mindmap");
    await h.open("p-alpha");

    const taskOne = findNodeByTitle(h, "Task One");
    h.assert(Boolean(taskOne), "Task One exists in Mind Map");
    h.click(taskOne);
    await h.wait(550);

    h.equal(h.text(".compass-mindmap .compass-node-center .compass-node-title"), "Task One", "Task One becomes the root");
    const alphaParent = findNodeByTitle(h, "Project Alpha");
    h.assert(Boolean(alphaParent), "Project Alpha is drawn");
    h.equal(alphaParent.dataset.zone, "north", "Project Alpha has zone north");
    const rootRect = h.rect(".compass-mindmap .compass-node-center");
    const alphaRect = h.rect(alphaParent);
    h.assert(alphaRect.bottom < rootRect.top, "Project Alpha sits above Task One");
    h.noOverlap(".compass-node");
  },

  async "mindmap-balanced"(h) {
    await h.features("views").set("mindmap");
    await h.setting("compass-mindmap-direction", "balanced");
    await h.open("p-alpha");

    const rootRect = h.rect(".compass-mindmap .compass-node-center");
    const others = h.qa(".compass-mindmap .compass-node:not(.compass-node-center)");
    const leftSide = others.filter((el) => h.rect(el).right < rootRect.left);
    const rightSide = others.filter((el) => h.rect(el).left > rootRect.right);
    h.assert(leftSide.length >= 1, `nodes exist left of the root (got ${leftSide.length})`);
    h.assert(rightSide.length >= 1, `nodes exist right of the root (got ${rightSide.length})`);
    h.noOverlap(".compass-node");
  },

  async "mindmap-back"(h) {
    await h.features("views").set("mindmap");
    await h.open("p-alpha");
    h.assert(h.count(".compass-mindmap .compass-node") > 0, "Mind Map drew nodes");

    await h.features("views").set("compass");
    await h.wait(100);

    h.equal(h.count(".compass-mindmap .compass-node"), 0, ".compass-mindmap holds no nodes");
    h.equal(h.text(".compass-world > .compass-node-center .compass-node-title"), "Project Alpha", "Compass center node is back");
    h.assert(h.count('.compass-world > .compass-node[data-zone="south"]') >= 3, "normal Compass south nodes are back");
  },

  async "mindmap-extra"(h) {
    const g = h.harness.graph;
    g.addPage("Isolated Root", { uid: "p-isolated" });
    g.addPage("Crowded Hub", { uid: "p-crowded" });
    for (let i = 1; i <= 14; i += 1) {
      g.addBlock("p-crowded", `Child:: [[Branch ${i}]]`);
    }
    g.addBlock("p-detail-a1", "Child:: [[Task One]]");

    await h.features("views").set("mindmap");
    await h.open("p-isolated");
    h.equal(h.text(".compass-mm-empty"), "Nothing branches from here yet.", "empty root shows quiet line");

    await h.open("p-crowded");
    const moreBtn = h.q(".compass-mm-more");
    h.assert(Boolean(moreBtn), "+N more button is shown when >12 children");
    h.equal(h.text(moreBtn), "+2 more", "more button shows hidden count");
    h.click(moreBtn);
    await h.wait(60);
    h.equal(h.count(".compass-mm-more"), 0, "clicking +N more reveals remaining children");
    h.assert(drawnTitles(h).includes("Branch 14"), "Branch 14 is now drawn");
    h.noOverlap(".compass-node");

    await h.open("p-alpha");
    const saNode = findNodeByTitle(h, "Subtask A");
    h.assert(Boolean(saNode), "Subtask A exists");
    saNode.focus();
    h.key("Enter", { altKey: true });
    await h.wait(60);
    const da1Node = findNodeByTitle(h, "Detail A1");
    h.assert(Boolean(da1Node), "Detail A1 opened via Alt+Enter");
    da1Node.focus();
    h.key("Enter", { altKey: true });
    await h.wait(60);
    const repeatNode = h.q(".compass-mindmap .compass-node.compass-mm-repeat");
    h.assert(Boolean(repeatNode), "cycle node Task One under Detail A1 renders as repeat");
    h.equal(repeatNode.title, "Shown elsewhere in this map", "repeat tooltip matches contract");
    h.assert(Boolean(repeatNode.querySelector(".compass-mm-repeat-mark")), "repeat node has ↺ mark");
    const fitBtn = h.qa(".compass-bar button").find((btn) => btn.textContent.trim() === "Fit");
    if (fitBtn) {
      h.click(fitBtn);
      await h.wait(60);
    }
    h.noOverlap(".compass-node");

    const outline = h.features("mindmap").outline();
    h.equal(outline?.root?.title, "Project Alpha", "outline() returns root item");
    h.assert(Array.isArray(outline?.parents) && outline.parents.length >= 1, "outline() includes parents");
  },

  async "mindmap-directions"(h) {
    const g = h.harness.graph;
    g.addPage("Portfolio", { uid: "p-portfolio" });
    g.addPage("Strategy", { uid: "p-strategy" });
    g.addBlock("p-programs", "Parent:: [[Portfolio]]");
    g.addBlock("p-portfolio", "Parent:: [[Strategy]]");

    g.addPage("Partner Team", { uid: "p-partner" });
    g.addBlock("p-beta", "Friend:: [[Partner Team]]");

    g.addPage("Audit Findings", { uid: "p-audit" });
    g.addBlock("p-risk", "Challenger:: [[Audit Findings]]");

    await h.features("views").set("mindmap");
    await h.open("p-alpha");

    // Unfold parent Programs -> Portfolio -> Strategy upward
    const programs = findNodeByTitle(h, "Programs");
    const progChev = programs?.querySelector(".compass-mm-chevron");
    h.assert(Boolean(progChev), "parent Programs has unfold chevron");
    h.click(progChev);
    await h.wait(80);
    const portfolio = findNodeByTitle(h, "Portfolio");
    h.assert(Boolean(portfolio), "Portfolio appears after unfolding parent Programs");
    h.assert(h.rect(portfolio).bottom < h.rect(findNodeByTitle(h, "Programs")).top, "Portfolio sits above Programs");

    const portChev = portfolio.querySelector(".compass-mm-chevron");
    h.assert(Boolean(portChev), "Portfolio has unfold chevron");
    h.click(portChev);
    await h.wait(80);
    const strategy = findNodeByTitle(h, "Strategy");
    h.assert(Boolean(strategy), "Strategy appears above Portfolio");
    h.assert(h.rect(strategy).bottom < h.rect(findNodeByTitle(h, "Portfolio")).top, "Strategy sits above Portfolio");

    // Unfold friend Project Beta -> Partner Team further out on friend side
    const beta = findNodeByTitle(h, "Project Beta");
    const betaChev = beta?.querySelector(".compass-mm-chevron");
    h.assert(Boolean(betaChev), "friend Project Beta has unfold chevron");
    h.click(betaChev);
    await h.wait(80);
    const partner = findNodeByTitle(h, "Partner Team");
    h.assert(Boolean(partner), "Partner Team appears after unfolding friend Project Beta");
    h.equal(partner.dataset.zone, "west", "Partner Team carries west zone");
    h.assert(h.rect(partner).right < h.rect(findNodeByTitle(h, "Project Beta")).left, "Partner Team unfolds further left");

    // Unfold challenger Risk Register -> Audit Findings further out on challenger side
    const risk = findNodeByTitle(h, "Risk Register");
    const riskChev = risk?.querySelector(".compass-mm-chevron");
    h.assert(Boolean(riskChev), "challenger Risk Register has unfold chevron");
    h.click(riskChev);
    await h.wait(80);
    const audit = findNodeByTitle(h, "Audit Findings");
    h.assert(Boolean(audit), "Audit Findings appears after unfolding challenger Risk Register");
    h.equal(audit.dataset.zone, "east", "Audit Findings carries east zone");
    h.assert(h.rect(audit).right < h.rect(findNodeByTitle(h, "Risk Register")).left, "Audit Findings unfolds further out on peer side");

    const fitBtn = h.q(".compass-corner-fit");
    if (fitBtn) {
      h.click(fitBtn);
      await h.wait(100);
    }
    h.noOverlap(".compass-node");
  },

  async "mindmap-repeats-cross"(h) {
    const g = h.harness.graph;
    g.addBlock("p-detail-a1", "Child:: [[Task One]]");
    g.addBlock("p-task-1", "Friend:: [[Task Two]]");
    g.addBlock("p-task-2", "Challenger:: [[Task Three]]");
    g.addBlock("p-subtask-a", "Parent:: [[Programs]]");

    await h.setting("compass-cross-links", false);
    await h.features("views").set("mindmap");
    await h.open("p-alpha");

    // Expand Subtask A -> Detail A1 -> repeated Task One
    h.click(findNodeByTitle(h, "Subtask A").querySelector(".compass-mm-chevron"));
    await h.wait(60);
    h.click(findNodeByTitle(h, "Detail A1").querySelector(".compass-mm-chevron"));
    await h.wait(60);

    const taskOneCopies = h.qa('.compass-mindmap .compass-node[data-uid="p-task-1"]');
    h.equal(taskOneCopies.length, 2, "Task One appears twice in Mind Map");
    for (const copy of taskOneCopies) {
      const cap = copy.querySelector(".compass-mm-repeat-caption");
      h.assert(Boolean(cap && cap.textContent.trim() === "Repeated"), "each copy of a repeated page carries caption Repeated");
    }

    const repeatCopy = h.q(".compass-mindmap .compass-node.compass-mm-repeat");
    h.assert(Boolean(repeatCopy), "later copy has compass-mm-repeat class");
    h.assert(!repeatCopy.querySelector(".compass-mm-chevron"), "later copy does not unfold");
    const jumpBtn = repeatCopy.querySelector(".compass-mm-jump");
    h.assert(Boolean(jumpBtn), "later copy shows jump control to first appearance");

    // Hovering one copy highlights every copy
    repeatCopy.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    await h.wait(30);
    const hotCopies = h.qa('.compass-mindmap .compass-node.compass-mm-copy-hot[data-uid="p-task-1"]');
    h.equal(hotCopies.length, 2, "hovering one copy highlights every copy");

    // Clicking jump focuses the first appearance
    h.click(jumpBtn);
    await h.wait(100);
    h.equal(h.focused()?.dataset?.key, "p-alpha/p-task-1", "jump control focuses the first appearance");

    // Cross-links off -> 0 cross-link lines
    h.equal(h.count(".compass-mm-cross"), 0, "no cross-links drawn when compass-cross-links is off");

    // Cross-links on -> thin lines behind tree in side hues
    await h.setting("compass-cross-links", true);
    await h.wait(100);
    const crossEdges = h.qa(".compass-mm-cross");
    h.assert(crossEdges.length >= 3, `cross-links drawn when switch is on (got ${crossEdges.length})`);
    const sides = new Set(crossEdges.map((el) => el.dataset.side));
    h.assert(sides.has("west") && sides.has("east") && sides.has("north"), "cross-links carry side hues (west, east, north)");

    // Cross-links SVG sits before tree edges SVG (behind tree)
    const svgs = h.qa(".compass-mindmap > svg");
    h.assert(
      svgs.length >= 2 && svgs[0].classList.contains("compass-mm-cross-edges") && svgs[1].classList.contains("compass-mm-edges"),
      "cross-links SVG layer renders behind tree edges",
    );

    const fitBtn = h.q(".compass-corner-fit");
    if (fitBtn) {
      h.click(fitBtn);
      await h.wait(100);
    }
    h.noOverlap(".compass-node");
  },
};

import { describeRelation, planFlipOwner, planUnlink } from "../../model/edit.js";
import { inverseRole } from "../../model/neighborhood.js";
import { inverseAttribute } from "../../model/ontology.js";

const REASONS = Object.freeze({
  changed: "That block changed in Roam. Compass reloaded it; try again.",
  missing: "The source block is gone. Compass reloaded.",
  "missing-value": "That value is no longer in its block. Compass reloaded.",
  "has-children": "That block has nested content, so Compass left it alone and opened it for you.",
  "read-only": "That attribute belongs to another plugin. Compass reloaded.",
  "text-value": "That value is plain text, not a link. Compass reloaded.",
  "not-pages": "Both ends must be pages to move a relation. Compass reloaded.",
  "no-attribute": "No matching attribute is set for the other page. Compass reloaded.",
  "target-text": "The attribute on the other page holds plain text. Compass reloaded.",
  locked: "Another Roam tab is writing this block. Compass reloaded.",
  forbidden: "Refused a write that touched derived attribute data. Compass reloaded.",
  empty: "Nothing needed to be written. Compass reloaded.",
  unverified: "The block was saved, but the relation did not read back as expected. Check the block in Roam.",
});

const GENERIC_FAILURE = "The write failed. Compass reloaded.";

function reasonMessage(reason) {
  return REASONS[reason] ?? GENERIC_FAILURE;
}

function evidenceKey(entry) {
  return `${entry.kind ?? ""}:${entry.direction ?? ""}:${entry.attribute ?? ""}:${entry.sourceUid ?? ""}:${entry.note ?? ""}`;
}

function countOtherEvidence(node, targetItem) {
  if (!Array.isArray(node?.evidence)) return 0;
  const seen = new Set([evidenceKey(targetItem)]);
  let count = 0;
  for (const entry of node.evidence) {
    if (!entry) continue;
    const key = evidenceKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    count += 1;
  }
  return count;
}

function isLinkablePage(endpoint) {
  return endpoint?.kind === "page"
    && typeof endpoint.uid === "string"
    && Boolean(endpoint.uid)
    && typeof endpoint.title === "string"
    && Boolean(endpoint.title.trim())
    && !endpoint.title.includes("[")
    && !endpoint.title.includes("]");
}

function unlinkValueFor(endpoint) {
  return endpoint.kind === "page"
    ? { uid: endpoint.uid, title: endpoint.title }
    : { uid: endpoint.uid };
}

export function createEdit(ctx) {
  if (ctx?.host?.can?.write === false) return { name: "edit" };
  let pending = null;
  let busy = false;
  let backdrop = null;
  let titleEl = null;
  let bodyEl = null;
  let cancelBtn = null;
  let confirmBtn = null;

  function ensureDialog() {
    if (backdrop || !ctx?.dom?.root || typeof ctx.el !== "function") return backdrop;
    backdrop = ctx.el("div", "compass-edit-backdrop");
    backdrop.hidden = true;
    const dialog = ctx.el("div", "compass-edit-dialog compass-panel");
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "compass-edit-title");
    dialog.setAttribute("aria-describedby", "compass-edit-body");

    titleEl = ctx.el("h2", "compass-edit-title compass-panel-title");
    titleEl.id = "compass-edit-title";
    bodyEl = ctx.el("div", "compass-edit-body");
    bodyEl.id = "compass-edit-body";

    const actions = ctx.el("div", "compass-edit-actions compass-panel-actions");
    cancelBtn = ctx.button("compass-edit-cancel", "Cancel");
    confirmBtn = ctx.button("compass-edit-confirm compass-btn-primary", "Unlink");
    actions.append(cancelBtn, confirmBtn);
    dialog.append(titleEl, bodyEl, actions);
    backdrop.append(dialog);

    ctx.lifecycle.node(backdrop, ctx.dom.root);
    ctx.lifecycle.event(backdrop, "click", (event) => {
      if (event.target === backdrop) closeDialog();
    });
    ctx.lifecycle.event(backdrop, "keydown", (event) => {
      if (event.key !== "Tab" || backdrop.hidden) return;
      const focusable = [cancelBtn, confirmBtn];
      const index = focusable.indexOf(globalThis.document?.activeElement);
      if (event.shiftKey && index <= 0) {
        event.preventDefault();
        confirmBtn.focus();
      } else if (!event.shiftKey && (index < 0 || index >= focusable.length - 1)) {
        event.preventDefault();
        cancelBtn.focus();
      }
    });
    ctx.lifecycle.event(cancelBtn, "click", () => closeDialog());
    ctx.lifecycle.event(confirmBtn, "click", ctx.guard(() => confirmPending()));
    return backdrop;
  }

  function closeDialog() {
    pending = null;
    if (backdrop) backdrop.hidden = true;
  }

  function resolveContext(node, item) {
    if (!node || !item || item.kind !== "typed" || item.writable !== true || !item.sourceUid) return null;
    const hood = ctx?.state?.hood;
    if (!hood?.center?.uid) return null;
    const center = hood.center;
    const centerSnap = ctx.state?.snapshot?.center;
    const centerEndpoint = {
      uid: center.uid,
      kind: center.kind === "block" ? "block" : "page",
      title: center.title,
      ...(center.kind === "block" && typeof centerSnap?.string === "string" ? { string: centerSnap.string } : {}),
    };
    const nodeEndpoint = {
      uid: node.uid,
      kind: node.kind === "block" ? "block" : "page",
      title: node.title,
      ...(node.kind === "block" && typeof node.string === "string" ? { string: node.string } : {}),
    };
    let owner;
    let value;
    if (item.direction === "out") {
      owner = centerEndpoint;
      value = nodeEndpoint;
    } else if (item.direction === "in") {
      owner = nodeEndpoint;
      value = centerEndpoint;
    } else {
      return null;
    }
    const ownerRole = item.direction === "out" ? item.role : inverseRole(item.role);
    const inverse = isLinkablePage(owner) && isLinkablePage(value)
      ? inverseAttribute(item.attribute, ownerRole, hood.settings)
      : null;
    return {
      sourceUid: item.sourceUid,
      sourceString: item.sourceString ?? null,
      attribute: item.attribute,
      owner,
      value,
      inverse,
      otherCount: countOtherEvidence(node, item),
    };
  }

  function openDialog(mode, resolved) {
    ctx.hideFloating?.();
    if (!ensureDialog()) return;
    pending = { mode, ...resolved };
    bodyEl.replaceChildren();

    if (mode === "unlink") {
      titleEl.textContent = "Unlink this relation?";
      confirmBtn.textContent = "Unlink";
      const relation = describeRelation({
        owner: resolved.owner,
        attribute: resolved.attribute,
        value: resolved.value,
      });
      bodyEl.append(
        ctx.el("p", "compass-edit-relation", relation),
        ctx.el("p", "compass-edit-note", "This removes one block value. The page and its other links stay."),
      );
      const fresh = ctx.host?.sourceBlock?.(resolved.sourceUid) ?? null;
      const preview = fresh
        ? planUnlink({ source: fresh, attribute: resolved.attribute, value: unlinkValueFor(resolved.value) })
        : null;
      const labelCount = preview?.removesLabels ?? 0;
      if (labelCount > 0) {
        const noun = labelCount === 1 ? "label" : "labels";
        bodyEl.append(
          ctx.el("p", "compass-edit-note compass-edit-labels", `This also removes its ${labelCount} ${noun}.`),
        );
      }
      if (resolved.otherCount > 0) {
        const noun = resolved.otherCount === 1 ? "block" : "blocks";
        bodyEl.append(
          ctx.el(
            "p",
            "compass-edit-note compass-edit-other",
            `These two are still connected by ${resolved.otherCount} other ${noun}.`,
          ),
        );
      }
    } else {
      titleEl.textContent = "Move this relation to the other page?";
      confirmBtn.textContent = "Save relation";
      const compare = ctx.el("div", "compass-edit-compare");
      const nowCard = ctx.el("div", "compass-edit-step compass-edit-step-now");
      nowCard.append(
        ctx.el("div", "compass-edit-label", "Now"),
        ctx.el("p", "compass-edit-relation", describeRelation({
          owner: resolved.owner,
          attribute: resolved.attribute,
          value: resolved.value,
        })),
      );
      const afterCard = ctx.el("div", "compass-edit-step compass-edit-step-after");
      afterCard.append(
        ctx.el("div", "compass-edit-label", "After saving"),
        ctx.el("p", "compass-edit-relation", describeRelation({
          owner: resolved.value,
          attribute: resolved.inverse,
          value: resolved.owner,
        })),
      );
      compare.append(nowCard, afterCard);
      bodyEl.append(compare);
    }

    backdrop.hidden = false;
    cancelBtn.focus();
  }

  function handlePlanRefusal(reason, sourceUid) {
    ctx.setStatus(reasonMessage(reason));
    if (reason === "has-children") {
      void ctx.openSidebar?.(sourceUid, "block");
    }
    ctx.load?.();
  }

  async function confirmPending() {
    if (!pending || busy) return;
    const job = pending;
    closeDialog();
    busy = true;
    try {
      const source = ctx.host.sourceBlock(job.sourceUid);
      if (job.mode === "unlink") {
        const plan = planUnlink({
          source,
          attribute: job.attribute,
          value: unlinkValueFor(job.value),
        });
        if (plan.reason) {
          handlePlanRefusal(plan.reason, job.sourceUid);
          return;
        }
        const expected = typeof job.sourceString === "string" ? job.sourceString : source.string;
        const guards = [{ uid: job.sourceUid, string: expected }];
        let result;
        try {
          result = await ctx.host.applyPlan({
            lockUid: job.sourceUid,
            guards,
            ops: plan.ops,
            verify: {
              kind: "unlink",
              sourceUid: job.sourceUid,
              attribute: job.attribute,
              value: unlinkValueFor(job.value),
            },
          });
        } catch (error) {
          console.error("[compass] unlink", error);
          result = { ok: false, reason: "failed" };
        }
        if (result?.ok) ctx.setStatus("Unlinked.");
        else ctx.setStatus(reasonMessage(result?.reason));
        ctx.load();
        return;
      }

      const target = ctx.host.attributeBlock(job.value.uid, job.inverse);
      const plan = planFlipOwner({
        source,
        attribute: job.attribute,
        owner: job.owner,
        value: job.value,
        inverse: job.inverse,
        target,
      });
      if (plan.reason) {
        handlePlanRefusal(plan.reason, job.sourceUid);
        return;
      }
      const guards = plan.guards.map((entry) => (
        entry.uid === job.sourceUid && typeof job.sourceString === "string"
          ? { uid: entry.uid, string: job.sourceString }
          : entry
      ));
      let result;
      try {
        result = await ctx.host.applyPlan({
          lockUid: job.sourceUid,
          guards,
          ops: plan.ops,
          verify: {
            kind: "flip",
            sourceUid: job.sourceUid,
            attribute: job.attribute,
            value: unlinkValueFor(job.value),
            targetOwnerUid: job.value.uid,
            inverse: job.inverse,
            owner: unlinkValueFor(job.owner),
          },
        });
      } catch (error) {
        console.error("[compass] flip owner", error);
        result = { ok: false, reason: "failed" };
      }
      if (result?.ok) ctx.setStatus(`Moved to [[${job.value.title}]] as ${job.inverse}::`);
      else ctx.setStatus(reasonMessage(result?.reason));
      ctx.load();
    } finally {
      busy = false;
    }
  }

  return {
    name: "edit",

    evidenceActions({ node, item } = {}) {
      const resolved = resolveContext(node, item);
      if (!resolved) return [];
      const actions = [{ title: "Unlink", run: () => openDialog("unlink", resolved) }];
      if (resolved.inverse) {
        actions.push({ title: "Flip owner", run: () => openDialog("flip", resolved) });
      }
      return actions;
    },

    nodeMenu(_uid, node) {
      if (!node?.writable) return [];
      const resolved = resolveContext(node, node.writable);
      if (!resolved) return [];
      const items = [{ title: "Unlink…", run: () => openDialog("unlink", resolved) }];
      if (resolved.inverse) {
        items.push({ title: "Flip owner…", run: () => openDialog("flip", resolved) });
      }
      return items;
    },

    edgeMenu(_uid, node) {
      const target = node?.writable
        ?? node?.evidence?.find?.((item) => item?.kind === "typed" && item?.writable === true && item?.sourceUid);
      if (!target) return [];
      const resolved = resolveContext(node, target);
      if (!resolved) return [];
      return [{ title: "Unlink", run: () => openDialog("unlink", resolved) }];
    },

    onEscape() {
      if (!pending || !backdrop || backdrop.hidden) return false;
      closeDialog();
      return true;
    },

    onKey(event) {
      if (!pending || !backdrop || backdrop.hidden) return false;
      if (event.key === "Tab" || event.key === "Enter" || event.key === " ") return false;
      return true;
    },

    onClose() {
      closeDialog();
    },

    onNavigate(info) {
      if (info?.changed) closeDialog();
    },
  };
}

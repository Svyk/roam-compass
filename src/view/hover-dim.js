// Dim unrelated marks while a neighbor node is hovered. Hovering the center dims nothing.
const MARKS = ["compass-node-hot", "compass-node-dim", "compass-edge-hot", "compass-edge-dim", "compass-edge-reveal"];

function visit(root, selector, apply) {
  for (const element of root?.querySelectorAll?.(selector) ?? []) apply(element);
}

function clearElement(element) {
  for (const name of MARKS) element.classList.toggle(name, false);
}

function hasSubUid(element, uid) {
  if (!uid || typeof element?.querySelectorAll !== "function") return false;
  for (const sub of element.querySelectorAll(".compass-sub")) {
    if (sub?.dataset?.uid === uid) return true;
  }
  return false;
}

export function shouldDim(mode = "always", altKey = false) {
  if (mode === "never") return false;
  if (mode === "alt") return Boolean(altKey);
  return true;
}

export function markHover(root, node, options = {}) {
  const uid = node?.dataset?.uid;
  const center = Boolean(node?.classList?.contains?.("compass-node-center"));
  const mode = options?.mode ?? "always";
  const altKey = Boolean(options?.altKey);

  if (!uid || center) {
    root?.classList.toggle("compass-dimming", false);
    visit(root, ".compass-node", clearElement);
    visit(root, ".compass-edge", clearElement);
    return;
  }

  if (!shouldDim(mode, altKey)) {
    root?.classList.toggle("compass-dimming", false);
    visit(root, ".compass-node", clearElement);
    visit(root, ".compass-edge", (element) => {
      const d = element.dataset;
      const connected = d?.uid === uid || d?.source === uid || d?.target === uid;
      clearElement(element);
      if (connected) element.classList.toggle("compass-edge-reveal", true);
    });
    return;
  }

  const litUids = new Set([uid]);
  const addEdgePeer = (edge) => {
    const source = edge?.dataset?.source;
    const target = edge?.dataset?.target || edge?.dataset?.uid;
    if (!source || !target) return;
    if (source === uid) litUids.add(target);
    if (target === uid) litUids.add(source);
  };
  visit(root, ".compass-cross", addEdgePeer);
  visit(root, ".compass-edge", addEdgePeer);
  if (typeof node.querySelectorAll === "function") {
    for (const sub of node.querySelectorAll(".compass-sub")) {
      if (sub?.dataset?.uid) litUids.add(sub.dataset.uid);
    }
  }

  root?.classList.toggle("compass-dimming", true);
  visit(root, ".compass-node", (element) => {
    const lit = element === node
      || element.classList.contains("compass-node-center")
      || litUids.has(element.dataset?.uid)
      || hasSubUid(element, uid);
    element.classList.toggle("compass-node-hot", lit);
    element.classList.toggle("compass-node-dim", !lit);
  });
  visit(root, ".compass-edge", (element) => {
    const d = element.dataset;
    const hot = d?.uid === uid || d?.source === uid || d?.target === uid;
    element.classList.toggle("compass-edge-reveal", false);
    element.classList.toggle("compass-edge-hot", hot);
    element.classList.toggle("compass-edge-dim", !hot);
  });
}

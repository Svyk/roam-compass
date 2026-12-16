export function createZen(ctx) {
  const canSidebar = ctx?.host?.can?.sidebar !== false;
  let zen = false;
  let full = false;
  let zenBtn = null;
  let fullBtn = null;

  function stepZoom(factor) {
    if (typeof ctx?.setCamera !== "function") return;
    const zoom = ctx.state?.zoom || 1;
    const panX = ctx.state?.panX || 0;
    const panY = ctx.state?.panY || 0;
    const nextZoom = typeof ctx.clamp === "function"
      ? ctx.clamp(zoom * factor, 0.25, 2.5)
      : Math.max(0.25, Math.min(2.5, zoom * factor));
    const scale = nextZoom / zoom;
    ctx.setCamera({ zoom: nextZoom, panX: panX * scale, panY: panY * scale }, true);
  }

  if (ctx?.el && ctx?.button && ctx?.lifecycle && ctx?.dom?.stage) {
    const cluster = ctx.el("div", "compass-corner");
    const zoomOutBtn = ctx.button("compass-corner-btn compass-corner-zoom-out", "−", "Zoom out");
    const zoomInBtn = ctx.button("compass-corner-btn compass-corner-zoom-in", "+", "Zoom in");
    const fitBtn = ctx.button("compass-corner-btn compass-corner-fit", "Fit", "Fit to screen");
    const sep = ctx.el("span", "compass-corner-sep");
    sep.setAttribute("aria-hidden", "true");
    zenBtn = ctx.button("compass-corner-btn compass-corner-zen", "Zen", "Toggle Zen mode");
    zenBtn.setAttribute("aria-pressed", "false");
    fullBtn = ctx.button("compass-corner-btn compass-corner-full", "Full", "Toggle fullscreen");
    fullBtn.setAttribute("aria-pressed", "false");
    if (!canSidebar) fullBtn.hidden = true;

    cluster.append(zoomOutBtn, zoomInBtn, fitBtn, sep, zenBtn, fullBtn);
    ctx.lifecycle.node(cluster, ctx.dom.stage);

    ctx.lifecycle.event(cluster, "pointerdown", (event) => {
      event.stopPropagation();
    });
    ctx.lifecycle.event(cluster, "click", (event) => {
      event.stopPropagation();
    });
    ctx.lifecycle.event(cluster, "dblclick", (event) => {
      event.stopPropagation();
    });
    ctx.lifecycle.event(zoomOutBtn, "click", () => {
      stepZoom(1 / 1.2);
    });
    ctx.lifecycle.event(zoomInBtn, "click", () => {
      stepZoom(1.2);
    });
    ctx.lifecycle.event(fitBtn, "click", () => {
      ctx?.fit?.(true);
    });
    ctx.lifecycle.event(zenBtn, "click", () => {
      toggleZen();
    });
    ctx.lifecycle.event(fullBtn, "click", () => {
      toggleFull();
    });
  }

  function isZen() {
    return zen;
  }

  function setZen(on) {
    zen = Boolean(on);
    ctx?.dom?.root?.classList?.toggle?.("compass-zen", zen);
    zenBtn?.setAttribute("aria-pressed", zen ? "true" : "false");
    if (zen) {
      const active = globalThis.document?.activeElement;
      if (active && (ctx?.dom?.bar?.contains?.(active) || ctx?.dom?.pinRow?.contains?.(active))) {
        active.blur?.();
      }
    }
  }

  function toggleZen() {
    setZen(!zen);
  }

  function setFull(on) {
    full = Boolean(on);
    ctx?.dom?.root?.classList?.toggle?.("compass-full", full);
    fullBtn?.setAttribute("aria-pressed", full ? "true" : "false");
  }

  function toggleFull() {
    setFull(!full);
  }

  function onEscape() {
    if (zen) {
      setZen(false);
      return true;
    }
    if (full) {
      setFull(false);
      return true;
    }
    return false;
  }

  function onClose() {
    setZen(false);
    setFull(false);
  }

  function commands() {
    return [
      { id: "zen", title: "Toggle Zen mode", hint: "", run: () => toggleZen() },
      ...(canSidebar ? [{ id: "fullscreen", title: "Toggle fullscreen", hint: "", run: () => toggleFull() }] : []),
    ];
  }

  function stageMenu() {
    return [
      { title: "Toggle Zen mode", run: () => toggleZen() },
      ...(canSidebar ? [{ title: "Toggle fullscreen", run: () => toggleFull() }] : []),
    ];
  }

  return {
    name: "zen",
    isZen,
    setZen,
    toggleZen,
    toggleFull,
    onEscape,
    onClose,
    commands,
    stageMenu,
  };
}

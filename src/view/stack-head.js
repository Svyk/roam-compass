// The one header for a crowded side and a crowded Facets category: "12 of 87" that becomes a
// filter field on click. Matching and counts come from src/model/count.js.

export function createStackHead(ctx, { name = "", summary = "", filtering = false, open = false, value = "", onInput, onOpen, onClose, onClear } = {}) {
  const el = ctx.el("div", "compass-stack-head");
  const button = ctx.button("compass-stack-count compass-stack-head-btn", summary, `Filter ${name}`.trim());
  const input = ctx.el("input", "compass-stack-filter");
  input.type = "search";
  input.autocomplete = "off";
  input.placeholder = name ? `Filter ${name.toLowerCase()}` : "Filter";
  input.setAttribute("aria-label", `Filter ${name}`.trim());
  el.append(button, input);

  function setOpen(next, text) {
    button.hidden = next;
    input.hidden = !next;
    if (next && typeof text === "string" && input.value !== text) input.value = text;
  }

  function update(state = {}) {
    if (typeof state.summary === "string") button.textContent = state.summary;
    if ("filtering" in state) button.classList.toggle("compass-stack-filtered", Boolean(state.filtering));
    if ("open" in state) {
      setOpen(Boolean(state.open), state.value);
    }
  }

  button.classList.toggle("compass-stack-filtered", Boolean(filtering));
  setOpen(Boolean(open), value);

  for (const target of [button, input]) {
    target.addEventListener("pointerdown", (event) => event.stopPropagation());
  }
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setOpen(true, input.value);
    onOpen?.();
    input.focus({ preventScroll: true });
    input.select?.();
  });
  input.addEventListener("input", () => onInput?.(input.value));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      input.value = "";
      setOpen(false);
      onClear?.();
      button.focus?.({ preventScroll: true });
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      onClose?.();
    }
  });
  input.addEventListener("blur", () => {
    if (input.hidden) return;
    setOpen(false);
    onClose?.();
  });

  return {
    el,
    button,
    input,
    update,
    isOpen: () => !input.hidden,
    close() {
      if (input.hidden) return;
      setOpen(false);
    },
  };
}

(() => {
  const root = document.querySelector(".shell");
  const tabs = root.querySelector(".studio-tabs");
  const effects = document.getElementById("studioEffects");
  const controls = document.getElementById("studioControls");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const menu = document.getElementById("exportMenu");
  let transition;

  function selectPanel(selected) {
    const panel = selected === effects ? "effects" : "controls";
    if (root.dataset.studioPanel === panel) return;
    const previous = root.dataset.studioPanel;
    root.dataset.studioPanel = panel;
    for (const button of [effects, controls]) {
      button.setAttribute("aria-pressed", String(button === selected));
    }
    transition?.cancel();
    if (!previous || reduceMotion.matches || !tabs.getClientRects().length) return;
    const content = document.getElementById(selected.getAttribute("aria-controls"));
    transition = content.animate(
      [{opacity: .62, transform: "translateY(5px)"}, {opacity: 1, transform: "translateY(0)"}],
      {duration: 190, easing: "cubic-bezier(.2,.75,.25,1)"}
    );
  }

  selectPanel(effects);
  for (const button of [effects, controls]) {
    button.addEventListener("click", () => selectPanel(button));
  }
  tabs.addEventListener("keydown", event => {
    const next = {ArrowLeft: effects, ArrowRight: controls, Home: effects, End: controls}[event.key];
    if (!next) return;
    event.preventDefault();
    next.focus({preventScroll: true});
    selectPanel(next);
  });
  document.getElementById("addEffect").addEventListener("click", () => {
    if (!tabs.getClientRects().length) return;
    selectPanel(effects);
    effects.focus({preventScroll: true});
  });
  reduceMotion.addEventListener("change", () => {
    if (reduceMotion.matches) transition?.cancel();
  });

  function closeOutside(event) {
    if (menu.open && !menu.contains(event.target)) menu.open = false;
  }
  document.addEventListener("pointerdown", closeOutside, {capture: true, passive: true});
  document.addEventListener("focusin", closeOutside);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    menu.querySelector("summary").focus({preventScroll: true});
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
})();

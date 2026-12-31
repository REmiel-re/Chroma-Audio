// Only descendants of the fullscreen element are visible. Move the live controls
// outside the moving canvas planes and restore each one at its original anchor.
(() => {
  const dock = $("#fsDock"), menu = $("#fxMenu"), toggle = $("#fullscreenBtn");
  const contrast = createDockContrast(dock);
  const homes = new Map();
  const revealEdge = 16; // CSS pixels, independent of screen resolution
  let timer, opening, dragging = false, keyboard = false, leaving = false;
  const active = () => document.fullscreenElement === visualEl;
  const inside = e => e.target.closest?.("#fsDock,#fxMenu");

  function move(node, parent) {
    const anchor = document.createComment("player control");
    node.before(anchor);
    homes.set(node, anchor);
    parent.append(node);
  }

  function hide() {
    clearTimeout(timer);
    opening = null;
    contrast.stop();
    dock.inert = true;
    visualEl.classList.remove("dock-open");
  }
  function schedule(delay = 2500) {
    clearTimeout(timer);
    leaving = delay < 2500;
    timer = setTimeout(() => {
      if (dragging || !menu.hidden || (keyboard && dock.contains(document.activeElement))) return;
      hide();
    }, delay);
  }
  function show() {
    if (dock.inert) {
      if (opening) return;
      const ready = contrast.prepare();
      if (ready) {
        opening = ready;
        ready.then(() => {
          if (opening !== ready || !active()) return;
          opening = null;
          show();
        });
        return;
      }
      contrast.start();
      dock.inert = false;
      visualEl.classList.add("dock-open");
      if (keyboard) focusTransport();
    }
    schedule();
  }

  document.addEventListener("fullscreenchange", () => {
    hide();
    dragging = keyboard = false;
    if (active() && !homes.size) {
      move($(".controls"), dock);
      move(toggle, $(".control-right"));
      move(menu, visualEl);
      contrast.prepare();
    } else if (!active()) {
      for (const [node, anchor] of homes) anchor.replaceWith(node);
      homes.clear();
      contrast.reset();
    }
    const label = active() ? "exitFullscreen" : "fullscreen";
    setAttr("#fullscreenBtn", "aria-label", label);
    setAttr("#fullscreenBtn", "title", label);
  });

  visualEl.addEventListener("pointermove", e => {
    if (!active() || e.pointerType === "touch") return;
    keyboard = false;
    if (inside(e) || innerHeight - e.clientY <= revealEdge) show();
    else if (opening) hide();
    else if (!dock.inert && !dragging && !leaving) schedule(850);
  });
  visualEl.addEventListener("pointerdown", e => {
    if (!active()) return;
    keyboard = false;
    if (inside(e)) {
      dragging = true;
      show();
    } else if (e.pointerType === "touch") {
      if (dock.inert) show();
      else hide();
    } else if (!dock.inert) schedule(650);
  });
  function release() {
    if (!dragging) return;
    dragging = false;
    schedule();
  }
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("blur", release);
  function focusTransport() {
    ($("#play").disabled ? toggle : $("#play")).focus({preventScroll:true});
  }
  document.addEventListener("keydown", e => {
    if (!active() || e.key !== "Tab") return;
    keyboard = true;
    if (dock.inert) {
      e.preventDefault();
      show();
    } else if (!dock.contains(document.activeElement) && menu.hidden) {
      e.preventDefault();
      focusTransport();
    }
  }, true);
  dock.addEventListener("focusout", () => { if (active()) schedule(); });
  new MutationObserver(() => {
    if (active() && menu.hidden) schedule();
  }).observe(menu, {attributes:true, attributeFilter:["hidden"]});
})();

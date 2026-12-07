(() => {
  "use strict";

  const stage = document.querySelector(".practice-stage");
  const panel = document.getElementById("debug-panel");
  const content = document.getElementById("debug-content");
  const toggle = document.getElementById("panel-toggle");
  const resize = document.getElementById("panel-resize");
  const WIDTH_KEY = "hk-practice-panel-width";
  const COLLAPSED_KEY = "hk-practice-panel-collapsed";
  const DEFAULT_WIDTH = 276;
  const MIN_WIDTH = 240;
  const savedWidth = Number(localStorage.getItem(WIDTH_KEY));
  let preferredWidth = Number.isFinite(savedWidth) && savedWidth > 0 ? savedWidth : DEFAULT_WIDTH;
  let drag = null;

  function maxWidth() {
    const gameWidth = window.innerWidth <= 720 ? 42 : 320;
    return Math.max(0, Math.min(560, window.innerWidth - gameWidth));
  }

  function applyWidth(width) {
    const min = Math.min(MIN_WIDTH, maxWidth());
    const bounded = Math.min(maxWidth(), Math.max(min, width));
    stage.style.setProperty("--panel-width", `${bounded}px`);
    resize.setAttribute("aria-valuemin", String(min));
    resize.setAttribute("aria-valuemax", String(maxWidth()));
    resize.setAttribute("aria-valuenow", String(Math.round(bounded)));
    resize.setAttribute("aria-valuetext", `${Math.round(bounded)} pixels`);
    return bounded;
  }

  function saveWidth(width) {
    preferredWidth = applyWidth(width);
    localStorage.setItem(WIDTH_KEY, String(preferredWidth));
  }

  function setCollapsed(collapsed) {
    panel.classList.toggle("collapsed", collapsed);
    content.inert = collapsed;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    const label = collapsed ? "Expand debug panel" : "Collapse debug panel";
    toggle.title = label;
    toggle.setAttribute("aria-label", label);
    localStorage.setItem(COLLAPSED_KEY, String(collapsed));
  }

  toggle.addEventListener("click", () => setCollapsed(!panel.classList.contains("collapsed")));

  resize.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    resize.focus({ preventScroll: true });
    drag = { id: event.pointerId, x: event.clientX, width: panel.getBoundingClientRect().width };
    resize.setPointerCapture(event.pointerId);
    stage.classList.add("is-panel-resizing");
  });

  resize.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    applyWidth(drag.width + drag.x - event.clientX);
  });

  function finishDrag(event) {
    if (drag?.id !== event.pointerId) return;
    saveWidth(Number(resize.getAttribute("aria-valuenow")));
    drag = null;
    stage.classList.remove("is-panel-resizing");
    if (resize.hasPointerCapture(event.pointerId)) resize.releasePointerCapture(event.pointerId);
  }

  resize.addEventListener("pointerup", finishDrag);
  resize.addEventListener("pointercancel", finishDrag);
  resize.addEventListener("lostpointercapture", finishDrag);
  resize.addEventListener("dblclick", () => saveWidth(DEFAULT_WIDTH));
  resize.addEventListener("keydown", (event) => {
    const width = Number(resize.getAttribute("aria-valuenow"));
    const step = event.shiftKey ? 32 : 8;
    let next;
    switch (event.key) {
      case "ArrowLeft": next = width + step; break;
      case "ArrowRight": next = width - step; break;
      case "Home": next = MIN_WIDTH; break;
      case "End": next = maxWidth(); break;
      case "Enter":
        event.preventDefault();
        event.stopPropagation();
        toggle.focus();
        setCollapsed(true);
        return;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    saveWidth(next);
  });

  window.addEventListener("resize", () => applyWidth(preferredWidth));
  applyWidth(preferredWidth);
  const savedCollapsed = localStorage.getItem(COLLAPSED_KEY);
  setCollapsed(savedCollapsed === null ? window.innerWidth <= 720 : savedCollapsed === "true");
})();

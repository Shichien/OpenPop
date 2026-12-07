(() => {
  "use strict";
  const STORAGE_KEY = "hk-practice-timer-layout-v1";
  const BASE_WIDTH = 250;
  const corners = ["top-left", "top-right", "bottom-left", "bottom-right"];
  const initialText = window.render_game_to_text?.();
  const initialPractice = (typeof initialText === "string" ? JSON.parse(initialText) : initialText)?.practice;
  let editable = typeof initialPractice?.paused === "boolean" ? initialPractice.paused : !document.pointerLockElement;
  let active = null;

  function readPreferences() {
    // Storage can be unavailable in a private/embedded browsing context.
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved && (saved.corner === null || corners.includes(saved.corner)) &&
          Number.isFinite(saved.scale) && saved.scale > 0 &&
          Number.isFinite(saved.x) && saved.x >= 0 && saved.x <= 1 &&
          Number.isFinite(saved.y) && saved.y >= 0 && saved.y <= 1 &&
          Number.isFinite(saved.opacity) && saved.opacity >= 0 && saved.opacity <= 100) return saved;
    } catch { /* An invalid or inaccessible saved preference does not define a layout. */ }
    return { corner: "top-right", scale: 1, x: 1, y: 0, opacity: 100 };
  }

  function initialize() {
    const timer = document.getElementById("live-timer");
    if (active?.timer === timer) return;
    active?.dispose();
    active = null;
    const host = document.getElementById("game-host");
    const header = timer?.querySelector(".live-timer-header");
    if (!timer || !host || !header) return;

    const controller = new AbortController();
    const listen = (node, type, handler) => node.addEventListener(type, handler, { signal: controller.signal });
    const state = readPreferences();
    const content = document.createElement("div");
    content.id = "timer-layout-content";
    content.className = "timer-layout-content";
    content.append(...timer.childNodes);
    timer.append(content);
    timer.dataset.timerLayout = "ready";

    const toggle = document.createElement("button");
    toggle.id = "timer-layout-toggle";
    toggle.type = "button";
    toggle.className = "timer-layout-toggle";
    toggle.textContent = "⚙";
    toggle.setAttribute("aria-label", "Timer appearance");
    toggle.title = "Timer appearance";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", "timer-layout-settings");
    header.prepend(toggle);

    const settings = document.createElement("div");
    settings.id = "timer-layout-settings";
    settings.className = "timer-layout-settings";
    settings.setAttribute("role", "group");
    settings.setAttribute("aria-label", "Timer appearance settings");
    settings.hidden = true;
    const positions = document.createElement("div");
    positions.className = "timer-layout-positions";
    positions.setAttribute("role", "group");
    positions.setAttribute("aria-label", "Timer corner position");
    for (const [index, corner] of corners.entries()) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.timerCorner = corner;
      button.textContent = ["↖", "↗", "↙", "↘"][index];
      button.setAttribute("aria-label", "Move timer to " + corner.replace("-", " "));
      button.title = button.getAttribute("aria-label");
      listen(button, "click", () => {
        if (!editable) return;
        state.corner = corner;
        render();
        save();
      });
      positions.append(button);
    }
    const label = document.createElement("label");
    label.htmlFor = "timer-background-opacity";
    label.textContent = "Background";
    const opacity = document.createElement("input");
    opacity.id = "timer-background-opacity";
    opacity.type = "range";
    opacity.min = "0";
    opacity.max = "100";
    opacity.step = "1";
    opacity.value = String(state.opacity);
    opacity.setAttribute("aria-label", "Timer background opacity");
    const value = document.createElement("output");
    value.htmlFor = opacity.id;
    settings.append(positions, label, opacity, value);
    timer.append(settings);

    const handles = [];
    const directions = { n: "north", ne: "north east", e: "east", se: "south east", s: "south", sw: "south west", w: "west", nw: "north west" };
    for (const [direction, name] of Object.entries(directions)) {
      const handle = document.createElement("span");
      handle.className = "timer-layout-resize";
      handle.dataset.timerResize = direction;
      handle.setAttribute("role", "button");
      handle.setAttribute("aria-label", "Resize timer " + name);
      handle.title = "Drag to resize; arrow keys to adjust";
      handle.tabIndex = 0;
      listen(handle, "keydown", event => {
        if (!editable || !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
        event.preventDefault();
        const grow = event.key === "ArrowRight" || event.key === "ArrowDown";
        state.scale = clamp(view.scale + (grow ? 0.05 : -0.05), limits().min, limits().max);
        render();
        save();
      });
      handles.push(handle);
      timer.append(handle);
    }

    let view = { x: 0, y: 0, scale: 1 };
    let gesture = null;
    let frame = 0;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const baseHeight = () => content.offsetHeight;
    const limits = () => {
      const max = Math.min(3, host.clientWidth / BASE_WIDTH, host.clientHeight / baseHeight());
      return { max, min: Math.min(0.64, max) };
    };
    function save() {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
      catch { /* Editing remains available when the browser disallows persistent storage. */ }
    }
    function render() {
      if (!host.clientWidth || !host.clientHeight || !baseHeight()) return;
      const scale = clamp(state.scale, limits().min, limits().max);
      const width = BASE_WIDTH * scale;
      const height = baseHeight() * scale;
      const maxX = Math.max(0, host.clientWidth - width);
      const maxY = Math.max(0, host.clientHeight - height);
      const x = state.corner ? (state.corner.endsWith("right") ? maxX : 0) : state.x * maxX;
      const y = state.corner ? (state.corner.startsWith("bottom") ? maxY : 0) : state.y * maxY;
      view = { x, y, scale };
      timer.style.left = x + "px";
      timer.style.top = y + "px";
      timer.style.right = "auto";
      timer.style.width = width + "px";
      timer.style.height = height + "px";
      timer.style.setProperty("--timer-scale", String(scale));
      timer.style.setProperty("--timer-background", String(state.opacity / 100));
      value.value = state.opacity + "%";
      opacity.setAttribute("aria-valuetext", state.opacity + "% background opacity");
      for (const button of positions.children) button.setAttribute("aria-pressed", String(button.dataset.timerCorner === state.corner));
    }
    function place(x, y, scale) {
      state.corner = null;
      state.scale = scale;
      const maxX = Math.max(0, host.clientWidth - BASE_WIDTH * scale);
      const maxY = Math.max(0, host.clientHeight - baseHeight() * scale);
      state.x = maxX ? clamp(x, 0, maxX) / maxX : 0;
      state.y = maxY ? clamp(y, 0, maxY) / maxY : 0;
      render();
    }
    function finish() {
      if (!gesture) return;
      const id = gesture.id;
      gesture = null;
      delete timer.dataset.timerGesture;
      if (timer.hasPointerCapture(id)) timer.releasePointerCapture(id);
      save();
    }
    function setEditable(next) {
      timer.dataset.timerEditable = String(next);
      toggle.hidden = !next;
      for (const handle of handles) handle.hidden = !next;
      if (!next) {
        finish();
        settings.hidden = true;
        toggle.setAttribute("aria-expanded", "false");
        if (timer.contains(document.activeElement)) document.activeElement.blur();
      }
    }
    listen(toggle, "click", () => {
      if (!editable) return;
      settings.hidden = !settings.hidden;
      toggle.setAttribute("aria-expanded", String(!settings.hidden));
    });
    listen(opacity, "input", () => {
      if (!editable) return;
      state.opacity = Number(opacity.value);
      render();
      save();
    });
    listen(timer, "pointerdown", event => {
      if (!editable || gesture || !event.isPrimary || event.button !== 0) return;
      const handle = event.target.closest("[data-timer-resize]");
      if (!handle && (!header.contains(event.target) || event.target.closest("button, input, a"))) return;
      event.preventDefault();
      timer.setPointerCapture(event.pointerId);
      gesture = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY, ...view, height: baseHeight(), direction: handle?.dataset.timerResize };
      timer.dataset.timerGesture = handle ? "resize" : "drag";
    });
    listen(timer, "pointermove", event => {
      if (!gesture || gesture.id !== event.pointerId || !editable) return;
      const dx = event.clientX - gesture.clientX;
      const dy = event.clientY - gesture.clientY;
      const direction = gesture.direction;
      if (!direction) {
        place(gesture.x + dx, gesture.y + dy, gesture.scale);
        return;
      }
      const sx = direction.includes("w") ? -1 : direction.includes("e") ? 1 : 0;
      const sy = direction.includes("n") ? -1 : direction.includes("s") ? 1 : 0;
      const w = BASE_WIDTH;
      const h = gesture.height;
      // Project the pointer onto the resize direction to preserve content proportions.
      const delta = (sx * dx * w + sy * dy * h) / (sx * sx * w * w + sy * sy * h * h);
      const anchorX = gesture.x + (sx < 0 ? w * gesture.scale : 0);
      const anchorY = gesture.y + (sy < 0 ? h * gesture.scale : 0);
      const maxWidth = sx < 0 ? anchorX : host.clientWidth - anchorX;
      const maxHeight = sy < 0 ? anchorY : host.clientHeight - anchorY;
      const max = Math.min(limits().max, maxWidth / w, maxHeight / h);
      const scale = clamp(gesture.scale + delta, Math.min(limits().min, max), max);
      place(anchorX - (sx < 0 ? w * scale : 0), anchorY - (sy < 0 ? h * scale : 0), scale);
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      listen(timer, event, event => { if (gesture?.id === event.pointerId) finish(); });
    }
    listen(window, "blur", finish);
    const resize = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { finish(); render(); });
    });
    resize.observe(host);
    resize.observe(content);
    setEditable(editable);
    render();
    active = { timer, setEditable, dispose() {
      finish();
      controller.abort();
      resize.disconnect();
      cancelAnimationFrame(frame);
    } };
  }

  window.setPracticeTimerEditable = next => {
    editable = Boolean(next);
    active?.setEditable(editable);
  };
  const pointerMode = event => {
    if (typeof event.detail?.editable === "boolean") window.setPracticeTimerEditable(event.detail.editable);
  };
  document.addEventListener("practice-pointer-mode", pointerMode);
  window.addEventListener("practice-pointer-mode", pointerMode);
  window.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.repeat) window.setPracticeTimerEditable(true);
  }, { capture: true });
  document.addEventListener("pointerlockchange", () => window.setPracticeTimerEditable(!document.pointerLockElement));
  // next/script loads once; initialize again when client navigation mounts a new timer.
  new MutationObserver(initialize).observe(document.documentElement, { childList: true, subtree: true });
  initialize();
})();

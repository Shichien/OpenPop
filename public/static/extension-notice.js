// Inspect effects visible to the page, rather than guessing which extensions are installed.
function pageRoots(document) {
  const roots = [document];
  for (const root of roots) {
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
      // contentDocument is null for cross-origin frames.
      if (element.tagName === "IFRAME" && element.contentDocument) roots.push(element.contentDocument);
    }
  }
  return roots;
}

function isVisible(element) {
  if (!element.getClientRects().length || element.clientWidth === 0 || element.clientHeight === 0) return false;
  const style = element.ownerDocument.defaultView.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0
    && element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0;
}

function activeExtensions(roots) {
  const names = new Set();
  for (const root of roots) {
    // A hidden extension frame can remain after a site is excluded. Require visible activity.
    if (Array.from(root.querySelectorAll("iframe.vimium-ui-component-visible, #vimium-hint-marker-container .vimiumHintMarker")).some(isVisible)) names.add("Vimium");
    if (Array.from(root.querySelectorAll('iframe[title="Surfingkeys"]')).some(isVisible)) names.add("Surfingkeys");
    if (Array.from(root.querySelectorAll("style.darkreader, #dark-reader-style")).some((style) =>
      style.sheet && !style.sheet.disabled && style.sheet.cssRules.length > 0
      && (!style.media || style.ownerDocument.defaultView.matchMedia(style.media).matches)
    )) names.add("Dark Reader");
  }
  return Array.from(names);
}

export function detectActiveExtensions(document) {
  return activeExtensions(pageRoots(document));
}

// One notification per document visit. A refresh starts a new visit; dismissing never persists.
export function watchActiveExtensions(document, notify) {
  const view = document.defaultView;
  let finished = false;
  let scheduled = null;
  const observed = new Set();
  const observer = new view.MutationObserver((records) => {
    // Ignore the timer's text updates and ordinary game UI attribute changes.
    if (records.some((record) => record.type === "childList"
      ? record.target.nodeName === "STYLE" || Array.from(record.addedNodes).some((node) => node.nodeType === 1)
      : record.target.parentElement?.matches("style.darkreader, #dark-reader-style")
        || record.target.matches?.("iframe, .vimiumHintMarker, #vimium-hint-marker-container, style.darkreader, #dark-reader-style")
    )) schedule();
  });

  function stop() {
    finished = true;
    observer.disconnect();
    if (scheduled !== null) view.clearTimeout(scheduled);
    for (const root of observed) root.removeEventListener("load", schedule, true);
    observed.clear();
    view.removeEventListener("pagehide", stop);
  }

  function check() {
    scheduled = null;
    if (finished) return;
    const roots = pageRoots(document);
    const current = new Set(roots);
    // Drop observers on game frames removed during a version switch.
    for (const root of observed) if (!current.has(root)) {
      root.removeEventListener("load", schedule, true);
      observed.delete(root);
    }
    observer.disconnect();
    for (const root of roots) {
      observer.observe(root, {
        subtree: true, childList: true, characterData: true, attributes: true,
        attributeFilter: ["class", "style", "hidden", "media", "disabled"],
      });
      if (!observed.has(root)) {
        root.addEventListener("load", schedule, true);
        observed.add(root);
      }
    }
    const names = activeExtensions(roots);
    if (names.length) {
      stop();
      notify(names);
    }
  }

  function schedule() {
    if (!finished && scheduled === null) scheduled = view.setTimeout(check, 200);
  }

  view.addEventListener("pagehide", stop, { once: true });
  check();
  return stop;
}

const notice = document.getElementById("extension-notice");
if (notice) {
  watchActiveExtensions(document, (names) => {
    document.getElementById("extension-notice-text").textContent =
      `${names.join(", ")} is active on this page and may affect game controls or appearance. Disable it for this site in the extension settings.`;
    notice.hidden = false;
  });
  document.getElementById("extension-notice-close").addEventListener("click", () => {
    notice.hidden = true;
    // Return keyboard control to the game after clicking the notice.
    document.querySelector("iframe.game-runner")?.contentWindow?.focus();
  });
}

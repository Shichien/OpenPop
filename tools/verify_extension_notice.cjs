const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");

const source = fs.readFileSync(path.join(__dirname, "../public/static/extension-notice.js"));
const css = fs.readFileSync(path.join(__dirname, "../public/static/unity-practice.css"));
const markup = `<aside id="extension-notice" class="extension-notice" role="status" hidden><p id="extension-notice-text"></p><button id="extension-notice-close" aria-label="Dismiss extension notice">×</button></aside>`;
const activeTheme = '<style class="darkreader">body { color: rgb(230, 230, 230); }</style>';
const server = http.createServer((req, res) => {
  if (req.url === "/notice.js") { res.setHeader("Content-Type", "text/javascript"); res.end(source); return; }
  if (req.url === "/notice.css") { res.setHeader("Content-Type", "text/css"); res.end(css); return; }
  res.setHeader("Content-Type", "text/html");
  const initial = req.url === "/active" ? activeTheme : "";
  res.end(`<!doctype html><html><head>${initial}<link rel="stylesheet" href="/notice.css"></head><body>${markup}<script type="module" src="/notice.js"></script></body></html>`);
});

async function main() {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : { channel: "chrome" }),
    headless: true,
  });
  let passed = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const notice = page.locator("#extension-notice");
    async function reset(url = "/") { await page.goto(base + url); }
    async function hidden(label) { await page.waitForTimeout(350); assert.equal(await notice.isVisible(), false, label); passed++; }
    async function shown(name) { await notice.waitFor({ state: "visible" }); assert.match(await notice.innerText(), new RegExp(name)); passed++; }

    await reset();
    await hidden("A clean page must not warn");
    await page.evaluate(() => document.head.insertAdjacentHTML("beforeend", '<meta name="darkreader-lock"><style class="darkreader"></style><style class="darkreader" media="not all">body { color: red }</style><style class="darkreader" disabled>body { color: red }</style>'));
    // A disabled attribute on a style element has no browser semantics. Disable the sheet itself.
    await page.evaluate(() => document.querySelector("style[disabled]").sheet.disabled = true);
    await hidden("Lock markers and inactive styles must not warn");
    await page.evaluate(() => {
      const host = document.createElement("div");
      const shadow = host.attachShadow({ mode: "open" });
      shadow.innerHTML = '<iframe class="vimium-ui-component-hidden" style="display:none"></iframe><iframe title="Surfingkeys" style="height:0"></iframe>';
      document.body.append(host);
    });
    await hidden("Hidden extension UI must not warn");
    await page.evaluate(() => {
      const frame = Array.from(document.querySelectorAll("div")).find(e => e.shadowRoot).shadowRoot.querySelector("iframe");
      frame.className = "vimium-ui-component-visible";
      frame.style.display = "block";
    });
    await shown("Vimium");
    await page.locator("#extension-notice-close").click();
    await page.evaluate(theme => document.head.insertAdjacentHTML("beforeend", theme), activeTheme);
    await hidden("Dismissed notices must not reappear, even for another extension");

    await reset("/active");
    await shown("Dark Reader");
    await page.reload();
    await shown("Dark Reader");
    await page.setViewportSize({ width: 320, height: 640 });
    const bounds = await notice.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= 320, "Notice must fit a narrow screen");
    passed++;

    await reset();
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.className = "game-runner";
      frame.srcdoc = '<!doctype html><body><div id="extension-host"></div></body>';
      document.body.append(frame);
    });
    await page.waitForFunction(() => document.querySelector("iframe.game-runner")?.contentDocument?.getElementById("extension-host"));
    await page.evaluate(() => {
      const doc = document.querySelector("iframe.game-runner").contentDocument;
      const shadow = doc.getElementById("extension-host").attachShadow({ mode: "open" });
      shadow.innerHTML = '<iframe title="Surfingkeys" style="height:80px;width:200px"></iframe>';
      // Extensions attach their completed UI host to the document.
      doc.body.append(doc.getElementById("extension-host"));
    });
    await shown("Surfingkeys");
    await page.locator("#extension-notice-close").click();
    assert.equal(await page.evaluate(() => document.activeElement.className), "game-runner", "Dismiss must return focus to the game");
    passed++;

    await reset();
    await page.evaluate(() => {
      const old = document.createElement("iframe"); old.className = "game-runner"; document.body.append(old); old.remove();
      const next = document.createElement("iframe"); next.className = "game-runner";
      next.srcdoc = '<!doctype html><head><style class="darkreader">body {color: white}</style></head><body></body>';
      document.body.append(next);
    });
    await shown("Dark Reader");
    assert.deepEqual(errors, [], "No browser runtime errors");
    console.log(`Extension notice: ${passed} browser checks passed.`);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());

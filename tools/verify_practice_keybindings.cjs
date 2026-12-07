const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const base = process.argv[2] || "http://127.0.0.1:8032";
const version = process.argv[3] || "1.5.78.11833";
const candidate = path.resolve(process.argv[4] || `../output/original-practice-${version}-keybindings-20261207-v3`);
const out = path.resolve(process.argv[5] || `output/playwright/keybindings-${version}`);
fs.mkdirSync(out, { recursive: true });
const rawRoot = process.env.PRACTICE_RAW_ROOT;
const rawFiles = process.env.PRACTICE_RAW_FILES === "1";
const result = { version, checks: [], errors: [], logs: [] };
const server = http.createServer((req, res) => {
  let file = path.resolve(candidate, "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname));
  let raw = rawFiles;
  if (rawRoot && req.url.startsWith("/Build/")) {
    if (req.url.endsWith(".loader.js")) file = process.env.PRACTICE_RAW_LOADER;
    else if (req.url.endsWith(".data.br")) file = path.join(rawRoot, "webgl.data");
    else if (req.url.endsWith(".framework.js.br")) file = path.join(rawRoot, "build/debug_WebGL_wasm/build.framework.js");
    else if (req.url.endsWith(".wasm.br")) file = path.join(rawRoot, "build/debug_WebGL_wasm/build.wasm");
    raw = true;
  }
  if ((!raw && !file.startsWith(candidate + path.sep)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
  res.setHeader("Access-Control-Allow-Origin", "*");
  const name = file.replace(/\.br$/, "");
  res.setHeader("Content-Type", name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".js") ? "text/javascript" : "application/octet-stream");
  if (!raw && file.endsWith(".br")) res.setHeader("Content-Encoding", "br");
  fs.createReadStream(file).pipe(res);
});
async function main() {
  const files = rawRoot ? [".loader.js", ".framework.js.br", ".wasm.br", ".data.br"].map(suffix => path.basename(candidate) + suffix) : fs.readdirSync(path.join(candidate, "Build"));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const assets = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-gl=angle", "--use-angle=swiftshader"] });
  let page;
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    page = await context.newPage();
    page.on("console", msg => { result.logs.push({ type: msg.type(), text: msg.text() }); fs.appendFileSync(path.join(out, "live.log"), msg.text() + "\n"); if (msg.type() === "error" || /ORIGINAL_PRACTICE/.test(msg.text())) console.log(msg.text().slice(0, 250)); });
    page.on("pageerror", error => { result.errors.push(String(error)); console.error(error); });
    await page.addInitScript(v => {
      localStorage.setItem("hk-practice-version", v);
      localStorage.setItem("hk-practice-version-revision", "2");
    }, version);
    await page.route("**/api/practice/builds", async route => {
      const response = await route.fetch(); const manifest = await response.json();
      const build = manifest.versions.find(item => item.id === version);
      for (const [key, suffix] of Object.entries({ loaderUrl: ".loader.js", dataUrl: ".data.br", frameworkUrl: ".framework.js.br", codeUrl: ".wasm.br" })) {
        const name = files.find(file => file.endsWith(suffix));
        assert(name, "Missing candidate file: " + suffix);
        build[key] = assets + "/Build/" + name;
      }
      build.streamingAssetsUrl = assets + "/StreamingAssets"; build.r2Enabled = false;
      await route.fulfill({ response, json: manifest });
    });
    await page.route("**/*.loader.js", async route => {
      const response = await route.fetch();
      const text = await response.text();
      await route.fulfill({ response, body: text + "\n{ const original = window.createUnityInstance; window.createUnityInstance = (...args) => original(...args).then(instance => { window.__keybindingsTestUnity = instance; return instance; }); }" });
    });
    await page.goto(base, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("iframe.game-runner")?.contentWindow?.__originalPracticeKeyBindings?.playing && document.querySelector("iframe.game-runner")?.contentWindow?.__practiceProfileReady, null, { timeout: 240000 });
    async function state() { return page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__originalPracticeKeyBindings); }
    const initial = await state();
    assert.deepEqual(initial.actions.map(a => a.command).sort((a,b) => a-b), [...Array.from({length:17},(_,i)=>i+1),19]);
    assert.equal(initial.actions.find(a => a.command === 12).label, "F1");
    assert.match(await page.locator('[data-practice-command="12"]').innerText(), /F1/);
    result.checks.push("All 18 commands are registered and sidebar hints match native bindings");
    const frame = page.frameLocator("iframe.game-runner");
    await frame.locator("canvas").click();
    async function press(key) { await page.keyboard.down(key); await page.waitForTimeout(180); await page.keyboard.up(key); await page.waitForTimeout(120); }
    await page.waitForTimeout(700);
    await press("Escape");
    await page.waitForFunction(() => !document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.playing);
    await page.waitForTimeout(1200);
    // Instrument only the test loader to reach the same native UI methods used by menu buttons.
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("_UIManager", "UIGoToKeyboardMenu"));
    await page.waitForTimeout(1800);
    await page.screenshot({ path: path.join(out, "keyboard-menu-top.png") });
    const canvas = await frame.locator("canvas").boundingBox();
    await page.mouse.move(canvas.x + canvas.width / 2, canvas.y + canvas.height / 2);
    await page.mouse.wheel(0, 900);
    await page.waitForTimeout(650);
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("PracticeKey19", "Select"));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(out, "keyboard-menu-practice.png") });
    assert.deepEqual(result.errors, [], "No browser errors");
    assert(!result.logs.some(entry => /NullReferenceException|ArgumentException|MissingMethodException/.test(entry.text)), "No Unity binding or menu exceptions");
    result.checks.push("Native keyboard menu opens and scrolls without runtime exceptions");
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("PracticeKey12", "ListenForNewButton"));
    await page.waitForFunction(() => document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.listening);
    await page.waitForTimeout(300);
    await press("KeyP");
    await page.waitForFunction(() => {
      const state = document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings;
      return !state.listening && state.actions.find(action => action.command === 12).label === "P";
    });
    assert.equal(await page.locator('[data-practice-command="12"]').innerText(), "P");
    result.checks.push("Rebinding Noclip to P updates the native action and sidebar");
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("PracticeKey12", "ListenForNewButton"));
    await page.waitForFunction(() => document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.listening);
    await page.waitForTimeout(300);
    await press("Escape");
    await page.waitForFunction(() => !document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.listening);
    assert.equal((await state()).actions.find(action => action.command === 12).label, "P");
    result.checks.push("Cancelling a rebind keeps the existing key");
    await page.screenshot({ path: path.join(out, "keyboard-rebound.png") });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => document.querySelector("iframe.game-runner")?.contentWindow?.__originalPracticeKeyBindings?.playing, null, { timeout: 240000 });
    assert.equal((await state()).actions.find(action => action.command === 12).label, "P");
    result.checks.push("Rebound key survives a page reload");
    await page.frameLocator("iframe.game-runner").locator("canvas").click();
    const togglesBefore = result.logs.filter(entry => /ORIGINAL_PRACTICE_DEBUG_NOCLIP enabled/.test(entry.text)).length;
    await page.waitForTimeout(300);
    await press("KeyP");
    await page.waitForFunction(() => document.querySelector('[data-debug-method="ToggleNoclip"]').getAttribute("aria-pressed") === "true", null, { timeout: 10000 });
    await page.waitForTimeout(300);
    assert.equal(result.logs.filter(entry => /ORIGINAL_PRACTICE_DEBUG_NOCLIP enabled/.test(entry.text)).length, togglesBefore + 1);
    result.checks.push("The new key executes the action exactly once");
    await press("F1");
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-debug-method="ToggleNoclip"]').getAttribute("aria-pressed"), "true");
    result.checks.push("The former key no longer executes the rebound action");
    await page.waitForTimeout(300);
    await press("KeyP");
    await page.waitForFunction(() => document.querySelector('[data-debug-method="ToggleNoclip"]').getAttribute("aria-pressed") === "false");
    await page.waitForTimeout(700);
    await press("Escape");
    await page.waitForFunction(() => !document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.playing);
    await page.waitForTimeout(1200);
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("_UIManager", "UIGoToKeyboardMenu"));
    await page.waitForTimeout(1800);
    await page.locator("iframe.game-runner").evaluate(frame => frame.contentWindow.__keybindingsTestUnity.SendMessage("PracticeKey9", "ListenForNewButton"));
    await page.waitForFunction(() => document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings.listening);
    await page.waitForTimeout(300);
    await press("KeyP");
    await page.waitForFunction(() => {
      const state = document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings;
      return !state.listening && state.actions.find(a => a.command === 9).label === "P" && state.actions.find(a => a.command === 12).label === "";
    });
    result.checks.push("Assigning an occupied key removes the conflicting binding");
    const bounds = await page.frameLocator("iframe.game-runner").locator("canvas").boundingBox();
    await page.mouse.click(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.79);
    await page.waitForFunction(() => {
      const state = document.querySelector("iframe.game-runner").contentWindow.__originalPracticeKeyBindings;
      return state.actions.find(a => a.command === 9).bindings.some(b => b.keys?.[0] === "Key9") && state.actions.find(a => a.command === 12).label === "F1";
    });
    result.checks.push("The native Reset button restores all practice defaults");
    assert.deepEqual(result.errors, [], "No browser errors after rebinding");
    console.log(JSON.stringify(result.checks));
  } finally {
    if (page && !page.isClosed()) {
      result.finalState = await page.locator("iframe.game-runner").evaluate(frame => ({
        bindings: frame.contentWindow.__originalPracticeKeyBindings,
        activeElement: frame.contentDocument.activeElement?.tagName,
        frameFocused: frame.contentDocument.hasFocus(),
        game: frame.contentWindow.__originalPracticeState,
      }));
      await page.screenshot({ path: path.join(out, "final-state.png") });
    }
    fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(result, null, 2));
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());

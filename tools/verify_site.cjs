const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const baseUrl = process.argv[2] || "http://127.0.0.1:8011/";
const version = process.argv[3] || "1.5.12620";
const outputDir = path.resolve(process.argv[4] || `output/playwright/site-${version}`);

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

async function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader"],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await context.addInitScript((selectedVersion) => {
    window.localStorage.setItem("hk-practice-version", selectedVersion);
    window.localStorage.setItem("hk-practice-version-revision", "2");
  }, version);
  const page = await context.newPage();
  const candidate = process.env.PRACTICE_CANDIDATE_DIRECTORY;
  if (candidate) {
    const buildFiles = fs.readdirSync(path.resolve("runtime/unity-webgl", candidate, "Build"));
    await page.route("**/api/practice/builds", async (route) => {
      const response = await route.fetch();
      const manifest = await response.json();
      const build = manifest.versions.find((entry) => entry.id === version);
      ensure(build, `Unknown candidate game version: ${version}`);
      const base = `/unity-practice-builds/${candidate}`;
      for (const [key, suffix] of Object.entries({ loaderUrl: ".loader.js", dataUrl: ".data.br", frameworkUrl: ".framework.js.br", codeUrl: ".wasm.br" })) {
        const file = buildFiles.find((name) => name.endsWith(suffix));
        ensure(file, `Candidate asset missing: ${suffix}`);
        build[key] = `${base}/Build/${file}`;
      }
      build.streamingAssetsUrl = `${base}/StreamingAssets`;
      build.r2Enabled = false;
      await route.fulfill({ response, json: manifest });
    });
  }
  const errors = [];
  const warnings = [];
  const consoleLines = [];
  const failedResources = [];
  const errorLocations = [];
  page.on("response", (response) => {
    if (response.status() >= 400) failedResources.push({ url: response.url(), status: response.status() });
  });
  const heroResourceUrls = new Set();
  const unityResourceUrls = new Set();
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("/generated/hero/")) heroResourceUrls.add(url);
    if (url.includes("/unity-practice-builds/")) unityResourceUrls.add(url);
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => {
    const line = message.text().split("\n", 1)[0];
    consoleLines.push({ type: message.type(), text: message.text() });
    if (message.type() === "error") {
      errors.push(line);
      errorLocations.push({ message: line, location: message.location() });
    }
    if (message.type() === "warning") warnings.push(line);
  });

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("iframe.game-runner", { timeout: 30000 });
    let runner = null;
    const frameDeadline = Date.now() + 30000;
    while (!runner && Date.now() < frameDeadline) {
      runner = page.frames().find((frame) => frame.url().includes("/practice/runner?version="));
      if (!runner) await page.waitForTimeout(50);
    }
    ensure(runner, "pop runner frame did not attach");
    await runner.waitForSelector("#unity-canvas", { state: "attached", timeout: 30000 });

    const stateDeadline = Date.now() + 120000;
    let state = null;
    while (Date.now() < stateDeadline) {
      state = await runner.evaluate(() => {
        try {
          return JSON.parse(window.__originalPracticeState || "null");
        } catch {
          return null;
        }
      });
      if (state?.scene === "White_Palace_06" && state?.atBench === true) break;
      await page.waitForTimeout(100);
    }
    ensure(state?.scene === "White_Palace_06" && state?.atBench === true, `official seated entry did not load: ${JSON.stringify(state)}`);
    await page.waitForFunction(() => {
      try {
        return JSON.parse(window.render_game_to_text()).practice?.currentRoom === "White_Palace_06";
      } catch {
        return false;
      }
    }, undefined, { timeout: 10000 });
    const pageState = JSON.parse(await page.evaluate(() => window.render_game_to_text()));
    ensure(pageState.runningVersion === version, `site selected wrong version: ${JSON.stringify(pageState)}`);
    ensure(pageState.practice?.currentRoom === "White_Palace_06", `site bridge did not receive room state: ${JSON.stringify(pageState)}`);
    const siteOrigin = new URL(baseUrl).origin;
    const heroResources = [...heroResourceUrls];
    ensure(heroResources.length === 0, `Unused replay character assets loaded during startup: ${heroResources.join(" | ")}`);
    const unityResources = [...unityResourceUrls];
    if (candidate) {
      for (const suffix of [".loader.js", ".data.br", ".framework.js.br", ".wasm.br"]) {
        ensure(unityResources.some((url) => url.includes(`/unity-practice-builds/${candidate}/Build/`) && new URL(url).pathname.endsWith(suffix)), `Candidate Unity asset was not loaded: ${suffix}`);
      }
    }
    await page.screenshot({ path: path.join(outputDir, "site-seated.png") });
    const unexpectedErrors = errors;
    const startupWarnings = warnings.filter((line) => /OnLevelWasLoaded|DontDestroyOnLoad only works/.test(line));
    const summary = { baseUrl, version, candidate, state, pageState, heroResources, unityResources, errors, warnings, consoleLines, failedResources, errorLocations, startupWarnings, unexpectedErrors };
    fs.writeFileSync(path.join(outputDir, "summary.json"), JSON.stringify(summary, null, 2));
    ensure(unexpectedErrors.length === 0, `pop browser errors: ${unexpectedErrors.join(" | ")}`);
    ensure(startupWarnings.length === 0, `Unity startup warnings: ${startupWarnings.join(" | ")}`);
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exitCode = 1;
});

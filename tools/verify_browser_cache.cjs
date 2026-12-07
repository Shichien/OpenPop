const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const baseUrl = process.argv[2] || 'http://127.0.0.1:8011/';
const version = process.argv[3] || '1.5.78.11833';
const outputDir = path.resolve(process.argv[4] || 'output/playwright/cache-refresh');
const assetPattern = /\.(data|wasm|framework\.js)\.br(?:\?|$)/;
const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function main() {
  fs.mkdirSync(outputDir, { recursive: true });
  const profile = fs.mkdtempSync(path.join(outputDir, 'profile-'));
  const summary = { baseUrl, version, phases: [] };
  let context;
  async function open() {
    context = await chromium.launchPersistentContext(profile, {
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
        : { channel: 'chrome' }),
      headless: true, viewport: { width: 1280, height: 720 },
      args: ['--use-gl=angle', '--use-angle=swiftshader'],
    });
    await context.addInitScript((id) => {
      localStorage.setItem('hk-practice-version', id);
      localStorage.setItem('hk-practice-version-revision', '2');
    }, version);
    return context.pages()[0] || await context.newPage();
  }
  async function measure(page, name, reload, disableHttpCache) {
    const phase = { name, assets: [], workerDownloads: [], heroImages: [], buildRequests: 0 };
    summary.phases.push(phase);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: disableHttpCache });
    cdp.on('Network.responseReceived', ({ response }) => {
      if (assetPattern.test(response.url)) phase.assets.push({
        url: response.url, status: response.status,
        fromServiceWorker: Boolean(response.fromServiceWorker),
        fromDiskCache: Boolean(response.fromDiskCache),
      });
    });
    const onRequest = (request) => {
      if (assetPattern.test(request.url()) && request.serviceWorker()) phase.workerDownloads.push(request.url());
      if (/\/generated\/hero\/.*\.png/.test(request.url())) phase.heroImages.push(request.url());
      if (new URL(request.url()).pathname === '/api/practice/builds') phase.buildRequests++;
    };
    context.on('request', onRequest);
    const began = Date.now();
    if (reload) await page.reload({ waitUntil: 'domcontentloaded' });
    else await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.render_game_to_text === 'function'
      && JSON.parse(window.render_game_to_text()).mode === 'running', null, { timeout: 180000 });
    phase.readyMs = Date.now() - began;
    phase.state = await page.evaluate(() => JSON.parse(window.render_game_to_text()));
    assert(phase.state.runningVersion === version, 'Wrong version loaded');
    const urls = (await context.request.get(new URL('/api/practice/builds', baseUrl).href).then(r => r.json()))
      .versions.find(b => b.id === version);
    const expected = ['dataUrl', 'frameworkUrl', 'codeUrl'].map(k => new URL(urls[k], baseUrl).href);
    await page.waitForFunction(async (expected) => {
      const cache = await caches.open('openpop-unity-assets-v1');
      return (await Promise.all(expected.map(url => cache.match(url)))).every(Boolean);
    }, expected, { timeout: 60000, polling: 1000 });
    context.off('request', onRequest);
    await cdp.detach();
    assert(phase.assets.length === 3, `Expected all three game assets: ${JSON.stringify(phase.assets)}`);
    if (disableHttpCache) {
      assert(phase.assets.every(asset => asset.fromServiceWorker), 'Game assets did not use the service worker');
      assert(phase.workerDownloads.length === 0, `Game assets downloaded again: ${phase.workerDownloads}`);
    }
    console.log(JSON.stringify({ name, readyMs: phase.readyMs, workerDownloads: phase.workerDownloads.length, heroImages: phase.heroImages.length, buildRequests: phase.buildRequests }));
  }
  try {
    let page = await open();
    await measure(page, 'cold', false, false);
    await measure(page, 'reload-without-http-cache', true, true);
    await context.close();
    page = await open();
    await measure(page, 'browser-restart-without-http-cache', false, true);
  } finally {
    if (context) await context.close();
    fs.writeFileSync(path.join(outputDir, 'summary.json'), JSON.stringify(summary, null, 2));
  }
}
main().catch(error => { console.error(error.stack || error); process.exitCode = 1; });

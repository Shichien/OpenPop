const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:8011';
const output = path.resolve(process.argv[3] || 'output/playwright/render-resolution');
const packages = process.env.PRACTICE_ASSET_DIRECTORY;
(async () => {
 fs.mkdirSync(output, { recursive: true });
 const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader'] });
 const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
 await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
 const page = await context.newPage();
 const errors = [], assets = [], results = [];
 page.on('pageerror', e => errors.push(e.message));
 page.on('request', r => { if (r.url().includes('/unity-practice-builds/')) assets.push(r.url()); });
 let server;
 if (packages) {
  server = createServer((request, response) => {
   const pathname = new URL(request.url, 'http://localhost').pathname;
   const file = path.resolve(packages, '.' + pathname.replace('/unity-practice-builds', ''));
   if (!file.startsWith(path.resolve(packages) + path.sep) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
   response.writeHead(200, { 'Content-Type': file.includes('.wasm') ? 'application/wasm' : file.includes('.js') ? 'application/javascript' : 'application/octet-stream', 'Access-Control-Allow-Origin': '*', ...(file.endsWith('.br') ? { 'Content-Encoding': 'br' } : {}) });
   fs.createReadStream(file).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await page.route('**/api/practice/builds', async route => {
   const response = await route.fetch(), manifest = await response.json();
   for (const build of manifest.versions) for (const key of ['loaderUrl', 'dataUrl', 'frameworkUrl', 'codeUrl', 'streamingAssetsUrl']) {
    build[key] = `http://127.0.0.1:${server.address().port}${new URL(build[key]).pathname}`;
   }
   await route.fulfill({ response, json: manifest });
  });
 }

 try {
  await page.goto(base + '/practice');
  for (const version of ['1.5.78.11833', '1.5.12620']) {
   if (version === '1.5.12620') await page.locator(`input[name="game-version"][value="${version}"]`).locator("..").click();
   await page.waitForFunction(v => document.querySelector('iframe.game-runner')?.src.includes(v) && document.querySelector('#loading-screen')?.hidden, version, { timeout: 180000 });
   const frame = page.frameLocator('iframe.game-runner');
   const scene = await frame.locator('#unity-canvas').evaluate(c => { window.__resolutionTestCanvas = c; return JSON.parse(window.__originalPracticeState).scene; });
   const before = assets.length, sizes = [];
   assert.equal(await frame.locator('#unity-canvas').evaluate(c => c.height), version === '1.5.78.11833' ? 720 : 1080);
   for (const height of [720, 1080, 1440, 2160, 720, 1080]) {
    await page.locator(`input[name="render-resolution"][value="${height}"]`).locator("..").click();
    await page.waitForFunction(h => document.querySelector('#resolution-status').textContent.endsWith(String(h)), height);
    const size = await frame.locator('#unity-canvas').evaluate(async c => {
     await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
     const gl = c.getContext('webgl2') || c.getContext('webgl'), rect = c.getBoundingClientRect();
     return { width: c.width, height: c.height, bufferWidth: gl.drawingBufferWidth, bufferHeight: gl.drawingBufferHeight, cssWidth: rect.width, cssHeight: rect.height, sameCanvas: c === window.__resolutionTestCanvas, scene: JSON.parse(window.__originalPracticeState).scene };
    });
    assert.equal(size.width, height * 16 / 9); assert.equal(size.height, height);
    assert.equal(size.bufferWidth, size.width); assert.equal(size.bufferHeight, height);
    assert.equal(size.sameCanvas, true); assert.equal(size.scene, scene); assert.equal(size.cssWidth * 9, size.cssHeight * 16);
    sizes.push(size);
    if ([720, 2160].includes(height) && sizes.length <= 4) await page.screenshot({ path: path.join(output, `${version}-${height}p.png`) });
   }
   assert.equal(assets.length, before, 'Resolution change downloaded game files');
   await page.setViewportSize({ width: 1050, height: 750 });
   assert.equal(await frame.locator('#unity-canvas').evaluate(c => c.height), 1080);
   await page.setViewportSize({ width: 1440, height: 900 });
   results.push({ version, sizes, extraAssetRequests: assets.length - before });
  }
  await page.reload();
  await page.waitForFunction(() => document.querySelector('iframe.game-runner')?.contentDocument?.querySelector('#unity-canvas')?.height === 720, null, { timeout: 60000 });
  assert.equal(await page.locator('input[name="render-resolution"]:checked').inputValue(), '720');
  assert.deepEqual(errors, []);
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify({ results, reloadDefault: 720, errors }, null, 2));
  console.log(JSON.stringify({ versions: results.map(r => r.version), checks: ['four WebGL sizes', 'same canvas and scene', 'no downloads', 'version retains quality', 'resize retains quality', 'reload defaults 720p', 'DPR 2'], errors, output }));
 } catch(e) { await page.screenshot({path:path.join(output,'failure.png')}); console.log((await page.locator('body').innerText()).slice(0,500)); throw e; } finally { await browser.close(); server?.closeAllConnections(); server?.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

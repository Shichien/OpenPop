const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function main() {
  const base = process.argv[2] || 'http://127.0.0.1:18543';
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  await page.route('**/practice/runner?**', route => route.fulfill({
    contentType: 'text/html',
    body: `<script>
      const version = new URLSearchParams(location.search).get('version');
      parent.postMessage({type:'practice-runner-mounted',version},location.origin);
      parent.postMessage({type:'practice-runner-ready',version},location.origin);
    </script>`,
  }));
  try {
    await page.goto(`${base}/practice`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof render_game_to_text === 'function' && JSON.parse(render_game_to_text()).mode === 'running');
    const runner = page.frames().find(frame => frame.url().includes('/practice/runner?'));
    const publish = async (splitTimes, phase = 'running') => {
      await runner.evaluate(({ splitTimes, phase }) => parent.postMessage({
        type: 'practice-runner-state', version: new URLSearchParams(location.search).get('version'),
        currentRoom: 'White_Palace_19', paused: false,
        timer: { phase, gameTimeSeconds: splitTimes.at(-1) || 0, realTimeSeconds: 60,
          activeSplitIndex: splitTimes.length, splitTimes, paused: false, eventSerial: splitTimes.length, lastEvent: 'split' },
      }, location.origin), { splitTimes, phase });
      await page.waitForFunction(count => JSON.parse(render_game_to_text()).timer.splits.filter(split => split.actualSeconds != null).length === count, splitTimes.length);
    };
    const readRows = () => page.locator('#timer-splits li').evaluateAll(rows => rows.map(row => Array.from(row.querySelectorAll('time'), time => time.textContent)));
    await publish([43.69, 56.21]);
    assert.deepEqual(await readRows(), [['43.69', '43.69'], ['12.52', '56.21'], ['—', '—'], ['—', '—']]);
    await runner.evaluate(() => parent.postMessage({
      type: 'practice-runner-replay-complete', version: new URLSearchParams(location.search).get('version'),
      replay: { sceneName: 'White_Palace_17', totalTime: 56.21 - 43.69, frames: [{elapsed:0}, {elapsed:12.52}] },
    }, location.origin));
    await page.locator('#replay-export-prompt').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#replay-export-title').textContent(), 'Room 2 · 12.52');
    // A queued recording keeps its own room duration after later splits and resets.
    await publish([43.69, 56.21, 81.71, 125.96], 'finished');
    assert.deepEqual(await readRows(), [['43.69', '43.69'], ['12.52', '56.21'], ['25.50', '1:21.71'], ['44.25', '2:05.96']]);
    assert.equal(await page.locator('#replay-export-title').textContent(), 'Room 2 · 12.52');
    const output = path.resolve('output/playwright/room-times');
    fs.mkdirSync(output, { recursive: true });
    await page.locator('#live-timer').screenshot({ path: path.join(output, 'room-times.png') });
    await publish([], 'waiting');
    assert.deepEqual(await readRows(), Array.from({length:4}, () => ['—', '—']));
    assert.equal(await page.locator('#replay-export-title').textContent(), 'Room 2 · 12.52');
    assert.deepEqual(errors, []);
    console.log('房间耗时、累计耗时、底部房间耗时、跨分钟和重置检查通过');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });



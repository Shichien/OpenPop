const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const baseUrl = process.argv[2] || 'http://127.0.0.1:8015/';

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  let manifestRequests = 0;
  const atlasRequests = [];
  const origin = new URL(baseUrl).origin;
  await page.route('**/practice/runner?**', route => route.fulfill({
    contentType: 'text/html', body: `<script>
      const version = new URLSearchParams(location.search).get('version');
      const send = (type, extra = {}) => parent.postMessage({type, version, ...extra}, location.origin);
      addEventListener('message', event => {
        if (event.data.type === 'practice-runner-build') {
          send('practice-runner-ready');
          send('practice-runner-state', {currentRoom: 'White_Palace_18', paused: true});
        }
      });
      send('practice-runner-mounted');
    </script>`,
  }));
  await page.route('**/api/practice/replay?**', route => route.fulfill({ json: { runs: [], projection: {} } }));
  await page.route('**/api/hero-animation?**', route => {
    manifestRequests++;
    return route.fulfill({ json: { hero: {
      clips: { idle: { loop: true, frames: [{ collection_id: 1, sprite_id: 1 }] } },
      collections: { 1: { sprites: { 1: { atlas_texture_id: 1, packed_rotation: 'none' } } } },
      atlases: {
        1: { texture_id: 1, image_url: `${origin}/test-atlas/used.png` },
        2: { texture_id: 2, image_url: `${origin}/test-atlas/unused.png` },
      },
    } } });
  });
  await page.route('**/test-atlas/*.png', route => {
    atlasRequests.push(route.request().url());
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') });
  });
  await page.route('**/api/social/replays/test-*', route => route.fulfill({ json: { replay: {
    scene_name: 'White_Palace_18', frame_count: 2, total_time: 1,
    frame_states: [{ anim_clip: 'idle', anim_frame: 0 }, { anim_clip: 'idle', anim_frame: 0 }],
  } } }));
  try {
    await page.goto(baseUrl);
    await page.waitForFunction(() => typeof render_game_to_text === 'function'
      && JSON.parse(render_game_to_text()).replayGhost.status === 'No replays to show for this room');
    assert.equal(manifestRequests, 0, 'Startup requested the replay manifest');
    assert.equal(atlasRequests.length, 0, 'Startup downloaded replay images');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('practice-replay-selection-change', {
      detail: { sceneName: 'White_Palace_18', selected: [{ runId: 'test-one' }, { runId: 'test-two' }] },
    })));
    await page.waitForFunction(() => JSON.parse(render_game_to_text()).replayGhost.selectedCount === 2);
    assert.equal(manifestRequests, 1, 'Replay manifest was fetched more than once');
    assert.deepEqual(atlasRequests, [`${origin}/test-atlas/used.png`]);
    assert.deepEqual(await page.evaluate(() => JSON.parse(render_game_to_text()).replayGhost.loadFailures), []);
    console.log('回放按需加载通过：启动零请求，选择两条回放只加载一次清单和一张所需贴图。');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

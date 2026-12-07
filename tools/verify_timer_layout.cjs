const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:18543';
const out = path.resolve(process.argv[3] || 'output/playwright/timer-layout');
const loader = `
window.__unityMessages = [];
window.__mockState = {scene:'White_Palace_06',gameState:'PLAYING',uiState:'PLAYING',transitionState:'WAITING_TO_TRANSITION',acceptingInput:true,paused:false,enteringScene:false,completed:false,atBench:true,heroX:2,heroY:3,cameraX:0,cameraY:0,timer:{phase:'waiting',gameTimeSeconds:0,realTimeSeconds:0,activeSplitIndex:0,splitTimes:[],paused:false,pauseReason:'',eventSerial:0,lastEvent:''}};
window.__publish = () => window.__originalPracticeState = JSON.stringify(window.__mockState);
window.__publish();
window.createUnityInstance = async () => {
 const instance = { SendMessage:(...args)=>{
   window.__unityMessages.push(args);
   if(args[1]==='ImportPracticeProfile') console.log('ORIGINAL_PRACTICE_PROFILE_LOADED');
   if(args[1]==='TogglePauseGame') { window.__mockState.uiState=window.__mockState.uiState==='PLAYING'?'PAUSED':'PLAYING'; window.__publish(); }
   if(args[1]==='ResetPracticeTimer') {
     Object.assign(window.__mockState.timer,{phase:'waiting',gameTimeSeconds:0,realTimeSeconds:0,activeSplitIndex:0,splitTimes:[],lastEvent:'manual-reset',eventSerial:window.__mockState.timer.eventSerial+1});
     window.__publish();
   }
 }, Quit:async()=>{} };
 window.OriginalPracticeHandleKeyDown = event => {
   if(event.code !== 'F5') return false;
   event.preventDefault();
   if(!event.repeat) instance.SendMessage('Original WebGL Practice Launcher','ResetPracticeTimer');
   return true;
 };
 window.addEventListener('keydown', window.OriginalPracticeHandleKeyDown, true);
 window.addEventListener('keydown',event=>{
   if(event.code !== 'Escape' || event.repeat) return;
   window.__mockState.uiState = window.__mockState.uiState === 'PLAYING' ? 'PAUSED' : 'PLAYING';
   window.__mockState.timer.paused = window.__mockState.uiState !== 'PLAYING';
   window.__publish();
 });
 console.log('ORIGINAL_PRACTICE_DEBUG_READY');
 return instance;
};`;
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
 const result={checks:[]};
 try {
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await context.newPage();
  const errors=[]; page.on('pageerror',error=>{errors.push(String(error));console.error('pageerror:',String(error));}); page.on('console',m=>{if(m.type()==='error')console.error('console:',m.text());});
  const version='1.5.78.11833';
  const build={id:version,available:true,loaderUrl:'/mock-timer.loader.js',dataUrl:'/mock.data',frameworkUrl:'/mock.framework.js',codeUrl:'/mock.wasm',streamingAssetsUrl:'/mock-stream',companyName:'Team Cherry',productName:'Hollow Knight',productVersion:version};
  await page.route('**/api/practice/builds',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({defaultVersion:version,versions:[build]})}));
  await page.route('**/mock-timer.loader.js',r=>r.fulfill({contentType:'text/javascript',body:loader}));
  await page.route('**/api/practice/profile?**',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({userId:null,profile:null})}));
  await page.goto(base+'/practice',{waitUntil:'domcontentloaded'});
  try { await page.waitForFunction(()=>window.render_game_to_text && JSON.parse(window.render_game_to_text()).mode==='running'); } catch(error) { console.error(await page.evaluate(()=>({text:document.body.innerText,state:window.render_game_to_text?.()}))); throw error; }
  let frame=page.frames().find(f=>f.url().includes('/practice/runner?'));
  assert(frame,'Runner did not mount');
  await frame.evaluate(()=>{Object.assign(window.__mockState,{scene:'White_Palace_18',atBench:false});Object.assign(window.__mockState.timer,{phase:'running',gameTimeSeconds:12.34,realTimeSeconds:14.5,eventSerial:1,lastEvent:'start'});window.__publish();});
  await page.waitForFunction(()=>JSON.parse(window.render_game_to_text()).timer.elapsedSeconds===12.34);
  await frame.locator('#unity-canvas').click();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>JSON.parse(window.render_game_to_text()).practice.paused===true);
  result.checks.push('escape-in-game-frame-reaches-parent');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='true');
  const bounds=async()=>page.locator('#live-timer').boundingBox();
  const hostBounds=()=>page.locator('#game-host').boundingBox();
  await page.locator('#timer-layout-toggle').click();
  for(const corner of ['top-left','bottom-left','bottom-right','top-right']) {
    await page.locator(`[data-timer-corner="${corner}"]`).click();
    const box=await bounds(); const host=await hostBounds();
    assert(Math.abs(box.x-(corner.endsWith('right')?host.x+host.width-box.width:host.x))<2,corner+' x');
    assert(Math.abs(box.y-(corner.startsWith('bottom')?host.y+host.height-box.height:host.y))<2,corner+' y');
  }
  result.checks.push('all-four-corner-buttons');
  await page.locator('#timer-background-opacity').fill('0');
  const opacity=await page.evaluate(()=>{const timer=document.querySelector('#live-timer');return {background:getComputedStyle(timer).backgroundColor,text:getComputedStyle(document.querySelector('#timer-clock')).opacity,header:getComputedStyle(document.querySelector('.live-timer-header')).backgroundImage};});
  assert(/rgba\(18, 18, 18, 0\)/.test(opacity.background),JSON.stringify(opacity));
  assert.equal(opacity.text,'1');
  result.checks.push('transparent-background-keeps-text-opaque');
  await page.locator('#timer-background-opacity').fill('65');
  await page.locator('[data-timer-corner="top-left"]').click();
  await page.locator('#timer-layout-toggle').click();
  let box=await bounds();
  await page.mouse.move(box.x+100,box.y+15);await page.mouse.down();await page.mouse.move(box.x+260,box.y+115,{steps:10});await page.mouse.up();
  const moved=await bounds();assert(moved.x>box.x+140 && moved.y>box.y+80,'Header drag did not move timer');
  result.checks.push('header-drag-moves-timer');
  box=await bounds();
  await page.mouse.move(box.x+box.width-2,box.y+box.height-2);await page.mouse.down();await page.mouse.move(box.x+box.width+100,box.y+box.height+100,{steps:10});await page.mouse.up();
  const enlarged=await bounds();assert(enlarged.width>box.width+50 && enlarged.height>box.height+50,'Corner drag did not enlarge timer');
  const scale=await page.locator('#timer-layout-content').evaluate(e=>getComputedStyle(e).transform);
  assert(!['none','matrix(1, 0, 0, 1, 0, 0)'].includes(scale),'Content did not scale');
  result.checks.push('corner-resize-scales-content');
  await frame.locator('#unity-canvas').click({position:{x:20,y:20}});await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='false');
  assert(await page.locator('#timer-layout-toggle').isHidden(),'Settings remain visible after resuming');
  box=await bounds();await page.mouse.move(box.x+100,box.y+15);await page.mouse.down();await page.mouse.move(box.x+200,box.y+115,{steps:5});await page.mouse.up();
  assert.deepEqual(await bounds(),box,'Timer moved while running');
  result.checks.push('resuming-game-disables-dragging');
  await frame.locator('#unity-canvas').click({position:{x:20,y:20}});await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='true');
  await page.locator('#timer-layout-toggle').click();
  await page.locator('#timer-background-opacity').focus();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='false');
  assert(await page.locator('#timer-layout-settings').isHidden(),'Escape from slider did not close settings');
  result.checks.push('escape-from-focused-slider-resumes-game');
  const saved=await page.evaluate(()=>localStorage.getItem('hk-practice-timer-layout-v1'));
  assert.equal(JSON.parse(saved).opacity,65);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.render_game_to_text && JSON.parse(window.render_game_to_text()).mode==='running');
  const restored=await bounds();assert(Math.abs(restored.x-enlarged.x)<2&&Math.abs(restored.width-enlarged.width)<2,'Saved geometry was not restored');
  assert.equal(await page.locator('#live-timer').evaluate(e=>e.style.getPropertyValue('--timer-background')),'0.65');
  result.checks.push('layout-and-opacity-survive-reload');
  frame=page.frames().find(f=>f.url().includes('/practice/runner?'));
  await frame.locator('#unity-canvas').click({position:{x:20,y:20}});await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='true');
  await page.setViewportSize({width:420,height:650});
  await page.waitForTimeout(150);
  const small=await bounds();const smallHost=await hostBounds();
  assert(small.x>=smallHost.x-1 && small.y>=smallHost.y-1 && small.x+small.width<=smallHost.x+smallHost.width+1 && small.y+small.height<=smallHost.y+smallHost.height+1,'Timer escaped narrow viewport');
  result.checks.push('small-viewport-keeps-timer-inside-game');
  await page.setViewportSize({width:1440,height:900});
  await page.waitForTimeout(150);

  await page.locator('[data-debug-method=ResetPracticeTimer]').click();
  await page.waitForFunction(()=>JSON.parse(window.render_game_to_text()).timer.elapsedSeconds===0);
  assert.equal(await frame.evaluate(()=>window.__unityMessages.filter(m=>m[1]==='ResetPracticeTimer').length),1,'Reset button should send one command');
  await page.locator('[data-debug-method=ResetPracticeTimer]').focus();
  await page.keyboard.down('F5'); await page.keyboard.down('F5'); await page.keyboard.up('F5');
  await frame.waitForFunction(()=>window.__unityMessages.filter(m=>m[1]==='ResetPracticeTimer').length===2);
  result.checks.push('parent-f5-resets-once-despite-key-repeat');
  await frame.locator('#unity-canvas').click();
  await page.keyboard.down('F5'); await page.keyboard.down('F5'); await page.keyboard.up('F5');
  assert.equal(await frame.evaluate(()=>window.__unityMessages.filter(m=>m[1]==='ResetPracticeTimer').length),3,'Frame F5 should send one command');
  result.checks.push('frame-f5-resets-once-despite-key-repeat');
  assert.deepEqual(errors,[],'Browser errors');
  await page.screenshot({path:path.join(out,'timer-layout.png')});
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

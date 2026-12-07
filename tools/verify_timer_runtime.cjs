const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const base = process.env.PRACTICE_BASE_URL || 'http://127.0.0.1:18543';
const version = process.argv[2] || '1.5.78.11833';
const root = path.resolve(process.argv[3] || `output/original-practice-${version}-lifecycle-20261126-v8`);
const out = path.resolve(process.argv[4] || `output/playwright/timer-runtime-${version}`);
const checkpoint = (label, state) => { result.steps.push({label,state}); fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2)); console.log(label,JSON.stringify(state.timer)); };
const result = {version,steps:[],errors:[]};
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const server=http.createServer((request,response)=>{
  const url=new URL(request.url,'http://localhost');
  let file=path.resolve(root,'.'+decodeURIComponent(url.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){response.writeHead(404).end();return;}
  const extension=path.extname(file.replace(/\.br$/,''));
  response.writeHead(200,{'Content-Type':extension==='.js'?'text/javascript':extension==='.wasm'?'application/wasm':'application/octet-stream','Access-Control-Allow-Origin':'*','Cache-Control':'no-store',...(file.endsWith('.br')?{'Content-Encoding':'br'}:{})});
  fs.createReadStream(file).pipe(response);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const assetBase='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--use-gl=angle','--use-angle=swiftshader']});
 try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.on('pageerror',error=>result.errors.push(String(error)));
  await page.addInitScript(v=>{localStorage.setItem('hk-practice-version',v);localStorage.setItem('hk-practice-version-revision','2');},version);
  const files=fs.readdirSync(path.join(root,'Build'));
  const build={id:version,available:true,productName:'Hollow Knight',companyName:'Team Cherry',productVersion:version,streamingAssetsUrl:assetBase+'/StreamingAssets'};
  for(const [key,suffix] of Object.entries({loaderUrl:'.loader.js',dataUrl:'.data.br',frameworkUrl:'.framework.js.br',codeUrl:'.wasm.br'})) {const file=files.find(f=>f.endsWith(suffix));assert(file,'Missing '+suffix);build[key]=assetBase+'/Build/'+file;}
  await page.route('**/api/practice/builds',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({defaultVersion:version,versions:[build]})}));
  await page.route('**/api/practice/profile?**',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({userId:null,profile:null})}));
  await page.route('**/*.loader.js',async route=>{const response=await route.fetch();const source=await response.text();await route.fulfill({response,body:source+'\nconst originalCreateUnityInstance=window.createUnityInstance;window.createUnityInstance=async(...args)=>{const instance=await originalCreateUnityInstance(...args);window.__timerTestUnity=instance;return instance;};'});});
  await page.goto(base+'/practice',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.render_game_to_text && JSON.parse(window.render_game_to_text()).mode==='running',null,{timeout:240000});
  const frame=page.frames().find(f=>f.url().includes('/practice/runner?'));
  const state=()=>frame.evaluate(()=>JSON.parse(window.__originalPracticeState));
  const cmd=method=>frame.evaluate(method=>window.__timerTestUnity.SendMessage('Original WebGL Practice Launcher',method),method);
  const wait=async(predicate,label,timeout=30000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){const s=await state();if(predicate(s))return s;await page.waitForTimeout(100);}throw Error(label+': '+JSON.stringify(await state()));};
  const hold=async(key,ms)=>{await frame.locator('#unity-canvas').focus();await page.keyboard.down(key);await page.waitForTimeout(ms);await page.keyboard.up(key);await page.waitForTimeout(150);};
  const fly=async(x,y)=>{const room=(await state()).scene;await cmd('ToggleNoclip');await page.waitForTimeout(150);try{let speed=.02;for(let i=0;i<180;i++){const before=await state();if(before.scene!==room)return;const dx=x-before.heroX,dy=y-before.heroY;if(Math.abs(dx)<1.25&&Math.abs(dy)<1.25)break;const horizontal=Math.abs(dx)>=Math.abs(dy),delta=horizontal?dx:dy;const ms=Math.max(1,Math.min(250,Math.abs(delta)/speed*.72));await hold(horizontal?(delta<0?'ArrowLeft':'ArrowRight'):(delta<0?'ArrowDown':'ArrowUp'),ms);const after=await state();if(after.scene!==room)return;const moved=Math.abs(horizontal?after.heroX-before.heroX:after.heroY-before.heroY);if(moved>.02)speed=Math.max(.008,Math.min(.08,moved/ms));if(i===179)throw Error('Could not reach target');}}finally{await cmd('ToggleNoclip');}await page.waitForTimeout(350);};
  await wait(s=>s.atBench&&s.scene==='White_Palace_06','initial bench');
  await frame.evaluate(()=>{window.__escapeLog=[];for(const type of ['keydown','keyup']) window.addEventListener(type,e=>{if(e.code==='Escape')window.__escapeLog.push({type,keyCode:e.keyCode,trusted:e.isTrusted,target:e.target.tagName,active:document.activeElement.tagName,time:performance.now()});},true);});
  for(let i=0;i<20&&(await state()).atBench;i++){await hold('ArrowLeft',100);await page.waitForTimeout(200);}
  await wait(s=>!s.atBench&&s.acceptingInput,'leave bench');await page.waitForTimeout(1400);
  await fly(-.5,8.5);await hold('ArrowLeft',1500);
  await wait(s=>s.scene==='White_Palace_18'&&s.acceptingInput&&s.timer.phase==='running','timer start');await page.waitForTimeout(1000);
  const before=await state();assert(before.timer.gameTimeSeconds>0);checkpoint('before-death',before);
  await frame.evaluate(()=>window.__timerTestUnity.SendMessage('Knight','TakeHealth',Math.max(0,JSON.parse(window.__originalPracticeState).health-1)));
  await fly(250,.5);
  const after=await wait(s=>s.atBench&&s.scene==='White_Palace_06'&&s.health>0,'death respawn',45000);
  assert.equal(after.timer.phase,'running');assert(after.timer.gameTimeSeconds>=before.timer.gameTimeSeconds);assert.deepEqual(after.timer.splitTimes,before.timer.splitTimes);assert.equal(after.timer.attemptId,before.timer.attemptId);checkpoint('death-preserves-timer',after);
  await page.waitForTimeout(1100);const resting=await state();assert.equal(resting.timer.gameTimeSeconds,after.timer.gameTimeSeconds);assert(resting.timer.realTimeSeconds>after.timer.realTimeSeconds);checkpoint('waiting-room-pauses-game-time',resting);
  await frame.locator('#unity-canvas').focus();await page.keyboard.down('Escape');await page.waitForTimeout(120);await page.keyboard.up('Escape');
  await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='true');
  await wait(s=>s.gameState==='PAUSED'&&s.uiState==='PAUSED','official pause menu');await page.waitForTimeout(800);
  await page.locator('#timer-layout-toggle').click();await page.locator('#timer-background-opacity').focus();await page.keyboard.down('Escape');await page.waitForTimeout(120);await page.keyboard.up('Escape');
  try { await wait(s=>s.gameState==='PLAYING'&&s.uiState==='PLAYING','official resume');await page.waitForFunction(()=>document.querySelector('#live-timer').dataset.timerEditable==='false'); } catch(error) { console.error('ESC state',JSON.stringify(await state()),await frame.evaluate(()=>window.__escapeLog)); throw error; } checkpoint('escape-from-timer-restores-game',await state());
  await frame.locator('#unity-canvas').focus();await page.keyboard.press('F5');
  const reset=await wait(s=>s.timer.phase==='waiting'&&s.timer.gameTimeSeconds===0&&s.timer.realTimeSeconds===0,'F5 manual reset');assert.deepEqual(reset.timer.splitTimes,[]);checkpoint('f5-manually-resets',reset);
  await page.screenshot({path:path.join(out,'verified.png')});
  assert.deepEqual(result.errors,[]);
 } finally { await browser.close(); await new Promise(resolve=>server.close(resolve)); }
})().catch(error=>{console.error(error);process.exitCode=1;});

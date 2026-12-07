const fs = require('fs');
const path = require('path');
const {chromium} = require('playwright');
const version=process.argv[2] || '1.5.78.11833';
const mode=process.argv[3] || 'repeat';
const baseUrl=process.env.PRACTICE_BASE_URL || 'http://127.0.0.1:8011';
const out=path.resolve(process.argv[4] || 'output/playwright/lifecycle-'+version+'-'+mode);
fs.mkdirSync(out,{recursive:true});
const result={version,mode,steps:[],logs:[]};
const checkpoint=(name,data)=>{result.steps.push({name,t:Date.now(),...data});fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));console.log(name,JSON.stringify(data));};
(async()=>{
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true,args:process.env.PRACTICE_RENDERER==='default'?[]:['--use-gl=angle','--use-angle=swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720},acceptDownloads:true});
page.setDefaultTimeout(8000);
page.on('console',m=>result.logs.push({t:Date.now(),type:m.type(),text:m.text()}));
page.on('pageerror',e=>result.logs.push({t:Date.now(),type:'pageerror',text:String(e)}));
await page.addInitScript(v=>{localStorage.setItem('hk-practice-version',v);localStorage.setItem('hk-practice-version-revision','2');},version);
const candidate = process.env.PRACTICE_CANDIDATE_DIRECTORY;
if (candidate) {
  const buildFiles = fs.readdirSync(path.resolve('runtime/unity-webgl', candidate, 'Build'));
  await page.route('**/api/practice/builds', async route => {
    const response = await route.fetch();
    const manifest = await response.json();
    const build = manifest.versions.find(item => item.id === version);
    const base = '/unity-practice-builds/' + candidate;
    for (const [key, suffix] of Object.entries({loaderUrl:'.loader.js',dataUrl:'.data.br',frameworkUrl:'.framework.js.br',codeUrl:'.wasm.br'})) {
      const file = buildFiles.find(name => name.endsWith(suffix)) || buildFiles.find(name => name.endsWith(suffix.replace(/\.br$/, '')));
      if (!file) throw Error('Missing candidate asset ' + suffix);
      build[key] = base + '/Build/' + file;
    }
    build.streamingAssetsUrl = base + '/StreamingAssets';
    await route.fulfill({response, json:manifest});
  });
}
let frame;
const state=()=>frame.evaluate(()=>JSON.parse(window.__originalPracticeState));
const web=()=>page.evaluate(()=>JSON.parse(window.render_game_to_text()));
const focus=()=>frame.locator('#unity-canvas').focus();
const hold=async(keys,ms)=>{await focus();for(const k of keys)await page.keyboard.down(k);await page.waitForTimeout(ms);for(const k of keys.slice().reverse())await page.keyboard.up(k);await page.waitForTimeout(220);};
const cmd=method=>page.evaluate(m=>document.querySelector('iframe.game-runner').contentWindow.postMessage({type:'practice-debug-command',method:m},location.origin),method);
const wait=async(predicate,label,timeout=20000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){const s=await state();if(predicate(s))return s;await page.waitForTimeout(100);}throw Error(label+': '+JSON.stringify(await state()));};
const toggle=async(enabled)=>{const from=result.logs.length;await cmd('ToggleNoclip');const until=Date.now()+5000;while(Date.now()<until){if(result.logs.slice(from).some(l=>l.text.includes('ORIGINAL_PRACTICE_DEBUG_NOCLIP '+(enabled?'enabled':'disabled'))))return;await page.waitForTimeout(50);}throw Error('noclip toggle missing '+enabled);};
const fly=async(x,y)=>{
 const room=(await state()).scene;await focus();await toggle(true);
 try{
  let pixelsPerMs=0.02;
  for(let index=0;index<180;index++){
   const before=await state();if(before.scene!==room)return;
   const dx=x-before.heroX,dy=y-before.heroY;
   if(Math.abs(dx)<1.25&&Math.abs(dy)<1.25)break;
   const useX=Math.abs(dx)>=Math.abs(dy),delta=useX?dx:dy;
   const duration=Math.max(1,Math.min(250,Math.abs(delta)/pixelsPerMs*0.72));
   await hold([useX?(delta<0?'ArrowLeft':'ArrowRight'):(delta<0?'ArrowDown':'ArrowUp')],duration);
   const after=await state();if(after.scene!==room)return;
   const travel=Math.abs(useX?after.heroX-before.heroX:after.heroY-before.heroY);
   if(travel>0.02)pixelsPerMs=Math.max(0.008,Math.min(0.08,travel/duration));
   if(index===179)throw Error('Flight could not converge: '+JSON.stringify(after));
  }
 }finally{await toggle(false);}
 await page.waitForTimeout(350);
};
const ready=room=>wait(s=>s.scene===room&&s.gameState==='PLAYING'&&s.acceptingInput&&s.transitionState==='WAITING_TO_TRANSITION','ready '+room);
const leaveBench=async()=>{for(let i=0;i<20&&(await state()).atBench;i++){await hold(['ArrowLeft'],100);await page.waitForTimeout(200);}await wait(s=>!s.atBench&&s.acceptingInput,'bench exit');await page.waitForTimeout(1400);};
const enter=async()=>{await leaveBench();await fly(-0.5,8.5);await hold(['ArrowLeft'],1500);await ready('White_Palace_18');await page.waitForTimeout(1000);};
const dumpRender=async(label)=>{
 await frame.evaluate(()=>{delete window.__originalPracticeRenderState;});
 await cmd('DumpPracticeRenderState');
 await frame.waitForFunction(()=>typeof window.__originalPracticeRenderState==='string',null,{timeout:10000});
 const state=await frame.evaluate(()=>JSON.parse(window.__originalPracticeRenderState));
 fs.writeFileSync(path.join(out,label+'-render.json'),JSON.stringify(state,null,2));return state;
};
const settledShot=async(label)=>{await page.waitForTimeout(3500);await page.screenshot({path:path.join(out,label+'.png')});const render=await dumpRender(label);const s=await state();checkpoint(label,{state:s,rendererCount:render.renderers.length,cameras:render.cameras});return {render,state:s};};
const fullRoute=async(label)=>{await enter();checkpoint(label+'-start',{state:await state()});await fly(78,47);await ready('White_Palace_17');await page.waitForTimeout(1000);checkpoint(label+'-room2',{state:await state()});await fly(119.5,34);await hold(['ArrowRight'],1000);await ready('White_Palace_19');await page.waitForTimeout(1000);checkpoint(label+'-room3',{state:await state()});await fly(18,171);await ready('White_Palace_20');await page.waitForTimeout(1000);checkpoint(label+'-room4',{state:await state()});await fly(282.5,124);await page.waitForTimeout(1500);await hold(['ArrowUp'],300);await page.waitForTimeout(1000);checkpoint(label+'-cutscene',{state:await state()});await page.screenshot({path:path.join(out,label+'-cutscene.png')});await wait(s=>s.scene==='White_Palace_06',label+' return after ending',35000);await wait(s=>s.atBench,label+' automatic seated return',12000);await page.waitForTimeout(4000);const ended=await state();if(ended.timer.phase!=='finished'||ended.timer.activeSplitIndex!==4)throw Error('Completion was not recorded: '+JSON.stringify(ended));checkpoint(label+'-ending',{state:ended,web:await web()});await page.screenshot({path:path.join(out,label+'-after-ending.png')});checkpoint(label+'-rest',{state:await state()});};
try{
await page.addInitScript(()=>{ window.__auditReplays=[]; addEventListener('message',event=>{ if(event.origin===location.origin && event.data?.type==='practice-runner-replay-complete')window.__auditReplays.push(event.data.replay); }); });
await page.goto(baseUrl+'/practice',{waitUntil:'domcontentloaded',timeout:60000});
await page.waitForFunction(()=>typeof window.render_game_to_text==='function'&&JSON.parse(window.render_game_to_text()).mode==='running',null,{timeout:240000});
frame=page.frames().find(f=>f.url().includes('/practice/runner'));
await wait(s=>s.scene==='White_Palace_06'&&s.atBench,'initial bench');
await page.waitForTimeout(1500);
await frame.evaluate(()=>{window.__auditSamples=[];window.__auditTimer=setInterval(()=>window.__auditSamples.push({t:performance.now(),...JSON.parse(window.__originalPracticeState)}),100);});
const gpu=await frame.evaluate(()=>{const canvas=document.getElementById('unity-canvas');const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');const ext=gl?.getExtension('WEBGL_debug_renderer_info');return gl?{renderer:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),version:gl.getParameter(gl.VERSION)}:null;});checkpoint('ready',{state:await state(),gpu});await cmd('ReturnToPracticeSpawn');await page.waitForTimeout(2500);const initialSamples=await frame.evaluate(()=>window.__auditSamples);if(initialSamples.some(s=>s.scene!=='White_Palace_06'))throw Error('Same-room return loaded another scene');checkpoint('same-room-return',{state:await state()});
if(mode==='scene-visual'){
 const baselines=new Map();
 const rooms=['White_Palace_18','White_Palace_17','White_Palace_19','White_Palace_20'];
 const travel=async(index)=>{
  if(index===1){await fly(78,47);await ready(rooms[1]);}
  if(index===2){await fly(119.5,34);await hold(['ArrowRight'],1000);await ready(rooms[2]);}
  if(index===3){await fly(18,171);await ready(rooms[3]);}
 };
 for(const deathRoom of [3,1,2]){
  await enter();
  for(let index=0;index<=deathRoom;index++){
   await travel(index);
   const label='room-'+(index+1)+'-death-target-'+(deathRoom+1);
   const snapshot=await settledShot(label);
   const materials=snapshot.render.renderers.filter(r=>r.scene===rooms[index]).map(r=>JSON.stringify({name:r.name,materials:r.materials})).sort();
   const baseline=baselines.get(index);
   if(baseline&&JSON.stringify(baseline)!==JSON.stringify(materials))throw Error('Room '+(index+1)+' material set changed after re-entry');
   baselines.set(index,materials);
   for(const camera of snapshot.render.cameras)if(camera.hasTarget&&!camera.targetCreated)throw Error('Lost render texture in room '+(index+1));
  }
  // TakeHealth updates the original player data; a hazard collider then invokes the original death routine.
  await frame.evaluate(()=>unityInstance.SendMessage('Knight','TakeHealth',Math.max(0,JSON.parse(window.__originalPracticeState).health-1)));
  const hazard=deathRoom===3?[41.75,161.58]:deathRoom===2?[121.08,29.92]:[31.86,36.7];
  await fly(hazard[0],hazard[1]);
  await wait(s=>s.health===0||s.scene==='White_Palace_06','later-room death',15000);
  await wait(s=>s.scene==='White_Palace_06'&&s.atBench&&s.health===9,'later-room chair respawn',30000);
  await settledShot('bench-after-room-'+(deathRoom+1)+'-death');
 }
 checkpoint('scene-visual-passed',{roomsCompared:baselines.size,laterRoomDeaths:3});
}else if(mode==='visual'){
 const base=await settledShot('bench-baseline');
 result.renderBaselines={bench:base.render};
 const checkRender=(label,current,expected)=>{
  const materialKey=r=>JSON.stringify({name:r.name,scene:r.scene,materials:r.materials});
  const baseline=expected.renderers.filter(r=>r.scene==='White_Palace_06').map(materialKey).sort();
  const actual=current.renderers.filter(r=>r.scene==='White_Palace_06').map(materialKey).sort();
  if(JSON.stringify(actual)!==JSON.stringify(baseline))throw Error(label+': bench renderer/material set changed');
  if(current.cameras.length!==expected.cameras.length)throw Error(label+': camera count changed');
  for(const camera of current.cameras){if(camera.hasTarget&&!camera.targetCreated)throw Error(label+': lost render texture '+camera.name);if(camera.far<=camera.near)throw Error(label+': invalid camera clip '+camera.name);}
 };
 for(let index=0;index<4;index++){
  await enter();await settledShot('room1-before-death-'+index);
  await frame.evaluate(()=>unityInstance.SendMessage('Knight','TakeHealth',Math.max(0,JSON.parse(window.__originalPracticeState).health-1)));
  await fly(250,0.5);await wait(s=>s.health===0||s.scene==='White_Palace_06','death event',15000);
  await wait(s=>s.scene==='White_Palace_06'&&s.atBench&&s.health===9,'death bench',30000);
  const after=await settledShot('bench-after-death-'+index);checkRender('death-'+index,after.render,base.render);
  if(after.state.timer.gameTimeSeconds!==0||after.state.timer.realTimeSeconds!==0)throw Error('Death timer not reset');
 }
 for(let index=0;index<4;index++){
  await cmd('ReturnToPracticeSpawn');await page.waitForTimeout(1800);await wait(s=>s.atBench,'same-room chair');
  const after=await settledShot('bench-after-return-'+index);checkRender('return-'+index,after.render,base.render);
 }
 await leaveBench();await fly(-0.5,8.5);await hold(['ArrowLeft'],1500);await ready('White_Palace_18');
 await fly(282,13);await page.waitForTimeout(800);await cmd('SetHazardRespawn');await page.waitForTimeout(300);
 const safe=await state();await fly(250,0.5);await page.waitForTimeout(2500);const hazard=await settledShot('after-hazard');
 if(hazard.state.health>=safe.health||hazard.state.scene!==safe.scene||Math.abs(hazard.state.heroX-safe.heroX)>1)throw Error('Hazard return mismatch');
 await cmd('ReturnToPracticeSpawn');await wait(s=>s.scene==='White_Palace_06'&&s.atBench,'after hazard chair');
 const after=await settledShot('bench-after-hazard');checkRender('hazard',after.render,base.render);
 checkpoint('visual-regression-passed',{deaths:4,sameRoomReturns:4,hazardReturns:1});
}else if(mode==='death-guard'){
await enter();checkpoint('before-death',{state:await state()});
await frame.evaluate(()=>unityInstance.SendMessage('Knight','TakeHealth',8));
await fly(250,0.5);
await wait(s=>s.health===0||s.scene==='White_Palace_06','death event',12000);
checkpoint('death',{state:await state()});
await wait(s=>s.scene==='White_Palace_06'&&s.atBench&&s.health>0,'death respawn',25000);
await page.waitForTimeout(1500);checkpoint('death-respawn',{state:await state()});await page.screenshot({path:path.join(out,'death-respawn.png')});
for (let index = 0; index < 3; index++) {
  await leaveBench();
  const logStart = result.logs.length;
  const sampleStart = await frame.evaluate(() => window.__auditSamples.length);
  await fly(19,-0.5);
  await wait(s=>s.atBench&&s.scene==='White_Palace_06'&&s.timer.phase==='waiting','guard returns to bench');
  await page.waitForTimeout(2500);
  const samples = await frame.evaluate(start=>window.__auditSamples.slice(start),sampleStart);
  const events = result.logs.slice(logStart).filter(l=>/ORIGINAL_PRACTICE_(UNEXPECTED|RETURN|TIMER)/.test(l.text));
  if(!events.some(l=>l.text.includes('UNEXPECTED_ROOM_BLOCKED')))throw Error('Guard was not exercised');
  if(samples.some(s=>s.scene!=='White_Palace_06'||s.gameState==='EXITING_LEVEL'||s.gameState==='LOADING'))throw Error('Guard started an unnecessary scene load');
  checkpoint('guard-'+(index+1),{state:await state(),events});
}
await page.screenshot({path:path.join(out,'guard.png')});
}else if(mode==='backtrack'){
 await cmd('ToggleInfiniteHealth');await enter();await fly(78,47);await ready('White_Palace_17');
 const completed=await state();checkpoint('first-split',{state:completed});
 for(let index=0;index<3;index++){
  await fly(80,-0.5);await ready('White_Palace_18');await page.waitForTimeout(400);checkpoint('back-'+index,{state:await state()});
  await fly(78,47);await ready('White_Palace_17');await page.waitForTimeout(400);const after=await state();
  if(after.timer.eventSerial!==completed.timer.eventSerial||after.timer.activeSplitIndex!==1||after.timer.splitTimes[0]!==completed.timer.splitTimes[0])throw Error('Backtracking duplicated an automatic split');
  checkpoint('forward-'+index,{state:after});
 }
 await page.screenshot({path:path.join(out,'backtracking.png')});checkpoint('backtracking-passed',{transitions:6});
}else if(mode==='markers'){
await cmd('ToggleInfiniteHealth');
await enter();
await page.keyboard.press('Digit3',{delay:70});await page.keyboard.press('F7',{delay:70});await page.waitForTimeout(350);
const marked=await state();
await fly(78,47);await ready('White_Palace_17');await page.waitForTimeout(500);
await page.keyboard.press('Backquote',{delay:70});await ready('White_Palace_18');await page.waitForTimeout(1000);
const returned=await state();
if(Math.abs(returned.heroX-marked.heroX)>0.25||Math.abs(returned.heroY-marked.heroY)>0.5||returned.timer.gameTimeSeconds!==0)throw Error('Cross-room marker return mismatch');
checkpoint('cross-room-marker',{marked,returned});
for(let index=0;index<3;index++){
 await page.keyboard.press('F7',{delay:70});await page.waitForTimeout(200);const before=await state();
 await hold(['ArrowLeft'],250);await page.keyboard.press('Backquote',{delay:70});await page.waitForTimeout(1700);const after=await state();
 if(after.scene!==before.scene||Math.abs(after.heroX-before.heroX)>0.25||!after.acceptingInput)throw Error('Same-room marker return failed');
 checkpoint('same-room-marker-'+(index+1),{state:after});
}
await page.screenshot({path:path.join(out,'markers.png')});
}else{
await cmd('ToggleInfiniteHealth');
await fullRoute('first');
const recordings=await page.evaluate(()=>({current:window.__auditReplays[0],queue:window.__auditReplays.slice(1)}));fs.writeFileSync(path.join(out,'replays.json'),JSON.stringify(recordings));
checkpoint('ready-for-next-attempt',{state:await state()});
if(mode==='repeat'){await fullRoute('second');const w=await web();if(w.replayCapture.pendingCount!==8)throw Error('Expected eight recordings: '+JSON.stringify(w.replayCapture));const replays=await page.evaluate(()=>window.__auditReplays);for(const replay of replays){const response=await page.request.post(baseUrl+'/api/practice/replay/export',{data:replay});if(response.status()!==200)throw Error('Export failed: '+await response.text());const exported=await response.json();if(exported.totalTime!==replay.totalTime)throw Error('Score changed on export');}checkpoint('two-runs-exported',{recordings:8});}
}
}catch(e){checkpoint('failure',{error:String(e),state:frame&&!frame.isDetached()?await state().catch(()=>null):null});await page.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{if(frame&&!frame.isDetached()){fs.writeFileSync(path.join(out,'samples.json'),JSON.stringify(await frame.evaluate(()=>window.__auditSamples||[])));}fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2));await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

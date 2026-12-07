const fs = require('fs'); const path = require('path'); const { chromium } = require('playwright');
const base = process.argv[2] || 'http://127.0.0.1:18543';
const out = path.resolve(process.argv[3] || 'output/playwright/web-regressions');
const ensure = (value, message) => { if (!value) throw new Error(message); };
(async () => {
 fs.mkdirSync(out,{recursive:true});
 const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,headless:true});
 const result={checks:[]};
 try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route('**/practice/runner?**', route => route.fulfill({contentType:'text/html',body:'<html><body>Isolated leaderboard regression</body></html>'}));
  await page.route('**/api/social/leaderboards/*', async route => {
   const room=new URL(route.request().url()).pathname.split('/').pop();
   await new Promise(resolve=>setTimeout(resolve,room==='White_Palace_18'?1500:100));
   await route.fulfill({contentType:'application/json',body:JSON.stringify({runs:[{rank:1,run_id:room,total_time:12,frame_count:361,user:{id:'regression',handle:'test',display_name:room,avatar_url:'',provider:'github'}}]})}).catch(error=>{if(!/closed|aborted|disposed/i.test(String(error)))throw error;});
  });
  await page.goto(base+'/practice',{waitUntil:'domcontentloaded'});
  await page.locator('.social-panel').waitFor();await page.waitForTimeout(300);
  await page.evaluate(()=>dispatchEvent(new CustomEvent('practice-room-change',{detail:{sceneName:'White_Palace_18'}})));
  await page.waitForTimeout(150);
  await page.evaluate(()=>dispatchEvent(new CustomEvent('practice-room-change',{detail:{sceneName:'White_Palace_17'}})));
  await page.waitForTimeout(2100);
  const text=await page.locator('.social-panel').innerText();
  ensure(text.includes('White_Palace_17')&&!text.includes('White_Palace_18'),'An older room response replaced the current leaderboard');
  result.checks.push('late-room-response-cannot-overwrite-current-room');
  await page.screenshot({path:path.join(out,'leaderboard-race-fixed.png')});
  await page.route('**/api/social/replays/prepare',route=>route.fulfill({contentType:'application/json',body:JSON.stringify({url:'https://upload-verification.invalid/file',token:'test'})}));
  await page.route('https://upload-verification.invalid/file',route=>route.fulfill({status:200,body:''}));
  await page.route('**/api/social/replays',route=>route.fulfill({status:410,contentType:'application/json',body:JSON.stringify({detail:'Upload permission expired. Please upload the file again.'})}));
  const expired=await page.evaluate(async()=>{const {uploadReplayFile,readJsonResponse}=await import('/static/replay-transfer.js');const response=await uploadReplayFile(new File(['replay'],'run.rtmc'));return {status:response.status,body:await readJsonResponse(response,'Replay upload')};});
  ensure(expired.status===410&&expired.body.detail.includes('expired'),'Expired upload did not return actionable JSON');
  result.checks.push('expired-upload-shows-actionable-error');
  const empty=await page.evaluate(async()=>{const {readJsonResponse}=await import('/static/replay-transfer.js');try{await readJsonResponse(new Response('',{status:503}),'Replay upload');return '';}catch(error){return error.message;}});
  ensure(empty.includes('HTTP 503')&&!empty.includes('Unexpected end'),'Empty error response leaked a JSON parser error');
  result.checks.push('empty-response-has-readable-http-error');
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(result,null,2)); console.log(JSON.stringify(result));
 } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});

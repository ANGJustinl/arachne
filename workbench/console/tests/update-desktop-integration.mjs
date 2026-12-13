// Exercise the real installed supervisor. Only an isolated profile is used.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {createTestRun} from './test-run-directory.mjs';
import {readJson} from '../update-format.mjs';
import {plan,offlineIndex} from '../update-transfer.mjs';
import {chromium} from 'playwright-core';

const resources=path.resolve(process.argv[2]),bundle=path.resolve(process.argv[3]);
const host=await readJson(path.join(resources,'build-info.json'));
const index=await offlineIndex(bundle,host,'stable');
const root=path.join(resources,'workspace'),bin=path.join(root,'workbench/console');
const {groups,bytes}=await plan(root,index,new AbortController().signal);
console.log('Delta',bytes,'of',index.length,'in',groups.length,'ranges');
await using tmp=await createTestRun('updates-native-');
const env={...process.env,ARACHNE_USER_DATA_DIR:tmp.path,ARACHNE_PORT:'27833'};
const windows=process.platform==='win32';
let base,child,done;
async function open(version){
  child=spawn(path.join(bin,'arachne-paint-tools'+(windows?'.exe':'')),['release-workbench'],{env,stdio:['pipe','pipe','inherit']});
  done=once(child,'close');
  const lines=createInterface({input:child.stdout});
  const [line]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(60000)}),done.then(()=>[null])]);
  if(!line){
    const log=path.join(tmp.path,'logs');
    for(const f of await fs.readdir(log).catch(()=>[]))console.error((await fs.readFile(path.join(log,f),'utf8')).slice(-1200));
  }
  assert(line?.startsWith('ARACHNE_READY '),'未启动服务');
  const ready=JSON.parse(line.slice(14));
  base=new URL(ready.url).origin;
  console.log('Ready',ready.version,ready.owned);
  assert.equal(ready.version,version);
  assert.equal((await (await fetch(base+'/api/health')).json()).version,version);
  const cli=windows?path.join(resources,'../bin/arachne.exe'):path.join(bin,'arachne');
  assert(execFileSync(cli,['--version'],{env,encoding:'utf8'}).includes(version));
  return ready.url;
}
async function close(){
  if(child){child.stdin.end();await done;child=null;}
}
async function updates(action){
  const r=await fetch(base+'/api/updates',action?{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify(typeof action==='string'?{action}:action)}:{});
  const s=await r.json();assert.equal(r.status,200,s.error);return s;
}
try{
  const url=await open(host.version);
  const browser=await chromium.launch({executablePath:process.env.ARACHNE_BROWSER,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:920}});
    page.setDefaultTimeout(20000);
    page.on('pageerror',e=>console.error(e.message));
    await page.goto(url);
    await page.locator('#open-settings').click();
    await page.locator('#settings-tab-updates').click();
    await page.locator('#update-version:not(:empty)').waitFor();
    await page.locator('#update-open:enabled').waitFor();
    await page.locator('#update-file').setInputFiles(bundle);
    await page.waitForFunction(()=>/下次启动|无效|不符|失败|不完整/.test(document.querySelector('#update-status').textContent),null,{timeout:120000}).catch(async e=>{
      console.error(await page.locator('#update-status').innerText());throw e;
    });
    if(process.env.ARACHNE_UPDATE_SHOTS)await page.locator('#settings-dialog').screenshot({path:path.join(process.env.ARACHNE_UPDATE_SHOTS,'updates.png')});
    assert(await page.locator('#settings-form').evaluate(form=>form.scrollWidth<=form.clientWidth+1),'更新中心横向溢出');
    const status=await updates();
    assert.equal(status.pending?.version,index.version,JSON.stringify(status));
    await page.locator('#close-settings').click();
    await page.locator('details.paint-menu').filter({has:page.locator('#open-paint-import')}).locator('summary').click();
    await page.locator('#open-paint-import').click();
    await page.locator('#paint-import-file').setInputFiles('../../examples/m01/M-01.arcd');
    await page.locator('#archive-preview strong').waitFor();
    assert.match(await page.locator('#archive-preview').innerText(),/M-01/);
    await page.waitForFunction(()=>document.querySelector('#archive-preview img').naturalWidth===256);
    if(process.env.ARACHNE_UPDATE_SHOTS)await page.locator('#paint-import-dialog').screenshot({path:path.join(process.env.ARACHNE_UPDATE_SHOTS,'archive.png')});
  }finally{await browser.close();}
  await close();await open(index.version);
  assert.equal((await updates('rollback')).pending.version,host.version);
  await close();await open(host.version);
  assert.equal((await updates()).settings.locked,true);
  console.log('PASS native upgrade, CLI, archive preview, rollback');
  // Optional signed negative fixture with deliberately incompatible native tools.
  // No release key is needed by this test. Use only disposable local builds.
  if(process.argv[4]){
    const broken=path.resolve(process.argv[4]);
    const {settings}=await updates();
    await updates({...settings,action:'configure',locked:false});
    const response=await fetch(base+'/api/updates',{method:'POST',headers:{
      origin:base,'content-type':'application/octet-stream'},body:await fs.readFile(broken)});
    assert.equal(response.status,200);
    const deadline=Date.now()+120000;
    while((await updates()).busy){assert(Date.now()<deadline);await delay(100);}
    assert((await updates()).pending);
    await close();await open(host.version);
    const recovery=await updates();
    assert.equal(recovery.settings.locked,true);
    assert(!recovery.pending);
    assert.match(recovery.problem,/启动未成功/);
    console.log('PASS failed native runtime probe, same-launch recovery and lock');
  }
}finally{await close();}

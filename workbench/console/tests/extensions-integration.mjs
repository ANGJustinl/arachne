// Exercise the public binary with a private store and no browser or UI ticket.
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createTestRun} from './test-run-directory.mjs';
import {pythonExecutable} from './python-runtime.mjs';
import {makePackage} from '../extension-package.mjs';

await using tmp=await createTestRun('extensions-');
const probe=net.createServer().listen(0,'127.0.0.1');
await once(probe,'listening');
const port=probe.address().port,base='http://127.0.0.1:'+port;
await new Promise(resolve=>probe.close(resolve));
const python=execFileSync(pythonExecutable(),['-c','import sys;print(sys.executable)'],{encoding:'utf8'}).trim();
const server=spawn(process.execPath,['server.mjs','--port',String(port)],{
  stdio:'inherit',env:{...process.env,ARACHNE_PLUGIN_PYTHON:python,ARACHNE_ALLOW_EXTERNAL_DATA:'1',ARACHNE_DATA_DIR:tmp.path}
});
const done=once(server,'close');
const bin=path.resolve(process.platform==='win32'?'arachne.exe':'arachne');
const cli=(...args)=>JSON.parse(execFileSync(bin,
  [...args,'--data-dir',tmp.path,'--json'],{encoding:'utf8',timeout:180000,stdio:'pipe'}));
try{
  for(let i=0;i<160;i++){
    if(await fetch(base+'/api/health').then(r=>r.ok,()=>false))break;
    await delay(125);
  }
  const plugin=(...args)=>cli('plugin',...args);
  const ui=async input=>{
    const r=await fetch(base+'/api/extensions',{method:'POST',headers:{Origin:base,'X-Arachne-Panel':'extensions','Content-Type':'application/json'},body:JSON.stringify(input)});
    const res=await r.json();if(!r.ok)throw Error(res.error);return res;
  };
  const {project}=cli('project','open',path.resolve('../../examples/m01/M-01.arcd'));
  const read=()=>fetch(base+'/api/projects/'+project).then(r=>r.json());
  const sample=async(id,version='1.0.0')=>{
    const folder=path.resolve('../../examples/plugins',id),file=path.join(tmp.path,id+version+'.arcplugin');
    const m=JSON.parse(await fs.readFile(path.join(folder,'manifest.json')));
    const pkg=await makePackage({...m,version},folder,[m.panel??m.executable]);
    await fs.writeFile(file,pkg);
    assert.equal(plugin('install',file).pending,true);
    assert.equal(plugin('inspect',id).pending.token,undefined);
    const {pending}=await ui({action:'inspect',id});
    return {action:'approve',id,token:pending.token};
  };
  const first=await sample('tint');
  assert.throws(()=>plugin('enable','tint'));
  await ui(first);
  const run=(key,...args)=>plugin('run',key,'--project',project,...args);
  const before=await read();
  const slot=run('tint.layers').data.slots[0];
  const layers=slot.layers.filter(l=>l.kind==='fill'&&l.channels.color&&!l.mapped.includes('color')).slice(0,2).map(l=>l.id);
  assert.equal(layers.length,2);
  const file=path.join(tmp.path,'args.json');
  await fs.writeFile(file,JSON.stringify({slot:slot.name,layers,color:'#3274b6'}));
  const tint=(...args)=>run('tint.apply','--from',file,...args);
  const proof=tint('--preview');
  assert.equal(proof.changes.length,2);assert.deepEqual(await read(),before);
  const applied=tint('--if-revision',String(before.revision));
  assert.equal(applied.revision,before.revision+1);
  const edited=await read();
  for(const id of layers)assert.equal(edited.paint.layers.find(l=>l.id===id).values.color.toLowerCase(),'#3274b6');
  assert.throws(()=>tint('--if-revision',String(before.revision)));
  cli('project','undo','--project',project);assert.deepEqual((await read()).paint,before.paint);
  await ui(await sample('tint','1.1.0'));
  plugin('rollback','tint');assert.equal(plugin('inspect','tint').manifest.version,'1.0.0');
  plugin('disable','tint');assert.throws(()=>tint('--preview'));plugin('enable','tint');
  const grant=await sample('swatches');
  await assert.rejects(ui(grant),/单独授权/);
  await ui({...grant,trust:plugin('inspect','swatches').pending.digest});
  assert.ok(Object.keys(run('swatches.count').data.colors).length);
  assert.ok(run('camo.textures').data.slots.length);
  // Verify a third-party reader receives a rendered PNG, not a project path or raw document.
  const reader={api:1,id:'reader',name:'Read PNG',version:'1.0.0',permissions:['process','texture.read'],
    executable:'reader.py',commands:[{id:'read',label:'Dimensions',kind:'rpc',parameters:{tiles:'array'}}]};
  await fs.writeFile(path.join(tmp.path,'reader.py'),`import json, sys, struct
req=json.load(sys.stdin)
p=req["params"]
assert "layers" not in p["slots"][0] and "paint" not in p
with open(p["tiles"][0]["file"], "rb") as f:
    header=f.read(24)
assert header[1:4] == b"PNG"
print(json.dumps({"jsonrpc":"2.0","id":req["id"],"result":{"size":struct.unpack(">II",header[16:24])}}))
`);
  const pack=await makePackage(reader,tmp.path,['reader.py']);
  await ui({action:'install',package:pack});
  const {pending}=await ui({action:'inspect',id:'reader'});
  await ui({action:'approve',id:'reader',token:pending.token,trust:pending.digest});
  await fs.writeFile(file,JSON.stringify({tiles:[{slot:slot.name,tile:1001,channel:'color'}]}));
  const dimensions=run('reader.read','--from',file).data.size;
  assert.ok(dimensions[0]>0&&dimensions[0]===dimensions[1]);
  console.log('PASS RPC texture',dimensions);
  await ui({action:'remove',id:'reader'});
  assert.equal((await fetch(base+'/composition-studio.mjs')).status,200);
  plugin('disable','video');
  assert.ok(!(await fetch(base+'/composition-studio.mjs')).ok);
  await ui({action:'remove',id:'video'});
  assert.equal(plugin('inspect','video').installed,false);
  await ui({action:'restore',id:'video'});
  assert.equal(plugin('inspect','video').enabled,true);
  if(process.argv.includes('--browser')){
    const {chromium}=await import('playwright-core');
    const browser=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
    try{
      const page=await browser.newPage({viewport:{width:1440,height:900}});
      page.setDefaultTimeout(16000);
      const errors=[];
      page.on('pageerror',err=>{errors.push(err.message);console.error(err.message);});
      page.on('dialog',d=>d.accept());
      const show=async id=>{
        await page.goto(base+'/paint.html?project='+id);
        await page.locator('#open-settings:enabled').waitFor();
      };
      const capture=async(label,locator=page)=>{
        if(process.env.AEP_SHOTS)await locator.screenshot({path:path.join(process.env.AEP_SHOTS,label+'.png')});
      };
      await show(project);
      await page.locator('#open-settings').click();await page.locator('#settings-tab-plugins').click();
      await page.locator('[data-plugin="tint"]').waitFor();
      await capture('center',page.locator('#settings-dialog'));
      await page.locator('[data-plugin="tint"]').getByRole('button',{name:'打开'}).click();
      const frame=page.frameLocator('iframe[title="批量调色"]');
      await frame.locator('#layers input').first().check();
      await frame.locator('#preview').click();
      await frame.getByText(/待应用/).waitFor();
      await capture('panel',page.locator('.extension-dialog'));
      await frame.locator('#apply').click();
      await frame.getByText(/已应用/).waitFor();
      await page.locator('.extension-dialog header button').click();
      if(process.env.AEP_FILM){
        const film=cli('project','open',process.env.AEP_FILM).project;
        const shots=()=>cli('composition','--project',film).composition;
        const original=shots();
        await show(film);
        await page.locator('#tracks .clip').first().waitFor();
        await page.waitForTimeout(800);
        await capture('film');
        await page.goto('about:blank');
        plugin('disable','video');
        await show(film);
        await page.locator('#extension-notice').waitFor();
        assert.equal(await page.locator('#tracks .clip').count(),0);
        const archive=path.join(tmp.path,'without-editors.arcd');
        cli('project','save','--project',film,'--output',archive);
        const reopened=cli('project','open',archive).project;
        plugin('enable','video');
        await show(reopened);await page.locator('#tracks .clip').first().waitFor();
        assert.deepEqual(cli('composition','--project',reopened).composition,original);
        console.log('PASS film',original.shots.length,'shots and all media references preserved');
      }
      assert.deepEqual(errors,[]);
    }finally{await browser.close();}
  }
  console.log('PASS M-01 approval, preview, edit, revision, undo, update, rollback, trusted RPC, component removal and restore');
}finally{server.kill();await done;}

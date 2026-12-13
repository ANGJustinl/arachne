import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {paintToolsExecutable} from '../paint-tools.mjs';

function cliExecutable(){
  const dir=path.dirname(paintToolsExecutable());
  return path.join(dir,process.platform==='win32'?'arachne.exe':'arachne');
}

function runCli(args,env={}){
  return spawnSync(cliExecutable(),args,{
    encoding:'utf8',
    windowsHide:true,
    env:{...process.env,...env}
  });
}

test('Rust CLI exposes history/undo/redo, render, asset, and text commands and validates inputs',async()=>{
  const help=runCli(['--help']);
  assert.equal(help.status,0,help.stderr);
  assert.match(help.stdout,/\brender\b/);
  assert.match(help.stdout,/\basset\b/);
  assert.match(help.stdout,/\btext\b/);

  const projectHelp=runCli(['project','--help']);
  assert.equal(projectHelp.status,0,projectHelp.stderr);
  assert.match(projectHelp.stdout,/\bhistory\b/);
  assert.match(projectHelp.stdout,/\bundo\b/);
  assert.match(projectHelp.stdout,/\bredo\b/);

  const renderHelp=runCli(['render','--help']);
  assert.equal(renderHelp.status,0,renderHelp.stderr);
  for(const sub of ['start','batch','objects','status','cancel','retry']){
    assert.match(renderHelp.stdout,new RegExp(`\\b${sub}\\b`));
  }

  // Verify offline render reports a clean JSON error requiring the running workbench.
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'arachne-cli-test-'));
  try{
    const offlineRender=runCli(['--data-dir',dir,'--project','demo-missing','--json','render','objects']);
    assert.notEqual(offlineRender.status,0);
    const err=JSON.parse(offlineRender.stderr.trim());
    assert.equal(err.code,'service');
    assert.match(err.message,/工作台/);

    // Verify non-PNG asset import is rejected cleanly with usage exit code 2.
    const badFile=path.join(dir,'note.txt');
    await fs.writeFile(badFile,'hello');
    const badAsset=runCli(['--data-dir',dir,'--project','demo-missing','--json','asset','import','--file',badFile]);
    assert.equal(badAsset.status,2);
    assert.equal(JSON.parse(badAsset.stderr.trim()).code,'usage');

    // Verify text set without --text or --text-json returns usage exit code 2.
    const badText=runCli(['--data-dir',dir,'--project','demo-missing','--json','text','set']);
    assert.equal(badText.status,2);
    assert.equal(JSON.parse(badText.stderr.trim()).code,'usage');
  }finally{
    await fs.rm(dir,{recursive:true,force:true});
  }
});

test('offline PNG import uses native draft history, repairs a duplicate and never needs Node',async t=>{
  const data=await fs.mkdtemp(path.join(os.tmpdir(),'arachne-cli-png-'));
  t.after(()=>fs.rm(data,{recursive:true,force:true}));
  const folder=path.join(data,'projects','ink');
  await fs.mkdir(folder,{recursive:true});
  const formal={schemaVersion:1,id:'ink',name:'测试',workflowType:'pbr_paint',revision:1,source:{},
    canvas:{width:256,height:256},layers:[],assets:{},fonts:{},paint:{layers:[],assets:{}}};
  const project=path.join(folder,'project.json'),draft=path.join(folder,'project-draft.json');
  await fs.writeFile(project,JSON.stringify(formal));
  const file=path.join(data,'蓝灰.PNG');
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DQ8P//fwYAE3gEfWMlr0IAAAAASUVORK5CYII=','base64');
  const digest=createHash('sha256').update(png).digest('hex');
  await fs.writeFile(file,png);
  const run=(args,status=0)=>{
    const out=runCli(['--data-dir',data,'--project','ink','--json',...args],{ARACHNE_NODE:path.join(data,'missing-node')});
    assert.equal(out.status,status,out.stderr);
    return JSON.parse(status?out.stderr:out.stdout);
  };
  const add=['asset','import','--file',file];
  const saved=run(add);
  assert.equal(saved.revision,2);
  assert.deepEqual(saved.asset,{id:digest,file:'paint-'+digest+'.png',sha256:digest,name:'蓝灰.PNG',width:2,height:1});
  const target=path.join(folder,'assets',saved.asset.file);
  assert.deepEqual(await fs.readFile(file),png);
  await fs.writeFile(target,'damaged');
  assert.deepEqual(run([...add,'--name','重复导入']),saved);
  assert.deepEqual(await fs.readFile(target),png);
  assert.equal(run([...add,'--if-revision','1'],4).details.currentRevision,2);
  await fs.writeFile(file,png.subarray(0,-1));
  assert.match(runCli(['--data-dir',data,'--project','ink','--json',...add]).stderr,/完整的 PNG/);
  assert.equal((await fs.readdir(folder)).some(name=>name.startsWith('.file-import-')),false);
  assert.equal(run(['project','history']).undoCount,1);
  assert.equal(run(['project','undo']).revision,3);
  assert.deepEqual(JSON.parse(await fs.readFile(draft)).paint.assets,{});
  assert.equal(run(['project','redo']).revision,4);
  assert.deepEqual(JSON.parse(await fs.readFile(draft)).paint.assets[digest],saved.asset);
  assert.deepEqual(JSON.parse(await fs.readFile(project)),formal);
});

test('arachne-paint-tools no longer exposes the removed mcp subcommand',()=>{
  const result=spawnSync(paintToolsExecutable(),['mcp'],{encoding:'utf8',windowsHide:true});
  assert.notEqual(result.status,0);
});

test('M-01 offline UV fills, fitted text, local proofs, multi-view and grouped undo',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'arachne-cli-draw-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const env={ARACHNE_DATA_DIR:path.join(dir,'data'),ARACHNE_USER_DATA_DIR:path.join(dir,'home'),ARACHNE_ALLOW_EXTERNAL_DATA:'1'};
  const invoke=args=>runCli([...args,'--json'],env);
  const ok=(...args)=>{
    const result=invoke(args);
    assert.equal(result.status,0,result.stderr);
    return JSON.parse(result.stdout);
  };
  const source=path.resolve(import.meta.dirname,'../../../examples/m01/M-01.arcd');
  const {project,revision}=ok('project','open',source);
  const call=(...args)=>ok('--project',project,...args);
  const slot=['--slot','Porcelain'];
  const list=()=>call('material','slots','--brief').slots.find(s=>s.primary);
  const before=list();
  assert.equal(before.remainingLayers,64-before.layerCount);
  const region=[0.64,0.25,0.75,0.38],color='#60D9C5';
  const batch=[
    {name:'Base',rect:[0,0,1,1],color:'#19202b',roughness:0.8},
    {name:'Band',stripe:[[0.1,0.5],[0.9,0.5]],width:0.05,color},
    {name:'Triangle',polygon:[[0.1,0.1],[0.2,0.1],[0.1,0.2]],color},
    {name:'Line',path:[[0.1,0.9],[0.3,0.9],[0.4,0.8]],width:0.03,color}
  ].map(item=>({...item,region}));
  const file=path.join(dir,'shapes.json');
  const args=['draw','--project',project,...slot,'--from',file];
  await fs.writeFile(file,JSON.stringify([...batch,{...batch[0],typo:1}]));
  const invalid=invoke(args);
  assert.equal(invalid.status,2);
  assert.match(JSON.parse(invalid.stderr).message,/#5.*typo/);
  assert.equal(list().layerCount,before.layerCount);
  await fs.writeFile(file,JSON.stringify(Array(before.remainingLayers+1).fill(batch[0])));
  const full=invoke(args);
  assert.equal(full.status,2);
  assert.match(JSON.parse(full.stderr).message,new RegExp('还可添加 '+before.remainingLayers));
  await fs.writeFile(file,JSON.stringify(batch));
  const aligned=ok(...args,'--region-grid','2048');
  assert.deepEqual(aligned.drawn[0].bounds,region.map((n,i)=>(i<2?Math.ceil:Math.floor)(n*2048)/2048));
  const undone=call('project','undo');
  const result=ok(...args,'--if-revision',String(undone.revision));
  assert.equal(result.drawn.length,4);
  assert.deepEqual(result.drawn[0].bounds,region);
  assert.equal(list().layerCount,before.layerCount+4);
  assert.equal(invoke([...args,'--if-revision',String(revision)]).status,4);
  call('project','undo');
  assert.equal(list().layerCount,before.layerCount);
  call('project','redo');
  const label=call('text','set','--text','A12','--fit','0.65,0.28,0.72,0.30','--font','plexMono','--color','#ffffff');
  assert.ok(label.layerId);
  const proof=path.join(dir,'crop.png');
  const crop=call('material','preview',...slot,'--crop','0.625,0.25,0.75,0.375','--size','4096','--output',proof);
  assert.deepEqual(crop.size,[512,512]);
  assert.deepEqual(crop.cropPixels,[2560,1024,3072,1536]);
  const views=path.join(dir,'sheet.png');
  const sheet=call('view','--size','256','--views','left,right,hero','--output',views);
  assert.deepEqual(sheet.unpaintedSlots,[]);
  for(const [name,w,h] of [[views,768,256],[proof,512,512]]){
    const bytes=await fs.readFile(name);
    assert.equal(bytes.readUInt32BE(16),w);
    assert.equal(bytes.readUInt32BE(20),h);
  }
  assert.equal(invoke(['view','--project',project,'--output',views]).status,4);
  const archive=path.join(dir,'test.arcd');
  call('project','save','--output',archive);
  const reopened=ok('project','open',archive);
  const layers=ok('--project',reopened.project,'material','layers',...slot,'--brief').layers;
  assert.equal(layers.length,before.layerCount+5);
  assert.ok(layers.some(x=>x.id===label.layerId));
  for(const {id} of result.drawn)assert.ok(layers.some(x=>x.id===id&&x.kind==='fill'));
});

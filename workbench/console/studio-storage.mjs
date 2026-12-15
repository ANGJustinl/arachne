// Cache and recovery paths are private to this workbench. Never follow an imported absolute path.
import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {callProjectStorage} from './project-transaction.mjs';

const MiB=1024**2;
let profile;
export function readMachinePolicy(root){
  const file=path.join(root,'workbench-settings.json');
  const stat=fs.statSync(file,{bigint:true,throwIfNoEntry:false});
  if(!stat){profile=null;return {};}
  const stamp=[file,stat.ino,stat.mtimeNs,stat.ctimeNs,stat.size].join(':');
  if(profile?.stamp!==stamp){
    const reply=callProjectStorage(root,'load-settings',null);
    const prefs=reply.settings?.preferences;
    profile={stamp,options:reply.error?{historyLimit:1000}:{...prefs?.studio,historyLimit:prefs?.historyLimit??50}};
  }
  return profile.options;
}
export function managedDirectory(root,name,kind){
  if(!name)return root;
  if(!/^[\p{L}\p{N}_-]{1,64}$/u.test(name))throw Error('无效的缓存或临时目录');
  const dir=path.join(root,'.'+kind+'-'+name);
  try{
    if(!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
    if(fs.lstatSync(dir).isDirectory())return dir;
  }catch{/* An unavailable cache must not prevent the workbench from starting. */}
  console.warn('缓存或临时子目录不可用，已使用默认位置',kind);
  return root;
}

// Use the same nearest-undo-first ordering as the transaction store. Only Rust
// prunes snapshots, after it has atomically published the new history index.
export function retainedSteps(folder,{historyLimit=50,historyMiB=0}){
  if(!historyMiB)return historyLimit;
  try{
    const index=JSON.parse(fs.readFileSync(path.join(folder,'history.json'),'utf8')).snapshots;
    if(!index)return historyLimit;
    const used=new Set();let size=0,count=0;
    for(const {hash} of [...index.undo].reverse().concat([...index.redo].reverse())){
      if(count===historyLimit)break;
      if(!/^[a-f0-9]{64}$/.test(hash))return historyLimit;
      if(!used.has(hash)){
        size+=fs.statSync(path.join(folder,'history-snapshots',hash+'.json.gz')).size;
        used.add(hash);
      }
      if(size>historyMiB*MiB)return Math.max(5,count);
      count++;
    }
  }catch{/* absent or inline history is handled by the normal transaction path */}
  return historyLimit;
}

const filePattern=/^\d{13}-[a-f0-9-]{36}\.json$/;
function backupDir(folder,create=false){
  const dir=path.join(folder,'.formal-copies');
  if(create&&!fs.existsSync(dir))fs.mkdirSync(dir,{mode:0o700});
  const st=fs.lstatSync(dir,{throwIfNoEntry:false});
  if(st&&!st.isDirectory())throw Error('备份目录无效');
  return dir;
}
export function copies(folder){
  const dir=backupDir(folder);
  if(!fs.existsSync(dir))return [];
  return fs.readdirSync(dir,{withFileTypes:true}).filter(f=>f.isFile()&&filePattern.test(f.name))
    .map(f=>f.name).sort().reverse();
}
export function checkpointWithCopy(folder,count,save){
  const src=path.join(folder,'project.json');
  if(!count||!fs.lstatSync(src,{throwIfNoEntry:false})?.isFile())return save();
  const dir=backupDir(folder,true);
  // Preserve the most recent save even with a coarse clock or two saves in the same millisecond.
  const latest=copies(folder)[0];
  const stamp=Math.max(Date.now(),latest?Number(latest.slice(0,13))+1:0);
  const file=path.join(dir,stamp+'-'+randomUUID()+'.json');
  fs.copyFileSync(src,file,fs.constants.COPYFILE_EXCL|fs.constants.COPYFILE_FICLONE);
  let result;
  try{result=save();}catch(error){fs.unlinkSync(file);throw error;}
  try{for(const name of copies(folder).slice(count))fs.unlinkSync(path.join(dir,name));}
  catch(error){console.warn('无法清理旧备份',error.message);}
  return result;
}
export function recoverySnapshot(folder,id,name){
  if(!copies(folder).includes(name))throw Error('找不到所选备份');
  const doc=JSON.parse(fs.readFileSync(path.join(backupDir(folder),name),'utf8'));
  if(doc.id!==id||doc.workflowType!=='pbr_paint'||!doc.paint)throw Error('备份与当前工程不匹配');
  return doc;
}

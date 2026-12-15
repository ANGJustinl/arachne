// Invalid local metadata must not block project access or implicitly grant
// permissions. Keep the old registry and packages together for manual recovery.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {atomic,ensure,readJson} from './update-format.mjs';
import {sourceUrl} from './extension-download.mjs';
import {components} from './extension-package.mjs';

export const idOK=id=>typeof id==='string'&&/^[a-z][a-z0-9-]{0,63}$/.test(id)&&id!=='constructor';
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const empty=()=>({installed:{},pending:{},sources:[]});
const filename=base=>path.join(base,'registry.json');

function validateEntry(id,entry,pending=false){
  const {manifest:m,source}=entry;
  ensure(record(m)&&m.id===id&&m.api===1&&typeof m.name==='string'&&typeof m.version==='string');
  ensure(Array.isArray(m.permissions)&&Array.isArray(m.commands)&&m.commands.every(c=>record(c)&&typeof c.id==='string'));
  if(source==='bundled')ensure(!pending&&Object.hasOwn(components,id));
  else ensure(digest(entry.digest)&&(source==='local'||sourceUrl(source)===source));
  ensure(entry.signer==null||digest(entry.signer));
  if(pending)ensure(typeof entry.token==='string'&&!!entry.token&&!entry.trusted);
  if(entry.trusted!==undefined)ensure(typeof entry.trusted==='boolean');
}
function validate(state){
  ensure(record(state)&&record(state.installed)&&record(state.pending)&&Array.isArray(state.sources));
  ensure(state.sources.length<=32&&state.sources.every(s=>typeof s==='string'&&sourceUrl(s)===s));
  ensure(state.configured===undefined||typeof state.configured==='boolean');
  for(const [id,row] of Object.entries(state.installed)){
    ensure(idOK(id)&&record(row)&&typeof row.enabled==='boolean');
    for(const key of ['locked','removeRequested'])ensure(row[key]===undefined||typeof row[key]==='boolean');
    if(row.active!==undefined)validateEntry(id,row.active);
    else ensure(!row.enabled);
    if(row.previous!==undefined)validateEntry(id,row.previous);
  }
  for(const [id,entry] of Object.entries(state.pending)){
    ensure(idOK(id));validateEntry(id,entry,true);
  }
}

export async function loadRegistry(base){
  try{
    const state=await readJson(filename(base));
    validate(state);
    return {state,damaged:false};
  }catch(error){
    if(error.code==='ENOENT')return {state:empty(),damaged:false};
    // Leave inaccessible directories alone. Recovery requires a separate UI action.
    return {state:empty(),damaged:true};
  }
}

export async function archiveRegistry(base){
  const backup=base+'.backup-'+randomUUID();
  await fs.rename(base,backup);
  return path.basename(backup);
}
export async function saveRegistry(base,state){
  validate(state);
  await atomic(filename(base),state);
}

export async function collectPackages(base,state){
  // Reclaim only after committing the records that reference the new files.
  const live=new Set([...Object.values(state.pending),...Object.values(state.installed)
    .flatMap(i=>[i.active,i.previous])].map(e=>e?.digest));
  const dir=path.join(base,'packages');
  for(const name of await fs.readdir(dir).catch(()=>[])){
    if(/^[a-f0-9]{64}\.arcplugin$/.test(name)&&!live.has(name.slice(0,64)))
      await fs.rm(path.join(dir,name),{force:true}).catch(()=>{});
  }
}

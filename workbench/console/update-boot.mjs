import {atomic,state,stateFile,slotInfo,readJson,ensure} from './update-format.mjs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

// A pending slot is never the active slot until the Rust supervisor has matched
// both build UUID and application version on the local health endpoint.
export async function boot(dir,host,action){
  const s=await state(dir);
  const save=()=>atomic(stateFile(dir),s);
  const resolve=async id=>id==='base'?null:slotInfo(dir,host,id,true);
  function fail(reason){
    delete s.rollback;delete s.trial;delete s.pending;s.problem=reason;s.locked=true;
  }
  if(action==='current')return resolve(s.active);
  if(action==='confirm'){
    if(s.trial){
      s.previous=s.active;s.active=s.trial;
      delete s.problem;delete s.trial;await save();
    }
    return null;
  }
  ensure(action==='reject'||action==='select');
  if(action==='reject'||s.trial){
    if(!s.trial){s.active=s.previous??'base';delete s.previous;}
    fail('上次启动未成功，已恢复并锁定版本');await save();
  }
  if(s.pending&&!s.locked){
    try{
      const result=await resolve(s.pending);
      if(result)s.trial=s.pending;
      else {s.previous=s.active;s.active='base';}
      if(s.rollback)s.locked=true;
      delete s.rollback;delete s.pending;await save();
      return result;
    }catch{fail('候选版本损坏，已保留当前版本');await save();}
  }
  try{return await resolve(s.active);}
  catch{
    fail('当前版本未通过完整性验证，已恢复安装版');
    s.active='base';delete s.previous;await save();return null;
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const host=await readJson(path.resolve(import.meta.dirname,'../../../build-info.json'));
  process.stdout.write(JSON.stringify(await boot(process.argv[3],host,process.argv[2])));
}

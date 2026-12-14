// Install the optional native filter locally. Never download code at render time.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import {oidnRelease} from './oidn-release.mjs';
const [filename,url,digest]=oidnRelease(process.platform+'-'+process.arch);
const temp=await fs.mkdtemp(path.join(os.tmpdir(),'arachne-oidn-'));
const target=path.resolve(import.meta.dirname,'../oidn');
try{
  const archive=path.join(temp,filename);
  if(process.argv[2])await fs.copyFile(process.argv[2],archive);
  else execFileSync('curl',['-fL','--retry','3','-o',archive,
    url+filename],{stdio:'inherit'});
  if(createHash('sha256').update(await fs.readFile(archive)).digest('hex')!==digest)
    throw Error('OIDN 安装包校验失败');
  execFileSync('tar',['-xf',archive,'-C',temp,'--strip-components','1']);
  for(const folder of ['doc',process.platform==='win32'?'bin':'lib']){
    await fs.cp(path.join(temp,folder),path.join(target,folder),{recursive:true,verbatimSymlinks:true});
  }
  console.log('OIDN 2.5.1 已安装到 '+target);
}finally{await fs.rm(temp,{recursive:true,force:true});}

import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {renameSync,rmSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function windowsSigning(env=process.env,run=execFileSync){
  const thumbprint=env.ARACHNE_SIGN_CERT_SHA1?.replace(/\s/g,'');
  const timestamp=env.ARACHNE_SIGN_TIMESTAMP_URL;
  const p12=env.ARACHNE_SIGN_P12,password=env.ARACHNE_SIGN_PASS_FILE;
  if(p12||password){
    if(thumbprint||!p12||!password||!timestamp||!/^https?:$/.test(new URL(timestamp).protocol))
      throw Error('请单独配置 P12 证书、密码文件和时间戳服务');
    const execute=args=>run(env.ARACHNE_OSSLSIGNCODE||'osslsigncode',args,{stdio:'inherit',windowsHide:true});
    const verify=file=>execute(['verify','-in',file]);
    return {verify,sign(file){
      // Verify the new PE before touching the original, including the NSIS uninstaller.
      const signed=file+'.'+randomUUID()+'.signed';
      try{
        execute(['sign','-pkcs12',p12,'-readpass',password,'-h','sha256','-ts',timestamp,'-in',file,'-out',signed]);
        verify(signed);
        renameSync(signed,file);
      }finally{rmSync(signed,{force:true});}
    }};
  }
  if(!thumbprint&&!timestamp)return null;
  if(!/^[a-f\d]{40}$/i.test(thumbprint??'')||!timestamp||!/^https?:$/.test(new URL(timestamp).protocol))
    throw Error('签名需要证书指纹 ARACHNE_SIGN_CERT_SHA1 和时间戳服务 ARACHNE_SIGN_TIMESTAMP_URL');
  const tool=env.ARACHNE_SIGNTOOL||'signtool.exe';
  const args=['sign','/s','My','/sha1',thumbprint,'/fd','SHA256','/tr',timestamp,'/td','SHA256'];
  if(env.ARACHNE_SIGN_STORE==='LocalMachine')args.push('/sm');
  const execute=argv=>run(tool,argv,{stdio:'inherit',windowsHide:true});
  const verify=file=>execute(['verify','/pa','/all',file]);
  return {verify,sign(file){execute([...args,file]);verify(file);}};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const signer=windowsSigning();
  if(!signer||!process.argv[2])throw Error('缺少签名配置或待签文件');
  signer.sign(process.argv[2]);
}

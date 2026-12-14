import fs from 'node:fs/promises';
import {Format} from 'resedit';

// Use a distinct cache key for each Playwright revision. Do not accidentally
// reuse yesterday's headless shell after changing the lockfile.
export function windowsBrowser({browsers}){
  const shell=browsers.find(b=>b.name==='chromium-headless-shell');
  if(shell?.revision!=='1208'||shell.browserVersion!=='145.0.7632.6')
    throw Error('Playwright 已改变，请核对 Windows Chromium 下载地址和 SHA-256');
  return ['chrome-headless-shell-win64-'+shell.revision+'.zip',
    'https://cdn.playwright.dev/builds/cft/'+shell.browserVersion+'/win64/',
    '839500db9e1b0865961ce8b05134ba3d3d71b82be5dec236d6c87ecd93e082cd',
    'chrome-headless-shell-win64.zip'];
}

// Read just the headers, including for Chromium and external prebuilt tools.
export async function checkWindowsBinary(file){
  const input=await fs.open(file,'r');
  try{
    const {buffer,bytesRead}=await input.read(Buffer.alloc(4096),0,4096,0);
    const dos=Format.ImageDosHeader.from(buffer);
    if(dos.isValid()&&dos.newHeaderAddress+264<=bytesRead){
      const nt=Format.ImageNtHeaders.from(buffer,dos.newHeaderAddress);
      if(nt.isValid()&&!nt.is32bit()&&nt.fileHeader.machine===0x8664)return;
    }
    throw Error('需要 Windows x64 程序或动态库：'+file);
  }finally{await input.close();}
}

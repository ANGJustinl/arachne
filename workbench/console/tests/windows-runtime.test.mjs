import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createTestRun} from './test-run-directory.mjs';
import {checkWindowsBinary,windowsBrowser} from '../scripts/windows-runtime.mjs';
import {windowsSigning} from '../scripts/windows-signing.mjs';

test('Windows browser cache follows the locked Playwright revision',async()=>{
  const config=JSON.parse(await fs.readFile(new URL('../node_modules/playwright-core/browsers.json',import.meta.url)));
  const [cache,url,sha,remote]=windowsBrowser(config);
  const shell=config.browsers.find(b=>b.name==='chromium-headless-shell');
  assert.ok(cache.includes(shell.revision));
  assert.ok(url.includes(shell.browserVersion+'/win64/'));
  assert.equal(remote,'chrome-headless-shell-win64.zip');
  assert.match(sha,/^[0-9a-f]{64}$/);
  shell.revision='changed';
  assert.throws(()=>windowsBrowser(config),/SHA-256/);
});

test('Windows packaging rejects foreign or truncated binaries',async()=>{
  await using tmp=await createTestRun('pe-');
  const file=path.join(tmp.path,'kernel.dll');
  await fs.writeFile(file,'MZ');
  await assert.rejects(checkWindowsBinary(file),/Windows x64/);
  if(process.platform==='win32'&&process.arch==='x64')await checkWindowsBinary(process.execPath);
  else await assert.rejects(checkWindowsBinary(process.execPath),/Windows x64/);
});

test('failed Authenticode verification preserves original file and does not expose the password',async()=>{
  await using tmp=await createTestRun('signing-');
  const file=path.join(tmp.path,'app.exe');
  await fs.writeFile(file,'original');
  const env={ARACHNE_SIGN_P12:'test.p12',ARACHNE_SIGN_PASS_FILE:'secret-file',ARACHNE_SIGN_TIMESTAMP_URL:'https://timestamp.invalid'};
  assert.throws(()=>windowsSigning({...env,ARACHNE_SIGN_PASS_FILE:''}),/密码文件/);
  assert.throws(()=>windowsSigning({...env,ARACHNE_SIGN_CERT_SHA1:'a'.repeat(40)}),/单独/);
  const signer=windowsSigning(env,(tool,args)=>{
    assert.equal(tool,'osslsigncode');
    if(args[0]==='verify')throw Error('untrusted signature');
    assert.equal(args[args.indexOf('-readpass')+1],env.ARACHNE_SIGN_PASS_FILE);
    assert(!args.includes('-pass'));
  });
  assert.throws(()=>signer.sign(file),/untrusted signature/);
  assert.equal(await fs.readFile(file,'utf8'),'original');
  assert.deepEqual(await fs.readdir(tmp.path),['app.exe']);
});

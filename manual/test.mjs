// Run after installing workbench/console's development dependencies.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const {chromium}=createRequire(new URL('../workbench/console/package.json',import.meta.url))('playwright-core');
const browser=await chromium.launch({executablePath:process.env.ARACHNE_BROWSER});
const base=process.argv[2]||'http://127.0.0.1:8784/';
const page=await browser.newPage({viewport:{width:1440,height:976}});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
page.setDefaultTimeout(6500);
const el=s=>page.locator(s);
const snap=async file=>{if(process.env.SCR)await page.screenshot({path:process.env.SCR+'/guide-'+file+'.jpg',quality:90});};
try{
 await page.goto(base);
 await snap('desktop');
 await page.keyboard.press('Control+k');
 await el('#finder input').fill('岛间距');
 await el('.results a').first().waitFor();
 await page.keyboard.press('Enter');
 await page.waitForURL(/uv.html#s2/);
 await el('.language').click();
 await page.waitForURL(/en\/uv.html#s2/);
 await el('summary').click();
 await el('.versions a').last().click();
 await page.waitForURL(/next\/en\/uv.html#s2/);
 await page.goto(base+'next/en/shortcuts.html');
 await el('#filter').fill('backspace');
 assert.equal(await el('tbody tr:visible').count(),1);
 await page.goto(base+'shortcuts.html');
 await el('#filter').fill('backspace');
 assert.equal(await el('tbody tr:visible').count(),0);
 await page.goto(base+'m01.html');
 await el('[data-frame]').nth(2).click();
 await el('.demo').click();
 assert.match(await el('#lightbox img').getAttribute('src'),/top.jpg/);
 await page.keyboard.press('Escape');
 await page.goto(base+'r17.html');
 await el('.compare input').press('ArrowRight');
 assert.equal(await el('.compare').evaluate(e=>e.style.getPropertyValue('--split')),'51%');
 await snap('r17');
 await page.goto(base+'benchmark.html');
 const rows=el('article table').first().locator('tbody tr');
 assert.equal(await rows.count(),6);
 assert.deepEqual(await rows.nth(3).locator('td').allTextContents(),['Q4 镜组返工','0/4','4/4','0','—','—']);
 const chartSnap=async (selector,file)=>{
   if(process.env.SCR)await el(selector).screenshot({path:process.env.SCR+'/guide-'+file+'.png'});
 };
 assert.equal(await el('.study-chart').count(),3);
 assert.equal(await el('.savings .plot-row').count(),6);
 assert.equal(await el('.negative b').innerText(),'-6.4%');
 assert.match(await el('.unpaired').innerText(),/CLI 0.4/);
 assert.equal(await el('.checks i.lost').count(),2);
 await chartSnap('#s1 figure','savings');
 await el('label[for=results-2]').click();
 assert.ok(await el('.passes').isVisible());
 assert.equal(await el('.passes .plot-row').nth(3).locator('b').first().innerText(),'0/4');
 await page.keyboard.press('ArrowLeft');
 assert.ok(await el('.savings').isVisible());
 await el('label[for=resources-2]').click();
 assert.ok(await el('.cost').isVisible());
 assert.equal(await el('.cost .no-pass').count(),1);
 assert.equal(await el('.numbers table:visible').count(),0);
 await el('.numbers summary').first().click();
 assert.ok(await rows.first().isVisible());
 await chartSnap('#s5 figure','retest');
 await page.goto(base+'benchmark.html');
 await snap('benchmark');
 await el('article a[href="handoff.html"]').first().click();
 await page.waitForURL(/handoff.html/);
 assert.equal(await el('blockquote').count(),2);
 assert.match(await el('article').innerText(),/32 个独立会话/);
 await snap('handoff');
 const pairs=el('.livery [data-pair]');
 const frames=el('.livery figure img');
 assert.equal(await pairs.count(),9);
 assert.equal(await el('#s1 blockquote').count(),2);
 assert.equal(await el('#usage .plot-row').count(),16);
 await el('.pairs img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
 const checkFrames=async expected=>{
   await frames.evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
   assert.deepEqual(await frames.evaluateAll(imgs=>imgs.map(i=>i.src.split('/').pop())),expected);
   assert.deepEqual(await el('.livery a[download]').evaluateAll(links=>links.map(a=>a.href.split('/').pop())),expected);
   assert.ok(await frames.evaluateAll(imgs=>imgs.every(i=>i.naturalWidth===1024&&i.naturalHeight===768)));
 };
 for(let i=0;i<9;i++){
   await pairs.nth(i).click();
   for(const view of ['hero','right','left','detail']){
     await el('[data-view='+view+']').click();
     await checkFrames(['A','B'].map(side=>(i===8?'H01':'H0'+(i+1))+'-'+side+(i===8?'-R':'')+'-'+view+'.jpg'));
   }
 }
 for(const id of ['H06','H07']){
   await el('[data-pair='+id+']').click();
   for(const view of ['hero','right','left','detail']){
     await el('[data-view='+view+']').click();
     await el('[data-mode=retest]').click();
     await checkFrames([id+'-A-'+view+'.jpg',id+'-A-retest-'+view+'.jpg']);
     await el('[data-mode=compare]').click();
     await checkFrames([id+'-A-retest-'+view+'.jpg',id+'-B-'+view+'.jpg']);
   }
 }
 await pairs.nth(8).click();
 for(const side of ['A','B']){
   await el('[data-mode='+side+']').click();
   await checkFrames(['','-R'].map(s=>'H01-'+side+s+'-detail.jpg'));
 }
 await frames.last().click();
 assert.match(await el('#lightbox img').getAttribute('src'),/H01-B-R-detail.jpg/);
 await page.keyboard.press('Escape');
 await page.keyboard.press('ArrowRight');
 await page.keyboard.press('3');
 await checkFrames(['H01-A-left.jpg','H01-B-left.jpg']);
 await el('.language').click();
 await page.waitForURL(/en\/handoff.html/);
 await el('[data-step="-1"]').click();
 await checkFrames(['H01-A-R-hero.jpg','H01-B-R-hero.jpg']);
 await el('[data-mode=A]').click();
 await checkFrames(['H01-A-detail.jpg','H01-A-R-detail.jpg']);
 await snap('handoff-revision');

 for(const width of [320,390,768,960,1280,1440]){
   await page.setViewportSize({width,height:850});
   for(const p of ['','en/','next/en/','en/cli.html','benchmark.html','next/en/benchmark.html','handoff.html','next/en/handoff.html','next/model.html','shortcuts.html','render.html','m01.html']){
     await page.goto(base+p);
     const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
     assert.equal(overflow,false,width+' '+p);
     if(p.endsWith('handoff.html')){
       await el('[data-view=right]').click();
       await checkFrames(['H01-A-right.jpg','H01-B-right.jpg']);
       if(width===390 && p==='handoff.html') await snap('handoff-mobile');
     }
     if(p.endsWith('benchmark.html')){
       for(const control of ['results-2','resources-2','results-1','resources-1']){
         await el('label[for='+control+']').click();
         assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.study-chart')].every(c=>c.scrollWidth<=c.clientWidth+1)),width+' '+p+' '+control);
       }
       if(width===390&&p==='benchmark.html')await chartSnap('#s1 figure','mobile-chart');
       if(width===1280&&p==='next/en/benchmark.html')await chartSnap('#s2 figure','time');
     }
     if(width===390&&!p)await snap('mobile');
   }
 }
 await page.setViewportSize({width:375,height:810});
 await el('.mobile').click();
 await el('nav a[href="r17.html"]').click();
 await page.waitForURL(/r17.html/);
 assert.deepEqual(errors,[]);
 console.log('PASS navigation, search, versions, shortcuts, zoom, comparison and mobile widths');
}finally{await browser.close()}

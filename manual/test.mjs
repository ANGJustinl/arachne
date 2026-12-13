// Run after installing workbench/console's development dependencies.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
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
 assert.equal(await el('[data-frame]').count(),3);
 await el('[data-frame]').last().click();
 assert.match(await el('.demo').getAttribute('src'),/stretch-after\.jpg$/);
 await page.goto(base+'next/materials.html#s6');
 await el('[data-frame]').last().click();
 assert.match(await el('.demo').getAttribute('src'),/manual-uv\.jpg$/);
 await page.goto(base+'uv.html');
 assert.equal(await el('[data-frame]').count(),0);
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
 for(const sel of ['link[rel=stylesheet]','script[defer]']){
   assert.match(await el(sel).getAttribute(sel.startsWith('link')?'href':'src'),/\?v=[a-f0-9]{16}$/);
 }
 const receipts=JSON.parse(readFileSync(new URL('paired-receipts.json',import.meta.url))).rows;
 const frames=el('.livery figure img:visible');
 const roundFiles=(pair,round,view)=>['A','B'].filter(side=>receipts.find(v=>v.pair===pair&&v.round===round&&v.side===side).returned).map(side=>[pair,side,round,view].join('-')+'.jpg');
 assert.equal(await pairs.count(),9);
 assert.equal(await el('#s1 blockquote').count(),2);
 assert.equal(await el('#usage .plot-row').count(),16);
 await el('.pairs img').evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
 const checkFrames=async expected=>{
   assert.equal(await el('.no-file:visible').count(),2-expected.length);
   assert.equal(await el('.livery a[download][hidden][href],.livery .expand[hidden] img[src]').count(),0);
   await frames.evaluateAll(imgs=>Promise.all(imgs.map(img=>img.decode())));
   assert.deepEqual(await frames.evaluateAll(imgs=>imgs.map(i=>i.src.split('/').pop())),expected);
   assert.deepEqual(await el('.livery a[download]:visible').evaluateAll(links=>links.map(a=>a.href.split('/').pop())),expected);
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
 await el('[data-batch=paired]').click();
 const rounds=el('[data-round]');
 assert.equal(await rounds.count(),6);
 for (const k of ['H06','H07']) for(const n of [1,2,3]){
   await el('[data-round="'+k+'-'+n+'"]').click();
   for(const view of ['hero','right','left','detail']){
     await el('[data-view='+view+']').click();
     await checkFrames(roundFiles(k,n,view));
   }
   assert.match(await el('.plates small').first().innerText(),/扣除缓存/);
 }
 await page.keyboard.press('ArrowRight');
 await checkFrames(['H06-A-1-detail.jpg','H06-B-1-detail.jpg']);
 for (const key of ['gross','time','net']) {
   await el('label[for=paired-'+key+']').click();
   assert.equal(await el('.paired-plot:visible').count(),1);
   const chart=el('.plot-'+key);
   assert.equal(await chart.locator('.plot-row:visible').count(),8);
   const usage=v=>{
     if(key==='time')return v.elapsed_ms;
     if(!v.usage)return null;
     return v.usage.input+v.usage.output-(key==='net'?v.usage.cached:0);
   };
   const format=n=>n===null?'—':key==='time'?Math.round(n/1000)+' s':n.toLocaleString('en-US');
   const both=['A','B'];
   const pairs=['H06','H07'];
   const median=(pair,side)=>{
     const ns=receipts.filter(v=>v.pair===pair&&v.side===side).map(usage);
     return ns.includes(null)?null:ns.sort((a,b)=>a-b)[1];
   };
   const sum=ns=>!ns.length||ns.includes(null)?null:ns.reduce((a,b)=>a+b,0);
   const numbers=selector=>chart.locator(selector).evaluateAll(els=>els.map(e=>e.textContent));
   assert.deepEqual(await numbers('.median .bar-line b'),pairs.flatMap(k=>both.map(s=>format(median(k,s)))));
   assert.deepEqual(await numbers('.paired-total :is(.cli,.mcp)'),both.map(s=>format(sum(pairs.map(k=>median(k,s))))));
   await chart.locator('summary').click();
   const complete=receipts.filter(v=>receipts.every(x=>x.pair!==v.pair||x.round!==v.round||x.returned));
   const groups=complete.length===receipts.length?[receipts]:[receipts,complete];
   assert.deepEqual(await numbers('.paired-sum :is(.cli,.mcp)'),groups.flatMap(group=>both.map(s=>format(sum(group.filter(v=>v.side===s).map(usage))))));
 }
 await chartSnap('.livery','paired-gallery');
 await chartSnap('figure.paired','paired-net');
 await el('.plot-net [data-show-run="H07-2"]').click();
 await checkFrames(roundFiles('H07',2,'detail'));
 await chartSnap('.livery','paired-round2');
 await el('#lettering summary').click();
 const ids=el('#lettering .id-sample img');
 assert.deepEqual(await ids.evaluateAll(images=>images.map(im=>im.src.split('/').pop())),
   ['H06','H07'].flatMap(k=>[1,2,3].map(i=>[k,i])).flatMap(([pair,round])=>roundFiles(pair,round,'left').flatMap(file=>[file,file.replace('-left.','-right.')])));
 await ids.evaluateAll(images=>Promise.all(images.map(im=>im.decode())));
 assert.ok(await ids.evaluateAll(images=>images.every(im=>im.naturalWidth===1024&&im.naturalHeight===768)));
 await chartSnap('#lettering .id-sample:first-child','paired-ids');
 await el('#lettering summary').click();
 const uv=JSON.parse(readFileSync(new URL('uv-lettering.json',import.meta.url))).runs;
 for(const [key,stages] of Object.entries(uv)){
   await el('label[for="uv-'+key+'"]').click();
   const panel=el('#uv-fix .uv-round:visible');
   assert.equal(await panel.count(),1);
   const links=panel.locator('a');
   assert.equal(await links.count(),6);
   await panel.locator('img').evaluateAll(images=>Promise.all(images.map(im=>im.decode())));
   const actual=await links.evaluateAll(links=>links.map(a=>[a.href.split('/').pop(),a.href===a.querySelector('img').src,a.textContent]));
   const expected=['before','refit','matched'].flatMap(stage=>['left','right'].map(side=>{
     const [w,h]=stages[stage][side];
     return ['uv-'+stage+'-'+key+'-'+side+'.png',true,(side==='left'?'左侧':'右侧')+' · '+w+' × '+h+' px'];
   }));
   assert.deepEqual(actual,expected);
 }
 await chartSnap('#uv-fix','uv-comparison');
 await page.keyboard.press('ArrowLeft');
 assert.ok(await el('#uv-H07-A-2').isChecked());
 await checkFrames(roundFiles('H07',2,'detail'));
 await el('[data-batch=pilot]').click();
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
       await el('[data-batch=paired]').click();
       await checkFrames(['H06-A-1-right.jpg','H06-B-1-right.jpg']);
       if(width===390 && p==='handoff.html') await chartSnap('figure.paired','paired-mobile');
       await el('#lettering summary').click();
       await el('label[for=uv-H07-A-3]').click();
       assert.ok(await el('#uv-H07-A-3').isChecked());
       if(width===390 && p==='handoff.html') await chartSnap('#uv-fix','uv-comparison-mobile');
       const cards=el('.id-sample:visible');
       assert.equal(await cards.count(),14);
       assert.ok(await cards.evaluateAll(samples=>samples.every(c=>{
         const [left,right]=[...c.querySelectorAll('img')];
         return c.scrollWidth<=c.clientWidth+1&&Math.abs(left.width-right.width)<=1
           &&Math.abs(left.width/left.parentElement.getBoundingClientRect().width-1024/216)<.02;
       })),width+' '+p+' lettering');
       if(width===390 && p==='handoff.html') await chartSnap('#lettering .id-sample:first-child','paired-ids-mobile');
       for (const key of ['net','gross','time']) {
         await el('label[for=paired-'+key+']').click();
         await el('.plot-'+key+' summary').click();
         assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.paired,.livery')].every(c=>c.scrollWidth<=c.clientWidth+1)),width+' '+p+' '+key);
       }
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
 await page.goto(base+'en/handoff.html#lettering');
 assert.equal(await el('#lettering').evaluate(el=>el.open),true);
 await page.goto(base+'handoff.html#paired');
 assert.equal(await el('[data-batch=paired]').getAttribute('aria-pressed'),'true');
 await checkFrames(roundFiles('H06',1,'hero'));
 await page.setViewportSize({width:375,height:810});
 await el('.mobile').click();
 await el('nav a[href="r17.html"]').click();
 await page.waitForURL(/r17.html/);
 assert.deepEqual(errors,[]);
 console.log('PASS navigation, search, versions, shortcuts, zoom, comparison and mobile widths');
}finally{await browser.close()}

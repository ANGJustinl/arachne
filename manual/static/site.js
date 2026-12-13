'use strict';
const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const en = document.documentElement.lang === 'en';
const t = (zh, english) => en ? english : zh;
const menu = $('.mobile');
const versions = $('details');
const finder = $('#finder');
const input = $('#finder input');
const results = $('.results');
const lightbox = $('#lightbox');
const norm = text => text.toLowerCase().normalize('NFKC').replace(/\s+/g,' ').trim();
const words = text => norm(text).split(' ').filter(Boolean);

function toggleMenu(open) {
  document.body.classList.toggle('open',open);
  menu.setAttribute('aria-expanded',String(open));
}
menu.onclick = () => toggleMenu(!document.body.classList.contains('open'));
document.addEventListener('click', e => {
  if(!versions.contains(e.target)) versions.open=false;
  if(!e.target.closest('.mobile,nav')) toggleMenu(false);
});
for (const a of all('.language,.versions a')) {
  a.addEventListener('click',()=>{a.hash=location.hash;});
}
const sections=all('article section');
const toc=all('.toc a');
function highlight(){
  const visible=sections.filter(s=>!s.hidden);
  const last=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;
  const current=last?visible.at(-1):visible.findLast(s=>s.getBoundingClientRect().top<=116)||visible[0];
  toc.forEach(a=>a.classList.toggle('active',a.hash==='#'+current?.id));
}
addEventListener('scroll',highlight,{passive:true});
addEventListener('resize',highlight);
addEventListener('load',highlight);
const msg=(parent,text)=>{
  const p=document.createElement('p');
  p.textContent=text;
  parent.replaceChildren(p);
};
if(document.body.classList.contains('shortcuts')){
  const filter=$('#filter');
  filter.hidden=false;
  const empty=document.createElement('p');
  empty.textContent=t('没有匹配的快捷键，请换个关键词。','No matching shortcut. Try another word.');
  filter.after(empty);
  function filterRows(){
    const terms=words(filter.value);
    sections.forEach((s,i)=>{
      const rows=[...s.querySelectorAll('tbody tr')];
      for(const row of rows)row.hidden=!terms.every(w=>norm(s.querySelector('h2').textContent+' '+row.textContent).includes(w));
      s.hidden=toc[i].hidden=rows.every(row=>row.hidden);
    });
    empty.hidden=sections.some(s=>!s.hidden);
    highlight();
  }
  filter.oninput=filterRows;
  filterRows();
}
let index,active;
function select(n){
  const links=all('.results a');
  if(!links.length)return;
  active=(n+links.length)%links.length;
  links.forEach((a,i)=>a.toggleAttribute('aria-current',i===active));
  links[active].scrollIntoView({block:'nearest'});
}
function render(){
  if(!index)return;
  const terms=words(input.value);
  const matches=index.map(item=>{
    const heading=norm(item.title+' '+item.section);
    const body=norm(item.text);
    const rank=terms.map(w=>heading.includes(w)?5:body.includes(w)?1:0);
    const score=rank.includes(0)?-1:rank.reduce((a,b)=>a+b,0);
    return {...item,score};
  }).filter(row=>terms.length?row.score>=0:!row.section).sort((a,b)=>b.score-a.score);
  if(!matches.length)return msg(results,t('没有找到相关内容。试试“打包”或“机位”。','No results. Try “pack” or “camera”.'));
  results.replaceChildren();
  for(const item of matches){
    const a=document.createElement('a');
    a.href=item.url;
    a.textContent=[item.title,item.section].filter(Boolean).join('  /  ');
    a.onclick=()=>finder.close();
    if(terms.length&&item.text){
      const sub=document.createElement('small');
      const start=Math.max(0,norm(item.text).indexOf(terms[0])-24);
      sub.textContent=(start?'…':'')+item.text.slice(start,start+135);
      a.append(sub);
    }
    results.append(a);
  }
  select(0);
}
async function search(){
  versions.open=false;toggleMenu(false);
  if(!finder.open)finder.showModal();
  input.focus();input.select();
  if(!index){
    msg(results,t('正在加载…','Loading…'));
    try{
      const response=await fetch('search.json');
      if(!response.ok)throw Error();
      index=await response.json();
    }catch{return msg(results,t('搜索索引无法加载。请检查网络后重新打开搜索。','Could not load the search index. Reopen search to retry.'));}
  }
  render();
}
if(/Mac|iPhone|iPad/.test(navigator.platform))$('kbd').textContent='⌘ K';
$('.search').onclick=search;
input.oninput=render;
input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){ e.preventDefault();select(active+(e.key==='ArrowDown'?1:-1)); }
  if(e.key==='Enter'){e.preventDefault();$('.results a[aria-current]')?.click();}
};
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'){versions.open=false;toggleMenu(false);}
  if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!lightbox.open){e.preventDefault();search();}
});
finder.onclick=e=>{if(e.target===finder)finder.close();};
lightbox.onclick=()=>lightbox.close();
for(const img of all('article p img,.demo')){
  img.tabIndex=0;
  img.setAttribute('role','button');
  img.onclick=()=>{
    const zoom=$('#lightbox img');
    zoom.src=img.src;zoom.alt=img.alt;
    lightbox.showModal();
  };
  img.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();img.click();}};
  if(!img.classList.contains('demo'))img.after(document.createTextNode(img.alt));
}
for(const button of all('[data-frame]')){
  button.onclick=()=>{
    for(const b of all('[data-frame]'))b.setAttribute('aria-pressed',String(b===button));
    $('.demo').src=button.dataset.frame;$('.demo').alt=button.textContent;
  };
}
const range=$('.compare input');
if(range){
  range.oninput=()=>$('.compare').style.setProperty('--split',range.value+'%');
  range.oninput();
}
for(const pre of all('pre')){
  const copy=document.createElement('button');
  copy.textContent=t('复制','Copy');
  copy.onclick=async()=>{
    try{
      await navigator.clipboard.writeText(pre.querySelector('code').textContent.trim());
      copy.textContent=t('已复制','Copied');
    }catch{
      const range=document.createRange();range.selectNodeContents(pre.querySelector('code'));
      getSelection().removeAllRanges();getSelection().addRange(range);
      copy.textContent=t('请手动复制','Copy selection');
    }
    setTimeout(()=>copy.textContent=t('复制','Copy'),1800);
  };
  pre.prepend(copy);
}

function initGallery(gallery) {
  const pilot = all('.livery [data-pair]');
  const rounds = all('.livery [data-round]');
  const batches = all('.livery [data-batch]');
  let pairs = pilot;
  const views = all('.livery [data-view]');
  const modes = all('.livery [data-mode]');
  const plates = all('.livery figure');
  const base = new URL('.', plates[0].querySelector('img').src);
  const revision = pilot.length - 1;
  let current = 0, view = 0, mode = 'both';

  function draw() {
    const pair = pairs[current].dataset;
    gallery.dataset.tone = pair.tone;
    gallery.querySelector('.livery-head strong').textContent = pair.title;
    gallery.querySelector('.livery-head span').textContent = (current+1)+' / '+pairs.length;
    const editing = pairs === pilot && (current === 0 || current === revision);
    gallery.querySelector('.pairs').hidden = pairs !== pilot;
    gallery.querySelector('.rounds').hidden = pairs !== rounds;
    batches.forEach(btn => btn.setAttribute('aria-pressed', (btn.dataset.batch==='pilot') === (pairs===pilot)));
    gallery.querySelector('.modes').hidden = !editing && !pair.retest;
    const revised = mode==='A'||mode==='B';
    pairs.forEach((btn,i)=>btn.setAttribute('aria-pressed',i===current));
    views.forEach((btn,i)=>btn.setAttribute('aria-pressed',i===view));
    modes.forEach(btn=>{
      const key=btn.dataset.mode;
      btn.hidden=key==='A'||key==='B' ? !editing : key!=='both'&&!pair.retest;
      btn.setAttribute('aria-pressed',key===mode);
    });
    plates.forEach((plate,column)=>{
      const rerun = mode==='retest' ? column===1 : mode==='compare' && column===0;
      const side = revised ? mode : mode==='retest' ? 'A' : ['A','B'][column];
      const index = revised ? (column ? revision : 0) : current;
      const sample = pairs[index].dataset;
      const [tokens,seconds,returned=true] = rerun ? JSON.parse(pair.retest) : JSON.parse(sample.usage)[side==='A' ? 0 : 1];
      const [pairId,round] = (sample.round || sample.pair).split('-');
      const suffix = sample.round ? '-'+round : rerun ? '-retest' : index===revision ? '-R' : '';
      const file = pairId+'-'+side+suffix+'-'+views[view].dataset.view+'.jpg';
      const url = new URL(file,base).href;
      const app = side==='A' ? 'Arachne CLI' : 'Blender MCP';
      const stage = rerun ? t('复测','Retest') : index===revision ? t('改稿','Revision') : t('首稿','Draft');
      const img = plate.querySelector('img');
      plate.querySelector('strong').textContent = app+(mode==='both' ? '' : ' · '+stage);
      const unit = sample.round ? t(' Token（扣除缓存）',' uncached tokens') : t(' Token（含缓存）',' total tokens');
      plate.querySelector('small').textContent = (tokens===null ? '—' : tokens.toLocaleString('en-US'))+unit+' · '+seconds+t(' 秒',' s');
      const download = plate.querySelector('a');
      plate.querySelector('.no-file').hidden = returned;
      download.hidden = img.closest('.expand').hidden = !returned;
      if (!returned) {
        download.removeAttribute('href');
        img.removeAttribute('src');
        img.alt = '';
        return;
      }
      download.href = url;
      img.alt = sample.title+' · '+app+' · '+views[view].textContent;
      if(img.src!==url) img.src=url;
    });
  }
  function go(i) {
    current = (i+pairs.length)%pairs.length;
    mode='both';
    draw();
  }
  function selectBatch(list,index=0) {
    if (!list.length || index<0) return;
    pairs=list;
    go(index);
  }
  pilot.forEach((btn,i)=>btn.onclick=()=>selectBatch(pilot,i));
  rounds.forEach((btn,i)=>btn.onclick=()=>selectBatch(rounds,i));
  batches.forEach(btn=>btn.onclick=()=>{
    const list=btn.dataset.batch==='paired'?rounds:pilot;
    if (list!==pairs) selectBatch(list);
  });
  for(const link of all('[data-show-run]')){
    link.onclick=()=>{
      selectBatch(rounds,rounds.findIndex(btn=>btn.dataset.round===link.dataset.showRun));
      gallery.querySelector('[data-batch=paired]').focus({preventScroll:true});
    };
  }
  views.forEach((btn,i)=>btn.onclick=()=>{view=i;draw();});
  modes.forEach(btn=>btn.onclick=()=>{
    mode=btn.dataset.mode;
    if(mode==='A'||mode==='B'){
      current=revision;
      view=views.findIndex(btn=>btn.dataset.view==='detail');
    }
    draw();
  });
  for(const step of gallery.querySelectorAll('[data-step]')){
    step.onclick=()=>go(current+Number(step.dataset.step));
  }
  for(const plate of plates){
    const img=plate.querySelector('img');
    plate.querySelector('button').onclick=()=>{
      const large=lightbox.querySelector('img');
      large.alt=img.alt;
      large.src=img.src;
      lightbox.showModal();
    };
  }
  document.addEventListener('keydown',e=>{
    if(e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey ||
       finder.open || lightbox.open || versions.open || document.body.classList.contains('open')) return;
    if(!gallery.contains(e.target) && e.target!==document.body) return;
    const rect=gallery.getBoundingClientRect();
    if(rect.bottom<120 || rect.top>=innerHeight) return;
    if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
      e.preventDefault();
      go(current+(e.key==='ArrowRight'?1:-1));
    } else if(/^[1-4]$/.test(e.key)){
      view=Number(e.key)-1;
      draw();
    }
  });
  // Direct links to the new figures should also open their image collection.
  if(['#paired','#lettering'].includes(location.hash) && rounds.length)selectBatch(rounds);
  else draw();
}
if($('.livery')) initGallery($('.livery'));
if(location.hash==='#lettering' && $('#lettering')) $('#lettering').open=true;

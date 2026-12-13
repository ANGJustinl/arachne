import {createSearchPicker,filterSearch,searchTerms} from './search-picker.mjs';
import {workspaceIcons} from './workspace-icons.mjs';

const dateFormat=new Intl.DateTimeFormat('zh-CN',{dateStyle:'short',timeStyle:'short',hour12:false});
function updatedAt(project){
  return Date.parse(project.updated)||Number(project.created)||0;
}

// A read-only visit should move a project up without touching the project file.
const historyKey='arachne-recent-projects-v1';
function historyState(){
  try{
    const saved=JSON.parse(localStorage.getItem(historyKey));
    // Older versions stored just the visit pairs and filled gaps from the catalog.
    return {opened:new Map(Array.isArray(saved)?saved:saved?.visits),cleared:saved?.cleared===true};
  }catch{return {opened:new Map(),cleared:false};}
}
function writeHistory(visits,cleared){
  localStorage.setItem(historyKey,JSON.stringify({visits,cleared}));
}
export function rememberProjectOpen(id,restoring=false){
  const {opened,cleared}=historyState();
  if(cleared&&restoring)return;
  opened.delete(id);
  opened.set(id,Date.now());
  try{writeHistory([...opened].slice(-100),cleared);}catch{}
}

function orderedProjects(items,recentOnly){
  const {opened,cleared}=historyState(),time=p=>opened.get(p.id)||updatedAt(p);
  const visible=recentOnly&&cleared?items.filter(p=>opened.has(p.id)):[...items];
  return visible.sort((a,b)=>time(b)-time(a)||a.name.localeCompare(b.name));
}
export const recentProjects=items=>orderedProjects(items,true);

export function setupRecentProjectMenu({list,current,open,canOpen,notice}){
  const options=document.getElementById('file-recent-options');
  const menu=options.closest('.paint-menu');
  const clear=document.getElementById('clear-recent-projects'),divider=options.querySelector('hr');
  let request=0,last;
  async function refresh(){
    const token=++request;
    let projects=[],empty='暂无最近的工程';
    try{projects=recentProjects(await list()).slice(0,10);}
    catch{empty='工程列表暂时不可用';}
    if(token===request)render(projects,empty);
  }
  function render(projects,empty='暂无最近的工程'){
    const entries=projects.map(p=>({id:p.id,name:p.name,current:p.id===current()}));
    const signature=JSON.stringify([entries,empty]);
    if(last===signature)return;
    last=signature;
    const focused=options.contains(document.activeElement)?document.activeElement.id:null;
    const rows=entries.map(({id,name,current:active},index)=>{
      const button=document.createElement('button'),label=document.createElement('span');
      button.id='recent-project-'+id;button.type='button';button.setAttribute('role','menuitem');
      button.innerHTML=workspaceIcons.object;
      label.textContent=name;button.append(label);
      button.title=[name,projectDate(projects[index]),id].filter(Boolean).join('\n');
      if(active){
        button.disabled=true;button.setAttribute('aria-current','true');
      }
      button.onclick=()=>{
        if(id===current())return;
        if(!canOpen()){notice('请结束当前操作后再切换工程');return;}
        void open(id);
      };
      return button;
    });
    if(!rows.length){
      const button=document.createElement('button');
      button.type='button';button.setAttribute('role','menuitem');button.disabled=true;
      button.textContent=empty;rows.push(button);
    }
    clear.disabled=!projects.length;
    options.replaceChildren(...rows,divider,clear);
    if(focused)(document.getElementById(focused)||document.getElementById('file-recent-trigger')).focus();
    window.webkit?.messageHandlers?.arachne?.postMessage({type:'recentProjects',entries});
  }
  clear.onclick=()=>{
    try{writeHistory([],true);}
    catch{notice('无法清空最近记录，请检查本地存储权限');return;}
    ++request;
    render([]);
    window.dispatchEvent(new Event('arachne-recents-cleared'));
  };
  menu.addEventListener('toggle',()=>{if(menu.open)void refresh();});
  window.addEventListener('storage',event=>{
    if(event.key!==historyKey)return;
    void refresh();
    const {opened,cleared}=historyState();
    if(cleared&&!opened.size)window.dispatchEvent(new Event('arachne-recents-cleared'));
  });
  return refresh;
}

export function projectDate(project){
  const time=updatedAt(project);
  return time?dateFormat.format(time):'';
}

export function setupProjectPicker({list,current,open,canOpen}){
  const dialog=document.getElementById('open-project-dialog');
  const search=document.getElementById('project-search');
  const results=document.getElementById('project-results');
  const close=document.getElementById('cancel-open-project');
  const confirm=document.getElementById('confirm-open-project');
  const error=document.getElementById('open-project-error');
  let projects=[],request=0,opening=false;
  const picker=createSearchPicker({
    input:search,list:results,message:document.getElementById('project-results-message'),onSelect:activate,
    onActive:id=>{confirm.disabled=opening||!id;}
  });

  function render(){
    const terms=searchTerms(search.value);
    const items=filterSearch(projects,terms,project=>project.name+' '+project.id).map(project=>{
      const name=document.createElement('span');
      name.className='picker-row-name';
      name.textContent=name.title=project.name;
      const detail=document.createElement('span');
      detail.className='picker-row-detail';
      detail.textContent=[project.id===current()?'当前工程':'',projectDate(project)].filter(Boolean).join(' · ');
      return {value:project.id,content:[name,detail]};
    });
    picker.setItems(items,terms.length?'没有匹配的工程':'还没有涂装工程');
  }

  async function activate(id){
    if(!id||opening||!dialog.open)return;
    if(id===current()){dialog.close();return;}
    opening=search.disabled=close.disabled=confirm.disabled=true;
    results.setAttribute('aria-busy','true');
    error.textContent='';
    try{
      if(await open(id,error))dialog.close();
      else if(!error.textContent)error.textContent='请结束当前操作，再打开工程';
    }finally{
      opening=search.disabled=close.disabled=false;
      confirm.disabled=!picker.activeValue();
      results.removeAttribute('aria-busy');
      if(dialog.open)search.focus();
    }
  }

  search.oninput=render;
  close.onclick=()=>dialog.close();
  confirm.onclick=()=>void activate(picker.activeValue());
  dialog.addEventListener('cancel',event=>{if(opening)event.preventDefault();});
  return function show(){
    if(!canOpen())return false;
    const token=++request;
    projects=[];
    search.value=error.textContent='';
    search.disabled=true;
    picker.setItems([],'正在读取工程…');
    const menu=document.querySelector('.paint-menu[open]');
    if(menu){menu.open=false;menu.querySelector('summary')?.focus();}
    dialog.showModal();
    void list().then(items=>{
      if(!dialog.open||token!==request)return;
      projects=orderedProjects(items,false);
      render();
      search.disabled=false;
      if(document.activeElement===close||document.activeElement===dialog)search.focus();
    }).catch(failure=>{
      if(!dialog.open||token!==request)return;
      picker.setItems([],'工程列表暂时不可用');
      error.textContent=failure.message;
    });
    return true;
  };
}

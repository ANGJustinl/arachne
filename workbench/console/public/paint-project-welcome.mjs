import {studio} from './studio-runtime.mjs';
import {APP_VERSION} from './app-version.mjs';
import {projectTemplates} from './project-templates.mjs';
import {bindRecentActions,projectDate,recentProjects} from './paint-project-picker.mjs';
import {workspaceIcons} from './workspace-icons.mjs';

export function setupProjectWelcome({list,open,current,canOpen,newProject}){
  const byId=id=>document.getElementById(id);
  const screen=byId('empty'),dialog=byId('welcome-dialog'),card=byId('welcome-card');
  const error=byId('welcome-error'),items=byId('welcome-recent-items');
  const resume=byId('welcome-resume'),none=byId('welcome-none');
  let request=0,startupView=false;

  byId('welcome-version').textContent=APP_VERSION;
  for(const [key,{label,icon,hint}] of Object.entries(projectTemplates)){
    const button=document.createElement('button');
    button.type='button';button.textContent=label;
    button.dataset.icon=icon;button.title=hint;button.dataset.template=key;
    button.onclick=()=>{dismiss();void newProject.start(key);};
    byId('welcome-templates').append(button);
  }
  for(const button of card.querySelectorAll('[data-icon]'))
    button.insertAdjacentHTML('afterbegin',workspaceIcons[button.dataset.icon]);

  function dismiss(){
    if(dialog.open)dialog.close();
  }
  for(const [id,target] of Object.entries({open:'open-projects',import:'open-paint-import',settings:'open-settings'})){
    byId('welcome-'+id).onclick=()=>{dismiss();byId(target).click();};
  }
  byId('welcome-model').onclick=()=>{
    dismiss();newProject.configure('texture');
    if(byId('new-paint-dialog').open)byId('choose-new-paint-model').click();
  };

  async function choose(id){
    if(current()?.id===id){dismiss();return;}
    error.textContent='';
    if(await open(id,error))dismiss();
    else if(!screen.hidden||dialog.open)void refresh(error.textContent);
  }

  async function refresh(problem='',startup=false){
    const token=++request;
    const templates=byId('welcome-templates');
    const first=templates.querySelector('[data-template="'+studio.template+'"]');
    if(first)templates.prepend(first);
    startupView=startup;
    error.textContent=problem;
    items.replaceChildren();
    none.hidden=true;
    const active=current();
    resume.hidden=!active;
    resume.querySelector('span').textContent=startup?'继续上次会话':'返回当前工程';
    resume.title=active?.name||'';
    resume.onclick=dismiss;
    try{
      const projects=recentProjects(await list()).slice(0,4);
      if(token!==request||screen.hidden&&!dialog.open)return;
      none.hidden=projects.length>0;
      for(const project of projects){
        const item=document.createElement('li'),button=document.createElement('button');
        const name=document.createElement('span');
        button.type='button';
        button.innerHTML=workspaceIcons.object;
        name.textContent=project.name;
        button.title=[project.name,projectDate(project)].filter(Boolean).join('\n');
        button.append(name);item.append(button);items.append(item);
        bindRecentActions(button,project);
        button.onclick=()=>choose(project.id);
      }
      if(!active&&projects.length){
        resume.hidden=false;
        resume.querySelector('span').textContent='继续最近工程';
        resume.title=projects[0].name;
        resume.onclick=()=>choose(projects[0].id);
      }
    }catch(failure){
      if(token===request)error.textContent=[problem,failure.message].filter(Boolean).join('。');
    }
  }

  // Reuse the same card on the empty canvas and above an open project.
  function show(startup=false){
    if(!canOpen())return;
    if(current()){
      dialog.append(card);
      dialog.showModal();
    }
    void refresh('',startup);
  }
  window.addEventListener('arachne-recents-changed',()=>{
    if(dialog.open||!screen.hidden)void refresh('',startupView);
  });
  byId('open-welcome').onclick=()=>show();
  dialog.addEventListener('close',()=>{
    if(!dialog.open){request++;screen.append(card);}
  });
  dialog.addEventListener('click',event=>{if(event.target===dialog)dismiss();});
  return {refresh,show,dismiss};
}

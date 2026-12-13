import {roles} from './model.js';

// Keep scroll positions in the tab, never put student data or form contents in the URL.
const positions=new Map();
let sequence=0;
let entry=0;
let visit;

function savePosition(){
  positions.set(entry,{top:scrollY,query:document.querySelector('main .search')?.value});
}

export function go(href,replace=false){
  savePosition();
  if(!replace && href!==location.pathname+location.search){
    entry=++sequence;
    history.pushState({entry,from:location.pathname},'',href);
  } else {
    history.replaceState({entry,from:history.state?.from},'',href);
  }
  visit({top:0});
}

export function router(onVisit){
  visit=onVisit;
  history.scrollRestoration='manual';
  entry=sequence=history.state?.entry||0;
  history.replaceState({entry,from:history.state?.from},'');
  document.addEventListener('click',event=>{
    const a=event.target.closest('a[href]');
    if(!a||event.defaultPrevented||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||
        a.target||a.hasAttribute('download')||a.origin!==location.origin||a.hash)return;
    const root=a.pathname.split('/')[1];
    if(root!=='campus'&&!Object.hasOwn(roles,root))return;
    event.preventDefault();
    if(a.classList.contains('up') && history.state?.from===a.pathname)history.back();
    else go(a.pathname+a.search);
  });
  window.addEventListener('popstate',event=>{
    savePosition();
    entry=event.state?.entry??++sequence;
    visit(positions.get(entry)||{top:0});
  });
  window.addEventListener('pagehide',savePosition);
  window.addEventListener('pageshow',event=>{
    if(event.persisted)visit(positions.get(entry)||{top:0},true);
  });
  visit(null);
}

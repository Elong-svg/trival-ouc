import {roles,menu,symbols,role,page,id,sub,db,course,records,teacher,student,ops,api,key,path,readRoute,forChild} from './model.js';
import {link,btn,icon,esc,panel,empty,trail,actions} from './ui.js';
import {teaching,courses,detail,editor,analytics,locations} from './teacher.js';
import {learning,family,members,help,work,materials} from './family.js';
import {operations,store,orders,logs} from './operations.js';
import {login,brand,accountList,portals,campus} from './entry.js';
import {go,router} from './history.js';

const app=document.querySelector('#app');
const pending=app.innerHTML;
const modal=document.querySelector('dialog');
const notice=document.querySelector('#notice');
let timer;
const loginOptions=api('accounts').catch(()=>null);
let users;
let testLogins={};
let lastHTML='';
let lastNavigation='';
const drafts=new Map();
const draftKey=()=> 'yx.work.'+db.me.id+'.'+id;

function notify(message) {
  notice.textContent=message;
  clearTimeout(timer);
  timer=setTimeout(()=>notice.textContent='',2600);
}
function dialog(label,html) {
  modal.innerHTML=`<div class="heading"><h2 id="dialog-title">${esc(label)}</h2>${btn('dismiss',icon('close')+'<span>关闭</span>','plain')}</div>${html}`;
  if(!modal.open) modal.showModal();
}

function view(){
  const c=course(id);
  if(!Object.hasOwn(menu,page)&&!(page==='new'&&teacher)) return empty('当前端没有此页面');
  if(['courses','stats','locations'].includes(page)&&id&&!c) return empty('找不到可访问的课程');
  switch(page) {
    case 'home': return teacher?teaching():ops?operations():student?learning():family();
    case 'courses': return c?detail(c):courses();
    case 'new': return editor();
    case 'work': return work(c);
    case 'help': return help();
    case 'locations': return locations(c);
    case 'family': return members();
    case 'materials': return materials();
    case 'stats': return analytics(c);
    case 'shop': return store();
    case 'orders': return orders();
    case 'logs': return logs();
  }
}

function navigation(){
  const nav=Object.entries(menu).map(([k,v])=>{
    const current=k===page||(k==='courses'&&page==='new');
    const count=k==='help'?forChild(db.incidents).filter(a=>a.state!=='resolved').length:
      k==='courses'&&ops?db.courses.filter(c=>c.stage==='review').length:
      k==='work'&&teacher?db.entries.filter(e=>e.work&&!e.feedback).length:0;
    return `<a href="/${role}/${k}" ${current?'aria-current="page"':''}>${icon(symbols[k])}<span>${v}</span>${count?`<b>${count}</b>`:''}</a>`;
  });
  return nav;
}

function render(position){
  const me=db.me;
  const heading=Object.hasOwn(menu,page)?menu[page]:page==='new'?'新建课程':'页面不存在';
  const back=id||path[2]==='new'||page==='new';
  const parent=page==='new'?'courses':sub==='edit'||sub==='return'?'courses/'+id:
    page==='stats'&&sub==='report'?'stats/'+id:page;
  document.title=heading+' · '+roles[role]+' · YExplorer';
  const nav=navigation();
  const makeShell=app.dataset.account!==me.id||!app.querySelector('.workspace');
  app.dataset.role=role;
  app.dataset.page=page;
  app.dataset.account=me.id;
  if(makeShell)app.innerHTML=`<aside>${brand()}
    <nav aria-label="功能导航"></nav>
    <div class="side-bottom">${link('/',icon('book')+'小探问答','plain')}
      ${link('/campus',icon('compass')+'研学工作台','plain')}
      ${btn('account',icon('swap')+'切换工作台','plain')}</div>
    <div class="profile"><i>${esc(me.name[0])}</i><div class="grow"><strong>${esc(me.name)}</strong><small>${esc(ops?me.org:me.class_name)}</small></div></div>
  </aside>
  <div class="workspace"><header>
    <div class="breadcrumb"></div>
    <div class="tools">${btn('refresh',icon('refresh')+'刷新','plain')+
      btn('account',esc(me.name)+icon('swap'),'soft')}</div>
  </header><main tabindex="-1" id="workspace-content"></main></div>
  <nav class="mobile" aria-label="底部导航"></nav>`;
  const crumb=app.querySelector('.breadcrumb');
  crumb.innerHTML=back?link(parent,icon('left')+'返回'+(menu[parent]||heading),'link up'):`<span>${roles[role]}</span> / ${esc(heading)}`;
  const navigationHTML=nav.join('');
  if(makeShell || navigationHTML!==lastNavigation){
    lastNavigation=navigationHTML;
    app.querySelector('aside nav').innerHTML=navigationHTML;
    app.querySelector('.mobile').innerHTML=nav.slice(0,4).join('')+
      btn('more',icon('menu')+'更多',Object.keys(menu).indexOf(page)>=4?'active':'');
  }
  const main=app.querySelector('main');
  const search=position?position.query:main.querySelector('.search')?.value;
  const html=view();
  if(!position && !makeShell && html===lastHTML)return;
  lastHTML=html;
  main.innerHTML=html;
  restoreDraft(main);
  if(search&&main.querySelector('.search')){
    main.querySelector('.search').value=search;
    filterRows(search);
  }
  if(position)main.focus({preventScroll:true});
  if(position && !makeShell && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    main.animate([{opacity:.75,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:150,easing:'ease-out'});
}

function filterRows(value){
  const term=value.trim().toLowerCase();
  const list=app.querySelector('.searchable');
  const rows=[...list.querySelectorAll('.row')];
  for(const row of rows)row.hidden=!row.textContent.toLowerCase().includes(term);
  list.querySelector('.no-matches')?.remove();
  if(rows.length&&rows.every(row=>row.hidden))
    list.insertAdjacentHTML('beforeend','<p class="empty no-matches" role="status">没有匹配的记录</p>');
}

function rememberDraft(form){
  const cmd=form.dataset.command;
  if(!db.me||cmd==='bind'||cmd==='login')return;
  if(form.dataset.staleDraft){
    delete form.dataset.staleDraft;
    form.querySelector('[role=alert]').textContent='';
    form.querySelector('[type=submit]').disabled=false;
  }
  const data=Object.fromEntries(new FormData(form));
  if(cmd.startsWith('work:'))sessionStorage.setItem(draftKey(),data.work);
  else drafts.set(cmd,data);
}

function restoreDraft(main){
  const form=main.querySelector('form');
  if(!form)return;
  const cmd=form.dataset.command;
  if(cmd.startsWith('work:')){
    const work=form.elements.work;
    work.value=sessionStorage.getItem(draftKey())??work.value;
    return;
  }
  const data=drafts.get(cmd);
  if(!data)return;
  const revision=form.elements.expected_work||form.elements.previous_stock;
  if(revision && revision.value!==data[revision.name]){
    form.dataset.staleDraft='true';
    form.querySelector('[role=alert]').textContent=revision.name==='expected_work'?
      '学生更新了手记，请核对新版后修改点评再提交。':'库存已更新，请核对当前可用库存后重新输入。';
    form.querySelector('[type=submit]').disabled=true;
  }
  for(const [k,value] of Object.entries(data)){
    if(form.elements[k] && form.elements[k]!==revision)form.elements[k].value=value;
  }
  if(data.route)main.querySelector('#preview').innerHTML=trail({route:data.route});
}

let reader;
let updated=0;
let generation=0;
let activeToken;
let writing=false;
const changes=typeof BroadcastChannel==='function'?new BroadcastChannel('yx.updated'):null;

function clearAccount(){
  for(const k of Object.keys(db))delete db[k];
  delete app.dataset.account;
  delete app.dataset.role;
  delete app.dataset.page;
  lastHTML='';
  lastNavigation='';
  activeToken=null;
  drafts.clear();
  updated=0;
}

function showLogin(manual=false){
  clearAccount();
  modal.close();
  app.innerHTML=login(users,testLogins[role],manual);
}

function acceptState(next,position){
  if(next.me.role!==role){
    sessionStorage.removeItem(key);
    showLogin();
    return;
  }
  updated=Date.now();
  activeToken=sessionStorage.getItem(key);
  Object.assign(db,next);
  render(position);
}

function failure(err,form){
  if(!sessionStorage.getItem(key)&&db.me)showLogin();
  if(!db.me&&!app.querySelector('.access')){
    app.innerHTML=`<main class="connection">${brand()}${panel('暂时无法连接课堂',empty(err.message)+
      actions(btn('retry','重新连接'),link('/campus','返回工作台','soft')))}</main>`;
    return;
  }
  const alert=form?.querySelector('[role=alert]');
  if(alert)alert.textContent=err.message;
  else notify(err.message);
}

async function refresh(manual=false,position=null){
  if(writing||!role||!sessionStorage.getItem(key))return;
  reader?.abort();
  const source=reader=new AbortController();
  const button=app.querySelector('[data-act=refresh]');
  if(button&&manual)button.setAttribute('aria-busy','true');
  try{
    const next=await api('state',undefined,source.signal);
    if(source.signal.aborted)return;
    if(!manual&&db.me&&(modal.open||app.querySelector('form:focus-within,.search:focus'))){
      updated=0;
      return;
    }
    acceptState(next,position);
    if(manual)notify('数据已更新');
  }catch(error){
    if(source.signal.aborted)return;
    if(!sessionStorage.getItem(key))showLogin();
    failure(error);
  }finally{
    button?.removeAttribute('aria-busy');
  }
}

async function visit(position,restored=false){
  const ticket=++generation;
  const previous=role;
  reader?.abort();
  writing=false;
  modal.close();
  notice.textContent='';
  readRoute();
  if(role!==previous)clearAccount();
  try{
    if(!role){
      app.innerHTML=campus();
    }else if(db.me&&activeToken&&activeToken===sessionStorage.getItem(key)){
      render(position);
      if(restored||Date.now()-updated>15000)refresh();
    }else{
      clearAccount();
      app.innerHTML=pending;
      if(!users){
        const options=await loginOptions||await api('accounts');
        if(ticket!==generation)return;
        users=options.accounts;
        testLogins=options.test_logins||{};
      }
      if(sessionStorage.getItem(key))await refresh(false,position);
      else {
        const sample=users.find(u=>u.role===role);
        if(sample&&!testLogins[role]&&!sessionStorage.getItem('yx.signed-out.'+role))await signIn({id:sample.id});
        else showLogin();
      }
    }
    if(ticket===generation)scrollTo(0,position?.top||0);
  }catch(error){
    if(ticket===generation)failure(error);
  }
}

async function signIn(data){
  const ticket=generation;
  const result=await api('login?state=1',{...data,role});
  if(ticket!==generation)return;
  const switching=!!db.me;
  clearAccount();
  sessionStorage.setItem(key,result.token);
  sessionStorage.removeItem('yx.signed-out.'+role);
  acceptState(result.state,{top:0});
  if(switching)go('/'+role,true);
}

const prompts={close:'结课后停止报名、家长回复、参加登记、打卡和提交手记。教师仍可点评已有作业。确认结课？',
  withdraw:'撤回后课程回到草稿，可以修改再提交。确认撤回审批？',
  unenroll:'确认撤回报名？课程结束前可以重新报名。',
  invite:'将为这位学生生成一次性绑定码。已有绑定码会失效，确认生成？',
  remove:'确认移除该素材？',agree:'已阅读行程和任务，同意孩子参加本次研学？',decline:'确定不同意孩子参加本次研学？',
  cancel:'确定取消订单？',pay:'模拟支付将扣减一件演示库存，不会真实扣款。',collect:'确认这件用品已经领取？'};
function payload(action,a,b) {
  if(action==='listing')return {product:Number(a),listed:b==='true'?true:b==='false'?false:undefined};
  if(['stock','request'].includes(action))return {product:Number(a)};
  if(['pay','cancel','prepare','collect','confirm'].includes(action))return {order:Number(a)};
  if(!a) return {};
  const data={course:Number(a)};
  if(action==='visit')data.spot=b;
  else if(action==='remove')data.material=Number(b);
  else if(['accept','resolve'].includes(action))data.incident=Number(b);
  else if(b)data.student=b;
  return data;
}
async function run(cmd,data={}){
  const ticket=generation;
  const [action,a]=cmd.split(':');
  if(action==='login')return signIn(a?{id:a}:data);
  if(action==='logout'){
    const oldKey=key,oldRole=role,user=db.me.id,token=sessionStorage.getItem(key);
    await api('logout',{});
    if(sessionStorage.getItem(oldKey)!==token)return;
    sessionStorage.removeItem(oldKey);
    sessionStorage.setItem('yx.signed-out.'+oldRole,'1');
    for(const k of Object.keys(sessionStorage))if(k.startsWith('yx.work.'+user+'.'))sessionStorage.removeItem(k);
    if(oldRole===role){
      showLogin();
      go('/'+role,true);
    }
    return;
  }
  const request={...data,...payload(...cmd.split(':'))};
  if(action==='review')request.expected_work=JSON.parse(request.expected_work);
  const result=await api('actions/'+action+'?state=1',request);
  changes?.postMessage('changed');
  if(ticket!==generation){
    updated=0;
    if(db.me)refresh();
    return;
  }
  const revision=action==='work'?sessionStorage.getItem(draftKey()):null;
  const edited=revision!==null&&revision!==data.work;
  if(action==='work'&&!edited)sessionStorage.removeItem(draftKey());
  const draft=drafts.get(cmd);
  if(draft&&Object.keys(draft).every(k=>draft[k]===data[k]))drafts.delete(cmd);
  const field=edited&&document.activeElement?.name==='work'?document.activeElement:null;
  const next={create:'courses/'+result.id,edit:'courses/'+a,return:'courses/'+a,material:'materials/'+result.id,
    remove:'materials',help:'help/'+result.id,product:'shop/'+result.id,request:'orders/'+result.id,bind:'home'};
  if(next[action]){
    Object.assign(db,result.state);
    updated=Date.now();
    go('/'+role+'/'+next[action],true);
  }else acceptState(result.state);
  if(field){
    const work=app.querySelector('[name=work]');
    work?.focus({preventScroll:true});
    work?.setSelectionRange(field.selectionStart,field.selectionEnd);
  }
  notify(edited?'上一版已提交，新修改已留在草稿中':result.message);
  return result;
}

async function execute(cmd,data,control){
  if(writing)return;
  const ticket=generation;
  reader?.abort();
  writing=true;
  control.disabled=true;
  control.setAttribute('aria-busy','true');
  const form=control.closest('form');
  const alert=form?.querySelector('[role=alert]');
  if(alert)alert.textContent='';
  let result;
  try {
    result=await run(cmd,data);
  } catch(err) {
    if(ticket===generation) {
      if(err.status===409)updated=0;
      failure(err,form);
    }
  } finally {
    if(ticket===generation){
      writing=false;
      modal.close();
    }
    control.disabled=false;
    control.removeAttribute('aria-busy');
  }
  if(result?.invite&&ticket===generation)dialog('家庭绑定码',
    `<label>一次性邀请码<input readonly value="${esc(result.invite)}"></label>`+
    `<p>请私下发给学生家长。家长在「家庭成员」使用此码即可绑定。</p>`);
}
document.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.dataset.staleDraft)return;
  execute(e.target.dataset.command,Object.fromEntries(new FormData(e.target)),e.submitter||e.target);
});
modal.addEventListener('close',()=>{if(!modal.open)modal.replaceChildren();});
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-act]');
  if(!button)return;
  const cmd=button.dataset.act;
  const [action]=cmd.split(':');
  if(action==='retry')return visit(null);
  if(action==='manual-login'||action==='test-login'){
    if(!writing)showLogin(action==='manual-login');
    return;
  }
  if(action==='reveal'){
    const input=app.querySelector('[name=password]');
    const reveal=input.type==='password';
    input.type=reveal?'text':'password';
    button.innerHTML=icon(reveal?'eyeOff':'eye');
    button.setAttribute('aria-label',reveal?'隐藏密码':'显示密码');
    button.setAttribute('aria-pressed',String(reveal));
    return;
  }
  if(action==='print')return window.print();
  if(action==='dismiss')return modal.close();
  if(action==='refresh')return refresh(true);
  if(action==='more')return dialog('全部功能',`<nav>${navigation().join('')}</nav>`+portals()+actions(link('/campus','研学工作台'),link('/','小探问答')));
  if(action==='account')return dialog('切换工作台',portals()+
    (users?.length?`<p>本机演示 · ${roles[role]}身份</p>${accountList(users)}`:'')+actions(btn('logout','退出当前账号','plain')));
  if(action==='yes')return execute(cmd.slice(4),button.dataset.roster?
    {expected_roster:JSON.parse(button.dataset.roster)}:{},button);
  if(prompts[action]){
    const c=action==='close'?course(id):null;
    const group=c?records(c):[];
    const pending=group.filter(e=>e.status==='pending').length;
    const approved=group.filter(e=>e.status==='approved').length;
    const summary=c?`<p>${esc(c.title)} · ${esc(c.date)}</p><p>${pending} 人待家长回复，${approved} 人已同意但尚未登记。</p>`:'';
    dialog(button.textContent,summary+`<p>${esc(prompts[action])}</p>`+
      actions(btn('dismiss','返回','plain'),btn('yes:'+cmd,'确认'+(action==='pay'?'模拟支付':''))));
    if(c)modal.querySelector('[data-act^="yes:"]').dataset.roster=JSON.stringify(Object.fromEntries(group.map(e=>[e.student,e.status])));
    return;
  }
  execute(cmd,{},button);
});
document.addEventListener('change',e=>{
  if(e.target.name==='route')app.querySelector('#preview').innerHTML=trail({route:e.target.value});
  if(e.target.name==='child'){sessionStorage.setItem('yx.child.'+db.me.id,e.target.value); render();}
});
document.addEventListener('input',e=>{
  if(e.target.form)rememberDraft(e.target.form);
  if(e.target.matches('.search'))filterRows(e.target.value);
});
function syncVisible(){
  updated=0;
  if(!document.hidden&&db.me&&!modal.open&&!app.querySelector('form:focus-within,.search:focus'))refresh();
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncVisible();});
changes?.addEventListener('message',syncVisible);
const refreshInterval=10000;
setInterval(()=>{if(Date.now()-updated>=refreshInterval)syncVisible();},refreshInterval);
// Hiding the keyboard must not move the submit button during a touch.
window.visualViewport?.addEventListener('resize',()=>{
  app.classList.toggle('keyboard-open',innerHeight-window.visualViewport.height>140);
});
router(visit);

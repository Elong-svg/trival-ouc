import {db,course,records,current,name,teacher,ops,student,mine,child,enrolled,awaitingConsent,
  bySchedule,canAskForHelp,canEditMaterials,today,sub,id,stages,role,statuses} from './model.js';
import {ROUTES,actions,btn,bubble,columns,consentStatus,courseRow,cover,empty,esc,field,form,icon,link,list,
  materialRow,memo,more,note,panel,progress,row,route,select,spotName,stamp,state,stats,tag,title,trail,when,workRow,childPicker} from './ui.js';

export function teaching() {
  const c=current();
  const day=today();
  const tasks=db.entries.filter(e=>e.work&&!e.feedback);
  const alerts=db.incidents.filter(a=>a.state!=='resolved');
  const waiting=db.entries.filter(awaitingConsent);
  const todo=[
    ...alerts.map(a=>row(name(a.student)+'的求助',stamp(a.created),state(a.state),bubble('alert','red'),'help/'+a.id)),
    ...tasks.map(e=>row('点评'+name(e.student)+'的手记',course(e.course).title,'',bubble('edit','amber'),'work/'+e.course+'/'+e.student)),
    ...db.courses.filter(c=>['draft','returned'].includes(c.stage)).map(courseRow)
  ];
  const extra=todo.length>3?`<details class="more-tasks"><summary>${icon('right')}还有 ${todo.length-3} 项待办</summary>${todo.slice(3).join('')}</details>`:'';
  return title('教学概览',link('new',icon('plus')+'新建课程','primary'))+
    columns(c?cover(c,link('courses/'+c.id,'查看课程'+icon('right'),'white'),
      (c.date===day?'今日课程':c.date>day?'下一场研学':'尚未结课')+' · '+db.me.class_name):
      panel('已发布课程',empty('暂无已发布课程'),more('courses','课程编排')),
      panel('教学待办',todo.slice(0,3).join('')+extra||empty('今天的待办已完成'),tag(todo.length+' 项')))+
    stats([['研学课程',db.courses.length,'courses','calendar'],['家长待确认',waiting.length,'stats?consent=pending','shield','amber'],
      ['待点评',tasks.length,'work','edit','mint'],['求助待处理',alerts.length,'help','alert','red']])+
    columns(panel('近期课程',list(bySchedule(db.courses.filter(c=>c.stage!=='closed')).slice(0,4),courseRow),more('courses')),
      c?progress(c):'');
}

export function editor(c) {
  return title(c?'编辑课程':'新建课程')+columns(panel('课程安排',form(c?'edit:'+c.id:'create',
    field('课程名称','title',c?.title)+
    select('研学路线','route',ROUTES.map(r=>[r.id,r.name+' · '+r.estimatedTime+' 分钟']),c?.route||'science')+
    `<div class="pair">${field('研学日期','date',c?.date||today(),'date')}${field('集合时间','time',c?.start_time||'09:00','time')}</div>`+
    memo('研学任务','task',c?.task),c?'保存修改':'保存为草稿')),
    `<div id="preview">${trail(c||{route:'science'})}</div>`+
    panel('带队信息',row(db.me.name,db.me.class_name)+note('集合点为鱼山校区南门。保存后可继续添加素材，提交给高校审批。')));
}

export function courses() {
  const query=new URLSearchParams(location.search);
  const status=query.get('stage');
  const pending=role==='parent'&&query.get('consent')==='pending';
  const filtered=bySchedule(db.courses.filter(c=>pending?c.stage==='open'&&mine(c)?.status==='pending':!status||c.stage===status));
  const opts=Object.entries(stages).filter(([key])=>teacher||ops||['open','closed'].includes(key));
  return title(teacher?'课程编排':ops?'课程审批':student?'研学课程':'知情授权',teacher?link('new','新建课程','primary'):childPicker())+
    `<div class="segments">${role==='parent'?link('courses?consent=pending','待确认',pending?'selected':''):''}${[['','全部'],...opts]
      .map(([key,label])=>link('courses'+(key?'?stage='+key:''),label,!pending&&(status||'')===key?'selected':'')).join('')}</div>`+
    panel('课程列表',`<input class="search" type="search" placeholder="搜索课程名称" aria-label="搜索课程">`+
      `<div class="searchable">${list(filtered,courseRow,'当前分类暂无课程')}</div>`,tag(filtered.length+' 门'));
}

function roster(c, filter) {
  const es=records(c);
  const checks={all:()=>true,approved:enrolled,pending:e=>e.status==='pending',present:e=>e.status==='present',declined:e=>e.status==='declined'};
  const filtered=es.filter(Object.hasOwn(checks,filter)?checks[filter]:checks.all);
  const links=[['all','已报名'],['approved','家长同意'],['pending',c.stage==='closed'?'未确认':'待确认'],['present','已参加'],['declined','不同意']];
  return panel('报名与参加',`<div class="segments roster-tabs">${links.map(([key,label])=>
    link('stats/'+c.id+'/'+key,label+' <b>'+es.filter(checks[key]).length+'</b>',(filter||'all')===key?'selected':'')).join('')}</div>`+
    list(filtered,e=>{
      const registered=e.status==='present';
      const op=teacher&&c.stage==='open'&&!registered?
        btn('attend:'+c.id+':'+e.student,'登记参加','soft',e.status!=='approved'):'';
      const invite=teacher&&awaitingConsent(e)&&db.students.some(s=>s.id===e.student&&!s.guardian_bound)?
        btn('invite:'+c.id+':'+e.student,'生成绑定码','soft'):'';
      const closedPending=c.stage==='closed'&&e.status==='pending';
      return row(name(e.student),registered?stamp(e.attended_at)+' 登记':
        e.decision_at?stamp(e.decision_at)+' 回复':closedPending?'结课前未收到回复':'等待家长回复',
        (closedPending?tag('未确认','gray'):state(e.status))+op+invite,'',teacher&&registered?'work/'+c.id+'/'+e.student:'');
    },'暂无符合条件的报名记录'),tag(filtered.length+' 人'));
}

export function detail(c) {
  if (sub==='edit' && teacher && ['draft','returned'].includes(c.stage)) return editor(c);
  const pending=c.stage==='review';
  const open=c.stage==='open';
  const e=mine(c);
  let control='';
  if (teacher && ['draft','returned'].includes(c.stage))
    control=actions(link('courses/'+c.id+'/edit','编辑计划','soft'),btn('submit:'+c.id,'提交审批'));
  if (teacher && pending) control=actions(btn('withdraw:'+c.id,'撤回审批','plain'));
  if (teacher && open)
    control=actions(link('locations/'+c.id,'位置看板','soft'),btn('close:'+c.id,'结束课程','plain'));
  if (ops && pending)
    control=actions(btn('approve:'+c.id,'审批通过并发布'),link('courses/'+c.id+'/return','退回修改','soft'));
  if (ops && pending && sub==='return')
    control=form('return:'+c.id,memo('退回意见','reason','',300),'确认退回');
  if (student && open && !e) control=actions(btn('enroll:'+c.id,'提交报名'));
  if (student && open && e?.status==='pending') control=actions(btn('unenroll:'+c.id,'撤回报名','plain'));
  if (role==='parent' && open && e?.status==='pending')
    control=actions(btn('agree:'+c.id+':'+e.student,'同意参加'),btn('decline:'+c.id+':'+e.student,'不同意','plain'));
  if (e?.status==='present' && !teacher && !ops)
    control=actions(student&&open?link('/?view=tour&course='+c.id,'开启课程导游','primary'):'',
      link('work/'+c.id+'/'+e.student,'查看研学手记','soft'));
  const materials=db.materials.filter(m=>m.course===c.id);
  const family=(student||role==='parent')?note((child()?.name||'未绑定')+' · '+
    (e?({pending:open?'等待家长知情确认，教师暂不可登记。':'课程已结束，结课前未收到家长回复。',
      approved:open?'已同意参加，等待教师登记。':'家长已同意，结课前未登记参加。',
      declined:'未获同意，无法登记参加。',present:'已登记参加本课。'})[e.status]:'尚未报名')):'';
  const binding=student&&open&&e?.status==='pending'&&!child()?.guardian_bound?
    note('请向带队教师索取家庭绑定码，家长绑定后即可确认报名。'):
    role==='parent'&&!child()?more('family','先绑定学生') : '';
  return title(c.title,state(c.stage))+childPicker()+columns(
    panel('课程详情', (c.reason?note('退回意见 · '+c.reason):'')+
      row(when(c),'鱼山校区南门集合 · '+c.mentor,bubble('calendar'))+
      `<div class="reading"><h3>研学任务</h3><p>${esc(c.task)}</p></div>`+family+binding+control,
      link('courses','课程列表'))+
    ((teacher||ops)&&['open','closed'].includes(c.stage)?roster(c):'')+
    panel('课程素材',list(materials,materialRow,'暂无课程素材'),teacher&&canEditMaterials(c)?link('materials/'+c.id+'/new','添加素材'):''),
    trail(c)+(teacher||ops?progress(c):'')+(student&&canAskForHelp(c)?panel('课堂支持',more('help/'+c.id+'/new','发起求助演练')):''));
}

export function analytics(c) {
  if(!c){
    const pending=new URLSearchParams(location.search).get('consent')==='pending';
    const choices=db.courses.filter(x=>pending?records(x).some(awaitingConsent):['open','closed'].includes(x.stage));
    return title(teacher?'学情统计':'运营统计')+
      `<div class="segments">${link('stats','全部',pending?'':'selected')}${link('stats?consent=pending','待家长确认',pending?'selected':'')}</div>`+
      (pending?'':panel('报名与学习概况',learningRates(db.entries),tag(db.entries.length+' 人次报名')))+
      panel(pending?'待家长确认的课程':'按课程查看',list(bySchedule(choices),x=>{
        const es=records(x);
        return row(x.title,es.length+' 人报名 · '+es.filter(enrolled).length+' 人同意 · '+es.filter(e=>e.status==='present').length+' 人参加',
          consentStatus(x,es),bubble('chart'),
          'stats/'+x.id+(pending?'/pending':''));
      },pending?'暂无课程等待家长确认':'暂无已发布或结课课程'));
  }
  if(!['open','closed'].includes(c.stage))return title(c.title,state(c.stage))+
    note('课程发布后可查看报名、参加和手记统计。')+more('stats','返回按课程统计');
  const es=records(c);
  if (sub==='report') return report(c,es);
  return title(c.title,link('stats/'+id+'/report','生成课程报告','primary'))+columns(roster(c,sub)+panel('学习记录',list(es.filter(e=>e.status==='present'),
    e=>teacher?workRow(e):row(name(e.student),e.feedback?'已点评':e.work?'待点评':'未提交'))),
    progress(c)+panel('课程信息',courseRow(c)));
}

function learningRates(es,unit='人次') {
  const present=es.filter(e=>e.status==='present');
  const pending=es.filter(e=>e.status==='pending');
  const day=today();
  const future=es.filter(e=>e.status==='approved'&&course(e.course).stage==='open'&&course(e.course).date>day).length;
  const works=present.filter(e=>e.work);
  const rates=[
    ['家长回复',es.length-pending.length,es.length],
    ['同意后参加',present.length,es.filter(enrolled).length-future],
    ['参加后提交',works.length,present.length],
    ['作业点评',works.filter(e=>e.feedback).length,works.length]
  ];
  return `<div class="rates">${rates.map(([label,n,total])=>
    `<div><small>${label}</small><b>${total?Math.round(n/total*100)+'%':'—'}</b>
      <progress aria-label="${label}" max="${total||1}" value="${n}"></progress>
      <small>${n} / ${total} ${unit}</small></div>`).join('')}</div>`+
    (future?`<small class="rate-caption">${future} ${unit}已获同意，课程日期未到，暂不计入参加率。</small>`:'');
}

function report(c,es) {
  const pending=es.filter(e=>e.status==='pending');
  const rows=db.students.map(s=>{
    const e=es.find(x=>x.student===s.id);
    const consent=!e?'未报名':enrolled(e)?'已同意':e.status==='pending'&&c.stage==='closed'?'未收到回复':statuses[e.status];
    return `<tr><th>${esc(s.name)}</th><td>${consent}</td><td>${e?.attended_at?stamp(e.attended_at):'—'}</td>
      <td>${e?.feedback?'已点评':e?.work?'待点评':e?.attended_at?'未提交':'—'}</td></tr>`;
  });
  return title('课程报告',btn('print','打印 / 保存 PDF'))+
    panel(c.title,`<p>${esc(db.me.org)} · ${esc(db.me.class_name)} · ${esc(c.mentor)}</p>
      <small>${when(c)} · ${route(c).name}</small>`+note(c.task)+
      learningRates(es,'人')+
      `<table><thead><tr><th>学生</th><th>家长意见</th><th>参加登记</th><th>手记</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table>`+
      note((c.stage==='closed'?'结课前未收到家长回复':'家长待确认')+' · '+(pending.map(e=>name(e.student)).join('、')||'无'))+
      more('stats/'+id,'返回统计明细'),state(c.stage));
}

export function locations(c) {
  if(!c) return title('位置看板')+panel('选择研学课程',list(bySchedule(db.courses.filter(c=>c.stage==='open')),
    c=>row(c.title,when(c),tag(records(c).filter(e=>e.status==='present').length+' 人参加'),bubble('pin'),'locations/'+c.id)));
  if(!['open','closed'].includes(c.stage))return title('位置看板',more('locations','切换课程'))+
    note('课程发布并完成参加登记后，即可查看学生主动上报的景点。');
  const group=records(c).filter(e=>e.status==='present');
  const latest=group.map(e=>({name:name(e.student),last:db.visits.find(v=>v.course===c.id&&v.student===e.student)}));
  return title('位置看板',more('locations','切换课程'))+note('仅展示学生最近一次主动上报的景点和时间，不采集实时 GPS。')+
    columns(panel(c.title,route(c).spotIds.map((s,i)=>{
      const visitors=latest.filter(x=>x.last?.spot===s);
      return row(spotName(s),visitors.map(x=>x.name).join('、')||'暂无学生',tag(visitors.length+' 人'),bubble('pin'));
    }).join('')), panel('最近打卡',list(latest,x=>row(x.name,x.last?stamp(x.last.visited_at)+' · '+spotName(x.last.spot):'未打卡'))));
}

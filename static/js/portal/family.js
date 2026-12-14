import {db,teacher,student,current,course,mine,child,name,sub,id,forChild,bySchedule,awaitingConsent,canAskForHelp,canEditMaterials} from './model.js';
import {SPOTS} from '../tour-data.js';
import {actions,btn,bubble,childPicker,columns,courseRow,cover,empty,esc,form,field,icon,link,list,memo,more,note,panel,row,spotName,stamp,state,stats,tag,title,workRow,materialRow} from './ui.js';

export function learning() {
  const c=current();
  const es=db.entries.filter(e=>e.status==='present').sort((a,b)=>new Date(b.attended_at)-new Date(a.attended_at));
  const pending=es.filter(e=>!e.work && course(e.course).stage==='open');
  return title('我的研学',link('help','求助演练','soft'))+
    columns(c?cover(c,link('courses/'+c.id,'进入课程'+icon('right'),'white'),db.me.name+' · '+db.me.class_name):empty('等待教师发布课程'),
    `<div class="explore">
      ${link('/','<div><h2>问问小探</h2><p>图片、文档和语音提问</p></div><img src="/images/campus/assistant.webp" alt="">','ask')}
      ${link('/?view=tour',icon('book')+'校园导游','exp-tour')}
      ${link('/map.html',icon('pin')+'校园地图','exp-map')}</div>`)+
    stats([['研学课程',db.courses.length,'courses','calendar'],['打卡景点',db.visits.length,'work','pin','mint'],
      ['待交手记',pending.length,'work','edit','amber'],['购买意向',db.orders.length,'orders','bag','purple']])+
    columns(panel('研学手记',list(es,workRow,'参加后即可记录观察结果'),more('work')),
      panel('课堂素材',list([...db.materials].sort((a,b)=>(b.course===c?.id)-(a.course===c?.id)).slice(0,3),materialRow),more('materials')));
}

export function family() {
  const kid=child();
  if (!kid) return members();
  const pending=bySchedule(db.courses.filter(c=>c.stage==='open'&&mine(c)?.status==='pending'));
  const otherPending=db.students.filter(s=>s.id!==kid.id).map(s=>({
    name:s.name,count:db.entries.filter(e=>e.student===s.id&&awaitingConsent(e)).length
  })).filter(s=>s.count);
  const otherConsent=otherPending.length?note('其他孩子待授权 · '+
    otherPending.map(s=>s.name+' '+s.count+' 门').join('、')+'。在「当前孩子」切换查看。'):'';
  const orders=db.orders.filter(o=>o.student===kid.id&&['requested','confirmed'].includes(o.state));
  const entries=db.entries.filter(e=>e.student===kid.id && e.status==='present').sort((a,b)=>new Date(b.attended_at)-new Date(a.attended_at));
  const c=pending[0]||current();
  return title('家庭概览',link('family','家庭成员','soft'))+childPicker()+
    columns(c?cover(c,link('courses/'+c.id,pending.length?'查看并确认':'查看行程','white'),
      kid.name+' · '+(pending.length?'待授权课程':'研学课程')):empty('暂无课程'),
      panel('家庭待办',row('知情授权',pending.length+' 门课程待确认','',bubble('shield','amber'),'courses?consent=pending')+
      row('购买确认',orders.length+' 项待办理','',bubble('bag'),'orders?show=family')+
      row('求助记录','查看老师的处理反馈','',bubble('alert','red'),'help')+otherConsent))+
    stats([['参加课程',entries.length,'courses','calendar'],['已交手记',entries.filter(e=>e.work).length,'work','edit'],
      ['教师点评',entries.filter(e=>e.feedback).length,'work','book','mint'],['家庭订单',forChild(db.orders).length,'orders','box','purple']])+
    columns(panel('成长档案',list(entries,workRow,'还没有参加记录'),more('work')),
      panel('近期课程',list(bySchedule(db.courses).slice(0,3),courseRow),more('courses')));
}

export function members() {
  return title('家庭成员')+columns(panel('已绑定学生',list(db.students,s=>row(s.name,db.me.class_name,tag('已绑定','mint'),bubble('user')),'尚未绑定学生')),
    panel('绑定学生',note('请使用带队教师发放的一次性邀请码。')+
      form('bind',field('绑定邀请码','code'),'确认绑定')));
}

export function work(c) {
  const es=db.entries.filter(e=>e.status==='present' && (teacher||e.student===child()?.id));
  const e=es.find(x=>x.course===id && x.student===sub);
  if(!e) {
    const pending=es.filter(e=>teacher?e.work&&!e.feedback:student?!e.work&&course(e.course).stage==='open':!e.work);
    return title(teacher?'作业点评':student?'任务手记':'成长档案')+childPicker()+
      columns(panel(teacher?'待点评':student?'待完成':'未提交',list(pending,workRow,'暂无记录')),
        panel(teacher||student?'其他记录':'已提交',list(es.filter(e=>!pending.includes(e)),workRow)));
  }
  const canWrite=student && c.stage==='open'&&!e.feedback;
  const marks=db.visits.filter(v=>v.course===c.id&&v.student===e.student);
  const tasks=db.milestones.filter(v=>v.course===c.id&&v.student===e.student);
  return title(name(e.student)+'的研学手记',more('work','全部手记'))+columns(
    panel(c.title, note(c.task)+(canWrite?form('work:'+c.id,memo('我的观察记录','work',e.work,3000),e.work?'更新手记':'提交给老师'):
      `<div class="reading"><p>${esc(e.work||(c.stage==='closed'?'结课前未提交手记':'尚未提交手记'))}</p></div>`))+
    panel('教师点评',teacher&&e.work&&!e.feedback?form('review:'+id+':'+sub,memo('点评与建议','feedback')+
      `<input type="hidden" name="expected_work" value="${esc(JSON.stringify(e.work))}">`,'发送点评'):
      `<p>${esc(e.feedback||(e.work?'等待教师点评':'提交后可查看点评'))}</p>`),
    panel('研学档案',courseRow(c)+row('参加登记',stamp(e.attended_at))+row('打卡进度',marks.length+' 个景点')+
      marks.map(v=>row(spotName(v.spot),stamp(v.visited_at),'',bubble('pin','mint'))).join('')+
      (student?actions(link('/?assignment='+c.id,'带着任务问小探','soft')):''))+
    panel('导游任务',list(tasks,t=>row(spotName(t.spot),SPOTS[t.spot].tasks[t.task_no].text,tag('已完成','mint')),
      '还没有从导游报告同步任务'),tag(tasks.length+' 项')));
}

export function help() {
  const incidents=forChild(db.incidents);
  const a=incidents.find(x=>x.id===id);
  const c=course(id);
  const warning=note('此处仅用于课堂求助演练，消息送达带队教师工作台。实际遇到紧急情况，请直接联系现场老师、工作人员或当地应急服务。');
  const options=student?bySchedule(db.courses.filter(canAskForHelp)):[];
  if(student && sub==='new') {
    if(!c||!canAskForHelp(c)) return title('发起求助演练')+
      panel('当前课程暂不可发起演练',warning+note('课程开放且经带队教师登记参加后，可以发送演练消息。')+more('help','返回求助记录'));
    const active=incidents.find(x=>x.course===c.id&&x.state!=='resolved');
    return title('发起求助演练')+panel(c.title,warning+(active?
      more('help/'+active.id,'查看待处理的演练') :
      form('help:'+id,memo('描述所在位置和需要的帮助','note','',400),'发送给带队教师')));
  }
  if(a) return title('求助详情',state(a.state))+columns(panel(name(a.student)+' · '+course(a.course).title,
    row('发起时间',stamp(a.created))+note(a.note)+
    (teacher&&a.state==='new'?actions(btn('accept:'+a.course+':'+id,'接收求助')):'')+
    (teacher&&a.state==='accepted'?form('resolve:'+a.course+':'+id,memo('处理结果','response','',400),'完成处理'):'')+
    (a.response?row('处理反馈',a.response):'')),panel('处理说明',warning+more('help','返回记录')));
  return title(teacher?'应急管理':'求助记录',childPicker())+warning+
    panel('求助记录',list(incidents,a=>row(name(a.student)+' · '+course(a.course).title,stamp(a.created)+' · '+a.note,state(a.state),bubble('alert',a.state==='resolved'?'mint':'red'),'help/'+a.id)))+
    (student?panel('向带队老师求助',list(options,c=>{
      const active=incidents.find(x=>x.course===c.id&&x.state!=='resolved');
      return row(c.title,active?'查看待处理的演练':'发送演练消息','',bubble('alert'),active?'help/'+active.id:'help/'+c.id+'/new');
    },'完成参加登记后，可在开放课程中发起演练。')):'');
}

export function materials() {
  const m=db.materials.find(x=>x.id===id);
  const active=db.courses.filter(canEditMaterials);
  if(teacher&&sub==='new') {
    const c=course(id);
    if(!c||!canEditMaterials(c))return title('添加素材')+note('审批中或已结课的课程不能修改素材。')+more('materials','返回素材管理');
    return title('添加素材')+panel(c.title,form('material:'+id,field('资料名称','title')+memo('讲义正文','body','',8000),'保存到课程'));
  }
  if(m) return title('课堂素材')+panel(m.title,courseRow(course(m.course))+
    `<div class="reading"><p>${esc(m.body)}</p></div>`+
    actions(m.pdf?link('/pdfs/'+encodeURIComponent(m.pdf),'打开 PDF','primary'):'',
      teacher&&canEditMaterials(course(m.course))?btn('remove:'+m.course+':'+m.id,'移除素材','plain'):''));
  return title(teacher?'素材管理':'课堂素材',link('/resources.html','校园资源库','soft'))+
    columns(panel('课程资料',list(db.materials,materialRow)),
      teacher?panel('选择课程添加素材',list(active,c=>row(c.title,'添加文字讲义','',bubble('plus'),'materials/'+c.id+'/new'))):
      panel('海大资料',row('鱼山校区景点史料','PDF','',bubble('book'),'/pdfs/景点史料.pdf')+row('鱼山校区讲解稿','PDF','',bubble('book'),'/pdfs/景点演讲稿.pdf')));
}

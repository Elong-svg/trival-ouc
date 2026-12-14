import {escapeHtml} from '../utils.js';
import {ROUTES,SPOTS} from '../tour-data.js';
import {icon} from './icons.js';
import {db,role,teacher,ops,student,statuses,records,mine,course,name,child} from './model.js';

export {icon,ROUTES};
export const esc = v=>escapeHtml(String(v ?? ''));
export const url = to=>to.startsWith('/')?to:'/'+role+'/'+to;
export const link = (to,text,style='link')=>`<a href="${esc(url(to))}" class="${style}">${text}</a>`;
export const btn = (action,text,style='primary',disabled=false)=>
  `<button type="button" class="${style}" data-act="${esc(action)}" ${disabled?'disabled':''}>${text}</button>`;
export const stamp = value=>new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
export const money = price=>'¥'+(price/100).toFixed(2);
export const route = c=>ROUTES.find(r=>r.id===c.route);
export const spotName = id=>SPOTS[id].name.replace('中国海洋大学鱼山校区','').replace('(南门)','鱼山校区南门');
export const photo = c=>'campus/'+route(c).id+'.webp';
export const tag = (text,tone='')=>`<span class="tag ${tone}">${esc(text)}</span>`;
export function state(s) {
  return tag(statuses[s], ['open','present','approved','done','resolved'].includes(s)?'mint':
    ['declined','returned','new'].includes(s)?'red':['closed','draft','cancelled'].includes(s)?'gray':'amber');
}
export function consentStatus(c, entries) {
  const count=entries.filter(e=>e.status==='pending').length;
  if(c.stage==='closed')return count?tag(count+' 未确认','gray'):state('closed');
  if(!entries.length)return tag('暂无报名','gray');
  return count?tag(count+' 待确认','amber'):tag('已全部回复','mint');
}
export const empty = text=>`<p class="empty">${esc(text)}</p>`;
export const title = (text,extra='')=>`<div class="title"><h1>${esc(text)}</h1>${extra}</div>`;
export const panel = (text,body,extra='')=>`<section><div class="heading"><h2>${esc(text)}</h2>${extra}</div>${body}</section>`;
export const columns = (a,b)=>`<div class="columns"><div>${a}</div><div>${b}</div></div>`;
export const actions = (...items)=>`<div class="actions">${items.join('')}</div>`;
export const note = text=>`<p class="note">${esc(text)}</p>`;
export const bubble = (symbol,tone='')=>`<i class="bubble ${tone}">${icon(symbol)}</i>`;
export const row = (label,detail,end='',lead='',to='')=>{
  const el=to?'a':'div';
  return `<${el} class="row" ${to?'href="'+esc(url(to))+'"':''}>${lead}<div class="grow"><strong>${esc(label)}</strong>
    ${detail?`<small>${esc(detail)}</small>`:''}</div>${end}${to?icon('right'):''}</${el}>`;
};
export const more = (to,text='查看全部')=>link(to,text+icon('right'));
export const stats = items=>`<div class="stats">${items.map(([label,n,to,symbol,tone])=>
  link(to,`${bubble(symbol,tone)}<div><small>${label}</small><b>${n}</b></div>${icon('right')}`,'stat')).join('')}</div>`;
export const when = c=>c.date+' · '+c.start_time+' · '+route(c).estimatedTime+' 分钟';
export const courseRow = c=>{
  const status=teacher||ops?c.stage:mine(c)?.status||c.stage;
  return row(c.title,when(c),c.stage==='closed'&&status==='pending'?tag('未确认','gray'):state(status),
    `<span class="thumb"><img src="/images/thumbs/${route(c).id}.webp" alt=""></span>`,'courses/'+c.id);
};
export const list = (items,fn,hint='暂无记录')=>items.map(fn).join('') || empty(hint);
export const field = (label,key,value='',type='text',max=60)=>`<label>${label}<input required name="${key}" type="${type}" maxlength="${max}" value="${esc(value)}"></label>`;
export const memo = (label,key,value='',max=1200)=>`<label>${label}<textarea name="${key}" required rows="5" maxlength="${max}">${esc(value)}</textarea></label>`;
export const select = (label,key,options,selected)=>`<label>${label}<select name="${key}">${options.map(([id,text])=>
  `<option value="${esc(id)}" ${id===selected?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
export const form = (action,body,label)=>`<form data-command="${esc(action)}">${body}<p role="alert"></p><button class="primary" type="submit">${label}</button></form>`;

export function cover(c,button,caption) {
  const image = role==='parent' ? 'campus/garden.webp' : photo(c);
  return `<article class="cover ${role==='parent'?'family-cover':c.route}" style="--image:url('/images/${image}')">
    <span>${icon('pin')}${esc(caption||'鱼山校区 · '+route(c).name)}</span><h2>${esc(c.title)}</h2>
    <p>${icon('calendar')}${c.date}　${icon('clock')}${c.start_time} · ${route(c).estimatedTime} 分钟</p>${button}</article>`;
}
export function trail(c) {
  const visits=db.visits.filter(v=>v.course===c.id && v.student===child()?.id);
  return panel('研学路线', `<div class="route-image"><img src="/images/${photo(c)}" alt=""><span>${route(c).spotIds.length} 站 · ${route(c).estimatedTime} 分钟</span></div><ol class="trail">${route(c).spotIds.map((id,i)=>{
    const visited=visits.some(v=>v.spot===id);
    const checkin=student && c.stage==='open' && mine(c)?.status==='present';
    return `<li><b>${i+1}</b><div class="grow"><strong>${spotName(id)}</strong><small>${SPOTS[id].studyHighlights}</small></div>
      ${checkin?(visited?tag('已打卡','mint'):btn('visit:'+c.id+':'+id,'打卡','soft')):''}</li>`;
  }).join('')}</ol>`,tag(route(c).name));
}
export function materialRow(m) {
  return row(m.title,course(m.course).title,'',bubble(m.pdf?'book':'folder'),'materials/'+m.id);
}
export function childPicker() {
  if (role!=='parent' || db.students.length<2) return '';
  return select('当前孩子','child',db.students.map(s=>[s.id,s.name]),child().id);
}
export function progress(c) {
  const es=records(c);
  return panel('课堂进展', [['报名',es.length],['家长同意',es.filter(e=>['approved','present'].includes(e.status)).length],
    ['参加',es.filter(e=>e.status==='present').length],['作业',es.filter(e=>e.work).length],['点评',es.filter(e=>e.feedback).length]]
    .map(([label,n])=>`<div class="meter"><span>${label}</span><progress value="${n}" max="${db.students.length}"></progress><small>${n} / ${db.students.length}</small></div>`).join(''));
}
export function workRow(e) {
  return row(teacher?name(e.student):course(e.course).title,teacher?course(e.course).title:when(course(e.course)),
    e.feedback?tag('已点评','mint'):e.work?tag('待点评','amber'):tag('未提交','gray'),
    bubble('edit',e.feedback?'mint':''),'work/'+e.course+'/'+e.student);
}

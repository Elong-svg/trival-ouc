import {db,role,roles,ops,student,id,name,path,forChild,awaitingConsent,bySchedule} from './model.js';
import {actions,btn,bubble,childPicker,columns,consentStatus,courseRow,empty,esc,field,form,icon,link,list,memo,money,more,note,panel,row,stamp,state,stats,tag,title} from './ui.js';

const product = pid=>db.products.find(p=>p.id===pid);
const orderNo = o=>'YX'+String(o.id).padStart(5,'0');
const photos = {guide:'手册',postcards:'明信片',journal:'笔记本',tote:'帆布袋',pins:'徽章',cup:'陶瓷杯'};
const picture = (p,full=false)=>Object.hasOwn(photos,p.artwork)?
  `<img src="/images/${full?'goods':'thumbs'}/${p.artwork}.webp" alt="${esc(p.title)}概念图">`:bubble('bag');
const orderRow = o=>{
  const p=product(o.product);
  return link('orders/'+o.id,`<div class="product-mini">${picture(p)}</div>
    <div class="grow"><strong>${esc(p.title)}</strong><small>${orderNo(o)} · ${esc(name(o.student))}</small></div>
    <div class="amount"><b>${money(o.price)}</b>${state(o.state)}</div>${icon('right')}`,'row order-row');
};
const eventRow = e=>`<li><small>${stamp(e.created)} · ${roles[e.role]} · ${esc(e.name)}</small><strong>${esc(e.label)}</strong></li>`;

export function operations() {
  const waiting=bySchedule(db.courses.filter(c=>c.stage==='review'));
  const pending=db.entries.filter(awaitingConsent);
  const fulfillment=db.orders.filter(o=>['paid','ready'].includes(o.state));
  const amount=db.orders.filter(o=>['paid','ready','done'].includes(o.state)).reduce((sum,o)=>sum+o.price,0);
  const inStock=db.products.filter(p=>p.listed);
  const shelf=panel('校园选品',`<div class="shelf">${list(inStock.slice(0,3),p=>
    link('shop/'+p.id,`${picture(p)}<small>${esc(p.title)}</small>`,'sample'),'暂无上架用品')}</div>`,more('shop','管理选品'));
  return title('运营概览',link('courses?stage=review',icon('shield')+'审批中心','primary'))+
    stats([['待审批',waiting.length,'courses?stage=review','shield','amber'],['待家长确认',pending.length,'stats?consent=pending','user'],
      ['待履约',fulfillment.length,'orders?show=fulfill','box','purple'],['模拟成交额',money(amount),'orders','chart','mint']])+
    columns(panel('待审研学计划',list(waiting,courseRow,'暂无待审批课程'),more('courses'))+
      panel('课程追踪',list(bySchedule(db.courses.filter(c=>c.stage==='open')),c=>{
        const es=db.entries.filter(e=>e.course===c.id);
        return row(c.title,es.length+' 人报名 · '+es.filter(e=>e.status==='present').length+' 人参加',
          consentStatus(c,es),bubble('chart'),'stats/'+c.id+(es.some(awaitingConsent)?'/pending':''));
      }),more('stats'))+panel('订单履约',list(fulfillment.length?fulfillment:db.orders.slice(0,2),orderRow,'暂时没有订单'),fulfillment.length?more('orders?show=fulfill','待履约'):more('orders','全部订单')),
      shelf+panel('近期操作',`<ul class="timeline">${list(db.events.slice(0,4),eventRow)}</ul>`,more('logs')));
}

function choices() {
  return `<fieldset class="art-picker"><legend>商品配图</legend>
    ${Object.entries({...photos,'':'无配图'}).map(([key,label])=>`<label>
    <input type="radio" name="artwork" value="${key}" ${key?'':'checked'}>
    ${picture({artwork:key,title:label})}<span>${label}</span></label>`).join('')}</fieldset>`;
}

function card(p){
  return link('shop/'+p.id,`<div class="still">${picture(p)}
      ${ops?stateLabel(p):''}</div>
    <div class="item-info"><strong>${esc(p.title)}</strong><small>${esc(p.description)}</small>
      <div><b>${money(p.price)}</b><small>${p.stock?'库存 '+p.stock+' 件':'已售罄'}</small></div>
    </div>`,'goods');
}

function productView(p) {
  const active=db.orders.find(o=>o.product===id&&!['done','cancelled'].includes(o.state));
  const control=ops?btn('listing:'+id+':'+!p.listed,p.listed?'下架':'上架'):
    active?link('orders/'+active.id,'查看购买意向','primary'):btn('request:'+id,'请家长确认','primary',!p.listed||!p.stock);
  const stock=ops?form('stock:'+id,field('调整可用库存（件）','stock',p.stock,'number',6)+
    `<input type="hidden" name="previous_stock" value="${p.stock}">`,'保存库存'):'';
  return `<section class="product-view">
    <div class="still">${picture(p,true)}</div>
    <div class="spec">${stateLabel(p)}<h1>${esc(p.title)}</h1><p>${esc(p.description)}</p>
      <div class="price">${money(p.price)}</div>
      ${row('可用库存',null,p.stock+' 件',bubble('box'))}
      ${row('校园自提','鱼山校区南门服务点','',bubble('pin','mint'))}
      ${actions(control,link('shop',ops?'返回选品':'继续浏览','soft'))}
      ${stock}
      <small>图片为概念展示，演示订单不扣款、不发货。</small></div></section>`;
}
const stateLabel=p=>tag(p.listed?'已上架':'未上架',p.listed?'mint':'gray');

export function store() {
  const p=product(id);
  if(ops && path[2]==='new') return title('新增研学用品')+
    panel('商品信息',form('product',field('用品名称','title','', 'text',50)+memo('介绍','description','',400)+
      `<div class="pair">${field('单价（元）','price','', 'text',10)}${field('库存（件）','stock','', 'number',6)}</div>`+choices(),'保存并待上架'));
  if(p) return productView(p);
  const all=db.products.filter(p=>ops||p.listed);
  const ready=all.filter(p=>p.listed).length;
  const option=new URLSearchParams(location.search).get('show');
  const items=ops&&['on','off'].includes(option)?all.filter(p=>p.listed===(option==='on')):all;
  const filters=ops?`<div class="segments">${[['','全部',all.length],['on','已上架',ready],['off','未上架',all.length-ready]].map(([k,label,n])=>
    link('shop'+(k?'?show='+k:''),label+' '+n,(option||'')===k?'selected':'')).join('')}</div>`:'';
  return title(ops?'选品管理':'研学用品',ops?link('shop/new',icon('plus')+'新增用品','primary'):link('orders','购买意向','soft'))+
    `<div class="collection-bar">${filters||'<h2>鱼山校园周边</h2>'}<small>校园文创概念图 · 模拟选购</small></div>
     <div class="catalog">${list(items,card,'当前分类暂无用品')}</div>`;
}

export function orders() {
  const selectedOrders=forChild(db.orders);
  const o=selectedOrders.find(x=>x.id===id);
  const steps=['requested','confirmed','paid','ready','done'];
  if(!o) {
    const family=selectedOrders.filter(x=>['requested','confirmed'].includes(x.state));
    const fulfillment=selectedOrders.filter(x=>['paid','ready'].includes(x.state));
    const groups=[
      ['','全部',selectedOrders],
      ['family','待家长处理',family],
      ['fulfill','待履约',fulfillment],
      ['closed','已结束',selectedOrders.filter(x=>['done','cancelled'].includes(x.state))]
    ];
    const show=new URLSearchParams(location.search).get('show');
    const [selected,label,orders]=groups.find(([k])=>k===show)||groups[0];
    const pending=ops?fulfillment:family;
    const summary=ops?'待备货或领取':student?'等待家长处理':'待确认或支付';
    return title(ops?'订单履约':student?'购买意向':'家庭订单',role!=='parent'?link('shop','研学用品','soft'):childPicker())+
      `<article class="dispatch"><span>${icon('box')}鱼山校区 · 校园自提</span>
        <h2>${summary} <b>${pending.length}</b> 笔</h2><p>领取地点 · 鱼山校区南门服务点</p></article>`+
      `<div class="segments order-filters">${groups.map(([k,text,items])=>
        link('orders'+(k?'?show='+k:''),text+' '+items.length,selected===k?'selected':'')).join('')}</div>`+
      panel(selected?label:'全部订单',list(orders,orderRow,'当前分类暂无订单'),tag(orders.length+' 笔'));
  }
  const action=ops?{paid:['prepare','完成备货'],ready:['collect','确认已领取']}:
    role==='parent'?{requested:['confirm','确认购买'],confirmed:['pay','模拟支付 '+money(o.price)]}:{};
  const next=action[o.state];
  const p=product(o.product);
  const familyPending=role==='parent'&&['requested','confirmed'].includes(o.state);
  const unavailable=familyPending&&(!p.listed||!p.stock);
  return title('订单详情',state(o.state))+columns(panel(orderNo(o),
    `<div class="order-product"><div class="product-mini">${picture(p)}</div><div><h3>${esc(p.title)}</h3>
    <small>${esc(name(o.student))} · 1 件</small><b>${money(o.price)}</b></div></div>`+
    row('提交时间',stamp(o.created))+row('领取地点','鱼山校区南门服务点')+note('模拟支付与领取流程，不会真实扣款或发货。')+
    (unavailable?note(p.listed?'当前库存已售罄，可以取消订单或等运营补货。':'商品已下架，可以取消订单。'):'')+
    actions(next?btn(next[0]+':'+id,next[1],'primary',unavailable):'',familyPending?btn('cancel:'+id,'取消订单','plain'):'')),
    panel('履约进度',o.state==='cancelled'?empty('订单已取消'):`<ol class="steps">${steps.map((k,i)=>{
      const done=i<=steps.indexOf(o.state);
      const current=i===steps.indexOf(o.state)+1;
      return `<li class="${done?'complete':''}" ${current?'aria-current="step"':''}><i>${done?icon('check'):i+1}</i>${['学生提出意向','家长确认购买','模拟支付','高校备货','领取完成'][i]}
        <small>${done?'已完成':current?'待办理':''}</small></li>`;
    }).join('')}</ol>`));
}

function auditRow(e) {
  const {object_type:type,object_id:id}=e;
  const objects={course:['课程','courses'],material:['素材','materials'],product:['用品','shop'],order:['订单','orders']};
  const [label,section]=objects[type]||[];
  const to=section&&db[section==='shop'?'products':section].some(x=>x.id===id)?section+'/'+id:'';
  return row(e.label,stamp(e.created)+' · '+roles[e.role]+' · '+e.name,
    label?tag(label+' #'+id,'gray'):'',bubble('clock'),to);
}

export function logs(){
  return title('操作审计')+panel('最近 200 条操作',`<input class="search" type="search" placeholder="搜索操作、姓名或编号" aria-label="搜索操作">
    <div class="searchable">${list(db.events,auditRow)}</div>`);
}

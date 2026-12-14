import {role,roles} from './model.js';
import {btn,esc,link,icon} from './ui.js';

const entries={
  classroom:['book','跟着小探探索鱼山','分龄问答、导游打卡与观察手记','science'],
  teacher:['edit','组织一堂研学课','课程编排、应急管理与作业点评','history'],
  parent:['shield','查看孩子的研学动态','知情授权、成长档案与家庭订单','spring'],
  operations:['chart','管理校园研学服务','计划审批、校园选品与运营报表','evening']
};

export const brand=()=>`<a class="brand" href="/"><img src="/images/campus/assistant.webp" alt="" width="48" height="48"><span>YExplorer${role?`<small>小探 · ${roles[role]}</small>`:''}</span></a>`;
export const portals=()=>`<div class="portals" aria-label="切换工作台">${Object.entries(roles).map(([k,v])=>
  `<a href="/${k}" ${k===role?'aria-current="page" class="active"':''}>${v}</a>`).join('')}</div>`;
export const accountList=users=>users.filter(u=>u.role===role).map(u=>
  btn('login:'+u.id,esc(u.name)+icon('right'),'account')).join('');

export function campus(){
  document.title='研学工作台 · YExplorer';
  return `<main class="hub"><div class="heading">${brand()}${link('/','小探问答'+icon('right'),'soft')}</div>
    <article class="vista"><span>${icon('pin')}中国海洋大学 · 鱼山校区</span>
    <h1>研学工作台</h1></article>
    <div class="entries">${Object.entries(entries).map(([r,[s,heading,description,image]])=>link('/'+r,
      `<div class="entry-art"><img src="/images/thumbs/${image}.webp" alt=""><i>${icon(s)}</i></div>
      <div class="entry-copy"><h2>${roles[r]}${icon('right')}</h2><p>${heading}</p><small>${description}</small></div>`,'entry')).join('')}</div></main>`;
}

export function login(users,testName,manual=false){
  document.title=roles[role]+'登录 · 小探研学';
  const [symbol,heading]=entries[role];
  const quick=testName&&!manual;
  return `<main class="access">
    <div class="access-top">${brand()}${link('/campus',icon('left')+'研学工作台','soft')}</div>
    <div class="access-card">
      <div class="access-art"><img src="/images/campus/whale-sky.webp" srcset="/images/thumbs/whale-sky.webp 648w, /images/campus/whale-sky.webp 936w" sizes="(max-width: 600px) 75vw, 750px" alt="鲸跃鱼山主题插画" fetchpriority="high">
        <div><span>${icon('pin')}中国海洋大学 · 鱼山校区</span><h2>小探研学课堂</h2></div>
      </div>
      <div class="login">
        <div class="login-title"><i class="bubble">${icon(symbol)}</i><div><h1>${roles[role]}登录</h1><p>${heading}</p></div></div>
        ${portals()}
        ${quick?`<form data-command="login">
          <input type="hidden" name="mode" value="test">
          <div class="test-identity">
            <i class="bubble" aria-hidden="true">${esc(testName[0])}</i>
            <div class="grow"><strong>${esc(testName)}</strong><small>内测账号</small></div>
            ${icon('circle-check')}
          </div>
          <p role="alert"></p>
          <button class="primary" type="submit">确认登录${icon('arrow')}</button>
        </form>`:users.length?`<div class="demo-list"><p>本机演示 · 选择虚构身份</p>${accountList(users)}</div>`:
        `<form data-command="login">
          <label for="account-id">账号</label>
          <div class="credential">${icon('user')}<input id="account-id" name="id" placeholder="请输入账号" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="60" required></div>
          <label for="account-password">密码</label>
          <div class="credential">${icon('lock')}<input id="account-password" name="password" type="password" placeholder="请输入密码" autocomplete="current-password" maxlength="128" required>
            <button type="button" data-act="reveal" aria-label="显示密码" aria-pressed="false">${icon('eye')}</button></div>
          <p role="alert"></p>
          <button class="primary" type="submit">登录${icon('arrow')}</button>
        </form>`}
        ${testName?btn(quick?'manual-login':'test-login',quick?'使用其他账号':'返回内测登录','login-mode link'):''}
      </div>
    </div></main>`;
}

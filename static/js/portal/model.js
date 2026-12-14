export const roles = {classroom:'学生端',teacher:'教师端',parent:'家长端',operations:'高校运营端'};
export const sections = {
  classroom: {home:'我的研学',courses:'研学课程',work:'任务手记',help:'求助记录',materials:'课堂素材',shop:'研学用品',orders:'购买意向'},
  teacher: {home:'教学概览',courses:'课程编排',work:'作业点评',help:'应急管理',locations:'位置看板',materials:'素材管理',stats:'学情统计'},
  parent: {home:'家庭概览',courses:'知情授权',work:'成长档案',orders:'家庭订单',family:'家庭成员',help:'求助记录'},
  operations: {home:'运营概览',courses:'课程审批',stats:'运营统计',orders:'订单履约',shop:'选品管理',materials:'课程素材',logs:'操作审计'}
};
export const symbols = {home:'home',courses:'calendar',work:'edit',help:'alert',locations:'pin',
  materials:'folder',stats:'chart',orders:'box',shop:'bag',family:'user',logs:'clock',new:'plus'};
export const stages = {draft:'草稿',review:'待审批',returned:'已退回',open:'已发布',closed:'已结课'};
export const statuses = {pending:'待家长确认',approved:'家长已同意',declined:'家长不同意',present:'已登记参加',
  requested:'待购买确认',confirmed:'待模拟支付',paid:'待备货',ready:'待领取',done:'已领取',cancelled:'已取消',
  new:'待接收',accepted:'处理中',resolved:'已处理', ...stages};
// Live module bindings keep the views and the browser history in sync.
export let path,role,page,id,sub,menu,teacher,ops,student,key;
export function readRoute(pathname=location.pathname) {
  path=pathname.split('/').filter(Boolean);
  role=Object.hasOwn(roles,path[0])?path[0]:null;
  page=path[1]||'home';
  id=Number(path[2]);
  sub=path[3];
  menu=sections[role];
  teacher=role==='teacher';
  ops=role==='operations';
  student=role==='classroom';
  key='yx.session.'+role;
}
readRoute();
export const db = {};
export const records = c => db.entries.filter(e=>e.course===c.id);
export const course = n => db.courses.find(c=>c.id===n);
export const name = uid => db.students.find(s=>s.id===uid)?.name || '学生';
export const child = () => (teacher||ops)?undefined:
  db.students.find(s=>s.id===sessionStorage.getItem('yx.child.'+db.me.id)) || db.students[0];
export const forChild = rows => role==='parent'?rows.filter(row=>row.student===child()?.id):rows;
export const awaitingConsent = e => e.status==='pending'&&course(e.course)?.stage==='open';
export const mine = c => records(c).find(e=>e.student===child()?.id);
export const canAskForHelp = c => c.stage==='open'&&mine(c)?.status==='present';
export const canEditMaterials = c => ['draft','returned','open'].includes(c.stage);
export function bySchedule(courses, day=today()) {
  return [...courses].sort((a,b)=>{
    const aPast=a.date<day, bPast=b.date<day;
    if(aPast!==bPast)return aPast?1:-1;
    return (aPast?b.date.localeCompare(a.date):a.date.localeCompare(b.date)) ||
      a.start_time.localeCompare(b.start_time) || a.id-b.id;
  });
}
export function current() {
  const day=today();
  const published=bySchedule(db.courses.filter(c=>c.stage==='open'),day);
  const todayCourses=published.filter(c=>c.date===day);
  const relevant=c=>teacher?records(c).some(e=>e.status==='present'):mine(c)?.status==='present';
  return todayCourses.find(relevant) || todayCourses[0] ||
    published.find(c=>c.date<day&&relevant(c)) || published[0];
}
export const enrolled = e => ['approved','present'].includes(e.status);
export function today(){
  return new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
}

export async function api(route, data, signal) {
  const sessionKey=key;
  const token=sessionStorage.getItem(sessionKey);
  const headers=data?{'Content-Type':'application/json'}:{};
  if(token)headers.Authorization='Bearer '+token;
  let response;
  try {
    response=await fetch('/api/campus/'+route,{
      method:data?'POST':'GET',headers,signal,
      body:data?JSON.stringify(data):undefined
    });
  } catch(error) {
    if(signal?.aborted)throw error;
    throw new Error('网络连接失败，请检查网络后重试');
  }
  const result=await response.json().catch(()=>null);
  if (!response.ok) {
    if(response.status===401 && !route.startsWith('login') && sessionStorage.getItem(sessionKey)===token)
      sessionStorage.removeItem(sessionKey);
    const error=new Error(response.status===429?'请求过于频繁，请稍后再试':result?.error || '服务暂时不可用，请稍后重试');
    error.status=response.status;
    throw error;
  }
  if(!result)throw new Error('连接中断，请重试');
  return result;
}

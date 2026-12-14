"""PostgreSQL integration and multi-client UI tests in a disposable local schema."""
import json
import logging
import subprocess
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from psycopg import sql
from werkzeug.serving import make_server

from app import create_app, campus
from app.campus_actions import ROUTES, TASK_COUNT
from app.campus_seed import initialize


@contextmanager
def isolated_db(app):
    schema = sql.Identifier("test_" + uuid.uuid4().hex)
    connect = campus.database

    def isolated():
        conn = connect()
        conn.execute(sql.SQL('SET search_path TO {}').format(schema))
        return conn

    with app.app_context(), connect() as conn:
        assert conn.info.host == '127.0.0.1' and conn.info.dbname == 'yexplorer'
        conn.execute(sql.SQL('CREATE SCHEMA {}').format(schema))
        conn.commit()
        try:
            with isolated() as db:
                initialize(db, True)
            with patch.object(campus, 'database', isolated):
                yield
        finally:
            conn.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(schema))
            conn.commit()


def check_api(app):
    client = app.test_client()

    def auth(uid):
        result = client.post('/api/campus/login',json={'id':uid})
        assert result.status_code == 200, result.data
        return {'Authorization':'Bearer '+result.json['token']}

    sessions = {u:auth(u) for u in ('teacher','ops','p1','s1','s2','s3','p2','p3')}
    def act(uid, action, expected=200, **data):
        response=client.post('/api/campus/actions/'+action,headers=sessions[uid],json=data)
        assert response.status_code==expected, (uid,action,response.status_code,response.json)
        return response.json['id'] if expected==200 else None

    def get(uid):
        return client.get('/api/campus/state',headers=sessions[uid]).json

    assert client.get('/api/campus/state').status_code==401
    assert client.post('/api/campus/login',json={'id':'teacher'},base_url='http://public.example').status_code==401
    assert [s['id'] for s in get('p1')['students']]==['s1']
    assert get('s1')['students'][0]['guardian_bound']
    assert not get('s3')['students'][0]['guardian_bound']
    assert all(c['school']==1 for c in get('teacher')['courses'])
    assert all(e['student']=='s1' for e in get('s1')['entries'])
    assert all(type(e['work']) is bool for e in get('ops')['entries'])
    act('ops','approve',403,course=5)
    act('s1','enroll',403,course=2)
    act('s1','enroll',403,course=5)
    act('teacher','approve',403,course=2)
    act('teacher','attend',409,course=1,student='s3')
    act('s3','help',409,course=1,note='尚未登记')
    act('p1','agree',403,course=1,student='s3')
    act('s3','work',409,course=1,work='未参加')
    act('s1','visit',400,course=1,spot='baguan')
    act('s1','report',400,course=1,tasks=['museum-0','baguan-1'])
    assert not get('teacher')['milestones']
    act('p2','confirm',403,order=1)
    act('teacher','close',409,course=1)
    assert act('s1','request',product=1)==1
    act('p3','bind',409,code='INVALID')
    act('ops','invite',403,course=1,student='s3')
    response=client.post('/api/campus/actions/invite?state=1',headers=sessions['teacher'],json={'course':1,'student':'s3'})
    assert response.status_code==200
    code=response.json['invite']
    assert code not in json.dumps(get('teacher')) and code not in json.dumps(get('ops'))
    act('p3','bind',409,code='YX-7303')
    act('p3','bind',code=code)
    act('p3','bind',409,code=code)
    assert get('s3')['students'][0]['guardian_bound']
    act('teacher','invite',409,course=1,student='s3')
    act('p3','decline',course=1,student='s3')
    act('teacher','attend',409,course=1,student='s3')
    with app.app_context(), campus.database() as conn:
        today=conn.execute("SELECT CURRENT_DATE AS today").fetchone()['today']
        conn.execute("INSERT INTO accounts(id,school,role,name) VALUES('other-teacher',1,'teacher','另一位老师')")
    sessions['other-teacher']=auth('other-teacher')
    assert not get('other-teacher')['courses'] and not get('other-teacher')['entries']
    act('other-teacher','close',403,course=1)
    params=dict(title='测试课', date=today.isoformat(),time='13:00',route='science',task='记录潮汐')
    act('teacher','create',400,**{**params,'date':(today-timedelta(days=1)).isoformat()})
    cid=act('teacher','create',**params)
    mid=act('teacher','material',course=cid,title='课前讲义',body='潮池中有什么？')
    act('teacher','submit',course=cid)
    act('teacher','material',409,course=cid,title='审批中新增',body='不应保存')
    act('teacher','remove',409,course=cid,material=mid)
    act('teacher','withdraw',course=cid)
    act('ops','approve',409,course=cid)
    act('teacher','submit',course=cid)
    act('ops','return',course=cid,reason='增加观察对象')
    act('ops','approve',409,course=cid)
    act('teacher','edit',course=cid,**params)
    act('teacher','submit',course=cid)
    act('ops','approve',course=cid)
    for n in (1,2,3):
        uid='s'+str(n)
        act(uid,'enroll',course=cid)
        act(uid,'unenroll',course=cid)
        act(uid,'enroll',course=cid)
        act(uid,'enroll',409,course=cid)
        if n!=3:
            act('p'+str(n),'agree',course=cid,student=uid)
            act(uid,'unenroll',409,course=cid)
            act('teacher','attend',course=cid,student=uid)
            act('teacher','attend',409,course=cid,student=uid)
    assert [e['status'] for e in get('ops')['entries'] if e['course']==cid]==['present','present','pending']
    act('s1','work',course=cid,work='旧手记')
    act('s1','work',course=cid,work='最新手记')
    act('teacher','review',409,course=cid,student='s1',feedback='建议',expected_work='旧手记')
    iid=act('s1','help',course=cid,note='已登记学生的演练')
    act('s1','help',409,course=cid,note='重复发送')
    act('teacher','close',409,course=cid)
    with app.app_context(), campus.database() as conn:
        legacy=conn.execute("""INSERT INTO incidents(course,student,note)
                               VALUES(%s,'s3','历史未登记求助') RETURNING id""",(cid,)).fetchone()['id']
    act('teacher','accept',course=cid,incident=iid)
    act('teacher','resolve',course=cid,incident=iid,response='已处理')
    act('teacher','close',409,course=cid)
    act('teacher','accept',course=cid,incident=legacy)
    act('teacher','resolve',course=cid,incident=legacy,response='历史记录已处理')
    act('teacher','close',409,course=cid,expected_roster={'s1':'present','s2':'approved','s3':'pending'})
    act('teacher','close',course=cid,expected_roster={'s1':'present','s2':'present','s3':'pending'})
    act('teacher','review',course=cid,student='s1',feedback='建议',expected_work='最新手记')
    act('s1','work',409,course=cid,work='结课不能修改')
    with app.app_context(), campus.database() as conn:
        legacy=conn.execute("""INSERT INTO incidents(course,student,note)
                               VALUES(%s,'s3','历史结课后待清理求助') RETURNING id""",(cid,)).fetchone()['id']
    act('teacher','accept',course=cid,incident=legacy)
    act('teacher','resolve',course=cid,incident=legacy,response='历史记录已处理')
    assert next(e for e in get('p1')['entries'] if e['course']==cid)['feedback']=='建议'
    assert not get('ops')['incidents']
    act('ops','product',400,title='手册',description='观察工具',stock='1',price='3.20',artwork='unknown')
    pid=act('ops','product',title='手册',description='观察工具',stock='1',price='3.20')
    act('ops','listing',400,product=pid)
    act('ops','listing',product=pid,listed=True)
    act('ops','listing',product=pid,listed=True)
    assert sum(e['object_type']=='product' and e['object_id']==pid and e['label'].startswith('上架') for e in get('ops')['events'])==1
    pending=[act(uid,'request',product=pid) for uid in ['s1','s2']]
    for n,oid in enumerate(pending,1):
        uid='p'+str(n)
        act(uid,'confirm',order=oid)

    def pay(item):
        uid, oid = item
        return app.test_client().post('/api/campus/actions/pay',headers=sessions[uid],json={'order':oid}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(pay,zip(('p1','p2'),pending)))==[200,409]
    assert all(pay(item)==409 for item in zip(('p1','p2'),pending))
    assert get('ops')['products'][-1]['stock']==0
    act('ops','stock',product=pid,stock='2',previous_stock='0')
    act('ops','stock',product=pid,stock='2',previous_stock='0')
    act('ops','stock',409,product=pid,stock='4',previous_stock='0')
    act('ops','listing',product=pid,listed=False)
    order_states={o['id']:o for o in get('ops')['orders']}
    paid=next(oid for oid in pending if order_states[oid]['state']=='paid')
    act('ops','prepare',order=paid)
    act('ops','collect',order=paid)
    remaining=next((i,oid) for i,oid in enumerate(pending,1) if oid!=paid)
    guardian, oid = remaining
    act('p'+str(guardian),'pay',409,order=oid)
    act('p'+str(guardian),'cancel',order=oid)
    assert get('ops')['products'][-1]['stock']==2
    assert client.post('/api/campus/logout',json={},headers=sessions['teacher']).status_code==200
    assert client.get('/api/campus/state',headers=sessions['teacher']).status_code==401
    routes=subprocess.check_output(['node','--input-type=module','-e',
        "import {ROUTES} from './static/js/tour-data.js'; console.log(JSON.stringify(Object.fromEntries(ROUTES.map(r=>[r.id,r.spotIds]))))"])
    assert json.loads(routes)=={k:list(v) for k,v in ROUTES.items()}
    counts=subprocess.check_output(['node','--input-type=module','-e',
        "import {SPOTS} from './static/js/tour-data.js'; console.log(JSON.stringify(Object.fromEntries(Object.entries(SPOTS).map(([s,v])=>[s,v.tasks.length]))))"])
    assert json.loads(counts)==TASK_COUNT
    print('PostgreSQL rules passed',flush=True)


def check_late_responses(browser,base):
    page=browser.new_page()
    page.set_default_timeout(6000)
    page.goto(base+'/classroom/work/1/s1')
    field=page.locator('[name=work]')
    field.fill('已提交的内容')
    page.evaluate("""() => {
      const original=window.fetch.bind(window);
      window.fetch=async (...args)=>{
        const response=await original(...args);
        const path=String(args[0]);
        if(path.includes('/actions/work')||path.endsWith('/logout')){
          await new Promise(resolve=>window.release=()=>{delete window.release;resolve()});
        }
        return response;
      };
    }""")
    page.click('form [type=submit]')
    page.wait_for_function('!!window.release')
    field.fill('等待保存时继续编辑')
    page.evaluate('window.release()')
    expect(page.locator('#notice')).to_contain_text('新修改')
    expect(field).to_have_value('等待保存时继续编辑')
    expect(field).to_be_focused()
    page.click('.tools [data-act=account]')
    page.click('dialog [data-act=logout]')
    page.wait_for_function('!!window.release')
    page.keyboard.press('Escape')
    page.click('aside nav a[href="/classroom/courses"]')
    page.click('.tools [data-act=account]')
    page.click('dialog [data-act="login:s2"]')
    expect(page.locator('#app')).to_have_attribute('data-account','s2')
    page.evaluate('window.release()')
    page.click('.tools [data-act=refresh]')
    expect(page.locator('#notice')).to_have_text('数据已更新')
    expect(page.locator('#app')).to_have_attribute('data-account','s2')
    page.close()
    print('Delayed saves and account changes passed',flush=True)


def check_family(browser,base):
    with campus.database() as db:
        db.execute("UPDATE guardians SET guardian='p1' WHERE student='s2'")
        db.execute("UPDATE courses SET stage='open' WHERE id=2")
        db.execute("INSERT INTO entries(course,student,status) VALUES (2,'s2','pending'),(4,'s2','pending')")
    page=browser.new_page()
    page.goto(base+'/parent')
    expect(page.locator('[name=child]')).to_have_value('s1')
    expect(page.locator('main .note')).to_contain_text('其他孩子待授权 · 陈一诺 1 门')
    page.click('main a[href="/parent/courses?consent=pending"]')
    expect(page.locator('main .searchable .row')).to_have_count(0)
    page.select_option('[name=child]','s2')
    expect(page.locator('main .searchable .row')).to_have_count(1)
    expect(page.locator('main .searchable .row')).to_have_attribute('href','/parent/courses/2')
    page.click('main a.row[href="/parent/courses/2"]')
    expect(page.locator('button[data-act="agree:2:s2"]')).to_be_visible()
    page.select_option('[name=child]','s1')
    expect(page.locator('button[data-act^="agree:"]')).to_have_count(0)
    page.goto(base+'/parent/orders')
    expect(page.locator('.order-row')).to_have_count(1)
    page.select_option('[name=child]','s2')
    expect(page.locator('.order-row')).to_have_count(0)
    page.click('aside nav a[href="/parent/help"]')
    expect(page.locator('main')).to_contain_text('博物馆入口')
    page.select_option('[name=child]','s1')
    expect(page.locator('main')).not_to_contain_text('博物馆入口')
    page.set_viewport_size({'width':320,'height':568})
    page.goto(base+'/parent')
    expect(page.locator('main .note')).to_contain_text('其他孩子待授权 · 陈一诺 1 门')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.close()
    print('Multi-child consent, order and incident filters passed',flush=True)


def exercise(browser,base,width):
    errors=[]
    pages={}
    mobile=width<600
    for role in ('teacher','classroom','parent','operations'):
        page=browser.new_page(viewport={'width':width,'height':844},has_touch=mobile,is_mobile=mobile)
        page.set_default_timeout(4800)
        page.route('https://**/*',lambda r:r.abort())
        page.on('pageerror',lambda exc:errors.append(str(exc)))
        pages[role]=page
    t,s,p,o=pages.values()
    def go(page,path):
        page.goto(base+path,wait_until='domcontentloaded')
        expect(page.locator('main h1')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),path

    def click(page,selector):
        el=page.locator(selector)
        if mobile: el.tap()
        else: el.click()

    def act(page,action):
        prefix = '.tools ' if action=='account' else ''
        click(page,prefix+f'[data-act="{action}"]:visible')

    def submit(page):
        click(page,'form button[type=submit]')

    def snap(page,key):
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),key
        page.screenshot(path=f'temp/verified-{width}-{key}.png',full_page=True)

    go(t,'/teacher')
    go(t,'/campus')
    expect(t.locator('.entry')).to_have_count(4)
    click(t,'.entry[href="/teacher"]')
    expect(t.locator('main h1')).to_have_text('教学概览')
    snap(t,'teacher')
    click(t,'main a[href="/teacher/new"]')
    t.fill('[name=title]','潮间带观察')
    t.fill('[name=task]','比较两种贝类的外壳')
    submit(t)
    t.wait_for_url('**/teacher/courses/*')
    cid=t.url.split('/')[-1]
    act(t,'submit:'+cid)
    expect(t.locator('.title')).to_contain_text('待审批')
    act(t,'withdraw:'+cid)
    act(t,'yes:withdraw:'+cid)
    expect(t.locator('.title')).to_contain_text('草稿')
    act(t,'submit:'+cid)
    expect(t.locator('.title')).to_contain_text('待审批')
    go(o,'/operations/courses/'+cid)
    click(o,f'a[href="/operations/courses/{cid}/return"]')
    o.fill('[name=reason]','增加样本种类')
    submit(o)
    expect(o.locator('.title')).to_contain_text('已退回')
    go(t,'/teacher/courses/'+cid)
    expect(t.locator('main')).to_contain_text('增加样本种类')
    click(t,f'a[href="/teacher/courses/{cid}/edit"]')
    submit(t)
    act(t,'submit:'+cid)
    expect(t.locator('.title')).to_contain_text('待审批')
    go(o,'/operations/courses/'+cid)
    act(o,'approve:'+cid)
    expect(o.locator('.title')).to_contain_text('已发布')
    for n in range(1,4):
        go(s,'/classroom')
        if n>1:
            act(s,'account')
            act(s,'login:s'+str(n))
            expect(s.locator('.tools')).to_contain_text(['','林小满','陈一诺','周子涵'][n])
        go(s,'/classroom/courses/'+cid)
        act(s,'enroll:'+cid)
        expect(s.locator('.note').first).to_contain_text('等待家长')
        if n==1:
            act(s,'unenroll:'+cid)
            act(s,'yes:unenroll:'+cid)
            expect(s.locator('.note').first).to_contain_text('尚未报名')
            act(s,'enroll:'+cid)
            expect(s.locator('.note').first).to_contain_text('等待家长')
        if n==3: break
        go(p,'/parent')
        if n==2:
            act(p,'account')
            act(p,'login:p2')
            expect(p.locator('.tools')).to_contain_text('陈一诺家长')
        go(p,'/parent/courses/'+cid)
        click(p,'main a[href="/parent/courses"]')
        click(p,'a[href="/parent/courses?consent=pending"]')
        click(p,f'a.row[href="/parent/courses/{cid}"]')
        act(p,f'agree:{cid}:s{n}')
        act(p,f'yes:agree:{cid}:s{n}')
        expect(p.locator('.note').first).to_contain_text('已同意')
    go(t,'/teacher/courses/'+cid)
    act(t,f'invite:{cid}:s3')
    act(t,f'yes:invite:{cid}:s3')
    expect(t.locator('dialog [readonly]')).to_be_visible()
    code=t.locator('dialog [readonly]').input_value()
    act(t,'dismiss')
    expect(t.locator('dialog [readonly]')).to_have_count(0)
    act(p,'account')
    act(p,'login:p3')
    expect(p.locator('main h1')).to_have_text('家庭成员')
    p.fill('[name=code]',code)
    submit(p)
    expect(p.locator('main h1')).to_have_text('家庭概览')
    for n in [1,2]:
        act(t,f'attend:{cid}:s{n}')
        expect(t.locator(f'[data-act="attend:{cid}:s{n}"]')).to_have_count(0)
    expect(t.locator(f'[data-act="attend:{cid}:s3"]')).to_be_disabled()
    snap(t,'roster')
    go(o,'/operations')
    click(o,'.stat[href="/operations/stats?consent=pending"]')
    expect(o.locator('main section h2')).to_have_text('待家长确认的课程')
    expect(o.locator('main section .row')).to_have_count(2)
    click(o,f'a.row[href="/operations/stats/{cid}/pending"]')
    expect(o.locator('section').first.locator('.row')).to_have_count(1)
    expect(o.locator('section').first).to_contain_text('周子涵')
    snap(o,'pending')
    click(o,'main a[href$="/report"]')
    expect(o.locator('.rates')).to_contain_text('67%')
    expect(o.locator('tbody tr')).to_have_count(3)
    snap(o,'report')
    if not mobile:
        o.pdf(path='temp/小探课程报告-测试样本.pdf',format='A4')
    act(s,'account')
    act(s,'login:s1')
    expect(s.locator('.tools')).to_contain_text('林小满')
    go(s,'/classroom/courses/'+cid)
    click(s,'main a[href*="view=tour"]')
    click(s,'[data-spot-id=museum]')
    click(s,'.class-check')
    expect(s.locator('.class-check')).to_contain_text('已上报')
    click(s,'#task-btn')
    click(s,'.tour-task-check[data-task-key="museum-0"]')
    click(s,'#chat-drawer-close')
    assert s.locator('#bottom-nav button').evaluate_all(
        "buttons=>buttons.every(b=>b.getBoundingClientRect().left>=0 && b.getBoundingClientRect().right<=innerWidth)")
    click(s,'#report-btn')
    click(s,'#share-tasks')
    expect(s.locator('#share-tasks')).to_have_text('已同步至课堂档案')
    click(s,'#close-report')
    click(s,'#task-btn')
    click(s,'.tour-task-check[data-task-key="museum-1"]')
    click(s,'#chat-drawer-close')
    click(s,'#tour-back-btn')
    expect(s.locator('main h1')).to_contain_text('潮间带观察')
    click(s,'main a[href*="view=tour"]')
    click(s,'[data-spot-id=museum]')
    click(s,'#task-btn')
    archived=s.locator('.tour-task-check[data-task-key="museum-0"]')
    draft=s.locator('.tour-task-check[data-task-key="museum-1"]')
    expect(archived).to_have_attribute('aria-pressed','true')
    expect(archived).to_be_disabled()
    expect(archived.locator('..')).to_contain_text('已入档')
    expect(draft).to_have_attribute('aria-pressed','false')
    click(s,'#chat-drawer-close')
    click(s,'#report-btn')
    expect(s.locator('.report-stats')).to_contain_text('1/9')
    expect(s.locator('#share-tasks')).to_be_disabled()
    click(s,'#close-report')
    click(s,'#task-btn')
    click(s,'.tour-task-check[data-task-key="museum-1"]')
    click(s,'#chat-drawer-close')
    click(s,'#report-btn')
    with s.expect_request('**/api/campus/actions/report') as request:
        click(s,'#share-tasks')
    assert request.value.post_data_json['tasks']==['museum-1']
    expect(s.locator('#share-tasks')).to_have_text('已同步至课堂档案')
    expect(s.locator('.report-stats')).to_contain_text('2/9')
    click(s,'#close-report')
    click(s,'#tour-back-btn')
    go(t,'/teacher/locations/'+cid)
    expect(t.locator('main')).to_contain_text('林小满')
    go(s,'/classroom/work/'+cid+'/s1')
    s.fill('[name=work]','未提交草稿')
    click(s,'a[href*="assignment="]')
    expect(s.locator('#user-input')).to_have_value('我在上《潮间带观察》，任务是“比较两种贝类的外壳”。请先问我两个观察问题，帮我自己完成手记。')
    if mobile:
        click(s,'#hamburger-btn')
    click(s,'#classroom-link[aria-label="返回研学手记"]')
    expect(s.locator('main')).to_contain_text('布氏鲸')
    expect(s.locator('[name=work]')).to_have_value('未提交草稿')
    s.fill('[name=work]','贝壳有清晰的生长纹')
    submit(s)
    expect(s.locator('#notice')).to_contain_text('提交观察')
    go(t,'/teacher/work/'+cid+'/s1')
    expect(t.locator('main')).to_contain_text('布氏鲸')
    expect(t.locator('main')).to_contain_text('生长纹')
    t.fill('[name=feedback]','针对初版的建议')
    s.fill('[name=work]','贝壳有清晰的生长纹，边缘还有斑点')
    with s.expect_response(lambda response: '/actions/work?' in response.url) as response:
        submit(s)
    assert response.value.ok
    click(t,'.tools [data-act=refresh]')
    expect(t.locator('form [role=alert]')).to_contain_text('学生更新了手记')
    expect(t.locator('form button[type=submit]')).to_be_disabled()
    expect(t.locator('[name=feedback]')).to_have_value('针对初版的建议')
    t.fill('[name=feedback]','补充颜色的差别')
    submit(t)
    expect(t.locator('main')).to_contain_text('补充颜色')
    go(s,'/classroom/work/'+cid+'/s1')
    expect(s.locator('main')).to_contain_text('补充颜色')
    snap(s,'review')
    go(s,'/classroom/help/'+cid+'/new')
    s.fill('[name=note]','演练：在南门等老师')
    submit(s)
    expect(s.locator('main h1')).to_have_text('求助详情')
    iid=s.url.split('/')[-1]
    go(t,'/teacher/courses/'+cid)
    act(t,'close:'+cid)
    act(t,'yes:close:'+cid)
    expect(t.locator('#notice')).to_contain_text('请先处理本课的求助记录')
    go(t,'/teacher/help/'+iid)
    act(t,f'accept:{cid}:{iid}')
    t.fill('[name=response]','已联系小组')
    submit(t)
    expect(t.locator('main')).to_contain_text('已联系小组')
    go(s,'/classroom/help/'+iid)
    expect(s.locator('main')).to_contain_text('已联系小组')
    go(t,'/teacher/courses/'+cid)
    act(t,'close:'+cid)
    expect(t.locator('dialog')).to_contain_text('1 人待家长回复')
    with t.expect_request(lambda req: '/actions/close?' in req.url) as closing:
        act(t,'yes:close:'+cid)
    assert closing.value.post_data_json['expected_roster']=={'s1':'present','s2':'present','s3':'pending'}
    expect(t.locator('.title')).to_contain_text('已结课')
    expect(t.locator('main')).to_contain_text('结课前未收到回复')
    act(p,'account')
    act(p,'login:p1')
    expect(p.locator('.tools')).to_contain_text('林小满家长')
    go(p,'/parent/orders/1')
    act(p,'confirm:1')
    act(p,'pay:1')
    act(p,'yes:pay:1')
    expect(p.locator('.title')).to_contain_text('待备货')
    go(o,'/operations')
    click(o,'.stat[href="/operations/orders?show=fulfill"]')
    expect(o.locator('.order-filters .selected')).to_have_text('待履约 1')
    click(o,'a.order-row[href="/operations/orders/1"]')
    expect(o.locator('.steps [aria-current]')).to_contain_text('高校备货')
    act(o,'prepare:1')
    act(o,'collect:1')
    act(o,'yes:collect:1')
    expect(o.locator('.title')).to_contain_text('已领取')
    go(p,'/parent/orders/1')
    expect(p.locator('.title')).to_contain_text('已领取')
    snap(p,'order')
    expect(p.locator('.order-product img')).to_have_attribute('src','/images/thumbs/guide.webp')
    go(o,'/operations/shop')
    expect(o.locator('.goods img')).to_have_count(6)
    click(o,'a[href="/operations/shop?show=off"]')
    expect(o.locator('.goods img')).to_have_count(1)
    go(s,'/classroom/shop')
    expect(s.locator('.goods img')).to_have_count(5)
    click(s,'a.goods[href="/classroom/shop/4"]')
    expect(s.locator('.product-view img')).to_have_attribute('src','/images/goods/tote.webp')
    go(o,'/operations/shop/new')
    for key,value in dict(title='测试杯',description='釉下彩',price='19.90',stock='2').items():
        o.fill(f'[name={key}]',value)
    click(o,'[name=artwork][value=cup]')
    submit(o)
    expect(o.locator('.product-view h1')).to_have_text('测试杯')
    product_id=o.url.split('/')[-1]
    act(o,'listing:'+product_id+':true')
    expect(o.locator('.spec .tag')).to_have_text('已上架')
    o.fill('[name=stock]','6')
    with campus.database() as db:
        db.execute('UPDATE products SET stock=1 WHERE id=%s',(int(product_id),))
    click(o,'.tools [data-act=refresh]')
    expect(o.locator('form [role=alert]')).to_contain_text('库存已更新')
    expect(o.locator('form button[type=submit]')).to_be_disabled()
    expect(o.locator('[name=stock]')).to_have_value('6')
    o.fill('[name=stock]','5')
    submit(o)
    expect(o.locator('.spec')).to_contain_text('5 件')
    o.reload()
    expect(o.locator('.product-view img')).to_have_attribute('src','/images/goods/cup.webp')
    assert not errors,errors
    for page in pages.values(): page.close()
    print(width,'four roles passed',flush=True)


def main():
    Path('temp').mkdir(exist_ok=True)
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    app=create_app({'YX_DEMO':True,'YX_TEST_LOGIN':False,'AMAP_WEB_KEY':''})
    with isolated_db(app): check_api(app)
    server=make_server('127.0.0.1',0,app,threaded=True)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            browser=p.chromium.launch()
            with app.app_context(), isolated_db(app):
                base=f'http://127.0.0.1:{server.server_port}'
                check_late_responses(browser,base)
                check_family(browser,base)
            for width in [1366,390,320]:
                with isolated_db(app):
                    exercise(browser,f'http://127.0.0.1:{server.server_port}',width)
            browser.close()
    finally:
        server.shutdown()


if __name__=='__main__':
    main()

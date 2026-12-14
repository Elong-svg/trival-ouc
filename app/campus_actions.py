"""Role checks and status transitions for the research classroom."""
import re
import secrets
from datetime import date, time
from decimal import Decimal

ROUTES = {
    'science': ('gate','museum','library','yinghai'),
    'history': ('gate','bismarck','liulou','shengli','yiduo','baguan'),
    'nature': ('gate','yinghai','baguan','bismarck'),
    'classic': ('gate','bismarck','liulou','museum','yiduo','baguan')
}
TASK_COUNT = {'gate':2,'bismarck':2,'museum':3,'liulou':3,'shengli':2,
              'yiduo':3,'baguan':3,'yinghai':2,'library':2}


class Rule(Exception):
    def __init__(self, message, code):
        super().__init__(message)
        self.code = code


def require(ok, message='当前状态无法操作，请刷新后核对', code=409):
    if not ok:
        raise Rule(message, code)


def text(data, key, limit=1200):
    value = data.get(key)
    require(isinstance(value,str) and 0 < len(value.strip()) <= limit and '\x00' not in value,
            '请检查必填内容和长度', 400)
    return value.strip()


def number(data,key):
    value = data.get(key)
    require(type(value) is int and 0 < value < 2**31,'编号不正确',400)
    return value


def allowed(ok):
    require(ok,'没有权限操作这条记录',403)


def apply(conn, me, action, data):
    role, uid, school = me['role'], me['id'], me['school']

    def one(query,*args):
        return conn.execute(query,args).fetchone()

    if action == 'bind':
        allowed(role=='parent')
        child = one("""UPDATE accounts SET invite=NULL WHERE invite=%s AND school=%s AND role='classroom'
                       AND NOT EXISTS (SELECT 1 FROM guardians WHERE student=accounts.id)
                       RETURNING id""",text(data,'code',50),school)
        require(child,'邀请码无效或已使用')
        conn.execute('INSERT INTO guardians VALUES (%s,%s)',(child['id'],uid))
        return 'family',0,'完成家庭绑定'

    if action in ('product','listing','stock','request','confirm','cancel','pay','prepare','collect'):
        return commerce(conn,me,action,data)

    if action in ('create','edit'):
        allowed(role=='teacher')
        route = text(data,'route',16)
        require(route in ROUTES,'路线无效',400)
        day, start = text(data,'date',10), text(data,'time',5)
        try:
            require(date.fromisoformat(day)>=one('SELECT CURRENT_DATE AS today')['today'] and len(day)==10,
                    '请选择今天或以后的日期',400)
            time.fromisoformat(start)
            require(len(start)==5,'集合时间无效',400)
        except ValueError:
            raise Rule('日期或时间无效',400)
        fields = (text(data,'title',60), route, day, start, text(data,'task'))
        if action=='create':
            course = one("""INSERT INTO courses(title,route,day,start_time,task,teacher,school,stage)
                VALUES(%s,%s,%s,%s,%s,%s,%s,'draft') RETURNING id""",*fields,uid,school)
            return 'course',course['id'],'创建课程 · '+fields[0]

    cid = number(data,'course')
    c = one("SELECT * FROM courses WHERE school=%s AND id=%s FOR UPDATE",school,cid)
    allowed(c and (role!='teacher' or c['teacher']==uid) and
            (role in ('teacher','operations') or c['stage'] in ('open','closed')))
    stage = c['stage']
    if action=='edit':
        require(stage in ('draft','returned'))
        conn.execute("""UPDATE courses SET title=%s,route=%s,day=%s,start_time=%s,task=%s
                        WHERE id=%s""",(*fields,cid))
        return 'course',cid,'修改课程 · '+fields[0]

    changes = {
        'submit': ('teacher',('draft','returned'),'review','提交审批'),
        'withdraw': ('teacher',('review',),'draft','撤回审批'),
        'approve': ('operations',('review',),'open','审批通过'),
        'return': ('operations',('review',),'returned','退回修改'),
        'close': ('teacher',('open',),'closed','结束课程')
    }
    if action in changes:
        actor, stages, target, label = changes[action]
        allowed(role==actor)
        require(stage in stages)
        if action in ('submit','approve'):
            require(c['day']>=one('SELECT CURRENT_DATE AS today')['today'],'课程日期已过，请先修改日期')
        if action=='close':
            if 'expected_roster' in data:
                roster = conn.execute("""SELECT e.student,e.status FROM entries e JOIN accounts a ON a.id=e.student
                    WHERE e.course=%s AND a.school=%s AND a.role='classroom'""",(cid,school)).fetchall()
                require(data['expected_roster']=={e['student']:e['status'] for e in roster},
                        '报名或参加状态已更新，请刷新名单后重新确认结课')
            require(not one("""SELECT i.id FROM incidents i JOIN accounts a ON a.id=i.student
                               WHERE i.course=%s AND i.state!='resolved' AND a.school=%s AND a.role='classroom'""",cid,school),
                    '请先处理本课的求助记录')
        reason = text(data,'reason',300) if action=='return' else ''
        conn.execute("UPDATE courses SET stage=%s,reason=%s WHERE id=%s",(target,reason,cid))
        return 'course',cid,' · '.join(part for part in (label,c['title'],reason) if part)

    if action in ('material','remove'):
        allowed(role=='teacher')
        require(stage in ('draft','returned','open'),'审批中或已结课的课程不能修改素材')
    if action=='material':
        mid = one("INSERT INTO materials(course,title,body) VALUES(%s,%s,%s) RETURNING id",
                  cid,text(data,'title',60),text(data,'body',8000))
        return 'material',mid['id'],'添加研学素材'
    if action=='remove':
        mid = number(data,'material')
        require(one("DELETE FROM materials WHERE course=%s AND id=%s RETURNING id",cid,mid))
        return 'material',mid,'移除研学素材'

    require(stage=='open' or (stage=='closed' and action in ('review','accept','resolve')),'本课当前未开放')
    if action=='enroll':
        allowed(role=='classroom')
        require(not one("SELECT 1 FROM entries WHERE course=%s AND student=%s",cid,uid),
                '你已报名本课，请查看报名状态')
        conn.execute("INSERT INTO entries(course,student,status) VALUES(%s,%s,'pending')",(cid,uid))
        return 'course',cid,'学生报名 · '+c['title']
    if action=='unenroll':
        allowed(role=='classroom')
        require(one("DELETE FROM entries WHERE course=%s AND student=%s AND status='pending' RETURNING student",cid,uid),
                '只能在家长回复前撤回报名')
        return 'course',cid,'学生撤回报名 · '+c['title']
    if action=='help':
        allowed(role=='classroom')
        require(one("SELECT 1 FROM entries WHERE course=%s AND student=%s AND status='present'",cid,uid),
                '请先由带队教师登记参加')
        require(not one("""SELECT id FROM incidents WHERE course=%s AND student=%s
                           AND state!='resolved'""",cid,uid),'已有求助待处理')
        incident = one("INSERT INTO incidents(course,student,note) VALUES(%s,%s,%s) RETURNING id",
                       cid,uid,text(data,'note',400))
        return 'incident',incident['id'],'发起求助演练'
    if action in ('accept','resolve'):
        allowed(role=='teacher')
        iid = number(data,'incident')
        before, after = ('new','accepted') if action=='accept' else ('accepted','resolved')
        response = text(data,'response',400) if action=='resolve' else None
        require(one("""UPDATE incidents i SET state=%s,response=%s FROM accounts a
                       WHERE i.id=%s AND i.course=%s AND i.state=%s AND a.id=i.student
                       AND a.school=%s AND a.role='classroom' RETURNING i.id""",after,response,iid,cid,before,school))
        return 'incident',iid,'教师接收求助' if action=='accept' else '完成求助处理'

    student = uid if role=='classroom' else text(data,'student',40)
    entry = one("""SELECT e.* FROM entries e JOIN accounts a ON a.id=e.student
                   WHERE e.course=%s AND e.student=%s AND a.school=%s AND a.role='classroom'""",cid,student,school)
    if action=='invite':
        allowed(role=='teacher')
        require(entry and entry['status']=='pending','请先核对待确认的报名记录')
        child = one("SELECT id FROM accounts WHERE id=%s AND school=%s AND role='classroom' FOR UPDATE",student,school)
        allowed(child)
        require(not one("SELECT 1 FROM guardians WHERE student=%s",student),'这位学生已绑定家长')
        code = secrets.token_urlsafe(9)
        conn.execute("UPDATE accounts SET invite=%s WHERE id=%s",(code,student))
        return 'course',cid,'发放家庭绑定码 · '+c['title'],{'invite':code}
    if action in ('agree','decline'):
        allowed(role=='parent' and one("SELECT 1 FROM guardians WHERE student=%s AND guardian=%s",student,uid))
        require(entry and entry['status']=='pending')
        status = 'approved' if action=='agree' else 'declined'
        conn.execute("""UPDATE entries SET status=%s,decision_by=%s,decision_at=now()
                        WHERE course=%s AND student=%s""",(status,uid,cid,student))
        label = '家长同意' if action=='agree' else '家长不同意'
    elif action=='attend':
        allowed(role=='teacher')
        require(entry and entry['status']=='approved','只有家长同意后才能登记一次')
        conn.execute("UPDATE entries SET status='present',attended_at=now() WHERE course=%s AND student=%s",
                     (cid,student))
        label = '登记参加'
    elif action=='visit':
        allowed(role=='classroom')
        require(entry and entry['status']=='present','请先由老师登记参加')
        spot = text(data,'spot',24)
        require(spot in ROUTES[c['route']],'景点不在本课路线中',400)
        conn.execute("""INSERT INTO visits(course,student,spot) VALUES(%s,%s,%s)
                     ON CONFLICT(course,student,spot) DO UPDATE SET visited_at=now()""",(cid,uid,spot))
        label = '提交景点打卡'
    elif action=='report':
        allowed(role=='classroom')
        require(entry and entry['status']=='present','请先由老师登记参加')
        tasks=data.get('tasks')
        require(isinstance(tasks,list) and 0<len(tasks)<=30,'请先完成导游任务',400)
        changed = False
        for key in tasks:
            require(isinstance(key,str),'无效的任务',400)
            spot,_,index=key.partition('-')
            require(spot in ROUTES[c['route']] and index in map(str,range(TASK_COUNT[spot])),
                    '任务与路线不符',400)
            added = one("""INSERT INTO milestones(course,student,spot,task_no)
                           VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING RETURNING 1""",cid,uid,spot,int(index))
            changed = changed or bool(added)
        if not changed:
            return None,cid,'导游任务已在课堂档案中'
        label='同步导游任务'
    elif action=='work':
        allowed(role=='classroom')
        require(entry and entry['status']=='present' and not entry['feedback'],'需先登记参加，已点评的作业不能修改')
        conn.execute("UPDATE entries SET work=%s WHERE course=%s AND student=%s",(text(data,'work',3000),cid,uid))
        label = '提交观察记录'
    elif action=='review':
        allowed(role=='teacher')
        require(entry and entry['status']=='present' and entry['work'] and not entry['feedback'])
        require(data.get('expected_work',entry['work'])==entry['work'],'学生已更新手记，请刷新后重新核对')
        conn.execute("UPDATE entries SET feedback=%s WHERE course=%s AND student=%s",
                     (text(data,'feedback'),cid,student))
        label = '完成作业点评'
    else:
        raise Rule('未知操作',400)
    return 'course',cid,label+' · '+c['title']


def commerce(conn,me,action,data):
    role, uid, school = me['role'], me['id'], me['school']
    if action=='product':
        allowed(role=='operations')
        price = text(data,'price',10)
        require(re.fullmatch(r'[0-9]+(?:\.[0-9]{1,2})?',price),'请输入最多两位小数的金额',400)
        amount = int(Decimal(price)*100)
        require(0 < amount <= 10000000,'单价须在 0.01 至 100000 元之间',400)
        stock = stock_value(data,'stock')
        artwork = data.get('artwork') or None
        require(artwork in (None,'guide','postcards','journal','tote','pins','cup'),'商品配图无效',400)
        pid = conn.execute("""INSERT INTO products(school,title,description,price,stock,artwork)
            VALUES(%s,%s,%s,%s,%s,%s) RETURNING id""",
            (school,text(data,'title',50),text(data,'description',400),int(amount),stock,artwork)).fetchone()['id']
        return 'product',pid,'新增待上架用品'
    if action in ('listing','stock','request'):
        allowed(role==('classroom' if action=='request' else 'operations'))
        pid = number(data,'product')
        p = conn.execute("SELECT * FROM products WHERE id=%s AND school=%s FOR UPDATE",(pid,school)).fetchone()
        allowed(p)
        if action=='listing':
            listed = data.get('listed')
            require(type(listed) is bool,'请选择明确的上架或下架操作',400)
            if listed == p['listed']:
                return None,pid,'该用品已'+('上架' if listed else '下架')
            conn.execute("UPDATE products SET listed=%s WHERE id=%s",(listed,pid))
            return 'product',pid,('上架' if listed else '下架')+' · '+p['title']
        if action=='stock':
            stock = stock_value(data,'stock')
            if stock == p['stock']:
                return None,pid,'库存已是 '+str(stock)+' 件'
            require(stock_value(data,'previous_stock')==p['stock'],'库存已变动，请刷新后核对再修改')
            conn.execute("UPDATE products SET stock=%s WHERE id=%s",(stock,pid))
            return 'product',pid,f'调整库存至 {stock} 件 · '+p['title']
        active = conn.execute("""SELECT id FROM orders WHERE product=%s AND student=%s
                              AND state NOT IN ('done','cancelled')""",(pid,uid)).fetchone()
        if active:
            return None,active['id'],'已有购买意向，已打开该订单'
        require(p['listed'] and p['stock']>0,'该用品暂不可选')
        oid = conn.execute("""INSERT INTO orders(product,student,price,state) VALUES(%s,%s,%s,'requested')
                              RETURNING id""",(pid,uid,p['price'])).fetchone()['id']
        return 'order',oid,'提出购买意向'
    oid = number(data,'order')
    o = conn.execute("""SELECT o.* FROM orders o JOIN products p ON o.product=p.id
                        JOIN accounts a ON a.id=o.student AND a.school=p.school AND a.role='classroom'
                        WHERE o.id=%s AND p.school=%s FOR UPDATE OF o""",(oid,school)).fetchone()
    actor, states, target, label = {
        'confirm':('parent',['requested'],'confirmed','确认购买'),
        'cancel':('parent',['requested','confirmed'],'cancelled','取消意向'),
        'pay':('parent',['confirmed'],'paid','完成模拟支付'),
        'prepare':('operations',['paid'],'ready','备货完成'),
        'collect':('operations',['ready'],'done','确认领取')
    }[action]
    allowed(o and role==actor)
    if role=='parent':
        allowed(conn.execute("SELECT 1 FROM guardians WHERE guardian=%s AND student=%s",
                             (uid,o['student'])).fetchone())
    require(o['state'] in states)
    if action=='confirm':
        require(conn.execute("SELECT 1 FROM products WHERE id=%s AND stock>0 AND listed FOR UPDATE",
                             (o['product'],)).fetchone(),'库存不足或商品已下架，可取消订单')
    if action=='pay':
        require(conn.execute("""UPDATE products SET stock=stock-1 WHERE id=%s AND stock>0 AND listed
                                RETURNING id""",(o['product'],)).fetchone(),'库存不足或商品已下架')
    conn.execute("UPDATE orders SET state=%s WHERE id=%s",(target,oid))
    return 'order',oid,label


def stock_value(data,key):
    value = text(data,key,6)
    require(re.fullmatch(r'[0-9]+',value),'库存须在 0 至 999999 件之间',400)
    return int(value)

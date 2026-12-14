"""Shared classroom API. Each command and its audit entry commit together."""
import hashlib
import os
import secrets
from functools import wraps

from dotenv import dotenv_values
from flask import Blueprint, current_app, jsonify, request
from werkzeug.security import check_password_hash

from .campus_seed import initialize
from .campus_actions import Rule, apply, require

campus = Blueprint("campus", __name__, url_prefix="/api/campus")
ROLES = ('teacher','classroom','parent','operations')
TEST_LOGINS = {'classroom': ('s1','林小满'), 'parent': ('p1','林小满家长'),
               'teacher': ('teacher','王老师'), 'operations': ('ops','许老师')}


def configure(app, root):
    env = {**dotenv_values(root / '.env.campus'), **os.environ}
    app.config.setdefault('YX_DEMO', env.get('YX_DEMO') == '1')
    app.config.setdefault('YX_TEST_LOGIN', env.get('YX_TEST_LOGIN') == '1')
    app.config.setdefault('YX_DSN', env.get('YX_DSN'))
    app.config.setdefault('YX_DB_PASSWORD', env.get('YX_DB_PASSWORD'))
    app.register_blueprint(campus)
    for role in ROLES:
        app.add_url_rule('/'+role+'/<path:page>', 'portal_'+role,
                         lambda page: app.send_static_file('portal.html'))

    @app.cli.command("init-campus")
    def init_campus():
        with database() as conn:
            initialize(conn, app.config['YX_DEMO'], os.getenv('YX_SEED_PASSWORD'))
        print("YExplorer database ready")

    @app.cli.command('add-campus-samples')
    def add_campus_samples():
        from .campus_samples import add_samples

        with database() as conn:
            count = add_samples(conn)
        print(f'新增 {count} 门研学示例课程')


def database():
    import psycopg
    from psycopg.rows import dict_row
    cfg = current_app.config
    opts = {} if cfg['YX_DSN'] else dict(host='127.0.0.1', port=55436, dbname='yexplorer',
                                         user='yexplorer', password=cfg['YX_DB_PASSWORD'])
    return psycopg.connect(cfg['YX_DSN'] or '', **opts, row_factory=dict_row,
                           connect_timeout=4, options='-c timezone=Asia/Shanghai')


def demo():
    return current_app.config['YX_DEMO'] and request.remote_addr in ('127.0.0.1','::1') and (
        request.host.split(':')[0] in ('localhost','127.0.0.1') or request.host.startswith('[::1]'))


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


@campus.after_request
def private(response):
    response.headers['Cache-Control'] = 'no-store'
    return response


def transaction(fn):
    @wraps(fn)
    def handler(**kwargs):
        try:
            import psycopg
        except ImportError:
            return jsonify(error="请安装 requirements.txt 中的数据库驱动"), 503
        try:
            with database() as conn:
                data = request.get_json(silent=True) if request.method == 'POST' else {}
                require(isinstance(data, dict), '请求格式错误', 400)
                return fn(conn, data, **kwargs)
        except Rule as exc:
            return jsonify(error=str(exc)), exc.code
        except psycopg.errors.UniqueViolation:
            return jsonify(error='记录已存在，请刷新后查看'), 409
        except psycopg.Error:
            current_app.logger.exception('Campus database error')
            return jsonify(error='课堂数据库暂不可用，请检查数据库启动和初始化状态'), 503
    return handler


def test_identities(conn):
    if not current_app.config['YX_TEST_LOGIN']:
        return {}
    rows = conn.execute("""SELECT a.id,a.role,a.name FROM accounts a JOIN schools s ON s.id=a.school
        WHERE s.id=1 AND s.name='中国海洋大学' AND s.class_name='七年级一班'
        AND a.id=ANY(%s)""", ([uid for uid,_ in TEST_LOGINS.values()],)).fetchall()
    return {a['role']:a for a in rows if TEST_LOGINS.get(a['role']) == (a['id'],a['name'])}


@campus.get('/accounts')
@transaction
def accounts(conn, data):
    rows = conn.execute("""SELECT id, role, name FROM accounts WHERE school=1
                           ORDER BY id""").fetchall() if demo() else []
    samples = test_identities(conn)
    if samples:
        return jsonify(accounts=rows, test_logins={role:a['name'] for role,a in samples.items()})
    return jsonify(accounts=rows)


@campus.post('/login')
@transaction
def login(conn, data):
    quick = data.get('mode') == 'test'
    if quick:
        require(set(data)=={'mode','role'} and data['role'] in ROLES, '请选择内测身份', 400)
        row = test_identities(conn).get(data['role'])
        require(row, '内测登录不可用，请使用账号密码登录', 401)
    else:
        uid = data.get('id')
        require(isinstance(uid,str) and uid.strip() and '\x00' not in uid, '请输入账号', 400)
        row = conn.execute('SELECT * FROM accounts WHERE id=%s', (uid.strip(),)).fetchone()
        password = data.get('password')
        require(row and ((demo() and row['school']==1 and not row['password_hash']) or
                         (row['password_hash'] and isinstance(password,str) and
                          check_password_hash(row['password_hash'],password))), '账号或密码错误', 401)
        require(data.get('role',row['role'])==row['role'], '此账号属于其他工作台，请切换身份后登录', 403)
    token = ('test.' if quick else '') + secrets.token_urlsafe(32)
    conn.execute('DELETE FROM sessions WHERE expires<now()')
    conn.execute("INSERT INTO sessions VALUES(%s,%s,now()+interval '12 hours')", (digest(token),row['id']))
    result = dict(token=token, role=row['role'])
    if request.args.get('state') == '1':
        result['state'] = snapshot(conn, identity(conn,token))
    return jsonify(result)


def identity(conn,token=None):
    if token is None:
        token = request.headers.get('Authorization','').removeprefix('Bearer ')
    if token.startswith('test.'):
        require(current_app.config['YX_TEST_LOGIN'], '内测已结束，请使用账号密码登录', 401)
    me = conn.execute("""SELECT a.id,a.school,a.name,a.role,s.name AS org,s.class_name
        FROM sessions t JOIN accounts a ON t.account=a.id JOIN schools s ON a.school=s.id
        WHERE t.token=%s AND t.expires>now()""",(digest(token),)).fetchone()
    require(me, '请重新登录', 401)
    return me


@campus.post('/logout')
@transaction
def logout(conn, data):
    token = request.headers.get('Authorization','').removeprefix('Bearer ')
    conn.execute('DELETE FROM sessions WHERE token=%s',(digest(token),))
    return jsonify(ok=True)


@campus.get('/state')
@transaction
def state(conn, data):
    conn.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
    return jsonify(snapshot(conn, identity(conn)))


def snapshot(conn, me):
    school, uid, role = me['school'], me['id'], me['role']
    staff = role in ('teacher','operations')
    def rows(sql,*args):
        return conn.execute(sql,args).fetchall()

    students = rows("""SELECT id,name,
        (%s AND EXISTS(SELECT 1 FROM guardians g WHERE g.student=a.id)) AS guardian_bound
        FROM accounts a WHERE school=%s AND role='classroom'
        AND (%s OR id=%s OR EXISTS(SELECT 1 FROM guardians g WHERE g.student=a.id AND g.guardian=%s))
        ORDER BY id""",role in ('teacher','classroom'),school,staff,uid,uid)
    if role in ('parent','operations'):
        for student in students:
            del student['guardian_bound']
    ids = [s['id'] for s in students]
    courses = rows("""SELECT c.*,day::text AS date,a.name AS mentor FROM courses c JOIN accounts a
        ON a.id=c.teacher WHERE c.school=%s AND (%s OR c.stage IN ('open','closed'))
        AND (%s OR c.teacher=%s) ORDER BY day DESC, start_time""",school,staff,role!='teacher',uid)
    cids = [c['id'] for c in courses]
    for c in courses:
        del c['day']
        if not staff:
            c.pop('reason')
    entries = rows("""SELECT course,student,status,decision_at,attended_at,work,feedback FROM entries
                      WHERE course=ANY(%s) AND student=ANY(%s) ORDER BY student""",cids,ids)
    if role=='operations':
        for e in entries:
            e['work'], e['feedback'] = bool(e['work']), bool(e['feedback'])
    visits = rows("""SELECT * FROM visits WHERE course=ANY(%s) AND student=ANY(%s)
                     ORDER BY visited_at DESC""",cids,ids) if role!='operations' else []
    milestones = rows("""SELECT * FROM milestones WHERE course=ANY(%s) AND student=ANY(%s)
                         ORDER BY recorded_at""",cids,ids) if role!='operations' else []
    incidents = rows("""SELECT * FROM incidents WHERE course=ANY(%s) AND student=ANY(%s)
                        ORDER BY id DESC""",cids,ids) if role!='operations' else []
    materials = rows('SELECT * FROM materials WHERE course=ANY(%s) ORDER BY id DESC',cids)
    products, orders, events = [], [], []
    if role!='teacher':
        orders = rows("""SELECT o.* FROM orders o JOIN products p ON p.id=o.product
                         WHERE p.school=%s AND o.student=ANY(%s) ORDER BY o.id DESC""",school,ids)
        products = rows("""SELECT * FROM products WHERE school=%s AND (listed OR %s
          OR id=ANY(%s)) ORDER BY id""",school,role=='operations',[o['product'] for o in orders])
    if role=='operations':
        events = rows("""SELECT e.*,a.name,a.role FROM events e JOIN accounts a ON a.id=e.actor
                         WHERE e.school=%s ORDER BY e.id DESC LIMIT 200""",school)
    return dict(me=me,students=students,courses=courses,entries=entries,visits=visits,milestones=milestones,
                incidents=incidents,materials=materials,products=products,orders=orders,events=events,demo=demo())


@campus.post('/actions/<action>')
@transaction
def command(conn, data, action):
    me = identity(conn)
    kind, key, label, *details = apply(conn, me, action, data)
    if kind:
        conn.execute("""INSERT INTO events(school,actor,object_type,object_id,label)
                        VALUES(%s,%s,%s,%s,%s)""",(me['school'],me['id'],kind,key,label))
    result = dict(id=key,message=label)
    result.update(*details)
    if request.args.get('state') == '1':
        result['state'] = snapshot(conn, me)
    return jsonify(result)

"""Optional, additive classroom examples for the original YExplorer teaching accounts."""
from datetime import datetime, time, timedelta


# Title, route, days from installation, time, stage, task, resource and reading.
COURSES = [
    ('我的第一张鱼山研学地图', 'classic', 0, '14:30', 'open',
     '沿鱼山南门到八关山的路线，在纸上标出三个转向点。请同伴只看你的地图试走一段，记录哪里需要补充提示。',
     '如何画一张能用的地图', '先标北向和起点，再画路口。用实线表示走过的路，虚线表示还没核实的路。为每个拐角选一个容易认出的参照物。'),
    ('海洋食物网 · 谁和谁相连', 'science', 2, '09:30', 'open',
     '在博物馆挑选三种生物，用箭头画出可能的食物关系。到图书馆查清一条关系的证据，注明书名和页码。',
     '食物关系记录卡', '分三栏记录生物名、可能的食物和证据来源。箭头从食物指向取食者。暂时无法查证的连线旁可以留一个问号。'),
    ('老建筑里的几何', 'history', 5, '10:00', 'open',
     '给六二楼和胜利楼各画一张立面草图。圈出重复出现的窗形，比较两个立面的对称方式。',
     '建筑观察的取景框', '先站在安全的公共步道上，选定一个立面。按从下到上的顺序数窗，写明被树木挡住的部分，避免把猜测写成测量结果。'),
    ('一片叶子的光影日记', 'nature', 8, '14:00', 'open',
     '在樱海路上找到两片受光不同的叶子，不采摘，分别记录颜色、角度和影子。第二次观察时只改变一个条件。',
     '光影日记模板', '观察时间、云量、站立方向、叶面颜色、影子长度。用相同的尺子作为参照，把看到的变化和原因猜想分开写。'),
    ('为鱼山录一段声音导览', 'classic', 10, '09:00', 'review',
     '选择一处有代表性的建筑，把现场观察和一条有出处的资料写成 60 秒讲解词，结尾留给听众一个问题。',
     '讲解词试读清单', '前十秒说明所在地点，中间讲清一个细节，结尾邀请听众观察。试读时计时，录音避免收录旁人的交谈。'),
    ('树荫下的微气候', 'nature', 12, '10:30', 'returned',
     '在八关山比较树荫下和开阔处的温度，设计自己的测量表，写出两组数据的差异。',
     '比较实验要点', '两处尽量使用同一支温度计，记录仪器放置高度、读数时间和天气。遇到读数不稳定的情况要单独备注。'),
    ('贝壳的纹理与生境', 'science', -9, '09:00', 'closed',
     '比较两个标本的壳形与纹路，用两句话分别写出观察到的现象和仍待查证的推测。',
     '标本观察笔记', '先看标签，再比较壳口、表面、颜色和大小。只记录能直接核对的特征。需要借助资料判断的内容另列一栏。'),
    ('红瓦与石阶的年代线索', 'history', -15, '14:00', 'closed',
     '沿六二楼至一多楼寻找材料变化的痕迹。画出一处细节，解释还需要什么资料才能判断它的年代。',
     '怎样读一张老照片', '比对照片拍摄角度和今天的位置，记录仍能辨认的屋顶轮廓、门窗与道路。不要仅凭墙面颜色推断年代。'),
]


def add_samples(conn):
    """Run inside a transaction. A durable marker survives later edits to the examples."""
    conn.execute('SELECT pg_advisory_xact_lock(400826)')
    if conn.execute("SELECT 1 FROM events WHERE school=1 AND object_type='sample' AND object_id=1").fetchone():
        return 0
    original = conn.execute("""SELECT 1 FROM schools s JOIN courses c ON c.school=s.id
        WHERE s.id=1 AND s.name='中国海洋大学' AND s.class_name='七年级一班'
          AND c.id=1 AND c.teacher='teacher' AND c.title='海洋生物观察课'""").fetchone()
    people = conn.execute("""SELECT id,role,name FROM accounts WHERE school=1""").fetchall()
    known = {('teacher','teacher','王老师'), ('s1','classroom','林小满'), ('s2','classroom','陈一诺'),
             ('s3','classroom','周子涵'), ('p1','parent','林小满家长'), ('p2','parent','陈一诺家长')}
    links = conn.execute("""SELECT student,guardian FROM guardians WHERE student IN ('s1','s2')""").fetchall()
    if not (original and known <= {(p['id'],p['role'],p['name']) for p in people}
            and {(g['student'],g['guardian']) for g in links} == {('s1','p1'),('s2','p2')}):
        return 0

    today = conn.execute('SELECT CURRENT_DATE AS day').fetchone()['day']
    courses = {}
    for title, route, offset, start, stage, task, resource, body in COURSES:
        day = today + timedelta(days=offset)
        reason = '请补充两次测量的间隔、分组方式，以及雨天无法到达观测点时的替代方案。' if stage=='returned' else ''
        cid = conn.execute("""INSERT INTO courses(school,teacher,title,route,day,start_time,task,stage,reason)
            VALUES(1,'teacher',%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (title,route,day,start,task,stage,reason)).fetchone()['id']
        courses[offset] = cid
        conn.execute('INSERT INTO materials(course,title,body) VALUES(%s,%s,%s)',(cid,resource,body))
        conn.execute("""INSERT INTO events(school,actor,object_type,object_id,label)
            VALUES(1,'teacher','course',%s,%s)""",(cid,'导入教学样例 · '+title))

    for offset, student, status in [(0,'s1','pending'),(0,'s2','approved'),(0,'s3','pending'),
                                    (2,'s2','declined'),(5,'s1','approved'),(5,'s2','pending')]:
        guardian = None if status=='pending' else 'p'+student[1]
        conn.execute("""INSERT INTO entries(course,student,status,decision_by,decision_at)
            VALUES(%s,%s,%s,%s,CASE WHEN %s THEN LEAST(now(),current_date + %s + time '08:00') END)""",
            (courses[offset],student,status,guardian,bool(guardian),offset))

    for offset, student, stops, work, feedback in [
        (-9,'s1',['gate','museum','library'],'第一枚贝壳的纹路从壳顶向外散开，另一枚沿开口一圈圈排列。仅看纹路还不能断定哪一枚生活在沙底。',
         '你准确区分了观察和推测。下次试着从展签补一条生境信息。'),
        (-9,'s2',['gate','museum'],'两枚贝壳的壳口宽窄不同，表面一粗一细。我想知道粗糙的表面是否更容易附着小生物。',
         '这个问题可以继续追踪。建议比较同一物种、大小接近的标本。'),
        (-15,'s1',['gate','liulou','yiduo'],'一多楼前石阶的中央比两侧光滑。我想找同一角度的旧照片，核对石阶有没有换过。',
         '你提出了两种可能。把旧照片的拍摄年份也标在草图上会更清楚。'),
        (-15,'s2',['gate','shengli','yiduo'],'屋瓦有几块比周围更亮。我不能确定是修缮留下的，还是拍摄时反光，需要对照修缮记录。',None)
    ]:
        cid = courses[offset]
        at = datetime.combine(today+timedelta(days=offset),time(9 if offset==-9 else 14))
        conn.execute("""INSERT INTO entries(course,student,status,decision_by,decision_at,attended_at,work,feedback)
            VALUES(%s,%s,'present',%s,%s,%s,%s,%s)""",(cid,student,'p'+student[1],at-timedelta(days=2),at,work,feedback))
        for index, spot in enumerate(stops):
            visited = at+timedelta(minutes=5+index*18)
            conn.execute('INSERT INTO visits(course,student,spot,visited_at) VALUES(%s,%s,%s,%s)',
                         (cid,student,spot,visited))
            conn.execute('INSERT INTO milestones(course,student,spot,task_no,recorded_at) VALUES(%s,%s,%s,0,%s)',
                         (cid,student,spot,visited+timedelta(minutes=4)))
    conn.execute("""INSERT INTO incidents(course,student,note,state,response,created)
        VALUES(%s,'s1','演练：在六二楼旁与小组走散。','resolved','教师已联系到学生，在约定集合点核对人数后归队。',
               current_date-15+time '14:28')""",(courses[-15],))

    # Historical snapshots only. Existing stock, pending orders and credentials never change.
    for artwork, title, student, state, days in [('postcards','鱼山建筑明信片','s1','done',15),
                                                ('pins','鲸与钟楼珐琅徽章','s2','cancelled',9)]:
        conn.execute("""INSERT INTO orders(product,student,price,state,created)
            SELECT id,%s,price,%s,now() - %s * interval '1 day' FROM products
            WHERE school=1 AND artwork=%s AND title=%s ORDER BY id LIMIT 1""",
            (student,state,days,artwork,title))
    conn.execute("""INSERT INTO events(school,actor,object_type,object_id,label)
        VALUES(1,'teacher','sample',1,'导入教学样例 · 课程、研学档案与历史模拟订单')""")
    return len(COURSES)

"""Provision an empty local teaching instance. Never replace existing rows."""
from pathlib import Path
from werkzeug.security import generate_password_hash


def campus_collection(conn):
    # Existing demos may already have purchases and changed prices or stock.
    for title, artwork in [('海洋物种观察手册','guide'), ('鱼山建筑明信片','postcards'), ('自然观察笔记本','journal')]:
        conn.execute("UPDATE products SET artwork=%s WHERE school=1 AND title=%s AND artwork IS NULL",
                     (artwork,title))
    for title, description, price, stock, artwork in [
        ('鲸跃鱼山帆布袋','原色棉帆布与海蓝肩带，鲸跃浪花的图案取自海洋观察主题。',3900,28,'tote'),
        ('鲸与钟楼珐琅徽章','小鲸与红顶钟楼一组两枚，记录鱼山的海洋记忆与校园风景。',2200,42,'pins'),
        ('海藻森林陶瓷杯','蓝白釉色与环绕杯身的海藻插画，杯沿藏着一尾小鲸。',3600,16,'cup')
    ]:
        conn.execute("""INSERT INTO products(school,title,description,price,stock,artwork,listed)
                        SELECT 1,%s,%s,%s,%s,%s,true WHERE NOT EXISTS
                        (SELECT 1 FROM products WHERE school=1 AND title=%s)""",
                     (title,description,price,stock,artwork,title))


def initialize(conn, demo=False, password=None):
    conn.execute("SELECT pg_advisory_xact_lock(400826)")
    conn.execute(Path(__file__).with_name('campus.sql').read_text(encoding='utf8'))
    if not demo:
        return
    if conn.execute("SELECT 1 FROM schools LIMIT 1").fetchone():
        if conn.execute("SELECT 1 FROM schools WHERE id=1 AND name='中国海洋大学'").fetchone():
            campus_collection(conn)
        return
    hashed = generate_password_hash(password) if password else None
    for school, name, group, prefix in [(1,'中国海洋大学','七年级一班',''), (2,'山海研学中心','八年级二班','b-')]:
        conn.execute("INSERT INTO schools VALUES (%s,%s,%s)", (school,name,group))
        people = [('teacher','teacher','王老师'), ('ops','operations','许老师')]
        for n, child in enumerate(['林小满','陈一诺','周子涵'],1):
            people.extend([(f's{n}','classroom',child),(f'p{n}','parent',child+'家长')])
        for uid, role, person in people:
            conn.execute("INSERT INTO accounts VALUES (%s,%s,%s,%s,%s,%s)",
                         (prefix+uid,school,role,person,hashed, 'YX-7303' if uid=='s3' and school==1 else None))
        for i in [1,2]:
            conn.execute("INSERT INTO guardians VALUES (%s,%s)", (prefix+'s'+str(i),prefix+'p'+str(i)))
        if school == 2:
            conn.execute("INSERT INTO guardians VALUES ('b-s3','b-p3')")
    conn.execute("""
        INSERT INTO courses (school,teacher,title,route,day,start_time,task,stage) VALUES
        (1,'teacher','海洋生物观察课','science',current_date,'09:00','在海洋生物博物馆选择一种生物，画出或描述它的身体结构，推测它怎样适应海洋环境。','open'),
        (1,'teacher','百年鱼山 · 建筑寻访','history',current_date+3,'14:00','比较六二楼和胜利楼的屋顶、墙面与门窗，找出两处不同，写下你的推测。','review'),
        (1,'teacher','山海之间的植物笔记','nature',current_date+6,'09:30','沿樱海路选择两种植物，观察叶脉和叶缘，写下比较结果。','draft'),
        (1,'teacher','鱼山校园自然观察','classic',current_date-6,'10:00','挑选一处校园景观，描述建筑和自然环境的关系。','closed'),
        (2,'b-teacher','海岸生态研习','science',current_date,'10:00','记录两种海洋生物。','open');
        INSERT INTO entries (course,student,status,decision_by,decision_at,attended_at,work,feedback) VALUES
        (1,'s1','present','p1',now(),now(),NULL,NULL),
        (1,'s2','present','p2',now(),now(),'海星的腕下有很多管足。它们轮流附着、收缩，海星就能向前移动。',NULL),
        (1,'s3','pending',NULL,NULL,NULL,NULL,NULL),
        (4,'s1','present','p1',now()-interval '7 days',current_date-6+time '10:00','八关山上的树荫遮住了红瓦屋顶，阶梯沿山坡逐渐升高。','观察很具体。下次可以记录背阴处和向阳处的温度差异。');
        INSERT INTO visits (course,student,spot,visited_at) VALUES
        (1,'s1','gate',now()),(1,'s2','museum',now()),(4,'s1','baguan',current_date-6+time '10:36');
        INSERT INTO materials(course,title,body,pdf) VALUES
        (1,'观察手记怎么写','先描述形态，再推测用途。注意把亲眼观察到的现象和自己的推测分开。',NULL),
        (1,'鱼山校区景点讲解稿','行前阅读，了解本次路线。','景点演讲稿.pdf'),
        (2,'校园建筑史料','按年代比较校舍的建筑风格。','景点史料.pdf');
        INSERT INTO incidents(course,student,note) VALUES (1,'s2','演练：在博物馆入口没有看到小组，正在原地等候。');
        INSERT INTO products(school,title,description,price,stock,listed) VALUES
        (1,'海洋物种观察手册','常见海洋生物图鉴与观察记录页。',2800,35,true),
        (1,'鱼山建筑明信片','六张校园建筑主题明信片。',1500,24,true),
        (1,'自然观察笔记本','便携方格本，适合户外速写。',1800,20,false);
        INSERT INTO orders(product,student,price,state) VALUES (1,'s1',2800,'requested');
        INSERT INTO events(school,actor,object_type,object_id,label) VALUES
        (1,'teacher','course',1,'海洋生物观察课 · 示例班级已导入'),
        (1,'teacher','course',2,'百年鱼山 · 建筑寻访 · 提交审批');
    """)
    campus_collection(conn)

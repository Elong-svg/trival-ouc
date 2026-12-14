"""Run with python -m tests.campus_samples. Only the disposable teaching schema is touched."""
import logging
import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import create_app, campus
from app.campus_actions import ROUTES, TASK_COUNT
from tests.portal_smoke import isolated_db


def check_dashboard(app):
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    server = make_server('127.0.0.1', 0, app, threaded=True)
    base = f'http://127.0.0.1:{server.server_port}'
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            for width in [320, 390, 1440]:
                page = browser.new_page(viewport={'width':width, 'height':844}, has_touch=width < 860,
                                        is_mobile=width < 860, color_scheme='dark' if width == 320 else 'light')
                page.set_default_timeout(5000)
                page.on('pageerror', lambda err: print('Browser error', err))
                page.goto(base+'/teacher')
                page.locator('details summary').click()
                expect(page.locator('details')).to_contain_text('已由教师编辑')
                page.goto(base+'/teacher/stats/6')
                tabs = page.locator('main .roster-tabs a')
                expect(tabs).to_have_count(5)
                positions = tabs.evaluate_all('els => els.map(e=>[e.offsetLeft,e.offsetTop,e.offsetWidth,e.offsetHeight])')
                assert len({p[1] for p in positions}) == 1, (width,positions)
                assert page.locator('button[data-act^="invite:"]').is_visible()
                assert page.evaluate('document.documentElement.scrollWidth') == width
                page.goto(base+'/operations')
                # No outstanding guardians for this empty class, so the link opens all entries.
                page.get_by_role('link', name='一片叶子的光影日记', exact=False).first.click()
                expect(page).to_have_url(base+'/operations/stats/9')
                page.locator('.breadcrumb .up').click()
                expect(page.locator('.rates')).to_contain_text('家长回复')
                expect(page.locator('.rates')).to_contain_text('10 / 14')
                expect(page.locator('.rates div').nth(1)).to_contain_text('7 / 8')
                expect(page.locator('main')).to_contain_text('1 人次已获同意，课程日期未到')
                page.goto(base+'/operations/stats/8/report')
                expect(page.locator('.rates div').nth(1).locator('b')).to_have_text('—')
                expect(page.locator('main')).to_contain_text('1 人已获同意，课程日期未到')
                page.goto(base+'/operations/stats')
                page.locator('a[href="/operations/stats?consent=pending"]').first.click()
                expect(page.locator('main a.row')).to_have_count(3)
                expect(page.locator('main')).not_to_contain_text('0 待确认')
                page.locator('a.row[href="/operations/stats/6/pending"]').click()
                expect(page.locator('main .roster-tabs .selected')).to_contain_text('待确认')
                expect(page.locator('main')).to_contain_text('林小满')
                page.goto(base+'/operations/logs')
                page.locator('a.row[href="/operations/courses/6"]').click()
                expect(page.locator('main h1')).to_have_text('我的第一张鱼山研学地图')
                page.close()
            browser.close()
    finally:
        server.shutdown()


def main():
    app = create_app({'TESTING': True, 'YX_DEMO': True, 'YX_TEST_LOGIN': False})
    with isolated_db(app):
        with campus.database() as db:
            original = db.execute('SELECT * FROM courses WHERE id<=5 ORDER BY id').fetchall()
            stock = db.execute('SELECT * FROM products ORDER BY id').fetchall()
        cli = app.test_cli_runner()
        result = cli.invoke(args=['add-campus-samples'])
        assert result.exit_code == 0, result.exception
        with campus.database() as db:
            db.execute("UPDATE courses SET title='已由教师编辑' WHERE stage='returned'")
        assert cli.invoke(args=['add-campus-samples']).exit_code == 0
        with campus.database() as db:
            assert db.execute('SELECT * FROM courses WHERE id<=5 ORDER BY id').fetchall() == original
            assert db.execute('SELECT * FROM products ORDER BY id').fetchall() == stock
            assert db.execute("SELECT 1 FROM courses WHERE title='已由教师编辑'").fetchone()
            assert db.execute('SELECT count(*) AS n FROM courses WHERE school=2').fetchone()['n'] == 1
            assert not db.execute("""SELECT 1 FROM entries e JOIN courses c ON e.course=c.id
                WHERE c.id>=6 AND decision_at > c.day + c.start_time::time""").fetchone()
            assert not db.execute("""SELECT 1 FROM visits v JOIN courses c ON v.course=c.id
                WHERE c.stage='closed' AND v.visited_at::date<>c.day""").fetchone()
        check_dashboard(app)
        client = app.test_client()

        def login(uid):
            response = client.post('/api/campus/login?state=1', json={'id':uid})
            assert response.status_code == 200
            return response.json['state'], {'Authorization':'Bearer '+response.json['token']}

        teacher, th = login('teacher')
        student, sh = login('s1')
        parent, ph = login('p1')
        ops, _ = login('ops')
        assert Counter(c['stage'] for c in teacher['courses']) == {
            'open':5,'closed':3,'draft':1,'returned':1,'review':2}
        assert len(student['courses']) == 8 and len(teacher['materials']) >= 11
        assert {e['student'] for e in parent['entries']} == {'s1'}
        assert {m['student'] for m in student['milestones']} == {'s1'}
        assert len(teacher['milestones']) >= 8
        assert not ops['visits'] and not ops['milestones'] and not ops['incidents']
        assert {'done','cancelled','requested'} <= {o['state'] for o in ops['orders']}
        assert sum(e['object_type']=='sample' for e in ops['events']) == 1
        courses = {c['id']:c for c in teacher['courses']}
        for m in teacher['milestones']:
            assert m['spot'] in ROUTES[courses[m['course']]['route']]
            assert 0 <= m['task_no'] < TASK_COUNT[m['spot']]
            assert any(all(v[key] == m[key] for key in ('student','course','spot')) for v in teacher['visits'])
        pending = next(e for e in parent['entries'] if e['status']=='pending')
        course = pending['course']

        def change(action, headers, expected=200, **data):
            r = client.post('/api/campus/actions/'+action, headers=headers, json={'course':course, **data})
            assert r.status_code == expected, (action, r.status_code, r.json)
        change('attend', th, 409, student='s1')
        change('agree', ph, student='s1')
        change('attend', th, student='s1')
        change('visit', sh, spot='gate')
        change('work', sh, work='鱼山路校门附近的台阶呈阶梯状向上延伸。')
        change('review', th, student='s1', feedback='补充你站的位置和方向。')
        updated = client.get('/api/campus/state', headers=ph).json['entries']
        assert next(e for e in updated if e['course']==course)['feedback'] == '补充你站的位置和方向。'

    from app.campus_samples import add_samples
    with isolated_db(app):
        def import_once(_):
            with app.app_context(), campus.database() as db:
                return add_samples(db)
        with ThreadPoolExecutor(max_workers=2) as pool:
            assert sorted(pool.map(import_once, range(2))) == [0, 8]
    with isolated_db(app), campus.database() as db:
        db.execute("UPDATE schools SET name='其他学校' WHERE id=1")
        assert add_samples(db) == 0
        assert db.execute('SELECT count(*) AS n FROM courses').fetchone()['n'] == 5
    print('Sample scope, role visibility, data integrity, re-run, concurrency and classroom flow passed')


if __name__ == '__main__':
    main()

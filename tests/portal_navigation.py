"""Production-style portal sign-in and same-document routing on an isolated local DB."""
import logging
import secrets
import threading
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from werkzeug.security import generate_password_hash
from werkzeug.serving import make_server

from app import create_app, campus
from tests.portal_smoke import isolated_db


def check_test_login(app, password):
    client = app.test_client()
    login = "/api/campus/login?state=1"
    payload = {"mode":"test", "role":"teacher"}
    assert client.get("/api/campus/accounts").json == {"accounts":[]}
    assert client.post(login, json=payload).status_code == 401
    app.config["YX_TEST_LOGIN"] = True
    try:
        names = {"teacher":"王老师", "operations":"许老师", "classroom":"林小满", "parent":"林小满家长"}
        assert client.get("/api/campus/accounts").json == {"accounts":[], "test_logins":names}
        for role, uid in (("teacher","teacher"), ("operations","ops"), ("parent","p1"), ("classroom","s1")):
            response = client.post(login, json={"mode":"test", "role":role})
            assert response.status_code == 200
            me = response.json["state"]["me"]
            assert (me["role"], me["id"], me["school"]) == (role, uid, 1)
            assert "password" not in me and "password_hash" not in me
        headers = {"Authorization":"Bearer " + response.json["token"]}
        assert client.get("/api/campus/state", headers=headers).status_code == 200
        for data in ({"mode":"test"}, {**payload,"role":"unknown"}, {**payload,"role":[]},
                     {**payload,"id":"b-teacher"}, {**payload,"id":"ops"}, {**payload,"password":"wrong"}):
            assert client.post(login, json=data).status_code in (400,401)
        assert client.post(login, json={"id":"teacher","role":"teacher"}).status_code == 401
        manual = client.post(login, json={"id":"teacher","role":"teacher","password":password})
        assert manual.status_code == 200
        with campus.database() as db:
            db.execute("UPDATE schools SET class_name='普通班' WHERE id=1")
        assert client.get("/api/campus/accounts").json == {"accounts":[]}
        assert client.post(login, json=payload).status_code == 401
        with campus.database() as db:
            db.execute("UPDATE schools SET class_name='七年级一班' WHERE id=1")
    finally:
        app.config["YX_TEST_LOGIN"] = False
    assert client.get("/api/campus/state", headers=headers).status_code == 401
    assert client.get("/api/campus/state", headers={"Authorization":"Bearer "+manual.json["token"]}).status_code == 200
    print("Test identities, isolation, regular sign-in and deactivation passed", flush=True)


def check_confirmation(browser, base, width, height):
    mobile = width < 1000
    page = browser.new_page(viewport=dict(width=width,height=height), is_mobile=mobile, has_touch=mobile,
                            color_scheme="dark" if width==820 else "light")
    errors, logins = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: logins.append(req.post_data_json)
            if req.url.startswith(base+"/api/campus/login") else None)
    def click(target):
        if mobile:
            target.tap()
        else:
            target.click()

    page.goto(base+"/classroom")
    for role, name, title in [("classroom","林小满","我的研学"), ("teacher","王老师","教学概览"),
                              ("parent","林小满家长","家庭概览"), ("operations","许老师","运营概览")]:
        if role!="classroom":
            click(page.locator(f'.portals a[href="/{role}"]'))
        expect(page.locator(".test-identity strong")).to_have_text(name)
        expect(page.locator("input[name=password]")).to_have_count(0)
        if role=="classroom":
            click(page.get_by_role("button",name="使用其他账号"))
            expect(page.locator("input[name=password]")).to_have_value("")
            click(page.get_by_role("button",name="返回内测登录"))
        confirm = page.get_by_role("button",name="确认登录")
        expect(confirm).to_be_in_viewport(ratio=1)
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.screenshot(path=f"temp/confirm-{browser.browser_type.name}-{width}-{role}.png")
        assert not logins
        click(confirm)
        expect(page.locator("main h1")).to_have_text(title)
        assert logins == [{"mode":"test", "role":role}]
        logins.clear()
        click(page.locator(".tools [data-act=account]"))
        click(page.locator("dialog [data-act=logout]"))
        expect(confirm).to_be_visible()
        assert not page.evaluate("key=>sessionStorage.getItem(key)", "yx.session."+role)
    assert not errors
    page.close()
    print(browser.browser_type.name, width, "four confirmations, account switch and logout passed", flush=True)


def check(browser, base, width, height, password, dark=False):
    mobile = width < 1000
    page = browser.new_page(viewport=dict(width=width, height=height), has_touch=mobile,
                            is_mobile=mobile, color_scheme="dark" if dark else "light")
    page.set_default_timeout(7500)
    calls, errors = [], []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("request", lambda req: calls.append(req.url.removeprefix(base))
            if req.resource_type in ("document", "fetch") else None)
    page.route("https://**/*", lambda r: r.abort())
    locate = page.locator

    def click(selector):
        target = locate(selector)
        if mobile:
            target.tap()
        else:
            target.click()

    def title(text):
        expect(locate("main h1")).to_have_text(text)
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), text

    page.goto(base + "/campus")
    title("研学工作台")
    page.evaluate("window.sameDoc = true")
    click('.entry[href="/classroom"]')
    title("学生端登录")
    page.fill("[name=id]", "teacher")
    page.fill("[name=password]", password)
    click("[data-act=reveal]")
    expect(locate("[name=password]")).to_have_attribute("type", "text")
    click("[data-act=reveal]")
    click("form [type=submit]")
    expect(locate("[role=alert]")).to_contain_text("切换身份")
    assert not page.evaluate("sessionStorage.getItem('yx.session.teacher')")
    click('.portals a[href="/teacher"]')
    title("教师端登录")
    expect(locate("[name=password]")).to_have_value("")
    page.screenshot(path=f"temp/signin-{browser.browser_type.name}-{width}.png")
    page.fill("[name=id]", " teacher ")
    page.fill("[name=password]", password)
    calls.clear()
    click("form [type=submit]")
    title("教学概览")
    expect(locate(".cover h2")).to_have_text("海洋生物观察课")
    expect(locate(".cover")).to_contain_text("今日课程")
    assert calls == ["/api/campus/login?state=1"], calls
    page.evaluate("window.teacherHeader = document.querySelector('header')")
    calls.clear()
    click('nav a[href="/teacher/courses"]:visible')
    title("课程编排")
    click('a[href="/teacher/courses?stage=open"]')
    page.fill(".search", "不存在的课程")
    expect(locate(".no-matches")).to_be_visible()
    page.fill(".search", "海洋")
    click('a.row[href="/teacher/courses/1"]')
    title("海洋生物观察课")
    click(".breadcrumb a.up")
    expect(locate(".search")).to_have_value("海洋")
    assert page.url.endswith("/courses?stage=open")
    page.go_forward()
    title("海洋生物观察课")
    page.go_back()
    title("课程编排")
    assert page.evaluate("window.sameDoc && window.teacherHeader === document.querySelector('header')")
    assert not [c for c in calls if c != "/api/campus/state"], calls
    click('main a[href="/teacher/new"]')
    title("新建课程")
    page.fill("[name=title]", "我的潮汐笔记")
    page.select_option("[name=route]", "nature")
    click(".tools [data-act=refresh]")
    expect(locate("#notice")).to_have_text("数据已更新")
    expect(locate("[name=title]")).to_have_value("我的潮汐笔记")
    click('nav a[href="/teacher/work"]:visible')
    title("作业点评")
    page.go_back()
    title("新建课程")
    expect(locate("[name=title]")).to_have_value("我的潮汐笔记")
    expect(locate("[name=route]")).to_have_value("nature")
    page.fill("[name=task]", "比较叶脉")
    calls.clear()
    click("form [type=submit]")
    title("我的潮汐笔记")
    assert calls == ["/api/campus/actions/create?state=1"], calls
    # A late refresh must never paint the previous account over the new workspace.
    page.evaluate("""() => {
      const original = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const response = await original(...args);
        if (String(args[0]).endsWith('/state') && !window.releaseRefresh) {
          const data = await response.json();
          await new Promise(resolve => window.releaseRefresh = resolve);
          return new Response(JSON.stringify(data));
        }
        return response;
      };
    }""")
    click(".tools [data-act=refresh]")
    page.wait_for_function("!!window.releaseRefresh")
    click(".tools [data-act=account]")
    click('dialog a[href="/parent"]')
    title("家长端登录")
    page.evaluate("window.releaseRefresh()")
    page.fill("[name=id]", "p3")
    page.fill("[name=password]", password)
    click("form [type=submit]")
    title("家庭成员")
    expect(locate("main")).not_to_contain_text("本机演示码")
    expect(locate("main")).not_to_contain_text("我的潮汐笔记")
    click(".tools [data-act=account]")
    click("dialog [data-act=logout]")
    title("家长端登录")
    assert not page.evaluate("sessionStorage.getItem('yx.session.parent')")
    page.go_back()
    title("我的潮汐笔记")
    with campus.database() as db:
        db.execute("DELETE FROM sessions WHERE account='teacher'")
    click(".tools [data-act=refresh]")
    title("教师端登录")
    assert not page.evaluate("sessionStorage.getItem('yx.session.teacher')")
    assert not errors, errors
    page.close()
    print(browser.browser_type.name, width, "password login, roles, history and drafts passed", flush=True)


def main():
    Path("temp").mkdir(exist_ok=True)
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    app = create_app({"YX_DEMO": False, "YX_TEST_LOGIN": False, "AMAP_WEB_KEY": ""})
    password = secrets.token_urlsafe(16)
    with app.app_context(), isolated_db(app), sync_playwright() as p:
        with campus.database() as db:
            db.execute("UPDATE accounts SET password_hash=%s WHERE school=1", (generate_password_hash(password),))
            db.execute("""INSERT INTO courses(school,teacher,title,route,day,start_time,task,stage) VALUES
                (1,'teacher','近期未来课程','science',current_date+2,'09:00','记录潮池','open'),
                (1,'teacher','更远未来课程','science',current_date+10,'09:00','观察海岸','open')""")
        check_test_login(app, password)
        server = make_server("127.0.0.1", 0, app, threaded=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            for engine, sizes in [(p.chromium, [(1366, 850), (320, 568), (820, 1024)]),
                                  (p.webkit, [(390, 844)])]:
                browser = engine.launch()
                for width, height in sizes:
                    check(browser, f"http://127.0.0.1:{server.server_port}", width, height, password, width == 820)
                    app.config["YX_TEST_LOGIN"] = True
                    check_confirmation(browser, f"http://127.0.0.1:{server.server_port}", width, height)
                    app.config["YX_TEST_LOGIN"] = False
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()

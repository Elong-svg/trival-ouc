"""Run with python -m tests.map_smoke. No external map or model requests."""
import json
import logging
import threading

from playwright.sync_api import Error, expect, sync_playwright
from werkzeug.serving import make_server

from app import create_app


FORMATTED_EXPLANATION = "\n".join((
    "## 观察记录", "",
    "| 类别 | 特征 | 位置 | 光线 | 环境 | 材料 |",
    "| --- | --- | --- | --- | --- | --- |",
    "| 石材 | 柱子 | 校门 | 自然光 | 校园 | 花岗岩 |",
    "", "```js", "const observation = '鱼山';", "```",
))


def event_stream(route, message, done=True):
    body = "data: " + json.dumps({"content": message}, ensure_ascii=False) + "\n\n"
    if done:
        body += 'data: {"done":true}\n\n'
    route.fulfill(content_type="text/event-stream", body=body)


def exercise(browser, base, width, height):
    mobile = width < 500
    page = browser.new_page(
        viewport={"width": width, "height": height},
        is_mobile=mobile,
        has_touch=mobile,
        reduced_motion="reduce",
    )
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route("https://**/*", lambda route: route.abort())
    page.route("**/api/chat", lambda route: route.abort())

    def activate(locator):
        if mobile:
            locator.tap()
        else:
            locator.click()

    try:
        page.goto(base + "/map.html")
        expect(page.locator(".map-fallback")).to_be_visible()
        expect(page.locator("#search-btn")).to_be_disabled()
        expect(page.get_by_role("button", name="重试地图")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth") == width

        cards = page.locator(".scenic-card")
        expect(cards).to_have_count(9)
        for card in cards.all():
            card.scroll_into_view_if_needed()
            photo = card.locator("img")
            page.wait_for_function("(img) => img.complete && img.naturalWidth > 0", arg=photo.element_handle())
        assert len(set(cards.locator("img").evaluate_all("(images) => images.map(img => img.currentSrc)"))) == 9

        filter_input = page.get_by_role("searchbox", name="筛选鱼山景点")
        filter_input.fill("六二楼")
        expect(page.locator(".scenic-card:visible h3")).to_have_text(["六二楼"])
        filter_input.fill("不存在的景点")
        expect(page.locator("#scenic-empty")).to_be_visible()
        filter_input.fill("")
        expect(page.locator(".scenic-card:visible")).to_have_count(9)

        spot_url = base + "/map.html?spot=liulou#scenic-spots"
        page.goto(spot_url)
        expect(page.locator("#spot-liulou")).to_have_class("scenic-card is-targeted")
        activate(page.get_by_role("link", name="开始研学"))
        expect(page).to_have_url(base + "/?view=tour&from=map")
        activate(page.locator('[data-grade="middle_school"]'))
        activate(page.locator(".route-card").first)
        expect(page.locator("#locate-btn")).to_be_disabled()
        activate(page.locator(".arrive-spot-item").first)
        expect(page.locator(".tour-overlay")).to_be_hidden()
        expect(page.locator(".info-card-progress-text")).to_have_text("1/6")
        page.wait_for_function('() => document.querySelector(".tour-offline-photo").naturalWidth > 0')
        assert page.locator("#tour-view").evaluate("(element) => element.scrollWidth") == width

        page.get_by_role("searchbox", name="搜索沿途景点").fill("一多")
        activate(page.locator("#tour-search-results button"))
        expect(page.locator(".info-card-progress-text")).to_have_text("5/6")
        expect(page.locator(".info-card-spot-name")).to_have_text("一多楼")

        activate(page.get_by_role("button", name="选择站点"))
        activate(page.locator('[data-spot-id="yiduo"]'))
        activate(page.locator("#task-btn"))
        task = page.locator(".tour-task-check").first
        activate(task)
        expect(task).to_have_attribute("aria-pressed", "true")
        activate(page.locator("#chat-drawer-close"))
        activate(page.locator("#next-btn"))
        expect(page.locator("#next-btn")).to_be_disabled()
        expect(page.locator(".info-card-progress-text")).to_have_text("6/6")
        activate(page.locator("#prev-btn"))
        expect(page.locator(".info-card-progress-text")).to_have_text("5/6")
        assert page.locator(".map-fallback").evaluate("""notice => {
            const rect = notice.getBoundingClientRect();
            const info = document.querySelector('#route-info-card').getBoundingClientRect();
            const footer = document.querySelector('#bottom-nav').getBoundingClientRect();
            return (info.right <= rect.left || info.bottom <= rect.top) && rect.bottom <= footer.top;
        }""")
        with page.expect_request("**/api/map-config"):
            activate(page.get_by_role("button", name="重试地图"))
        expect(page.get_by_role("button", name="重试地图")).to_be_visible()
        expect(page.locator(".info-card-spot-name")).to_have_text("一多楼")

        activate(page.locator("#report-btn"))
        expect(page.locator(".report-stats")).to_contain_text("2/6")
        expect(page.locator(".report-stats")).to_contain_text("1/15")
        activate(page.locator("#close-report"))
        activate(page.locator("#tour-back-btn"))
        expect(page).to_have_url(spot_url)
        expect(page.locator("#spot-liulou")).to_have_class("scenic-card is-targeted")
        activate(page.get_by_role("link", name="返回小探"))
        expect(page.locator("#main-content")).to_be_visible()
        assert not errors, errors
        print(f"{width}×{height} map and tour passed")
    finally:
        page.close()


def tour_chat(browser, base):
    page = browser.new_page(viewport={"width": 320, "height": 568}, is_mobile=True, has_touch=True)
    page.route("https://**/*", lambda route: route.abort())
    requests = []
    interrupted = []
    pending = []
    page.on("requestfailed", lambda request: interrupted.append(request) if request.url.endswith("/api/chat") else None)
    page.add_init_script("""
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async text => { window.copiedCode = text; } }
        });
    """)

    def chat_response(route):
        messages = route.request.post_data_json["messages"]
        requests.append(messages)
        question = messages[-1]["content"]
        if question == "切站前的追问":
            pending.append(route)
            return
        if question == "测试断流":
            retries = sum(payload[-1]["content"] == question for payload in requests)
            event_stream(route, "尚未完成的正文" if retries == 1 else "重试后完整回答", done=retries > 1)
        elif "俾斯麦" in question:
            event_stream(route, "这是兵营站的独立讲解。")
        else:
            event_stream(route, FORMATTED_EXPLANATION)

    page.route("**/api/chat", chat_response)
    try:
        page.goto(base + "/?view=tour")
        page.locator('[data-grade="middle_school"]').tap()
        page.locator(".route-card").first.tap()
        page.locator(".arrive-spot-item").first.tap()
        page.locator("#guide-btn").tap()
        table = page.locator(".tour-msg-content.markdown-body .markdown-table")
        expect(table).to_be_visible()
        assert table.evaluate("(element) => element.scrollWidth > element.clientWidth")
        table.evaluate("(element) => { element.scrollLeft = element.scrollWidth }")
        assert table.evaluate("(element) => element.scrollLeft") > 0
        assert page.locator("#chat-messages").evaluate("(element) => element.scrollWidth === element.clientWidth")
        page.locator(".markdown-copy").tap()
        expect(page.locator(".markdown-copy")).to_have_text("已复制")
        assert page.evaluate("window.copiedCode") == "const observation = '鱼山';\n"

        page.locator("#chat-input").fill("测试断流")
        page.locator("#chat-send").tap()
        expect(page.locator(".tour-generation-status")).to_contain_text("AI 回复中断")
        expect(page.locator(".tour-msg-content").last).to_have_text("尚未完成的正文")
        page.get_by_role("button", name="重试", exact=True).tap()
        expect(page.locator(".tour-msg-content").last).to_have_text("重试后完整回答")
        expect(page.locator(".tour-msg-user").filter(has_text="测试断流")).to_have_count(1)
        assert requests[-1] == requests[-2]

        page.locator("#chat-input").fill("切站前的追问")
        with page.expect_request("**/api/chat"):
            page.locator("#chat-send").tap()
        page.locator("#chat-drawer-close").tap()
        page.locator("#next-btn").tap()
        page.locator("#guide-btn").tap()
        expect(page.locator(".tour-msg-content").last).to_contain_text("兵营站的独立讲解")
        expect(page.locator("#chat-messages")).not_to_contain_text("切站前的追问")
        assert len(requests[-1]) == 2 and "俾斯麦" in requests[-1][0]["content"]
        assert interrupted and "切站前的追问" in interrupted[-1].post_data
    finally:
        for route in pending:
            try:
                route.abort()
            except Error:
                pass  # Chromium may already have released the aborted interception.
        page.close()
    print("Tour markdown, clipboard, retry and station isolation passed")


def classroom_expiry(browser, base):
    page = browser.new_page()
    page.route("https://**/*", lambda route: route.abort())
    page.route("**/api/campus/accounts", lambda route: route.fulfill(json={"accounts": []}))
    page.route("**/api/campus/state", lambda route: route.fulfill(status=401, json={"error": "请重新登录"}))
    try:
        page.goto(base + "/api/health")
        page.evaluate("sessionStorage.setItem('yx.session.classroom', 'expired-test')")
        page.goto(base + "/?view=tour&course=99")
        expect(page.locator(".tour-class-notice")).to_contain_text("课堂登录已失效")
        expect(page.locator("#tour-menu-btn")).to_be_disabled()
        assert page.evaluate("sessionStorage.getItem('yx.session.classroom')") is None
        page.get_by_role("link", name="返回课程", exact=True).click()
        expect(page).to_have_url(base + "/classroom/courses/99")
        expect(page.locator(".access")).to_be_visible()

        page.route("**/api/campus/state", lambda route: route.fulfill(json={
            "courses": [{"id": 99, "stage": "open", "route": "science"}],
            "me": {"role": "classroom"},
            "entries": [{"course": 99, "status": "present"}],
        }))
        for action in ("visit", "report"):
            page.evaluate("sessionStorage.setItem('yx.session.classroom', 'action-expiry-test')")
            page.route("**/api/campus/actions/" + action, lambda route: route.fulfill(status=401, json={"error": "请重新登录"}))
            page.goto(base + "/?view=tour&course=99")
            page.locator('[data-spot-id="museum"]').click()
            if action == "visit":
                panel = page.locator("#route-info-card")
                page.get_by_role("button", name="向老师上报此站打卡").click()
            else:
                page.locator("#task-btn").click()
                page.locator(".tour-task-check").first.click()
                page.locator("#chat-drawer-close").click()
                page.locator("#report-btn").click()
                panel = page.locator("#report-modal")
                panel.locator("#share-tasks").click()
            expect(panel.locator(".tour-class-notice")).to_contain_text("课堂登录已失效")
            assert page.evaluate("sessionStorage.getItem('yx.session.classroom')") is None
            panel.get_by_role("link", name="返回课程", exact=True).click()
            expect(page).to_have_url(base + "/classroom/courses/99")
            expect(page.locator(".access")).to_be_visible()
    finally:
        page.close()
    print("Classroom startup, check-in and report session expiry passed")


def amap_loading(browser, base):
    fake_sdk = """
        const callback = new URL(document.currentScript.src).searchParams.get('callback');
        class Stub {
          constructor(options) { this.position = options?.position; }
          getPosition() { return this.position; }
          on() {}
          close() {}
        }
        class MapStub {
          constructor(id) {
            this.container = document.getElementById(id);
            this.container.dataset.mapRendered = 'yes';
          }
          getContainer() { return this.container; }
          addControl(control) { window.mapControls.push(control.name); }
          on(event, callback) { if (event === 'complete') setTimeout(callback, 50); }
          add() {}
          remove() {}
          setCenter() {}
          setZoom() {}
          panTo() {}
          destroy() { this.container.replaceChildren(); }
        }
        const mode = new URL(location.href).searchParams.get('fixture');
        const delay = mode === 'expired-script' ? 60000 : 500;
        window.amapFixtureStarted = true;
        window.mapControls = [];
        window.AMap = {Map: MapStub};
        setTimeout(() => {
          Object.assign(window.AMap, {
            Marker: Stub, Pixel: Stub, InfoWindow: Stub, Polyline: Stub,
            plugin(name, onReady) {
              const type = name.split('.')[1];
              setTimeout(() => {
                if (type === 'PlaceSearch' && mode !== 'missing-search') {
                  AMap.PlaceSearch = class {
                    search(keyword, ready) {
                      window.mapQuery = keyword;
                      ready('complete', {poiList: {pois: [{}]}});
                    }
                  };
                } else if (type === 'AutoComplete') {
                  AMap.AutoComplete = class {
                    search(keyword, ready) {
                      window.amapAutocompleteQuery = keyword;
                      ready('complete', { tips: [{name: '栈桥', location:[120.3, 36.1]}]});
                    }
                  };
                } else if (type === 'Scale' || type === 'ToolBar') {
                  AMap[type] = class { constructor() { this.name = type; } };
                }
                onReady();
              }, 100);
            }
          });
          window[callback]();
        }, delay);
    """

    for fixture in ("ready", "missing-search", "expired-script"):
        page = browser.new_page()
        errors = []
        delayed_config = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("delete AbortSignal.timeout;")
        page.route("https://**/*", lambda route: route.abort())

        def map_config(route):
            if fixture == "ready" and not delayed_config:
                delayed_config.append(route)
            else:
                route.fulfill(json={"key": "fixed-test"})

        page.route("**/api/map-config", map_config)
        page.route("https://webapi.amap.com/maps?**", lambda route: route.fulfill(
            content_type="application/javascript", body=fake_sdk))
        try:
            page.clock.install()
            with page.expect_request("**/api/map-config"):
                page.goto(base + "/map.html?fixture=" + fixture, wait_until="domcontentloaded")
            if fixture == "ready":
                page.clock.fast_forward(7000)
                delayed_config[0].fulfill(json={"key": "fixed-test"})
            page.wait_for_function("window.amapFixtureStarted === true")
            expect(page.locator("#search-btn")).to_be_disabled()
            expect(page.locator(".map-loading")).to_be_visible()
            if fixture == "expired-script":
                page.clock.fast_forward(45000)
                expect(page.locator(".map-fallback")).to_be_visible()
                page.clock.fast_forward(16000)
                expect(page.locator(".map-fallback")).to_be_visible()
                expect(page.locator("#search-btn")).to_be_disabled()
                page.locator("#scenic-search").fill("六二楼")
                page.get_by_role("button", name="重试地图").click()
                expect(page.locator("#search-btn")).to_be_enabled()
                expect(page.locator(".scenic-card:visible h3")).to_have_text(["六二楼"])
                expect(page.locator(".map-fallback")).to_have_count(0)

                def disconnected(route):
                    route.abort()

                page.route("**/api/map-config", disconnected)
                page.goto(base + "/?view=tour", wait_until="domcontentloaded")
                page.locator('[data-grade="middle_school"]').click()
                page.locator(".route-card").first.click()
                page.locator(".arrive-spot-item").first.click()
                page.get_by_role("searchbox", name="搜索沿途景点").fill("一多")
                page.get_by_role("button", name="一多楼", exact=True).click()
                expect(page.get_by_role("button", name="重试地图")).to_be_visible()
                page.unroute("**/api/map-config", disconnected)
                page.get_by_role("button", name="重试地图").click()
                expect(page.locator("#amap-container")).to_have_attribute("data-map-state", "ready")
                expect(page.locator(".info-card-progress-text")).to_have_text("5/6")
                expect(page.locator(".info-card-spot-name")).to_have_text("一多楼")
            else:
                page.clock.fast_forward(500)
                expect(page.locator('[data-map-rendered="yes"]')).to_be_visible()
                page.clock.fast_forward(100)
                page.wait_for_function("window.mapControls.includes('Scale')")
                expect(page.locator(".map-fallback")).to_have_count(0)
                if fixture == "missing-search":
                    expect(page.locator("#map-feedback")).to_have_text("高德地点搜索暂不可用，可以筛选校内景点。")
                    expect(page.locator("#search-btn")).to_be_disabled()
                else:
                    expect(page.locator("#search-btn")).to_be_enabled()
                    page.locator("#search-input").fill("图书馆")
                    page.locator("#search-btn").click()
                    assert page.evaluate("window.mapQuery") == "图书馆"
                    page.goto(base + "/?view=tour", wait_until="domcontentloaded")
                    page.wait_for_function("window.amapFixtureStarted === true")
                    page.clock.fast_forward(500)
                    page.locator('[data-grade="middle_school"]').click()
                    page.locator(".route-card").first.click()
                    page.locator(".arrive-spot-item").first.click()
                    page.clock.fast_forward(100)
                    search = page.get_by_role("searchbox", name="搜索沿途景点或青岛地点")
                    search.fill("一多")
                    page.get_by_role("button", name="一多楼", exact=True).click()
                    expect(page.locator(".info-card-spot-name")).to_have_text("一多楼")
                    assert page.evaluate("window.amapAutocompleteQuery") is None
                    search.fill("栈桥")
                    page.get_by_role("button", name="搜索青岛地点", exact=True).click()
                    expect(page.get_by_role("button", name="栈桥", exact=True)).to_be_visible()
                    assert page.evaluate("window.amapAutocompleteQuery") == "栈桥"
            assert not errors, errors
        finally:
            page.close()
    print("Delayed map SDK, optional plugin failure, expired callbacks and retry passed")


def main():
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    app = create_app({"API_KEY": "", "AMAP_WEB_KEY": ""})
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            base = f"http://127.0.0.1:{server.server_port}"
            for width, height in [(320, 480), (320, 568), (390, 844), (568, 320), (1366, 900)]:
                exercise(browser, base, width, height)
            tour_chat(browser, base)
            classroom_expiry(browser, base)
            amap_loading(browser, base)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()

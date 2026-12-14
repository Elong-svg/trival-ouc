"""Run with python -m tests.browser_smoke. All external services are simulated."""
import json
import logging
import threading
import time
from unittest.mock import patch

from playwright.sync_api import sync_playwright, expect
from werkzeug.serving import make_server

from app import create_app


class Reply:
    status_code = 200

    def __init__(self, question):
        self.question = question

    def iter_lines(self, **kwargs):
        for content in ["鱼山", ' <b>海大</b> & "导游"']:
            yield b"data: " + json.dumps({"choices": [{"delta": {"content": content}}]}).encode()
            if self.question == "慢问题":
                time.sleep(1)
        yield b"data: [DONE]"

    def close(self):
        pass


def exercise(browser, base, mobile):
    page = browser.new_page(viewport={"width": 390 if mobile else 1366, "height": 844})
    page.set_default_timeout(3500)
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: print(msg.text[:120]) if msg.type == "error" else None)
    page.route("https://**/*", lambda r: r.abort())
    if not mobile:
        page.route("**/api/map-config", lambda r: r.fulfill(json={"key": "mock"}))
        page.route("https://webapi.amap.com/**", lambda r: r.fulfill(
            content_type="application/javascript", body="""
            class Stub {
              constructor(id) {this.id = id}
              add() {} remove() {} clear() {} close() {} on() {} off() {} addControl() {}
              setZoom() {} setCenter() {} panTo() {} getPosition() {return [1,2]}
              getContainer() {return document.getElementById(this.id)}
              getCurrentPosition(cb) {cb('complete',{position:[1,2]})}
              destroy() {this.getContainer().replaceChildren()}
            }
            window.AMap = new Proxy({plugin: (names, fn) => fn()}, {get: (t, k) => k === 'then' ? undefined : t[k] || Stub});
            """))

    page.goto(base + "/api/health")
    page.evaluate("""() => new Promise(resolve => {
      const request = indexedDB.open('YExplorerDB', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('conversations', {keyPath:'id'})
        .put({id:'old',title:'旧对话',messages:[{role:'user',content:'旧问题'}]});
      request.onsuccess = () => {request.result.close(); resolve();};
    })""")
    page.goto(base)
    l = page.locator
    click = page.click
    expect(l(".history-item")).to_have_count(1)
    click("#age-trigger")
    click('[data-value="high_school"]')
    for subject in ["历史", "化学", "物理"]:
        click(f'[data-subject="{subject}"]')
    click("#subject-confirm")
    expect(l(".subject-option.selected")).to_have_count(3)
    if not mobile:
        click(".history-item")
        expect(l(".message-user")).to_contain_text("旧问题")
        click("#new-chat-btn")
        page.set_input_files("#file-input", {"name": "景点.txt", "mimeType": "text/plain", "buffer": b"OUC"})
        expect(l(".attachment-file-name")).to_have_text("景点.txt")
        page.fill("#user-input", '海大 "鱼山"')
        click("#send-btn")
        expect(l(".share-btn").last).to_have_attribute("data-content", '鱼山 <b>海大</b> & "导游"')
        expect(l(".message-content b")).to_have_count(0)
        expect(l(".message-file-name")).to_have_text("景点.txt")
        expect(l(".attachment-item")).to_have_count(0)
        page.fill("#user-input", "连续追问")
        click("#send-btn")
        expect(l("#user-input")).to_have_value("")
        expect(l(".message-assistant .share-btn")).to_have_count(2)
        l(".message-assistant").last.hover()
        l(".regenerate-btn").last.click()
        expect(l(".message-user")).to_have_count(2)
        expect(l(".message-assistant .share-btn")).to_have_count(2)
        expect(l(".message-assistant .share-btn").last).to_have_attribute("data-content", '鱼山 <b>海大</b> & "导游"')
        click("#new-chat-btn")
        page.fill("#user-input", "慢问题")
        click("#send-btn")
        expect(l(".message-assistant")).to_contain_text("鱼山")
        click("#send-btn")
        expect(l(".message-assistant .generation-status")).to_contain_text("已停止生成")
        expect(l(".message-assistant .retry-btn")).to_be_visible()
        click(".retry-btn")
        expect(l(".message-assistant .share-btn")).to_have_count(1)
        expect(l(".message-user")).to_have_count(1)
        click("#new-chat-btn")
        page.fill("#user-input", "慢问题")
        click("#send-btn")
        click("#new-chat-btn")
        page.wait_for_timeout(1100)
        expect(l(".chat-message")).to_have_count(0)
    for cycle in range(2):
        if mobile:
            click("#hamburger-btn")
        click('[href="map-tour.html"]')
        click('[data-grade="middle_school"]')
        l(".route-card").first.click()
        if not mobile:
            expect(l("#locate-btn")).to_be_enabled()
            click("#locate-btn")
        else:
            expect(l("#locate-btn")).to_be_disabled()
            l(".arrive-spot-item").first.click()
        click("#next-btn")
        expect(l(".info-card-progress-text")).to_have_text("2/6")
        click("#task-btn")
        l(".tour-task-check").first.click()
        click("#chat-drawer-close")
        click("#guide-btn")
        expect(l(".tour-tts-btn")).to_be_visible()
        page.fill("#chat-input", "为什么")
        click("#chat-send")
        expect(l(".tour-tts-btn")).to_have_count(2)
        click("#chat-drawer-close")
        click("#report-btn")
        expect(l(".report-stats")).to_contain_text("2/6")
        click("#close-report")
        if cycle == 0:
            page.go_back()
        else:
            click("#tour-back-btn")
        expect(l("#main-content")).to_be_visible()
        assert l("#main-content").evaluate("e => getComputedStyle(e).display") == "flex"
    sessions = page.evaluate("""() => new Promise(resolve => {
      const req = indexedDB.open('YExplorerDB');
      req.onsuccess = () => {
        const read = req.result.transaction('tourSessions').objectStore('tourSessions').getAll();
        read.onsuccess = () => resolve(read.result);
      }
    })""")
    assert len(sessions) == 2 and sessions[-1]["spotVisits"][1]["followupQuestions"] == 1
    assert any(sessions[-1]["completedTasks"].values())
    page.goto(base + "/map-tour.html")
    expect(l("#grade-modal")).to_be_visible()
    for subpage in ("map", "resources", "contact"):
        page.goto(base + "/" + subpage + ".html")
        if mobile:
            expect(l(".secondary-back")).to_be_visible()
        if subpage == "map":
            if mobile:
                expect(l("#search-btn")).to_be_disabled()
            else:
                expect(l("#search-btn")).to_be_enabled()
    assert not errors, errors
    page.close()
    print("mobile" if mobile else "desktop", "passed")


def main():
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    app = create_app({"API_KEY": "test", "AMAP_WEB_KEY": ""})
    server = make_server("127.0.0.1", 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with patch("app.chat.requests.post", side_effect=lambda *a, **kw: Reply(kw["json"]["messages"][-1]["content"])):
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                for mobile in (False, True):
                    exercise(browser, f"http://127.0.0.1:{server.server_port}", mobile)
                browser.close()
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()

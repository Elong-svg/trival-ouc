"""Verify classroom and legacy personal history through the browser with local services."""

import json
import logging
import threading
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import campus, create_app
from tests.portal_smoke import isolated_db


class Reply:
    status_code = 200

    def iter_lines(self, **kwargs):
        yield b"data: " + json.dumps({"choices": [{"delta": {"content": "模拟观察建议"}}]}).encode()
        yield b"data: [DONE]"

    def close(self):
        pass


def exercise(browser, base):
    context = browser.new_context(viewport={"width": 1340, "height": 850})
    context.route("https://**/*", lambda route: route.abort())
    # Deliberately reuse a conversation id to verify the account forms part of the database key.
    context.add_init_script("Object.defineProperty(crypto, 'randomUUID', {value: () => 'same-local-id'});")
    reports = []

    def new_page():
        page = context.new_page()
        page.set_default_timeout(6500)
        page.on('pageerror', lambda error: reports.append(str(error)))
        return page

    def history(page):
        return page.locator('#history-list .history-item-text')

    def switch(page, account):
        page.locator('.tools [data-act=account]').click()
        page.locator('dialog [data-act="login:' + account + '"]').click()
        expect(page.locator('#app')).to_have_attribute('data-account', account)

    def work(page, account):
        page.goto(base + '/classroom/work/1/' + account)
        expect(page.locator('main h1')).to_contain_text('的研学手记')
        page.locator('a[href="/?assignment=1"]').click()
        expect(page.locator('#classroom-link')).to_have_attribute('href', '/classroom/work/1/' + account)

    def send(page, text):
        page.locator('#user-input').fill(text)
        page.locator('#send-btn').click()
        expect(page.locator('.message-assistant .message-content')).to_have_text('模拟观察建议')
        expect(history(page)).to_have_text([text])

    def hold_identity_check(page, restored=False):
        page.evaluate("""restored => new Promise(started => {
          const normalFetch = window.fetch;
          window.fetch = (url, options) => {
            if (url !== '/api/campus/state') return normalFetch(url, options);
            return new Promise((resolve, reject) => {
              window.finishIdentityCheck = fail => {
                window.fetch = normalFetch;
                if (fail) reject(new TypeError('Simulated network timeout'));
                else normalFetch(url, options).then(resolve, reject);
              };
              started();
            });
          };
          if (restored) dispatchEvent(new PageTransitionEvent('pageshow', {persisted: true}));
          else dispatchEvent(new StorageEvent('storage', {
            key: 'yx.session.classroom', storageArea: sessionStorage
          }));
        })""", restored)

    personal = new_page()
    personal.goto(base + '/api/health')
    personal.evaluate("""() => new Promise((resolve, reject) => {
      const request = indexedDB.open('YExplorerDB', 2);
      request.onerror = () => reject(request.error);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore('conversations', {keyPath: 'id'}).put({
          id: 'legacy-id', title: '旧版个人历史', messages: [
            {role: 'user', content: '旧版个人问题'},
            {role: 'assistant', reasoning: '旧版推理字段', content: '<think>旧版推理标签</think>旧版正文。'}
          ]
        });
        db.createObjectStore('tourSessions', {keyPath: 'id'});
      };
      request.onsuccess = () => { request.result.close(); resolve(); };
    })""")
    personal.goto(base)
    expect(history(personal)).to_have_text(['旧版个人历史'])

    s1 = new_page()
    work(s1, 's1')
    expect(s1.locator('#history-empty')).to_be_visible()
    expect(history(s1)).to_have_count(0)
    send(s1, '学生甲的私有观察')

    s2 = new_page()
    s2.goto(base + '/classroom')
    expect(s2.locator('#app')).to_have_attribute('data-account', 's1')
    switch(s2, 's2')
    work(s2, 's2')
    expect(s2.locator('#history-empty')).to_be_visible()
    expect(history(s2)).to_have_count(0)
    send(s2, '学生乙的私有观察')

    s1_other_tab = new_page()
    work(s1_other_tab, 's1')
    expect(history(s1_other_tab)).to_have_text(['学生甲的私有观察'])
    s1_other_tab.locator('.history-item-content').click()
    expect(s1_other_tab.locator('.message-user .message-content')).to_have_text('学生甲的私有观察')

    personal.reload()
    expect(history(personal)).to_have_text(['旧版个人历史'])
    personal.locator('.history-item-content').click()
    expect(personal.locator('.message-user .message-content')).to_have_text('旧版个人问题')
    expect(personal.locator('.message-assistant .message-content')).to_have_text('旧版正文。')
    personal.wait_for_function("""() => new Promise(resolve => {
      const request = indexedDB.open('YExplorerDB');
      request.onsuccess = () => {
        const db = request.result;
        const read = db.transaction('conversations').objectStore('conversations').get('legacy-id');
        read.onsuccess = () => {
          const answer = read.result?.messages.at(-1);
          resolve(answer?.content === '旧版正文。' && !('reasoning' in answer));
        };
        db.close();
      };
    })""")

    s1.locator('#classroom-link').click()
    switch(s1, 's2')
    work(s1, 's2')
    expect(history(s1)).to_have_text(['学生乙的私有观察'])
    s1.locator('.history-item-content').click()
    expect(s1.locator('.message-user .message-content')).to_have_text('学生乙的私有观察')

    s2.get_by_role('button', name='删除对话：学生乙的私有观察').click()
    expect(s2.locator('#history-empty')).to_be_visible()
    expect(history(s2)).to_have_count(0)
    s1_other_tab.reload()
    expect(history(s1_other_tab)).to_have_text(['学生甲的私有观察'])

    s2.route('**/api/campus/state', lambda route: route.abort())
    s2.goto(base + '/?assignment=1')
    expect(s2.locator('#history-empty')).to_be_visible()
    expect(history(s2)).to_have_count(0)
    s2.locator('#user-input').fill('未验证身份的临时提问')
    s2.locator('#send-btn').click()
    expect(s2.locator('.message-assistant .message-content')).to_have_text('模拟观察建议')
    expect(history(s2)).to_have_count(0)
    s2.unroute('**/api/campus/state')
    s2.reload()
    expect(s2.locator('#classroom-link')).to_have_attribute('href', '/classroom/work/1/s2')
    expect(history(s2)).to_have_count(0)
    personal.reload()
    expect(history(personal)).to_have_text(['旧版个人历史'])

    s1_other_tab.locator('.history-item-content').click()
    expect(s1_other_tab.locator('.message-user .message-content')).to_have_text('学生甲的私有观察')
    s1_other_tab.locator('#user-input').fill('切回页面时正在输入的草稿')
    hold_identity_check(s1_other_tab)
    expect(s1_other_tab.locator('#chat-window')).to_be_visible()
    expect(s1_other_tab.locator('#user-input')).to_be_visible()
    s1_other_tab.evaluate('window.finishIdentityCheck(true)')
    expect(s1_other_tab.locator('.toast-message')).to_have_text('课堂身份暂时无法验证，当前对话暂不保存')
    expect(s1_other_tab.locator('#user-input')).to_have_value('切回页面时正在输入的草稿')
    expect(s1_other_tab.locator('.message-user .message-content')).to_have_text('学生甲的私有观察')
    s1_other_tab.locator('#send-btn').click()
    expect(s1_other_tab.locator('.message-assistant .message-content')).to_have_count(2)
    # Inspect the persisted record independently of the source or bundled module graph.
    s1_other_tab.evaluate("""() => {
      window.savedQuestions = () => new Promise((resolve, reject) => {
        const open = indexedDB.open('YExplorerDB');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const store = db.transaction('classroomConversations').objectStore('classroomConversations');
          const read = store.get(['s1', 'same-local-id']);
          read.onerror = () => reject(read.error);
          read.onsuccess = () => resolve(read.result?.messages.filter(m => m.role === 'user').map(m => m.content));
          db.close();
        };
      });
    }""")
    assert s1_other_tab.evaluate("savedQuestions()") == ['学生甲的私有观察']
    hold_identity_check(s1_other_tab, restored=True)
    expect(s1_other_tab.locator('#chat-window')).not_to_be_visible()
    expect(s1_other_tab.locator('#user-input')).not_to_be_visible()
    s1_other_tab.evaluate('window.finishIdentityCheck(false)')
    expect(s1_other_tab.locator('#chat-window')).to_be_visible()
    s1_other_tab.wait_for_function("async () => (await savedQuestions())?.length === 2")
    assert s1_other_tab.evaluate("savedQuestions()") == ['学生甲的私有观察', '切回页面时正在输入的草稿']

    s1_other_tab.evaluate("""async () => {
      const key = 'yx.session.classroom';
      const token = sessionStorage.getItem(key);
      await fetch('/api/campus/logout', {method:'POST', headers:{
        Authorization:'Bearer ' + token, 'Content-Type':'application/json'
      }, body:'{}'});
      dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}));
    }""")
    expect(history(s1_other_tab)).to_have_text(['旧版个人历史'])
    expect(s1_other_tab.locator('#classroom-link')).to_have_attribute('href', '/classroom')
    expect(s1_other_tab.locator('.message-user')).to_have_count(0)
    assert not reports, reports
    context.close()


def main():
    app = create_app({'YX_DEMO': True, 'YX_TEST_LOGIN': False, 'AMAP_WEB_KEY': '', 'API_KEY': 'local-test'})
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    server = make_server('127.0.0.1', 0, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with isolated_db(app), app.app_context():
            with campus.database() as conn:
                conn.execute("UPDATE accounts SET name=%s WHERE id IN ('s1','s2')", ('同名学生',))
            with patch('app.chat.requests.post', return_value=Reply()), sync_playwright() as playwright:
                for browser_type in (playwright.chromium, playwright.webkit):
                    browser = browser_type.launch()
                    exercise(browser, 'http://127.0.0.1:' + str(server.server_port))
                    browser.close()
                    print(browser_type.name, 'account-scoped chat history passed')
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()

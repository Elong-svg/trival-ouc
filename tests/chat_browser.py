"""Exercise the main chat and local upload API with a simulated streaming provider."""

import base64
import json
import logging
import os
import threading
from collections import Counter
from pathlib import Path
from unittest.mock import patch

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import create_app


RICH = """## 鱼山研学路线

先记录观察到的**具体证据**，再比较差异。我们来**实地观察（鱼山）**和记录。

1. 认清校门。
   - 留意标识。
2. 沿步道观察。

| 地点 | 任务 | 方式 | 材料 | 同伴 | 提醒 |
| --- | --- | --- | --- | --- | --- |
| 鱼山校区 | 观察地貌 | 实地走访 | 笔记与相机 | 小组协作 | 留心安全 |

> 从亲眼看到的现象出发。

[本站资料](/resources.html) · [校方资料](https://www.ouc.edu.cn/)

"""
FENCE = chr(96) * 3
RICH += FENCE + 'text\n' + '记录内容内容内容' * 50 + '\n' + FENCE
RICH += '\n\n<mark>普通文字</mark>\n\n![替代文字](https://example.invalid/remote.jpg)'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+y7FoAAAAASUVORK5CYII=')


def frame(**delta):
    return b"data: " + json.dumps({"choices": [{"delta": delta}]}, ensure_ascii=False).encode()


class ProviderReply:
    def __init__(self, status_code, lines):
        self.status_code = status_code
        self.lines = lines

    def iter_lines(self):
        yield from self.lines

    def close(self):
        pass


def exercise(browser, base, platform, width):
    calls = []
    question_counts = Counter()
    unblock = threading.Event()

    def provider(*args, **kwargs):
        payload = kwargs["json"]
        parts = payload["messages"][-1]["content"]
        question = parts[-1]["text"] if isinstance(parts, list) else parts
        calls.append((question, payload))
        question_counts[question] += 1
        if question == '断流' and question_counts[question] == 1:
            return ProviderReply(200, [frame(content='已经收到部分回答')])
        if question == '限流' and question_counts[question] == 1:
            return ProviderReply(429, [])
        if question == '停止并恢复' and question_counts[question] == 1:
            def slow():
                yield frame(content='已经生成部分内容')
                unblock.wait(12)
                yield frame(content='旧请求的尾巴')
                yield b"data: [DONE]"
            return ProviderReply(200, slow())
        if question == '研学路线':
            return ProviderReply(200, [frame(reasoning_content='对照校区步道'), frame(content=RICH[:28]),
                                       frame(content=RICH[28:]), b"data: [DONE]"])
        return ProviderReply(200, [frame(content='完成：' + question), b"data: [DONE]"])

    with patch("app.chat.requests.post", side_effect=provider):
        mobile = width < 640
        page = browser.new_page(viewport={"width": width, "height": 820}, is_mobile=mobile, has_touch=mobile)
        page.set_default_timeout(7000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.route('https://**/*', lambda route: route.abort())
        page.goto(base)
        select = page.locator
        input_box = select('#user-input')
        rows = select('.message-assistant')

        def send(text):
            input_box.fill(text)
            select('#send-btn').click()

        select('#thinking-toggle-btn').click()
        send('研学路线')
        answer = rows.first
        expect(answer.locator('h2')).to_have_text('鱼山研学路线')
        expect(answer.locator('strong').last).to_have_text('实地观察（鱼山）')
        expect(answer.locator('table')).to_have_count(1)
        expect(answer.locator('li')).to_have_count(3)
        assert answer.locator('ol').evaluate('(el) => getComputedStyle(el).listStyleType') == 'decimal'
        assert answer.locator('ul').evaluate('(el) => getComputedStyle(el).listStyleType') == 'disc'
        expect(answer.locator('blockquote')).to_have_count(1)
        expect(answer.locator('pre')).to_have_count(1)
        expect(answer.locator('mark')).to_have_count(0)
        expect(answer.locator('.markdown-body img')).to_have_count(0)
        expect(answer.get_by_role('link', name='校方资料')).to_have_attribute('rel', 'noopener noreferrer')
        expect(answer.get_by_role('button', name='语音朗读')).to_be_visible()
        if mobile:
            target = answer.get_by_role('button', name='语音朗读').bounding_box()
            assert target['width'] >= 44 and target['height'] >= 44, target
        assert page.evaluate('document.documentElement.scrollWidth === innerWidth')
        for selector in ('.markdown-table', '.markdown-code pre'):
            sizes = answer.locator(selector).evaluate('(el) => [el.clientWidth, el.scrollWidth]')
            if mobile or selector.endswith('pre'):
                assert sizes[1] > sizes[0] > 0, (selector, sizes)
        answer.locator('summary').click()
        expect(answer.locator('.thinking-content-text')).to_contain_text('对照校区步道')
        if os.environ.get('CHAT_QA_SCREENSHOTS'):
            Path('temp/chat-qa').mkdir(parents=True, exist_ok=True)
            answer.locator('summary').click()
            answer.scroll_into_view_if_needed()
            page.screenshot(path='temp/chat-qa/chat-final-' + platform + '-' + str(width) + '.png')
        if platform == 'chromium':
            page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
            answer.get_by_role('button', name='复制代码').click()
            assert page.evaluate('navigator.clipboard.readText()').startswith('记录内容内容内容')

        expect(select('.history-item')).to_have_count(1)
        page.evaluate("""() => {
            window.readAll = 0;
            const read = IDBObjectStore.prototype.getAll;
            IDBObjectStore.prototype.getAll = function (...args) {
                if (this.name === 'conversations') window.readAll++;
                return read.apply(this, args);
            };
        }""")
        send('断流')
        expect(rows.last.locator('.generation-status')).to_have_text('AI 回复中断，请重新生成')
        expect(rows.last.locator('.message-content')).to_have_text('已经收到部分回答')
        rows.last.get_by_role('button', name='重试').click()
        expect(rows.last.locator('.message-content')).to_have_text('完成：断流')
        assert rows.count() == select('.message-user').count() == 2
        assert calls[1][1]['messages'] == calls[2][1]['messages']
        assert calls[2][1]['thinking']['type'] == 'enabled'

        send('限流')
        expect(rows.last.locator('.generation-status')).to_have_text('请求过于频繁，请稍后再试')
        rows.last.get_by_role('button', name='重试').click()
        expect(rows.last.locator('.message-content')).to_have_text('完成：限流')

        send('停止并恢复')
        expect(rows.last.locator('.message-content')).to_have_text('已经生成部分内容')
        select('#send-btn').click()
        expect(rows.last.locator('.generation-status')).to_have_text('已停止生成')
        expect(rows.last.get_by_role('button', name='重试')).to_be_visible()
        unblock.set()
        expect(select('.history-item')).to_have_count(1)
        assert page.evaluate('window.readAll') == 0, 'sending reloaded the entire history'

        page.reload()
        if mobile:
            select('#hamburger-btn').click()
        select('.history-item').first.click()
        expect(rows.first.locator('h2')).to_have_text('鱼山研学路线')
        rows.first.locator('summary').click()
        expect(rows.first.locator('.thinking-content-text')).to_have_text('对照校区步道')
        expect(rows.last.locator('.generation-status')).to_have_text('已停止生成')
        expect(rows.last.locator('.message-content')).to_have_text('已经生成部分内容')
        rows.last.get_by_role('button', name='重试').click()
        expect(rows.last.locator('.message-content')).to_have_text('完成：停止并恢复')

        select('#more-btn').click()
        expect(select('#more-btn')).to_have_attribute('aria-expanded', 'true')
        page.keyboard.press('Escape')
        expect(select('#more-btn')).to_be_focused()
        select('#file-input').set_input_files({"name": "观察手记.txt", "mimeType": "text/plain", "buffer": '潮间带'.encode()})
        expect(select('.attachment-file-name')).to_have_text('观察手记.txt')
        select('#image-input').set_input_files({"name": "观察.png", "mimeType": "image/png", "buffer": PNG})
        expect(select('.attachment-image-wrapper img')).to_have_count(1)
        send('解读附件')
        expect(rows.last.locator('.message-content')).to_have_text('完成：解读附件')
        sent = calls[-1][1]['messages'][-1]['content']
        assert sent[0]['image_url']['url'].startswith('data:image/png;base64,')
        assert '潮间带' in sent[1]['text']
        request = select('.message-user').last
        expect(request.locator('.message-file-name')).to_have_text('观察手记.txt')
        request.get_by_role('button', name='查看图片 观察.png').click()
        expect(page.get_by_role('dialog', name='图片预览')).to_be_visible()
        if mobile:
            page.get_by_role('button', name='关闭图片预览').tap()
        else:
            page.keyboard.press('Escape')
        expect(page.get_by_role('dialog', name='图片预览')).to_have_count(0)
        request.get_by_role('button', name='编辑后重发').click()
        expect(input_box).to_have_value('解读附件')
        expect(select('.attachment-item')).to_have_count(2)
        page.get_by_role('button', name='移除 观察.png').click()
        expect(select('.attachment-item')).to_have_count(1)
        assert not errors, errors
        page.close()
        print(platform, width, 'passed')


def main():
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    app = create_app({"API_KEY": "test-only", "AMAP_WEB_KEY": ""})
    server = make_server('127.0.0.1', 5111, app, threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            for name, widths in [('chromium', (1366, 390, 320)), ('webkit', (390,))]:
                browser = getattr(playwright, name).launch()
                for width in widths:
                    exercise(browser, 'http://127.0.0.1:5111', name, width)
                browser.close()
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()

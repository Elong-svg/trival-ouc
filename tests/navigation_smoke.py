"""Browser regression for assistant navigation. Run with python -m tests.navigation_smoke."""
import argparse
import json
import logging
import re
import threading

from playwright.sync_api import expect, sync_playwright
from werkzeug.serving import make_server

from app import create_app


SIZES = [(320, 568, True), (390, 844, True), (820, 900, True), (844, 390, True),
         (960, 390, False), (1440, 900, False)]


def mock_chat(route):
    reply = '欢迎来海大！'
    events = [{'content': reply}, {'done': True, 'full_content': reply}]
    route.fulfill(
        content_type='text/event-stream',
        body=''.join('data: ' + json.dumps(event, ensure_ascii=False) + '\n\n' for event in events),
    )


def check_toolbar(page):
    # Invalid SVG MIME types leave buttons with the right dimensions but no painted icon.
    page.wait_for_function("""() => [...document.querySelectorAll('#main-content svg use')]
        .filter(use => use.ownerSVGElement.clientWidth).every(use => use.getBBox().width > 0)""")
    geometry = page.evaluate("""() => {
        const toolbar = document.querySelector('.input-toolbar').getBoundingClientRect()
        return ['age-trigger', 'thinking-toggle-btn', 'more-btn', 'voice-btn', 'send-btn'].map(id => {
            const button = document.getElementById(id)
            const {left, right, y, width, height} = button.getBoundingClientRect()
            const skin = getComputedStyle(button, '::before')
            return {id, left, right, height, width, center: y + height / 2,
                    visibleHeight: parseFloat(skin.height), radius: getComputedStyle(button).borderRadius,
                    inside: left >= toolbar.left && right <= toolbar.right + 1}
        }).filter(b => b.width)
    }""")
    for i, button in enumerate(geometry):
        assert button['inside'] and button['width'] >= 44 and button['height'] >= 44, geometry
        assert abs(button['center'] - geometry[0]['center']) <= 1, geometry
        if i:
            assert button['left'] >= geometry[i - 1]['right'], geometry
        if button['id'] in ('age-trigger', 'thinking-toggle-btn'):
            assert 28 <= button['visibleHeight'] <= 32, button
    send = geometry[-1]
    assert send['radius'] == '50%' and send['height'] == send['width'], send


def check_composer(page, width):
    field = page.locator('#user-input')
    field.fill('第一行')
    check_toolbar(page)
    field.press('Shift+Enter')
    field.press_sequentially('second')
    expect(field).to_have_value('第一行\nsecond')
    field.dispatch_event('keydown', {'key': 'Enter', 'isComposing': True})
    expect(field).to_have_value('第一行\nsecond')

    if width < 860:
        page.evaluate("""() => {
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: 320 });
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
        assert page.locator('#input-area').bounding_box()['y'] < 245
        assert page.locator('#send-btn').evaluate('el => el.getBoundingClientRect().bottom') < 321
        assert field.input_value() == '第一行\nsecond'
        page.evaluate("""() => {
          delete visualViewport.height;
          visualViewport.dispatchEvent(new Event('resize'));
        }""")
    field.press('Enter')
    expect(page.locator('.message-content').last).to_contain_text('欢迎来海大')
    expect(field).to_have_value('')
    assert page.locator('#chat-window').evaluate('el => el.getBoundingClientRect().bottom') <= (
        page.locator('#input-area').bounding_box()['y'] + 1
    )


def exercise(browser, base, width, height, compact):
    page = browser.new_page(
        viewport={'width': width, 'height': height}, has_touch=compact, is_mobile=compact,
    )
    page.set_default_timeout(6000)
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    page.route('https://**/*', lambda route: route.abort())
    page.route('**/api/chat', mock_chat)
    if width == 390:
        logo_request = []
        page.route('**/images/logo.png', lambda route: logo_request.append(route), times=1)
        page.goto(base, wait_until='domcontentloaded')
        page.locator('#hamburger-btn').tap()
        expect(page.locator('#sidebar-close')).to_be_visible()
        page.locator('#sidebar-close').tap()
        assert len(logo_request) == 1
        logo_request[0].continue_()
    else:
        page.goto(base)
    if not compact:
        expect(page.locator('#history-empty')).to_be_visible()
        footer = page.locator('.assistant-sidebar .sidebar-footer')
        footer.scroll_into_view_if_needed()
        expect(footer).to_be_in_viewport(ratio=.99)
        assert page.locator('.assistant-sidebar').evaluate(
            "el => el.scrollHeight <= el.clientHeight || getComputedStyle(el).overflowY === 'auto'")
    expect(page.locator('#welcome-page')).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth') == width
    cards = page.locator('.welcome-links').bounding_box()
    composer = page.locator('.input-wrapper').bounding_box()
    assert abs(cards['x'] - composer['x']) < 2 and abs(cards['width'] - composer['width']) < 2
    last_prompt = page.locator('.quick-prompt-card').last.bounding_box()
    assert last_prompt['y'] + last_prompt['height'] <= page.locator('#input-area').bounding_box()['y']

    check_toolbar(page)
    age = page.locator('#age-trigger')
    age.click()
    expect(age).to_have_attribute('aria-expanded', 'true')
    expect(page.locator('[data-value="high_school"]')).to_be_focused()
    page.keyboard.press('Enter')
    popup = page.locator('#subject-popup')
    expect(popup).to_be_visible()
    assert popup.bounding_box()['x'] >= 0
    assert popup.bounding_box()['x'] + popup.bounding_box()['width'] <= width
    for subject in ['历史', '化学', '物理']:
        page.locator(f'[data-subject="{subject}"]').click()
    expect(page.locator('#subject-confirm')).to_be_enabled()
    page.locator('#subject-confirm').press('Enter')
    expect(age).to_be_focused()
    expect(age).to_have_accessible_name('高中阶段，历史、化学、物理')
    age.press('Enter')
    page.keyboard.press('Escape')
    expect(age).to_have_attribute('aria-expanded', 'false')

    # Reopening the selector must not commit an edit that was later dismissed.
    page.locator('#more-btn').click()
    expect(page.locator('#more-menu')).to_be_visible()
    age.click()
    expect(page.locator('#more-menu')).to_be_hidden()
    page.locator('[data-value="high_school"]').click()
    expect(page.locator('[data-subject="历史"]')).to_be_focused()
    page.locator('[data-subject="物理"]').click()
    page.locator('[data-subject="政治"]').click()
    page.keyboard.press('Escape')
    expect(age).to_have_accessible_name('高中阶段，历史、化学、物理')
    age.click()
    page.locator('[data-value="high_school"]').click()
    expect(page.locator('[data-subject="物理"]')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('[data-subject="政治"]')).to_be_disabled()
    page.keyboard.press('Escape')

    check_composer(page, width)
    drawer = page.locator('#sidebar')
    opener = page.locator('#hamburger-btn')
    if compact:
        expect(drawer).to_be_hidden()
        opener.tap()
        expect(drawer).to_have_attribute('aria-modal', 'true')
        expect(page.locator('#sidebar-close')).to_be_focused()
        assert page.locator('#main-content').evaluate('el => el.inert')
        page.keyboard.press('Escape')
        expect(opener).to_be_focused()
        expect(opener).to_have_attribute('aria-expanded', 'false')
        page.locator('#mobile-new-chat-btn').tap()
        expect(page.locator('#welcome-page')).to_be_visible()
        opener.tap()
    else:
        page.locator('#new-chat-btn').click()

    assert page.locator('#sidebar .user-avatar').evaluate('el => getComputedStyle(el).borderRadius') == '50%'
    previous = page.locator('.history-item-content').first
    expect(previous).to_be_visible()
    previous.focus()
    previous.press('Enter')
    expect(page.locator('.message-content').last).to_contain_text('欢迎来海大')
    if compact:
        expect(opener).to_have_attribute('aria-expanded', 'false')
        opener.tap()

    tour = page.locator('#tour-link')
    tour.click()
    expect(page.locator('#grade-modal')).to_be_visible()
    page.go_back()
    expect(page.locator('#main-content')).to_be_visible()
    expect(page.locator('.message-content').last).to_contain_text('欢迎来海大')
    page.go_forward()
    expect(page.locator('#grade-modal')).to_be_visible()
    page.get_by_role('button', name='关闭学段选择').click()
    page.locator('#tour-back-btn').click()
    expect(page.locator('#main-content')).to_be_visible()
    expect(page).to_have_url(base.rstrip('/') + '/')

    page.locator('#mobile-new-chat-btn' if compact else '#new-chat-btn').click()
    shortcut = page.get_by_role('link', name='校园导游', exact=True)
    shortcut.click()
    expect(page.locator('#grade-modal')).to_be_visible()
    page.get_by_role('button', name='关闭学段选择').click()
    page.locator('#tour-back-btn').click()
    expect(shortcut).to_be_focused()

    if compact:
        opener.tap()
    page.locator('#video-nav').click()
    expect(page.get_by_role('dialog', name='中国海洋大学宣传片')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#video-modal')).to_be_hidden()
    expect(opener if compact else page.locator('#video-nav')).to_be_focused()

    for path, heading in [('resources.html', '研学资源'), ('contact.html', '联系我们')]:
        if compact:
            opener.tap()
        page.locator(f'#sidebar a[href="{path}"]').click()
        expect(page.get_by_role('heading', name=heading, exact=True)).to_be_visible()
        # Desktop WebKit reserves part of the viewport for a vertical scrollbar.
        assert page.evaluate('document.documentElement.scrollWidth === document.documentElement.clientWidth')
        expect(page.get_by_text(re.compile(r'AI[ ]*(浏览器|创作)'))).to_have_count(0)
        page.locator('.secondary-back').click()
        expect(page.locator('#welcome-page')).to_be_visible()

    page.get_by_role('link', name='景点地图', exact=True).click()
    expect(page.get_by_role('heading', name='校园地图', exact=True)).to_be_visible()
    page.get_by_role('link', name='开始研学').click()
    expect(page.locator('#grade-modal')).to_be_visible()
    page.get_by_role('button', name='关闭学段选择').click()
    page.locator('#tour-back-btn').click()
    expect(page).to_have_url(base + '/map.html')
    page.go_back()
    expect(page.locator('#welcome-page')).to_be_visible()
    page.go_forward()
    expect(page).to_have_url(base + '/map.html')
    page.locator('.secondary-back').click()
    expect(page.locator('#welcome-page')).to_be_visible()

    assert not errors, errors
    page.close()
    print(f'{width}x{height} passed')


def classroom(browser, base):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    page.route('https://**/*', lambda route: route.abort())
    page.route('**/api/campus/accounts', lambda route: route.fulfill(json={'accounts': []}))
    student = {'id': 'mock-student', 'role': 'classroom', 'name': '测试学生', 'class_name': '测试班'}
    classroom_state = {
        'me': student,
        'students': [student],
        'courses': [{
            'id': 3, 'title': '鱼山观察课', 'task': '观察校园建筑', 'stage': 'open',
            'route': 'classic', 'date': '2026-12-13', 'start_time': '09:00',
        }],
        'entries': [{'course': 3, 'student': student['id'], 'status': 'present', 'work': '', 'feedback': ''}],
        'visits': [], 'orders': [], 'incidents': [], 'materials': [], 'milestones': [],
    }
    page.route('**/api/campus/login?state=1', lambda route: route.fulfill(json={
        'role': 'classroom', 'token': 'test-session', 'state': classroom_state,
    }))
    page.route('**/api/campus/state', lambda route: route.fulfill(json=classroom_state))
    page.goto(base)
    page.locator('#hamburger-btn').tap()
    page.locator('#classroom-link').tap()
    expect(page.get_by_role('heading', name=re.compile(r'登录学生端|学生端登录'))).to_be_visible()
    page.get_by_label('账号').fill('test-student')
    page.get_by_label('密码', exact=True).fill('test-password')
    page.get_by_role('button', name='登录', exact=True).click()
    expect(page.get_by_role('heading', name='我的研学', exact=True)).to_be_visible()
    page.locator('main a[href="/classroom/work/3/mock-student"]').click()
    page.get_by_role('link', name='带着任务问小探').click()
    expect(page.locator('#user-input')).to_have_value(re.compile(r'鱼山观察课.*观察校园建筑'))
    expect(page.locator('#age-display')).to_have_text('初中阶段')
    page.locator('#hamburger-btn').tap()
    workshop = page.locator('#classroom-link')
    expect(workshop).to_have_attribute('href', '/classroom/work/3/mock-student')
    workshop.tap()
    expect(page.get_by_role('heading', name='测试学生的研学手记')).to_be_visible()

    pending = []

    def hold_assignment_state(route):
        if '?assignment=3' in route.request.frame.url:
            pending.append(route)
        else:
            route.fallback()

    page.route('**/api/campus/state', hold_assignment_state)
    with page.expect_request(lambda request: request.url.endswith('/api/campus/state')
                             and '?assignment=3' in request.frame.url):
        page.get_by_role('link', name='带着任务问小探').click()
    field = page.locator('#user-input')
    field.fill('我想先记下刚才看到的建筑细节')
    assert len(pending) == 1
    pending[0].fulfill(json=classroom_state)
    page.locator('#hamburger-btn').tap()
    expect(workshop).to_have_attribute('href', '/classroom/work/3/mock-student')
    expect(field).to_have_value('我想先记下刚才看到的建筑细节')
    workshop.tap()
    expect(page.get_by_role('heading', name='测试学生的研学手记')).to_be_visible()

    page.unroute('**/api/campus/state', hold_assignment_state)
    page.get_by_role('link', name='带着任务问小探').click()
    expect(workshop).to_have_attribute('href', '/classroom/work/3/mock-student')
    page.route('**/api/campus/state', lambda route: route.fulfill(status=401, json={'error': '已失效'}))
    page.evaluate("""() => {
      sessionStorage.setItem('yx.session.classroom', 'expired-test-session');
      document.dispatchEvent(new Event('visibilitychange'));
    }""")
    expect(workshop).to_have_attribute('href', '/classroom')
    expect(page.locator('.welcome-links [data-classroom-link]')).to_have_attribute('href', '/classroom')
    page.close()
    print('classroom login and assignment navigation passed')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base', help='Existing isolated Flask origin')
    parser.add_argument('--webkit', action='store_true')
    args = parser.parse_args()
    logging.getLogger('werkzeug').setLevel(logging.ERROR)
    server = None
    base = args.base
    if not base:
        app = create_app({'TESTING': True, 'API_KEY': '', 'AMAP_WEB_KEY': ''})
        server = make_server('127.0.0.1', 0, app, threaded=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        base = f'http://127.0.0.1:{server.server_port}'
    try:
        with sync_playwright() as playwright:
            engine = playwright.webkit if args.webkit else playwright.chromium
            browser = engine.launch()
            for size in SIZES:
                exercise(browser, base, *size)
            classroom(browser, base)
            browser.close()
    finally:
        if server:
            server.shutdown()


if __name__ == '__main__':
    main()

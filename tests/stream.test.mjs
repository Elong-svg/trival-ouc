import test from 'node:test';
import assert from 'node:assert/strict';
import { chatEvents, messagePayload, restoreReply } from '../static/js/chat-api.js';
import { SPOTS, ROUTES, CATEGORY_CONFIG } from '../static/js/tour-data.js';

test('split UTF-8, CRLF and final frame without newline', async t => {
  const bytes = new TextEncoder().encode('data: {"content":"鱼山"}\r\n\r\ndata: {"done":true}');
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }
  })));
  const events = await Array.fromAsync(chatEvents({}, new AbortController().signal));
  assert.deepEqual(events, [{ content: '鱼山' }, { done: true }]);
});

test('EOF before done is a failed request', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('data: {"content":"partial"}\n'));
  await assert.rejects(Array.fromAsync(chatEvents({}, new AbortController().signal)), /中断/);
});

test('pass only public chat fields across split SSE events', async t => {
  const output = ': keep-alive\r\rdata: {"thinking_start":true,"reasoning":"内部草稿"}\r\r' +
    'data: {"reasoning":"内部补充"}\r\rdata: {"content":"正文",\r' +
    'data: "analysis":"内部提示"}\r\rdata: {"done":true,"repeated":true,' +
    '"full_content":"正文","full_reasoning":"内部草稿"}\r\r';
  t.mock.method(globalThis, 'fetch', async () => new Response(output));
  assert.deepEqual(await Array.fromAsync(chatEvents({}, new AbortController().signal)), [
    { thinking_start: true }, { content: '正文' }, { done: true, repeated: true, full_content: '正文' }
  ]);
});

test('stop cuts off a pending read even if cancellation cleanup is slow', async t => {
  const cancelled = t.mock.fn(() => new Promise(() => {}));
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"content":"部分正文"}\n\n'));
    },
    cancel: cancelled
  })));
  const controller = new AbortController();
  const events = chatEvents({}, controller.signal);
  assert.deepEqual(await events.next(), { value: { content: '部分正文' }, done: false });
  const next = events.next();
  controller.abort();
  await assert.rejects(next, { name: 'AbortError' });
  assert.equal(cancelled.mock.callCount(), 1);
});

test('old history restores only the answer and preserves literal code examples', () => {
  const fence = '`'.repeat(3);
  const code = '`<think>` 和\n\n' + fence + 'xml\n<analysis>代码</analysis>\n' + fence;
  const restored = restoreReply({ role: 'assistant', feedback: 'like', reasoning: '旧分析',
    content: '<thinking>内部草稿</thinking>正文。' + code + '\n<think>未结束的旧草稿' });
  assert.deepEqual(restored, { role: 'assistant', feedback: 'like', content: '正文。' + code + '\n' });
  assert.equal(messagePayload([restored, { role: 'user', content: '追问' }])[0].role, 'user');
});

test('old unmatched closing tags do not publish a draft or change student text', () => {
  const content = '隐藏段</think>正式答复，代码为 `</think>`。';
  assert.equal(restoreReply({role:'assistant',content}).content, '正式答复，代码为 `</think>`。');
  assert.equal(restoreReply({role:'user',content}).content, content);
});

test('history markup keeps valid code fences and ignores delimiters in hidden reasoning', () => {
  const saved = { role: 'assistant', reasoning_content: '私密字段', analysis: '另一私密字段',
    content: '例子 \\` 普通标记<analysis>\n```\n隐私\n</analysis>公开。\n\n' +
      '~~~xml\n<think>代码示例</think>\n~~~~\n<reasoning>末尾隐私</reasoning>完成。\n\n' +
      '    <thinking>另一示例</thinking>' };
  assert.deepEqual(restoreReply(saved), { role: 'assistant',
    content: '例子 \\` 普通标记公开。\n\n~~~xml\n<think>代码示例</think>\n~~~~\n完成。\n\n' +
      '    <thinking>另一示例</thinking>' });
  assert.deepEqual(messagePayload([{ role: 'user', content: '旧问题' }, saved,
    { role: 'assistant', content: '<think>只有内部思考</think>' }, { role: 'user', content: '新问题' }]), [
    { role: 'user', content: '旧问题' }, restoreReply(saved), { role: 'user', content: '新问题' }
  ]);
});

test('history stays local, current attachments reach the provider', () => {
  const messages = messagePayload([
    { role: 'user', content: '旧', images: [{ base64: 'old' }] },
    { role: 'assistant', content: '答', reasoning: 'local' },
    { role: 'user', content: '新', images: [{ base64: 'new' }], files: [{filename:'a', content:'文档'}] }
  ]);
  assert.deepEqual(messages[0], { role: 'user', content: '旧' });
  assert.deepEqual(messages[1], { role: 'assistant', content: '答' });
  assert.equal(messages[2].content[0].image_url.url, 'new');
  assert.match(messages[2].content[1].text, /文档/);
});

test('all routes point to known spots with tasks and a category', () => {
  for (const route of ROUTES) {
    for (const id of route.spotIds) {
      assert.equal(SPOTS[id].id, id);
      assert.ok(SPOTS[id].tasks.length);
      assert.ok(CATEGORY_CONFIG[SPOTS[id].category]);
    }
  }
});

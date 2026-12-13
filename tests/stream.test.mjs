import test from 'node:test';
import assert from 'node:assert/strict';
import { chatEvents, messagePayload } from '../static/js/chat-api.js';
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

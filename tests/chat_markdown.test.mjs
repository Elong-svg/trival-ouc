import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../static/js/markdown.js';
import { chatEvents, messagePayload } from '../static/js/chat-api.js';

test('Chinese emphasis renders around full-width punctuation and fenced text stays literal', () => {
  const fence = String.fromCharCode(96).repeat(3);
  const text = [
    '## 鱼山',
    '把**观察结果（两项）**写下来。',
    fence + 'text', '## 代码保留标题符号', fence,
    '| 位置 | 任务 |', '| - | - |', '| 鱼山 | 找到路标 |'
  ].join('\n\n');
  const html = renderMarkdown(text.replaceAll('\n\n|', '\n|'));
  assert.match(html, /<h2>鱼山<\/h2>/);
  assert.match(html, /<strong>观察结果（两项）<\/strong>写下来/);
  assert.match(html, /<pre[^>]*><code>\s*## 代码保留标题符号/);
  assert.match(html, /class="markdown-table"/);
});

test('untrusted raw HTML stays text and remote image embeds leave their descriptions', () => {
  const html = renderMarkdown('<mark>文字</mark>\n\n![校园地图](https://example.invalid/map.jpg)\n\n' +
    '[外部链接](https://www.ouc.edu.cn/)\n\n[站内资料](/resources.html)\n\n![页内资料](/images/logo.png)');
  assert.match(html, /&lt;mark&gt;文字&lt;\/mark&gt;/);
  assert.match(html, /<p>校园地图<\/p>/);
  assert.match(html, /href="https:\/\/www[.]ouc[.]edu[.]cn\/" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, /href="\/resources.html"/);
  assert.match(html, /<img src="\/images\/logo[.]png"/);
});

test('multiline SSE data, comments and split UTF-8 survive network chunking', async t => {
  const source = ': keepalive\r\n\r\ndata: {\r\ndata: "content": "鱼山"\r\ndata: }\r\n\r\ndata: {"done":true}';
  const bytes = new TextEncoder().encode(source);
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    }
  })));
  const events = await Array.fromAsync(chatEvents({}, new AbortController().signal));
  assert.deepEqual(events, [{ content: '鱼山' }, { done: true }]);
});

test('unfinished replies stay in the UI without becoming model answers in the next request', () => {
  const request = messagePayload([
    { role: 'user', content: '上一问' },
    { role: 'assistant', content: '不完整内容', status: 'stopped' },
    { role: 'user', content: '下一问' }
  ]);
  assert.deepEqual(request, [{ role: 'user', content: '上一问' }, { role: 'user', content: '下一问' }]);
});

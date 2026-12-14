import CONFIG from './config.js';

// SSE events and UTF-8 characters can span any number of network chunks.
export async function* chatEvents(payload, signal) {
  let response;
  try {
    response = await fetch(CONFIG.API_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload), signal
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error('无法连接小探，请检查网络后重试');
  }

  if (!response.ok) {
    const info = await response.json().catch(() => null);
    throw new Error(info?.error || 'AI 服务暂时不可用，请稍后重试');
  }
  if (!response.body) throw new Error('未收到回复，请重试');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data = [];
  let cancelling = false;
  const cancel = () => {
    if (cancelling) return;
    cancelling = true;
    void reader.cancel(signal.reason).catch(() => {});
  };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      let chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        if (signal.aborted) throw error;
        throw new Error('AI 回复中断，请重试');
      }
      const { done, value } = chunk;
      signal.throwIfAborted();
      buffer += decoder.decode(value, { stream: !done });
      const trailingCR = !done && buffer.endsWith('\r');
      const lines = (trailingCR ? buffer.slice(0, -1) : buffer).split(/\r\n|[\r\n]/);
      buffer = done ? '' : lines.pop() + (trailingCR ? '\r' : '');
      if (done) lines.push('');
      for (const line of lines) {
        if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
        if (line || !data.length) continue;

        let event;
        try {
          event = JSON.parse(data.join('\n'));
          if (!event || typeof event !== 'object' || Array.isArray(event)) throw new Error();
        } catch {
          throw new Error('收到的回复格式有误，请重试');
        }
        data = [];
        if (event.error) throw new Error(event.error);
        const visible = {};
        for (const key of ['content', 'full_content']) {
          if (typeof event[key] === 'string') visible[key] = event[key];
        }
        for (const key of ['thinking_start', 'thinking_end', 'done', 'truncated', 'repeated']) {
          if (event[key] === true) visible[key] = true;
        }
        signal.throwIfAborted();
        if (Object.keys(visible).length) yield visible;
        if (visible.done) return;
      }
      if (done) throw new Error('AI 回复中断，请重试');
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

const thoughtFields = ['reasoning', 'full_reasoning', 'reasoning_content', 'thinking', 'analysis'];
const thoughtTag = /<(\/?)(think|thinking|reasoning|analysis)\s*>/i;
const fencedCode = /^ {0,3}(?<fence>(?<marker>[`~])\k<marker>{2,})(?!\k<marker>)(?:(?<=~)[^\r\n]*|[^`\r\n]*)\r?\n[\s\S]*?(?:^ {0,3}\k<fence>\k<marker>*[ \t]*\r?$|(?![\s\S]))/m;
const indentedCode = /(?:(?<![\s\S])|\n[ \t]*\n)(?: {4}| {0,3}\t)[^\n]*(?:\n(?:[ \t]*\n)*(?: {4}| {0,3}\t)[^\n]*)*/;
const inlineCode = /(?<![\\`])(?:\\\\)*(?<inline>`+)(?!`)(?:(?!\r?\n[ \t]*\r?\n)[\s\S])*?(?<!`)\k<inline>(?!`)/;

// Earlier releases could save raw reasoning or inline provider tags in a reply.
export function restoreReply(message) {
  if (message.role !== 'assistant') return message;
  const answer = { ...message };
  const original = message.content;
  if (typeof original === 'string' && thoughtTag.test(original)) {
    const thoughts = [];
    const tags = new RegExp(thoughtTag, 'gi');
    const codeOrTag = new RegExp([fencedCode.source, indentedCode.source, inlineCode.source, thoughtTag.source].join('|'), 'gim');
    let at = 0;
    let clean = '';
    while (at < original.length) {
      const matcher = thoughts.length ? tags : codeOrTag;
      matcher.lastIndex = at;
      const match = matcher.exec(original);
      if (!match) break;
      if (!thoughts.length) clean += original.slice(at, match.index);
      const [closing, name] = match.slice(-2);
      if (!name) {
        clean += match[0];
      } else if (closing) {
        // Some old replies lost the opening delimiter but retained the closing one.
        if (!thoughts.length) clean = '';
        else if (thoughts.at(-1) === name.toLowerCase()) thoughts.pop();
      } else {
        thoughts.push(name.toLowerCase());
      }
      at = match.index + match[0].length;
    }
    answer.content = clean + (thoughts.length ? '' : original.slice(at));
  }
  for (const field of thoughtFields) delete answer[field];
  return thoughtFields.some(field => field in message) || answer.content !== original ? answer : message;
}

// Keep attachments in local history. Send binary data only for the current turn.
export function messagePayload(messages) {
  const recent = messages.filter(message => !message.status &&
    (message.role === 'user' || message.role === 'assistant')).slice(-10).map(restoreReply)
    .filter(message => message.role === 'user' || message.content?.trim());
  if (recent[0]?.role === 'assistant') recent.shift();
  return recent.map(({ role, content, images = [], files = [] }, i) => {
    if (i !== recent.length - 1 || (!images.length && !files.length)) {
      return { role, content: content || '请解读附件' };
    }
    const parts = images.map(img => ({ type: 'image_url', image_url: { url: img.base64 } }));
    for (const file of files) {
      parts.push({ type: 'text', text: '\n--- ' + file.filename + ' ---\n' + file.content + '\n--- 文件内容结束 ---\n' });
    }
    if (content) parts.push({ type: 'text', text: content });
    return { role, content: parts };
  });
}

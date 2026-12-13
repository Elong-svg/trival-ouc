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
  try {
    while (true) {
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
      const lines = buffer.split('\n');
      buffer = done ? '' : lines.pop();
      if (done) lines.push('');
      for (const raw of lines) {
        const line = raw.replace(/\r$/, '');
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
        yield event;
        if (event.done) return;
      }
      if (done) throw new Error('AI 回复中断，请重试');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Keep attachments in local history. Send binary data only for the current turn.
export function messagePayload(messages) {
  const recent = messages.filter(message =>
    (message.role === 'user' || message.role === 'assistant') && !message.status).slice(-10);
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

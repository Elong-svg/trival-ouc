import { chatEvents } from './chat-api.js';
import { renderMarkdown } from './markdown.js';
import { stopSpeech, toggleSpeech, tourSpeakLabel } from './speech.js';
import CONFIG from './config.js';
import { SPOTS } from './tour-data.js';

const GRADE_PROMPT_KEY = { primary_1_3: 'primary', primary_4_6: 'primary', middle_school: 'middle', high_school: 'high' };

export class TourChat {
  constructor() {
    this.messages = [];
    this.isWaiting = false;
    this.currentSpot = null;
    this.gradeGroup = null;
  }

  init(gradeGroup) { this.gradeGroup = gradeGroup; }

  requestSpotExplanation(spotId, messagesContainer, onSuccess) {
    const spot = SPOTS[spotId];
    if (!spot) return;
    this.cancel();
    this.currentSpot = spot;
    const ageConfig = CONFIG.AGE_GROUP_CONFIG[this.gradeGroup];
    const gradeKey = GRADE_PROMPT_KEY[this.gradeGroup] || 'middle';

    const systemPrompt = `${CONFIG.SYSTEM_PROMPT}\n\n你现在正在带用户参观【${spot.name}】。\n${spot.shortDesc}\n\n${spot.studyHighlights ? '研学亮点：' + spot.studyHighlights : ''}${spot.relatedSubjects ? '\n关联科目：' + spot.relatedSubjects.join('、') : ''}\n\n请生成一段生动有趣的景点讲解。\n\n${spot.aiPrompt ? '讲解方向参考：' + spot.aiPrompt[gradeKey] : ''}\n\n风格要求: ${ageConfig.style}\n语调: ${ageConfig.tone}\n长度: ${ageConfig.length}`;

    this.messages = [{ role: 'system', content: systemPrompt }];
    return this._sendQuestion(`请给我讲解一下${spot.name}`, messagesContainer, onSuccess);
  }

  sendFollowup(question, messagesContainer) {
    if (!this.currentSpot || this.isWaiting) return;
    return this._sendQuestion(question, messagesContainer);
  }

  _sendQuestion(question, messagesContainer, onSuccess) {
    messagesContainer.querySelector('.tour-retry')?.remove();
    this._appendMessage('user', question, messagesContainer);
    const reply = this._appendMessage('assistant', '', messagesContainer);
    reply.addEventListener('click', event => {
      const button = event.target.closest('.markdown-copy');
      if (button) void this._copyCode(button);
    });
    return this._callAPI(messagesContainer, reply, { role: 'user', content: question }, onSuccess);
  }

  cancel() {
    this.controller?.abort();
    this.controller = null;
    this.isWaiting = false;
    stopSpeech();
  }

  async _callAPI(container, reply, question, onSuccess) {
    const controller = new AbortController();
    this.controller = controller;
    this.isWaiting = true;
    const body = reply.firstElementChild;
    reply.replaceChildren(body);
    body.textContent = '小探正在准备回复…';
    body.setAttribute('aria-busy', 'true');
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'retry-btn';
    stop.textContent = '停止生成';
    let stopped = false;
    stop.onclick = () => {
      stopped = true;
      controller.abort();
    };
    reply.append(stop);
    let content = '';
    let truncated = false;
    let repeated = false;
    try {
      const payload = { messages: [...this.messages, question], age_group: this.gradeGroup, enable_thinking: false };
      for await (const event of chatEvents(payload, controller.signal)) {
        controller.signal.throwIfAborted();
        const previous = content;
        if (event.content) content += event.content;
        if (event.done) {
          content = event.full_content ?? content;
          truncated = event.truncated === true;
          repeated = event.repeated === true;
        }
        if (content !== previous) body.innerHTML = renderMarkdown(content);
        container.scrollTop = container.scrollHeight;
      }
      controller.signal.throwIfAborted();
      if (!content.trim()) throw new Error('未收到有效回复，请重试');
      this.messages.push(question, { role: 'assistant', content });
      if (repeated) this._showStatus(reply, '已停止重复生成，可以继续提问。');
      else if (truncated) this._showStatus(reply, '回复达到长度上限，可以继续提问。');
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tour-tts-btn';
      button.innerHTML = tourSpeakLabel;
      button.setAttribute('aria-pressed', 'false');
      button.onclick = () => toggleSpeech(body.innerText.replace(/^复制代码$|^已复制$|^请手动复制$/gm, ''),
        button, () => { button.textContent = '朗读失败，点击重试'; }, { plainText: true });
      reply.appendChild(button);
      onSuccess?.();
      return true;
    } catch (error) {
      if (controller.signal.aborted && !stopped) {
        reply.remove();
      } else {
        if (!content) body.textContent = '';
        const reason = stopped ? '已停止生成' : error.message?.replace(/，请重试[。！]?$/, '') || '暂时无法完成回复';
        const status = this._showStatus(reply, reason);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'retry-btn tour-retry';
        retry.textContent = '重试';
        retry.onclick = () => {
          if (!this.isWaiting) void this._callAPI(container, reply, question, onSuccess);
        };
        status.append(retry);
      }
    } finally {
      stop.remove();
      body.removeAttribute('aria-busy');
      if (this.controller === controller) {
        this.controller = null;
        this.isWaiting = false;
        container.scrollTop = container.scrollHeight;
      }
    }
  }

  _showStatus(reply, message) {
    const status = document.createElement('div');
    status.className = 'tour-generation-status';
    const text = document.createElement('span');
    text.setAttribute('role', 'status');
    text.textContent = message;
    status.append(text);
    reply.append(status);
    return status;
  }

  async _copyCode(button) {
    const code = button.closest('.markdown-code').querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
    } catch {
      const selection = window.getSelection();
      selection?.selectAllChildren(code);
      let copied = false;
      try { copied = document.execCommand('copy'); } catch { /* the code stays selected */ }
      if (!copied) {
        button.textContent = '请手动复制';
        return;
      }
      selection?.removeAllRanges();
    }
    button.textContent = '已复制';
    button.classList.add('copied');
    setTimeout(() => {
      button.textContent = '复制代码';
      button.classList.remove('copied');
    }, 1500);
  }

  _appendMessage(role, content, container) {
    const el = document.createElement('div');
    el.className = `tour-msg tour-msg-${role}`;
    if (role === 'user') el.textContent = content;
    else {
      const body = document.createElement('div');
      body.className = 'tour-msg-content markdown-body';
      body.textContent = content;
      el.appendChild(body);
    }
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
    return el;
  }
}

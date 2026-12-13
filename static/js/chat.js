import { buildPrompt } from './prompt.js';
import { chatEvents, messagePayload } from './chat-api.js';
import { stopSpeech, toggleSpeech } from './speech.js';
import { escapeHtml } from './utils.js';
import { isChatImage } from './attachments.js';
import storage from './storage.js';
import { renderMarkdown } from './markdown.js';
import sidebar from './sidebar.js';

const CLASSROOM_SESSION = 'yx.session.classroom';

const actions = {
  regenerate: ['重新生成', '<path d="M2 8a6 6 0 0 1 10.5-4M14 8a6 6 0 0 1-10.5 4M12 2v4H8m-4 8v-4h4"/>'],
  copy: ['复制', '<rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2h-6A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5"/>'],
  speak: ['语音朗读', '<path d="M3 6v4h3l4 4V2L6 6H3zm8.5-.5a3 3 0 0 1 0 5M13 4a5 5 0 0 1 0 8"/>'],
  like: ['有帮助', '<path d="M4 6v7h2V6H4zm2 0 1-4h1a1 1 0 0 1 1 1v3h4a1 1 0 0 1 1 1l-1 5a1 1 0 0 1-1 1H6"/>'],
  dislike: ['没帮助', '<path d="M4 10V3h2v7H4zm2 0 1 4h1a1 1 0 0 0 1-1v-3h4a1 1 0 0 0 1-1l-1-5a1 1 0 0 0-1-1H6"/>'],
  share: ['分享', '<path d="M8 11V2M5 5l3-3 3 3M5 7H3v7h10V7h-2"/>'],
  edit: ['编辑后重发', '<path d="m11.5 2.5 2 2L5 13H3v-2l8.5-8.5z"/>']
};

function actionButton(action, message) {
  const [label, icon] = actions[action];
  const selected = message.feedback === action;
  const press = ['speak', 'like', 'dislike'].includes(action) ? ' aria-pressed="' + selected + '"' : '';
  const data = ['copy', 'share', 'edit'].includes(action) ? ' data-content="' + escapeHtml(message.content) + '"' : '';
  return '<button type="button" class="action-btn ' + action + '-btn' + (selected ? ' active' : '') +
    '" data-action="' + action + '" aria-label="' + label + '" title="' + label + '"' + press + data + '>' +
    '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
    icon + '</svg></button>';
}

class ChatManager {
  constructor() {
    this.currentConversationId = null;
    this.messages = [];
    this.isWaiting = false;
    this.abortController = null;
    this.historyReady = false;
    this.historyWritable = false;
    this.historyUnsaved = false;
    this.chatWindow = document.getElementById('chat-window');
    this.welcomePage = document.getElementById('welcome-page');
    this.userInput = document.getElementById('user-input');
  }

  init(composer) {
    this.composer = composer;
    window.addEventListener('newChat', () => this.handleNewChat());
    window.addEventListener('loadConversation', (event) => this.handleLoadConversation(event));
    this.chatWindow.addEventListener('click', (event) => this.handleMessageAction(event));
    window.addEventListener('pagehide', (event) => {
      if (event.persisted && this.historyToken) this.hideHistory(true);
    });
    window.addEventListener('pageshow', (event) => {
      if (event.persisted) void this.initHistory({ restored: true });
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.historyReady && (this.historyToken || sessionStorage.getItem(CLASSROOM_SESSION))) {
        void this.initHistory();
      }
    });
    window.addEventListener('storage', (event) => {
      if (event.storageArea === sessionStorage && (event.key === CLASSROOM_SESSION || event.key === null)) {
        void this.initHistory();
      }
    });
  }

  async initHistory({ restored = false } = {}) {
    const token = sessionStorage.getItem(CLASSROOM_SESSION);
    const hadHistory = this.historyToken !== undefined;
    const changedToken = hadHistory && this.historyToken !== token;
    const sameStudent = token && !changedToken && typeof storage.historyAccount === 'string';
    const controller = new AbortController();
    this.historyController?.abort();
    this.historyController = controller;
    this.historyReady = Boolean(sameStudent);
    this.historyWritable = false;
    if (changedToken) {
      this.clearHistory();
      window.dispatchEvent(new CustomEvent('classroomIdentityChange', { detail: null }));
    }
    if (restored && sameStudent) this.hideHistory(true);

    let state = null;
    let rejected = false;
    if (token) {
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch('/api/campus/state', {
          headers: { Authorization: 'Bearer ' + token },
          signal: controller.signal
        });
        rejected = response.status === 401 || response.status === 403;
        if (response.ok) {
          const data = await response.json();
          if (data?.me?.role === 'classroom' && typeof data.me.id === 'string' && data.me.id) state = data;
          else rejected = true;
        }
      } catch {
        // The chat remains usable without writing account data to personal history.
      } finally {
        clearTimeout(timeout);
      }
    }
    if (this.historyController !== controller) return null;
    if (sessionStorage.getItem(CLASSROOM_SESSION) !== token) return this.initHistory();

    let account = null;
    if (state) account = state.me.id;
    else if (token && !rejected) account = sameStudent ? storage.historyAccount : undefined;
    const changedAccount = hadHistory && account !== storage.historyAccount;
    if (changedAccount && !changedToken) this.clearHistory();
    if (rejected) sessionStorage.removeItem(CLASSROOM_SESSION);
    this.historyToken = rejected ? null : token;
    storage.setHistoryAccount(account);
    this.historyReady = true;
    this.historyWritable = Boolean(state) || !token || rejected;
    this.hideHistory(false);
    if (this.historyWritable && this.historyUnsaved) void this.saveCurrentConversation();
    else void sidebar.loadHistoryList();
    if (changedAccount || changedToken) {
      window.dispatchEvent(new CustomEvent('classroomIdentityChange', { detail: state }));
    }
    if (token && !rejected && !state) this.showToast('课堂身份暂时无法验证，当前对话暂不保存');
    return state;
  }

  clearHistory() {
    this.keepInterruptedReply = null;
    this.handleNewChat();
    sidebar.resetHistoryScope();
    storage.setHistoryAccount(undefined);
  }

  hideHistory(hidden) {
    if (hidden) document.querySelector('.image-modal[open]')?.close();
    for (const part of [this.chatWindow, this.userInput.closest('.input-area'), sidebar.historyList]) {
      if (!part) continue;
      part.inert = hidden;
      part.style.visibility = hidden ? 'hidden' : '';
    }
  }

  handleMessageAction(event) {
    const button = event.target.closest('button');
    const row = button?.closest('.chat-message');
    if (!row) return;
    const index = Number(row.dataset.index);
    const message = this.messages[index];
    switch (button.dataset.action) {
      case 'edit':
        if (this.composer.attachments.pending) {
          this.showToast('请等待附件处理完成');
        } else {
          this.userInput.value = message.content;
          this.composer.attachments.restore(message.images, message.files);
          this.userInput.dispatchEvent(new Event('input'));
          this.userInput.focus();
        }
        break;
      case 'copy':
        void this.copyMessage(button.dataset.content, button);
        break;
      case 'copy-code':
        void this.copyMessage(button.closest('.markdown-code').querySelector('code').textContent, button);
        break;
      case 'preview':
        this.showImageModal(button);
        break;
      case 'speak':
        void toggleSpeech(row.querySelector('.message-content').innerText.replace(/^复制代码$/gm, ''),
          button, (text) => this.showToast(text), { plainText: true });
        break;
      case 'like':
      case 'dislike':
        this.toggleFeedback(message, row, button.dataset.action);
        break;
      case 'share':
        void this.shareMessage(button);
        break;
      case 'retry':
      case 'regenerate':
        if (!this.isWaiting && this.messages[index - 1]?.role === 'user') {
          void this.generate(index, button.matches(':focus-visible'));
        }
        break;
    }
  }

  async copyMessage(content, button) {
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
    } catch {
      if (!this.copyFromSelection(content)) {
        this.showToast('无法写入剪贴板，请选中文字后手动复制');
        return;
      }
    }
    this.showToast('已复制到剪贴板');
    button.classList.add('copied');
    setTimeout(() => button.classList.remove('copied'), 1500);
  }

  copyFromSelection(content) {
    const previousFocus = document.activeElement;
    const source = document.createElement('textarea');
    source.value = content;
    source.readOnly = true;
    source.style.cssText = 'position:fixed;inset:0 auto auto 0;opacity:0;pointer-events:none;';
    document.body.appendChild(source);
    source.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      source.remove();
      previousFocus?.focus({ preventScroll: true });
    }
  }

  showToast(message) {
    document.querySelector('.toast-message')?.remove();
    const toast = document.createElement('div');
    toast.className = 'toast-message';
    toast.setAttribute('role', 'status');
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
      toast.textContent = message;
      toast.classList.add('show');
    });
    setTimeout(() => toast.remove(), 2600);
  }

  async shareMessage(button) {
    const content = button.dataset.content;
    if (!content) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: '小探研学助手', text: content });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    await this.copyMessage(content, button);
  }

  toggleFeedback(message, row, action) {
    if (!message) return;
    message.feedback = message.feedback === action ? null : action;
    for (const button of row.querySelectorAll('.like-btn, .dislike-btn')) {
      const selected = message.feedback === button.dataset.action;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    if (message.feedback) this.showToast('已记录这条回复的反馈');
    void this.saveCurrentConversation();
  }

  sendMessage(content, images, files) {
    if (this.isWaiting || !(content || images.length || files.length)) return false;
    if (!this.historyReady) {
      this.showToast('正在验证课堂账号，请稍后发送');
      return false;
    }
    if (!content) {
      content = files.length
        ? '请帮我解读附件：' + [...files.map(file => file.filename), ...images.map(image => image.name)].join('、')
        : '请帮我解读图片';
    }
    this.hideWelcomePage();
    if (!this.currentConversationId) {
      this.currentConversationId = crypto.randomUUID?.() || String(Date.now());
      this.createdAt = new Date().toISOString();
      sidebar.setCurrentConversationId(this.currentConversationId);
    }
    const message = { role: 'user', content, images: [...images], files: [...files], settings: this.getSettings() };
    this.messages.push(message);
    this.chatWindow.appendChild(this.createMessageElement(message, this.messages.length - 1));
    void this.generate(this.messages.length);
    return true;
  }

  async generate(index, restoreFocus = false) {
    const previous = this.messages[index];
    const question = this.messages[index - 1];
    const isLatest = index >= this.messages.length - 1;
    const controller = new AbortController();
    this.abortController = controller;
    this.isWaiting = true;
    this.composer.updateSendButtonState();
    stopSpeech();

    const pending = { role: 'assistant', content: '', status: 'pending' };
    if (!previous) {
      this.messages[index] = pending;
      void this.saveCurrentConversation();
    }
    const reply = this.renderMessage(pending, index);
    const body = reply.querySelector('.message-content');
    const status = reply.querySelector('.generation-status');
    const thinking = reply.querySelector('.thinking-content');
    const thinkingText = thinking.querySelector('.thinking-content-text');
    if (restoreFocus) status.focus({ preventScroll: true });
    if (isLatest) this.scrollToBottom();

    let content = '';
    let reasoning = '';
    let paintedContent = '';
    let paintedReasoning = '';
    let truncated = false;
    let thinkingTextLabel = '';
    let frame = 0;
    this.keepInterruptedReply = () => {
      if (previous && !previous.status) return;
      this.messages[index] = {
        role: 'assistant', content: content || previous?.content || '',
        reasoning: reasoning || previous?.reasoning || '', status: 'stopped', notice: '已停止生成'
      };
      void this.saveCurrentConversation();
    };
    const paint = () => {
      frame = 0;
      const follow = isLatest && this.isNearBottom();
      if (status.textContent !== thinkingTextLabel) status.textContent = thinkingTextLabel;
      if (paintedReasoning !== reasoning) {
        thinking.hidden = !reasoning;
        thinkingText.innerHTML = renderMarkdown(reasoning);
        paintedReasoning = reasoning;
      }
      if (paintedContent !== content) {
        body.innerHTML = renderMarkdown(content);
        paintedContent = content;
      }
      if (follow) this.scrollToBottom();
    };

    let result;
    try {
      const { age, subjects, thinkingEnabled } = question.settings || this.getSettings();
      const { images = [], files = [] } = question;
      const prompt = buildPrompt(age, subjects, images, files);
      const payload = {
        messages: [{ role: 'system', content: prompt }, ...messagePayload(this.messages.slice(0, index))],
        age_group: age, enable_thinking: thinkingEnabled
      };
      for await (const event of chatEvents(payload, controller.signal)) {
        controller.signal.throwIfAborted();
        if (event.thinking_start) thinkingTextLabel = '正在思考…';
        if (event.reasoning) reasoning += event.reasoning;
        if (event.thinking_end || event.content) thinkingTextLabel = '正在生成…';
        if (event.content) content += event.content;
        if (event.done) {
          content = event.full_content || content;
          reasoning = event.full_reasoning || reasoning;
          truncated = event.truncated === true;
        }
        if (!frame) frame = requestAnimationFrame(paint);
      }
      controller.signal.throwIfAborted();
      if (!content.trim()) throw new Error('未收到有效回复，请重试');
      result = { role: 'assistant', content, reasoning, truncated };
    } catch (error) {
      const stopped = controller.signal.aborted;
      const errorText = stopped ? '已停止生成' : error.message || '暂时未能生成回复，请重试';
      result = previous && !previous.status
        ? { ...previous, notice: errorText }
        : { role: 'assistant', content: content || previous?.content || '',
            reasoning: reasoning || previous?.reasoning || '', status: stopped ? 'stopped' : 'failed', notice: errorText };
    } finally {
      cancelAnimationFrame(frame);
      if (this.abortController === controller) {
        const focus = restoreFocus && reply.contains(document.activeElement);
        const follow = isLatest && this.isNearBottom();
        this.messages[index] = result;
        const next = this.renderMessage(result, index);
        next.querySelector('.thinking-content').open = thinking.open;
        if (focus) next.querySelector('.retry-btn, .regenerate-btn')?.focus({ preventScroll: true });
        if (follow) this.scrollToBottom();
        this.isWaiting = false;
        this.abortController = null;
        this.keepInterruptedReply = null;
        this.composer.updateSendButtonState();
        void this.saveCurrentConversation();
      }
    }
  }

  renderMessage(message, index) {
    const row = this.createMessageElement(message, index);
    const previous = this.chatWindow.children[index];
    if (previous) previous.replaceWith(row);
    else this.chatWindow.appendChild(row);
    return row;
  }

  createMessageElement(message, index) {
    const row = document.createElement('article');
    const { role, content = '', images = [], files = [], reasoning = '', status, notice, truncated } = message;
    row.className = 'chat-message message-' + role;
    row.dataset.index = String(index);
    row.setAttribute('aria-label', role === 'assistant' ? '小探的回复' : '你的消息');
    if (role === 'assistant') {
      const pending = status === 'pending';
      const retry = status && !pending;
      const body = content ? renderMarkdown(content) : '';
      const statusText = pending ? '正在准备回复…' : notice || (truncated ? '回复达到长度上限，可以继续提问。' : '');
      const statusHtml = pending || statusText || retry
        ? '<div class="generation-result' + (pending ? ' is-generating' : '') + '"><span class="generation-status" role="status" tabindex="-1">' +
          escapeHtml(statusText) + '</span>' + (retry ? '<button type="button" class="retry-btn" data-action="retry">重试</button>' : '') + '</div>'
        : '';
      const toolbar = !pending && content
        ? '<div class="message-actions" role="group" aria-label="回复操作">' +
          (retry ? [] : ['regenerate']).concat('copy', 'speak', 'like', 'dislike', 'share').map(action => actionButton(action, message)).join('') +
          '</div>' : '';
      row.innerHTML = '<div class="ai-header"><div class="ai-avatar"><img src="/images/campus/assistant.webp" alt=""></div><span class="ai-name">小探</span></div>' +
        '<details class="thinking-content"' + (reasoning ? '' : ' hidden') + '><summary>思考过程</summary>' +
        '<div class="thinking-content-text markdown-body">' + renderMarkdown(reasoning) + '</div></details>' +
        '<div class="message-content markdown-body"' + (pending ? ' aria-busy="true"' : '') + '>' + body + '</div>' + statusHtml + toolbar;
    } else if (role === 'user') {
      const previews = images.filter(image => isChatImage(image.base64)).map(image =>
        '<button type="button" class="message-image-button" data-action="preview" aria-label="查看图片 ' + escapeHtml(image.name) + '">' +
        '<img class="message-image" src="' + escapeHtml(image.base64) + '" alt="' + escapeHtml(image.name) + '"></button>');
      const documents = files.map(file => '<div class="message-file">' +
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5">' +
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm0 0v6h6M8 13h8m-8 4h8"/></svg>' +
        '<div class="message-file-info"><div class="message-file-name">' + escapeHtml(file.filename) + '</div>' +
        '<div class="message-file-type">' + escapeHtml(String(file.fileType || '文件').toUpperCase()) + '</div></div></div>');
      const attachments = [...previews, ...documents];
      row.innerHTML = '<div class="user-bubble">' +
        (attachments.length ? '<div class="message-attachments">' + attachments.join('') + '</div>' : '') +
        '<div class="message-content">' + escapeHtml(content) + '</div></div>' +
        '<div class="message-actions" role="group" aria-label="提问操作">' +
        ['copy', 'share', 'edit'].map(action => actionButton(action, message)).join('') + '</div>';
    } else {
      row.textContent = content;
    }
    return row;
  }

  isNearBottom() {
    const window = this.chatWindow;
    return window.scrollHeight - window.scrollTop - window.clientHeight < 72;
  }

  scrollToBottom() {
    this.chatWindow.scrollTop = this.chatWindow.scrollHeight;
  }

  hideWelcomePage() {
    this.welcomePage.style.display = 'none';
  }

  resetSession() {
    const controller = this.abortController;
    this.keepInterruptedReply?.();
    this.keepInterruptedReply = null;
    this.abortController = null;
    controller?.abort();
    this.isWaiting = false;
    stopSpeech();
    document.querySelector('.image-modal[open]')?.close();
    this.composer.resetComposer();
  }

  handleNewChat() {
    this.resetSession();
    this.historyUnsaved = false;
    this.currentConversationId = null;
    this.messages = [];
    this.chatWindow.replaceChildren();
    this.welcomePage.style.display = 'flex';
  }

  handleLoadConversation(event) {
    const conversation = event.detail;
    if (this.currentConversationId === conversation.id) return;
    this.resetSession();
    this.historyUnsaved = false;
    this.createdAt = conversation.createdAt || new Date().toISOString();
    this.currentConversationId = conversation.id;
    this.messages = (conversation.messages || []).map(message => message.status === 'pending'
      ? { ...message, status: 'failed', notice: '上次回复未完成' } : message);
    if (this.messages.at(-1)?.role === 'user') {
      this.messages.push({ role: 'assistant', content: '', status: 'failed', notice: '上次回复未完成' });
    }
    this.hideWelcomePage();
    this.chatWindow.replaceChildren(...this.messages.map((message, index) => this.createMessageElement(message, index)));
    this.scrollToBottom();
  }

  async saveCurrentConversation() {
    const id = this.currentConversationId;
    if (!id) return;
    if (!this.historyWritable) {
      this.historyUnsaved = true;
      return;
    }
    this.historyUnsaved = false;
    try {
      const account = storage.historyAccount;
      const summary = {
        id,
        title: this.messages[0]?.content?.slice(0, 30) || '新对话',
        updatedAt: new Date().toISOString()
      };
      await storage.saveConversation({ ...summary, messages: [...this.messages], createdAt: this.createdAt });
      if (account === storage.historyAccount) await sidebar.updateConversation(summary);
    } catch {
      if (this.currentConversationId === id) this.showToast('浏览器无法保存本次对话');
    }
  }

  getSettings() {
    return {
      age: document.querySelector('.age-option.active')?.dataset.value || 'high_school',
      subjects: [...this.composer.getSelectedSubjects()],
      thinkingEnabled: this.composer.thinkingEnabled
    };
  }

  interruptGeneration() {
    this.abortController?.abort();
  }

  showImageModal(trigger) {
    const preview = trigger.querySelector('img');
    const modal = document.createElement('dialog');
    modal.className = 'image-modal';
    modal.setAttribute('aria-label', '图片预览');
    modal.appendChild(preview.cloneNode());
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'image-modal-close';
    close.textContent = '×';
    close.setAttribute('aria-label', '关闭图片预览');
    close.addEventListener('click', () => modal.close());
    modal.addEventListener('click', (event) => { if (event.target === modal) modal.close(); });
    modal.addEventListener('close', () => {
      modal.remove();
      if (trigger.isConnected) trigger.focus();
    });
    modal.appendChild(close);
    document.body.appendChild(modal);
    modal.showModal();
  }
}

export default new ChatManager();

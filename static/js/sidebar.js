import storage from './storage.js';
import { formatTime, escapeHtml } from './utils.js';

class SidebarManager {
  constructor() {
    this.historyList = document.getElementById('history-list');
    this.historyEmpty = document.getElementById('history-empty');
    this.newChatBtn = document.getElementById('new-chat-btn');
    this.selection = 0;
    this.currentConversationId = null;
    this.historyRequest = 0;
    this.historyLoaded = false;
  }

  init() {
    this.newChatBtn.addEventListener('click', () => this.createNewChat());
  }

  resetHistoryScope() {
    this.selection++;
    this.historyRequest++;
    this.historyLoaded = false;
    this.currentConversationId = null;
    this.historyList.replaceChildren();
    this.historyEmpty.hidden = true;
  }

  async loadHistoryList() {
    const request = ++this.historyRequest;
    this.historyLoaded = false;
    try {
      const conversations = await storage.getConversations();
      if (request === this.historyRequest) this.renderHistoryList(conversations);
    } catch (error) {
      if (request === this.historyRequest && !this.historyList.children.length) {
        this.historyEmpty.hidden = false;
        this.historyEmpty.textContent = '历史对话暂不可用';
      }
      console.error('Failed to load history:', error);
    }
  }

  renderHistoryList(conversations) {
    this.historyLoaded = true;
    const sorted = conversations
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 50);

    this.historyList.replaceChildren(...sorted.map(conv => this.createHistoryItem(conv)));
    this.historyEmpty.textContent = '暂无历史对话';
    this.historyEmpty.hidden = sorted.length !== 0;
  }

  updateConversation(summary) {
    if (!this.historyLoaded) return this.loadHistoryList();
    const existing = Array.from(this.historyList.children).find(row => row.dataset.id === summary.id);
    existing?.remove();
    this.historyList.prepend(this.createHistoryItem(summary));
    if (this.historyList.childElementCount > 50) this.historyList.lastElementChild.remove();
    this.historyEmpty.hidden = true;
  }

  createHistoryItem({ id, title, updatedAt }) {
    const item = document.createElement('div');
    item.className = 'history-item';
    item.setAttribute('role', 'listitem');
    const active = id === this.currentConversationId;
    item.classList.toggle('active', active);
    item.dataset.id = id;

    item.innerHTML = `
      <button class="history-item-content" type="button" aria-current="${active}">
        <svg class="history-item-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path d="M2.5 4A1.5 1.5 0 0 1 4 2.5h8A1.5 1.5 0 0 1 13.5 4v6a1.5 1.5 0 0 1-1.5 1.5H7l-3.5 2v-2A1.5 1.5 0 0 1 2.5 10z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        </svg>
        <span class="history-item-text">${escapeHtml(title || '新对话')}</span>
        <span class="history-item-time" aria-hidden="true">${updatedAt ? formatTime(updatedAt) : ''}</span>
      </button>
      <div class="history-item-actions">
        <button class="delete-btn" type="button" aria-label="删除对话">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M3 4h8M5 4V3h4v1M6 6v4M8 6v4M4 4l1 7h4l1-7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
    `;

    const open = item.querySelector('.history-item-content');
    open.addEventListener('click', () => this.loadConversation(id));
    open.title = title || '新对话';

    const deleteBtn = item.querySelector('.delete-btn');
    deleteBtn.setAttribute('aria-label', '删除对话：' + (title || '新对话'));
    deleteBtn.addEventListener('click', () => this.deleteConversation(id));

    return item;
  }

  createNewChat() {
    this.selection++;
    this.currentConversationId = null;
    window.dispatchEvent(new CustomEvent('newChat'));
    this.updateActiveState();
  }

  async loadConversation(id) {
    const selection = ++this.selection;
    try {
      const conv = await storage.getConversation(id);
      if (conv && selection === this.selection) {
        this.currentConversationId = id;
        window.dispatchEvent(new CustomEvent('loadConversation', { detail: conv }));
        this.updateActiveState();
      }
    } catch (error) {
      console.error('Failed to load conversation:', error);
    }
  }

  async deleteConversation(id) {
    try {
      if (this.currentConversationId === id) this.createNewChat();
      else this.selection++;
      await storage.deleteConversation(id);
      await this.loadHistoryList();
    } catch (error) {
      console.error('Failed to delete conversation:', error);
    }
  }

  updateActiveState() {
    const items = this.historyList.querySelectorAll('.history-item');
    items.forEach(item => {
      const active = item.dataset.id === this.currentConversationId;
      item.classList.toggle('active', active);
      item.querySelector('.history-item-content').setAttribute('aria-current', String(active));
    });
  }

  setCurrentConversationId(id) {
    this.currentConversationId = id;
    this.updateActiveState();
  }
}

export default new SidebarManager();

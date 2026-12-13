import CONFIG from './config.js';

const CLASSROOM_HISTORY = 'classroomConversations';

class ChatStorage {
  constructor() {
    this.DB_NAME = CONFIG.STORAGE.DB_NAME;
    this.DB_VERSION = CONFIG.STORAGE.DB_VERSION;
    this.STORE_NAME = CONFIG.STORAGE.STORE_NAME;
    this.db = null;
    this.historyAccount = undefined; // null represents personal use after verification.
  }

  init() {
    if (this.db) return Promise.resolve();
    if (this.opening) return this.opening;
    this.opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);
      
      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          const store = db.createObjectStore(this.STORE_NAME, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt', { unique: false });
        }
        // 新增: 创建行程存储
        if (!db.objectStoreNames.contains('tourSessions')) {
          const tourStore = db.createObjectStore('tourSessions', { keyPath: 'id' });
          tourStore.createIndex('updatedAt', 'updatedAt', { unique: false });
          tourStore.createIndex('status', 'status', { unique: false });
        }
        if (!db.objectStoreNames.contains(CLASSROOM_HISTORY)) {
          const scoped = db.createObjectStore(CLASSROOM_HISTORY, { keyPath: ['account', 'id'] });
          scoped.createIndex('account', 'account');
        }
      };
      
      request.onsuccess = (e) => {
        const db = e.target.result;
        db.onversionchange = () => {
          db.close();
          if (this.db === db) this.db = null;
        };
        this.db = db;
        resolve();
      };
      
      request.onblocked = () => reject(new Error('请关闭其他旧版页面后刷新'));
      request.onerror = () => reject(request.error);
    }).finally(() => { this.opening = null; });
    return this.opening;
  }

  async _run(name, mode, operation) {
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction(name, mode);
      const request = operation(tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('本地历史保存中断'));
    });
  }

  setHistoryAccount(account) {
    this.historyAccount = account;
  }

  saveConversation(conversation) {
    const account = this.historyAccount;
    if (account === undefined) return Promise.resolve();
    if (account === null) return this._run(this.STORE_NAME, 'readwrite', store => store.put(conversation));
    return this._run(CLASSROOM_HISTORY, 'readwrite', store => store.put({ ...conversation, account }));
  }

  async getConversations() {
    const account = this.historyAccount;
    if (account === undefined) return [];
    const conversations = await (account === null
      ? this._run(this.STORE_NAME, 'readonly', store => store.getAll())
      : this._run(CLASSROOM_HISTORY, 'readonly', store => store.index('account').getAll(account)));
    return account === this.historyAccount ? conversations : [];
  }

  async getConversation(id) {
    const account = this.historyAccount;
    if (account === undefined) return undefined;
    const conversation = await (account === null
      ? this._run(this.STORE_NAME, 'readonly', store => store.get(id))
      : this._run(CLASSROOM_HISTORY, 'readonly', store => store.get([account, id])));
    return account === this.historyAccount ? conversation : undefined;
  }

  deleteConversation(id) {
    const account = this.historyAccount;
    if (account === undefined) return Promise.resolve();
    if (account === null) return this._run(this.STORE_NAME, 'readwrite', store => store.delete(id));
    return this._run(CLASSROOM_HISTORY, 'readwrite', store => store.delete([account, id]));
  }

  saveTourSession(session) {
    return this._run('tourSessions', 'readwrite', store => store.put(session));
  }
}

export default new ChatStorage();

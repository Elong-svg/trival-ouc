import { escapeHtml } from './utils.js';

const IMAGE_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const DOCUMENT_TYPES = new Set(['pdf', 'docx', 'txt', 'md']);
const MiB = 1024 * 1024;
const arrow = '<svg aria-hidden="true" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const documentIcon = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm0 0v6h6M8 13h8m-8 4h8"/></svg>';

export function isChatImage(src) {
  return typeof src === 'string' && /^data:image\/(?:png|jpe?g|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(src);
}

function extension(file) {
  return file.name.toLowerCase().split('.').pop();
}

export class Attachments {
  constructor(userInput, onChange, notify) {
    this.userInput = userInput;
    this.onChange = onChange;
    this.notify = notify;
    this.images = [];
    this.files = [];
    this.pending = 0;
    this.controller = new AbortController();
  }

  reset() {
    this.restore();
  }

  restore(images = [], files = []) {
    this.controller.abort();
    this.controller = new AbortController();
    this.images = images.filter(image => isChatImage(image.base64));
    this.files = [...files];
    this.pending = 0;
    this.renderAttachments();
  }

  init() {
    const moreBtn = document.getElementById('more-btn');
    const moreMenu = document.getElementById('more-menu');
    const imageInput = document.getElementById('image-input');
    const fileInput = document.getElementById('file-input');
    if (!moreBtn || !moreMenu || !imageInput || !fileInput) return;

    imageInput.accept = Object.values(IMAGE_TYPES).filter((value, index, values) => values.indexOf(value) === index).join(',');
    fileInput.accept = '.pdf,.docx,.txt,.md';
    fileInput.multiple = true;
    const setMenu = (open) => {
      moreMenu.classList.toggle('show', open);
      moreBtn.setAttribute('aria-expanded', String(open));
    };
    setMenu(false);
    moreBtn.addEventListener('click', () => setMenu(!moreMenu.classList.contains('show')));
    document.addEventListener('click', (event) => {
      if (!moreBtn.contains(event.target) && !moreMenu.contains(event.target)) setMenu(false);
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && moreMenu.classList.contains('show')) {
        setMenu(false);
        moreBtn.focus();
      }
    });

    for (const [type, input] of [['image', imageInput], ['file', fileInput]]) {
      document.getElementById('more-menu-' + type)?.addEventListener('click', () => {
        setMenu(false);
        input.click();
      });
      input.addEventListener('change', () => {
        void this.process([...input.files], type);
        input.value = '';
      });
    }

    const wrapper = this.userInput.closest('.input-wrapper');
    wrapper?.addEventListener('dragover', (event) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      wrapper.style.outline = '2px dashed var(--blue-500)';
    });
    wrapper?.addEventListener('dragleave', (event) => {
      if (!wrapper.contains(event.relatedTarget)) wrapper.style.outline = '';
    });
    wrapper?.addEventListener('drop', (event) => {
      if (!event.dataTransfer.files.length) return;
      event.preventDefault();
      wrapper.style.outline = '';
      void this.process([...event.dataTransfer.files]);
    });
    this.userInput.addEventListener('paste', (event) => {
      if (event.clipboardData.getData('text/plain') && !event.clipboardData.files.length) return;
      const images = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
      if (!images.length) return;
      event.preventDefault();
      void this.process(images, 'image');
    });

    document.getElementById('attachment-area')?.addEventListener('click', (event) => {
      const button = event.target.closest('button');
      if (!button) return;
      const group = button.dataset.type === 'image' ? this.images : this.files;
      const index = Number(button.dataset.index);
      const attachment = group[index];
      if (!attachment) return;
      if (button.classList.contains('attachment-remove')) {
        group.splice(index, 1);
        this.renderAttachments();
        this.userInput.focus({ preventScroll: true });
      } else {
        const prompt = button.dataset.type === 'image' ? '请帮我解读图片：' : '请帮我阅读并解读文件：';
        const text = prompt + (attachment.name || attachment.filename);
        const before = this.userInput.value.trimEnd();
        this.userInput.value = before ? before + '\n' + text : text;
        this.userInput.dispatchEvent(new Event('input'));
        this.userInput.focus();
      }
    });
  }

  async process(files, type) {
    if (!files.length) return;
    const { signal } = this.controller;
    this.pending++;
    this.renderAttachments();
    try {
      for (const file of files) {
        if (signal.aborted) return;
        try {
          const mime = Object.values(IMAGE_TYPES).includes(file.type) ? file.type : IMAGE_TYPES[extension(file)];
          if (type === 'image' || (!type && mime)) {
            if (!mime) throw new Error('支持 JPG、PNG、WebP 和 GIF 图片');
            await this.addImage(file, mime, signal);
          } else {
            if (!DOCUMENT_TYPES.has(extension(file))) throw new Error('支持 PDF、DOCX、TXT 和 MD 文件');
            await this.addFile(file, signal);
          }
          if (!signal.aborted) this.renderAttachments();
        } catch (error) {
          if (!signal.aborted) this.notify(error.message || '附件处理失败，请重试');
        }
      }
    } finally {
      if (!signal.aborted) {
        this.pending--;
        this.renderAttachments();
      }
    }
  }

  async addImage(file, mime, signal) {
    if (this.images.length >= 5) throw new Error('每次最多添加 5 张图片');
    if (file.size > 10 * MiB) throw new Error('单张图片大小上限为 10 MB');
    const reader = new FileReader();
    const base64 = await new Promise((resolve, reject) => {
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('无法读取这张图片'));
      reader.readAsDataURL(new Blob([file], { type: mime }));
    });
    signal.throwIfAborted();
    if (!isChatImage(base64)) throw new Error('无法读取这张图片');
    const image = new Image();
    image.src = base64;
    try {
      await image.decode();
    } catch {
      throw new Error('图片已经损坏或格式不受支持');
    }
    signal.throwIfAborted();
    if (this.images.length >= 5) throw new Error('每次最多添加 5 张图片');
    const size = this.images.reduce((total, item) => total + item.base64.length, base64.length);
    if (size > 19 * MiB) throw new Error('图片合计过大，请减少图片或压缩后发送');
    this.images.push({ base64, name: file.name });
  }

  async addFile(file, signal) {
    if (this.files.length >= 3) throw new Error('每次最多添加 3 个文件');
    if (file.size >= 20 * MiB) throw new Error('单个文件大小应小于 20 MB');
    const form = new FormData();
    form.append('file', file);
    let response;
    try {
      response = await fetch('/api/upload', { method: 'POST', body: form, signal });
    } catch {
      throw new Error('无法上传文件，请检查网络后重试');
    }
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success || !result.content) {
      throw new Error(result?.error || '文件处理失败，请重试');
    }
    signal.throwIfAborted();
    if (this.files.length >= 3) throw new Error('每次最多添加 3 个文件');
    this.files.push({
      size: file.size, filename: result.filename, fileType: result.file_type, content: result.content, length: result.length
    });
  }

  renderAttachments() {
    const container = document.getElementById('attachment-area');
    if (container) {
      const items = [
        ...this.images.map((item, index) => this.attachmentMarkup(item, 'image', index)),
        ...this.files.map((item, index) => this.attachmentMarkup(item, 'file', index))
      ];
      if (this.pending) items.push('<p class="attachment-status" role="status">正在处理附件…</p>');
      container.innerHTML = items.join('');
    }
    this.onChange();
  }

  attachmentMarkup(item, type, index) {
    const isImage = type === 'image';
    const name = escapeHtml(isImage ? item.name : item.filename);
    const attributes = ' data-type="' + type + '" data-index="' + index + '"';
    const preview = isImage
      ? '<div class="attachment-image-wrapper"><img src="' + escapeHtml(item.base64) + '" alt="' + name + '"></div>'
      : '<div class="attachment-file-wrapper"><div class="attachment-file-icon">' + documentIcon +
        '</div><div class="attachment-file-info"><div class="attachment-file-name" title="' + name + '">' + name +
        '</div><div class="attachment-file-size">' + this.formatFileSize(item.size) + '</div></div></div>';
    const label = isImage ? '解释图片' : '阅读文件';
    return '<div class="attachment-item"' + attributes + '>' + preview +
      '<button type="button" class="attachment-action"' + attributes + ' aria-label="' + label + ' ' + name + '"><span>' + label + '</span>' + arrow + '</button>' +
      '<button type="button" class="attachment-remove"' + attributes + ' aria-label="移除 ' + name + '">×</button></div>';
  }

  formatFileSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < MiB) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / MiB).toFixed(1) + ' MB';
  }
}

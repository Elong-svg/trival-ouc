import { Attachments } from './attachments.js';
import sidebar from './sidebar.js';
import chat from './chat.js';
import router from './router.js';

class App {
  constructor() {
    this.userInput = document.getElementById('user-input');
    this.sendBtn = document.getElementById('send-btn');
    this.selectedSubjects = [];
    this.thinkingEnabled = false;
    this.composerUsed = false;
    this.attachments = new Attachments(
      this.userInput, () => this.updateSendButtonState(), message => chat.showToast(message)
    );
  }

  async init() {
    try {
      chat.init(this);
      this.bindEvents();
      sidebar.init();
      this.updateSendButtonState();

      router.init(() => this.setDrawerOpen(false, false));
      const assignment = Number(new URLSearchParams(location.search).get('assignment'));
      if (assignment) {
        window.addEventListener('classroomIdentityChange', event => this.prepareAssignment(assignment, event.detail));
      }
      const classroomState = await chat.initHistory();
      if (assignment && classroomState) this.prepareAssignment(assignment, classroomState);
    } catch (error) {
      console.error('Failed to initialize app:', error);
    }
  }

  prepareAssignment(id, state) {
    const plan = state?.me?.role === 'classroom' && state.courses.find(course => course.id === id);
    this.configureAssignmentReturn(id, plan ? state.me.id : null);
    if (!plan || this.composerUsed || this.userInput.value) return;
    document.querySelector('.age-option[data-value="middle_school"]').click();
    this.userInput.value = `我在上《${plan.title}》，任务是“${plan.task}”。请先问我两个观察问题，帮我自己完成手记。`;
    this.userInput.dispatchEvent(new Event('input'));
  }

  configureAssignmentReturn(id, studentId) {
    for (const back of document.querySelectorAll('[data-classroom-link]')) {
      const label = studentId ? '返回研学手记' : back.dataset.classroomLink;
      back.href = studentId ? '/classroom/work/' + id + '/' + encodeURIComponent(studentId) : '/classroom';
      back.querySelector('span').textContent = label;
      back.setAttribute('aria-label', label);
    }
  }

  bindEvents() {
    this.userInput.addEventListener('input', () => {
      this.composerUsed = true;
      this.autoResizeTextarea();
      this.updateSendButtonState();
    });

    this.userInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        this.handleSend();
      }
    });

    this.sendBtn.addEventListener('click', () => {
      if (chat.isWaiting) chat.interruptGeneration();
      else this.handleSend();
    });

    const quickCards = document.querySelectorAll('.quick-prompt-card');
    quickCards.forEach(card => {
      card.addEventListener('click', () => {
        const prompt = card.dataset.prompt;
        if (prompt) {
          this.handleSend(prompt);
        }
      });
    });

    this.initAgeSelector();
    this.initVideoModal();
    this.initVoiceInput();
    this.initSubjectSelector();
    this.initThinkingToggle();
    this.attachments.init();
    this.initHamburgerMenu();
    this.initVisualViewport();
  }

  initSubjectSelector() {
    const popup = document.getElementById('subject-popup');
    const highSchoolOption = document.querySelector('.age-option[data-value="high_school"]');
    const options = document.querySelectorAll('.subject-option');
    const confirmBtn = document.getElementById('subject-confirm');
    if (!popup || !highSchoolOption) return;
    const selector = document.getElementById('age-selector');
    const closePopup = () => {
      popup.classList.remove('show');
      selector.classList.remove('open');
      const trigger = document.getElementById('age-trigger');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.focus({ preventScroll: true });
    };

    options.forEach(option => {
      option.addEventListener('click', () => {
        const subject = option.dataset.subject;

        if (option.classList.contains('selected')) {
          this.selectedSubjects = this.selectedSubjects.filter(s => s !== subject);
          option.classList.remove('selected');
        } else if (this.selectedSubjects.length < 3) {
          this.selectedSubjects.push(subject);
          option.classList.add('selected');
        }

        this.updateSubjectUI();
      });
    });

    confirmBtn.addEventListener('click', () => {
      if (this.selectedSubjects.length === 3) {
        confirmBtn.textContent = '✓ 已确认';
        confirmBtn.disabled = true;
        options.forEach(opt => {
          if (!this.selectedSubjects.includes(opt.dataset.subject)) {
            opt.classList.add('disabled');
          }
        });
        this.updateSelectedSubjectsDisplay();
        closePopup();
      }
    });

    const skipBtn = document.getElementById('subject-skip');
    if (skipBtn) {
      skipBtn.addEventListener('click', () => {
        this.resetSubjectSelection();
        closePopup();
      });
    }
  }

  initThinkingToggle() {
    const thinkingBtn = document.getElementById('thinking-toggle-btn');
    if (!thinkingBtn) return;

    thinkingBtn.addEventListener('click', () => {
      this.thinkingEnabled = !this.thinkingEnabled;
      thinkingBtn.classList.toggle('active', this.thinkingEnabled);
      thinkingBtn.setAttribute('aria-pressed', String(this.thinkingEnabled));
    });
  }

  initHamburgerMenu() {
    this.compactNavigation = matchMedia('(max-width: 859px)');
    this.drawer = document.getElementById('sidebar');
    this.drawerOpener = document.getElementById('hamburger-btn');
    this.drawerCloser = document.getElementById('sidebar-close');
    this.drawerOverlay = document.getElementById('sidebar-overlay');
    this.main = document.getElementById('main-content');

    this.drawerOpener.addEventListener('click', () => this.setDrawerOpen(true));
    this.drawerCloser.addEventListener('click', () => this.setDrawerOpen(false));
    this.drawerOverlay.addEventListener('click', () => this.setDrawerOpen(false));
    this.compactNavigation.addEventListener('change', () => this.setDrawerOpen(false, false));
    const mobileNewChat = document.getElementById('mobile-new-chat-btn');
    mobileNewChat.addEventListener('click', () => sidebar.createNewChat());
    window.addEventListener('newChat', () => this.setDrawerOpen(false));
    window.addEventListener('loadConversation', () => this.setDrawerOpen(false));
    window.addEventListener('pagehide', () => this.setDrawerOpen(false, false));
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.drawer.classList.contains('open')) {
        this.setDrawerOpen(false);
      }
    });
    this.setDrawerOpen(false, false);
    this.drawerOpener.disabled = false;
    mobileNewChat.disabled = false;
  }

  setDrawerOpen(open, returnFocus = true) {
    const wasOpen = this.drawer.classList.contains('open');
    const isCompact = this.compactNavigation.matches;
    open = open && isCompact;
    if (open) this.userInput.blur();
    this.drawer.classList.toggle('open', open);
    this.drawerOverlay.classList.toggle('show', open);
    this.drawerOpener.setAttribute('aria-expanded', String(open));
    this.drawer.inert = isCompact && !open;
    this.main.inert = open;
    if (open) {
      this.drawer.setAttribute('role', 'dialog');
      this.drawer.setAttribute('aria-modal', 'true');
      requestAnimationFrame(() => {
        if (this.drawer.classList.contains('open')) this.drawerCloser.focus({ preventScroll: true });
      });
    } else {
      this.drawer.removeAttribute('role');
      this.drawer.removeAttribute('aria-modal');
      if (wasOpen && returnFocus && isCompact) this.drawerOpener.focus({ preventScroll: true });
    }
  }

  initVisualViewport() {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const app = document.getElementById('assistant-app');
    const update = () => {
      const composerFocused = document.activeElement === this.userInput;
      const resized = composerFocused && viewport.scale === 1 && viewport.height < innerHeight - 1;
      app.style.setProperty('--assistant-viewport-height', resized ? `${viewport.height}px` : '');
      app.style.setProperty('--assistant-viewport-offset', resized ? `${viewport.offsetTop}px` : '');
    };
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    this.userInput.addEventListener('focus', update);
    this.userInput.addEventListener('blur', update);
  }

  updateSubjectUI() {
    const confirmBtn = document.getElementById('subject-confirm');
    const countDisplay = document.querySelector('.subject-count-display');
    const options = document.querySelectorAll('.subject-option');

    if (!confirmBtn || !countDisplay) return;

    options.forEach(option => option.setAttribute('aria-pressed', String(option.classList.contains('selected'))));
    confirmBtn.textContent = '确认选择';
    this.updateSelectedSubjectsDisplay();
    countDisplay.textContent = `已选 ${this.selectedSubjects.length}/3`;

    if (this.selectedSubjects.length === 3) {
      countDisplay.classList.add('complete');
      confirmBtn.disabled = false;
      options.forEach(opt => {
        if (!this.selectedSubjects.includes(opt.dataset.subject)) {
          opt.classList.add('disabled');
          opt.disabled = true;
        } else {
          opt.classList.remove('disabled');
          opt.disabled = false;
        }
      });
    } else {
      countDisplay.classList.remove('complete');
      confirmBtn.disabled = true;
      options.forEach(opt => {
        opt.classList.remove('disabled');
        opt.disabled = false;
      });
    }
  }

  updateSelectedSubjectsDisplay() {
    const display = document.getElementById('selected-subjects-display');
    const wrapper = document.getElementById('age-selector');
    const trigger = document.getElementById('age-trigger');
    if (!display) return;

    if (this.selectedSubjects.length === 3) {
      display.innerHTML = '';
      this.selectedSubjects.forEach((subject) => {
        const tag = document.createElement('span');
        tag.className = 'subject-tag';
        tag.textContent = subject;
        display.appendChild(tag);
      });
      display.classList.add('show');
      if (wrapper) wrapper.classList.add('has-subjects');
      trigger.setAttribute('aria-label', '高中阶段，' + this.selectedSubjects.join('、'));
    } else {
      display.classList.remove('show');
      if (wrapper) wrapper.classList.remove('has-subjects');
      trigger.removeAttribute('aria-label');
    }
  }

  resetSubjectSelection() {
    this.selectedSubjects = [];

    const options = document.querySelectorAll('.subject-option');
    const confirmBtn = document.getElementById('subject-confirm');
    const countDisplay = document.querySelector('.subject-count-display');

    if (options) {
      options.forEach(opt => {
        opt.classList.remove('selected', 'disabled');
        opt.setAttribute('aria-pressed', 'false');
        opt.disabled = false;
      });
    }

    if (confirmBtn) {
      confirmBtn.textContent = '确认选择';
      confirmBtn.disabled = true;
    }

    if (countDisplay) {
      countDisplay.textContent = '已选 0/3';
      countDisplay.classList.remove('complete');
    }

    this.updateSelectedSubjectsDisplay();
  }

  getSelectedSubjects() {
    return this.selectedSubjects;
  }

  initVoiceInput() {
    const voiceBtn = document.getElementById('voice-btn');
    if (!voiceBtn) return;

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      voiceBtn.style.display = 'none';
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'zh-CN';
    recognition.continuous = false;
    recognition.interimResults = false;

    let isRecording = false;

    voiceBtn.addEventListener('click', () => {
      if (isRecording) {
        recognition.stop();
      } else {
        recognition.start();
      }
    });

    recognition.onstart = () => {
      isRecording = true;
      voiceBtn.classList.add('recording');
    };

    recognition.onresult = (event) => {
      const transcript = event.results[0][0].transcript;
      this.userInput.value += transcript;
      this.autoResizeTextarea();
      this.updateSendButtonState();
    };

    recognition.onerror = (event) => {
      console.error('Speech recognition error:', event.error);
      isRecording = false;
      voiceBtn.classList.remove('recording');
    };

    recognition.onend = () => {
      isRecording = false;
      voiceBtn.classList.remove('recording');
    };
  }

  initVideoModal() {
    const videoNav = document.getElementById('video-nav');
    const modal = document.getElementById('video-modal');
    const closeBtn = document.getElementById('modal-close');
    const video = document.getElementById('promo-video');

    if (!videoNav || !modal || !closeBtn || !video) return;

    videoNav.addEventListener('click', () => {
      this.setDrawerOpen(false, false);
      modal.showModal();
      video.play().catch(() => {});
    });

    closeBtn.addEventListener('click', () => modal.close());

    modal.addEventListener('click', (e) => {
      if (e.target !== modal) return;
      const rect = modal.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) modal.close();
    });

    modal.addEventListener('close', () => {
      video.pause();
      if (video.readyState) video.currentTime = 0;
      (this.compactNavigation.matches ? this.drawerOpener : videoNav).focus({ preventScroll: true });
    });
  }

  initAgeSelector() {
    const selector = document.getElementById('age-selector');
    const trigger = document.getElementById('age-trigger');
    const dropdown = document.getElementById('age-dropdown');
    const display = document.getElementById('age-display');
    const popup = document.getElementById('subject-popup');
    if (!selector || !trigger || !dropdown) return;
    const options = dropdown.querySelectorAll('.age-option');
    const close = () => {
      popup.classList.remove('show');
      selector.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      popup.classList.remove('show');
      const open = selector.classList.toggle('open');
      trigger.setAttribute('aria-expanded', String(open));
      if (open) requestAnimationFrame(() => {
        if (selector.classList.contains('open')) dropdown.querySelector('.age-option.active').focus({ preventScroll: true });
      });
    });

    options.forEach(option => {
      option.addEventListener('click', (e) => {
        e.stopPropagation();
        const value = option.dataset.value;
        const text = option.textContent;

        options.forEach(opt => {
          opt.classList.toggle('active', opt === option);
          opt.setAttribute('aria-pressed', String(opt === option));
        });

        display.textContent = text;
        if (value === 'high_school') {
          popup.classList.add('show');
          popup.querySelector('.subject-option').focus({ preventScroll: true });
          return;
        }
        this.resetSubjectSelection();
        close();
        if (e.isTrusted) trigger.focus({ preventScroll: true });
      });
    });

    document.addEventListener('click', (e) => {
      if (!selector.contains(e.target)) close();
    });
    selector.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !selector.classList.contains('open')) return;
      close();
      trigger.focus({ preventScroll: true });
    });
    trigger.disabled = false;
  }

  handleSend(prompt = this.userInput.value.trim()) {
    this.composerUsed = true;
    if (this.attachments.pending) {
      chat.showToast('请等待附件处理完成');
      return;
    }
    if (chat.sendMessage(prompt, this.attachments.images, this.attachments.files)) {
      if (this.userInput.value.trim() === prompt) this.resetComposer();
      else this.attachments.reset();
    }
  }

  resetComposer() {
    this.userInput.value = '';
    this.autoResizeTextarea();
    this.attachments.reset();
  }

  autoResizeTextarea() {
    this.userInput.style.height = 'auto';
    this.userInput.style.height = Math.min(this.userInput.scrollHeight, 160) + 'px';
  }

  updateSendButtonState() {
    const hasText = this.userInput.value.trim().length > 0;
    const hasImages = this.attachments.images.length > 0;
    const hasFiles = this.attachments.files.length > 0;
    const hasContent = hasText || hasImages || hasFiles;

    const processing = !chat.isWaiting && this.attachments.pending > 0;
    this.sendBtn.setAttribute('aria-busy', String(processing));
    this.sendBtn.setAttribute('aria-label', chat.isWaiting ? '停止生成' : processing ? '正在处理附件' : '发送消息');
    if (chat.isWaiting) {
      this.sendBtn.className = 'send-btn stopping';
      this.sendBtn.disabled = false;
      this.sendBtn.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <circle cx="10" cy="10" r="8" stroke="currentColor" stroke-width="2"/>
          <rect x="7" y="7" width="6" height="6" rx="1" fill="currentColor"/>
        </svg>
      `;
    } else {
      this.sendBtn.className = hasContent && !processing ? 'send-btn active' : 'send-btn';
      this.sendBtn.disabled = !hasContent || processing;
      this.sendBtn.innerHTML = `
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
          <path d="M10 16V4m-5 5 5-5 5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      `;
    }
  }
}

const app = new App();
app.init();

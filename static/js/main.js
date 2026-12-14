import { Attachments } from './attachments.js';
import sidebar from './sidebar.js';
import chat from './chat.js';
import router from './router.js';
import { icon } from './icons.js';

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
    this.initThinkingToggle();
    this.attachments.init();
    this.initHamburgerMenu();
    this.initVisualViewport();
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
    const display = document.getElementById('age-display');
    const ages = selector.querySelectorAll('.age-option');
    const popup = document.getElementById('subject-popup');
    const options = popup.querySelectorAll('.subject-option');
    const count = popup.querySelector('.subject-count-display');
    const confirm = document.getElementById('subject-confirm');
    // Edits in the popup are private to it until the student confirms.
    let draft = [];
    const renderSubjects = () => {
      const complete = draft.length === 3;
      count.classList.toggle('complete', complete);
      count.textContent = `已选 ${draft.length}/3`;
      confirm.disabled = !complete;
      for (const option of options) {
        const selected = draft.includes(option.dataset.subject);
        option.disabled = complete && !selected;
        option.classList.toggle('selected', selected);
        option.setAttribute('aria-pressed', String(selected));
      }
    };
    const close = (focus = false) => {
      popup.classList.remove('show');
      selector.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
      if (focus) trigger.focus({ preventScroll: true });
    };
    const commit = (subjects, focus = true) => {
      this.selectedSubjects = subjects;
      this.updateSelectedSubjectsDisplay();
      close(focus);
    };

    trigger.addEventListener('click', () => {
      if (selector.classList.contains('open')) return close();
      selector.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
      selector.querySelector('.age-option.active').focus({ preventScroll: true });
    });
    for (const age of ages) {
      age.addEventListener('click', event => {
        for (const option of ages) {
          option.classList.toggle('active', option === age);
          option.setAttribute('aria-pressed', String(option === age));
        }
        display.textContent = age.textContent;
        if (age.dataset.value !== 'high_school') return commit([], event.isTrusted);
        draft = [...this.selectedSubjects];
        renderSubjects();
        popup.classList.add('show');
        popup.querySelector('.subject-option:enabled').focus({ preventScroll: true });
      });
    }
    for (const option of options) {
      option.addEventListener('click', () => {
        const subject = option.dataset.subject;
        if (draft.includes(subject)) draft = draft.filter(s => s !== subject);
        else if (draft.length < 3) draft.push(subject);
        renderSubjects();
      });
    }
    confirm.addEventListener('click', () => commit(draft));
    document.getElementById('subject-skip').addEventListener('click', () => commit([]));
    document.addEventListener('click', event => {
      if (!selector.contains(event.target)) close();
    });
    // WebKit may leave focus on <main> after a tap. Escape still closes the popup.
    document.addEventListener('keydown', event => {
      if (!selector.classList.contains('open')) return;
      if (event.key === 'Escape') close(true);
      if (event.key === 'Tab') requestAnimationFrame(() => {
        if (!selector.contains(document.activeElement)) close();
      });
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
    const switching = chat.isWaiting !== this.sendBtn.classList.contains('stopping');
    if (switching) this.sendBtn.innerHTML = icon(chat.isWaiting ? 'square' : 'arrow-up', 20);
    if (chat.isWaiting) {
      this.sendBtn.className = 'send-btn stopping';
      this.sendBtn.disabled = false;
    } else {
      this.sendBtn.className = hasContent && !processing ? 'send-btn active' : 'send-btn';
      this.sendBtn.disabled = !hasContent || processing;
    }
  }
}

const app = new App();
app.init();

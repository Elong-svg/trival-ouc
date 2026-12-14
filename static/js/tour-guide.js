import { loadMap, observeMapTiles, mapUnavailable } from './amap.js';
import { SPOTS, ROUTES, CATEGORY_CONFIG, spotMatches } from './tour-data.js';
import { TourMap } from './tour-map.js';
import { TourChat } from './tour-chat.js';
import storage from './storage.js';
import { icon } from './icons.js';

const CLASS_SESSION_KEY = 'yx.session.classroom';
const CLASS_LOGIN_NOTICE = '课堂登录已失效，请重新登录。';

class TourGuide {
  constructor() {
    this.gradeGroup = null;
    this.currentRoute = null;
    this.currentSpotIndex = 0;
    this.visitedSpots = [];
    this.spotVisits = {};
    this.completedTasks = {};
    this.tourMap = null;
    this.tourChat = null;
    this.tourSession = null;
    this.startTime = null;
    this.isInitialized = false;
    this._globalEventsBound = false;
  }

  init() {
    if (this.isInitialized) return;
    this.isInitialized = true;
    document.getElementById('tour-view').classList.remove('tour-active', 'tour-offline');
    document.querySelector('.tour-topbar-title').textContent = '研学导游';
    this._resetSearch(true);
    if (!this._globalEventsBound) {
      this._bindGlobalEvents();
      this._bindNavEvents();
      this._globalEventsBound = true;
    }
    this.mapReady = loadMap().then(() => true, () => false);
    const course = Number(new URLSearchParams(location.search).get('course'));
    document.getElementById('tour-menu-btn').disabled = Boolean(course);
    if (course) this._startClass(course);
    else this.showGradeModal();
  }

  async _startClass(course) {
    document.querySelector('.tour-topbar-title').textContent = '课堂导游';
    const token = sessionStorage.getItem(CLASS_SESSION_KEY);
    const container = document.getElementById('amap-container');
    this._showClassNotice(container, course, '正在检查课堂登录和课程状态…', false);
    if (!token) {
      this._showClassNotice(container, course, CLASS_LOGIN_NOTICE);
      return;
    }
    const lifecycle = this.mapReady;
    const response = await fetch('/api/campus/state', {
      headers: { Authorization: 'Bearer '+token }
    }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    if (!this.isInitialized || this.mapReady !== lifecycle) return;
    if (response?.status === 401) {
      this._clearExpiredClassSession(token);
      this._showClassNotice(container, course, CLASS_LOGIN_NOTICE);
      return;
    }
    if (!data) {
      this._showClassNotice(container, course, '暂时无法连接课堂，请返回课程后重试。');
      return;
    }
    const plan = data?.courses?.find(c => c.id === course && c.stage === 'open');
    const route = ROUTES.find(r => r.id === plan?.route);
    if (!route || data.me?.role !== 'classroom' ||
        !data.entries?.some(e => e.course === course && e.status === 'present')) {
      this._showClassNotice(container, course, '这节课程暂时无法进入导游，请返回课程查看状态。');
      return;
    }
    const archivedTasks = new Set();
    for (const milestone of data.milestones ?? []) {
      const {spot, task_no: index} = milestone;
      if (milestone.course === course && milestone.student === data.me.id && route.spotIds.includes(spot) &&
          Number.isInteger(index) && index >= 0 && index < SPOTS[spot].tasks.length) {
        archivedTasks.add(`${spot}-${index}`);
      }
    }
    this.classCourse = {course, token, archivedTasks};
    this.gradeGroup = 'middle_school';
    document.getElementById('tour-menu-btn').disabled = false;
    this._selectRoute(route);
  }

  _clearExpiredClassSession(token) {
    if (sessionStorage.getItem(CLASS_SESSION_KEY) !== token) return;
    sessionStorage.removeItem(CLASS_SESSION_KEY);
    sessionStorage.setItem('yx.signed-out.classroom', '1');
  }

  _classNotice(course, message, showLink = true) {
    const block = document.createElement('div');
    block.className = 'tour-class-notice';
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = message;
    block.append(status);
    if (showLink) {
      const back = document.createElement('a');
      back.href = '/classroom/courses/' + course;
      back.textContent = '返回课程';
      block.append(back);
    }
    return block;
  }

  _showClassNotice(container, course, message, showLink) {
    container.replaceChildren(this._classNotice(course, message, showLink));
  }

  async _submitClassAction(button, action, data, success) {
    const classroom = this.classCourse;
    if (classroom.expired) return;
    button.disabled = true;
    const result = await fetch('/api/campus/actions/' + action, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + classroom.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ course: classroom.course, ...data })
    }).catch(() => null);
    if (this.classCourse !== classroom) return;
    if (result?.status === 401) {
      classroom.expired = true;
      this._clearExpiredClassSession(classroom.token);
      button.replaceWith(this._classNotice(classroom.course, CLASS_LOGIN_NOTICE));
      this._updateInfoCard();
      return;
    }
    const error = result && !result.ok ? await result.json().catch(() => null) : null;
    button.textContent = result?.ok ? success : error?.error || '课堂同步失败，点击重试';
    button.disabled = Boolean(result?.ok);
    return Boolean(result?.ok);
  }

  destroy() {
    if (this.tourMap) { this.tourMap.destroy(); this.tourMap = null; }
    this.tourChat?.cancel();
    this._finishSession();
    clearTimeout(this.gradeTimer);
    clearTimeout(this.overlayTimer);
    document.getElementById('grade-modal').style.display = 'none';
    document.getElementById('amap-container').replaceChildren();
    this._resetSearch(true);
    document.getElementById('chat-input').value = '';
    this._hideAllModals();
    this.isInitialized = false;
    this.currentRoute = null;
    this.classCourse = null;
    this.currentSpotIndex = 0;
    this.visitedSpots = [];
    this.spotVisits = {};
    this.completedTasks = {};
    this.tourChat = null;
  }

  _bindGlobalEvents() {
    document.getElementById('route-drawer-close')?.addEventListener('click', () => this._closeDrawer('route-drawer'));
    document.getElementById('chat-drawer-close')?.addEventListener('click', () => this._closeDrawer('chat-drawer'));
    document.getElementById('tour-overlay')?.addEventListener('click', () => this._closeAllDrawers());
    document.getElementById('report-modal-backdrop')?.addEventListener('click', () => {
      document.getElementById('report-modal')?.classList.remove('show');
      this._hideOverlay();
    });

    document.addEventListener('keydown', e => {
      if (!this.isInitialized || e.key !== 'Escape') return;
      const grade = document.getElementById('grade-modal');
      if (grade.classList.contains('show')) grade.querySelector('.grade-dismiss').click();
      else if (!document.getElementById('tour-search-results').hidden) this._closeSearchResults();
      else this._closeAllDrawers();
    });
    const input = document.getElementById('tour-search-input');
    const clear = document.getElementById('tour-search-clear');
    input.oninput = () => {
      clear.style.display = input.value ? 'flex' : 'none';
      this._renderSearchResults();
    };
    input.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.isComposing) return;
      const result = document.querySelector('#tour-search-results:not([hidden]) button');
      if (result) {
        event.preventDefault();
        result.click();
      }
    });
    clear.onclick = () => {
      input.value = '';
      input.dispatchEvent(new Event('input'));
      input.focus();
    };
    document.getElementById('tour-view').addEventListener('click', event => {
      if (!event.composedPath().includes(input.closest('.tour-search-bar'))) this._closeSearchResults();
    });
  }

  _resetSearch(disabled) {
    const input = document.getElementById('tour-search-input');
    input.value = '';
    input.disabled = disabled;
    input.placeholder = '搜索沿途景点';
    input.setAttribute('aria-label', '搜索沿途景点');
    document.getElementById('tour-search-clear').style.display = 'none';
    this._closeSearchResults();
  }

  _closeSearchResults() {
    const results = document.getElementById('tour-search-results');
    results.hidden = true;
    results.replaceChildren();
  }

  _renderSearchResults() {
    const results = document.getElementById('tour-search-results');
    const input = document.getElementById('tour-search-input');
    const keyword = input.value.trim();
    this._closeSearchResults();
    if (!keyword || !this.currentRoute) return;

    this.currentRoute.spotIds.forEach((id, index) => {
      const spot = SPOTS[id];
      if (!spotMatches(spot, keyword)) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = spot.title || spot.name;
      button.onclick = () => {
        input.value = '';
        document.getElementById('tour-search-clear').style.display = 'none';
        this._closeSearchResults();
        this._onMapMarkerClick(id, index);
        input.blur();
      };
      results.append(button);
    });
    if (!results.childElementCount) {
      const empty = document.createElement('p');
      empty.setAttribute('role', 'status');
      empty.textContent = '当前路线没有这个景点。';
      results.append(empty);
      if (this.tourMap?.search) {
        const search = document.createElement('button');
        search.type = 'button';
        search.textContent = '搜索青岛地点';
        search.onclick = () => this._searchCityPlaces(keyword, results, input);
        results.append(search);
      }
    }
    results.hidden = false;
  }

  _searchCityPlaces(keyword, results, input) {
    const map = this.tourMap;
    if (!map?.search) return;
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = '正在查询青岛地点…';
    results.replaceChildren(status);
    const complete = (state, response) => {
      if (this.tourMap !== map || status.parentElement !== results) return;
      const tips = state === 'complete' ? response?.tips?.filter(tip => tip.location) ?? [] : [];
      if (tips.length === 0) {
        status.textContent = state === 'complete' || state === 'no_data' ? '没有找到可定位的地点。' : '青岛地点搜索暂不可用，请稍后重试。';
        return;
      }
      results.replaceChildren();
      for (const tip of tips) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = tip.name;
        button.onclick = () => {
          input.value = tip.name;
          this._closeSearchResults();
          input.blur();
          map.showPoi(tip);
        };
        results.append(button);
      }
    };
    try {
      map.search.search(keyword, complete);
    } catch {
      complete('error');
    }
  }

  _hideAllModals() {
    ['grade-modal', 'route-drawer', 'chat-drawer', 'report-modal', 'arrive-modal'].forEach(id => {
      document.getElementById(id)?.classList.remove('show', 'open');
    });
    const overlay = document.getElementById('tour-overlay');
    if (overlay) { overlay.classList.remove('show'); overlay.style.display = 'none'; }
    const infoCard = document.getElementById('route-info-card');
    if (infoCard) infoCard.style.display = 'none';
    const bottomNav = document.getElementById('bottom-nav');
    if (bottomNav) bottomNav.style.display = 'none';
  }

  _showOverlay() {
    const overlay = document.getElementById('tour-overlay');
    clearTimeout(this.overlayTimer);
    overlay.style.display = 'block';
    overlay.classList.add('show');
  }

  _hideOverlay() {
    const overlay = document.getElementById('tour-overlay');
    clearTimeout(this.overlayTimer);
    overlay.classList.remove('show');
    this.overlayTimer = setTimeout(() => { overlay.style.display = 'none'; }, 300);
  }

  _closeDrawer(id) {
    if (id === 'chat-drawer') this.tourChat?.cancel();
    document.getElementById(id)?.classList.remove('open');
    const chat = document.getElementById('chat-drawer');
    const route = document.getElementById('route-drawer');
    if (!chat?.classList.contains('open') && !route?.classList.contains('open')) {
      this._hideOverlay();
    }
  }

  _closeAllDrawers() {
    this._closeDrawer('route-drawer');
    this._closeDrawer('chat-drawer');
    document.getElementById('report-modal')?.classList.remove('show');
    document.getElementById('arrive-modal')?.classList.remove('show');
    this._hideOverlay();
  }

  showGradeModal() {
    const modal = document.getElementById('grade-modal');
    if (!modal) return;
    modal.style.display = 'flex';
    modal.classList.add('show');
    modal.querySelectorAll('.grade-card').forEach(card => card.classList.remove('active'));

    modal.querySelectorAll('.grade-card').forEach(card => {
      card.onclick = () => {
        this.gradeGroup = card.dataset.grade;
        modal.querySelectorAll('.grade-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        clearTimeout(this.gradeTimer);
        this.gradeTimer = setTimeout(() => {
          modal.classList.remove('show');
          modal.style.display = 'none';
          this.showRouteDrawer();
        }, 200);
      };
    });

    const dismiss = () => {
      modal.classList.remove('show');
      clearTimeout(this.gradeTimer);
      modal.style.display = 'none';
    };
    let close = modal.querySelector('.grade-dismiss');
    if (!close) {
      close = document.createElement('button');
      close.type = 'button';
      close.className = 'drawer-close-btn grade-dismiss';
      close.setAttribute('aria-label', '关闭学段选择');
      close.innerHTML = icon('x', 20);
      modal.querySelector('.grade-modal-content').append(close);
    }
    close.onclick = dismiss;
    modal.querySelector('.grade-modal-backdrop').onclick = dismiss;
  }

  showRouteDrawer() {
    const drawer = document.getElementById('route-drawer');
    const routeList = document.getElementById('route-list');
    if (!drawer || !routeList) return;

    routeList.innerHTML = '';
    ROUTES.forEach(route => {
      const isRecommended = route.gradeRecommend?.includes(this.gradeGroup);
      const categories = new Set(route.spotIds.map(id => SPOTS[id]?.category));
      const catIcons = [...categories].filter(category => CATEGORY_CONFIG[category])
        .map(category => icon(CATEGORY_CONFIG[category].icon, 14)).join(' ');

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'route-card' + (isRecommended ? ' route-card-recommended' : '');
      card.innerHTML = `
        <div class="route-card-header">
          <span class="route-icon">${icon(route.icon, 20)}</span>
          <span class="route-name">${route.name}</span>
          ${isRecommended ? '<span class="route-badge">推荐</span>' : ''}
        </div>
        <div class="route-desc">${route.description}</div>
        <div class="route-meta">
          <span>${icon('timer', 14)} ${route.estimatedTime}分钟</span>
          <span>${icon('map-pin', 14)} ${route.spotIds.length}个景点</span>
          <span>${catIcons}</span>
        </div>
        <div class="route-tags">${route.tags.map(t => `<span class="route-tag">${t}</span>`).join('')}</div>
      `;
      card.onclick = () => { this._closeDrawer('route-drawer'); this._selectRoute(route); };
      routeList.appendChild(card);
    });

    this._showOverlay();
    drawer.classList.add('open');
  }

  _finishSession() {
    if (!this.tourSession) return;
    this.tourSession.status = 'ended';
    this._autoSave();
    this.tourSession = null;
  }

  _selectRoute(route) {
    this._finishSession();
    this.currentRoute = route;
    const view = document.getElementById('tour-view');
    view.classList.add('tour-active');
    view.classList.remove('tour-offline');

    this.currentSpotIndex = 0;
    this.visitedSpots = [];
    this.spotVisits = {};
    this.completedTasks = Object.fromEntries(Array.from(this.classCourse?.archivedTasks ?? [], key => [key, true]));
    this.startTime = new Date();

    this.tourMap?.destroy();
    this.tourMap = null;
    this.tourChat?.cancel();
    document.getElementById('chat-input').value = '';
    this._resetSearch(false);
    this.tourChat = new TourChat();
    this.tourChat.init(this.gradeGroup);

    this.tourSession = {
      id: 'tour-' + Date.now(),
      routeId: route.id, gradeGroup: this.gradeGroup,
      startTime: this.startTime.toISOString(),
      spotVisits: [], status: 'active'
    };

    this._updateInfoCard();
    this._loadRouteMap(this.tourSession);

    document.getElementById('route-info-card').style.display = 'block';
    document.getElementById('bottom-nav').style.display = 'flex';

    this._updateNavButtonStates();
    this._showArriveConfirm();
    this._autoSave();
  }

  async _loadRouteMap(session) {
    const container = document.getElementById('amap-container');
    const view = document.getElementById('tour-view');
    this._showTourMapPreview(container, true);
    const locate = document.getElementById('locate-btn');
    const locateLabel = document.createElement('span');
    const search = document.getElementById('tour-search-input');
    locate.disabled = true;
    locateLabel.textContent = '地图加载中…';
    locate.innerHTML = icon('locate-fixed', 18);
    locate.append(locateLabel);
    try {
      await loadMap();
      if (this.tourSession !== session) return;
      view.classList.remove('tour-offline');
      container.replaceChildren();
      this.tourMap = new TourMap('amap-container');
      const note = document.createElement('p');
      note.className = 'tour-map-note';
      note.textContent = '正在加载地图底图…';
      container.append(note);
      observeMapTiles(this.tourMap.map, container, () => {
        note.textContent = '虚线表示研学站点顺序，点位供参考';
      });
      this.tourMap.loadRoute(session.routeId);
      this.tourMap.onMarkerClick = (id, index, action) => this._onMapMarkerClick(id, index, action);
      for (const id of this.visitedSpots) this.tourMap?.markSpotVisited(id);
      this.tourMap?.highlightCurrentSpot(this.currentRoute.spotIds[this.currentSpotIndex]);
      const plugins = this.tourMap.initPlugins();
      plugins.location.then(ready => {
        if (this.tourSession !== session) return;
        locate.disabled = !ready;
        locateLabel.textContent = ready ? '使用当前位置' : '定位暂不可用，请选择景点';
      });
      plugins.search.then(ready => {
        if (!ready || this.tourSession !== session) return;
        search.placeholder = '搜索沿途景点或青岛地点';
        search.setAttribute('aria-label', '搜索沿途景点或青岛地点');
        if (!document.getElementById('tour-search-results').hidden) this._renderSearchResults();
      });
    } catch {
      if (this.tourSession !== session) return;
      this.tourMap?.destroy();
      this.tourMap = null;
      this._showTourMapPreview(container, false);
      locateLabel.textContent = '地图暂不可用，请选择景点';
    }
  }

  _showTourMapPreview(container, loading) {
    if (loading) {
      container.dataset.mapState = 'loading';
      const status = document.createElement('p');
      status.className = 'map-fallback';
      status.setAttribute('role', 'status');
      status.textContent = '正在加载实时地图…';
      container.replaceChildren(status);
    } else {
      mapUnavailable(container, () => this._loadRouteMap(this.tourSession));
    }
    const photo = document.createElement('img');
    photo.alt = '';
    photo.className = 'tour-offline-photo';
    container.prepend(photo);
    document.getElementById('tour-view').classList.add('tour-offline');
    this._updateOfflinePhoto();
  }

  _onMapMarkerClick(spotId, index, action) {
    this._moveToSpot(index);
    if (action === 'guide') return this._openChatForSpot(spotId);
    if (action === 'arrive') return this._confirmArrival(spotId);
    this._autoSave();
    this.tourMap?.highlightCurrentSpot(spotId);
    this._updateInfoCard();
    this._updateNavButtonStates();
  }

  _moveToSpot(index) {
    if (this.currentSpotIndex === index) return;
    if (document.getElementById('chat-drawer').classList.contains('open')) this._closeDrawer('chat-drawer');
    document.getElementById('chat-input').value = '';
    this.currentSpotIndex = index;
  }

  _showArriveConfirm() {
    const modal = document.getElementById('arrive-modal');
    if (!modal || !this.currentRoute) return;

    const list = modal.querySelector('.arrive-spot-list');
    if (list) {
      list.innerHTML = this.currentRoute.spotIds.map((id, i) => {
        const s = SPOTS[id];
        const cat = CATEGORY_CONFIG[s.category];
        const isCurrent = i === this.currentSpotIndex;
        const isVisited = this.visitedSpots.includes(id);
        return `
          <button class="arrive-spot-item ${isCurrent ? 'current' : ''} ${isVisited ? 'visited' : ''}" data-spot-id="${id}" data-index="${i}">
            <span class="arrive-spot-icon">${icon(cat.icon, 18)}</span>
            <span class="arrive-spot-name">${s.title || s.name}</span>
            ${isVisited ? `<span class="arrive-spot-check" aria-label="已打卡">${icon('check', 16)}</span>` : ''}
          </button>
        `;
      }).join('');

      list.querySelectorAll('.arrive-spot-item').forEach(btn => {
        btn.onclick = () => {
          this._moveToSpot(Number(btn.dataset.index));
          this._confirmArrival(btn.dataset.spotId);
          modal.classList.remove('show');
          this._hideOverlay();
          this._updateNavButtonStates();
        };
      });
    }

    modal.querySelector('.arrive-title').textContent = '你当前在哪个景点附近？';
    modal.classList.add('show');
    this._showOverlay();

    const closeBtn = document.getElementById('arrive-modal-close');
    if (closeBtn) closeBtn.onclick = () => { modal.classList.remove('show'); this._hideOverlay(); };

    const backdrop = modal.querySelector('.arrive-modal-backdrop');
    if (backdrop) backdrop.onclick = () => { modal.classList.remove('show'); this._hideOverlay(); };

    const locateBtn = document.getElementById('locate-btn');
    if (locateBtn) locateBtn.onclick = () => {
      this.tourMap?.locate(success => {
        if (!success) {
          locateBtn.querySelector('span').textContent = '定位失败，请选择景点或重试';
          return;
        }
        modal.classList.remove('show');
        this._hideOverlay();
      });
    };
  }

  _confirmArrival(spotId) {
    if (!this.visitedSpots.includes(spotId)) {
      this.visitedSpots.push(spotId);
      const visit = {
        spotId, arrivedAt: new Date().toISOString(),
        aiExplanationAsked: false, followupQuestions: 0,
        tasksCompleted: this.classCourse ? this._countSpotTasks(spotId) : 0
      };
      this.spotVisits[spotId] = visit;
      this.tourSession.spotVisits.push(visit);
      this.tourMap?.markSpotVisited(spotId);
    }
    this.tourMap?.highlightCurrentSpot(spotId);
    this._updateInfoCard();
    this._updateNavButtonStates();
    this._autoSave();
  }

  _openChatForSpot(spotId) {
    if (!this.tourChat) return;
    const session = this.tourSession;
    this._confirmArrival(spotId);
    const visit = this.spotVisits[spotId];

    const chatDrawer = document.getElementById('chat-drawer');
    const chatMessages = document.getElementById('chat-messages');
    document.getElementById('chat-input').value = '';
    chatMessages.replaceChildren();
    chatDrawer.querySelector('.tour-chat-input').style.display = '';
    chatDrawer.classList.add('open');
    this._showOverlay();

    const chatTitle = chatDrawer.querySelector('.tour-chat-title');
    if (chatTitle) chatTitle.textContent = `AI讲解 · ${SPOTS[spotId].title || SPOTS[spotId].name}`;

    this.tourChat.requestSpotExplanation(spotId, chatMessages, () => {
      if (this.tourSession === session) {
        visit.aiExplanationAsked = true;
        this._autoSave();
      }
    });
  }

  _bindNavEvents() {

    document.getElementById('prev-btn')?.addEventListener('click', () => {
      if (!this.currentRoute || this.currentSpotIndex <= 0) return;
      this._moveToSpot(this.currentSpotIndex - 1);
      const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
      this.tourMap?.highlightCurrentSpot(spotId);
      this._updateInfoCard();
      this._updateNavButtonStates();
      this._autoSave();
    });

    document.getElementById('next-btn')?.addEventListener('click', () => {
      if (!this.currentRoute || this.currentSpotIndex >= this.currentRoute.spotIds.length - 1) return;
      const oldSpotId = this.currentRoute.spotIds[this.currentSpotIndex];
      this._confirmArrival(oldSpotId);
      this._moveToSpot(this.currentSpotIndex + 1);
      const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
      this.tourMap?.highlightCurrentSpot(spotId);
      this._updateInfoCard();
      this._updateNavButtonStates();
      this._autoSave();
    });

    document.getElementById('guide-btn')?.addEventListener('click', () => {
      if (!this.currentRoute) return;
      const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
      this._openChatForSpot(spotId);
    });

    document.getElementById('task-btn')?.addEventListener('click', () => {
      if (!this.currentRoute) return;
      this._showTasksPanel();
    });

    document.getElementById('report-btn')?.addEventListener('click', () => {
      this._showReport();
    });

    document.getElementById('chat-send')?.addEventListener('click', () => this._sendChatMessage());

    document.getElementById('chat-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        this._sendChatMessage();
      }
    });
  }

  _updateNavButtonStates() {
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    if (prevBtn) prevBtn.disabled = !this.currentRoute || this.currentSpotIndex <= 0;
    if (nextBtn) nextBtn.disabled = !this.currentRoute || this.currentSpotIndex >= this.currentRoute.spotIds.length - 1;
  }

  _sendChatMessage() {
    if (!this.tourChat || !this.currentRoute) return;
    const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
    if (this.tourChat.currentSpot?.id !== spotId) return;
    const input = document.getElementById('chat-input');
    const question = input?.value?.trim();
    if (!question || this.tourChat.isWaiting) return;
    input.value = '';
    const chatMessages = document.getElementById('chat-messages');
    this.tourChat.sendFollowup(question, chatMessages);

    if (this.spotVisits[spotId]) this.spotVisits[spotId].followupQuestions++;
    this._autoSave();
  }

  _updateInfoCard() {
    const card = document.getElementById('route-info-card');
    if (!card || !this.currentRoute) return;

    const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
    const spot = SPOTS[spotId];
    const catConfig = CATEGORY_CONFIG[spot.category];

    card.innerHTML = `
      <div class="info-card-route">${this.currentRoute.name}</div>
      <div class="info-card-spot">
        <h2 class="info-card-spot-name">${spot.title || spot.name}</h2>
        <span class="info-card-cat">${icon(catConfig.icon, 14)} ${catConfig.label}</span>
      </div>
      <p class="info-card-description">${spot.shortDesc}</p>
      <div class="info-card-progress">
        <div class="info-card-progress-bar">
          <div class="info-card-progress-fill" style="width:${((this.currentSpotIndex + 1) / this.currentRoute.spotIds.length * 100)}%"></div>
        </div>
        <span class="info-card-progress-text">${this.currentSpotIndex + 1}/${this.currentRoute.spotIds.length}</span>
      </div>
      <div class="info-card-hint">
        ${this.currentSpotIndex < this.currentRoute.spotIds.length - 1
          ? `下一站 · ${SPOTS[this.currentRoute.spotIds[this.currentSpotIndex + 1]].title || SPOTS[this.currentRoute.spotIds[this.currentSpotIndex + 1]].name}`
          : '已是最后一站'}
      </div>
      <button type="button" class="info-card-choose">${icon('map-pin', 16)} 选择站点</button>
    `;
    card.querySelector('.info-card-choose').onclick = () => this._showArriveConfirm();
    this._updateOfflinePhoto();

    if (this.classCourse) {
      if (this.classCourse.expired) {
        card.append(this._classNotice(this.classCourse.course, CLASS_LOGIN_NOTICE));
      } else {
        const check = document.createElement('button');
        check.type = 'button';
        check.className = 'class-check';
        check.textContent = '向老师上报此站打卡';
        check.onclick = () => this._submitClassAction(check, 'visit', { spot: spotId }, '已上报本课打卡');
        card.append(check);
      }
    }
    card.classList.remove('updated');
    void card.offsetWidth;
    card.classList.add('updated');
    setTimeout(() => card.classList.remove('updated'), 450);
  }

  _updateOfflinePhoto() {
    const photo = document.querySelector('.tour-offline-photo');
    if (!photo || !this.currentRoute) return;
    const spot = SPOTS[this.currentRoute.spotIds[this.currentSpotIndex]];
    photo.src = `images/spots/${spot.id}.webp`;
    photo.alt = spot.photoAlt;
    photo.style.objectPosition = spot.photoPosition || '50% 50%';
  }

  _countSpotTasks(spotId) {
    return SPOTS[spotId].tasks?.filter((_, index) => this.completedTasks[`${spotId}-${index}`]).length ?? 0;
  }

  _showTasksPanel() {
    const spotId = this.currentRoute.spotIds[this.currentSpotIndex];
    const spot = SPOTS[spotId];
    if (!spot?.tasks?.length) return;

    const chatDrawer = document.getElementById('chat-drawer');
    const chatMessages = document.getElementById('chat-messages');

    this.tourChat.cancel();
    chatMessages.replaceChildren();
    chatDrawer.querySelector('.tour-chat-input').style.display = 'none';
    if (!chatDrawer.classList.contains('open')) {
      chatDrawer.classList.add('open');
      this._showOverlay();
    }

    const chatTitle = chatDrawer.querySelector('.tour-chat-title');
    if (chatTitle) chatTitle.textContent = `研学任务 - ${spot.name}`;

    const taskHtml = spot.tasks.map((task, i) => {
      const key = spotId + '-' + i;
      const done = this.completedTasks[key];
      const archived = this.classCourse?.archivedTasks.has(key);
      const [typeIcon, typeLabel] = { observe: ['search', '观察'], think: ['brain', '思考'], explore: ['compass', '探索'] }[task.type] || ['clipboard-list', ''];
      return `
        <div class="tour-task-item ${done && !archived ? 'tour-task-done' : ''}" data-task-key="${key}">
          <span class="tour-task-type">${icon(typeIcon, 14)} ${typeLabel}</span>
          <span class="tour-task-text">${task.text}${archived ? '<br><small>已入档</small>' : ''}</span>
          <button class="tour-task-check" data-task-key="${key}" aria-label="${archived ? '任务已入档' : '标记任务完成'}"
            aria-pressed="${Boolean(done)}" ${archived ? 'disabled' : ''}>${icon(done ? 'square-check' : 'square', 18)}</button>
        </div>
      `;
    }).join('');

    const taskEl = document.createElement('div');
    taskEl.className = 'tour-msg tour-msg-system';
    taskEl.innerHTML = `<div class="tour-tasks-panel"><div class="tour-tasks-title">${icon('clipboard-list')} 研学任务</div>${taskHtml}</div>`;

    chatMessages.appendChild(taskEl);
    chatMessages.scrollTop = chatMessages.scrollHeight;

    taskEl.querySelectorAll('.tour-task-check:not(:disabled)').forEach(btn => {
      btn.onclick = () => {
        const key = btn.dataset.taskKey;
        this.completedTasks[key] = !this.completedTasks[key];
        const item = btn.closest('.tour-task-item');
        item.classList.toggle('tour-task-done', this.completedTasks[key]);
        btn.innerHTML = icon(this.completedTasks[key] ? 'square-check' : 'square', 18);
        btn.setAttribute('aria-pressed', String(this.completedTasks[key]));
        if (this.spotVisits[spotId]) {
          this.spotVisits[spotId].tasksCompleted = this._countSpotTasks(spotId);
        }
        this._autoSave();
      };
    });
  }

  _showReport() {
    const modal = document.getElementById('report-modal');
    if (!modal) return;

    const now = new Date();
    const duration = Math.round((now - this.startTime) / 60000);
    const totalSpots = this.currentRoute.spotIds.length;
    const visitedCount = this.visitedSpots.length;
    const totalQuestions = Object.values(this.spotVisits).reduce((s, v) => s + (v.followupQuestions || 0), 0);
    const aiCount = Object.values(this.spotVisits).filter(v => v.aiExplanationAsked).length;
    const totalTasks = this.currentRoute.spotIds.reduce((s, id) => s + (SPOTS[id].tasks?.length || 0), 0);
    const completedKeys = Object.keys(this.completedTasks).filter(key => this.completedTasks[key]);
    const doneTasks = completedKeys.length;
    const classroom = this.classCourse;
    const tasksToShare = classroom ? completedKeys.filter(key => !classroom.archivedTasks.has(key)) : [];

    const achievements = [];
    if (visitedCount >= totalSpots) achievements.push(['flag', '全程打卡']);
    if (aiCount >= totalSpots) achievements.push(['mic', 'AI通']);
    if (totalQuestions >= 5) achievements.push(['message-circle', '好奇宝宝']);
    if (doneTasks >= totalTasks && totalTasks > 0) achievements.push(['square-check', '任务达人']);
    if (achievements.length === 0) achievements.push(['star', '初探海大']);

    const content = modal.querySelector('.report-content');
    if (!content) return;

    content.innerHTML = `
      <h2>${icon('chart-column', 22)} 研学报告</h2>
      <div class="report-section">
        <h3>${icon(this.currentRoute.icon)} ${this.currentRoute.name}</h3>
        <div class="report-stats">
          <div class="report-stat"><span class="report-stat-num">${duration}</span><span class="report-stat-label">分钟</span></div>
          <div class="report-stat"><span class="report-stat-num">${visitedCount}/${totalSpots}</span><span class="report-stat-label">景点</span></div>
          <div class="report-stat"><span class="report-stat-num">${aiCount}</span><span class="report-stat-label">AI讲解</span></div>
          <div class="report-stat"><span class="report-stat-num">${doneTasks}/${totalTasks}</span><span class="report-stat-label">任务</span></div>
        </div>
      </div>
      <div class="report-section">
        <h4>${icon('map-pin')} 访问记录</h4>
        ${this.visitedSpots.map(id => {
          const s = SPOTS[id]; const v = this.spotVisits[id];
          const time = v ? new Date(v.arrivedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : '';
          return `<div class="report-visit"><span>${icon(CATEGORY_CONFIG[s.category].icon)} ${s.name}</span><span>${time}</span></div>`;
        }).join('') || '<p style="color:var(--gray-400)">暂无访问记录</p>'}
      </div>
      <div class="report-section">
        <h4>${icon('trophy')} 成就</h4>
        <div class="report-achievements">${achievements.map(([symbol, label]) => `<span class="report-badge">${icon(symbol, 14)} ${label}</span>`).join('')}</div>
      </div>
      ${classroom && !classroom.expired && doneTasks ? `
        <button class="class-check" id="share-tasks" ${tasksToShare.length ? '' : 'disabled'}>
          ${tasksToShare.length ? '将已完成任务追加到课堂档案' : '已同步至课堂档案'}
        </button>
        <small>已入档 ${classroom.archivedTasks.size} 项。教师和绑定家长可见，不含问答原文。</small>` : ''}
      <div class="report-actions">
        <button id="close-report" class="report-btn report-btn-secondary">关闭</button>
        <button id="restart-tour" class="report-btn report-btn-primary">重新开始</button>
      </div>
    `;

    modal.classList.add('show');
    this._showOverlay();

    const share = content.querySelector('#share-tasks');
    if (classroom?.expired) {
      content.querySelector('.report-actions').before(this._classNotice(classroom.course, CLASS_LOGIN_NOTICE));
    } else if (share && tasksToShare.length) share.onclick = async () => {
      const saved = await this._submitClassAction(share, 'report', { tasks: tasksToShare }, '已同步至课堂档案');
      if (!saved || this.classCourse !== classroom) return;
      for (const key of tasksToShare) {
        classroom.archivedTasks.add(key);
        this.completedTasks[key] = true;
      }
      for (const visit of Object.values(this.spotVisits)) visit.tasksCompleted = this._countSpotTasks(visit.spotId);
      this._autoSave();
      if (modal.classList.contains('show')) this._showReport();
      if (document.querySelector('#chat-drawer.open .tour-tasks-panel')) this._showTasksPanel();
    };
    document.getElementById('close-report').onclick = () => { modal.classList.remove('show'); this._hideOverlay(); };
    document.getElementById('restart-tour').onclick = () => { modal.classList.remove('show'); this._hideOverlay(); this.destroy(); this.init(); };
  }

  async _autoSave() {
    if (this.tourSession) {
      this.tourSession.currentSpotIndex = this.currentSpotIndex;
      this.tourSession.visitedSpots = [...this.visitedSpots];
      this.tourSession.completedTasks = { ...this.completedTasks };
      this.tourSession.updatedAt = new Date().toISOString();
      try { await storage.saveTourSession(this.tourSession); } catch {
        console.warn('行程暂时无法保存到此浏览器');
      }
    }
  }
}

const tourGuide = new TourGuide();
export default tourGuide;

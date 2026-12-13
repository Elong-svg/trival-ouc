import { SPOTS, ROUTES, CATEGORY_CONFIG } from './tour-data.js';

import { loadMapPlugin, OUC_CENTER } from './amap.js';
import { escapeHtml } from './utils.js';

export class TourMap {
  constructor(containerId) {
    this.markers = {};
    this.searchMarkers = [];
    this.routeLines = [];
    this.routeLine = null;
    this.currentRoute = null;
    this.infoWindow = null;
    this.onMarkerClick = null;
    this.walking = null;
    this.driving = null;
    this._init(containerId);
  }

  _init(containerId) {
    this.map = new AMap.Map(containerId, { zoom: 17, center: OUC_CENTER, resizeEnable: true, zooms: [14, 19], viewMode: '2D' });
    this.infoWindow = new AMap.InfoWindow({ offset: new AMap.Pixel(0, -30), closeWhenClickMap: true });
    this._initMapButtons();
  }

  initPlugins() {
    const prepare = (name, create) => loadMapPlugin(AMap, name).then(Plugin => {
      if (!this.map) return false;
      create(Plugin);
      return true;
    }).catch(() => false);
    prepare('Scale', Scale => this.map.addControl(new Scale()));
    return {
      search: prepare('AutoComplete', AutoComplete => {
        this.search = new AutoComplete({ city: '青岛', citylimit: true });
      }),
      location: prepare('Geolocation', Geolocation => {
        this.geolocation = new Geolocation({
          enableHighAccuracy: true,
          timeout: 10000,
          showButton: false,
          zoomToAccuracy: true,
          showMarker: true,
          showCircle: true
        });
        this.map.addControl(this.geolocation);
      })
    };
  }

  showPoi(poi) {
    this._clearTemp();
    const raw = poi.location || poi.lnglat;
    const loc = typeof raw === 'string' ? raw.split(',').map(Number) : [raw?.lng ?? raw?.[0], raw?.lat ?? raw?.[1]];
    if (loc.length !== 2 || !loc.every(Number.isFinite)) return;

    const marker = new AMap.Marker({ position: loc, title: poi.name, animation: 'AMAP_ANIMATION_DROP' });
    this.map.add(marker);
    this.searchMarkers.push(marker);
    this.map.setCenter(loc);
    this.map.setZoom(17);

    const info = document.createElement('div');
    info.innerHTML = `
      <div style="padding:12px 16px;min-width:220px">
        <div style="font-weight:700;font-size:15px;margin-bottom:6px">${escapeHtml(poi.name)}</div>
        <div style="font-size:12px;color:#666;margin-bottom:12px">${escapeHtml(poi.address || poi.district || '')}</div>
        <div style="display:flex;gap:10px">
          <button class="route-btn" data-type="walking" style="flex:1;padding:10px;border:none;border-radius:8px;background:#3B82F6;color:white;font-size:14px;font-weight:600;cursor:pointer">🚶 步行</button>
          <button class="route-btn" data-type="driving" style="flex:1;padding:10px;border:none;border-radius:8px;background:#10B981;color:white;font-size:14px;font-weight:600;cursor:pointer">🚗 驾车</button>
        </div>
      </div>`;
    info.querySelectorAll('.route-btn').forEach(btn => {
      btn.onclick = () => {
        this.infoWindow.close();
        this._planRoute(OUC_CENTER, loc, btn.dataset.type, poi.name);
      };
    });
    this.infoWindow.setContent(info);
    this.infoWindow.open(this.map, loc);
  }

  async _planRoute(start, end, type, poiName) {
    this._clearTemp();
    const request = this.routeRequest;
    const isCurrent = () => this.map && request === this.routeRequest;
    const showFailure = () => {
      if (!isCurrent()) return;
      this.infoWindow.setContent('<p class="spot-info">路线暂时无法规划，请稍后重试。</p>');
      this.infoWindow.open(this.map, end);
    };
    try {
      if (!this[type]) {
        const Route = await loadMapPlugin(AMap, type === 'walking' ? 'Walking' : 'Driving');
        if (!isCurrent()) return;
        this[type] = new Route({ map: this.map, hideMarkers: false, autoFitView: true });
      }
      this[type].search(start, end, (s, r) => {
        if (!isCurrent()) return;
        if (s !== 'complete' || !r?.routes?.[0]?.steps) return showFailure();
        const route = r.routes[0], color = type === 'walking' ? '#3B82F6' : '#10B981';
        route.steps.forEach(step => {
          if (step.path?.length > 1) {
            const line = new AMap.Polyline({ path: step.path.map(p => [p.lng || p[0], p.lat || p[1]]), strokeColor: color, strokeWeight: 5, strokeOpacity: 0.85, lineJoin: 'round', lineCap: 'round', zIndex: 200 });
            this.map.add(line); this.routeLines.push(line);
          }
        });
        ['起', '终'].forEach((label, i) => {
          const pos = i === 0 ? (r.origin || OUC_CENTER) : (r.destination || end);
          const bg = i === 0 ? '#3B82F6' : '#EF4444';
          const mk = new AMap.Marker({ position: pos, content: `<div style="width:28px;height:28px;background:${bg};border-radius:50%;color:white;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3)">${label}</div>`, offset: new AMap.Pixel(-14, -14), zIndex: 250 });
          this.map.add(mk); this.routeLines.push(mk);
        });
        const km = route.distance ? (route.distance / 1000).toFixed(1) : '--';
        const min = route.time ? Math.round(route.time / 60) : '--';
        const icon = type === 'walking' ? '🚶' : '🚗';
        this.infoWindow.setContent(`<div style="padding:12px 16px;min-width:220px"><div style="font-weight:700;font-size:14px;margin-bottom:4px">${icon} ${type === 'walking' ? '步行' : '驾车'}路线</div><div style="font-size:12px;color:#888;margin-bottom:10px">${escapeHtml(poiName || '')}</div><div style="display:flex;gap:20px;font-size:14px;color:#333"><span>📍 ${km}公里</span><span>⏱ ${min}分钟</span></div></div>`);
        this.infoWindow.open(this.map, r.destination || end);
        this.map.setFitView(null, false, [80, 20, 80, 20]);
      });
    } catch {
      showFailure();
    }
  }

  _clearTemp() {
    this.routeRequest = Symbol();
    this.searchMarkers.forEach(m => this.map.remove(m));
    this.routeLines.forEach(m => this.map.remove(m));
    this.searchMarkers = []; this.routeLines = [];
    this.walking?.clear(); this.driving?.clear();
  }

  _initMapButtons() {
    const locateBtn = document.createElement('button');
    locateBtn.type = 'button';
    locateBtn.setAttribute('aria-label', '回到鱼山校园');
    locateBtn.className = 'map-locate-btn';
    locateBtn.innerHTML = '<svg width="20" height="20" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="3" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="10" r="7" stroke="currentColor" stroke-width="1.5" stroke-dasharray="2 2"/><line x1="10" y1="1" x2="10" y2="5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="10" y1="15" x2="10" y2="19" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="1" y1="10" x2="5" y2="10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><line x1="15" y1="10" x2="19" y2="10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
    locateBtn.addEventListener('click', () => {
      this._clearTemp();
      this.map.setCenter(OUC_CENTER);
      this.map.setZoom(17);
    });
    this.map.getContainer().appendChild(locateBtn);

    const zoomIn = document.createElement('button');
    zoomIn.type = 'button';
    zoomIn.setAttribute('aria-label', '放大地图');
    zoomIn.className = 'map-zoom-btn';
    zoomIn.innerHTML = '+';
    zoomIn.addEventListener('click', () => this.map.zoomIn());
    this.map.getContainer().appendChild(zoomIn);

    const zoomOut = document.createElement('button');
    zoomOut.type = 'button';
    zoomOut.setAttribute('aria-label', '缩小地图');
    zoomOut.className = 'map-zoom-btn';
    zoomOut.style.bottom = '212px';
    zoomOut.innerHTML = '−';
    zoomOut.addEventListener('click', () => this.map.zoomOut());
    this.map.getContainer().appendChild(zoomOut);
  }

  loadRoute(routeId) {
    this.currentRoute = ROUTES.find(r => r.id === routeId);
    if (!this.currentRoute) return;

    this._clearTemp();
    this.clearMarkers();

    this.currentRoute.spotIds.forEach((id, i) => this._addMarker(SPOTS[id], i));

    const coords = this.currentRoute.spotIds.map(id => SPOTS[id].coord);
    this._drawRoute(coords);

    this.map.setCenter(OUC_CENTER);
    this.map.setZoom(17);
  }

  _addMarker(spot, index) {
    const cfg = CATEGORY_CONFIG[spot.category] || CATEGORY_CONFIG.facility;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `spot-marker ${cfg.markerClass}`;
    el.setAttribute('aria-label', `第 ${index + 1} 站 ${spot.title || spot.name}`);
    el.innerHTML = `<span class="spot-marker-num">${index + 1}</span>`;

    const marker = new AMap.Marker({
      position: spot.coord,
      content: el,
      offset: new AMap.Pixel(-22, -32),
      zIndex: 100
    });

    const open = () => {
      this._showInfo(spot, index);
      this.onMarkerClick?.(spot.id, index);
    };
    marker.on('click', open);
    el.addEventListener('click', event => {
      if (event.detail === 0) {
        event.stopPropagation();
        open();
      }
    });

    this.map.add(marker);
    this.markers[spot.id] = { marker, el, visited: false };
  }

  _drawRoute(coords) {
    if (this.routeLine) this.map.remove(this.routeLine);
    this.routeLine = new AMap.Polyline({
      path: coords,
      strokeColor: '#3B82F6',
      strokeWeight: 3,
      strokeOpacity: 0.6,
      strokeStyle: 'dashed',
      lineJoin: 'round',
      showDir: true,
      map: this.map,
      zIndex: 50
    });
  }

  _showInfo(spot, index) {
    const info = document.createElement('div');
    info.innerHTML = `
      <div class="spot-info">
        <img class="spot-info-photo" src="images/spots/${spot.id}.webp" alt="${spot.photoAlt}"
          style="object-position:${spot.photoPosition || '50% 50%'}" width="216" height="104">
        <div class="spot-info-name">${spot.title || spot.name}</div>
        <div class="spot-info-desc">${spot.shortDesc}</div>
        <div class="spot-info-btns">
          <button class="spot-info-btn">AI讲解</button>
          <button class="spot-info-btn">确认到达</button>
        </div>
      </div>
    `;
    const [guide, arrive] = info.querySelectorAll('button');
    guide.onclick = () => this.onMarkerClick(spot.id, index, 'guide');
    arrive.onclick = () => this.onMarkerClick(spot.id, index, 'arrive');
    this.infoWindow.setContent(info);
    this.infoWindow.open(this.map, spot.coord);
  }

  highlightCurrentSpot(spotId) {
    for (const [id, marker] of Object.entries(this.markers)) {
      marker.el.classList.toggle('marker-current', id === spotId);
      marker.el.classList.toggle('marker-visited', id !== spotId && marker.visited);
      marker.el.setAttribute('aria-pressed', String(id === spotId));
      if (id === spotId) this.map.panTo(marker.marker.getPosition());
    }
  }

  markSpotVisited(spotId) {
    if (this.markers[spotId]) this.markers[spotId].visited = true;
  }

  locate(callback) {
    if (!this.geolocation) return callback(false);
    this.geolocation.getCurrentPosition((status, result) => {
      if (!this.map) return;
      if (status === 'complete' && result.position) {
        this.map.panTo(result.position);
        callback(true);
      } else callback(false);
    });
  }

  clearMarkers() {
    Object.values(this.markers).forEach(d => this.map.remove(d.marker));
    this.markers = {};
    if (this.infoWindow) this.infoWindow.close();
  }

  destroy() {
    this._clearTemp();
    this.clearMarkers();
    if (this.routeLine) { this.map.remove(this.routeLine); this.routeLine = null; }
    if (this.map) { this.map.destroy(); this.map = null; }
  }
}

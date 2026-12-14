import { icon } from './icons.js';

// Existing tour coordinates, shared by the two map views.
export const OUC_CENTER = [120.3369, 36.0636];
let loading;
let loadAttempt = 0;

function readySDK() {
  const sdk = window.AMap;
  return ['Map', 'Marker', 'Pixel', 'InfoWindow', 'Polyline', 'plugin'].every(name => typeof sdk?.[name] === 'function') ? sdk : null;
}

async function mapKey() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/api/map-config', { signal: controller.signal, priority: 'high' });
    if (!response.ok) throw new Error('地图配置暂不可用');
    const { key } = await response.json();
    if (!key) throw new Error('地图未配置');
    return key;
  } finally {
    clearTimeout(timeout);
  }
}

async function loadSDK() {
  const key = await mapKey();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const callback = 'yxAMapReady' + ++loadAttempt;
    const params = new URLSearchParams({ v: '2.0', key, callback });
    script.src = 'https://webapi.amap.com/maps?' + params;
    script.async = true;
    const finish = (sdk, message) => {
      clearTimeout(timeout);
      // The SDK can invoke the per-attempt callback even after its script was removed.
      window[callback] = () => {};
      script.onload = script.onerror = null;
      if (sdk) resolve(sdk);
      else {
        script.remove();
        reject(new Error(message));
      }
    };
    const timeout = setTimeout(() => finish(null, '地图加载超时'), 45000);
    window[callback] = () => finish(readySDK(), '地图组件尚未初始化');
    script.onload = () => {
      const sdk = readySDK();
      if (sdk) finish(sdk);
    };
    script.onerror = () => finish(null, '地图加载失败');
    document.head.appendChild(script);
  });
}

export function loadMap() {
  if (loading) return loading;
  const sdk = readySDK();
  if (sdk) return Promise.resolve(sdk);
  loading = loadSDK().catch(error => { loading = null; throw error; });
  return loading;
}

export function loadMapPlugin(sdk, name) {
  if (typeof sdk[name] === 'function') return Promise.resolve(sdk[name]);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('地图功能加载超时')), 30000);
    try {
      sdk.plugin('AMap.' + name, () => {
        clearTimeout(timeout);
        if (typeof sdk[name] === 'function') resolve(sdk[name]);
        else reject(new Error('地图功能未初始化'));
      });
    } catch (error) {
      clearTimeout(timeout);
      reject(error);
    }
  });
}

export function amapPlaceUrl(keyword = '中国海洋大学鱼山校区') {
  return 'https://uri.amap.com/search?' + new URLSearchParams({ keyword, city: '青岛', callnative: '0' });
}

export function observeMapTiles(map, container, onReady) {
  container.dataset.mapState = 'loading';
  map.on('complete', () => {
    container.dataset.mapState = 'ready';
    onReady();
  });
}

export function mapUnavailable(container, retry) {
  container.dataset.mapState = 'unavailable';
  const message = document.createElement('div');
  message.className = 'map-fallback';
  message.innerHTML = `
    <strong>实时地图暂不可用</strong>
    <p role="status">校内景点仍可浏览。</p>
    <div class="map-fallback-actions">
      <button type="button">重试地图</button>
      <a href="${amapPlaceUrl()}" aria-label="在高德查看鱼山校区">打开高德 ${icon('arrow-up-right', 14)}</a>
    </div>
  `;
  message.querySelector('button').addEventListener('click', retry, { once: true });
  container.replaceChildren(message);
}

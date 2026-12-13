// Existing tour coordinates, shared by the two map views.
export const OUC_CENTER = [120.3369, 36.0636];
let loading;

async function loadSDK() {
  const response = await fetch('/api/map-config', { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error('地图配置暂不可用');
  const { key } = await response.json();
  if (!key) throw new Error('地图未配置');
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const plugins = ['Scale', 'ToolBar', 'MapType', 'PlaceSearch', 'AutoComplete', 'Walking', 'Driving', 'Geolocation'];
    const params = new URLSearchParams({ v: '2.0', key, plugin: plugins.map(p => 'AMap.' + p).join(',') });
    script.src = 'https://webapi.amap.com/maps?' + params;
    const fail = message => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error(message));
    };
    const timeout = setTimeout(() => fail('地图加载超时'), 10000);
    script.onload = () => {
      clearTimeout(timeout);
      if (window.AMap?.Map) resolve();
      else fail('地图不可用');
    };
    script.onerror = () => fail('地图加载失败');
    document.head.appendChild(script);
  });
}

export function loadMap() {
  if (window.AMap?.Map) return Promise.resolve();
  loading ??= loadSDK().catch(error => { loading = null; throw error; });
  return loading;
}

export function amapPlaceUrl(keyword = '中国海洋大学鱼山校区') {
  return 'https://uri.amap.com/search?' + new URLSearchParams({ keyword, city: '青岛', callnative: '0' });
}

export function mapUnavailable(container) {
  const message = document.createElement('div');
  message.className = 'map-fallback';
  message.innerHTML = `
    <strong>实时地图暂不可用</strong>
    <p role="status">校内景点仍可浏览。</p>
    <a href="${amapPlaceUrl()}">在高德查看鱼山校区 <span aria-hidden="true">↗</span></a>
  `;
  container.replaceChildren(message);
}

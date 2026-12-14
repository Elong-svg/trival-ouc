import { loadMap, loadMapPlugin, observeMapTiles, mapUnavailable, amapPlaceUrl, OUC_CENTER } from './amap.js';
import { SPOTS, CATEGORY_CONFIG, spotMatches } from './tour-data.js';
import { icon } from './icons.js';

const spots = Object.values(SPOTS);
const grid = document.getElementById('scenic-grid');
const search = document.getElementById('scenic-search');
const empty = document.getElementById('scenic-empty');
const requested = new URLSearchParams(location.search).get('spot');

for (const [index, spot] of spots.entries()) {
  const card = document.createElement('article');
  card.id = `spot-${spot.id}`;
  card.className = 'scenic-card';
  const isSelected = requested === spot.id;
  if (isSelected) card.classList.add('is-targeted');
  const title = spot.title || spot.name;
  card.innerHTML = `
    <img class="scenic-image" src="images/spots/${spot.id}.webp"
      alt="${spot.photoAlt}" style="object-position:${spot.photoPosition || '50% 50%'}" ${isSelected || index === 0 ? '' : 'loading="lazy"'} width="480" height="300">
    <div class="scenic-info">
      <p class="scenic-subtitle">${CATEGORY_CONFIG[spot.category].label}</p>
      <h3>${title}</h3>
      <p class="scenic-desc">${spot.shortDesc}</p>
      <div class="scenic-actions">
        <a href="${amapPlaceUrl(spot.name)}" aria-label="在高德查看${title}">高德地图 ${icon('arrow-up-right', 14)}</a>
        <a href="${spot.source}" aria-label="查看${title}的史料">参考资料 ${icon('arrow-up-right', 14)}</a>
      </div>
    </div>
  `;
  grid.append(card);
}

search.addEventListener('input', () => {
  let count = 0;
  for (const spot of spots) {
    const matches = spotMatches(spot, search.value);
    document.getElementById(`spot-${spot.id}`).hidden = !matches;
    if (matches) count++;
  }
  empty.hidden = count > 0;
});

if (Object.hasOwn(SPOTS, requested)) {
  requestAnimationFrame(() => document.getElementById(`spot-${requested}`).scrollIntoView());
}

const mapContainer = document.getElementById('amap-container');
const form = document.getElementById('map-search');
const button = document.getElementById('search-btn');
const input = document.getElementById('search-input');
const feedback = document.getElementById('map-feedback');

const loading = mapContainer.querySelector('.map-loading');

function startMap() {
  mapContainer.dataset.mapState = 'loading';
  mapContainer.replaceChildren(loading);
  loadMap().then(showMap).catch(() => mapUnavailable(mapContainer, startMap));
}

function showMap(sdk) {
  mapContainer.replaceChildren();
  const map = new sdk.Map('amap-container', {
    zoom: 17,
    center: OUC_CENTER,
    resizeEnable: true,
    zooms: [13, 19],
    viewMode: '2D'
  });
  const tileStatus = document.createElement('p');
  tileStatus.className = 'map-tiles-loading';
  tileStatus.setAttribute('role', 'status');
  tileStatus.textContent = '正在加载地图底图…';
  mapContainer.append(tileStatus);
  observeMapTiles(map, mapContainer, () => tileStatus.remove());

  const controls = [
    ['Scale', {}],
    ['ToolBar', { position: 'RB' }],
    ['MapType', { defaultType: 0, showRoad: true }]
  ];
  for (const [name, options] of controls) {
    loadMapPlugin(sdk, name).then(Control => map.addControl(new Control(options))).catch(() => {});
  }

  new sdk.Marker({
    position: OUC_CENTER,
    title: '中国海洋大学鱼山校区',
    map
  });

  feedback.hidden = false;
  feedback.textContent = '正在加载地点搜索…';
  return loadMapPlugin(sdk, 'PlaceSearch').then(PlaceSearch => {
    const placeSearch = new PlaceSearch({
      map,
      city: '青岛',
      citylimit: true,
      pageSize: 10,
      autoFitView: true
    });

    let latestSearch = 0;
    form.addEventListener('submit', event => {
      event.preventDefault();
      const keyword = input.value.trim();
      if (!keyword) {
        feedback.hidden = false;
        feedback.textContent = '请输入地点名称。';
        return;
      }
      const request = ++latestSearch;
      feedback.hidden = false;
      feedback.textContent = '正在查找…';
      placeSearch.search(keyword, (status, result) => {
        if (request !== latestSearch) return;
        const found = status === 'complete' && result?.poiList?.pois?.length;
        feedback.hidden = Boolean(found);
        if (!found) {
          feedback.textContent = status === 'no_data' ? '没有找到该地点。' : '地点搜索暂时不可用，请稍后重试。';
        }
      });
    });
    feedback.hidden = true;
    input.disabled = button.disabled = false;
  }).catch(() => {
    feedback.hidden = false;
    feedback.textContent = '高德地点搜索暂不可用，可以筛选校内景点。';
  });
}

startMap();

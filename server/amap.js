const { resolvePlate, searchFallbackPlaces, haversineKm } = require('./nanjingPlates');
const { searchCommunities, applyCommunityPlates, withCommunityFallback } = require('./beike');

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const SEARCH_CACHE_MAX = 200;
const searchCache = new Map();

function getWebKey() {
  return (process.env.AMAP_WEB_KEY || '').trim();
}

function hasWebKey() {
  return Boolean(getWebKey());
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchAmapJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    throw new Error(`AMap HTTP ${res.status}`);
  }
  const data = await res.json();
  if (data.status !== '1') {
    throw new Error(`AMap error: ${data.info || data.infocode || 'unknown'}`);
  }
  return data;
}

function parseLngLat(locationStr) {
  if (!locationStr || typeof locationStr !== 'string') return null;
  const [lngStr, latStr] = locationStr.split(',');
  const lng = parseFloat(lngStr);
  const lat = parseFloat(latStr);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  return { lng, lat };
}

const NANJING_DISTRICTS = new Set([
  '玄武区', '秦淮区', '建邺区', '鼓楼区', '浦口区', '栖霞区',
  '雨花台区', '江宁区', '六合区', '溧水区', '高淳区'
]);

function isNanjingPoi(poi, coords) {
  if (!coords || !Number.isFinite(coords.lng) || !Number.isFinite(coords.lat)) return false;
  const inBox = coords.lng >= 118.35 && coords.lng <= 119.25
    && coords.lat >= 31.14 && coords.lat <= 32.62;
  if (!inBox) return false;
  const city = typeof poi.cityname === 'string' ? poi.cityname : '';
  const adname = typeof poi.adname === 'string' ? poi.adname : '';
  if (city && !city.includes('南京')) return false;
  if (adname && !NANJING_DISTRICTS.has(adname)) return false;
  return true;
}

function isResidentialPoi(type) {
  return String(type || '').includes('住宅');
}

async function searchPOI(query) {
  const q = String(query || '').trim();
  if (!q) return { source: hasWebKey() ? 'amap' : 'offline', results: [] };

  const key = getWebKey();
  if (!key) {
    let communities = [];
    try {
      communities = await searchCommunities(q);
    } catch {
      communities = [];
    }
    return {
      source: 'offline',
      results: withCommunityFallback(
        applyCommunityPlates(searchFallbackPlaces(q), communities, q),
        communities
      )
    };
  }

  const cached = searchCache.get(q);
  if (cached && Date.now() - cached.ts < SEARCH_CACHE_TTL_MS) {
    return { source: 'amap-cache', results: cached.results };
  }

  try {
    const params = new URLSearchParams({
      key,
      keywords: q,
      city: '320100',
      citylimit: 'true',
      offset: '20',
      page: '1',
      extensions: 'all'
    });
    const [data, communities] = await Promise.all([
      fetchAmapJson(`https://restapi.amap.com/v3/place/text?${params.toString()}`),
      searchCommunities(q).catch(() => [])
    ]);
    const results = (data.pois || [])
      .map((poi) => {
        const coords = parseLngLat(poi.location);
        if (!coords || !isNanjingPoi(poi, coords)) return null;
        const district = typeof poi.adname === 'string' ? poi.adname : '';
        const businessArea = typeof poi.business_area === 'string' ? poi.business_area : '';
        const addr = typeof poi.address === 'string' ? poi.address : '';
        const resolved = resolvePlate({
          lng: coords.lng,
          lat: coords.lat,
          district,
          businessAreas: businessArea ? [businessArea] : [],
          name: poi.name || '',
          address: addr
        });
        return {
          name: poi.name,
          address: addr ? `${district}${addr}` : district,
          district: resolved.district || district,
          plate: resolved.plate,
          lng: coords.lng,
          lat: coords.lat,
          type: typeof poi.type === 'string' ? poi.type : '',
          source: 'amap'
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(isResidentialPoi(b.type)) - Number(isResidentialPoi(a.type)))
      .slice(0, 8);
    const placed = withCommunityFallback(applyCommunityPlates(results, communities, q), communities);

    if (searchCache.size >= SEARCH_CACHE_MAX) {
      const oldestKey = searchCache.keys().next().value;
      searchCache.delete(oldestKey);
    }
    searchCache.set(q, { ts: Date.now(), results: placed });

    return { source: 'amap', results: placed };
  } catch (err) {
    let communities = [];
    try {
      communities = await searchCommunities(q);
    } catch {
      communities = [];
    }
    return {
      source: 'offline-fallback',
      warning: err.message,
      results: withCommunityFallback(
        applyCommunityPlates(searchFallbackPlaces(q), communities, q),
        communities
      )
    };
  }
}

async function regeo(lng, lat) {
  const numLng = Number(lng);
  const numLat = Number(lat);
  if (!Number.isFinite(numLng) || !Number.isFinite(numLat)) {
    throw new Error('无效坐标');
  }

  const key = getWebKey();
  if (!key) {
    const resolved = resolvePlate({ lng: numLng, lat: numLat });
    return {
      source: 'offline',
      district: resolved.district,
      plate: resolved.plate,
      address: '',
      confidence: resolved.confidence
    };
  }

  try {
    const params = new URLSearchParams({
      key,
      location: `${numLng},${numLat}`,
      extensions: 'all'
    });
    const data = await fetchAmapJson(`https://restapi.amap.com/v3/geocode/regeo?${params.toString()}`);
    const comp = data.regeocode?.addressComponent || {};
    const district = typeof comp.district === 'string' ? comp.district : '';
    const township = typeof comp.township === 'string' ? comp.township : '';
    const businessAreas = Array.isArray(comp.businessAreas) ? comp.businessAreas : [];
    const formattedAddress = typeof data.regeocode?.formatted_address === 'string' ? data.regeocode.formatted_address : '';

    const resolved = resolvePlate({
      lng: numLng,
      lat: numLat,
      district,
      township,
      businessAreas,
      address: formattedAddress
    });

    return {
      source: 'amap',
      district: resolved.district || district,
      plate: resolved.plate,
      address: formattedAddress,
      township,
      confidence: resolved.confidence
    };
  } catch (err) {
    const resolved = resolvePlate({ lng: numLng, lat: numLat });
    return {
      source: 'offline-fallback',
      warning: err.message,
      district: resolved.district,
      plate: resolved.plate,
      address: '',
      confidence: resolved.confidence
    };
  }
}

function weekdayNineAm(now = new Date()) {
  // 不传 date/time 时，高德按请求时刻筛班次。夜里保存会漏掉白天的公交。
  // 固定南京时间的下一个工作日 09:00，各套房源才能横向比，也不随打开页面变化。
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short'
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type).value;
  let year = Number(get('year'));
  let month = Number(get('month'));
  let day = Number(get('day'));
  const extra = get('weekday') === 'Sat' ? 2 : get('weekday') === 'Sun' ? 1 : 0;
  if (extra) {
    const shifted = new Date(Date.UTC(year, month - 1, day + extra));
    year = shifted.getUTCFullYear();
    month = shifted.getUTCMonth() + 1;
    day = shifted.getUTCDate();
  }
  return { date: `${year}-${month}-${day}`, time: '09:00' };
}

async function calcRouteMetrics(originLng, originLat, destLng, destLat, includeRoutes = true) {
  const straightKm = haversineKm(originLat, originLng, destLat, destLng);
  const base = {
    straightKm,
    drivingKm: null,
    drivingMin: null,
    transitKm: null,
    transitMin: null,
    mode: 'straight',
    updatedAt: new Date().toISOString()
  };

  const key = getWebKey();
  if (!key || !includeRoutes) {
    return base;
  }

  const origin = `${originLng},${originLat}`;
  const destination = `${destLng},${destLat}`;

  try {
    const driveParams = new URLSearchParams({
      key,
      origin,
      destination,
      strategy: '0'
    });
    const driveData = await fetchAmapJson(`https://restapi.amap.com/v3/direction/driving?${driveParams.toString()}`);
    const path0 = driveData.route?.paths?.[0];
    if (path0) {
      base.drivingKm = Math.round((Number(path0.distance) / 1000) * 10) / 10;
      base.drivingMin = Math.max(1, Math.round(Number(path0.duration) / 60));
      base.mode = 'amap';
    }
  } catch (err) {
    base.drivingError = err.message;
  }

  await sleep(180);

  try {
    const departure = weekdayNineAm();
    const transitParams = new URLSearchParams({
      key,
      origin,
      destination,
      city: '025',
      cityd: '025',
      strategy: '0',
      date: departure.date,
      time: departure.time
    });
    const transitData = await fetchAmapJson(`https://restapi.amap.com/v3/direction/transit/integrated?${transitParams.toString()}`);
    const transit0 = transitData.route?.transits?.[0];
    if (transit0) {
      base.transitKm = Math.round((Number(transit0.distance) / 1000) * 10) / 10;
      base.transitMin = Math.max(1, Math.round(Number(transit0.duration) / 60));
      base.mode = 'amap';
    }
  } catch (err) {
    base.transitError = err.message;
  }

  return base;
}

async function computePropertyDistances(property, anchors, { includeRoutes = true } = {}) {
  const pLng = Number(property.lng);
  const pLat = Number(property.lat);
  if (!Number.isFinite(pLng) || !Number.isFinite(pLat)) {
    return {};
  }

  const cache = {};
  for (const anchor of anchors) {
    const aLng = Number(anchor.lng);
    const aLat = Number(anchor.lat);
    if (!Number.isFinite(aLng) || !Number.isFinite(aLat)) continue;

    const metrics = await calcRouteMetrics(pLng, pLat, aLng, aLat, includeRoutes);
    cache[String(anchor.id)] = {
      anchorId: anchor.id,
      anchorName: anchor.name,
      icon: anchor.icon || '📍',
      ...metrics
    };

    if (includeRoutes && hasWebKey()) {
      await sleep(180);
    }
  }
  return cache;
}

function cleanMetroLines(rawAddress) {
  if (typeof rawAddress !== 'string' || !rawAddress.trim()) return '';
  const all = rawAddress
    .split(/[;；,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const active = all.filter((s) => !s.includes('规划') && !s.includes('在建'));
  const chosen = active.length > 0 ? active : all;
  return chosen.join('/');
}

function parseMetroStationName(rawName) {
  const s = String(rawName || '').trim();
  // "九龙湖地铁站2号口" -> { station: "九龙湖站", exit: "2号口" }
  const exitMatch = s.match(/^(.+?)地铁站([^()（）]+)$/);
  if (exitMatch) {
    return { station: `${exitMatch[1]}站`, exit: exitMatch[2].trim() };
  }
  // "九龙湖(地铁站)" -> { station: "九龙湖站", exit: "" }
  const mainMatch = s.match(/^(.+?)\(地铁站\)$/);
  if (mainMatch) {
    return { station: `${mainMatch[1]}站`, exit: '' };
  }
  return { station: s, exit: '' };
}

function formatWalkDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)}km`;
  return `${Math.round(meters)}m`;
}

function isPlannedMetroAddress(rawAddress) {
  const parts = String(rawAddress || '').split(/[;；,，]/).map((s) => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((s) => s.includes('规划') || s.includes('在建'));
}

async function searchMetroPois(key, lng, lat, radius) {
  const aroundParams = new URLSearchParams({
    key,
    location: `${lng},${lat}`,
    types: '150500',
    radius: String(radius),
    sortrule: 'distance',
    offset: '20'
  });
  const data = await fetchAmapJson(`https://restapi.amap.com/v3/place/around?${aroundParams.toString()}`);
  return (data.pois || []).filter((p) => p && typeof p.name === 'string' && typeof p.location === 'string');
}

async function findNearestMetro(lng, lat) {
  const numLng = Number(lng);
  const numLat = Number(lat);
  if (!Number.isFinite(numLng) || !Number.isFinite(numLat)) return null;

  const key = getWebKey();
  if (!key) return null;

  try {
    // 半径拉到 5km 时，高德会漏掉门口的规划站。上坊站距金茂悦约 700 米，5km 结果里却没有它。
    const nearPois = await searchMetroPois(key, numLng, numLat, 2000);
    let pois = nearPois;
    let emptyText = '2km内暂无地铁站';
    if (pois.length === 0) {
      const farPois = await searchMetroPois(key, numLng, numLat, 5000);
      const activePois = farPois.filter((p) => !isPlannedMetroAddress(p.address));
      pois = activePois.length > 0 ? activePois : farPois;
      emptyText = '5km内暂无已开通地铁站';
    }
    if (pois.length === 0) {
      return {
        text: emptyText,
        stationName: '',
        lines: '',
        straightM: null,
        walkingM: null,
        walkingMin: null,
        source: 'amap'
      };
    }

    const target = pois[0];
    const planned = isPlannedMetroAddress(target.address);
    let lines = cleanMetroLines(target.address);
    if (planned) {
      lines = lines.replace(/[（(]?(规划|在建)[）)]?/g, '').trim();
    }
    const { station, exit } = parseMetroStationName(target.name);
    const straightM = Number(target.distance) || null;

    let walkingM = null;
    let walkingMin = null;
    try {
      const walkParams = new URLSearchParams({
        key,
        origin: `${numLng},${numLat}`,
        destination: target.location
      });
      const walkData = await fetchAmapJson(`https://restapi.amap.com/v3/direction/walking?${walkParams.toString()}`);
      const path0 = walkData.route?.paths?.[0];
      if (path0) {
        walkingM = Math.round(Number(path0.distance));
        walkingMin = Math.max(1, Math.round(Number(path0.duration) / 60));
      }
    } catch (e) {
      // 超远距离等情况退回直线距离
    }

    const stationLabel = `${lines ? lines + ' ' : ''}${station}${exit ? `(${exit})` : ''}${planned ? '（规划）' : ''}`;
    let distPart = '';
    if (Number.isFinite(walkingM)) {
      distPart = `步行约 ${formatWalkDistance(walkingM)}${Number.isFinite(walkingMin) ? ` (${walkingMin}分钟)` : ''}`;
    } else if (Number.isFinite(straightM)) {
      distPart = `直线约 ${formatWalkDistance(straightM)}`;
    }

    return {
      text: distPart ? `${stationLabel} · ${distPart}` : stationLabel,
      stationName: station,
      exit,
      lines,
      straightM,
      walkingM,
      walkingMin,
      source: 'amap'
    };
  } catch (err) {
    return { error: err.message, text: '' };
  }
}

module.exports = {
  hasWebKey,
  searchPOI,
  regeo,
  calcRouteMetrics,
  computePropertyDistances,
  findNearestMetro,
  cleanMetroLines,
  parseMetroStationName,
  isNanjingPoi,
  weekdayNineAm
};

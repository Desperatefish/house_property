const { resolvePlate, searchFallbackPlaces, haversineKm } = require('./nanjingPlates');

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

async function searchPOI(query) {
  const q = String(query || '').trim();
  if (!q) return { source: hasWebKey() ? 'amap' : 'offline', results: [] };

  const key = getWebKey();
  if (!key) {
    return {
      source: 'offline',
      results: searchFallbackPlaces(q)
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
      offset: '10',
      page: '1',
      extensions: 'all'
    });
    const data = await fetchAmapJson(`https://restapi.amap.com/v3/place/text?${params.toString()}`);
    const results = (data.pois || [])
      .map((poi) => {
        const coords = parseLngLat(poi.location);
        if (!coords) return null;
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
      .filter(Boolean);

    if (searchCache.size >= SEARCH_CACHE_MAX) {
      const oldestKey = searchCache.keys().next().value;
      searchCache.delete(oldestKey);
    }
    searchCache.set(q, { ts: Date.now(), results });

    return { source: 'amap', results };
  } catch (err) {
    return {
      source: 'offline-fallback',
      warning: err.message,
      results: searchFallbackPlaces(q)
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
    const transitParams = new URLSearchParams({
      key,
      origin,
      destination,
      city: '025',
      cityd: '025',
      strategy: '0'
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

async function findNearestMetro(lng, lat) {
  const numLng = Number(lng);
  const numLat = Number(lat);
  if (!Number.isFinite(numLng) || !Number.isFinite(numLat)) return null;

  const key = getWebKey();
  if (!key) return null;

  try {
    const aroundParams = new URLSearchParams({
      key,
      location: `${numLng},${numLat}`,
      types: '150500',
      radius: '5000',
      sortrule: 'distance',
      offset: '10'
    });
    const data = await fetchAmapJson(`https://restapi.amap.com/v3/place/around?${aroundParams.toString()}`);
    const pois = (data.pois || []).filter((p) => p && typeof p.name === 'string' && typeof p.location === 'string');
    if (pois.length === 0) {
      return {
        text: '5km内暂无已开通地铁站',
        stationName: '',
        lines: '',
        straightM: null,
        walkingM: null,
        walkingMin: null,
        source: 'amap'
      };
    }

    // 优先选已开通线路的最近点位（若全为规划线则保留最近）
    const activePois = pois.filter((p) => {
      const addr = typeof p.address === 'string' ? p.address : '';
      return addr.split(/[;；]/).some((seg) => seg.trim() && !seg.includes('规划') && !seg.includes('在建'));
    });
    const target = activePois[0] || pois[0];
    const lines = cleanMetroLines(target.address);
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

    const stationLabel = `${lines ? lines + ' ' : ''}${station}${exit ? `(${exit})` : ''}`;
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
  parseMetroStationName
};

// 贝壳南京小区建议。板块名没有官方红线，这里以贝壳小区卡上的「板块 + 行政区」为准。
const BEIKE_SUG_URL = 'https://ajax.api.ke.com/sug/headerSearch';
const NANJING_CITY_ID = '320100';
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();

function parseCommunityRegion(region) {
  let text = String(region || '').trim();
  if (!text) return null;
  if (text.startsWith('(')) {
    const end = text.indexOf(')');
    if (end >= 0) text = text.slice(end + 1).trim();
  }
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length < 2) return null;
  const district = parts[parts.length - 1];
  const plate = parts[parts.length - 2];
  // 最后一个才是行政区。前面再是「雨花台区/江宁区」这种，就是板块页，不是小区。
  if (!district.endsWith('区') || plate.endsWith('区')) return null;
  return { plate, district };
}

function isCommunityUrl(url) {
  return /\/xiaoqu\/c\d+/.test(String(url || ''));
}

function communitiesFromSug(payload) {
  const list = payload && payload.data && Array.isArray(payload.data.result)
    ? payload.data.result
    : [];
  const communities = [];
  for (const row of list) {
    if (!row || !isCommunityUrl(row.url)) continue;
    const place = parseCommunityRegion(row.region);
    if (!place) continue;
    const name = String(row.text || '').trim();
    if (!name) continue;
    communities.push({ name, plate: place.plate, district: place.district });
  }
  return communities;
}

function compactName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s·•*＊()（）\[\]【】\-—_,，.。]/g, '');
}

function namesRelated(a, b) {
  if (!a || !b || a.length < 2 || b.length < 2) return false;
  return a.includes(b) || b.includes(a);
}

function matchCommunity(communities, poiName, query) {
  const rows = Array.isArray(communities) ? communities : [];
  if (!rows.length) return null;
  const name = compactName(poiName);
  const q = compactName(query);
  let pool = rows.filter((row) => namesRelated(compactName(row.name), name));
  if (!pool.length && namesRelated(q, name)) {
    const keys = new Set(rows.map((row) => `${row.plate}\n${row.district}`));
    if (keys.size === 1) pool = rows;
  }
  if (!pool.length) return null;
  const keys = new Set(pool.map((row) => `${row.plate}\n${row.district}`));
  if (keys.size !== 1) return null;
  return { plate: pool[0].plate, district: pool[0].district };
}

function remember(query, communities) {
  if (cache.size >= CACHE_MAX) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(query, { ts: Date.now(), communities });
}

async function searchCommunities(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const cached = cache.get(q);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) return cached.communities;

  const params = new URLSearchParams({
    channel: 'xiaoqu',
    cityId: NANJING_CITY_ID,
    query: q
  });
  const res = await fetch(`${BEIKE_SUG_URL}?${params.toString()}`, {
    headers: {
      Accept: 'application/json',
      Referer: 'https://nj.ke.com/'
    },
    signal: AbortSignal.timeout(4000)
  });
  if (!res.ok) throw new Error(`Beike HTTP ${res.status}`);
  const payload = await res.json();
  if (payload.errno !== 0 && payload.errno !== '0') {
    throw new Error(`Beike error: ${payload.error || payload.errno}`);
  }
  const communities = communitiesFromSug(payload);
  remember(q, communities);
  return communities;
}

function applyCommunityPlates(results, communities, query) {
  if (!Array.isArray(results) || !results.length || !communities.length) return results;
  return results.map((item) => {
    const hit = matchCommunity(communities, item.name, query);
    if (!hit) return item;
    return { ...item, district: hit.district, plate: hit.plate };
  });
}

function placesFromCommunities(communities) {
  const seen = new Set();
  const places = [];
  for (const row of communities || []) {
    if (!row || !row.name || !row.plate || !row.district) continue;
    const key = `${row.name}\n${row.plate}\n${row.district}`;
    if (seen.has(key)) continue;
    seen.add(key);
    places.push({
      name: row.name,
      address: '',
      district: row.district,
      plate: row.plate,
      lng: null,
      lat: null,
      type: '商务住宅;住宅区;住宅小区',
      source: 'beike'
    });
  }
  return places;
}

// 高德从云服务器经常连不上。没有坐标结果时，仍把贝壳的行政区/板块交出去。
function withCommunityFallback(results, communities) {
  if (Array.isArray(results) && results.length) return results;
  return placesFromCommunities(communities).slice(0, 8);
}

module.exports = {
  parseCommunityRegion,
  isCommunityUrl,
  communitiesFromSug,
  matchCommunity,
  searchCommunities,
  applyCommunityPlates,
  placesFromCommunities,
  withCommunityFallback
};

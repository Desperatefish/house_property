const express = require('express');
const router = express.Router();
const { db, rowToProperty, rowToAnchor, getPhotosMap, safeJsonParse } = require('../db');
const { NANJING_PLATES, haversineKm } = require('../nanjingPlates');
const amap = require('../amap');

// GET /api/map/config - 获取前端地图配置（不暴露 Web Key）
router.get('/config', (req, res) => {
  res.json({
    amapJsKey: (process.env.AMAP_JS_KEY || '').trim(),
    amapJsSecurity: (process.env.AMAP_JS_SECURITY || '').trim(),
    hasWebKey: amap.hasWebKey(),
    plates: NANJING_PLATES.map((p) => ({
      id: p.id,
      district: p.district,
      plate: p.plate,
      lng: p.lng,
      lat: p.lat
    }))
  });
});

// GET /api/map/search?q=... - 小区/地点搜索
router.get('/search', async (req, res) => {
  const q = req.query.q || '';
  const data = await amap.searchPOI(q);
  res.json(data);
});

// GET /api/map/regeo?lng=...&lat=... - 逆地理与南京片区识别
router.get('/regeo', async (req, res) => {
  const lng = parseFloat(req.query.lng);
  const lat = parseFloat(req.query.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return res.status(400).json({ error: '请提供有效经纬度 lng 和 lat' });
  }
  const data = await amap.regeo(lng, lat);
  res.json(data);
});

// GET /api/map/nearest-metro?lng=...&lat=... - 自动计算最近地铁站与步行距离
router.get('/nearest-metro', async (req, res) => {
  const lng = parseFloat(req.query.lng);
  const lat = parseFloat(req.query.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return res.status(400).json({ error: '请提供有效经纬度 lng 和 lat' });
  }
  const result = await amap.findNearestMetro(lng, lat);
  if (!result) {
    return res.json({ text: '', source: 'unavailable' });
  }
  res.json(result);
});

// POST /api/map/refresh-distances - 计算并缓存全部/指定房源到所有锚点的距离与通勤时间
router.post('/refresh-distances', async (req, res) => {
  const { propertyId, includeRoutes = true, includeMetro = false } = req.body || {};
  const anchors = db.prepare('SELECT * FROM anchors ORDER BY sort_order, id').all().map(rowToAnchor);

  const propRows = propertyId
    ? db.prepare('SELECT * FROM properties WHERE id = ?').all(parseInt(propertyId, 10))
    : db.prepare('SELECT * FROM properties ORDER BY id').all();

  const updateDistStmt = db.prepare("UPDATE properties SET distance_cache = ?, updated_at = datetime('now','localtime') WHERE id = ?");
  const updateBothStmt = db.prepare("UPDATE properties SET distance_cache = ?, metro = ?, updated_at = datetime('now','localtime') WHERE id = ?");
  let updatedCount = 0;

  for (const row of propRows) {
    const prop = rowToProperty(row);
    if (!Number.isFinite(prop.lng) || !Number.isFinite(prop.lat)) continue;

    const cache = await amap.computePropertyDistances(prop, anchors, { includeRoutes });
    if (includeMetro && amap.hasWebKey()) {
      const metroRes = await amap.findNearestMetro(prop.lng, prop.lat);
      if (metroRes && metroRes.text) {
        updateBothStmt.run(JSON.stringify(cache), metroRes.text, prop.id);
      } else {
        updateDistStmt.run(JSON.stringify(cache), prop.id);
      }
    } else {
      updateDistStmt.run(JSON.stringify(cache), prop.id);
    }
    updatedCount++;
  }

  const photosMap = getPhotosMap();
  const allProps = db
    .prepare('SELECT * FROM properties ORDER BY id')
    .all()
    .map((r) => ({ ...rowToProperty(r), photos: photosMap.get(r.id) || [] }));
  res.json({
    updatedCount,
    mode: includeRoutes && amap.hasWebKey() ? 'amap' : 'straight',
    properties: allProps
  });
});

// ===== Anchors CRUD (挂载在 /api/anchors) =====
const anchorsRouter = express.Router();

function syncAnchorStraightDistances(anchor) {
  const aId = String(anchor.id);
  const rows = db.prepare('SELECT id, lng, lat, distance_cache FROM properties').all();
  const updateStmt = db.prepare('UPDATE properties SET distance_cache = ? WHERE id = ?');

  const tx = db.transaction(() => {
    for (const row of rows) {
      const cache = safeJsonParse(row.distance_cache, {});
      if (Number.isFinite(row.lng) && Number.isFinite(row.lat) && Number.isFinite(anchor.lng) && Number.isFinite(anchor.lat)) {
        const straightKm = haversineKm(row.lat, row.lng, anchor.lat, anchor.lng);
        cache[aId] = {
          anchorId: anchor.id,
          anchorName: anchor.name,
          icon: anchor.icon || '📍',
          straightKm,
          drivingKm: null,
          drivingMin: null,
          transitKm: null,
          transitMin: null,
          mode: 'straight',
          updatedAt: new Date().toISOString()
        };
      } else {
        delete cache[aId];
      }
      updateStmt.run(JSON.stringify(cache), row.id);
    }
  });
  tx();
}

anchorsRouter.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM anchors ORDER BY sort_order, id').all();
  res.json(rows.map(rowToAnchor));
});

anchorsRouter.post('/', (req, res) => {
  const { name, icon, color, address, district, lng, lat } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: '锚点名称不能为空' });
  }
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM anchors').get().m;
  const info = db
    .prepare(
      'INSERT INTO anchors (name, icon, color, address, district, lng, lat, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(
      String(name).trim(),
      icon || '📍',
      color || '#3b82f6',
      address || '',
      district || '',
      Number.isFinite(Number(lng)) ? Number(lng) : null,
      Number.isFinite(Number(lat)) ? Number(lat) : null,
      maxOrder + 1
    );

  const anchor = rowToAnchor(db.prepare('SELECT * FROM anchors WHERE id = ?').get(info.lastInsertRowid));
  if (Number.isFinite(anchor.lng) && Number.isFinite(anchor.lat)) {
    syncAnchorStraightDistances(anchor);
  }
  res.status(201).json(anchor);
});

anchorsRouter.put('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existing = db.prepare('SELECT * FROM anchors WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: '锚点不存在' });

  const oldAnchor = rowToAnchor(existing);
  const body = req.body || {};
  const nextName = body.name !== undefined ? String(body.name).trim() : oldAnchor.name;
  if (!nextName) return res.status(400).json({ error: '锚点名称不能为空' });

  const nextLng = body.lng !== undefined ? (body.lng === null || body.lng === '' ? null : Number(body.lng)) : oldAnchor.lng;
  const nextLat = body.lat !== undefined ? (body.lat === null || body.lat === '' ? null : Number(body.lat)) : oldAnchor.lat;

  db.prepare(
    `UPDATE anchors SET
      name = ?, icon = ?, color = ?, address = ?, district = ?, lng = ?, lat = ?, sort_order = ?
    WHERE id = ?`
  ).run(
    nextName,
    body.icon !== undefined ? body.icon : oldAnchor.icon,
    body.color !== undefined ? body.color : oldAnchor.color,
    body.address !== undefined ? body.address : oldAnchor.address,
    body.district !== undefined ? body.district : oldAnchor.district,
    Number.isFinite(nextLng) ? nextLng : null,
    Number.isFinite(nextLat) ? nextLat : null,
    body.sortOrder !== undefined ? Number(body.sortOrder) : oldAnchor.sortOrder,
    id
  );

  const updated = rowToAnchor(db.prepare('SELECT * FROM anchors WHERE id = ?').get(id));
  const coordsChanged = updated.lng !== oldAnchor.lng || updated.lat !== oldAnchor.lat || updated.name !== oldAnchor.name;
  if (coordsChanged) {
    syncAnchorStraightDistances(updated);
  }
  res.json(updated);
});

anchorsRouter.delete('/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const info = db.prepare('DELETE FROM anchors WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: '锚点不存在' });

  const rows = db.prepare('SELECT id, distance_cache FROM properties').all();
  const updateStmt = db.prepare('UPDATE properties SET distance_cache = ? WHERE id = ?');
  const key = String(id);
  const tx = db.transaction(() => {
    for (const r of rows) {
      const cache = safeJsonParse(r.distance_cache, {});
      if (cache[key]) {
        delete cache[key];
        updateStmt.run(JSON.stringify(cache), r.id);
      }
    }
  });
  tx();

  res.json({ success: true });
});

module.exports = { mapRouter: router, anchorsRouter };

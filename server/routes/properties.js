const express = require('express');
const router = express.Router();
const { db, rowToProperty, propertyToParams, rowToAnchor, getPhotosForProperty, getPhotosMap } = require('../db');
const { resolvePlate } = require('../nanjingPlates');
const amap = require('../amap');
const lsky = require('../lsky');

async function enrichLocationAndDistances(propInput, existingProp = null) {
  const merged = existingProp ? { ...existingProp, ...propInput } : { ...propInput };
  const hasCoords = Number.isFinite(Number(merged.lng)) && Number.isFinite(Number(merged.lat));

  if (hasCoords) {
    merged.lng = Number(merged.lng);
    merged.lat = Number(merged.lat);
  }

  // 若坐标存在或名称有变化且区/片区为空，自动补全片区
  if (!merged.district || !merged.plate) {
    const resolved = resolvePlate({
      lng: hasCoords ? merged.lng : null,
      lat: hasCoords ? merged.lat : null,
      district: merged.district,
      name: merged.name,
      metro: merged.metro,
      address: merged.address
    });
    if (!merged.district && resolved.district) merged.district = resolved.district;
    if (!merged.plate && resolved.plate) merged.plate = resolved.plate;
  }

  // 落库只做本地片区与直线距离。驾车/公共交通要按锚点串行打高德，不能挡在保存前面。
  const coordsChanged =
    !existingProp ||
    merged.lng !== existingProp.lng ||
    merged.lat !== existingProp.lat;

  if (hasCoords && coordsChanged) {
    const anchors = db.prepare('SELECT * FROM anchors ORDER BY sort_order, id').all().map(rowToAnchor);
    merged.distanceCache = await amap.computePropertyDistances(merged, anchors, { includeRoutes: false });
    merged.touchDistanceCache = true;
  } else if (!hasCoords && existingProp && existingProp.lng !== null && merged.lng === null) {
    merged.distanceCache = {};
    merged.touchDistanceCache = true;
  }

  // 部分更新（只改笔记/收藏）不能回写这两列，否则会盖掉正在补算的通勤缓存。
  merged.touchMetro = Object.prototype.hasOwnProperty.call(propInput, 'metro');
  merged.routesPending = Boolean(hasCoords && coordsChanged && amap.hasWebKey());
  return merged;
}

function withColumnGuards(params, enriched) {
  return {
    ...params,
    touch_distance: enriched.touchDistanceCache ? 1 : 0,
    touch_metro: enriched.touchMetro ? 1 : 0
  };
}

// GET /api/properties - 获取全部房源
router.get('/', (req, res) => {
  const photosMap = getPhotosMap();
  const rows = db.prepare('SELECT * FROM properties ORDER BY id').all();
  res.json(rows.map((r) => ({ ...rowToProperty(r), photos: photosMap.get(r.id) || [] })));
});

// POST /api/properties - 新增房源
router.post('/', async (req, res) => {
  const p = req.body;
  if (!p.name || !p.price) {
    return res.status(400).json({ error: '小区名称和总价为必填' });
  }

  try {
    const enriched = await enrichLocationAndDistances(p, null);
    const params = propertyToParams(enriched);
    const routesPending = enriched.routesPending;
    const info = db.prepare(`
      INSERT INTO properties (name, layout, area, price, deal_price, orientation, floor, metro,
        year_built, property_years, decoration, building_type, property_type,
        address, district, plate, lng, lat, distance_cache,
        tags, notes, favorite, rating_location, rating_quality, rating_value, added_date)
      VALUES (@name, @layout, @area, @price, @deal_price, @orientation, @floor, @metro,
        @year_built, @property_years, @decoration, @building_type, @property_type,
        @address, @district, @plate, @lng, @lat, @distance_cache,
        @tags, @notes, @favorite, @rating_location, @rating_quality, @rating_value, @added_date)
    `).run(params);

    const row = db.prepare('SELECT * FROM properties WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ ...rowToProperty(row), photos: [], routesPending });
  } catch (err) {
    console.error('POST /api/properties error:', err);
    res.status(500).json({ error: '保存失败: ' + err.message });
  }
});

// PUT /api/properties/:id - 更新房源
router.put('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const existingRow = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
  if (!existingRow) return res.status(404).json({ error: '房源不存在' });

  try {
    const existingProp = rowToProperty(existingRow);
    const enriched = await enrichLocationAndDistances(req.body, existingProp);
    const params = withColumnGuards(propertyToParams(enriched), enriched);

    db.prepare(`
      UPDATE properties SET
        name = @name, layout = @layout, area = @area, price = @price, deal_price = @deal_price,
        orientation = @orientation, floor = @floor,
        metro = CASE WHEN @touch_metro = 1 THEN @metro ELSE metro END,
        year_built = @year_built, property_years = @property_years,
        decoration = @decoration, building_type = @building_type,
        property_type = @property_type,
        address = @address, district = @district, plate = @plate,
        lng = @lng, lat = @lat,
        distance_cache = CASE WHEN @touch_distance = 1 THEN @distance_cache ELSE distance_cache END,
        tags = @tags, notes = @notes, favorite = @favorite,
        rating_location = @rating_location, rating_quality = @rating_quality,
        rating_value = @rating_value, added_date = @added_date,
        updated_at = datetime('now','localtime')
      WHERE id = ?
    `).run(params, id);

    const row = db.prepare('SELECT * FROM properties WHERE id = ?').get(id);
    res.json({ ...rowToProperty(row), photos: getPhotosForProperty(id), routesPending: enriched.routesPending });
  } catch (err) {
    console.error('PUT /api/properties/:id error:', err);
    res.status(500).json({ error: '更新失败: ' + err.message });
  }
});

// DELETE /api/properties/:id - 删除房源（同步清理兰空图床上的关联照片）
router.delete('/:id', async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const photoKeys = db
    .prepare('SELECT lsky_key FROM property_photos WHERE property_id = ?')
    .all(id)
    .map((r) => r.lsky_key)
    .filter(Boolean);

  const info = db.prepare('DELETE FROM properties WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: '房源不存在' });

  if (photoKeys.length > 0 && lsky.isConfigured()) {
    await Promise.allSettled(photoKeys.map((k) => lsky.deletePhoto(k, { ignoreMissing: true })));
  }

  res.json({ success: true });
});

module.exports = router;

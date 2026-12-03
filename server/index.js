const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

// 轻量加载项目根目录 .env（不覆盖外部已注入的环境变量，兼容直接 node 启动与 Docker）
function loadEnvFile() {
  const envPath = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadEnvFile();

const { db, rowToAnchor, getPhotosMap } = require('./db');
const { mapRouter, anchorsRouter } = require('./routes/map');

function createApp() {
  const app = express();

  // Middleware
  app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
  app.use(express.json({ limit: '5mb' }));

  // Static files
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // API routes
  app.use('/api/properties', require('./routes/properties'));
  app.use('/api/checklist', require('./routes/checklist'));
  app.use('/api/timeline', require('./routes/timeline'));
  app.use('/api/map', mapRouter);
  app.use('/api/anchors', anchorsRouter);
  app.use('/api', require('./routes/photos'));

  // Export all data
  app.get('/api/export', (req, res) => {
    const photosMap = getPhotosMap();
    const properties = db
      .prepare('SELECT * FROM properties ORDER BY id')
      .all()
      .map((p) => ({ ...p, photos: photosMap.get(p.id) || [] }));
    const anchors = db.prepare('SELECT * FROM anchors ORDER BY sort_order, id').all().map(rowToAnchor);
    const sections = db.prepare('SELECT * FROM checklist_sections ORDER BY sort_order, id').all();
    const items = db.prepare('SELECT * FROM checklist_items ORDER BY sort_order, id').all();
    const timeline = db.prepare('SELECT * FROM timeline ORDER BY date DESC, id DESC').all();

    res.json({
      properties,
      anchors,
      checklist: sections.map((s) => ({
        title: s.title,
        items: items.filter((i) => i.section_id === s.id).map((i) => ({ text: i.text, done: !!i.done }))
      })),
      timeline: timeline.map((t) => ({ date: t.date, title: t.title, content: t.content })),
      exportedAt: new Date().toISOString()
    });
  });

  // Import data (replace all)
  app.post('/api/import', (req, res) => {
    const data = req.body;
    if (!data || !Array.isArray(data.properties)) {
      return res.status(400).json({ error: '数据格式错误' });
    }

    try {
      const insertProp = db.prepare(`
        INSERT INTO properties (name, layout, area, price, deal_price, orientation, floor, metro,
          year_built, property_years, decoration, building_type, property_type,
          address, district, plate, lng, lat, distance_cache,
          tags, notes, favorite, rating_location, rating_quality, rating_value, added_date)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertPhoto = db.prepare(`
        INSERT INTO property_photos (property_id, lsky_key, url, thumbnail_url, origin_name, caption, size_kb)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `);

      const insertAnchor = db.prepare(
        'INSERT INTO anchors (name, icon, color, address, district, lng, lat, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      );
      const insertSection = db.prepare('INSERT INTO checklist_sections (title, sort_order) VALUES (?, ?)');
      const insertItem = db.prepare('INSERT INTO checklist_items (section_id, text, done, sort_order) VALUES (?, ?, ?, ?)');
      const insertTimeline = db.prepare('INSERT INTO timeline (date, title, content) VALUES (?, ?, ?)');

      // 清空 + 写入放在同一个事务里，失败则自动回滚
      const runImport = db.transaction(() => {
        db.exec('DELETE FROM checklist_items');
        db.exec('DELETE FROM checklist_sections');
        db.exec('DELETE FROM timeline');
        db.exec('DELETE FROM property_photos');
        db.exec('DELETE FROM properties');

        for (const p of data.properties) {
          const lng = p.lng !== undefined && p.lng !== null && p.lng !== '' && Number.isFinite(Number(p.lng)) ? Number(p.lng) : null;
          const lat = p.lat !== undefined && p.lat !== null && p.lat !== '' && Number.isFinite(Number(p.lat)) ? Number(p.lat) : null;
          const distRaw = p.distanceCache !== undefined ? p.distanceCache : p.distance_cache;
          const distStr = typeof distRaw === 'string' ? distRaw : JSON.stringify(distRaw || {});

          const dealPriceRaw = p.dealPrice !== undefined ? p.dealPrice : p.deal_price;
          const dealPrice = dealPriceRaw !== null && dealPriceRaw !== undefined && dealPriceRaw !== '' && Number.isFinite(Number(dealPriceRaw)) ? Number(dealPriceRaw) : null;

          const propInfo = insertProp.run(
            p.name,
            p.layout || '',
            p.area || 0,
            p.price,
            dealPrice,
            p.orientation || '',
            p.floor || '',
            p.metro || '',
            p.yearBuilt || p.year_built || null,
            p.propertyYears || p.property_years || 70,
            p.decoration || '',
            p.buildingType || p.building_type || '',
            p.propertyType || p.property_type || '二手房',
            p.address || '',
            p.district || '',
            p.plate || '',
            lng,
            lat,
            distStr,
            typeof p.tags === 'string' ? p.tags : JSON.stringify(p.tags || []),
            p.notes || '',
            p.favorite ? 1 : 0,
            p.ratings?.location || p.rating_location || 0,
            p.ratings?.quality || p.rating_quality || 0,
            p.ratings?.value || p.rating_value || 0,
            p.addedDate || p.added_date || new Date().toISOString().slice(0, 10)
          );

          if (Array.isArray(p.photos)) {
            for (const ph of p.photos) {
              const lskyKey = ph.lskyKey || ph.lsky_key || '';
              const url = ph.url || '';
              if (!lskyKey || !url) continue;
              insertPhoto.run(
                propInfo.lastInsertRowid,
                lskyKey,
                url,
                ph.thumbnailUrl || ph.thumbnail_url || url,
                ph.originName || ph.origin_name || '',
                ph.caption || '',
                Number(ph.sizeKb ?? ph.size_kb) || 0
              );
            }
          }
        }

        if (Array.isArray(data.anchors) && data.anchors.length > 0) {
          db.exec('DELETE FROM anchors');
          data.anchors.forEach((a, idx) => {
            const lng = a.lng !== undefined && a.lng !== null && a.lng !== '' && Number.isFinite(Number(a.lng)) ? Number(a.lng) : null;
            const lat = a.lat !== undefined && a.lat !== null && a.lat !== '' && Number.isFinite(Number(a.lat)) ? Number(a.lat) : null;
            insertAnchor.run(
              a.name || `锚点${idx + 1}`,
              a.icon || '📍',
              a.color || '#3b82f6',
              a.address || '',
              a.district || '',
              lng,
              lat,
              a.sortOrder ?? a.sort_order ?? idx
            );
          });
        }

        if (data.checklist) {
          data.checklist.forEach((section, si) => {
            const info = insertSection.run(section.title, si);
            (section.items || []).forEach((item, ii) => {
              const text = typeof item === 'string' ? item : item.text;
              const done = typeof item === 'string' ? 0 : item.done ? 1 : 0;
              insertItem.run(info.lastInsertRowid, text, done, ii);
            });
          });
        }

        if (data.timeline) {
          data.timeline.forEach((t) => {
            insertTimeline.run(t.date, t.title || '记录', t.content);
          });
        }
      });

      runImport();
      res.json({ success: true, count: data.properties.length });
    } catch (err) {
      console.error('Import error:', err);
      res.status(500).json({ error: '导入失败: ' + err.message });
    }
  });

  // SPA fallback
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  return app;
}

if (require.main === module) {
  const app = createApp();
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`🏠 买房决策看板运行在 http://0.0.0.0:${PORT}`);
  });
}

module.exports = { createApp, loadEnvFile };

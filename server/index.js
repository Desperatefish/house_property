const express = require('express');
const cors = require('cors');
const dns = require('dns');
const fs = require('fs');
const net = require('net');
const path = require('path');

// 容器没有 IPv6。Node 默认大约 250ms 就换地址，高德从这台机器握手更慢，会被当成失败。
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamily === 'function') {
  net.setDefaultAutoSelectFamily(false);
}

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

const {
  db,
  rowToAnchor,
  getPhotosMap,
  rowToHomeProfile,
  rowToHomeTask,
  rowToHomeExpense
} = require('./db');
const { mapRouter, anchorsRouter } = require('./routes/map');
const { homeRouter } = require('./routes/home');

function createApp() {
  const app = express();

  // Middleware
  app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
  app.use(express.json({ limit: '5mb' }));

  // Static files: JS/CSS/HTML 每次均需与服务端校验，避免 CDN 或浏览器长缓存造成脚本版本错位
  app.use(express.static(path.join(__dirname, '..', 'public'), {
    setHeaders(res, filePath) {
      if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      }
    }
  }));

  // API routes
  app.use('/api/properties', require('./routes/properties'));
  app.use('/api/home', homeRouter);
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
    const homeProfile = rowToHomeProfile(db.prepare('SELECT * FROM home_profile WHERE id = 1').get());
    const homeTasks = db.prepare('SELECT * FROM home_tasks ORDER BY phase ASC, sort_order ASC, id ASC').all().map(rowToHomeTask);
    const homeExpenses = db.prepare('SELECT * FROM home_expenses ORDER BY id ASC').all().map(rowToHomeExpense);

    res.json({
      properties,
      anchors,
      home: {
        profile: homeProfile,
        tasks: homeTasks,
        expenses: homeExpenses
      },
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

      // 清空 + 写入放在同一个事务里，失败则自动回滚。旧备份里的 checklist / timeline 直接忽略。
      const runImport = db.transaction(() => {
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

        if (data.home && typeof data.home === 'object') {
          if (data.home.profile) {
            const hp = data.home.profile;
            const linkedRow = db.prepare("SELECT id FROM properties WHERE name LIKE '%嘉宏峰%' ORDER BY id LIMIT 1").get();
            const linkedId = linkedRow ? linkedRow.id : null;
            db.prepare('DELETE FROM home_profile').run();
            db.prepare(`
              INSERT INTO home_profile (
                id, property_id, community_name, unit_code, floor_label, area, inner_area,
                layout, delivery_status, stage, total_package_wan, bare_price_wan,
                parking_price_wan, soft_pack_price_wan, house_deposit_wan, parking_deposit_wan,
                down_payment_wan, parking_code, parking_type, parking_location_note,
                ev_charger_ok, parking_fee_note, target_move_in, notes, loan_config_json
              ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
              linkedId,
              hp.communityName || '香港嘉华·嘉宏峰',
              hp.unitCode || '',
              hp.floorLabel || '',
              Number(hp.area) || 0,
              Number(hp.innerArea) || 0,
              hp.layout || '',
              hp.deliveryStatus || '',
              hp.stage || '已付定金',
              Number(hp.totalPackageWan) || 0,
              Number(hp.barePriceWan) || 0,
              Number(hp.parkingPriceWan) || 0,
              Number(hp.softPackPriceWan) || 0,
              Number(hp.houseDepositWan) || 0,
              Number(hp.parkingDepositWan) || 0,
              Number(hp.downPaymentWan) || 0,
              hp.parkingCode || '',
              hp.parkingType || '',
              hp.parkingLocationNote || '',
              hp.evChargerOk || '待确认',
              hp.parkingFeeNote || '',
              hp.targetMoveIn || '',
              hp.notes || '',
              JSON.stringify(hp.loanConfig || {})
            );
          }

          if (Array.isArray(data.home.tasks)) {
            db.exec('DELETE FROM home_tasks');
            const insTask = db.prepare(`
              INSERT INTO home_tasks (phase, category, title, priority, done, notes, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `);
            data.home.tasks.forEach((t, idx) => {
              if (!t || !t.title) return;
              insTask.run(t.phase || '1_contract', t.category || '', t.title, t.priority || 'normal', t.done ? 1 : 0, t.notes || '', t.sortOrder ?? idx);
            });
          }

          if (Array.isArray(data.home.expenses)) {
            db.exec('DELETE FROM home_expenses');
            const insExp = db.prepare(`
              INSERT INTO home_expenses (bucket, name, spec, contract_amount, market_value, actual_paid, status, notes)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            data.home.expenses.forEach((e) => {
              if (!e || !e.name) return;
              insExp.run(e.bucket || 'renovation', e.name, e.spec || '', Number(e.contractAmount) || 0, Number(e.marketValue) || 0, Number(e.actualPaid) || 0, e.status || 'planned', e.notes || '');
            });
          }
        } else {
          // 旧备份导入后若新家尚无关联房源，尝试按名称自动关联一次
          const linkedRow = db.prepare("SELECT id FROM properties WHERE name LIKE '%嘉宏峰%' ORDER BY id LIMIT 1").get();
          if (linkedRow) {
            db.prepare('UPDATE home_profile SET property_id = COALESCE(property_id, ?) WHERE id = 1').run(linkedRow.id);
          }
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
    console.log(`🏠 嘉宏峰 202 安家看板运行在 http://0.0.0.0:${PORT}`);
  });
}

module.exports = { createApp, loadEnvFile };

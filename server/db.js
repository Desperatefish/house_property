const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const {
  createDefaultLoanConfig,
  createDefaultHomeProfile,
  DEFAULT_HOME_TASKS,
  DEFAULT_HOME_EXPENSES
} = require('./homeSeed');

const DB_PATH = process.env.HOUSE_DB_PATH || path.join(__dirname, '..', 'data', 'house.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// WAL mode for better concurrent read performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function addColumnIfMissing(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try {
    return JSON.parse(str);
  } catch (e) {
    return fallback;
  }
}

function toNullableNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

// ===== Schema =====
function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      layout TEXT,
      area REAL,
      price REAL,
      orientation TEXT,
      floor TEXT,
      metro TEXT,
      year_built INTEGER,
      property_years INTEGER DEFAULT 70,
      decoration TEXT,
      building_type TEXT,
      property_type TEXT DEFAULT '二手房',
      tags TEXT,
      notes TEXT,
      favorite INTEGER DEFAULT 0,
      rating_location INTEGER DEFAULT 0,
      rating_quality INTEGER DEFAULT 0,
      rating_value INTEGER DEFAULT 0,
      added_date TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );
  `);

  addColumnIfMissing('properties', 'property_type', "TEXT DEFAULT '二手房'");
  addColumnIfMissing('properties', 'deal_price', 'REAL');
  addColumnIfMissing('properties', 'address', "TEXT DEFAULT ''");
  addColumnIfMissing('properties', 'district', "TEXT DEFAULT ''");
  addColumnIfMissing('properties', 'plate', "TEXT DEFAULT ''");
  addColumnIfMissing('properties', 'lng', 'REAL');
  addColumnIfMissing('properties', 'lat', 'REAL');
  addColumnIfMissing('properties', 'distance_cache', "TEXT DEFAULT '{}'");

  // 时间线、看房清单已从产品和接口移除，清掉旧库残留表。
  db.exec(`
    DROP TABLE IF EXISTS checklist_items;
    DROP TABLE IF EXISTS checklist_sections;
    DROP TABLE IF EXISTS timeline;
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS anchors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      icon TEXT DEFAULT '📍',
      color TEXT DEFAULT '#3b82f6',
      address TEXT DEFAULT '',
      district TEXT DEFAULT '',
      lng REAL,
      lat REAL,
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS property_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      lsky_key TEXT NOT NULL,
      url TEXT NOT NULL,
      thumbnail_url TEXT NOT NULL,
      origin_name TEXT DEFAULT '',
      caption TEXT DEFAULT '',
      size_kb REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_property_photos_prop ON property_photos(property_id);

    CREATE TABLE IF NOT EXISTS home_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      property_id INTEGER REFERENCES properties(id) ON DELETE SET NULL,
      community_name TEXT NOT NULL,
      unit_code TEXT DEFAULT '',
      floor_label TEXT DEFAULT '',
      area REAL DEFAULT 0,
      inner_area REAL DEFAULT 0,
      layout TEXT DEFAULT '',
      delivery_status TEXT DEFAULT '',
      stage TEXT DEFAULT '已付定金',
      total_package_wan REAL DEFAULT 0,
      bare_price_wan REAL DEFAULT 0,
      parking_price_wan REAL DEFAULT 0,
      soft_pack_price_wan REAL DEFAULT 0,
      house_deposit_wan REAL DEFAULT 0,
      parking_deposit_wan REAL DEFAULT 0,
      down_payment_wan REAL DEFAULT 0,
      parking_code TEXT DEFAULT '',
      parking_type TEXT DEFAULT '',
      parking_location_note TEXT DEFAULT '',
      ev_charger_ok TEXT DEFAULT '待确认',
      parking_fee_note TEXT DEFAULT '',
      target_move_in TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      loan_config_json TEXT DEFAULT '{}',
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS home_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phase TEXT NOT NULL DEFAULT '1_contract',
      category TEXT DEFAULT '',
      title TEXT NOT NULL,
      priority TEXT DEFAULT 'normal',
      done INTEGER DEFAULT 0,
      notes TEXT DEFAULT '',
      sort_order INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS home_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bucket TEXT NOT NULL DEFAULT 'renovation',
      name TEXT NOT NULL,
      spec TEXT DEFAULT '',
      contract_amount REAL DEFAULT 0,
      market_value REAL DEFAULT 0,
      actual_paid REAL DEFAULT 0,
      status TEXT DEFAULT 'planned',
      notes TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now','localtime')),
      updated_at TEXT DEFAULT (datetime('now','localtime'))
    );
  `);

  addColumnIfMissing('home_profile', 'loan_config_json', "TEXT DEFAULT '{}'");

  const anchorCount = db.prepare('SELECT COUNT(*) AS cnt FROM anchors').get().cnt;
  if (anchorCount === 0) {
    const insertAnchor = db.prepare(
      'INSERT INTO anchors (name, icon, color, address, district, lng, lat, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertAnchor.run('我家', '🏠', '#3b82f6', '', '', null, null, 0);
    insertAnchor.run('女朋友家', '💕', '#f43f5e', '', '', null, null, 1);
    insertAnchor.run('我的公司', '💼', '#f59e0b', '', '', null, null, 2);
  }

  seedHomeDefaultsIfEmpty();
}

/**
 * 同步已购房源并初始化新家档案、默认阶段任务与账目模板（仅首次空表时写入）
 */
function seedHomeDefaultsIfEmpty() {
  const profileCount = db.prepare('SELECT COUNT(*) AS cnt FROM home_profile').get().cnt;
  if (profileCount === 0) {
    const targetRow = db.prepare("SELECT * FROM properties WHERE name LIKE '%嘉宏峰%' ORDER BY id LIMIT 1").get();
    let linkedId = null;

    if (targetRow) {
      linkedId = targetRow.id;
      const existingTags = safeJsonParse(targetRow.tags, []);
      const requiredTags = ['已定新家'];
      const mergedTags = [...new Set([...existingTags, ...requiredTags])];
      const nextNotes = targetRow.notes && targetRow.notes.trim()
        ? targetRow.notes
        : '固定房屋总价 215W，婚后公积金组合贷。';

      db.prepare(`
        UPDATE properties SET
          deal_price = COALESCE(deal_price, 215),
          property_type = '新房',
          favorite = 1,
          tags = ?,
          notes = ?,
          updated_at = datetime('now','localtime')
        WHERE id = ?
      `).run(JSON.stringify(mergedTags), nextNotes, targetRow.id);
    }

    const def = createDefaultHomeProfile(linkedId);
    db.prepare(`
      INSERT INTO home_profile (
        id, property_id, community_name, unit_code, floor_label, area, inner_area,
        layout, delivery_status, stage, total_package_wan, bare_price_wan,
        parking_price_wan, soft_pack_price_wan, house_deposit_wan, parking_deposit_wan,
        down_payment_wan, parking_code, parking_type, parking_location_note,
        ev_charger_ok, parking_fee_note, target_move_in, notes, loan_config_json
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      def.propertyId, def.communityName, def.unitCode, def.floorLabel, def.area, def.innerArea,
      def.layout, def.deliveryStatus, def.stage, def.totalPackageWan, def.barePriceWan,
      def.parkingPriceWan, def.softPackPriceWan, def.houseDepositWan, def.parkingDepositWan,
      def.downPaymentWan, def.parkingCode, def.parkingType, def.parkingLocationNote,
      def.evChargerOk, def.parkingFeeNote, def.targetMoveIn, def.notes, JSON.stringify(def.loanConfig)
    );
  }

  const taskCount = db.prepare('SELECT COUNT(*) AS cnt FROM home_tasks').get().cnt;
  if (taskCount === 0) {
    const insertTask = db.prepare(`
      INSERT INTO home_tasks (phase, category, title, priority, done, notes, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_HOME_TASKS.forEach((t, idx) => {
      insertTask.run(t.phase, t.category, t.title, t.priority, t.done ? 1 : 0, t.notes || '', idx);
    });
  }

  const expCount = db.prepare('SELECT COUNT(*) AS cnt FROM home_expenses').get().cnt;
  if (expCount === 0) {
    const insertExp = db.prepare(`
      INSERT INTO home_expenses (bucket, name, spec, contract_amount, market_value, actual_paid, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    DEFAULT_HOME_EXPENSES.forEach((e) => {
      insertExp.run(e.bucket, e.name, e.spec || '', e.contractAmount || 0, e.marketValue || 0, e.actualPaid || 0, e.status || 'planned', e.notes || '');
    });
  }
}

// ===== Helpers =====
function rowToProperty(row) {
  return {
    id: row.id,
    name: row.name,
    layout: row.layout,
    area: row.area,
    price: row.price,
    dealPrice: toNullableNumber(row.deal_price),
    orientation: row.orientation,
    floor: row.floor,
    metro: row.metro,
    yearBuilt: row.year_built,
    propertyYears: row.property_years,
    decoration: row.decoration,
    buildingType: row.building_type,
    propertyType: row.property_type || '二手房',
    address: row.address || '',
    district: row.district || '',
    plate: row.plate || '',
    lng: toNullableNumber(row.lng),
    lat: toNullableNumber(row.lat),
    distanceCache: safeJsonParse(row.distance_cache, {}),
    tags: safeJsonParse(row.tags, []),
    notes: row.notes,
    favorite: !!row.favorite,
    addedDate: row.added_date
  };
}

function propertyToParams(p) {
  return {
    name: p.name,
    layout: p.layout || '',
    area: Number(p.area) || 0,
    price: p.price,
    deal_price: toNullableNumber(p.dealPrice),
    orientation: p.orientation || '',
    floor: p.floor || '',
    metro: p.metro || '',
    year_built: p.yearBuilt || null,
    property_years: p.propertyYears || 70,
    decoration: p.decoration || '',
    building_type: p.buildingType || '',
    property_type: p.propertyType || '二手房',
    address: p.address || '',
    district: p.district || '',
    plate: p.plate || '',
    lng: toNullableNumber(p.lng),
    lat: toNullableNumber(p.lat),
    distance_cache:
      typeof p.distanceCache === 'string'
        ? p.distanceCache
        : JSON.stringify(p.distanceCache || {}),
    tags: typeof p.tags === 'string' ? p.tags : JSON.stringify(p.tags || []),
    notes: p.notes || '',
    favorite: p.favorite ? 1 : 0,
    rating_location: 0,
    rating_quality: 0,
    rating_value: 0,
    added_date: p.addedDate || new Date().toISOString().slice(0, 10)
  };
}

function rowToAnchor(row) {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon || '📍',
    color: row.color || '#3b82f6',
    address: row.address || '',
    district: row.district || '',
    lng: toNullableNumber(row.lng),
    lat: toNullableNumber(row.lat),
    sortOrder: row.sort_order || 0
  };
}

function rowToPhoto(row) {
  return {
    id: row.id,
    propertyId: row.property_id,
    lskyKey: row.lsky_key,
    url: row.url,
    thumbnailUrl: row.thumbnail_url || row.url,
    originName: row.origin_name || '',
    caption: row.caption || '',
    sizeKb: Number(row.size_kb) || 0,
    createdAt: row.created_at || ''
  };
}

function getPhotosForProperty(propertyId) {
  return db
    .prepare('SELECT * FROM property_photos WHERE property_id = ? ORDER BY id ASC')
    .all(propertyId)
    .map(rowToPhoto);
}

function getPhotosMap() {
  const map = new Map();
  const rows = db.prepare('SELECT * FROM property_photos ORDER BY id ASC').all();
  for (const row of rows) {
    const photo = rowToPhoto(row);
    const list = map.get(photo.propertyId);
    if (list) list.push(photo);
    else map.set(photo.propertyId, [photo]);
  }
  return map;
}

function rowToHomeProfile(row) {
  if (!row) return null;
  const parsedLoan = safeJsonParse(row.loan_config_json, {});
  const loanConfig = {
    ...createDefaultLoanConfig(),
    ...(parsedLoan && typeof parsedLoan === 'object' ? parsedLoan : {})
  };
  return {
    id: row.id,
    propertyId: toNullableNumber(row.property_id),
    communityName: row.community_name || '',
    unitCode: row.unit_code || '',
    floorLabel: row.floor_label || '',
    area: Number(row.area) || 0,
    innerArea: Number(row.inner_area) || 0,
    layout: row.layout || '',
    deliveryStatus: row.delivery_status || '',
    stage: row.stage || '已付定金',
    totalPackageWan: Number(row.total_package_wan) || 0,
    barePriceWan: Number(row.bare_price_wan) || 0,
    parkingPriceWan: Number(row.parking_price_wan) || 0,
    softPackPriceWan: Number(row.soft_pack_price_wan) || 0,
    houseDepositWan: Number(row.house_deposit_wan) || 0,
    parkingDepositWan: Number(row.parking_deposit_wan) || 0,
    downPaymentWan: Number(row.down_payment_wan) || 0,
    parkingCode: row.parking_code || '',
    parkingType: row.parking_type || '',
    parkingLocationNote: row.parking_location_note || '',
    evChargerOk: row.ev_charger_ok || '待确认',
    parkingFeeNote: row.parking_fee_note || '',
    targetMoveIn: row.target_move_in || '',
    notes: row.notes || '',
    loanConfig,
    updatedAt: row.updated_at || ''
  };
}

function rowToHomeTask(row) {
  return {
    id: row.id,
    phase: row.phase || '1_contract',
    category: row.category || '',
    title: row.title || '',
    priority: row.priority || 'normal',
    done: !!row.done,
    notes: row.notes || '',
    sortOrder: Number(row.sort_order) || 0,
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || ''
  };
}

function rowToHomeExpense(row) {
  return {
    id: row.id,
    bucket: row.bucket || 'renovation',
    name: row.name || '',
    spec: row.spec || '',
    contractAmount: Number(row.contract_amount) || 0,
    marketValue: Number(row.market_value) || 0,
    actualPaid: Number(row.actual_paid) || 0,
    status: row.status || 'planned',
    notes: row.notes || '',
    createdAt: row.created_at || '',
    updatedAt: row.updated_at || ''
  };
}

// Init
initSchema();

module.exports = {
  db,
  rowToProperty,
  propertyToParams,
  rowToAnchor,
  rowToPhoto,
  getPhotosForProperty,
  getPhotosMap,
  rowToHomeProfile,
  rowToHomeTask,
  rowToHomeExpense,
  safeJsonParse
};

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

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

  db.exec(`
    CREATE TABLE IF NOT EXISTS checklist_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      section_id INTEGER NOT NULL REFERENCES checklist_sections(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      done INTEGER DEFAULT 0,
      sort_order INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS timeline (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      title TEXT,
      content TEXT,
      created_at TEXT DEFAULT (datetime('now','localtime'))
    );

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
  `);

  const anchorCount = db.prepare('SELECT COUNT(*) AS cnt FROM anchors').get().cnt;
  if (anchorCount === 0) {
    const insertAnchor = db.prepare(
      'INSERT INTO anchors (name, icon, color, address, district, lng, lat, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertAnchor.run('我家', '🏠', '#3b82f6', '', '', null, null, 0);
    insertAnchor.run('女朋友家', '💕', '#f43f5e', '', '', null, null, 1);
    insertAnchor.run('我的公司', '💼', '#f59e0b', '', '', null, null, 2);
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
  safeJsonParse
};

const express = require('express');
const path = require('path');
const { db, rowToPhoto } = require('../db');
const lsky = require('../lsky');

const router = express.Router();

const ALLOWED_EXTS = new Set(['jpeg', 'jpg', 'png', 'gif', 'tif', 'bmp', 'ico', 'psd', 'webp', 'svg']);
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
  'image/tiff': 'tif',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico'
};

function sanitizeFilename(rawName, mimetype) {
  let decoded = '';
  if (rawName) {
    try {
      decoded = decodeURIComponent(String(rawName));
    } catch (_) {
      decoded = String(rawName);
    }
  }
  const base = path.basename(decoded || '').replace(/[^\w.\-\u4e00-\u9fa5]/g, '_') || 'photo';
  const extMatch = base.match(/\.([a-zA-Z0-9]+)$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  if (ALLOWED_EXTS.has(ext)) {
    return base;
  }
  const mappedExt = MIME_TO_EXT[String(mimetype || '').toLowerCase().split(';')[0].trim()] || 'jpg';
  const stem = extMatch ? base.slice(0, -extMatch[0].length) : base;
  return `${stem || 'photo'}.${mappedExt}`;
}

const rawImageParser = express.raw({
  type: ['image/*', 'application/octet-stream'],
  limit: '32mb'
});

// POST /api/properties/:id/photos - 上传单张看房实拍图到兰空图床并关联房源
router.post('/properties/:id/photos', rawImageParser, async (req, res) => {
  const propertyId = parseInt(req.params.id, 10);
  const prop = db.prepare('SELECT id FROM properties WHERE id = ?').get(propertyId);
  if (!prop) {
    return res.status(404).json({ error: '房源不存在' });
  }

  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return res.status(400).json({ error: '请上传有效的图片文件' });
  }

  if (!lsky.isConfigured()) {
    return res.status(503).json({ error: '未配置兰空图床（请在 .env 中配置 LSKY_BASE_URL 与 LSKY_TOKEN）' });
  }

  const mimetype = req.get('content-type') || 'image/jpeg';
  const filename = sanitizeFilename(req.get('x-file-name'), mimetype);
  let rawCaption = req.query.caption || req.get('x-photo-caption') || '';
  try {
    if (!req.query.caption && req.get('x-photo-caption')) {
      rawCaption = decodeURIComponent(String(rawCaption));
    }
  } catch (_) {
    // keep rawCaption
  }
  const caption = String(rawCaption).trim().slice(0, 120);

  try {
    const uploaded = await lsky.uploadPhoto({
      buffer: req.body,
      filename,
      mimetype
    });

    const info = db.prepare(`
      INSERT INTO property_photos (property_id, lsky_key, url, thumbnail_url, origin_name, caption, size_kb)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      propertyId,
      uploaded.key,
      uploaded.url,
      uploaded.thumbnailUrl,
      uploaded.originName || filename,
      caption,
      uploaded.sizeKb || 0
    );

    const row = db.prepare('SELECT * FROM property_photos WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(rowToPhoto(row));
  } catch (err) {
    console.error('Upload property photo error:', err);
    res.status(502).json({ error: '图片上传失败: ' + err.message });
  }
});

// PATCH /api/photos/:photoId - 修改照片备注
router.patch('/photos/:photoId', (req, res) => {
  const photoId = parseInt(req.params.photoId, 10);
  const existing = db.prepare('SELECT * FROM property_photos WHERE id = ?').get(photoId);
  if (!existing) {
    return res.status(404).json({ error: '照片不存在' });
  }

  const caption = String(req.body?.caption ?? '').trim().slice(0, 120);
  db.prepare('UPDATE property_photos SET caption = ? WHERE id = ?').run(caption, photoId);
  const updated = db.prepare('SELECT * FROM property_photos WHERE id = ?').get(photoId);
  res.json(rowToPhoto(updated));
});

// DELETE /api/photos/:photoId - 删除照片（同步从兰空图床清理）
router.delete('/photos/:photoId', async (req, res) => {
  const photoId = parseInt(req.params.photoId, 10);
  const existing = db.prepare('SELECT * FROM property_photos WHERE id = ?').get(photoId);
  if (!existing) {
    return res.status(404).json({ error: '照片不存在' });
  }

  const force = req.query.force === '1';
  if (lsky.isConfigured() && existing.lsky_key) {
    try {
      await lsky.deletePhoto(existing.lsky_key, { ignoreMissing: true });
    } catch (err) {
      if (!force) {
        return res.status(502).json({ error: '图床删图失败: ' + err.message });
      }
      console.warn('Force deleting local photo despite Lsky error:', err.message);
    }
  }

  db.prepare('DELETE FROM property_photos WHERE id = ?').run(photoId);
  res.json({ success: true, id: photoId });
});

module.exports = router;

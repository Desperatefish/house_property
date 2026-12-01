const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-photos-test-'));
const tmpDbPath = path.join(tmpDir, 'test-photos.db');
process.env.HOUSE_DB_PATH = tmpDbPath;
process.env.AMAP_WEB_KEY = '';
process.env.AMAP_JS_KEY = '';
process.env.AMAP_JS_SECURITY = '';
process.env.LSKY_BASE_URL = 'https://img.example.test';
process.env.LSKY_TOKEN = 'test-bearer-token';

const { createApp } = require('../server/index');
const { db } = require('../server/db');
const lsky = require('../server/lsky');

let server;
let baseUrl;

test.before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('lsky.uploadPhoto sends FormData with Bearer token and parses links', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedFile = null;

  const mockFetch = async (url, init) => {
    capturedUrl = url;
    capturedAuth = init.headers.Authorization;
    capturedFile = init.body.get('file');
    return {
      ok: true,
      status: 200,
      json: async () => ({
        status: true,
        message: '上传成功',
        data: {
          key: 'abc123',
          origin_name: 'living-room.jpg',
          size: 420.5,
          links: {
            url: 'https://img.example.test/i/2026/12/01/abc123.jpg',
            thumbnail_url: 'https://img.example.test/thumbnails/md5abc.png'
          }
        }
      })
    };
  };

  const result = await lsky.uploadPhoto(
    { buffer: Buffer.from([0xff, 0xd8, 0xff]), filename: 'living-room.jpg', mimetype: 'image/jpeg' },
    mockFetch
  );

  assert.equal(capturedUrl, 'https://img.example.test/api/v1/upload');
  assert.equal(capturedAuth, 'Bearer test-bearer-token');
  assert.ok(capturedFile && capturedFile.size === 3);
  assert.equal(result.key, 'abc123');
  assert.equal(result.url, 'https://img.example.test/i/2026/12/01/abc123.jpg');
  assert.equal(result.thumbnailUrl, 'https://img.example.test/thumbnails/md5abc.png');
});

test('lsky.deletePhoto treats 404 as already removed when ignoreMissing=true', async () => {
  const res = await lsky.deletePhoto('missing-key', {
    ignoreMissing: true,
    fetchImpl: async () => ({
      ok: false,
      status: 404,
      json: async () => ({ status: false, message: '图片不存在' })
    })
  });
  assert.equal(res.ok, true);
  assert.equal(res.missing, true);
});

test('property photo upload, caption update, delete, and cascade property delete work end-to-end', async (t) => {
  const deletedKeys = [];
  let seq = 0;

  t.mock.method(lsky, 'uploadPhoto', async ({ filename }) => {
    seq += 1;
    return {
      key: `k_${seq}`,
      url: `https://img.example.test/i/k_${seq}.jpg`,
      thumbnailUrl: `https://img.example.test/thumbnails/k_${seq}.png`,
      originName: filename,
      sizeKb: 256
    };
  });
  t.mock.method(lsky, 'deletePhoto', async (key) => {
    deletedKeys.push(key);
    return { ok: true };
  });

  // Create property
  const createProp = await fetch(`${baseUrl}/api/properties`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '实拍测试小区', area: 95, price: 210 })
  });
  assert.equal(createProp.status, 201);
  const prop = await createProp.json();
  assert.deepEqual(prop.photos, []);

  // Upload 2 photos
  const up1 = await fetch(`${baseUrl}/api/properties/${prop.id}/photos?caption=${encodeURIComponent('客厅南窗')}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'image/jpeg',
      'X-File-Name': encodeURIComponent('客厅.jpg')
    },
    body: Buffer.from([1, 2, 3, 4])
  });
  assert.equal(up1.status, 201);
  const photo1 = await up1.json();
  assert.equal(photo1.lskyKey, 'k_1');
  assert.equal(photo1.caption, '客厅南窗');
  assert.equal(photo1.thumbnailUrl, 'https://img.example.test/thumbnails/k_1.png');

  const up2 = await fetch(`${baseUrl}/api/properties/${prop.id}/photos`, {
    method: 'POST',
    headers: {
      'Content-Type': 'image/png',
      'X-File-Name': 'balcony'
    },
    body: Buffer.from([5, 6, 7, 8])
  });
  assert.equal(up2.status, 201);
  const photo2 = await up2.json();
  assert.equal(photo2.originName, 'balcony.png');

  // Verify GET /api/properties attaches photos
  const listRes = await fetch(`${baseUrl}/api/properties`);
  const list = await listRes.json();
  const found = list.find((x) => x.id === prop.id);
  assert.equal(found.photos.length, 2);

  // Update caption on photo2
  const patchRes = await fetch(`${baseUrl}/api/photos/${photo2.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ caption: '阳台视野很开阔' })
  });
  assert.equal(patchRes.status, 200);
  const patched = await patchRes.json();
  assert.equal(patched.caption, '阳台视野很开阔');

  // Verify export/import preserves remaining photos
  const exp = await (await fetch(`${baseUrl}/api/export`)).json();
  const expProp = exp.properties.find((x) => x.id === prop.id);
  assert.equal(expProp.photos.length, 2);

  // Delete photo1 directly -> calls lsky.deletePhoto('k_1')
  const delPhoto = await fetch(`${baseUrl}/api/photos/${photo1.id}`, { method: 'DELETE' });
  assert.equal(delPhoto.status, 200);
  assert.deepEqual(deletedKeys, ['k_1']);

  // Delete whole property -> cascades DB & deletes 'k_2' on Lsky
  const delProp = await fetch(`${baseUrl}/api/properties/${prop.id}`, { method: 'DELETE' });
  assert.equal(delProp.status, 200);
  assert.deepEqual(deletedKeys, ['k_1', 'k_2']);
});

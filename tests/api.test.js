const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-test-'));
const tmpDbPath = path.join(tmpDir, 'test-house.db');
process.env.HOUSE_DB_PATH = tmpDbPath;
// 确保测试中不会意外读取真实外网高德 Key 或兰空图床配置
process.env.AMAP_WEB_KEY = '';
process.env.AMAP_JS_KEY = '';
process.env.AMAP_JS_SECURITY = '';
process.env.LSKY_BASE_URL = '';
process.env.LSKY_TOKEN = '';

const { createApp } = require('../server/index');
const { db } = require('../server/db');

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

async function req(p, opts = {}) {
  const res = await fetch(`${baseUrl}${p}`, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('seeds default 3 anchors: 我家, 女朋友家, 我的公司', async () => {
  const { status, data } = await req('/api/anchors');
  assert.equal(status, 200);
  assert.equal(data.length, 3);
  assert.deepEqual(
    data.map((a) => a.name),
    ['我家', '女朋友家', '我的公司']
  );
});

test('map config hides web key and exposes plates list', async () => {
  const { status, data } = await req('/api/map/config');
  assert.equal(status, 200);
  assert.equal(data.hasWebKey, false);
  assert.equal(data.amapJsKey, '');
  assert.ok(Array.isArray(data.plates) && data.plates.length > 10);
});

test('anchors update and property creation auto-resolve plate and compute straight distances', async () => {
  const { data: anchors } = await req('/api/anchors');
  const myHome = anchors.find((a) => a.name === '我家');
  const gfHome = anchors.find((a) => a.name === '女朋友家');
  const company = anchors.find((a) => a.name === '我的公司');

  // 设我家在百家湖，女友家在东山，公司在软件谷
  await req(`/api/anchors/${myHome.id}`, {
    method: 'PUT',
    body: { address: '百家湖附近', district: '江宁区', lng: 118.8158, lat: 31.9339 }
  });
  await req(`/api/anchors/${gfHome.id}`, {
    method: 'PUT',
    body: { address: '东山附近', district: '江宁区', lng: 118.848, lat: 31.958 }
  });
  await req(`/api/anchors/${company.id}`, {
    method: 'PUT',
    body: { address: '中国南京软件谷', district: '雨花台区', lng: 118.7503, lat: 31.9743 }
  });

  // 添加一套位于九龙湖万科翡翠公园的房源（不传 district 和 plate，测自动补全 + 距离缓存）
  const createdRes = await req('/api/properties', {
    method: 'POST',
    body: {
      name: '万科翡翠公园',
      area: 91.11,
      price: 220,
      lng: 118.8272,
      lat: 31.9204
    }
  });
  assert.equal(createdRes.status, 201);
  const prop = createdRes.data;
  assert.equal(prop.district, '江宁区');
  assert.equal(prop.plate, '九龙湖');
  assert.ok(prop.distanceCache[String(myHome.id)].straightKm > 1);
  assert.equal(prop.distanceCache[String(myHome.id)].mode, 'straight');
  assert.equal(prop.routesPending, false);
  assert.ok(prop.distanceCache[String(gfHome.id)].straightKm > 3);
  assert.ok(prop.distanceCache[String(company.id)].straightKm > 7);

  const noted = await req(`/api/properties/${prop.id}`, { method: 'PUT', body: { notes: '边户' } });
  assert.equal(noted.status, 200);
  assert.equal(noted.data.notes, '边户');
  assert.equal(noted.data.routesPending, false);
  assert.ok(noted.data.distanceCache[String(myHome.id)].straightKm > 1);

  // 修改我家位置后，房源缓存距离自动随之重算
  await req(`/api/anchors/${myHome.id}`, {
    method: 'PUT',
    body: { lng: 118.7841, lat: 32.0418, address: '新街口' }
  });
  const afterRes = await req('/api/properties');
  const updatedProp = afterRes.data.find((x) => x.id === prop.id);
  assert.ok(updatedProp.distanceCache[String(myHome.id)].straightKm > 12);
});

test('offline search and regeo endpoints work without AMap keys', async () => {
  const searchRes = await req('/api/map/search?q=' + encodeURIComponent('翡翠公园'));
  assert.equal(searchRes.status, 200);
  assert.equal(searchRes.data.source, 'offline');
  assert.ok(searchRes.data.results.length >= 1);

  const regeoRes = await req('/api/map/regeo?lng=118.8597&lat=31.9608');
  assert.equal(regeoRes.status, 200);
  assert.equal(regeoRes.data.district, '江宁区');
  assert.equal(regeoRes.data.plate, '东山镇');
});

test('export and import preserve anchors and remain backward compatible with legacy backups', async () => {
  const exp = await req('/api/export');
  assert.equal(exp.status, 200);
  assert.ok(Array.isArray(exp.data.anchors));
  assert.ok(Array.isArray(exp.data.properties));
  assert.equal(exp.data.checklist, undefined);
  assert.equal(exp.data.timeline, undefined);

  // 旧备份里的时间线、清单已不再入库，但不能因此导入失败
  const legacyImport = await req('/api/import', {
    method: 'POST',
    body: {
      properties: [
        { name: '老备份测试房', area: 89, price: 185, yearBuilt: 2018, tags: ['满五'] }
      ],
      checklist: [{ title: '旧清单', items: ['看房'] }],
      timeline: [{ date: '2024-01-01', title: '旧记录', content: '已废弃' }]
    }
  });
  assert.equal(legacyImport.status, 200);
  assert.equal(legacyImport.data.count, 1);

  const propsAfterLegacy = await req('/api/properties');
  assert.equal(propsAfterLegacy.data[0].name, '老备份测试房');
  assert.equal(propsAfterLegacy.data[0].lng, null);
  assert.equal(propsAfterLegacy.data[0].dealPrice, null);
});

test('dealPrice creates, preserves on partial PUT, clears, and survives export/import', async () => {
  const created = await req('/api/properties', {
    method: 'POST',
    body: { name: '双价格测试盘', area: 100, price: 240, dealPrice: 215 }
  });
  assert.equal(created.status, 201);
  assert.equal(created.data.price, 240);
  assert.equal(created.data.dealPrice, 215);

  const partial = await req(`/api/properties/${created.data.id}`, {
    method: 'PUT',
    body: { favorite: true }
  });
  assert.equal(partial.status, 200);
  assert.equal(partial.data.dealPrice, 215);

  const cleared = await req(`/api/properties/${created.data.id}`, {
    method: 'PUT',
    body: { dealPrice: null }
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.data.dealPrice, null);

  await req(`/api/properties/${created.data.id}`, {
    method: 'PUT',
    body: { dealPrice: 212 }
  });
  const exp = await req('/api/export');
  const imp = await req('/api/import', { method: 'POST', body: exp.data });
  assert.equal(imp.status, 200);
  const after = await req('/api/properties');
  const found = after.data.find((x) => x.name === '双价格测试盘');
  assert.equal(found.dealPrice, 212);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-home-test-'));
const dbPath = path.join(tmpDir, 'test-home.db');

// 模拟升级前的既有房源库：验证启动初始化会自动关联“嘉宏峰”并同步成交信息
{
  const legacyDb = new Database(dbPath);
  legacyDb.exec(`
    CREATE TABLE properties (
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
  legacyDb.prepare(`
    INSERT INTO properties (
      id, name, layout, area, price, orientation, floor, metro,
      year_built, property_years, decoration, building_type, property_type,
      tags, notes, favorite, added_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    23,
    '香港嘉华*嘉宏峰',
    '3室2厅1卫',
    93.91,
    225,
    '南北通透',
    '低楼层',
    '南京南站',
    2025,
    70,
    '精装',
    '高层',
    '住宅',
    JSON.stringify(['南站现房', '品牌开发商']),
    '',
    0,
    '2026-12-10'
  );
  legacyDb.close();
}

process.env.HOUSE_DB_PATH = dbPath;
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
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function api(urlPath, options = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('GET /api/home 返回默认新家档案并自动关联既有嘉宏峰房源', async () => {
  const res = await api('/api/home');
  assert.equal(res.status, 200);

  const { profile, tasks, expenses, summary, meta } = res.data;
  assert.equal(profile.propertyId, 23);
  assert.equal(profile.communityName, '香港嘉华·嘉宏峰');
  assert.equal(profile.unitCode, '我的新家');
  assert.equal(profile.totalPackageWan, 215);
  assert.equal(profile.barePriceWan, 215);
  assert.equal(profile.parkingPriceWan, 0);
  assert.equal(profile.softPackPriceWan, 0);
  assert.equal(profile.houseDepositWan, 0);
  assert.equal(profile.parkingDepositWan, 0);
  assert.equal(profile.downPaymentWan, 50);
  assert.equal(profile.loanConfig.fixedPriceWan, 215);
  assert.equal(profile.loanConfig.downPaymentWan, 50);
  assert.equal(profile.loanConfig.gjjCapMode, 'family:none');

  assert.equal(tasks.length, 17);
  assert.equal(expenses.length, 7);

  assert.equal(summary.depositTotalWan, 0);
  assert.equal(summary.remainingTotalWan, 215);
  assert.equal(summary.bareUnitPriceYuan, Math.round(2150000 / 93.91));
  assert.equal(summary.innerUnitPriceYuan, Math.round(2150000 / 69.4));
  assert.equal(summary.efficiencyPct, 73.9);
  assert.equal(summary.expenses.softPackContractTotal, 50000);
  assert.equal(summary.expenses.softPackMarketTotal, 30000);
  assert.equal(summary.expenses.softPackGap, 20000);
  assert.equal(summary.expenses.extraBudgetTotal, 66500);
  assert.equal(summary.expenses.allInEstimatedWan, 221.65);

  assert.ok(Array.isArray(meta.stages) && meta.stages.includes('已付定金'));
  assert.equal(meta.phases.length, 4);
  assert.equal(meta.buckets.length, 4);

  // 验证关联后的 properties id=23 字段已同步
  const propsRes = await api('/api/properties');
  const linkedProp = propsRes.data.find((p) => p.id === 23);
  assert.ok(linkedProp);
  assert.equal(linkedProp.dealPrice, 215);
  assert.equal(linkedProp.propertyType, '新房');
  assert.equal(linkedProp.favorite, true);
  assert.ok(linkedProp.tags.includes('已定新家'));
  assert.ok(linkedProp.tags.includes('南站现房'));
});

test('PUT /api/home/profile 支持局部更新与 loanConfig 持久化', async () => {
  const upd = await api('/api/home/profile', {
    method: 'PUT',
    body: JSON.stringify({
      stage: '已网签',
      barePriceWan: 214,
      parkingCode: 'B1-128',
      parkingType: '独立产权车位',
      evChargerOk: '确认可装',
      targetMoveIn: '2027-05-01',
      loanConfig: {
        downPaymentWan: 55,
        base1: 12000,
        base2: 9000,
        gjjRatio1: 12,
        gjjRatio2: 8,
        afterTax1: 15000,
        afterTax2: 10000,
        livingCostMonthly: 8000,
        prepaySharePct: 80,
        prepayFreq: 'half',
        annualBonusPrepayWan: 3
      }
    })
  });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.profile.stage, '已网签');
  assert.equal(upd.data.profile.barePriceWan, 214);
  assert.equal(upd.data.profile.totalPackageWan, 214);
  assert.equal(upd.data.profile.downPaymentWan, 55);
  assert.equal(upd.data.profile.loanConfig.base1, 12000);
  assert.equal(upd.data.profile.loanConfig.gjjRatio1, 12);
  assert.equal(upd.data.profile.loanConfig.afterTax2, 10000);
  assert.equal(upd.data.profile.loanConfig.livingCostMonthly, 8000);
  assert.equal(upd.data.profile.loanConfig.prepaySharePct, 80);
  assert.equal(upd.data.profile.loanConfig.prepayFreq, 'half');
  assert.equal(upd.data.profile.loanConfig.annualBonusPrepayWan, 3);
  assert.equal(upd.data.summary.remainingTotalWan, 214);

  // 非法 stage 应保留原状态
  const invalidStage = await api('/api/home/profile', {
    method: 'PUT',
    body: JSON.stringify({ stage: '不存在的阶段' })
  });
  assert.equal(invalidStage.status, 200);
  assert.equal(invalidStage.data.profile.stage, '已网签');

  // 恢复默认 215W / 已付定金
  const restore = await api('/api/home/profile', {
    method: 'PUT',
    body: JSON.stringify({ stage: '已付定金', barePriceWan: 215, loanConfig: { downPaymentWan: 50 } })
  });
  assert.equal(restore.data.profile.totalPackageWan, 215);
  assert.equal(restore.data.profile.downPaymentWan, 50);
});

test('POST/PUT/DELETE /api/home/tasks 完整 CRUD 与校验', async () => {
  const bad = await api('/api/home/tasks', {
    method: 'POST',
    body: JSON.stringify({ phase: '1_contract', title: '   ' })
  });
  assert.equal(bad.status, 400);

  const created = await api('/api/home/tasks', {
    method: 'POST',
    body: JSON.stringify({
      phase: '2_inspect',
      category: '二楼实测',
      title: '测试：夜测宏运大道关窗分贝',
      priority: 'high',
      notes: '带分贝仪测试'
    })
  });
  assert.equal(created.status, 201);
  const taskId = created.data.task.id;
  assert.equal(created.data.task.done, false);
  assert.equal(created.data.state.summary.tasks.total, 18);

  const toggled = await api(`/api/home/tasks/${taskId}`, {
    method: 'PUT',
    body: JSON.stringify({ done: true, notes: '夜间关窗41dB达标' })
  });
  assert.equal(toggled.status, 200);
  assert.equal(toggled.data.task.done, true);
  assert.equal(toggled.data.state.summary.tasks.done, 1);

  const missing = await api('/api/home/tasks/999999', {
    method: 'PUT',
    body: JSON.stringify({ done: true })
  });
  assert.equal(missing.status, 404);

  const del = await api(`/api/home/tasks/${taskId}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  assert.equal(del.data.state.summary.tasks.total, 17);
  assert.equal(del.data.state.summary.tasks.done, 0);
});

test('POST/PUT/DELETE /api/home/expenses 账目联动计算', async () => {
  const bad = await api('/api/home/expenses', {
    method: 'POST',
    body: JSON.stringify({ bucket: 'soft_pack', name: '' })
  });
  assert.equal(bad.status, 400);

  // 新增包外家电条目，验证总投入实时联动
  const created = await api('/api/home/expenses', {
    method: 'POST',
    body: JSON.stringify({
      bucket: 'appliance',
      name: '双开门冰箱补差价',
      spec: '美菱/海尔 500L',
      contractAmount: 4500,
      actualPaid: 4200,
      status: 'paid'
    })
  });
  assert.equal(created.status, 201);
  const expId = created.data.expense.id;
  assert.equal(created.data.state.summary.expenses.extraPaidTotal, 4200);
  assert.equal(created.data.state.summary.expenses.extraEffectiveTotal, 66500 + 4200);
  assert.equal(created.data.state.summary.expenses.allInEstimatedWan, 222.07);

  // 更新实付金额
  const updated = await api(`/api/home/expenses/${expId}`, {
    method: 'PUT',
    body: JSON.stringify({ actualPaid: 4000, status: 'delivered' })
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.data.expense.status, 'delivered');
  assert.equal(updated.data.state.summary.expenses.extraPaidTotal, 4000);

  const missing = await api('/api/home/expenses/999999', {
    method: 'PUT',
    body: JSON.stringify({ actualPaid: 100 })
  });
  assert.equal(missing.status, 404);

  const deleted = await api(`/api/home/expenses/${expId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.state.summary.expenses.allInEstimatedWan, 221.65);
});

test('GET /api/export 与 POST /api/import 完整往返保留 home 数据与 loanConfig', async () => {
  await api('/api/home/profile', {
    method: 'PUT',
    body: JSON.stringify({
      parkingCode: 'B1-099',
      stage: '贷款审批',
      loanConfig: { downPaymentWan: 60, base1: 13500, afterTax1: 16000 }
    })
  });

  const exp = await api('/api/export');
  assert.equal(exp.status, 200);
  assert.ok(exp.data.home);
  assert.equal(exp.data.home.profile.parkingCode, 'B1-099');
  assert.equal(exp.data.home.profile.stage, '贷款审批');
  assert.equal(exp.data.home.profile.loanConfig.downPaymentWan, 60);
  assert.equal(exp.data.home.profile.loanConfig.base1, 13500);
  assert.equal(exp.data.home.tasks.length, 17);
  assert.equal(exp.data.home.expenses.length, 7);

  // 修改本地后再用导出包恢复
  await api('/api/home/profile', {
    method: 'PUT',
    body: JSON.stringify({
      parkingCode: 'TEMP-000',
      stage: '已付定金',
      loanConfig: { downPaymentWan: 40, base1: 5000 }
    })
  });

  const imp = await api('/api/import', {
    method: 'POST',
    body: JSON.stringify(exp.data)
  });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.success, true);

  const after = await api('/api/home');
  const propsAfter = await api('/api/properties');
  const relinked = propsAfter.data.find((p) => p.id === after.data.profile.propertyId);
  assert.ok(relinked);
  assert.equal(relinked.name, '香港嘉华*嘉宏峰');
  assert.equal(after.data.profile.parkingCode, 'B1-099');
  assert.equal(after.data.profile.stage, '贷款审批');
  assert.equal(after.data.profile.loanConfig.downPaymentWan, 60);
  assert.equal(after.data.profile.loanConfig.base1, 13500);
  assert.equal(after.data.profile.loanConfig.afterTax1, 16000);
});

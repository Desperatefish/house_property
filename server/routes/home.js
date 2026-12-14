const express = require('express');
const router = express.Router();
const {
  db,
  rowToHomeProfile,
  rowToHomeTask,
  rowToHomeExpense
} = require('../db');
const {
  HOME_STAGES,
  TASK_PHASES,
  EXPENSE_BUCKETS,
  createDefaultLoanConfig
} = require('../homeSeed');

const VALID_PHASES = new Set(TASK_PHASES.map((p) => p.id));
const VALID_BUCKETS = new Set(EXPENSE_BUCKETS.map((b) => b.id));
const VALID_PRIORITIES = new Set(['high', 'normal']);
const VALID_EXPENSE_STATUS = new Set(['planned', 'confirmed', 'paid', 'delivered']);
const VALID_CAP_MODES = new Set([
  'family:none',
  'single:none',
  'family:float20',
  'single:float20',
  'family:stacked40',
  'family:talentTicket',
  'single:talentTicket'
]);
const VALID_PREPAY_FREQS = new Set(['yearly', 'half', 'every10k']);

function sanitizeLoanConfig(raw, fallback = createDefaultLoanConfig()) {
  const base = { ...createDefaultLoanConfig(), ...(fallback || {}) };
  if (!raw || typeof raw !== 'object') return base;
  const fixedPriceWan = raw.fixedPriceWan !== undefined ? toNonNegNumber(raw.fixedPriceWan, base.fixedPriceWan) || base.fixedPriceWan : base.fixedPriceWan;
  return {
    fixedPriceWan,
    downPaymentWan: raw.downPaymentWan !== undefined ? Math.min(fixedPriceWan, toNonNegNumber(raw.downPaymentWan, base.downPaymentWan)) : base.downPaymentWan,
    gjjCapMode: raw.gjjCapMode !== undefined && VALID_CAP_MODES.has(String(raw.gjjCapMode)) ? String(raw.gjjCapMode) : base.gjjCapMode,
    dualGjj1: raw.dualGjj1 !== undefined ? toNonNegNumber(raw.dualGjj1, base.dualGjj1) : base.dualGjj1,
    dualGjj2: raw.dualGjj2 !== undefined ? toNonNegNumber(raw.dualGjj2, base.dualGjj2) : base.dualGjj2,
    base1: raw.base1 !== undefined ? toNonNegNumber(raw.base1, base.base1) : base.base1,
    base2: raw.base2 !== undefined ? toNonNegNumber(raw.base2, base.base2) : base.base2,
    gjjRatio1: raw.gjjRatio1 !== undefined ? Math.min(24, toNonNegNumber(raw.gjjRatio1, base.gjjRatio1)) : base.gjjRatio1,
    gjjRatio2: raw.gjjRatio2 !== undefined ? Math.min(24, toNonNegNumber(raw.gjjRatio2, base.gjjRatio2)) : base.gjjRatio2,
    afterTax1: raw.afterTax1 !== undefined ? toNonNegNumber(raw.afterTax1, base.afterTax1) : base.afterTax1,
    afterTax2: raw.afterTax2 !== undefined ? toNonNegNumber(raw.afterTax2, base.afterTax2) : base.afterTax2,
    otherDebtMonthly: raw.otherDebtMonthly !== undefined ? toNonNegNumber(raw.otherDebtMonthly, base.otherDebtMonthly) : base.otherDebtMonthly,
    livingCostMonthly: raw.livingCostMonthly !== undefined ? toNonNegNumber(raw.livingCostMonthly, base.livingCostMonthly) : base.livingCostMonthly,
    prepaySharePct: raw.prepaySharePct !== undefined ? Math.min(100, toNonNegNumber(raw.prepaySharePct, base.prepaySharePct)) : base.prepaySharePct,
    prepayFreq: raw.prepayFreq !== undefined && VALID_PREPAY_FREQS.has(String(raw.prepayFreq)) ? String(raw.prepayFreq) : base.prepayFreq,
    annualBonusPrepayWan: raw.annualBonusPrepayWan !== undefined ? toNonNegNumber(raw.annualBonusPrepayWan, base.annualBonusPrepayWan) : base.annualBonusPrepayWan,
    gjjRate: raw.gjjRate !== undefined ? toNonNegNumber(raw.gjjRate, base.gjjRate) || base.gjjRate : base.gjjRate,
    bizRate: raw.bizRate !== undefined ? toNonNegNumber(raw.bizRate, base.bizRate) || base.bizRate : base.bizRate,
    cashYieldPct: raw.cashYieldPct !== undefined ? toNonNegNumber(raw.cashYieldPct, base.cashYieldPct) : base.cashYieldPct
  };
}

function toNonNegNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function buildHomeSummary(profile, tasks, expenses) {
  const safeProfile = profile || {};
  const houseDep = Number(safeProfile.houseDepositWan) || 0;
  const parkDep = Number(safeProfile.parkingDepositWan) || 0;
  const depositTotalWan = Math.round((houseDep + parkDep) * 100) / 100;
  const totalPkg = Number(safeProfile.totalPackageWan) || 0;
  const bareWan = Number(safeProfile.barePriceWan) || 0;
  const area = Number(safeProfile.area) || 0;
  const innerArea = Number(safeProfile.innerArea) || 0;

  const byPhase = {};
  for (const p of TASK_PHASES) {
    byPhase[p.id] = { total: 0, done: 0 };
  }
  let taskDone = 0;
  let highOpen = 0;
  for (const t of tasks) {
    if (!byPhase[t.phase]) byPhase[t.phase] = { total: 0, done: 0 };
    byPhase[t.phase].total += 1;
    if (t.done) {
      taskDone += 1;
      byPhase[t.phase].done += 1;
    } else if (t.priority === 'high') {
      highOpen += 1;
    }
  }

  let softPackContractTotal = 0;
  let softPackMarketTotal = 0;
  let extraBudgetTotal = 0;
  let extraPaidTotal = 0;
  let extraEffectiveTotal = 0;

  for (const e of expenses) {
    if (e.bucket === 'soft_pack') {
      softPackContractTotal += Number(e.contractAmount) || 0;
      softPackMarketTotal += Number(e.marketValue) || 0;
    } else {
      const budget = Number(e.contractAmount) || 0;
      const paid = Number(e.actualPaid) || 0;
      extraBudgetTotal += budget;
      extraPaidTotal += paid;
      extraEffectiveTotal += paid > 0 ? paid : budget;
    }
  }

  return {
    depositTotalWan,
    remainingTotalWan: Math.max(0, Math.round((totalPkg - depositTotalWan) * 100) / 100),
    bareUnitPriceYuan: area > 0 ? Math.round((bareWan * 10000) / area) : 0,
    innerUnitPriceYuan: innerArea > 0 ? Math.round((bareWan * 10000) / innerArea) : 0,
    efficiencyPct: area > 0 && innerArea > 0 ? Math.round((innerArea / area) * 1000) / 10 : null,
    tasks: {
      total: tasks.length,
      done: taskDone,
      highOpen,
      byPhase
    },
    expenses: {
      softPackContractTotal: Math.round(softPackContractTotal),
      softPackMarketTotal: Math.round(softPackMarketTotal),
      softPackGap: Math.round(softPackContractTotal - softPackMarketTotal),
      extraBudgetTotal: Math.round(extraBudgetTotal),
      extraPaidTotal: Math.round(extraPaidTotal),
      extraEffectiveTotal: Math.round(extraEffectiveTotal),
      allInEstimatedWan: Math.round((totalPkg + extraEffectiveTotal / 10000) * 100) / 100
    }
  };
}

function getHomeState() {
  const profileRow = db.prepare('SELECT * FROM home_profile WHERE id = 1').get();
  const profile = rowToHomeProfile(profileRow);
  const tasks = db.prepare('SELECT * FROM home_tasks ORDER BY phase ASC, sort_order ASC, id ASC').all().map(rowToHomeTask);
  const expenses = db.prepare('SELECT * FROM home_expenses ORDER BY id ASC').all().map(rowToHomeExpense);
  const summary = buildHomeSummary(profile, tasks, expenses);
  return {
    profile,
    tasks,
    expenses,
    summary,
    meta: {
      stages: HOME_STAGES,
      phases: TASK_PHASES,
      buckets: EXPENSE_BUCKETS
    }
  };
}

// GET /api/home - 获取新家档案、任务清单、软装及预算明细
router.get('/', (req, res) => {
  res.json(getHomeState());
});

// PUT /api/home/profile - 更新新家主档案（支持局部更新）
router.put('/profile', (req, res) => {
  const existing = rowToHomeProfile(db.prepare('SELECT * FROM home_profile WHERE id = 1').get());
  if (!existing) {
    return res.status(404).json({ error: '新家主档案未初始化' });
  }

  const b = req.body || {};
  const bare = b.barePriceWan !== undefined ? toNonNegNumber(b.barePriceWan, existing.barePriceWan) : existing.barePriceWan;
  const park = b.parkingPriceWan !== undefined ? toNonNegNumber(b.parkingPriceWan, existing.parkingPriceWan) : existing.parkingPriceWan;
  const soft = b.softPackPriceWan !== undefined ? toNonNegNumber(b.softPackPriceWan, existing.softPackPriceWan) : existing.softPackPriceWan;

  // 若只修改了分项价格且未单独指定总包价，则自动重算总包价以保持账目一致
  const pricePartTouched = b.barePriceWan !== undefined || b.parkingPriceWan !== undefined || b.softPackPriceWan !== undefined;
  const totalPkg = b.totalPackageWan !== undefined
    ? toNonNegNumber(b.totalPackageWan, existing.totalPackageWan)
    : (pricePartTouched ? Math.round((bare + park + soft) * 100) / 100 : existing.totalPackageWan);

  const nextLoanConfig = b.loanConfig !== undefined
    ? sanitizeLoanConfig(b.loanConfig, existing.loanConfig)
    : sanitizeLoanConfig({ downPaymentWan: b.downPaymentWan }, existing.loanConfig);

  const nextDownPaymentWan = b.downPaymentWan !== undefined
    ? toNonNegNumber(b.downPaymentWan, existing.downPaymentWan)
    : nextLoanConfig.downPaymentWan;

  const next = {
    propertyId: b.propertyId !== undefined ? (b.propertyId === null ? null : parseInt(b.propertyId, 10) || null) : existing.propertyId,
    communityName: b.communityName !== undefined ? (String(b.communityName).trim() || existing.communityName) : existing.communityName,
    unitCode: b.unitCode !== undefined ? String(b.unitCode).trim() : existing.unitCode,
    floorLabel: b.floorLabel !== undefined ? String(b.floorLabel).trim() : existing.floorLabel,
    area: b.area !== undefined ? toNonNegNumber(b.area, existing.area) : existing.area,
    innerArea: b.innerArea !== undefined ? toNonNegNumber(b.innerArea, existing.innerArea) : existing.innerArea,
    layout: b.layout !== undefined ? String(b.layout).trim() : existing.layout,
    deliveryStatus: b.deliveryStatus !== undefined ? String(b.deliveryStatus).trim() : existing.deliveryStatus,
    stage: b.stage !== undefined && HOME_STAGES.includes(String(b.stage)) ? String(b.stage) : existing.stage,
    totalPackageWan: totalPkg,
    barePriceWan: bare,
    parkingPriceWan: park,
    softPackPriceWan: soft,
    houseDepositWan: b.houseDepositWan !== undefined ? toNonNegNumber(b.houseDepositWan, existing.houseDepositWan) : existing.houseDepositWan,
    parkingDepositWan: b.parkingDepositWan !== undefined ? toNonNegNumber(b.parkingDepositWan, existing.parkingDepositWan) : existing.parkingDepositWan,
    downPaymentWan: nextDownPaymentWan,
    parkingCode: b.parkingCode !== undefined ? String(b.parkingCode).trim() : existing.parkingCode,
    parkingType: b.parkingType !== undefined ? String(b.parkingType).trim() : existing.parkingType,
    parkingLocationNote: b.parkingLocationNote !== undefined ? String(b.parkingLocationNote).trim() : existing.parkingLocationNote,
    evChargerOk: b.evChargerOk !== undefined ? String(b.evChargerOk).trim() : existing.evChargerOk,
    parkingFeeNote: b.parkingFeeNote !== undefined ? String(b.parkingFeeNote).trim() : existing.parkingFeeNote,
    targetMoveIn: b.targetMoveIn !== undefined ? String(b.targetMoveIn).trim() : existing.targetMoveIn,
    notes: b.notes !== undefined ? String(b.notes) : existing.notes,
    loanConfig: nextLoanConfig
  };

  db.prepare(`
    UPDATE home_profile SET
      property_id = ?, community_name = ?, unit_code = ?, floor_label = ?,
      area = ?, inner_area = ?, layout = ?, delivery_status = ?, stage = ?,
      total_package_wan = ?, bare_price_wan = ?, parking_price_wan = ?, soft_pack_price_wan = ?,
      house_deposit_wan = ?, parking_deposit_wan = ?, down_payment_wan = ?,
      parking_code = ?, parking_type = ?, parking_location_note = ?,
      ev_charger_ok = ?, parking_fee_note = ?, target_move_in = ?, notes = ?,
      loan_config_json = ?,
      updated_at = datetime('now','localtime')
    WHERE id = 1
  `).run(
    next.propertyId, next.communityName, next.unitCode, next.floorLabel,
    next.area, next.innerArea, next.layout, next.deliveryStatus, next.stage,
    next.totalPackageWan, next.barePriceWan, next.parkingPriceWan, next.softPackPriceWan,
    next.houseDepositWan, next.parkingDepositWan, next.downPaymentWan,
    next.parkingCode, next.parkingType, next.parkingLocationNote,
    next.evChargerOk, next.parkingFeeNote, next.targetMoveIn, next.notes,
    JSON.stringify(next.loanConfig)
  );

  res.json(getHomeState());
});

// POST /api/home/tasks - 新增清单项
router.post('/tasks', (req, res) => {
  const b = req.body || {};
  const title = String(b.title || '').trim();
  if (!title) return res.status(400).json({ error: '清单事项名称不能为空' });

  const phase = VALID_PHASES.has(b.phase) ? b.phase : '1_contract';
  const priority = VALID_PRIORITIES.has(b.priority) ? b.priority : 'normal';
  const category = String(b.category || '自定义').trim().slice(0, 40);
  const notes = String(b.notes || '').trim();
  const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM home_tasks').get().m;

  const info = db.prepare(`
    INSERT INTO home_tasks (phase, category, title, priority, done, notes, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(phase, category, title, priority, b.done ? 1 : 0, notes, maxOrder + 1);

  const created = rowToHomeTask(db.prepare('SELECT * FROM home_tasks WHERE id = ?').get(info.lastInsertRowid));
  res.status(201).json({ task: created, state: getHomeState() });
});

// PUT /api/home/tasks/:id - 更新清单项
router.put('/tasks/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = db.prepare('SELECT * FROM home_tasks WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '清单项不存在' });

  const existing = rowToHomeTask(row);
  const b = req.body || {};
  const nextTitle = b.title !== undefined ? String(b.title).trim() : existing.title;
  if (!nextTitle) return res.status(400).json({ error: '清单事项名称不能为空' });

  const phase = b.phase !== undefined && VALID_PHASES.has(b.phase) ? b.phase : existing.phase;
  const priority = b.priority !== undefined && VALID_PRIORITIES.has(b.priority) ? b.priority : existing.priority;
  const category = b.category !== undefined ? String(b.category).trim().slice(0, 40) : existing.category;
  const done = b.done !== undefined ? (b.done ? 1 : 0) : (existing.done ? 1 : 0);
  const notes = b.notes !== undefined ? String(b.notes) : existing.notes;
  const sortOrder = b.sortOrder !== undefined && Number.isFinite(Number(b.sortOrder)) ? Number(b.sortOrder) : existing.sortOrder;

  db.prepare(`
    UPDATE home_tasks SET
      phase = ?, category = ?, title = ?, priority = ?, done = ?, notes = ?, sort_order = ?,
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(phase, category, nextTitle, priority, done, notes, sortOrder, id);

  const updated = rowToHomeTask(db.prepare('SELECT * FROM home_tasks WHERE id = ?').get(id));
  res.json({ task: updated, state: getHomeState() });
});

// DELETE /api/home/tasks/:id - 删除清单项
router.delete('/tasks/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const info = db.prepare('DELETE FROM home_tasks WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: '清单项不存在' });
  res.json({ success: true, state: getHomeState() });
});

// POST /api/home/expenses - 新增软装/税费/微改支出项
router.post('/expenses', (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  if (!name) return res.status(400).json({ error: '项目名称不能为空' });

  const bucket = VALID_BUCKETS.has(b.bucket) ? b.bucket : 'renovation';
  const spec = String(b.spec || '').trim();
  const contractAmount = toNonNegNumber(b.contractAmount, 0);
  const marketValue = b.marketValue !== undefined ? toNonNegNumber(b.marketValue, contractAmount) : contractAmount;
  const actualPaid = toNonNegNumber(b.actualPaid, 0);
  const status = VALID_EXPENSE_STATUS.has(b.status) ? b.status : 'planned';
  const notes = String(b.notes || '').trim();

  const info = db.prepare(`
    INSERT INTO home_expenses (bucket, name, spec, contract_amount, market_value, actual_paid, status, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(bucket, name, spec, contractAmount, marketValue, actualPaid, status, notes);

  const created = rowToHomeExpense(db.prepare('SELECT * FROM home_expenses WHERE id = ?').get(info.lastInsertRowid));
  res.status(201).json({ expense: created, state: getHomeState() });
});

// PUT /api/home/expenses/:id - 更新支出项
router.put('/expenses/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const row = db.prepare('SELECT * FROM home_expenses WHERE id = ?').get(id);
  if (!row) return res.status(404).json({ error: '支出项目不存在' });

  const existing = rowToHomeExpense(row);
  const b = req.body || {};
  const name = b.name !== undefined ? String(b.name).trim() : existing.name;
  if (!name) return res.status(400).json({ error: '项目名称不能为空' });

  const bucket = b.bucket !== undefined && VALID_BUCKETS.has(b.bucket) ? b.bucket : existing.bucket;
  const spec = b.spec !== undefined ? String(b.spec).trim() : existing.spec;
  const contractAmount = b.contractAmount !== undefined ? toNonNegNumber(b.contractAmount, existing.contractAmount) : existing.contractAmount;
  const marketValue = b.marketValue !== undefined ? toNonNegNumber(b.marketValue, existing.marketValue) : existing.marketValue;
  const actualPaid = b.actualPaid !== undefined ? toNonNegNumber(b.actualPaid, existing.actualPaid) : existing.actualPaid;
  const status = b.status !== undefined && VALID_EXPENSE_STATUS.has(b.status) ? b.status : existing.status;
  const notes = b.notes !== undefined ? String(b.notes) : existing.notes;

  db.prepare(`
    UPDATE home_expenses SET
      bucket = ?, name = ?, spec = ?, contract_amount = ?, market_value = ?, actual_paid = ?, status = ?, notes = ?,
      updated_at = datetime('now','localtime')
    WHERE id = ?
  `).run(bucket, name, spec, contractAmount, marketValue, actualPaid, status, notes, id);

  const updated = rowToHomeExpense(db.prepare('SELECT * FROM home_expenses WHERE id = ?').get(id));
  res.json({ expense: updated, state: getHomeState() });
});

// DELETE /api/home/expenses/:id - 删除支出项
router.delete('/expenses/:id', (req, res) => {
  const id = parseInt(req.params.id, 10);
  const info = db.prepare('DELETE FROM home_expenses WHERE id = ?').run(id);
  if (info.changes === 0) return res.status(404).json({ error: '支出项目不存在' });
  res.json({ success: true, state: getHomeState() });
});

module.exports = { homeRouter: router, getHomeState, buildHomeSummary };

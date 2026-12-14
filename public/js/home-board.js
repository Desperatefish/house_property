/**
 * @file 嘉宏峰 202 极简新家与 215W 组合贷决策工作台前端模块
 */
(function (root) {
  let saveTimer = null;
  let saveStatus = 'saved'; // 'saved' | 'saving' | 'dirty' | 'error'
  let inputsRendered = false;

  const DEFAULT_LOAN_CONFIG = {
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    dualGjj1: 1000,
    dualGjj2: 1000,
    base1: 5000,
    base2: 5000,
    gjjRatio1: 10,
    gjjRatio2: 10,
    afterTax1: 10000,
    afterTax2: 8000,
    otherDebtMonthly: 0,
    livingCostMonthly: 5000,
    prepaySharePct: 50,
    prepayFreq: 'yearly',
    annualBonusPrepayWan: 0,
    gjjRate: 2.6,
    bizRate: 3.05,
    cashYieldPct: 2.0
  };

  function getCtx() {
    return root.__HOME_CTX__;
  }

  function escapeText(str) {
    return root.HouseMapEngine.escapeHtml(str);
  }

  function fmtYuan(val) {
    const n = Math.round(Number(val) || 0);
    return n.toLocaleString('zh-CN');
  }

  function fmtWan(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0';
    return (Math.round(n * 100) / 100).toString();
  }

  function getLinkedProperty(state) {
    const { homeData, properties } = state;
    const pid = homeData?.profile?.propertyId;
    if (pid) {
      const hit = properties.find((p) => p.id === pid);
      if (hit) return hit;
    }
    return properties.find((p) => (p.name || '').includes('嘉宏峰')) || null;
  }

  function getLoanConfig() {
    const ctx = getCtx();
    const profile = ctx?.getState()?.homeData?.profile;
    const saved = profile?.loanConfig || {};
    return {
      ...DEFAULT_LOAN_CONFIG,
      ...saved,
      fixedPriceWan: Number(profile?.barePriceWan) > 0 ? Number(profile.barePriceWan) : (Number(saved.fixedPriceWan) || 215)
    };
  }

  function updateSaveStatusUi() {
    const el = document.getElementById('advisorSaveBadge');
    if (!el) return;
    if (saveStatus === 'saving') {
      el.className = 'pill amber';
      el.textContent = '⏳ 正在保存至本地库…';
    } else if (saveStatus === 'dirty') {
      el.className = 'pill';
      el.textContent = '✍️ 输入中（自动保存）';
    } else if (saveStatus === 'error') {
      el.className = 'pill brick';
      el.textContent = '⚠️ 保存失败，点击重试';
    } else {
      el.className = 'pill sage';
      el.textContent = '💾 已同步保存';
    }
  }

  function renderHomeOverview() {
    const ctx = getCtx();
    const state = ctx.getState();
    const { homeData, anchors } = state;
    const heroWrap = document.getElementById('homeHeroContainer');
    const advisorWrap = document.getElementById('homeLoanAdvisorContainer');
    if (!heroWrap) return;

    if (!homeData || !homeData.profile) {
      heroWrap.innerHTML = '<div class="empty-state">正在加载嘉宏峰 202 新家档案…</div>';
      if (advisorWrap) advisorWrap.innerHTML = '';
      return;
    }

    const p = homeData.profile;
    const s = homeData.summary || {};
    const cfg = getLoanConfig();
    const loanTotalWan = Math.max(0, Math.round((cfg.fixedPriceWan - cfg.downPaymentWan) * 100) / 100);
    const stages = homeData.meta?.stages || [];
    const linkedProp = getLinkedProperty(state);
    const locatedAnchors = anchors.filter((a) => Number.isFinite(a.lng) && Number.isFinite(a.lat));
    const currentStageIdx = stages.indexOf(p.stage);
    const photos = linkedProp?.photos || [];

    const commuteHtml = linkedProp && locatedAnchors.length
      ? locatedAnchors.map((a) => {
          const m = ctx.getDistanceToAnchor(linkedProp, a);
          return `<span class="commute-chip">${escapeText(a.icon || '📍')} ${escapeText(a.name)} <strong>${escapeText(ctx.formatDistanceBrief(m))}</strong></span>`;
        }).join('')
      : '';

    heroWrap.innerHTML = `
      <div class="home-hero-card">
        <div class="home-hero-head">
          <div>
            <div class="home-hero-kicker">🏠 已购新家 · 215W 组合贷决策中心</div>
            <h2 class="home-hero-title">${escapeText(p.communityName)} · ${escapeText(p.unitCode)}</h2>
            <div class="card-badges" style="margin-top:8px;">
              <span class="pill sage">${escapeText(p.deliveryStatus || '一手精装现房')}</span>
              <span class="pill">${escapeText(p.floorLabel || '2层')} · ${escapeText(p.layout)} · ${p.area}㎡</span>
              ${linkedProp?.plate ? `<span class="pill slate">${escapeText(linkedProp.district ? `${linkedProp.district} · ` : '')}${escapeText(linkedProp.plate)}板块</span>` : ''}
              <span class="pill amber">当前状态：${escapeText(p.stage)}</span>
            </div>
          </div>
          <div class="home-hero-actions">
            ${linkedProp ? `<button type="button" class="btn btn-sm" onclick="HomeBoard.focusHomeOnMap()">🗺️ 地图通勤</button>` : ''}
            ${linkedProp ? `<button type="button" class="btn btn-sm" onclick="${photos.length ? `openPhotoLightbox(${linkedProp.id}, 0)` : `triggerPhotoUpload(${linkedProp.id})`}">📷 实拍 (${photos.length})</button>` : ''}
            <button type="button" class="btn btn-sm" onclick="HomeBoard.openProfileModal()">✏️ 编辑档案</button>
          </div>
        </div>

        <div class="stage-stepper" title="点击切换当前办理进度">
          ${stages.map((st, idx) => {
            const cls = idx < currentStageIdx ? 'done' : (idx === currentStageIdx ? 'current' : '');
            return `<button type="button" class="stage-step ${cls}" onclick="HomeBoard.updateStage('${escapeText(st)}')">
              <span class="stage-dot">${idx < currentStageIdx ? '✓' : idx + 1}</span>
              <span>${escapeText(st)}</span>
            </button>`;
          }).join('')}
        </div>

        <div class="home-kpi-grid home-kpi-grid-3">
          <div class="home-kpi-card accent">
            <div class="metric-label">固定房屋总价（纯住宅按揭口径）</div>
            <div class="home-kpi-val" style="color:var(--terracotta);">${fmtWan(cfg.fixedPriceWan)}<span>万</span></div>
            <div class="metric-sub">${s.bareUnitPriceYuan ? `建面均价 ${fmtYuan(s.bareUnitPriceYuan)} 元/㎡` : ''} · 面积 ${p.area}㎡</div>
          </div>
          <div class="home-kpi-card">
            <div class="metric-label">当前试算首付 / 贷款总额</div>
            <div class="home-kpi-val" id="heroLoanSplitVal">${fmtWan(cfg.downPaymentWan)}<span>万首付</span></div>
            <div class="metric-sub" id="heroLoanSplitSub">待贷款 ${fmtWan(loanTotalWan)} 万（首付占比 ${cfg.fixedPriceWan > 0 ? ((cfg.downPaymentWan / cfg.fixedPriceWan) * 100).toFixed(1) : 0}%）</div>
          </div>
          <div class="home-kpi-card">
            <div class="metric-label">房款定金 / 套内估测</div>
            <div class="home-kpi-val" style="color:var(--sage);">${fmtWan(p.houseDepositWan)}<span>万已定</span></div>
            <div class="metric-sub">套内约 ${p.innerArea || '—'}㎡${s.efficiencyPct ? `（得房率 ${s.efficiencyPct}%）` : ''}</div>
          </div>
        </div>

        ${(linkedProp?.metro || commuteHtml) ? `
          <div class="home-commute-box">
            ${linkedProp?.metro ? `<div style="font-size:12px;color:var(--text-secondary);">🚇 ${escapeText(linkedProp.metro)}</div>` : ''}
            ${commuteHtml ? `<div class="card-commute">${commuteHtml}</div>` : ''}
          </div>
        ` : ''}

        ${photos.length ? `
          <div class="card-photos-bar" style="padding-top:10px;">
            <div class="card-photos-head">
              <span>📷 实拍照片（${photos.length} 张）</span>
              <button type="button" class="btn btn-xs" onclick="triggerPhotoUpload(${linkedProp.id})">＋ 传图</button>
            </div>
            <div class="photo-strip">
              ${photos.map((ph, pi) => `
                <div class="photo-thumb" onclick="openPhotoLightbox(${linkedProp.id}, ${pi})" title="${escapeText(ph.caption || ph.originName || '点击查看大图')}">
                  <img src="${escapeText(ph.thumbnailUrl || ph.url)}" loading="lazy" alt="${escapeText(ph.caption || '新家实拍')}">
                  ${ph.caption ? `<div class="photo-thumb-cap">${escapeText(ph.caption)}</div>` : ''}
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="home-note-line">
          <div style="flex:1;min-width:0;">
            <strong style="font-size:12px;color:var(--text-primary);">📝 备忘：</strong>
            <span style="font-size:12px;color:var(--text-secondary);">${escapeText(p.notes || '点击编辑档案补充备注')}</span>
          </div>
          ${p.targetMoveIn ? `<span class="pill sage">🎯 目标入住：${escapeText(p.targetMoveIn)}</span>` : ''}
        </div>
      </div>
    `;

    renderLoanAdvisorShell();
  }

  function renderLoanAdvisorShell() {
    const wrap = document.getElementById('homeLoanAdvisorContainer');
    if (!wrap) return;

    const cfg = getLoanConfig();
    if (inputsRendered && document.getElementById('advDownPayment')) {
      renderAdvisorOutput();
      return;
    }

    const downPresets = [33, 40, 50, 60, 70];

    wrap.innerHTML = `
      <div class="advisor-layout">
        <div class="home-section-card advisor-panel">
          <div class="home-section-head" style="margin-bottom:10px;">
            <div>
              <div style="font-size:16px;font-weight:700;">🎛️ 贷款与收入参数设置（仅算 215W 房子，不含车位软装）</div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">修改任意数字右侧立即重算哪个方案最划算，并自动保存到数据库。</div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <span id="advisorSaveBadge" class="pill sage" style="cursor:pointer;" onclick="HomeBoard.flushSaveLoanConfig()">💾 已同步保存</span>
              <button type="button" class="btn btn-xs" onclick="HomeBoard.resetLoanDefaults()">↺ 还原示例值</button>
            </div>
          </div>

          <div class="advisor-fixed-bar">
            <span>🔒 固定房子总价：<strong>${fmtWan(cfg.fixedPriceWan)} 万</strong>（不变）</span>
            <span id="advLoanSummaryInline">当前首付 ${fmtWan(cfg.downPaymentWan)}W → 组合贷款 ${fmtWan(cfg.fixedPriceWan - cfg.downPaymentWan)}W</span>
          </div>

          <div class="advisor-block-title">1. 首付金额与公积金上限模式</div>
          <div class="form-grid-2">
            <div class="form-group">
              <label>住宅首付金额（万元）</label>
              <input type="number" id="advDownPayment" value="${cfg.downPaymentWan}" min="0" max="${cfg.fixedPriceWan}" step="1" oninput="HomeBoard.onAdvisorInput()">
              <div class="quick-down-row">
                ${downPresets.map((d) => `<button type="button" class="btn btn-xs" onclick="HomeBoard.setQuickDown(${d})">${d}W</button>`).join('')}
              </div>
            </div>
            <div class="form-group">
              <label>公积金政策封顶线</label>
              <select id="advCapMode" onchange="HomeBoard.onAdvisorInput()">
                <option value="family:none" ${cfg.gjjCapMode === 'family:none' ? 'selected' : ''}>婚后夫妻基础上限（100万）</option>
                <option value="family:float20" ${cfg.gjjCapMode === 'family:float20' ? 'selected' : ''}>夫妻+绿建/多子女上浮20%（120万）</option>
                <option value="family:stacked40" ${cfg.gjjCapMode === 'family:stacked40' ? 'selected' : ''}>夫妻+叠加上浮40%（144万）</option>
                <option value="family:talentTicket" ${cfg.gjjCapMode === 'family:talentTicket' ? 'selected' : ''}>夫妻+青年人才房票新房翻倍（200万）</option>
                <option value="single:none" ${cfg.gjjCapMode === 'single:none' ? 'selected' : ''}>单人基础上限（80万）</option>
              </select>
            </div>
          </div>

          <div class="advisor-block-title">2. 双方公积金双边月缴存、比例反推基数与税后月工资</div>
          <div class="advisor-person-grid">
            <div class="advisor-person-box">
              <div class="advisor-person-head">👨 本人（男方）</div>
              <div class="form-grid-2">
                <div class="form-group">
                  <label>双边月缴存额（元）</label>
                  <input type="number" id="advDualGjj1" value="${cfg.dualGjj1}" min="0" step="50" oninput="HomeBoard.onGjjPartChange(1, 'dual')">
                </div>
                <div class="form-group">
                  <label>单边比例（%）</label>
                  <input type="number" id="advRatio1" value="${cfg.gjjRatio1}" min="1" max="24" step="1" oninput="HomeBoard.onGjjPartChange(1, 'ratio')">
                </div>
              </div>
              <div class="form-grid-2">
                <div class="form-group">
                  <label>月缴存基数（自动反推/可改）</label>
                  <input type="number" id="advBase1" value="${cfg.base1}" min="0" step="100" oninput="HomeBoard.onGjjPartChange(1, 'base')">
                </div>
                <div class="form-group">
                  <label>税后月工资（元）</label>
                  <input type="number" id="advAfterTax1" value="${cfg.afterTax1}" min="0" step="500" oninput="HomeBoard.onAdvisorInput()">
                </div>
              </div>
            </div>

            <div class="advisor-person-box" id="advSpouseBox">
              <div class="advisor-person-head">👩 配偶（女方）</div>
              <div class="form-grid-2">
                <div class="form-group">
                  <label>双边月缴存额（元）</label>
                  <input type="number" id="advDualGjj2" value="${cfg.dualGjj2}" min="0" step="50" oninput="HomeBoard.onGjjPartChange(2, 'dual')">
                </div>
                <div class="form-group">
                  <label>单边比例（%）</label>
                  <input type="number" id="advRatio2" value="${cfg.gjjRatio2}" min="1" max="24" step="1" oninput="HomeBoard.onGjjPartChange(2, 'ratio')">
                </div>
              </div>
              <div class="form-grid-2">
                <div class="form-group">
                  <label>月缴存基数（自动反推/可改）</label>
                  <input type="number" id="advBase2" value="${cfg.base2}" min="0" step="100" oninput="HomeBoard.onGjjPartChange(2, 'base')">
                </div>
                <div class="form-group">
                  <label>税后月工资（元）</label>
                  <input type="number" id="advAfterTax2" value="${cfg.afterTax2}" min="0" step="500" oninput="HomeBoard.onAdvisorInput()">
                </div>
              </div>
            </div>
          </div>
          <div class="advisor-income-strip" id="advIncomeStrip"></div>

          <div class="advisor-block-title">3. 公平现金流留存、提前还款意愿与利率假设</div>
          <div class="form-grid-2">
            <div class="form-group">
              <label>每月基本生活开销预留（元/月）</label>
              <input type="number" id="advLivingCost" value="${cfg.livingCostMonthly}" min="0" step="500" oninput="HomeBoard.onAdvisorInput()">
            </div>
            <div class="form-group">
              <label>剩余现金流提前还商贷比例（%）</label>
              <input type="number" id="advPrepayShare" value="${cfg.prepaySharePct}" min="0" max="100" step="10" oninput="HomeBoard.onAdvisorInput()">
              <div class="quick-down-row">
                <button type="button" class="btn btn-xs" onclick="HomeBoard.setQuickPrepayShare(0)">0% 不还</button>
                <button type="button" class="btn btn-xs" onclick="HomeBoard.setQuickPrepayShare(50)">50% 折中</button>
                <button type="button" class="btn btn-xs" onclick="HomeBoard.setQuickPrepayShare(100)">100% 全还</button>
              </div>
            </div>
          </div>
          <div class="form-group" style="margin-bottom:10px;">
            <label>提前还商贷频率（开关切换对比）</label>
            <input type="hidden" id="advPrepayFreq" value="${cfg.prepayFreq || 'yearly'}">
            <div class="quick-down-row" id="advPrepayFreqPills">
              <button type="button" class="btn btn-xs ${cfg.prepayFreq === 'yearly' ? 'active-pill' : ''}" data-freq="yearly" onclick="HomeBoard.setPrepayFreq('yearly')">每年还1次</button>
              <button type="button" class="btn btn-xs ${cfg.prepayFreq === 'half' ? 'active-pill' : ''}" data-freq="half" onclick="HomeBoard.setPrepayFreq('half')">每半年还1次</button>
              <button type="button" class="btn btn-xs ${cfg.prepayFreq === 'every10k' ? 'active-pill' : ''}" data-freq="every10k" onclick="HomeBoard.setPrepayFreq('every10k')">凑满1万就还</button>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label>已有其它月负债（如车贷，元）</label>
              <input type="number" id="advOtherDebt" value="${cfg.otherDebtMonthly}" min="0" step="200" oninput="HomeBoard.onAdvisorInput()">
            </div>
            <div class="form-group">
              <label>年底额外奖金提前还（万/年，可选）</label>
              <input type="number" id="advAnnualBonus" value="${cfg.annualBonusPrepayWan}" min="0" step="1" oninput="HomeBoard.onAdvisorInput()">
            </div>
          </div>
          <div class="form-grid-3">
            <div class="form-group">
              <label>公积金利率（%）</label>
              <input type="number" id="advGjjRate" value="${cfg.gjjRate}" min="0" step="0.01" oninput="HomeBoard.onAdvisorInput()">
            </div>
            <div class="form-group">
              <label>商贷利率（%）</label>
              <input type="number" id="advBizRate" value="${cfg.bizRate}" min="0" step="0.01" oninput="HomeBoard.onAdvisorInput()">
            </div>
            <div class="form-group">
              <label>闲钱理财参考（%）</label>
              <input type="number" id="advCashYield" value="${cfg.cashYieldPct}" min="0" step="0.1" oninput="HomeBoard.onAdvisorInput()">
            </div>
          </div>
        </div>

        <div id="advisorOutputContainer"></div>
      </div>
    `;

    inputsRendered = true;
    renderAdvisorOutput();
  }

  function readAdvisorInputs() {
    const baseCfg = getLoanConfig();
    const numVal = (id, fb) => {
      const el = document.getElementById(id);
      if (!el) return fb;
      const n = Number(el.value);
      return Number.isFinite(n) && n >= 0 ? n : fb;
    };
    return {
      fixedPriceWan: baseCfg.fixedPriceWan || 215,
      downPaymentWan: Math.min(baseCfg.fixedPriceWan || 215, numVal('advDownPayment', baseCfg.downPaymentWan)),
      gjjCapMode: document.getElementById('advCapMode')?.value || baseCfg.gjjCapMode,
      dualGjj1: numVal('advDualGjj1', baseCfg.dualGjj1),
      dualGjj2: numVal('advDualGjj2', baseCfg.dualGjj2),
      base1: numVal('advBase1', baseCfg.base1),
      base2: numVal('advBase2', baseCfg.base2),
      gjjRatio1: Math.min(24, numVal('advRatio1', baseCfg.gjjRatio1)),
      gjjRatio2: Math.min(24, numVal('advRatio2', baseCfg.gjjRatio2)),
      afterTax1: numVal('advAfterTax1', baseCfg.afterTax1),
      afterTax2: numVal('advAfterTax2', baseCfg.afterTax2),
      otherDebtMonthly: numVal('advOtherDebt', baseCfg.otherDebtMonthly),
      livingCostMonthly: numVal('advLivingCost', baseCfg.livingCostMonthly),
      prepaySharePct: Math.min(100, numVal('advPrepayShare', baseCfg.prepaySharePct)),
      prepayFreq: document.getElementById('advPrepayFreq')?.value || baseCfg.prepayFreq || 'yearly',
      annualBonusPrepayWan: numVal('advAnnualBonus', baseCfg.annualBonusPrepayWan),
      gjjRate: numVal('advGjjRate', baseCfg.gjjRate) || 2.6,
      bizRate: numVal('advBizRate', baseCfg.bizRate) || 3.05,
      cashYieldPct: numVal('advCashYield', baseCfg.cashYieldPct)
    };
  }

  function syncInputElements(cfg) {
    const map = {
      advDownPayment: cfg.downPaymentWan,
      advCapMode: cfg.gjjCapMode,
      advDualGjj1: cfg.dualGjj1,
      advDualGjj2: cfg.dualGjj2,
      advBase1: cfg.base1,
      advBase2: cfg.base2,
      advRatio1: cfg.gjjRatio1,
      advRatio2: cfg.gjjRatio2,
      advAfterTax1: cfg.afterTax1,
      advAfterTax2: cfg.afterTax2,
      advOtherDebt: cfg.otherDebtMonthly,
      advLivingCost: cfg.livingCostMonthly,
      advPrepayShare: cfg.prepaySharePct,
      advPrepayFreq: cfg.prepayFreq || 'yearly',
      advAnnualBonus: cfg.annualBonusPrepayWan,
      advGjjRate: cfg.gjjRate,
      advBizRate: cfg.bizRate,
      advCashYield: cfg.cashYieldPct
    };
    Object.entries(map).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el) el.value = String(val);
    });
    syncPrepayFreqPills(cfg.prepayFreq || 'yearly');
  }

  function syncPrepayFreqPills(freq) {
    document.querySelectorAll('#advPrepayFreqPills button[data-freq]').forEach((btn) => {
      btn.classList.toggle('active-pill', btn.dataset.freq === freq);
    });
  }

  function comfortBadge(plan) {
    if (plan.netSalaryRatio === null) return '<span class="pill">未填工资</span>';
    const pct = `${(plan.netSalaryRatio * 100).toFixed(1)}%`;
    if (plan.comfortLevel === 'relaxed') return `<span class="pill sage">很轻松 ${pct}</span>`;
    if (plan.comfortLevel === 'steady') return `<span class="pill slate">稳健 ${pct}</span>`;
    if (plan.comfortLevel === 'tight') return `<span class="pill amber">略紧 ${pct}</span>`;
    return `<span class="pill brick">承压 ${pct}</span>`;
  }

  function renderAdvisorOutput() {
    const outWrap = document.getElementById('advisorOutputContainer');
    if (!outWrap) return;

    const cfg = readAdvisorInputs();
    const isSingle = String(cfg.gjjCapMode).startsWith('single:');
    const spouseBox = document.getElementById('advSpouseBox');
    if (spouseBox) spouseBox.style.opacity = isSingle ? '0.45' : '1';

    const ev = root.NanjingPolicy.evaluateLoanPlans(cfg);
    const downSens = root.NanjingPolicy.evaluateDownPaymentSensitivity(cfg);

    // 同步顶部文字
    const loanSummaryEl = document.getElementById('advLoanSummaryInline');
    if (loanSummaryEl) {
      loanSummaryEl.innerHTML = `当前首付 <strong>${fmtWan(ev.downPaymentWan)}W</strong>（${ev.downRatioPct}%）→ 需贷款 <strong>${fmtWan(ev.totalLoanWan)}W</strong>${ev.downTooLow ? ` <span style="color:var(--brick);font-weight:700;">⚠️ 低于15%最低首付(${ev.minDownWan}W)</span>` : ''}`;
    }

    const heroSplitVal = document.getElementById('heroLoanSplitVal');
    const heroSplitSub = document.getElementById('heroLoanSplitSub');
    if (heroSplitVal) heroSplitVal.innerHTML = `${fmtWan(ev.downPaymentWan)}<span>万首付</span>`;
    if (heroSplitSub) heroSplitSub.textContent = `待贷款 ${fmtWan(ev.totalLoanWan)} 万（首付占比 ${ev.downRatioPct}%）`;

    const incomeStrip = document.getElementById('advIncomeStrip');
    if (incomeStrip) {
      incomeStrip.innerHTML = `
        <span>合计基数 <strong>${fmtYuan(ev.baseTotal)} 元</strong></span>
        <span>双边月缴公积金 <strong>${fmtYuan(ev.gjjMonthlyInflow)} 元/月</strong>（月冲须保留12倍余额约 ${fmtYuan(ev.gjjMonthlyInflow * 12)}元）</span>
        <span>两人税后月薪合计 <strong>${fmtYuan(ev.totalAfterTax)} 元/月</strong></span>
        <span>30年按0.45系数可批公积金 <strong>${ev.maxPossibleGjj30} 万</strong>（封顶 ${ev.policyCapWan}W）</span>
      `;
    }

    const w = ev.winner;
    const netPctText = w.netSalaryRatio !== null ? `${(w.netSalaryRatio * 100).toFixed(1)}%` : '—';
    const remainingText = w.monthlyRemaining !== null ? `${fmtYuan(w.monthlyRemaining)} 元` : '—';

    outWrap.innerHTML = `
      <div class="advisor-results-stack">
        <div class="advisor-winner-card">
          <div class="advisor-winner-head">
            <div>
              <div class="home-hero-kicker" style="color:var(--sage);">🏆 综合最划算方案结论</div>
              <h3 class="advisor-winner-title">${escapeText(w.title)} · 公积金 ${w.gjjLoanWan}W + 商贷 ${w.bizLoanWan}W</h3>
            </div>
            <span class="pill sage" style="font-size:12px;">${w.bankFlowTight ? '⚠️ 需复核银行流水' : '✅ 现金流与流水匹配'}</span>
          </div>

          <div class="advisor-winner-kpis">
            <div class="advisor-mini-kpi">
              <div class="metric-label">每月总月供（公+商）</div>
              <div class="advisor-mini-val">${w.hasDecreasingPayment ? '首月 ' : ''}${fmtYuan(w.firstMonthly)}<span>元</span></div>
              <div class="metric-sub">公 ${fmtYuan(w.gjjMonthly)} + 商 ${fmtYuan(w.bizMonthly)}</div>
            </div>
            <div class="advisor-mini-kpi highlight">
              <div class="metric-label">扣完公积金 · 工资卡净扣</div>
              <div class="advisor-mini-val" style="color:var(--sage);">${fmtYuan(w.netCashMonthly)}<span>元/月</span></div>
              <div class="metric-sub">${w.gjjSurplusMonthly > 0 ? `双边公积金全覆盖，还余 ${fmtYuan(w.gjjSurplusMonthly)} 元/月` : `已扣除双边公积金 ${fmtYuan(ev.gjjMonthlyInflow)} 元`}</div>
            </div>
            <div class="advisor-mini-kpi">
              <div class="metric-label">占税后工资 / 月净结余</div>
              <div class="advisor-mini-val">${netPctText}</div>
              <div class="metric-sub">扣月供与负债后月剩 ${remainingText}</div>
            </div>
            <div class="advisor-mini-kpi">
              <div class="metric-label">银行 2 倍月流水参考线</div>
              <div class="advisor-mini-val">${fmtYuan(w.requiredIncome2x)}<span>元</span></div>
              <div class="metric-sub">${ev.estPreTaxIncome > 0 ? `估算税前 ≈ ${fmtYuan(ev.estPreTaxIncome)} 元` : '填写工资后可比对'}</div>
            </div>
          </div>

          <ul class="advisor-reasons">
            ${ev.reasons.map((r) => `<li>${escapeText(r)}</li>`).join('')}
          </ul>
          <div class="advisor-footnote">注：双边每月实缴公积金优先用于冲抵公积金月供；超出部分按南京政策可签约逐月冲商贷或按年提取还商贷。</div>
        </div>

        <div class="home-section-card">
          <div class="home-section-head" style="margin-bottom:10px;">
            <div>
              <div style="font-size:15px;font-weight:700;">📊 多方案公平同台 PK（留存 ${fmtYuan(ev.livingCostMonthly)}元/月 · ${ev.prepaySharePct}% 结余提前还商贷 · ${escapeText(ev.prepayFreqLabel)}）</div>
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">固定 215W 房款 · 贷款 ${fmtWan(ev.totalLoanWan)}W。7 档方案一视同仁按「${escapeText(ev.prepayFreqLabel)}」节奏优先降商贷本金，直观对比压力与最终利息。</div>
            </div>
          </div>
          <div class="advisor-table-wrap">
            <table class="advisor-table">
              <thead>
                <tr>
                  <th>贷款方案</th>
                  <th>实批组合（公+商）</th>
                  <th>硬性月供 / 工资卡净扣</th>
                  <th>扣生活留存后剩余活钱</th>
                  <th>每年多攒提前还（首年）</th>
                  <th>同口径真实总利息（清贷年数）</th>
                  <th>流水线(2倍)</th>
                  <th>综合评价</th>
                </tr>
              </thead>
              <tbody>
                ${ev.plans.map((pl) => {
                  const isWin = pl.id === ev.recommendedId;
                  const diffLabel = pl.id === '30y_eq'
                    ? '基准'
                    : (pl.interestSavedVs30Wan > 0.05
                      ? `<span style="color:var(--sage);font-weight:600;">比30年省 ${pl.interestSavedVs30Wan}W</span>`
                      : (pl.interestSavedVs30Wan < -0.05
                        ? `<span style="color:var(--text-muted);">多 ${Math.abs(pl.interestSavedVs30Wan)}W</span>`
                        : '基本持平'));
                  const surplusCell = pl.surplusAfterLiving === null
                    ? '—'
                    : (pl.surplusAfterLiving < 0
                      ? `<span style="color:var(--brick);font-weight:700;">缺口 ${fmtYuan(Math.abs(pl.surplusAfterLiving))}元</span>`
                      : `<span style="color:var(--sage);font-weight:700;">+${fmtYuan(pl.surplusAfterLiving)}元/月</span>`);
                  return `
                    <tr class="${isWin ? 'is-winner' : ''}">
                      <td>
                        <div style="font-weight:700;color:var(--text-primary);">${escapeText(pl.title)}</div>
                        <div style="font-size:11px;color:var(--text-muted);">${escapeText(pl.tagHint)}</div>
                      </td>
                      <td>
                        <div><strong>${pl.gjjLoanWan}W</strong>公 + ${pl.bizLoanWan}W商</div>
                        ${pl.gjjLostWan >= 1
                          ? `<div style="font-size:11px;color:var(--brick);">年限短导致少批 ${pl.gjjLostWan}W</div>`
                          : `<div style="font-size:11px;color:var(--text-muted);">基数可支持到 ${pl.abilityCapWan ?? ev.policyCapWan}W</div>`}
                      </td>
                      <td>
                        <div style="font-weight:600;">${pl.hasDecreasingPayment ? '首月 ' : ''}${fmtYuan(pl.firstMonthly)}元</div>
                        <div style="font-size:11px;color:var(--sage);font-weight:600;">工资卡净付 ${fmtYuan(pl.netCashMonthly)}元 ${comfortBadge(pl)}</div>
                        ${pl.monthlyDecrease > 0 ? `<div style="font-size:10.5px;color:var(--text-muted);">月递减 ${pl.monthlyDecrease}元</div>` : ''}
                      </td>
                      <td>
                        <div>${surplusCell}</div>
                        <div style="font-size:10.5px;color:var(--text-muted);">先保住 ${fmtYuan(ev.livingCostMonthly)}元生活费</div>
                      </td>
                      <td>
                        <div><strong>${(pl.year1ExtraPrepayYuan / 10000).toFixed(2)}W</strong>/年</div>
                        <div style="font-size:10.5px;color:var(--text-muted);">商贷约 ${pl.bizPayoffYears}年清</div>
                      </td>
                      <td>
                        <div><strong>${pl.totalInterestWan}万</strong> <span style="font-size:11px;">(${diffLabel})</span></div>
                        <div style="font-size:10.5px;color:var(--text-muted);">约${pl.actualYears}年全清 · 不提前还原 ${pl.noPrepayInterestWan}W</div>
                      </td>
                      <td>
                        <div>${fmtYuan(pl.requiredIncome2x)}元</div>
                        <div style="font-size:11px;color:${pl.bankFlowTight ? 'var(--brick)' : 'var(--sage)'};">${pl.bankFlowTight ? '⚠️ 偏紧' : '✓ 达标'}</div>
                      </td>
                      <td>
                        <span class="pill ${isWin ? 'sage' : (pl.cashflowDeficit || pl.gjjLostWan >= 1 || pl.bankFlowTight ? 'brick' : '')}">${escapeText(pl.badge || '备选')}</span>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="home-section-card">
          <div class="home-section-head" style="margin-bottom:8px;">
            <div>
              <div style="font-size:15px;font-weight:700;">💰 首付放多少更划算？（少放留现金 vs 多放降月供，按 30 年等额本息比）</div>
              <div style="font-size:12px;color:var(--text-secondary);margin-top:3px;">${escapeText(downSens.downAdvice)}</div>
            </div>
          </div>
          <div class="advisor-table-wrap">
            <table class="advisor-table compact">
              <thead>
                <tr>
                  <th>住宅首付方案</th>
                  <th>总贷款 / 公+商</th>
                  <th>总月供 / 月供差</th>
                  <th>工资卡净扣款</th>
                  <th>30年总利息（对比当前）</th>
                </tr>
              </thead>
              <tbody>
                ${downSens.rows.map((r) => {
                  const deltaM = r.deltaMonthly === 0 ? '当前' : (r.deltaMonthly > 0 ? `+${fmtYuan(r.deltaMonthly)}元/月` : `-${fmtYuan(Math.abs(r.deltaMonthly))}元/月`);
                  const deltaI = r.deltaInterestWan === 0 ? '当前基准' : (r.deltaInterestWan > 0 ? `多 ${r.deltaInterestWan}W` : `少 ${Math.abs(r.deltaInterestWan)}W`);
                  return `
                    <tr class="${r.isCurrent ? 'is-winner' : ''}">
                      <td><strong>${fmtWan(r.downWan)} 万</strong>${r.isCurrent ? ' <span class="pill sage">当前设定</span>' : ''}</td>
                      <td>${fmtWan(r.totalLoanWan)}W（${r.gjjLoanWan}W公 + ${r.bizLoanWan}W商）</td>
                      <td><strong>${fmtYuan(r.monthly30)}元</strong> <span style="font-size:11px;color:var(--text-muted);">(${deltaM})</span></td>
                      <td style="color:var(--sage);font-weight:600;">${fmtYuan(r.netCashMonthly30)}元/月</td>
                      <td><strong>${r.totalInterest30Wan}万</strong> <span style="font-size:11px;color:${r.deltaInterestWan < 0 ? 'var(--sage)' : 'var(--text-muted)'};">(${deltaI})</span></td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;
  }

  function scheduleSaveLoanConfig(nextLoanConfig) {
    saveStatus = 'dirty';
    updateSaveStatusUi();
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persistLoanConfig(nextLoanConfig);
    }, 550);
  }

  async function persistLoanConfig(explicitConfig) {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const ctx = getCtx();
    const loanConfig = explicitConfig || readAdvisorInputs();
    saveStatus = 'saving';
    updateSaveStatusUi();
    try {
      const next = await ctx.api('/home/profile', {
        method: 'PUT',
        body: {
          downPaymentWan: loanConfig.downPaymentWan,
          loanConfig
        }
      });
      ctx.setHomeData(next);
      saveStatus = 'saved';
      updateSaveStatusUi();
    } catch (err) {
      saveStatus = 'error';
      updateSaveStatusUi();
      ctx.showToast('⚠️ 保存参数失败: ' + err.message);
    }
  }

  function flushSaveLoanConfig() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    persistLoanConfig(readAdvisorInputs());
  }

  function onAdvisorInput() {
    const cfg = readAdvisorInputs();
    renderAdvisorOutput();
    scheduleSaveLoanConfig(cfg);
  }

  function onGjjPartChange(who, source) {
    const dualEl = document.getElementById(`advDualGjj${who}`);
    const ratioEl = document.getElementById(`advRatio${who}`);
    const baseEl = document.getElementById(`advBase${who}`);
    if (!dualEl || !ratioEl || !baseEl) return;

    const ratio = Math.max(0, Math.min(24, Number(ratioEl.value) || 0));
    if (source === 'base') {
      const base = Math.max(0, Number(baseEl.value) || 0);
      dualEl.value = String(Math.round(base * (ratio / 100) * 2));
    } else {
      const dual = Math.max(0, Number(dualEl.value) || 0);
      if (ratio > 0) {
        baseEl.value = String(Math.round(dual / (2 * (ratio / 100))));
      }
    }
    onAdvisorInput();
  }

  function setQuickDown(downWan) {
    const el = document.getElementById('advDownPayment');
    if (el) el.value = String(downWan);
    onAdvisorInput();
  }

  function setQuickPrepayShare(pct) {
    const el = document.getElementById('advPrepayShare');
    if (el) el.value = String(pct);
    onAdvisorInput();
  }

  function setPrepayFreq(freq) {
    const el = document.getElementById('advPrepayFreq');
    if (el) el.value = freq;
    syncPrepayFreqPills(freq);
    onAdvisorInput();
  }

  async function resetLoanDefaults() {
    const p = getCtx()?.getState()?.homeData?.profile;
    const fixedPriceWan = Number(p?.barePriceWan) > 0 ? Number(p.barePriceWan) : 215;
    const nextCfg = { ...DEFAULT_LOAN_CONFIG, fixedPriceWan };
    syncInputElements(nextCfg);
    renderAdvisorOutput();
    await persistLoanConfig(nextCfg);
    getCtx().showToast('↺ 已还原为示例贷款参数（50W首付 · 双边1000 · 10000/8000）');
  }

  function focusHomeOnMap() {
    const ctx = getCtx();
    const state = ctx.getState();
    const linkedProp = getLinkedProperty(state);
    if (!linkedProp) {
      ctx.showToast('未找到已关联地图坐标的房源记录');
      return;
    }
    ctx.selectMapProperty(linkedProp.id);
    ctx.switchTab('map');
  }

  async function updateStage(stage) {
    const ctx = getCtx();
    try {
      const next = await ctx.api('/home/profile', { method: 'PUT', body: { stage } });
      ctx.setHomeData(next);
      renderHomeOverview();
      ctx.showToast(`已切换当前进度为「${stage}」`);
    } catch (err) {
      ctx.showToast('⚠️ 更新进度失败: ' + err.message);
    }
  }

  function openProfileModal() {
    const ctx = getCtx();
    const p = ctx.getState().homeData?.profile;
    if (!p) return;

    document.getElementById('hpCommunity').value = p.communityName || '';
    document.getElementById('hpUnitCode').value = p.unitCode || '';
    document.getElementById('hpFloorLabel').value = p.floorLabel || '';
    document.getElementById('hpArea').value = p.area || '';
    document.getElementById('hpInnerArea').value = p.innerArea || '';
    document.getElementById('hpLayout').value = p.layout || '';
    document.getElementById('hpDeliveryStatus').value = p.deliveryStatus || '';
    document.getElementById('hpBareWan').value = p.barePriceWan ?? 215;
    document.getElementById('hpHouseDepWan').value = p.houseDepositWan ?? 10;
    document.getElementById('hpTargetMoveIn').value = p.targetMoveIn || '';
    document.getElementById('hpNotes').value = p.notes || '';
    document.getElementById('homeProfileModal').classList.add('active');
  }

  function closeProfileModal() {
    document.getElementById('homeProfileModal').classList.remove('active');
  }

  async function saveProfileModal() {
    const ctx = getCtx();
    const existingCfg = getLoanConfig();
    const barePriceWan = parseFloat(document.getElementById('hpBareWan').value) || 215;
    const body = {
      communityName: document.getElementById('hpCommunity').value.trim(),
      unitCode: document.getElementById('hpUnitCode').value.trim(),
      floorLabel: document.getElementById('hpFloorLabel').value.trim(),
      area: parseFloat(document.getElementById('hpArea').value) || 0,
      innerArea: parseFloat(document.getElementById('hpInnerArea').value) || 0,
      layout: document.getElementById('hpLayout').value.trim(),
      deliveryStatus: document.getElementById('hpDeliveryStatus').value.trim(),
      barePriceWan,
      houseDepositWan: parseFloat(document.getElementById('hpHouseDepWan').value) || 0,
      targetMoveIn: document.getElementById('hpTargetMoveIn').value.trim(),
      notes: document.getElementById('hpNotes').value.trim(),
      loanConfig: { ...existingCfg, fixedPriceWan: barePriceWan }
    };

    try {
      const next = await ctx.api('/home/profile', { method: 'PUT', body });
      ctx.setHomeData(next);
      inputsRendered = false;
      closeProfileModal();
      renderHomeOverview();
      ctx.showToast('✅ 新家核心档案已保存');
    } catch (err) {
      ctx.showToast('⚠️ 保存失败: ' + err.message);
    }
  }

  root.HomeBoard = {
    renderHomeOverview,
    onAdvisorInput,
    onGjjPartChange,
    setQuickDown,
    setQuickPrepayShare,
    setPrepayFreq,
    resetLoanDefaults,
    flushSaveLoanConfig,
    focusHomeOnMap,
    updateStage,
    openProfileModal,
    closeProfileModal,
    saveProfileModal,
    getLinkedProperty
  };
})(window);

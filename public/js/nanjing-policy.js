(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NanjingPolicy = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  // 2026-11-26 南京住房信贷与交易税费口径
  const POLICY = {
    version: '2026-11-26',
    gjjRateFirstOver5: 2.6,
    gjjRateFirstUnder5: 2.1,
    gjjRateSecondOver5: 3.075,
    gjjRateSecondUnder5: 2.525,
    lpr5y: 3.5,
    bizRateDefault: 3.05,
    gjjCapSingleWan: 80,
    gjjCapFamilyWan: 100,
    gjjAbilityFactor: 0.45,
    minDownRatioCombo: 0.15,
    minDownRatioPureGjj: 0.2,
    maxGjjPriceRatio: 0.8,
    deedTaxAreaThreshold: 140,
    deedTaxFirstSmall: 0.01,
    deedTaxFirstLarge: 0.015,
    deedTaxSecondSmall: 0.01,
    deedTaxSecondLarge: 0.02,
    vatUnder2Rate: 0.03,
    pitRate: 0.01,
    agentFeeDefaultRate: 0.012
  };

  function getGjjPolicyRate(houseOrder = 'first', years = 30) {
    const over5 = years > 5;
    if (houseOrder === 'second') {
      return over5 ? POLICY.gjjRateSecondOver5 : POLICY.gjjRateSecondUnder5;
    }
    return over5 ? POLICY.gjjRateFirstOver5 : POLICY.gjjRateFirstUnder5;
  }

  function getGjjPolicyCap({ borrowerType = 'family', boostType = 'none', dealType = '二手房' } = {}) {
    const isSingle = borrowerType === 'single';
    const baseCap = isSingle ? POLICY.gjjCapSingleWan : POLICY.gjjCapFamilyWan;
    let capWan = baseCap;
    let ticketInvalidForSecondHand = false;

    if (boostType === 'float20') {
      capWan = isSingle ? 96 : 120;
    } else if (boostType === 'stacked40') {
      capWan = isSingle ? 116 : 144;
    } else if (boostType === 'talentTicket') {
      if (dealType === '新房') {
        capWan = isSingle ? 160 : 200;
      } else {
        capWan = baseCap;
        ticketInvalidForSecondHand = true;
      }
    }

    return {
      baseCap,
      capWan,
      ticketInvalidForSecondHand
    };
  }

  /**
   * 南京公积金还贷能力可贷额度测算：
   * (男方/本人月缴存基数 + 女方/配偶月缴存基数) × 0.45 × 12 × 实际可贷年限
   */
  function calcGjjAbilityQuota({ base1 = 0, base2 = 0, years = 30 } = {}) {
    const b1 = Number.isFinite(base1) && base1 > 0 ? base1 : 0;
    const b2 = Number.isFinite(base2) && base2 > 0 ? base2 : 0;
    if (b1 === 0 && b2 === 0) return null;
    const effectiveYears = Math.min(30, Math.max(1, Number(years) || 30));
    const yuan = (b1 + b2) * POLICY.gjjAbilityFactor * 12 * effectiveYears;
    return Math.round((yuan / 10000) * 10) / 10;
  }

  function splitLoan({
    price = 0,
    down = 0,
    gjjInput = 0,
    gjjCapWan = POLICY.gjjCapFamilyWan,
    abilityCapWan = null
  } = {}) {
    const safePrice = Math.max(0, Number(price) || 0);
    const safeDown = Math.max(0, Number(down) || 0);
    const totalLoan = Math.max(0, safePrice - safeDown);
    const gjjAsk = Math.max(0, Number(gjjInput) || 0);
    const gjjByPriceCap = safePrice > 0 ? safePrice * POLICY.maxGjjPriceRatio : totalLoan;

    const gjjActual = Math.min(totalLoan, gjjAsk, gjjCapWan, gjjByPriceCap);
    const bizLoan = Math.max(0, totalLoan - gjjActual);
    const isPureGjj = totalLoan > 1e-6 && bizLoan <= 1e-6;
    const minDownRatio = isPureGjj ? POLICY.minDownRatioPureGjj : POLICY.minDownRatioCombo;
    const downRatio = safePrice > 0 ? safeDown / safePrice : 0;

    return {
      totalLoan,
      gjjActual,
      bizLoan,
      isPureGjj,
      minDownRatio,
      downRatio,
      downTooLow: safePrice > 0 && downRatio + 1e-9 < minDownRatio,
      gjjCappedByPolicy: gjjAsk > gjjCapWan + 1e-9,
      gjjCappedBy80: safePrice > 0 && Math.min(gjjAsk, totalLoan, gjjCapWan) > gjjByPriceCap + 1e-9,
      gjjExceedsAbility: abilityCapWan !== null && gjjActual > abilityCapWan + 1e-9
    };
  }

  function monthlyPayment(principalWan, ratePercent, years) {
    if (principalWan <= 0) return 0;
    const r = ratePercent / 100 / 12;
    const n = years * 12;
    if (n <= 0) return 0;
    if (r === 0) return (principalWan * 10000) / n;
    const factor = Math.pow(1 + r, n);
    return (principalWan * 10000 * r * factor) / (factor - 1);
  }

  function calcLoanSchedule({
    gjjLoan = 0,
    bizLoan = 0,
    gjjRate = POLICY.gjjRateFirstOver5,
    bizRate = POLICY.bizRateDefault,
    years = 30,
    method = '1'
  } = {}) {
    const n = Math.max(1, (parseInt(years, 10) || 30) * 12);
    const totalLoanWan = Math.max(0, gjjLoan) + Math.max(0, bizLoan);

    if (String(method) === '2') {
      const calcPart = (pWan, rPct) => {
        if (pWan <= 0) return { first: 0, decrease: 0, interest: 0 };
        const pYuan = pWan * 10000;
        const rMonth = rPct / 100 / 12;
        const principalMonthly = pYuan / n;
        const firstInterest = pYuan * rMonth;
        return {
          first: principalMonthly + firstInterest,
          decrease: principalMonthly * rMonth,
          interest: (pYuan * rMonth * (n + 1)) / 2
        };
      };
      const g = calcPart(gjjLoan, gjjRate);
      const b = calcPart(bizLoan, bizRate);
      const totalInterest = g.interest + b.interest;
      return {
        method: '2',
        gjjMonthly: g.first,
        bizMonthly: b.first,
        totalMonthly: g.first + b.first,
        monthlyDecrease: g.decrease + b.decrease,
        totalInterest,
        totalRepay: totalLoanWan * 10000 + totalInterest
      };
    }

    const gjjMonthly = monthlyPayment(gjjLoan, gjjRate, years);
    const bizMonthly = monthlyPayment(bizLoan, bizRate, years);
    const totalMonthly = gjjMonthly + bizMonthly;
    const totalRepay = totalMonthly * n;
    const totalInterest = Math.max(0, totalRepay - totalLoanWan * 10000);
    return {
      method: '1',
      gjjMonthly,
      bizMonthly,
      totalMonthly,
      monthlyDecrease: 0,
      totalInterest,
      totalRepay
    };
  }

  function calcTaxesAndCash({
    price = 0,
    down = 0,
    area = 0,
    deal = '二手房',
    houseOrder = 'first',
    holdingStatus = 'over5unique',
    buyerPaysSellerTax = false,
    agentFeeRate = POLICY.agentFeeDefaultRate,
    subsidyWan = 0
  } = {}) {
    const safePrice = Math.max(0, Number(price) || 0);
    const safeDown = Math.max(0, Number(down) || 0);
    const safeArea = Math.max(0, Number(area) || 0);
    const safeSubsidy = Math.max(0, Number(subsidyWan) || 0);

    let deedRate;
    if (houseOrder === 'second') {
      deedRate = safeArea > POLICY.deedTaxAreaThreshold ? POLICY.deedTaxSecondLarge : POLICY.deedTaxSecondSmall;
    } else {
      deedRate = safeArea > POLICY.deedTaxAreaThreshold ? POLICY.deedTaxFirstLarge : POLICY.deedTaxFirstSmall;
    }

    const deedTax = safePrice * deedRate;
    const actualAgentRate = deal === '新房' ? 0 : Math.max(0, Number(agentFeeRate) || 0);
    const agentFee = safePrice * actualAgentRate;

    const vatRate = deal === '二手房' && holdingStatus === 'under2' ? POLICY.vatUnder2Rate : 0;
    const pitRate = deal === '二手房' && holdingStatus !== 'over5unique' ? POLICY.pitRate : 0;
    const sellerVat = safePrice * vatRate;
    const sellerPit = safePrice * pitRate;
    const sellerTaxTotal = sellerVat + sellerPit;

    const buyerPassedThroughTax = deal === '二手房' && buyerPaysSellerTax ? sellerTaxTotal : 0;
    const totalBuyerExtra = deedTax + agentFee + buyerPassedThroughTax;
    const totalUpfrontCash = Math.max(0, safeDown + totalBuyerExtra - safeSubsidy);

    return {
      deedRate,
      deedTax,
      agentRate: actualAgentRate,
      agentFee,
      vatRate,
      pitRate,
      sellerVat,
      sellerPit,
      sellerTaxTotal,
      buyerPassedThroughTax,
      totalBuyerExtra,
      subsidyWan: safeSubsidy,
      totalUpfrontCash
    };
  }

  function maxPrincipalByMonthly(monthlyYuan, ratePercent, years) {
    if (!Number.isFinite(monthlyYuan) || monthlyYuan <= 0) return 0;
    const n = Math.max(1, (parseInt(years, 10) || 30) * 12);
    const r = ratePercent / 100 / 12;
    if (r === 0) return (monthlyYuan * n) / 10000;
    const factor = Math.pow(1 + r, n);
    const yuan = (monthlyYuan * (factor - 1)) / (r * factor);
    return yuan / 10000;
  }

  /**
   * 按首付预算、公积金上限与可接受月供上限，反推当前资金边界可支撑的最高总价参考（等额本息基准）
   */
  function calcMaxAffordablePrice({
    down = 65,
    gjjInput = 100,
    gjjCapWan = POLICY.gjjCapFamilyWan,
    abilityCapWan = null,
    maxMonthlyYuan = 7500,
    gjjRate = POLICY.gjjRateFirstOver5,
    bizRate = POLICY.bizRateDefault,
    years = 30
  } = {}) {
    const safeDown = Math.max(0, Number(down) || 0);
    const safeMonthly = Math.max(0, Number(maxMonthlyYuan) || 0);
    const capCandidates = [Math.max(0, Number(gjjInput) || 0), gjjCapWan];
    if (abilityCapWan !== null && Number.isFinite(abilityCapWan)) {
      capCandidates.push(Math.max(0, abilityCapWan));
    }
    const maxGjjAllowed = Math.min(...capCandidates);

    const fullGjjMonthly = monthlyPayment(maxGjjAllowed, gjjRate, years);
    let maxLoanWan = 0;
    let isPureGjj = false;

    if (safeMonthly <= fullGjjMonthly || maxGjjAllowed <= 0 && safeMonthly <= 0) {
      maxLoanWan = maxPrincipalByMonthly(safeMonthly, gjjRate, years);
      isPureGjj = maxLoanWan > 0;
    } else {
      const remMonthly = Math.max(0, safeMonthly - fullGjjMonthly);
      const maxBizWan = maxPrincipalByMonthly(remMonthly, bizRate, years);
      maxLoanWan = maxGjjAllowed + maxBizWan;
      isPureGjj = maxBizWan <= 1e-6;
    }

    const minDownRatio = isPureGjj ? POLICY.minDownRatioPureGjj : POLICY.minDownRatioCombo;
    const maxByDown = minDownRatio > 0 ? safeDown / minDownRatio : Infinity;
    const byMonthlyAndDown = safeDown + maxLoanWan;
    const maxPriceWan = Math.floor(Math.min(byMonthlyAndDown, maxByDown));

    return {
      maxPriceWan: Math.max(0, maxPriceWan),
      maxLoanWan: Math.round(maxLoanWan * 10) / 10,
      limitedBy: maxByDown < byMonthlyAndDown ? 'down' : 'monthly'
    };
  }

  function haversineKm(lat1, lng1, lat2, lng2) {
    if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return null;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 100) / 100;
  }

  /**
   * 逐月模拟组合贷（支持每年年底按年提前偿还高利率商贷本金，月供不变缩短年限）
   */
  function simulateLoanWithPrepay({
    gjjLoan = 0,
    bizLoan = 0,
    gjjRate = POLICY.gjjRateFirstOver5,
    bizRate = POLICY.bizRateDefault,
    years = 30,
    annualPrepayWan = 0
  } = {}) {
    const n = Math.max(1, (parseInt(years, 10) || 30) * 12);
    let gjjBal = Math.max(0, Number(gjjLoan) || 0) * 10000;
    let bizBal = Math.max(0, Number(bizLoan) || 0) * 10000;
    const payG = gjjBal > 0 ? monthlyPayment(gjjLoan, gjjRate, years) : 0;
    const payB = bizBal > 0 ? monthlyPayment(bizLoan, bizRate, years) : 0;
    const rG = gjjRate / 100 / 12;
    const rB = bizRate / 100 / 12;
    const annualPrepayYuan = Math.max(0, Number(annualPrepayWan) || 0) * 10000;

    let totalInterest = 0;
    let actualMonths = 0;
    let bizPayoffMonths = bizBal > 0.01 ? n : 0;

    for (let m = 1; m <= n; m += 1) {
      if (gjjBal <= 0.01 && bizBal <= 0.01) break;
      actualMonths = m;

      if (gjjBal > 0.01) {
        const intG = gjjBal * rG;
        const prinG = Math.min(gjjBal, Math.max(0, payG - intG));
        gjjBal = Math.max(0, gjjBal - prinG);
        totalInterest += intG;
      }

      if (bizBal > 0.01) {
        const intB = bizBal * rB;
        const prinB = Math.min(bizBal, Math.max(0, payB - intB));
        bizBal = Math.max(0, bizBal - prinB);
        totalInterest += intB;
        if (bizBal <= 0.01 && bizPayoffMonths === n) {
          bizPayoffMonths = m;
        }
      }

      if (annualPrepayYuan > 0 && m % 12 === 0 && (bizBal > 0.01 || gjjBal > 0.01)) {
        let rem = annualPrepayYuan;
        if (bizBal > 0.01) {
          const cutB = Math.min(bizBal, rem);
          bizBal = Math.max(0, bizBal - cutB);
          rem -= cutB;
          if (bizBal <= 0.01) {
            bizPayoffMonths = m;
          }
        }
        if (rem > 0 && gjjBal > 0.01) {
          const cutG = Math.min(gjjBal, rem);
          gjjBal = Math.max(0, gjjBal - cutG);
        }
      }
    }

    const totalPrincipalYuan = (Math.max(0, gjjLoan) + Math.max(0, bizLoan)) * 10000;
    return {
      firstMonthly: payG + payB,
      gjjMonthly: payG,
      bizMonthly: payB,
      totalInterest,
      totalRepay: totalPrincipalYuan + totalInterest,
      actualMonths,
      actualYears: Math.round((actualMonths / 12) * 10) / 10,
      bizPayoffMonths,
      bizPayoffYears: bizLoan > 0 ? Math.round((bizPayoffMonths / 12) * 10) / 10 : 0
    };
  }

  /**
   * 公平现金流仿真：在指定年限与还款方式（等额本息/等额本金）下，逐月扣除月供与基本生活留存，
   * 将剩余现金流按设定比例 + 年底额外奖金全部用于年底提前偿还高利率商贷本金（缩短年限）
   */
  function simulatePlanCashflow({
    gjjLoan = 0,
    bizLoan = 0,
    gjjRate = POLICY.gjjRateFirstOver5,
    bizRate = POLICY.bizRateDefault,
    years = 30,
    method = '1',
    gjjMethod = null,
    bizMethod = null,
    totalAfterTax = 0,
    gjjMonthlyInflow = 0,
    otherDebtMonthly = 0,
    livingCostMonthly = 0,
    prepaySharePct = 0,
    prepayFreq = 'yearly',
    annualBonusPrepayWan = 0
  } = {}) {
    const gm = gjjMethod || method || '1';
    const bm = bizMethod || method || '1';
    const freq = prepayFreq === 'half' || prepayFreq === 'every10k' ? prepayFreq : 'yearly';
    const n = Math.max(1, (parseInt(years, 10) || 30) * 12);
    let gjjBal = Math.max(0, Number(gjjLoan) || 0) * 10000;
    let bizBal = Math.max(0, Number(bizLoan) || 0) * 10000;
    const rG = gjjRate / 100 / 12;
    const rB = bizRate / 100 / 12;

    const payG_eq = gjjBal > 0 ? monthlyPayment(gjjLoan, gjjRate, years) : 0;
    const payB_eq = bizBal > 0 ? monthlyPayment(bizLoan, bizRate, years) : 0;
    const prinG_ep = gjjBal / n;
    const prinB_ep = bizBal / n;

    let totalInterest = 0;
    let actualMonths = 0;
    let bizPayoffMonths = bizBal > 0.01 ? n : 0;
    let prepayPool = 0;
    let year1ExtraSavedYuan = 0;
    const bonusYuan = Math.max(0, Number(annualBonusPrepayWan) || 0) * 10000;
    const share = Math.max(0, Math.min(100, Number(prepaySharePct) || 0)) / 100;

    for (let m = 1; m <= n; m += 1) {
      if (gjjBal <= 0.01 && bizBal <= 0.01) break;
      actualMonths = m;

      let payG = 0;
      let payB = 0;
      if (gjjBal > 0.01) {
        const intG = gjjBal * rG;
        const p = gm === '2' ? Math.min(gjjBal, prinG_ep) : Math.min(gjjBal, Math.max(0, payG_eq - intG));
        payG = p + intG;
        gjjBal = Math.max(0, gjjBal - p);
        totalInterest += intG;
      }

      if (bizBal > 0.01) {
        const intB = bizBal * rB;
        const p = bm === '2' ? Math.min(bizBal, prinB_ep) : Math.min(bizBal, Math.max(0, payB_eq - intB));
        payB = p + intB;
        bizBal = Math.max(0, bizBal - p);
        totalInterest += intB;
        if (bizBal <= 0.01 && bizPayoffMonths === n) {
          bizPayoffMonths = m;
        }
      }

      const netCashM = Math.max(0, payG + payB - gjjMonthlyInflow);
      const freeSurplus = totalAfterTax - otherDebtMonthly - livingCostMonthly - netCashM;
      const savedM = Math.max(0, freeSurplus) * share;
      if (m <= 12) year1ExtraSavedYuan += savedM;
      prepayPool += savedM;

      let avail = 0;
      if (freq === 'every10k') {
        if (prepayPool >= 10000) {
          const chunk = Math.floor(prepayPool / 10000) * 10000;
          prepayPool -= chunk;
          avail += chunk;
        }
        if (m % 12 === 0 && bonusYuan > 0) {
          avail += bonusYuan;
        }
      } else if (freq === 'half') {
        if (m % 6 === 0) {
          avail = prepayPool + (m % 12 === 0 ? bonusYuan : 0);
          prepayPool = 0;
        }
      } else if (m % 12 === 0) {
        avail = prepayPool + bonusYuan;
        prepayPool = 0;
      }

      if (avail > 0 && (bizBal > 0.01 || gjjBal > 0.01)) {
        if (bizBal > 0.01 && avail > 0) {
          const cutB = Math.min(bizBal, avail);
          bizBal = Math.max(0, bizBal - cutB);
          avail -= cutB;
          if (bizBal <= 0.01) bizPayoffMonths = m;
        }
        if (gjjBal > 0.01 && avail > 0) {
          const cutG = Math.min(gjjBal, avail);
          gjjBal = Math.max(0, gjjBal - cutG);
        }
      }
    }

    const totalPrincipalYuan = (Math.max(0, gjjLoan) + Math.max(0, bizLoan)) * 10000;
    return {
      totalInterest,
      totalRepay: totalPrincipalYuan + totalInterest,
      actualMonths,
      actualYears: Math.round((actualMonths / 12) * 10) / 10,
      bizPayoffMonths,
      bizPayoffYears: bizLoan > 0 ? Math.round((bizPayoffMonths / 12) * 10) / 10 : 0,
      year1ExtraPrepayYuan: Math.round(year1ExtraSavedYuan + bonusYuan)
    };
  }

  /**
   * 针对固定房价（默认 215W）公平评估各贷款方案：
   * 所有方案共用同一套家庭收入、基本生活开支与剩余现金提前还款比例
   */
  function evaluateLoanPlans(input = {}) {
    const fixedPriceWan = Math.max(1, Number(input.fixedPriceWan) || 215);
    const downPaymentWan = Math.max(0, Math.min(fixedPriceWan, Number(input.downPaymentWan) || 0));
    const totalLoanWan = Math.max(0, Math.round((fixedPriceWan - downPaymentWan) * 100) / 100);

    const gjjCapMode = String(input.gjjCapMode || 'family:none');
    const [borrowerType = 'family', boostType = 'none'] = gjjCapMode.split(':');
    const capInfo = getGjjPolicyCap({ borrowerType, boostType, dealType: '新房' });
    const policyCapWan = capInfo.capWan;

    const gjjRatio1 = Math.max(0, Math.min(24, Number(input.gjjRatio1 ?? 10) || 0));
    const gjjRatio2 = borrowerType === 'single' ? 0 : Math.max(0, Math.min(24, Number(input.gjjRatio2 ?? 10) || 0));
    const hasDual1 = input.dualGjj1 !== undefined && input.dualGjj1 !== null && input.dualGjj1 !== '';
    const hasDual2 = input.dualGjj2 !== undefined && input.dualGjj2 !== null && input.dualGjj2 !== '';
    const dualGjj1 = hasDual1 ? Math.max(0, Number(input.dualGjj1) || 0) : null;
    const dualGjj2 = borrowerType === 'single' ? 0 : (hasDual2 ? Math.max(0, Number(input.dualGjj2) || 0) : null);

    const base1 = dualGjj1 !== null && gjjRatio1 > 0 && (input.base1 === undefined || Number(input.base1) <= 0)
      ? Math.round(dualGjj1 / (2 * (gjjRatio1 / 100)))
      : Math.max(0, Number(input.base1) || 0);
    const base2 = borrowerType === 'single'
      ? 0
      : (dualGjj2 !== null && gjjRatio2 > 0 && (input.base2 === undefined || Number(input.base2) <= 0)
        ? Math.round(dualGjj2 / (2 * (gjjRatio2 / 100)))
        : Math.max(0, Number(input.base2) || 0));

    // 每月双边实缴公积金总额：优先用直接填写的双边月缴存额，否则按基数 × 比例 × 2 计算
    const inflow1 = dualGjj1 !== null ? dualGjj1 : base1 * (gjjRatio1 / 100) * 2;
    const inflow2 = borrowerType === 'single' ? 0 : (dualGjj2 !== null ? dualGjj2 : base2 * (gjjRatio2 / 100) * 2);
    const gjjMonthlyInflow = Math.round(inflow1 + inflow2);

    const afterTax1 = Math.max(0, Number(input.afterTax1) || 0);
    const afterTax2 = Math.max(0, Number(input.afterTax2) || 0);
    const totalAfterTax = afterTax1 + afterTax2;
    const otherDebtMonthly = Math.max(0, Number(input.otherDebtMonthly) || 0);
    const livingCostMonthly = Math.max(0, Number(input.livingCostMonthly ?? 5000) || 0);
    const prepaySharePct = Math.max(0, Math.min(100, Number(input.prepaySharePct ?? 50) || 0));
    const prepayFreq = input.prepayFreq === 'half' || input.prepayFreq === 'every10k' ? input.prepayFreq : 'yearly';
    const prepayFreqLabel = prepayFreq === 'every10k' ? '凑满1万就还' : (prepayFreq === 'half' ? '每半年还1次' : '每年还1次');
    const annualBonusPrepayWan = Math.max(0, Number(input.annualBonusPrepayWan ?? input.annualPrepayWan ?? 0) || 0);
    const gjjRate = Math.max(0, Number(input.gjjRate ?? POLICY.gjjRateFirstOver5) || POLICY.gjjRateFirstOver5);
    const bizRate = Math.max(0, Number(input.bizRate ?? POLICY.bizRateDefault) || POLICY.bizRateDefault);
    const cashYieldPct = Math.max(0, Number(input.cashYieldPct ?? 2.0) || 0);

    const hasBases = base1 + base2 > 0;
    const ability30 = hasBases ? calcGjjAbilityQuota({ base1, base2, years: 30 }) : policyCapWan;
    const maxPossibleGjj30 = Math.min(totalLoanWan, policyCapWan, fixedPriceWan * POLICY.maxGjjPriceRatio, ability30);

    // 粗略反推税前收入，用于银行约 2 倍月流水线参考
    const estPreTaxIncome = totalAfterTax > 0
      ? Math.round(totalAfterTax + gjjMonthlyInflow / 2 + (base1 + base2) * 0.105)
      : 0;
    const disposableIncome = Math.max(0, totalAfterTax - otherDebtMonthly);

    function buildSinglePlan({ id, title, tagHint, years, method = '1', gjjMethod = null, bizMethod = null }) {
      const gm = gjjMethod || method;
      const bm = bizMethod || method;
      const abilityCap = hasBases ? calcGjjAbilityQuota({ base1, base2, years }) : null;
      const gjjEffectiveCap = abilityCap !== null ? Math.min(policyCapWan, abilityCap) : policyCapWan;
      const loan = splitLoan({
        price: fixedPriceWan,
        down: downPaymentWan,
        gjjInput: policyCapWan,
        gjjCapWan: gjjEffectiveCap,
        abilityCapWan: abilityCap
      });

      const gjjSched = calcLoanSchedule({
        gjjLoan: loan.gjjActual,
        bizLoan: 0,
        gjjRate,
        bizRate,
        years,
        method: gm
      });
      const bizSched = calcLoanSchedule({
        gjjLoan: 0,
        bizLoan: loan.bizLoan,
        gjjRate,
        bizRate,
        years,
        method: bm
      });

      const sched = {
        totalMonthly: gjjSched.totalMonthly + bizSched.totalMonthly,
        gjjMonthly: gjjSched.gjjMonthly,
        bizMonthly: bizSched.bizMonthly,
        monthlyDecrease: gjjSched.monthlyDecrease + bizSched.monthlyDecrease,
        totalInterest: gjjSched.totalInterest + bizSched.totalInterest
      };

      const sim = simulatePlanCashflow({
        gjjLoan: loan.gjjActual,
        bizLoan: loan.bizLoan,
        gjjRate,
        bizRate,
        years,
        method,
        gjjMethod: gm,
        bizMethod: bm,
        totalAfterTax,
        gjjMonthlyInflow,
        otherDebtMonthly,
        livingCostMonthly,
        prepaySharePct,
        prepayFreq,
        annualBonusPrepayWan
      });

      const firstMonthlyRounded = Math.round(sched.totalMonthly);
      const netCashMonthly = Math.max(0, Math.round(sched.totalMonthly - gjjMonthlyInflow));
      const gjjSurplusMonthly = Math.max(0, Math.round(gjjMonthlyInflow - sched.totalMonthly));
      const netSalaryRatio = disposableIncome > 0 ? netCashMonthly / disposableIncome : null;
      const grossSalaryRatio = disposableIncome > 0 ? firstMonthlyRounded / disposableIncome : null;
      const monthlyRemaining = totalAfterTax > 0 ? Math.round(disposableIncome - netCashMonthly) : null;
      const surplusAfterLiving = totalAfterTax > 0
        ? Math.round(disposableIncome - livingCostMonthly - netCashMonthly)
        : null;
      const cashflowDeficit = surplusAfterLiving !== null && surplusAfterLiving < 0;
      const requiredIncome2x = (firstMonthlyRounded + otherDebtMonthly) * 2;
      const bankFlowTight = estPreTaxIncome > 0 ? estPreTaxIncome < requiredIncome2x : false;
      const gjjLostWan = Math.max(0, Math.round((maxPossibleGjj30 - loan.gjjActual) * 10) / 10);

      let comfortLevel = 'unknown';
      if (netSalaryRatio !== null) {
        if (netSalaryRatio <= 0.30) comfortLevel = 'relaxed';
        else if (netSalaryRatio <= 0.42) comfortLevel = 'steady';
        else if (netSalaryRatio <= 0.55) comfortLevel = 'tight';
        else comfortLevel = 'heavy';
      }

      const noPrepayInterestWan = Math.round((sched.totalInterest / 10000) * 100) / 100;
      const actualInterestWan = Math.round((sim.totalInterest / 10000) * 100) / 100;

      return {
        id,
        title,
        tagHint,
        years,
        actualYears: sim.actualYears,
        bizPayoffYears: sim.bizPayoffYears,
        method: gm === bm ? gm : 'mixed',
        gjjMethod: gm,
        bizMethod: bm,
        hasMixedMethod: gm !== bm,
        hasDecreasingPayment: gm === '2' || bm === '2',
        totalLoanWan: loan.totalLoan,
        gjjLoanWan: Math.round(loan.gjjActual * 10) / 10,
        bizLoanWan: Math.round(loan.bizLoan * 10) / 10,
        abilityCapWan: abilityCap,
        gjjLostWan,
        downTooLow: loan.downTooLow,
        minDownRatio: loan.minDownRatio,
        firstMonthly: firstMonthlyRounded,
        gjjMonthly: Math.round(sched.gjjMonthly),
        bizMonthly: Math.round(sched.bizMonthly),
        monthlyDecrease: Math.round(sched.monthlyDecrease * 10) / 10,
        netCashMonthly,
        gjjSurplusMonthly,
        netSalaryRatio,
        grossSalaryRatio,
        monthlyRemaining,
        surplusAfterLiving,
        cashflowDeficit,
        year1ExtraPrepayYuan: sim.year1ExtraPrepayYuan,
        requiredIncome2x,
        bankFlowTight,
        comfortLevel,
        noPrepayInterestWan,
        totalInterestWan: actualInterestWan,
        interestSavedByPrepayWan: Math.round((noPrepayInterestWan - actualInterestWan) * 100) / 100,
        totalRepayWan: Math.round((sim.totalRepay / 10000) * 100) / 100,
        interestSavedVs30Wan: 0,
        badge: ''
      };
    }

    const p30Eq = buildSinglePlan({
      id: '30y_eq',
      title: '30年 · 等额本息',
      tagHint: '硬性月供最低 · 自由现金流最多',
      years: 30,
      method: '1'
    });
    const p30Prin = buildSinglePlan({
      id: '30y_prin',
      title: '30年 · 等额本金',
      tagHint: '前期狠还本金 · 逐月递减',
      years: 30,
      method: '2'
    });
    const p30Mix = buildSinglePlan({
      id: '30y_mix',
      title: '30年 · 混搭(公息+商本金)',
      tagHint: '低息公积金慢还 + 高息商贷等额本金快还',
      years: 30,
      gjjMethod: '1',
      bizMethod: '2'
    });
    const p25Eq = buildSinglePlan({
      id: '25y_eq',
      title: '25年 · 等额本息',
      tagHint: '压5年期限 · 中等压力',
      years: 25,
      method: '1'
    });
    const p25Prin = buildSinglePlan({
      id: '25y_prin',
      title: '25年 · 等额本金',
      tagHint: '25年+逐月递减 · 前期压力较大',
      years: 25,
      method: '2'
    });
    const p20Eq = buildSinglePlan({
      id: '20y_eq',
      title: '20年 · 等额本息',
      tagHint: '强制高月供 · 剩余活钱最少',
      years: 20,
      method: '1'
    });
    const p20Prin = buildSinglePlan({
      id: '20y_prin',
      title: '20年 · 等额本金',
      tagHint: '20年+首月最高 · 流水与月供门槛高',
      years: 20,
      method: '2'
    });

    const plans = [p30Eq, p30Prin, p30Mix, p25Eq, p25Prin, p20Eq, p20Prin];
    plans.forEach((pl) => {
      pl.interestSavedVs30Wan = Math.round((p30Eq.totalInterestWan - pl.totalInterestWan) * 100) / 100;
    });

    // 决定「综合最划算」推荐方案：基于同收入与同剩余现金流提前还商贷后的净成本 vs 流动性权衡
    let recommendedId = '30y_eq';
    const reasons = [];

    const hasPrepayFlow = prepaySharePct > 0 || annualBonusPrepayWan > 0;
    const p25InterestGap = p30Eq.totalInterestWan - p25Eq.totalInterestWan;
    const p20InterestGap = p30Eq.totalInterestWan - p20Eq.totalInterestWan;

    const canPick20 = totalLoanWan > 0
      && p20Eq.gjjLostWan < 1
      && !p20Eq.bankFlowTight
      && !p20Eq.cashflowDeficit
      && (p20Eq.netSalaryRatio !== null && p20Eq.netSalaryRatio <= 0.34)
      && p20InterestGap > 4.0;

    const canPick25 = totalLoanWan > 0
      && p25Eq.gjjLostWan < 1
      && !p25Eq.bankFlowTight
      && !p25Eq.cashflowDeficit
      && (p25Eq.netSalaryRatio !== null && p25Eq.netSalaryRatio <= 0.38)
      && (p25Eq.firstMonthly - p30Eq.firstMonthly <= 1100)
      && p25InterestGap >= 4.5;

    if (totalLoanWan <= 0) {
      recommendedId = '30y_eq';
      reasons.push('当前首付已覆盖全部 215W 房款，无需贷款。');
    } else if (canPick20) {
      recommendedId = '20y_eq';
      reasons.push(`在当前同样剩余现金还贷设置下，20年等额本息比 30年仍能少付 ${p20Eq.interestSavedVs30Wan}W 利息，且公积金仍可贷满 ${p20Eq.gjjLoanWan}W、净月供占税后仅 ${(p20Eq.netSalaryRatio * 100).toFixed(0)}%。`);
    } else if (canPick25) {
      recommendedId = '25y_eq';
      reasons.push(`若看中合同自带压利息节奏，25年等额本息在同样还贷比例下比 30年再省 ${p25Eq.interestSavedVs30Wan}W 总利息（占税后 ${(p25Eq.netSalaryRatio * 100).toFixed(0)}%），且未损失 100W 公积金额度。`);
    } else {
      recommendedId = '30y_eq';
      if (p20Eq.gjjLostWan >= 1 || p25Eq.gjjLostWan >= 1) {
        const lostSample = p20Eq.gjjLostWan >= 1 ? `20年少批 ${p20Eq.gjjLostWan}W` : `25年少批 ${p25Eq.gjjLostWan}W`;
        reasons.push(`缩短年限会按比例砍低你们的公积金额度（${lostSample}被迫转成高利率商贷），签 30年才能拿满 ${p30Eq.gjjLoanWan}W 低息公积金。`);
      } else if (hasPrepayFlow) {
        reasons.push(`当你们把剩余现金按 ${prepaySharePct}% 投入提前还商贷时，7 档方案真实总利息差距大幅收窄（30年等额本息仅比25年等额本息多 ${Math.max(0, p25InterestGap)}W、比20年等额本息多 ${Math.max(0, p20InterestGap)}W），但 30年等额本息每月刚性负担最低、紧急留存现金最多，抗风险与灵活性明显占优！`);
      } else {
        reasons.push(`签 30 年等额本息每月刚性净支出最低（${p30Eq.netCashMonthly.toLocaleString('zh-CN')} 元），扣完基本生活开支后每月可支配余粮最充裕。`);
      }
    }

    if (totalLoanWan > 0 && hasPrepayFlow) {
      const surplusText = p30Eq.surplusAfterLiving !== null ? `每月扣完生活留存剩 ${p30Eq.surplusAfterLiving.toLocaleString('zh-CN')} 元，` : '';
      reasons.push(`按你们当前“基本生活留存 ${livingCostMonthly.toLocaleString('zh-CN')} 元/月 + 结余 ${prepaySharePct}% 提前还商贷（${prepayFreqLabel}）${annualBonusPrepayWan > 0 ? ` + 年终奖${annualBonusPrepayWan}W` : ''}”的统一家庭口径：30年等额本息${surplusText}首年可多攒约 ${(p30Eq.year1ExtraPrepayYuan / 10000).toFixed(2)}W 定向消灭 3.05% 商贷，约 ${p30Eq.bizPayoffYears} 年即可清空全部商贷、实际 ${p30Eq.actualYears} 年还清（总利息 ${p30Eq.totalInterestWan}W）。`);
    }

    if (p30Prin.firstMonthly - p30Eq.firstMonthly > 1000 && p30Eq.totalInterestWan <= p30Prin.totalInterestWan + 3) {
      reasons.push(`在统一剩余现金流对比下，30年等额本金前期多掏 ${(p30Prin.firstMonthly - p30Eq.firstMonthly).toLocaleString('zh-CN')} 元/月，最后总利息（${p30Prin.totalInterestWan}W）与 30年等额本息（${p30Eq.totalInterestWan}W）相差无几，灵活性却差一截。`);
    }

    plans.forEach((pl) => {
      if (pl.id === recommendedId) {
        pl.badge = '综合最划算';
      } else if (pl.cashflowDeficit) {
        pl.badge = '挤压生活留存';
      } else if (pl.gjjLostWan >= 1) {
        pl.badge = `公积金少批${pl.gjjLostWan}W`;
      } else if (pl.bankFlowTight) {
        pl.badge = '流水偏紧';
      } else if (pl.comfortLevel === 'heavy' || pl.comfortLevel === 'tight') {
        pl.badge = '现金流偏紧';
      } else {
        pl.badge = '备选';
      }
    });

    const winner = plans.find((p) => p.id === recommendedId) || p30Eq;
    const minDownWan = Math.round(fixedPriceWan * POLICY.minDownRatioCombo * 100) / 100;

    return {
      fixedPriceWan,
      downPaymentWan,
      downRatioPct: Math.round((downPaymentWan / fixedPriceWan) * 1000) / 10,
      minDownWan,
      downTooLow: downPaymentWan + 1e-6 < minDownWan,
      totalLoanWan,
      policyCapWan,
      maxPossibleGjj30: Math.round(maxPossibleGjj30 * 10) / 10,
      baseTotal: base1 + base2,
      gjjMonthlyInflow,
      totalAfterTax,
      otherDebtMonthly,
      livingCostMonthly,
      prepaySharePct,
      prepayFreq,
      prepayFreqLabel,
      annualBonusPrepayWan,
      estPreTaxIncome,
      gjjRate,
      bizRate,
      cashYieldPct,
      recommendedId,
      winner,
      reasons,
      plans
    };
  }

  /**
   * 评估在当前固定总价下，调整首付金额（少付留现金 vs 多付降月供）的划算度对比
   */
  function evaluateDownPaymentSensitivity(input = {}) {
    const fixedPriceWan = Math.max(1, Number(input.fixedPriceWan) || 215);
    const currentDown = Math.max(0, Math.min(fixedPriceWan, Number(input.downPaymentWan) || 50));
    const bizRate = Math.max(0, Number(input.bizRate ?? POLICY.bizRateDefault) || POLICY.bizRateDefault);
    const cashYieldPct = Math.max(0, Number(input.cashYieldPct ?? 2.0) || 0);
    const minComboDown = Math.ceil(fixedPriceWan * POLICY.minDownRatioCombo);

    const candidateSet = new Set([
      Math.max(minComboDown, currentDown - 10),
      currentDown,
      Math.min(fixedPriceWan - 10, currentDown + 10),
      Math.min(fixedPriceWan - 10, currentDown + 20)
    ]);
    const downs = [...candidateSet].sort((a, b) => a - b);

    const rows = downs.map((d) => {
      const ev = evaluateLoanPlans({
        ...input,
        fixedPriceWan,
        downPaymentWan: d,
        prepaySharePct: 0,
        annualBonusPrepayWan: 0
      });
      const base30 = ev.plans.find((p) => p.id === '30y_eq');
      return {
        downWan: d,
        isCurrent: Math.abs(d - currentDown) < 0.05,
        totalLoanWan: ev.totalLoanWan,
        gjjLoanWan: base30.gjjLoanWan,
        bizLoanWan: base30.bizLoanWan,
        monthly30: base30.firstMonthly,
        netCashMonthly30: base30.netCashMonthly,
        totalInterest30Wan: base30.noPrepayInterestWan
      };
    });

    const curRow = rows.find((r) => r.isCurrent) || rows[0];
    rows.forEach((r) => {
      r.deltaMonthly = r.monthly30 - curRow.monthly30;
      r.deltaInterestWan = Math.round((r.totalInterest30Wan - curRow.totalInterest30Wan) * 100) / 100;
    });

    const spreadPct = Math.round((bizRate - cashYieldPct) * 100) / 100;
    const annualNetCostPer10W = Math.round(100000 * (spreadPct / 100));

    let downAdvice = '';
    if (curRow && curRow.bizLoanWan <= 0) {
      downAdvice = `当前首付下已全额使用公积金（无商贷），闲钱收益率若接近 ${gjjRateOr(input.gjjRate)}% 则不必勉强再加首付。`;
    } else if (spreadPct <= 1.2) {
      downAdvice = `当前商贷利率 ${bizRate}% 与保守理财 ${cashYieldPct}% 利差仅 ${spreadPct}%（每留 10W 现金在手每年净利息差约 ${annualNetCostPer10W.toLocaleString('zh-CN')} 元 ≈ 每月 ${Math.round(annualNetCostPer10W / 12)} 元），优先留足应急现金更划算，不建议掏空家底强加首付。`;
    } else {
      downAdvice = `当前商贷与保守理财利差为 ${spreadPct}%（每多贷 10W 一年净多付约 ${annualNetCostPer10W.toLocaleString('zh-CN')} 元）。在留足半年应急金的前提下，每多放 10W 首付约少付 30 年总利息 ${Math.abs((rows.find((x) => x.downWan === curRow.downWan + 10)?.deltaInterestWan) || 5.2)}W。`;
    }

    return {
      rows,
      spreadPct,
      annualNetCostPer10W,
      downAdvice
    };
  }

  function gjjRateOr(val) {
    return Number(val ?? POLICY.gjjRateFirstOver5) || POLICY.gjjRateFirstOver5;
  }

  return {
    POLICY,
    getGjjPolicyRate,
    getGjjPolicyCap,
    calcGjjAbilityQuota,
    splitLoan,
    monthlyPayment,
    calcLoanSchedule,
    calcTaxesAndCash,
    calcMaxAffordablePrice,
    simulateLoanWithPrepay,
    simulatePlanCashflow,
    evaluateLoanPlans,
    evaluateDownPaymentSensitivity,
    haversineKm
  };
});

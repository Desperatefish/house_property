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
    gjjAbilityFactor: 0.2,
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
   * (男方/本人月缴存基数 + 女方/配偶月缴存基数) × 0.2 × 12 × 实际可贷年限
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
    haversineKm
  };
});

const test = require('node:test');
const assert = require('node:assert/strict');
const np = require('../public/js/nanjing-policy.js');

test('Nanjing policy rates match first and second home rules', () => {
  assert.equal(np.getGjjPolicyRate('first', 30), 2.6);
  assert.equal(np.getGjjPolicyRate('first', 5), 2.1);
  assert.equal(np.getGjjPolicyRate('second', 30), 3.075);
  assert.equal(np.getGjjPolicyRate('second', 5), 2.525);
});

test('GJJ policy cap handles family/single/float/talent ticket', () => {
  assert.equal(np.getGjjPolicyCap({ borrowerType: 'family', boostType: 'none', dealType: '二手房' }).capWan, 100);
  assert.equal(np.getGjjPolicyCap({ borrowerType: 'single', boostType: 'none', dealType: '二手房' }).capWan, 80);
  assert.equal(np.getGjjPolicyCap({ borrowerType: 'family', boostType: 'float20', dealType: '新房' }).capWan, 120);
  assert.equal(np.getGjjPolicyCap({ borrowerType: 'family', boostType: 'stacked40', dealType: '新房' }).capWan, 144);
  assert.equal(np.getGjjPolicyCap({ borrowerType: 'family', boostType: 'talentTicket', dealType: '新房' }).capWan, 200);

  const invalidSecondHand = np.getGjjPolicyCap({ borrowerType: 'family', boostType: 'talentTicket', dealType: '二手房' });
  assert.equal(invalidSecondHand.capWan, 100);
  assert.equal(invalidSecondHand.ticketInvalidForSecondHand, true);
});

test('calcGjjAbilityQuota uses 0.45 repayment ratio formula', () => {
  // 单人基数 10000 * 0.45 * 12 * 30 = 162万
  assert.equal(np.calcGjjAbilityQuota({ base1: 10000, base2: 0, years: 30 }), 162);
  // 夫妻合计 6000 + 3000 = 9000 -> 9000 * 0.45 * 12 * 30 = 145.8万
  assert.equal(np.calcGjjAbilityQuota({ base1: 3000, base2: 6000, years: 30 }), 145.8);
  assert.equal(np.calcGjjAbilityQuota({ base1: 0, base2: 0, years: 30 }), null);
});

test('splitLoan differentiates 15% combo min down vs 20% pure GJJ min down', () => {
  // 200万总价，首付34万 (17%)，申请100万公积金 + 66万商贷 -> 组合贷允许 >=15%
  const combo = np.splitLoan({ price: 200, down: 34, gjjInput: 100, gjjCapWan: 100 });
  assert.equal(combo.isPureGjj, false);
  assert.equal(combo.minDownRatio, 0.15);
  assert.equal(combo.downTooLow, false);
  assert.equal(combo.gjjActual, 100);
  assert.equal(combo.bizLoan, 66);

  // 100万总价，首付18万 (18%)，纯公积金 82万 -> 触发不超过房价80%(80万)且纯公积金最低20%提示
  const pureLow = np.splitLoan({ price: 100, down: 18, gjjInput: 100, gjjCapWan: 100 });
  assert.equal(pureLow.gjjActual, 80);
  assert.equal(pureLow.bizLoan, 2);
  assert.equal(pureLow.gjjCappedBy80, true);

  // 100万总价，首付18万，只申请80万且总价-首付=82万 -> 18%组合贷 ok；若首付18万贷80万总价98万... test pure GJJ 18%
  const exactPureLow = np.splitLoan({ price: 100, down: 18, gjjInput: 82, gjjCapWan: 100 });
  assert.equal(exactPureLow.gjjCappedBy80, true);
  assert.equal(exactPureLow.gjjActual, 80);

  // 120万总价，首付22万(18.3%)，贷款98万，纯公积金100万上限 -> 公积金最多96万(80%)，剩2万商贷
  // 若总价100万，首付20万，纯公积金80万 -> ok
  const pureOk = np.splitLoan({ price: 100, down: 20, gjjInput: 80, gjjCapWan: 100 });
  assert.equal(pureOk.isPureGjj, true);
  assert.equal(pureOk.downTooLow, false);

  // 100万总价，首付14万 -> 低于15%
  const tooLow = np.splitLoan({ price: 100, down: 14, gjjInput: 80, gjjCapWan: 100 });
  assert.equal(tooLow.downTooLow, true);
});

test('calcTaxesAndCash calculates deed tax, VAT 3%, PIT 1%, agent fee and upfront cash', () => {
  // 首套 <= 140平 满五唯一 二手房
  const r1 = np.calcTaxesAndCash({
    price: 200,
    down: 60,
    area: 91,
    deal: '二手房',
    houseOrder: 'first',
    holdingStatus: 'over5unique',
    buyerPaysSellerTax: false,
    agentFeeRate: 0.012
  });
  assert.equal(r1.deedRate, 0.01);
  assert.equal(r1.deedTax, 2);
  assert.equal(r1.agentFee, 2.4);
  assert.equal(r1.sellerTaxTotal, 0);
  assert.equal(r1.totalUpfrontCash, 64.4);

  // 二套 > 140平 不满两年 净得价（买方承担卖方税费）
  const r2 = np.calcTaxesAndCash({
    price: 300,
    down: 90,
    area: 145,
    deal: '二手房',
    houseOrder: 'second',
    holdingStatus: 'under2',
    buyerPaysSellerTax: true,
    agentFeeRate: 0.012,
    subsidyWan: 5
  });
  assert.equal(r2.deedRate, 0.02);
  assert.equal(r2.deedTax, 6);
  assert.equal(r2.vatRate, 0.03);
  assert.equal(r2.pitRate, 0.01);
  assert.equal(r2.sellerTaxTotal, 12);
  assert.equal(r2.buyerPassedThroughTax, 12);
  assert.equal(r2.agentFee, 3.6);
  assert.equal(r2.totalUpfrontCash, 90 + 6 + 3.6 + 12 - 5);
});

test('calcLoanSchedule supports both equal installment and equal principal', () => {
  const m1 = np.calcLoanSchedule({ gjjLoan: 100, bizLoan: 25, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '1' });
  const m2 = np.calcLoanSchedule({ gjjLoan: 100, bizLoan: 25, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '2' });
  assert.ok(m1.totalMonthly > 5000 && m1.totalMonthly < 5200);
  assert.ok(m2.totalMonthly > m1.totalMonthly);
  assert.ok(m2.totalInterest < m1.totalInterest);
  assert.ok(m2.monthlyDecrease > 0);
});

test('calcMaxAffordablePrice estimates maximum house price from down, gjj and monthly budget', () => {
  const res = np.calcMaxAffordablePrice({
    down: 65,
    gjjInput: 100,
    gjjCapWan: 100,
    maxMonthlyYuan: 7500,
    gjjRate: 2.6,
    bizRate: 3.05,
    years: 30
  });
  // 65万首付 + 100万公积金(月供~4003) + 剩余3497元商贷(~82.4万) => 最高约247万
  assert.ok(res.maxPriceWan >= 245 && res.maxPriceWan <= 250);
  assert.equal(res.limitedBy, 'monthly');

  // 首付极少(20万)但月供高(20000) => 受最低首付比例15%上限约束(20/0.15 = 133万)
  const downLimited = np.calcMaxAffordablePrice({
    down: 20,
    gjjInput: 100,
    gjjCapWan: 100,
    maxMonthlyYuan: 20000
  });
  assert.equal(downLimited.limitedBy, 'down');
  assert.equal(downLimited.maxPriceWan, 133);
});

test('simulateLoanWithPrepay matches no-prepay baseline and clears commercial loan early with prepay', () => {
  const base30 = np.calcLoanSchedule({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '1' });
  const simZero = np.simulateLoanWithPrepay({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, annualPrepayWan: 0 });
  assert.ok(Math.abs(simZero.totalInterest - base30.totalInterest) < 5);
  assert.equal(simZero.actualYears, 30);

  const simPrepay = np.simulateLoanWithPrepay({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, annualPrepayWan: 5 });
  assert.ok(simPrepay.bizPayoffYears < 11);
  assert.ok(simPrepay.actualYears < 20);
  assert.ok(simPrepay.totalInterest < simZero.totalInterest - 250000);
});

test('simulatePlanCashflow matches calcLoanSchedule at zero prepay and equalizes total payoff under 100% surplus prepay', () => {
  const b1 = np.calcLoanSchedule({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '1' });
  const s1 = np.simulatePlanCashflow({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '1', prepaySharePct: 0 });
  assert.ok(Math.abs(s1.totalInterest - b1.totalInterest) < 5);

  const b2 = np.calcLoanSchedule({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '2' });
  const s2 = np.simulatePlanCashflow({ gjjLoan: 100, bizLoan: 65, gjjRate: 2.6, bizRate: 3.05, years: 30, method: '2', prepaySharePct: 0 });
  assert.ok(Math.abs(s2.totalInterest - b2.totalInterest) < 5);

  const f30 = np.simulatePlanCashflow({
    gjjLoan: 100, bizLoan: 65, years: 30, method: '1',
    totalAfterTax: 18000, gjjMonthlyInflow: 1770, livingCostMonthly: 9000, prepaySharePct: 100
  });
  const f20 = np.simulatePlanCashflow({
    gjjLoan: 100, bizLoan: 65, years: 20, method: '1',
    totalAfterTax: 18000, gjjMonthlyInflow: 1770, livingCostMonthly: 9000, prepaySharePct: 100
  });
  assert.equal(f30.actualYears, 16);
  assert.equal(f20.actualYears, 16);
  assert.ok(f30.bizPayoffYears < f20.bizPayoffYears);
  assert.ok(Math.abs(f30.totalInterest - f20.totalInterest) < 5000);

  // 验证三种提前还款频率开关：凑满1万就还 < 每半年1次 < 每年1次
  const freqYearly = np.simulatePlanCashflow({
    gjjLoan: 100, bizLoan: 65, years: 30, method: '1',
    totalAfterTax: 18000, gjjMonthlyInflow: 1770, livingCostMonthly: 5000, prepaySharePct: 50, prepayFreq: 'yearly'
  });
  const freqHalf = np.simulatePlanCashflow({
    gjjLoan: 100, bizLoan: 65, years: 30, method: '1',
    totalAfterTax: 18000, gjjMonthlyInflow: 1770, livingCostMonthly: 5000, prepaySharePct: 50, prepayFreq: 'half'
  });
  const freq10k = np.simulatePlanCashflow({
    gjjLoan: 100, bizLoan: 65, years: 30, method: '1',
    totalAfterTax: 18000, gjjMonthlyInflow: 1770, livingCostMonthly: 5000, prepaySharePct: 50, prepayFreq: 'every10k'
  });
  assert.ok(freq10k.totalInterest < freqHalf.totalInterest);
  assert.ok(freqHalf.totalInterest < freqYearly.totalInterest);
});

test('evaluateLoanPlans compares all 4 plans fairly with shared household cashflow', () => {
  // 场景1：夫妻基数合计 6200（30年刚好100.4W封顶100W，25年缩水到83.7W，20年缩水到67W）=> 应推荐 30年等额本息
  const midIncome = np.evaluateLoanPlans({
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    base1: 3500,
    base2: 2700,
    gjjRatio1: 10,
    gjjRatio2: 10,
    afterTax1: 9500,
    afterTax2: 5500,
    prepaySharePct: 0
  });
  assert.equal(midIncome.totalLoanWan, 165);
  assert.equal(midIncome.gjjMonthlyInflow, 1240);
  assert.equal(midIncome.plans.length, 7);
  assert.ok(midIncome.plans.some((p) => p.id === '25y_prin'));
  assert.ok(midIncome.plans.some((p) => p.id === '20y_prin'));
  const mix30 = midIncome.plans.find((p) => p.id === '30y_mix');
  assert.ok(mix30 && mix30.hasMixedMethod);
  assert.equal(midIncome.recommendedId, '30y_eq');

  const p30 = midIncome.plans.find((p) => p.id === '30y_eq');
  const p30p = midIncome.plans.find((p) => p.id === '30y_prin');
  assert.ok(mix30.noPrepayInterestWan < p30.noPrepayInterestWan);
  assert.ok(mix30.noPrepayInterestWan > p30p.noPrepayInterestWan);
  const p25 = midIncome.plans.find((p) => p.id === '25y_eq');
  const p20 = midIncome.plans.find((p) => p.id === '20y_eq');
  assert.equal(p30.gjjLoanWan, 100);
  assert.equal(p25.gjjLoanWan, 83.7);
  assert.equal(p25.gjjLostWan, 16.3);
  assert.equal(p20.gjjLoanWan, 67);
  assert.equal(p20.gjjLostWan, 33);
  assert.equal(p30.netCashMonthly, p30.firstMonthly - 1240);

  // 场景2A：双边月缴存额反推(1000+1000, 税后12000+6000)，若完全不提前还(prepaySharePct=0) => 25年净省14.33W胜出
  const dualNoPrepay = np.evaluateLoanPlans({
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    dualGjj1: 1000,
    dualGjj2: 1000,
    gjjRatio1: 10,
    gjjRatio2: 10,
    afterTax1: 12000,
    afterTax2: 6000,
    livingCostMonthly: 5000,
    prepaySharePct: 0
  });
  assert.equal(dualNoPrepay.baseTotal, 10000);
  assert.equal(dualNoPrepay.gjjMonthlyInflow, 2000);
  assert.equal(dualNoPrepay.recommendedId, '25y_eq');
  assert.equal(dualNoPrepay.plans.find((p) => p.id === '25y_eq').gjjLoanWan, 100);

  // 场景2B：同一夫妻若把 100% 剩余现金流都提前还商贷 => 30年等额本息在同总利息(~39W)下压力最小且最早清商贷，30y_eq 绝对占优
  const dualFair100 = np.evaluateLoanPlans({
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    dualGjj1: 1000,
    dualGjj2: 1000,
    gjjRatio1: 10,
    gjjRatio2: 10,
    afterTax1: 12000,
    afterTax2: 6000,
    livingCostMonthly: 5000,
    prepaySharePct: 100
  });
  assert.equal(dualFair100.recommendedId, '30y_eq');
  assert.ok(dualFair100.plans.every((p) => p.surplusAfterLiving > 0));

  // 场景3：高基数 + 高税后且完全不提前还 => 20年满额100W且净占比轻松，推荐20年省息
  const highIncome = np.evaluateLoanPlans({
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    base1: 15000,
    base2: 12000,
    gjjRatio1: 12,
    gjjRatio2: 12,
    afterTax1: 16000,
    afterTax2: 16000,
    livingCostMonthly: 8000,
    prepaySharePct: 0
  });
  assert.equal(highIncome.recommendedId, '20y_eq');
  assert.equal(highIncome.winner.gjjLoanWan, 100);
});

test('evaluateDownPaymentSensitivity compares down payment levels around 50W cleanly', () => {
  const sens = np.evaluateDownPaymentSensitivity({
    fixedPriceWan: 215,
    downPaymentWan: 50,
    gjjCapMode: 'family:none',
    base1: 10000,
    base2: 8000,
    bizRate: 3.05,
    cashYieldPct: 2.0
  });
  assert.deepEqual(sens.rows.map((r) => r.downWan), [40, 50, 60, 70]);
  assert.equal(sens.spreadPct, 1.05);
  assert.equal(sens.annualNetCostPer10W, 1050);
  const cur = sens.rows.find((r) => r.isCurrent);
  assert.equal(cur.downWan, 50);
  assert.equal(cur.totalLoanWan, 165);
});

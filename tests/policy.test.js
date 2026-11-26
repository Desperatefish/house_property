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

test('calcGjjAbilityQuota uses 0.2 repayment ratio formula', () => {
  // 单人基数 10000 * 0.2 * 12 * 30 = 72万
  assert.equal(np.calcGjjAbilityQuota({ base1: 10000, base2: 0, years: 30 }), 72);
  // 夫妻合计 15000 * 0.2 * 12 * 30 = 108万
  assert.equal(np.calcGjjAbilityQuota({ base1: 9000, base2: 6000, years: 30 }), 108);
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

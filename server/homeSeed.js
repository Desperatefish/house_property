/**
 * @file 极简新家与 215W 组合贷决策看板默认种子数据与阶段字典
 */

const HOME_STAGES = [
  '已付定金',
  '已网签',
  '贷款审批',
  '已放款交房',
  '验房整改',
  '软装微改',
  '已入住'
];

const TASK_PHASES = [
  { id: '1_contract', label: '1. 签约与谈判保底' },
  { id: '2_inspect', label: '2. 验房核查' },
  { id: '3_renovate', label: '3. 微改与软装落地' },
  { id: '4_movein', label: '4. 收尾与备婚入住' }
];

const EXPENSE_BUCKETS = [
  { id: 'soft_pack', label: '软装清单明细' },
  { id: 'tax_fee', label: '税费与办证必缴' },
  { id: 'renovation', label: '微改造（隔音/收纳）' },
  { id: 'appliance', label: '包外家电与生活补配' }
];

function createDefaultLoanConfig() {
  return {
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
}

function createDefaultHomeProfile(propertyId = null) {
  return {
    propertyId,
    communityName: '香港嘉华·嘉宏峰',
    unitCode: '我的新家',
    floorLabel: '低楼层',
    area: 93.91,
    innerArea: 69.4,
    layout: '3室2厅1卫',
    deliveryStatus: '一手精装现房',
    stage: '已付定金',
    totalPackageWan: 215,
    barePriceWan: 215,
    parkingPriceWan: 0,
    softPackPriceWan: 0,
    houseDepositWan: 0,
    parkingDepositWan: 0,
    downPaymentWan: 50,
    parkingCode: '',
    parkingType: '',
    parkingLocationNote: '',
    evChargerOk: '待确认',
    parkingFeeNote: '',
    targetMoveIn: '',
    notes: '南京南站现房，固定房屋总价 215W，婚后办理公积金组合贷。',
    loanConfig: createDefaultLoanConfig()
  };
}

const DEFAULT_HOME_TASKS = [
  // 阶段 1：签约与谈判保底
  {
    phase: '1_contract',
    category: '签约前保底',
    title: '复核认购书原件：确认定金条款、签约期限及车位/软装包书面绑定关系',
    priority: 'high',
    done: 0,
    notes: '重点看定金是否对应具体合同条款、以及延迟签约违约界定'
  },
  {
    phase: '1_contract',
    category: '二次协商',
    title: '借未网签窗口再磨尾盘权益：争取免物业费、软装升级或实用大牌家电',
    priority: 'high',
    done: 0,
    notes: '对照同盘近期成交，尽量争取额外补偿'
  },
  {
    phase: '1_contract',
    category: '车位确认',
    title: '地库实勘并锁定车位：核实独立产权、近电梯口、避开柱墙及可装充电桩',
    priority: 'high',
    done: 0,
    notes: '把车位编号和产权性质（非人防）白纸黑字写进协议'
  },
  {
    phase: '1_contract',
    category: '软装清单',
    title: '索要软装升级书面清单：落死品牌、型号、尺寸规格与交付时间防缩水',
    priority: 'high',
    done: 0,
    notes: '淘汰华而不实摆件，优先换成空调/冰箱/洗衣机或定制收纳柜'
  },
  {
    phase: '1_contract',
    category: '资金按揭',
    title: '对齐贷款与首付现金流：确认215W住宅按揭基数、定金抵扣及契税节点',
    priority: 'normal',
    done: 0,
    notes: '同步核实分项付款时间节点'
  },
  {
    phase: '1_contract',
    category: '网签办贷',
    title: '完成正式《商品房买卖合同》网签备案及公积金/商贷面签放款',
    priority: 'normal',
    done: 0,
    notes: ''
  },

  // 阶段 2：低楼层专项验房排雷
  {
    phase: '2_inspect',
    category: '噪音实测',
    title: '晚高峰关窗实测：站在客厅和卧室感受主干道车流噪音表现',
    priority: 'high',
    done: 0,
    notes: '据此决定是否需要加装内开夹胶隔音窗或加厚隔音帘'
  },
  {
    phase: '2_inspect',
    category: '商业设备排查',
    title: '排查楼下商业屋顶设备：检查空调外机、排风烟道与电梯井低频震动',
    priority: 'high',
    done: 0,
    notes: '白天商业营业时段实听是否存在持续嗡鸣'
  },
  {
    phase: '2_inspect',
    category: '排水管井',
    title: '检查低楼层排水防反水与立管隔音：试放水看下水速度，摸查立管隔音棉包裹',
    priority: 'high',
    done: 0,
    notes: '低楼层接近立管转换层/底部，冲水声与防返溢务必重点核查'
  },
  {
    phase: '2_inspect',
    category: '门窗防水',
    title: '检查外窗密封胶条、五金锁闭与窗台墙角是否存在渗水返潮痕迹',
    priority: 'normal',
    done: 0,
    notes: '现房可重点查看雨后外墙窗框边是否有发霉或水渍'
  },
  {
    phase: '2_inspect',
    category: '精装基础验房',
    title: '全屋空鼓排查、强弱电跳闸/相位测试、中央空调/新风/地暖试运行',
    priority: 'normal',
    done: 0,
    notes: '记录精装整改问题并拍照留档，督促物业/工程部维修闭环'
  },
  {
    phase: '2_inspect',
    category: '精准复尺',
    title: '全屋净尺寸复尺：核实约69㎡套内各墙面长宽，确认衣柜/床/冰箱预留位',
    priority: 'normal',
    done: 0,
    notes: ''
  },

  // 阶段 3：微改与软装落地
  {
    phase: '3_renovate',
    category: '软装验收',
    title: '软装包分批进场核销：按书面清单逐项核对品牌型号与安装细节',
    priority: 'high',
    done: 0,
    notes: ''
  },
  {
    phase: '3_renovate',
    category: '隔音与遮光',
    title: '落地隔音强化方案：更换升级密封条 / 高克重遮光隔音帘或局部隔音窗',
    priority: 'normal',
    done: 0,
    notes: ''
  },
  {
    phase: '3_renovate',
    category: '空间收纳',
    title: '规划小三房极致收纳与卫浴干湿分离细节，弥补73.88%得房率紧凑感',
    priority: 'normal',
    done: 0,
    notes: '玄关、餐边、主客卧尽量做顶天立地定制柜'
  },

  // 阶段 4：收尾与备婚入住
  {
    phase: '4_movein',
    category: '交接开通',
    title: '办理物业正式交接、水电燃气过户开通、宽带安装与地库车牌识别录入',
    priority: 'normal',
    done: 0,
    notes: ''
  },
  {
    phase: '4_movein',
    category: '散味入住',
    title: '全屋精细开荒保洁、空气质量检测（甲醛/TVOC）达标后安排入住',
    priority: 'normal',
    done: 0,
    notes: ''
  }
];

const DEFAULT_HOME_EXPENSES = [
  {
    bucket: 'soft_pack',
    name: '客餐厅及卧室软装家具包（待落品牌清单）',
    spec: '软装预算拆分项',
    contractAmount: 30000,
    marketValue: 18000,
    actualPaid: 0,
    status: 'planned',
    notes: '拿到销售书面明细后，建议把具体件数、品牌与实际估值逐条拆开核对'
  },
  {
    bucket: 'soft_pack',
    name: '配套家电及窗帘灯具包（待落型号清单）',
    spec: '软装预算拆分项',
    contractAmount: 20000,
    marketValue: 12000,
    actualPaid: 0,
    status: 'planned',
    notes: '尽量置换或锁定一线刚需大件，压实实际购买力'
  },
  {
    bucket: 'tax_fee',
    name: '首套契税估算（按215W裸房×1%）',
    spec: '≤140㎡ 首套契税 1%',
    contractAmount: 21500,
    marketValue: 21500,
    actualPaid: 0,
    status: 'planned',
    notes: '车位契税通常另按当地标准征收，最终以税务核税单为准'
  },
  {
    bucket: 'tax_fee',
    name: '公共维修基金及权证办理杂费预留',
    spec: '93.91㎡ 有电梯住宅估算',
    contractAmount: 12000,
    marketValue: 12000,
    actualPaid: 0,
    status: 'planned',
    notes: '交房办证前缴纳，实际按南京电梯住宅标准实缴'
  },
  {
    bucket: 'renovation',
    name: '隔音优化（窗密封升级 / 隔音帘或加装窗预留）',
    spec: '针对主干道与商业顶降噪',
    contractAmount: 6000,
    marketValue: 6000,
    actualPaid: 0,
    status: 'planned',
    notes: '先验房实测后再决定花几百改密封+帘，还是几千加内开隔音窗'
  },
  {
    bucket: 'renovation',
    name: '全屋收纳补充定制与立管隔音局部微改',
    spec: '玄关/阳台/主客卧收纳补足',
    contractAmount: 15000,
    marketValue: 15000,
    actualPaid: 0,
    status: 'planned',
    notes: '若软装包内已含部分定制柜，可相应下调此预算'
  },
  {
    bucket: 'appliance',
    name: '软装包外自购刚需家电补配预留',
    spec: '如洗烘一体/净水器/电视/扫地机等',
    contractAmount: 12000,
    marketValue: 12000,
    actualPaid: 0,
    status: 'planned',
    notes: '等软装包正式清单确认后再补齐缺口'
  }
];

module.exports = {
  HOME_STAGES,
  TASK_PHASES,
  EXPENSE_BUCKETS,
  createDefaultLoanConfig,
  createDefaultHomeProfile,
  DEFAULT_HOME_TASKS,
  DEFAULT_HOME_EXPENSES
};

const { haversineKm } = require('../public/js/nanjing-policy');

/**
 * 南京核心购房板块定义（GCJ-02 坐标系近似中心与覆盖半径）
 * 用于：1) 结合高德逆地理结果把商圈/街道归并成买房圈常用「片区」名；2) 无高德 Key 时纯离线坐标/关键词判定。
 */
const NANJING_PLATES = [
  // 江宁区核心板块
  {
    id: 'jn-baijiahu',
    district: '江宁区',
    plate: '百家湖',
    lng: 118.818,
    lat: 31.936,
    radiusKm: 2.2,
    keywords: ['百家湖', '胜太路', '小龙湾', '天元西路', '景枫', '金鹰', '太阳城', '21世纪']
  },
  {
    id: 'jn-jiulonghu',
    district: '江宁区',
    plate: '九龙湖',
    lng: 118.827,
    lat: 31.915,
    radiusKm: 2.8,
    keywords: ['九龙湖', '诚信大道', '东大九龙湖', '九龙湖南', '苏源大道', '清水亭', '万科翡翠公园', '保利中央公园', '新城玖珑湖', '中冶天城', '殷富街']
  },
  {
    id: 'jn-shangqinhuai',
    district: '江宁区',
    plate: '上秦淮',
    lng: 118.831,
    lat: 31.858,
    radiusKm: 3.0,
    keywords: ['上秦淮', '秣周东路', '和风路', '砂之船', '未来科技城', '吉印大道']
  },
  {
    id: 'jn-zhushan',
    district: '江宁区',
    plate: '科学园',
    lng: 118.852,
    lat: 31.931,
    radiusKm: 2.6,
    keywords: ['科学园', '竹山路', '天印大道', '龙眠大道', '格致路', '都会四季', '云逸都荟', '科宁路']
  },
  {
    id: 'jn-dongshan',
    district: '江宁区',
    plate: '东山镇',
    lng: 118.848,
    lat: 31.958,
    radiusKm: 2.7,
    keywords: ['东山', '上元大街', '上元中学', '文靖路', '新亭路', '东山香樟园', '天佑路', '科宁路']
  },
  {
    id: 'jn-chalukou',
    district: '江宁区',
    plate: '岔路口',
    // 双龙大道与宏运大道交叉口一带。不要用整条宏运大道/双龙大道做关键词，那两条路跨了南站和九龙湖。
    lng: 118.836,
    lat: 31.957,
    radiusKm: 1.6,
    keywords: ['岔路口', '明发广场', '胜太西路']
  },
  {
    id: 'jn-shangfang',
    district: '江宁区',
    plate: '青龙山国际新城',
    // 贝壳把这片标成青龙山国际新城，不单列上坊。半径不要盖到东山镇。
    lng: 118.89,
    lat: 31.962,
    radiusKm: 2.0,
    keywords: ['上坊', '青龙山国际新城', '武成路', '石麟路']
  },
  {
    id: 'jn-daxuecheng',
    district: '江宁区',
    plate: '江宁大学城',
    lng: 118.887,
    lat: 31.871,
    radiusKm: 3.2,
    keywords: ['江宁大学城', '方山', '南京交院', '中国药科大学', '弘景大道', '文鼎广场']
  },
  {
    id: 'jn-zhengfang',
    district: '江宁区',
    plate: '正方新城',
    lng: 118.812,
    lat: 31.852,
    radiusKm: 2.8,
    keywords: ['正方新城', '正方中路']
  },
  {
    id: 'jn-binjiang',
    district: '江宁区',
    plate: '江宁滨江',
    lng: 118.586,
    lat: 31.858,
    radiusKm: 4.5,
    keywords: ['江宁滨江', '滨江开发区', '景明大街']
  },
  {
    id: 'jn-lukou',
    district: '江宁区',
    plate: '禄口',
    lng: 118.895,
    lat: 31.735,
    radiusKm: 5.0,
    keywords: ['禄口', '翔宇路']
  },
  {
    id: 'jn-tangshan',
    district: '江宁区',
    plate: '汤山',
    lng: 119.045,
    lat: 32.046,
    radiusKm: 5.0,
    keywords: ['汤山']
  },

  // 主城及周边热门板块
  {
    id: 'nj-nanzhan',
    district: '雨花台区',
    plate: '南京南站',
    // 南广场过了宏运大道就进江宁（农花路、嘉宏峰）。行政区可以是江宁，贝壳板块是南京南站，不是岔路口。
    lng: 118.802,
    lat: 31.981,
    radiusKm: 3.2,
    keywords: ['南京南站', '南部新城', '大校场', '花神庙', '卡子门', '大明路', '明发商业广场', '农花路', '嘉宏峰']
  },
  {
    id: 'yh-ruanjiangu',
    district: '雨花台区',
    plate: '软件谷',
    lng: 118.753,
    lat: 31.976,
    radiusKm: 3.2,
    keywords: ['软件谷', '天隆寺', '安德门', '小行', '铁心桥', '楚翘城', '软件大道']
  },
  {
    id: 'yh-banqiao',
    district: '雨花台区',
    plate: '板桥/两桥',
    lng: 118.698,
    lat: 31.941,
    radiusKm: 4.0,
    keywords: ['板桥', '西善桥', '岱山', '梅山']
  },
  {
    id: 'jy-hexinan',
    district: '建邺区',
    plate: '河西南',
    lng: 118.716,
    lat: 31.981,
    radiusKm: 2.6,
    keywords: ['河西南', '鱼嘴', '螺塘路', '吴侯街', '青奥村']
  },
  {
    id: 'jy-heximid',
    district: '建邺区',
    plate: '河西中',
    lng: 118.732,
    lat: 32.012,
    radiusKm: 2.5,
    keywords: ['河西中', '元通', '奥体', '兴隆大街', '雨润大街']
  },
  {
    id: 'jy-hexinorth',
    district: '建邺区',
    plate: '河西北/龙江',
    lng: 118.738,
    lat: 32.045,
    radiusKm: 2.8,
    keywords: ['河西北', '龙江', '江东门', '集庆门', '清凉门']
  },
  {
    id: 'nj-center',
    district: '鼓楼区',
    plate: '新街口/城中',
    lng: 118.784,
    lat: 32.042,
    radiusKm: 3.3,
    keywords: ['新街口', '鼓楼', '夫子庙', '珠江路', '大行宫', '上海路', '常府街', '张府园']
  },
  {
    id: 'qx-yanzi',
    district: '栖霞区',
    plate: '迈皋桥/燕子矶',
    lng: 118.815,
    lat: 32.118,
    radiusKm: 3.8,
    keywords: ['迈皋桥', '燕子矶', '晓庄', '万寿']
  },
  {
    id: 'qx-xianlin',
    district: '栖霞区',
    plate: '仙林',
    lng: 118.916,
    lat: 32.099,
    radiusKm: 4.5,
    keywords: ['仙林', '羊山公园', '仙鹤门', '学则路', '经天路']
  },
  {
    id: 'jn-qilin',
    district: '江宁区',
    plate: '紫东/麒麟',
    lng: 118.926,
    lat: 32.029,
    radiusKm: 3.5,
    keywords: ['麒麟', '马群', '百水桥', '东流']
  },
  {
    id: 'jb-core',
    district: '浦口区',
    plate: '江北核心区',
    lng: 118.705,
    lat: 32.072,
    radiusKm: 4.2,
    keywords: ['江北核心区', '中央商务区', '临江', '浦口万汇城', '顶山']
  },
  {
    id: 'jb-qiaobei',
    district: '浦口区',
    plate: '江北桥北/高新',
    lng: 118.732,
    lat: 32.142,
    radiusKm: 4.2,
    keywords: ['桥北', '柳洲东路', '天润城', '泰冯路', '江北高新']
  }
];

// 无高德 Key 时的本地常见地标/小区兜底索引（GCJ-02 近似坐标）
const NANJING_LANDMARKS = [
  { name: '万科翡翠公园', address: '南京市江宁区双龙大道1699号', district: '江宁区', plate: '九龙湖', lng: 118.8272, lat: 31.9204 },
  { name: '保利中央公园', address: '南京市江宁区长亭街59号', district: '江宁区', plate: '九龙湖', lng: 118.8361, lat: 31.9255 },
  { name: '新城玖珑湖', address: '南京市江宁区双龙大道诚信大道交汇处', district: '江宁区', plate: '九龙湖', lng: 118.8285, lat: 31.9067 },
  { name: '中冶天城', address: '南京市江宁区殷富街375号', district: '江宁区', plate: '九龙湖', lng: 118.8174, lat: 31.9248 },
  { name: '上元中学', address: '南京市江宁区天印大道701号', district: '江宁区', plate: '东山镇', lng: 118.8597, lat: 31.9608 },
  { name: '青龙山国际新城', address: '南京市江宁区上坊片区', district: '江宁区', plate: '青龙山国际新城', lng: 118.8980, lat: 31.9680 },
  { name: '天佑路小学附近', address: '南京市江宁区天佑路', district: '江宁区', plate: '东山镇', lng: 118.8495, lat: 31.9552 },
  { name: '科宁路附近', address: '南京市江宁区科宁路', district: '江宁区', plate: '东山镇', lng: 118.8548, lat: 31.9516 },
  { name: '九龙湖地铁站', address: '南京市江宁区双龙大道九龙湖站', district: '江宁区', plate: '九龙湖', lng: 118.8235, lat: 31.9165 },
  { name: '诚信大道地铁站', address: '南京市江宁区诚信大道站', district: '江宁区', plate: '九龙湖', lng: 118.8286, lat: 31.9278 },
  { name: '百家湖地铁站', address: '南京市江宁区双龙大道百家湖站', district: '江宁区', plate: '百家湖', lng: 118.8158, lat: 31.9339 },
  { name: '竹山路地铁站', address: '南京市江宁区竹山路站', district: '江宁区', plate: '科学园', lng: 118.8406, lat: 31.9336 },
  { name: '东山地铁站', address: '南京市江宁区东山站', district: '江宁区', plate: '东山镇', lng: 118.8386, lat: 31.9556 },
  { name: '上秦淮西地铁站', address: '南京市江宁区上秦淮西站', district: '江宁区', plate: '上秦淮', lng: 118.8313, lat: 31.8521 },
  { name: '南京南站', address: '南京市雨花台区玉兰路98号', district: '雨花台区', plate: '南京南站', lng: 118.7931, lat: 31.9707 },
  { name: '中国南京软件谷', address: '南京市雨花台区软件大道', district: '雨花台区', plate: '软件谷', lng: 118.7503, lat: 31.9743 },
  { name: '河西奥体/元通', address: '南京市建邺区江东中路', district: '建邺区', plate: '河西中', lng: 118.7225, lat: 31.9990 },
  { name: '新街口', address: '南京市鼓楼/秦淮区新街口商圈', district: '鼓楼区', plate: '新街口/城中', lng: 118.7841, lat: 32.0418 },
  { name: '仙林大学城', address: '南京市栖霞区仙林大道', district: '栖霞区', plate: '仙林', lng: 118.9100, lat: 32.1000 },
  { name: '江北核心区', address: '南京市浦口区定山大街', district: '浦口区', plate: '江北核心区', lng: 118.7050, lat: 32.0720 }
];

function resolvePlate({
  lng = null,
  lat = null,
  district = '',
  township = '',
  businessAreas = [],
  name = '',
  metro = '',
  address = ''
} = {}) {
  const cleanDistrict = (district || '').trim();
  const cleanTownship = (township || '').trim();
  const areas = Array.isArray(businessAreas)
    ? businessAreas.map((a) => (typeof a === 'string' ? a : a?.name || '')).filter(Boolean)
    : [];

  const textCorpus = `${name} ${metro} ${address} ${cleanTownship} ${areas.join(' ')}`;

  // 1. 若有合法经纬度，先通过范围半径/距离匹配板块
  const numLng = Number(lng);
  const numLat = Number(lat);
  if (Number.isFinite(numLng) && Number.isFinite(numLat) && numLng > 100 && numLat > 20) {
    let bestInRadius = null;
    let bestScore = Infinity;
    let nearestAny = null;
    let nearestKm = Infinity;

    for (const p of NANJING_PLATES) {
      const km = haversineKm(numLat, numLng, p.lat, p.lng);
      if (km === null) continue;
      if (km < nearestKm) {
        nearestKm = km;
        nearestAny = p;
      }
      if (km <= p.radiusKm) {
        // 用到圆心的相对距离，不按行政区加分。南站南侧在江宁，加分会把它错判成岔路口。
        const score = km / p.radiusKm;
        if (score < bestScore) {
          bestScore = score;
          bestInRadius = p;
        }
      }
    }

    if (bestInRadius) {
      return {
        district: cleanDistrict || bestInRadius.district,
        plate: bestInRadius.plate,
        confidence: 'high'
      };
    }

    if (nearestAny && nearestKm <= 6) {
      return {
        district: cleanDistrict || nearestAny.district,
        plate: nearestAny.plate,
        confidence: 'medium'
      };
    }

    return {
      district: cleanDistrict || '',
      plate: areas[0] || cleanTownship.replace(/(街道|镇)$/, '') || '',
      confidence: areas.length || cleanTownship ? 'low' : 'none'
    };
  }

  // 2. 无坐标时按名称/地铁/地址关键词兜底
  for (const p of NANJING_PLATES) {
    if (p.keywords.some((kw) => textCorpus.includes(kw))) {
      return {
        district: cleanDistrict || p.district,
        plate: p.plate,
        confidence: 'keyword'
      };
    }
  }

  return {
    district: cleanDistrict,
    plate: areas[0] || cleanTownship.replace(/(街道|镇)$/, '') || '',
    confidence: 'none'
  };
}

function searchFallbackPlaces(query = '') {
  const q = String(query || '').trim();
  if (!q) return NANJING_LANDMARKS.slice(0, 8);
  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = NANJING_LANDMARKS.map((item) => {
    const hay = `${item.name} ${item.address} ${item.plate} ${item.district}`;
    let score = 0;
    for (const t of tokens) {
      if (item.name.includes(t)) score += 3;
      else if (hay.includes(t)) score += 1;
    }
    return { item, score };
  })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((x) => ({ ...x.item, source: 'offline-landmark' }));

  return scored.slice(0, 8);
}

module.exports = {
  NANJING_PLATES,
  NANJING_LANDMARKS,
  resolvePlate,
  searchFallbackPlaces,
  haversineKm
};

const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePlate, searchFallbackPlaces, haversineKm } = require('../server/nanjingPlates');
const { cleanMetroLines, parseMetroStationName, isNanjingPoi, weekdayNineAm } = require('../server/amap');

test('resolvePlate classifies Jiangning core coordinates accurately', () => {
  // 万科翡翠公园坐标 -> 江宁区 · 九龙湖
  const jlh = resolvePlate({ lng: 118.8272, lat: 31.9204, district: '江宁区' });
  assert.equal(jlh.district, '江宁区');
  assert.equal(jlh.plate, '九龙湖');

  // 上元中学坐标 -> 江宁区 · 东山镇（贝壳叫东山镇，不叫东山）
  const ds = resolvePlate({ lng: 118.8597, lat: 31.9608, district: '江宁区' });
  assert.equal(ds.district, '江宁区');
  assert.equal(ds.plate, '东山镇');

  // 百家湖站 -> 江宁区 · 百家湖
  const bjh = resolvePlate({ lng: 118.8158, lat: 31.9339 });
  assert.equal(bjh.district, '江宁区');
  assert.equal(bjh.plate, '百家湖');

  // 东城金茂悦一带，贝壳板块是青龙山国际新城。
  const sf = resolvePlate({ lng: 118.890709, lat: 31.965112, district: '江宁区', name: '东城金茂悦2期（青龙山国际新城）' });
  assert.equal(sf.district, '江宁区');
  assert.equal(sf.plate, '青龙山国际新城');
});

test('嘉宏峰在南站南侧，行政区是江宁，板块按贝壳算南京南站', () => {
  const r = resolvePlate({
    lng: 118.79281,
    lat: 31.960322,
    district: '江宁区',
    address: '江宁区宏运大道与农花路交汇处'
  });
  assert.equal(r.plate, '南京南站');
  assert.equal(r.district, '江宁区');
});

test('岔路口交叉口本身仍判为岔路口', () => {
  const r = resolvePlate({ lng: 118.836, lat: 31.957, district: '江宁区' });
  assert.equal(r.plate, '岔路口');
  assert.equal(r.district, '江宁区');
});

test('isNanjingPoi drops POIs outside Nanjing', () => {
  assert.equal(isNanjingPoi(
    { cityname: '马鞍山市', adname: '花山区' },
    { lng: 118.507, lat: 31.67 }
  ), false);
  assert.equal(isNanjingPoi(
    { cityname: '南京市', adname: '江宁区' },
    { lng: 118.79281, lat: 31.960322 }
  ), true);
  assert.equal(isNanjingPoi(
    { cityname: '南京市', adname: '江宁区' },
    { lng: 117.2, lat: 31.8 }
  ), false);
});

test('resolvePlate falls back to keyword matching without coordinates', () => {
  const byKw = resolvePlate({ name: '新城玖珑湖', metro: '3/5号线 诚信大道站' });
  assert.equal(byKw.district, '江宁区');
  assert.equal(byKw.plate, '九龙湖');
});

test('searchFallbackPlaces finds built-in Nanjing landmarks', () => {
  const res = searchFallbackPlaces('翡翠公园');
  assert.ok(res.length >= 1);
  assert.equal(res[0].name, '万科翡翠公园');
  assert.equal(res[0].plate, '九龙湖');
});

test('haversineKm computes reasonable distance between Jiulonghu and Xinjiekou', () => {
  const km = haversineKm(31.9204, 118.8272, 32.0418, 118.7841);
  assert.ok(km > 12 && km < 16);
});

test('metro parsing filters out planned lines and normalizes exit names', () => {
  assert.equal(cleanMetroLines('(规划)13号线;1号线'), '1号线');
  assert.equal(cleanMetroLines('3号线;5号线'), '3号线/5号线');
  assert.deepEqual(parseMetroStationName('九龙湖地铁站2号口'), { station: '九龙湖站', exit: '2号口' });
  assert.deepEqual(parseMetroStationName('诚信大道(地铁站)'), { station: '诚信大道站', exit: '' });
});

test('transit departure is the next Nanjing weekday at 09:00', () => {
  assert.deepEqual(weekdayNineAm(new Date('2026-12-11T23:30:00+08:00')), { date: '2026-12-11', time: '09:00' });
  assert.deepEqual(weekdayNineAm(new Date('2026-12-12T15:00:00+08:00')), { date: '2026-12-14', time: '09:00' });
  assert.deepEqual(weekdayNineAm(new Date('2026-12-13T09:00:00+08:00')), { date: '2026-12-14', time: '09:00' });
});

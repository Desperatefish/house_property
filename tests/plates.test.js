const test = require('node:test');
const assert = require('node:assert/strict');
const { resolvePlate, searchFallbackPlaces, haversineKm } = require('../server/nanjingPlates');
const { cleanMetroLines, parseMetroStationName } = require('../server/amap');

test('resolvePlate classifies Jiangning core coordinates accurately', () => {
  // 万科翡翠公园坐标 -> 江宁区 · 九龙湖
  const jlh = resolvePlate({ lng: 118.8272, lat: 31.9204, district: '江宁区' });
  assert.equal(jlh.district, '江宁区');
  assert.equal(jlh.plate, '九龙湖');

  // 上元中学坐标 -> 江宁区 · 东山
  const ds = resolvePlate({ lng: 118.8597, lat: 31.9608, district: '江宁区' });
  assert.equal(ds.district, '江宁区');
  assert.equal(ds.plate, '东山');

  // 百家湖站 -> 江宁区 · 百家湖
  const bjh = resolvePlate({ lng: 118.8158, lat: 31.9339 });
  assert.equal(bjh.district, '江宁区');
  assert.equal(bjh.plate, '百家湖');

  // 青龙山国际新城 -> 江宁区 · 青龙山国际新城
  const qls = resolvePlate({ lng: 118.898, lat: 31.968 });
  assert.equal(qls.plate, '青龙山国际新城');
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

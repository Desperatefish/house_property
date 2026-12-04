const test = require('node:test');
const assert = require('node:assert/strict');
const {
  parseCommunityRegion,
  isCommunityUrl,
  communitiesFromSug,
  matchCommunity,
  withCommunityFallback
} = require('../server/beike');

test('parseCommunityRegion reads Beike plate and district', () => {
  assert.deepEqual(
    parseCommunityRegion('(悦山名邸) 青龙山国际新城 江宁区'),
    { plate: '青龙山国际新城', district: '江宁区' }
  );
  assert.deepEqual(
    parseCommunityRegion('(香港嘉华嘉宏峰,嘉华丰) 南京南站 江宁区'),
    { plate: '南京南站', district: '江宁区' }
  );
  assert.deepEqual(parseCommunityRegion(' 九龙湖 江宁区'), { plate: '九龙湖', district: '江宁区' });
  assert.equal(parseCommunityRegion(' '), null);
  assert.equal(parseCommunityRegion('雨花台区/江宁区'), null);
});

test('communitiesFromSug keeps only community cards', () => {
  const rows = communitiesFromSug({
    data: {
      result: [
        { text: '东城金茂悦', region: ' ', url: '/xiaoqu/sq1420037818086123/' },
        { text: '东城金茂悦', region: '(悦山名邸) 青龙山国际新城 江宁区', url: '/xiaoqu/c1413122315496888/' },
        { text: '岔路口', region: '雨花台区/江宁区', url: '/xiaoqu/chalukou1/' },
        { text: '九龙湖站', region: '3号线', url: '/ershoufang/li99666695s99667889/' }
      ]
    }
  });
  assert.deepEqual(rows, [{ name: '东城金茂悦', plate: '青龙山国际新城', district: '江宁区' }]);
  assert.equal(isCommunityUrl('/xiaoqu/c1413122315496888/'), true);
  assert.equal(isCommunityUrl('/xiaoqu/chalukou1/'), false);
});

test('withCommunityFallback keeps coordinate hits and otherwise uses Beike cards', () => {
  const communities = [
    { name: '东城金茂悦', plate: '青龙山国际新城', district: '江宁区' },
    { name: '东城金茂悦', plate: '青龙山国际新城', district: '江宁区' }
  ];
  const located = [{ name: '东城金茂悦', plate: '青龙山国际新城', lng: 118.89, lat: 31.96 }];
  assert.equal(withCommunityFallback(located, communities), located);
  const fallback = withCommunityFallback([], communities);
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].plate, '青龙山国际新城');
  assert.equal(fallback[0].district, '江宁区');
  assert.equal(fallback[0].lng, null);
});

test('matchCommunity does not guess when one name hits two plates', () => {
  const communities = [
    { name: '示例东园', plate: '九龙湖', district: '江宁区' },
    { name: '示例西园', plate: '百家湖', district: '江宁区' }
  ];
  assert.equal(matchCommunity(communities, '示例', '示例'), null);
  assert.deepEqual(
    matchCommunity(
      [
        { name: '东城金茂悦2期', plate: '青龙山国际新城', district: '江宁区' },
        { name: '东城金茂悦', plate: '青龙山国际新城', district: '江宁区' }
      ],
      '东城金茂悦2期（青龙山国际新城）',
      '东城金茂悦'
    ),
    { plate: '青龙山国际新城', district: '江宁区' }
  );
});

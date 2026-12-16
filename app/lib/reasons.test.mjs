// 문장 틀 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  man, manShort, hourText, hmText, clockText, lasttrainLine, lastOrderHm, eventLine, signalPush, restLine, diffLine,
} from './reasons.mjs';
import { computeSignalV2 } from './signal.mjs';
import fx from './fixtures/signal-cases.json' with { type: 'json' };

test('만 원 글', () => {
  assert.equal(man(218161), '21.8만');
  assert.equal(man(60000), '6만');
  assert.equal(man(-16125), '−1.6만');
  assert.equal(man(8875), '0.9만');
  assert.equal(manShort(81805), '+8만');
  assert.equal(manShort(-16125), '−2만');
  assert.equal(manShort(8875), '+0.9만');
});

test('시각 글', () => {
  assert.equal(hourText(22), '밤 10시');
  assert.equal(hourText(23), '밤 11시');
  assert.equal(hourText(24), '밤 12시');
  assert.equal(hourText(25), '새벽 1시');
  assert.equal(hmText('22:00'), '밤 10시');
  assert.equal(hmText('01:30'), '새벽 1시 30분');
  assert.equal(clockText('24:22'), '0:22');
});

test('막차 줄 — 24:22 → 라스트오더 23:50', () => {
  assert.equal(lastOrderHm('24:22'), '23:50');
  const line = lasttrainLine({ lasttrain: { station: '성수', line: '2호선', hub: '신도림', t: '24:22', sat: false }, night06share: 0.27, dow: '금' });
  assert.match(line, /라스트오더 23:50/);
  assert.equal(line, '성수역(2호선) 신도림까지 막차 0:22 · 라스트오더 23:50 추천(가정)');
});

test('막차 줄 — 0시 뒤 매출 40% 넘음 · 토요일', () => {
  const line = lasttrainLine({ lasttrain: { station: '건대입구역', hub: '신도림', t: '23:40', sat: true }, night06share: 0.4966, dow: '토' });
  assert.equal(line, '건대입구역 신도림까지 막차 23:40 · 라스트오더 23:10 추천(가정) · 토요일은 막차가 약 1시간 빨라요 · 막차 뒤에도 손님이 있는 골목이에요(0시 뒤 매출이 21~24시의 50% · 2025)');
  assert.equal(lasttrainLine({ lasttrain: null, night06share: 0.1 }), null);
});

test('행사 줄 — 2km 밖 · 저녁 7시 전 끝나면 빼요', () => {
  assert.equal(eventLine([{ title: '낮 행사', end_hm: '18:00', dist_km: 0.5 }, { title: '먼 행사', end_hm: '22:00', dist_km: 3 }]), null);
  assert.equal(eventLine([{ title: '성수 밤 장터', end_hm: '22:30', dist_km: 0.4 }]), '성수 밤 장터 밤 10시 30분 끝 · 2km 안(400m) · 곱하지 않아요');
});

test('알림 글 — 초록', () => {
  const r = computeSignalV2({
    store: fx.stores.hof, base: fx.base.hof_fri, r: 1.362, owner: null, index: fx.index.same,
    weather: fx.weather.clear, events: [], dow: '금', date: '2026-12-18',
  });
  const p = signalPush(r);
  assert.equal(p.title, '오늘 밤 신호 · 초록 · 밤 11시까지 여세요');
  assert.equal(p.body, '+8만 원(어림) · 평소 금요일과 비슷');
  const p2 = signalPush(r, { lit: 7, area: '성수역' });
  assert.equal(p2.body, '+8만 원(어림) · 평소 금요일과 비슷 · 성수역 골목 오늘 7곳 열 예정');
});

test('알림 글 — 빨강 · 비 · 회색', () => {
  const red = computeSignalV2({
    store: fx.stores.hansik, base: fx.base.hansik_fri, r: 1.09, owner: null, index: fx.index.no_record,
    weather: { rainOrSnow21_23: true, tempMin: 3 }, events: [], dow: '목', date: '2026-12-17',
  });
  const p = signalPush(red);
  assert.equal(p.title, '오늘 밤 신호 · 빨강 · 연장하지 마세요');
  assert.equal(p.body, '−2만 원(어림) · 평소 목요일 기준 · 비 · 눈 예보');
  const grey = computeSignalV2({ store: fx.stores.hof, base: fx.base.hof_fri, r: 1.362, owner: { close_h: 25 }, dow: '금' });
  assert.equal(signalPush(grey).title, '오늘 밤 신호 · 회색 · 계산 못 해요');
});

test('쉬어요 줄', () => {
  assert.equal(restLine({ close_h: 22, signal: 'red' }), '오늘은 평소대로 밤 10시에 닫아요 · 오늘 신호도 빨강이에요 · 신호를 보고 정한 밤으로 셌어요');
  assert.equal(restLine({ close_h: 24, signal: 'green' }), '오늘은 평소대로 밤 12시에 닫아요 · 신호를 보고 정한 밤으로 셌어요');
});

test('차이 줄', () => {
  assert.equal(diffLine({ I: { mode: 'forecast', raw: 0.92 }, dow: '목' }), '골목 사람이 평소 목요일보다 −8%');
  assert.equal(diffLine({ I: { mode: 'none', raw: null }, dow: '토' }), '평소 토요일 기준');
});

// 12/15 고침: 라스트오더 = min(연장 마감 − 30분, 막차 − 30분) · 5분 단위 내림
test('라스트오더 — 마감 23:00 · 막차 24:22 → 22:30', () => {
  assert.equal(lastOrderHm('24:22', '23:00'), '22:30');
  assert.equal(lastOrderHm('23:40', '24:00'), '23:10'); // 막차가 더 이르면 막차 − 30
  assert.equal(lastOrderHm('24:22', '00:30'), '23:50'); // 새벽 0:30 마감 = 24:30
  assert.equal(lastOrderHm(null, '23:00'), '22:30');
  assert.equal(lastOrderHm('24:22'), '23:50'); // 마감을 안 주면 옛 꼴
  const line = lasttrainLine({ lasttrain: { station: '성수', line: '2호선', hub: '신도림', t: '24:22' }, night06share: 0.27, dow: '금', closeHm: '23:00' });
  assert.equal(line, '성수역(2호선) 신도림까지 막차 0:22 · 라스트오더 22:30 추천(가정)');
});

test('신호에 막차 — 초록은 연장 마감(close + 1) · 빨강은 평소 마감 기준', () => {
  const lt = { station: '성수', line: '2호선', hub: '신도림', t: '24:22' };
  const green = computeSignalV2({
    store: fx.stores.hof, base: fx.base.hof_fri, r: 1.362, owner: { close_h: 22 }, index: fx.index.no_record,
    weather: fx.weather.clear, events: [], lasttrain: lt, dow: '금', date: '2026-12-18',
  });
  assert.equal(green.signal, 'green');
  assert.equal(green.headline, '오늘은 밤 11시까지 여세요');
  assert.match(green.lasttrain_line, /라스트오더 22:30/);
  const red = computeSignalV2({
    store: fx.stores.hansik, base: fx.base.hansik_fri, r: 1.09, owner: { close_h: 22 }, index: fx.index.no_record,
    weather: fx.weather.clear, events: [], lasttrain: lt, dow: '금', date: '2026-12-18',
  });
  assert.equal(red.signal, 'red');
  assert.match(red.lasttrain_line, /라스트오더 21:30/);
});

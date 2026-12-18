// 신호 V2 시험 — node --test "app/lib/*.test.mjs"(폴더 지정은 Node 24 에서 실패)
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSignalV2, computeI, tablesValue, HEAD } from './signal.mjs';
import fx from './fixtures/signal-cases.json' with { type: 'json' };

const FRI = { dow: '금', date: '2026-12-18' };
const input = (over = {}) => ({
  store: fx.stores.hof, base: fx.base.hof_fri, r: 1.362, owner: null,
  index: fx.index.no_record, weather: fx.weather.clear, events: [], lasttrain: null, night06share: null,
  ...FRI, ...over,
});

test('성수역 호프 · 골목 평균 · I 1.00 · 기본 비용(재료비 40.7%) → +69,369 초록', () => {
  const r = computeSignalV2(input());
  assert.equal(r.ok, true);
  assert.equal(r.B.value, 218161);
  assert.equal(r.B.source, 'alley');
  assert.equal(r.I.value, 1);
  assert.equal(r.I.grey, true);
  assert.equal(r.I.mode, 'weekday_fallback');
  assert.equal(r.cost, 60000);
  assert.equal(r.profit, 69369);
  assert.equal(r.signal, 'green');
  assert.equal(r.headline, '오늘은 밤 11시까지 여세요');
  assert.equal(r.lines.length, 3);
  assert.equal(r.lines[0], '성수역 호프 평소 금요일 밤 한 시간 21.8만 원(골목 평균 · 2025)');
  assert.equal(r.lines[2], '21.8만 원 × (1 − 재료비 40.7%) − 더 여는 데 드는 돈 6만 원 = +6.9만 원');
  assert.equal(r.diff_line, '평소 금요일 기준');
  assert.ok(r.formula.length >= 6);
});

test('성수역 한식 67,500 · 기본 비용 → −19,972 빨강', () => {
  const r = computeSignalV2(input({ store: fx.stores.hansik, base: fx.base.hansik_fri, r: 1.09 }));
  assert.equal(r.profit, -19972);
  assert.equal(r.signal, 'red');
  assert.equal(r.headline, '오늘은 연장하지 마세요');
});

test('같은 한식 · 1명만 남음 → +5,028 노랑', () => {
  const r = computeSignalV2(input({ store: fx.stores.hansik, base: fx.base.hansik_fri, r: 1.09, owner: { staff: 1 } }));
  assert.equal(r.cost, 35000);
  assert.equal(r.profit, 5028);
  assert.equal(r.signal, 'yellow');
  assert.equal(r.headline, '평소대로 밤 10시에 닫으세요');
});

test('사장님 2~3테이블 × 6만 · r 1.09 → +46,275 초록', () => {
  const r = computeSignalV2(input({
    store: fx.stores.hansik, base: fx.base.hansik_fri, r: 1.09,
    owner: { close_h: 22, staff: 2, wage: 25000, util: 10000, ingredient: 0.35, tables: '2~3', per_table: 60000 },
  }));
  assert.equal(r.B.source, 'owner');
  assert.equal(r.B.M, 150000);
  assert.equal(r.B.value, 163500);
  assert.equal(r.profit, 46275);
  assert.equal(r.signal, 'green');
  assert.match(r.lines[0], /사장님 평일 숫자 15만 원 × 금요일 1\.09배/);
});

test('평일 기록 1밤 → I 1.00 회색(weekday_fallback)', () => {
  const r = computeSignalV2(input({ index: fx.index.one_night }));
  assert.equal(r.I.value, 1);
  assert.equal(r.I.grey, true);
  assert.equal(r.I.mode, 'weekday_fallback');
  assert.equal(r.I.nights, 1);
  assert.equal(r.I.label, '평소 금요일 기준');
  assert.equal(r.signal, 'green'); // 신호는 그대로 나오고 I 만 회색 딱지
});

test('상봉(실시간 장소 없음) → I 1.00 회색(none)', () => {
  const r = computeSignalV2(input({ store: fx.stores.sangbong, index: fx.index.noplace }));
  assert.equal(r.I.value, 1);
  assert.equal(r.I.grey, true);
  assert.equal(r.I.mode, 'none');
});

test('자정 넘어 닫는 가게(25시) + 사장님 숫자 없음 → 회색 신호', () => {
  const r = computeSignalV2(input({ owner: { close_h: 25 } }));
  assert.equal(r.signal, 'grey');
  assert.equal(r.headline, HEAD.grey_midnight);
  assert.equal(r.profit, null);
  assert.equal(r.lines.length, 3);
});

test('자정 넘어 닫아도 사장님 숫자가 있으면 계산', () => {
  const r = computeSignalV2(input({ owner: { close_h: 25, tables: '4~5', per_table: 50000 } }));
  assert.equal(r.B.source, 'owner');
  assert.notEqual(r.signal, 'grey');
  assert.equal(r.headline.startsWith('오늘은 새벽 2시까지') || r.headline.startsWith('평소대로 새벽 1시') || r.headline === '오늘은 연장하지 마세요', true);
});

test('평일 2밤 · 오늘 많음 → forecast · 자르기 전 +10% · 날씨 보정', () => {
  const r = computeSignalV2(input({ index: fx.index.busy, weather: fx.weather.rain_cold }));
  assert.equal(r.I.mode, 'forecast');
  assert.equal(r.I.grey, false);
  assert.equal(r.I.nights, 2); // 일요일 · 14일 넘은 기록은 뺌
  assert.equal(r.I.usual, 28000);
  assert.equal(r.I.raw, 1.1019);
  assert.equal(r.I.value, 1.1);
  assert.equal(r.W.value, 0.855);
  assert.deepEqual(r.W.reasons, ['비 · 눈 예보 ×0.9', '영하 5도 이하 ×0.95']);
  assert.equal(r.diff_line, '골목 사람이 평소 금요일보다 +10%');
  assert.equal(r.lines[1], '오늘 밤 사람 +10% · 비 · 눈 예보 ×0.9 · 영하 5도 이하 ×0.95');
  // E = 218,161 × 1.10 × 0.855 = 205,180.4 → 남는 돈 = 205,180 × (1 − 0.407) − 60,000
  assert.equal(r.E, 205180);
  assert.equal(r.profit, 61672);
});

test('0.95~1.05 는 1.00 · 평소와 비슷', () => {
  const r = computeSignalV2(input({ index: fx.index.same }));
  assert.equal(r.I.mode, 'forecast');
  assert.equal(r.I.value, 1);
  assert.equal(r.diff_line, '평소 금요일과 비슷');
  assert.equal(r.lines[1], '오늘 밤 사람 평소와 비슷');
});

test('1.3 넘으면 자름', () => {
  const r = computeSignalV2(input({ index: fx.index.huge }));
  assert.equal(r.I.value, 1.3);
  assert.equal(r.I.clipped, true);
  assert.equal(r.diff_line, '골목 사람이 평소 금요일보다 +114%');
});

test('점포 3곳 미만 업종 → 외식 전체', () => {
  const r = computeSignalV2(input({ base: fx.base.low_stores }));
  assert.equal(r.B.source, 'food_total');
  assert.equal(r.B.value, 51582);
  assert.match(r.lines[0], /성수역 외식 전체 평소 금요일/);
});

test('기준선이 아예 없으면 회색', () => {
  const r = computeSignalV2(input({ base: fx.base.none }));
  assert.equal(r.signal, 'grey');
  assert.equal(r.headline, HEAD.grey_nobase);
});

test('행사는 곱하지 않고 줄만', () => {
  const ev = [{ title: '한강플플 크리스마스 캔디케인', end_hm: '22:00', dist_km: 1.7 }];
  const a = computeSignalV2(input());
  const b = computeSignalV2(input({ events: ev }));
  assert.equal(a.profit, b.profit);
  assert.equal(b.event_line, '한강플플 크리스마스 캔디케인 밤 10시 끝 · 1.7km 거리 · 계산에는 안 넣어요');
});

test('요일 숫자(0=월) · 재료비 35 로 넣어도 같음', () => {
  const r = computeSignalV2(input({ dow: 4, owner: { ingredient: 35 } }));
  assert.equal(r.dow, '금');
  assert.equal(r.ingredient, 0.35);
  assert.equal(r.profit, 81805);
});

test('테이블 구간 가운데 값', () => {
  assert.equal(tablesValue('0~1'), 1);
  assert.equal(tablesValue('2~3'), 2.5);
  assert.equal(tablesValue('4~5'), 4.5);
  assert.equal(tablesValue('6+'), 6);
  assert.equal(tablesValue('6 이상'), 6);
  assert.equal(tablesValue('3'), 3);
  assert.equal(tablesValue('모름'), null);
});

test('computeI — today 없으면 기록이 많아도 회색', () => {
  const i = computeI({ ...fx.index.busy, today: null }, '금', '2026-12-18');
  assert.equal(i.mode, 'weekday_fallback');
  assert.equal(i.value, 1);
});

test('index 를 못 받으면 회색(weekday_fallback) · 상봉만 none', () => {
  const r = computeSignalV2(input({ index: undefined }));
  assert.equal(r.I.mode, 'weekday_fallback');
  assert.equal(r.I.value, 1);
});

// 알림 규칙 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSend18, inQuiet, underCap, eventsEndingTonight } from './alert-rules.mjs';

test('금 · 토는 늘 보내요', () => {
  assert.equal(shouldSend18({ dow: '금', I_raw: 1.0 }).send, true);
  assert.equal(shouldSend18({ dow: '토' }).send, true);
  assert.equal(shouldSend18({ dow: 4 }).send, true); // 0=월 → 4=금
});

test('수요일 · 평소와 같으면 안 보내요', () => {
  const r = shouldSend18({ dow: '수', I_raw: 1.0, weather: { rainOrSnow21_23: false, tempMin: 1 }, events: [] });
  assert.equal(r.send, false);
  assert.equal(r.why, '평소와 비슷한 수요일이라 보내지 않아요');
});

test('수요일 · 비 예보면 보내요', () => {
  const r = shouldSend18({ dow: '수', I_raw: 1.0, weather: { rainOrSnow21_23: true, tempMin: 1 } });
  assert.equal(r.send, true);
  assert.deepEqual(r.reasons, ['rain']);
});

test('일~목 다른 까닭들', () => {
  assert.equal(shouldSend18({ dow: '목', I_raw: 1.14 }).why, '골목 사람이 평소보다 +14%');
  assert.equal(shouldSend18({ dow: '목', I_raw: 0.85 }).send, true);
  assert.equal(shouldSend18({ dow: '목', I_raw: 1.09 }).send, false);
  assert.equal(shouldSend18({ dow: '목', I_raw: null }).send, false);
  assert.equal(shouldSend18({ dow: '일', weather: { tempMin: -5 } }).send, true);
  assert.equal(shouldSend18({ dow: '일', weather: { tempMin: -4.9 } }).send, false);
  assert.equal(shouldSend18({ dow: '월', daily: true }).send, true);
  assert.equal(shouldSend18({ dow: '화', promiseDay: true }).send, true);
  assert.equal(shouldSend18({ dow: '화', events: [{ title: '한강플플', end_hm: '22:00', dist_km: 1.7 }] }).send, true);
  assert.equal(shouldSend18({ dow: '화', events: [{ title: '한강플플', end_hm: '20:00', dist_km: 1.7 }] }).send, false);
  assert.equal(shouldSend18({ dow: '화', events: [{ title: '먼 행사', end_hm: '22:00', dist_km: 2.5 }] }).send, false);
});

test('행사 창 21:00~23:59', () => {
  const evs = [
    { title: 'a', end_hm: '21:00', dist_km: 1 }, { title: 'b', end_hm: '23:59', dist_km: 1 },
    { title: 'c', end_hm: '20:59', dist_km: 1 }, { title: 'd', end_hm: '24:00', dist_km: 1 },
  ];
  assert.deepEqual(eventsEndingTonight(evs).map((e) => e.title), ['a', 'b']);
});

test('조용한 시간 22:30~10:00', () => {
  assert.equal(inQuiet(new Date('2026-12-18T22:40:00+09:00')), true);
  assert.equal(inQuiet(new Date('2026-12-18T22:30:00+09:00')), true);
  assert.equal(inQuiet(new Date('2026-12-18T22:29:00+09:00')), false);
  assert.equal(inQuiet(new Date('2026-12-19T09:59:00+09:00')), true);
  assert.equal(inQuiet(new Date('2026-12-19T10:00:00+09:00')), false);
  assert.equal(inQuiet(new Date('2026-12-18T18:00:00+09:00')), false);
});

test('하루 최대 3개', () => {
  assert.equal(underCap(0), true);
  assert.equal(underCap(2), true);
  assert.equal(underCap(3), false);
  assert.equal(underCap(1, 1), false);
});

// 걷기 안내 판단 시험 — node --test "app/public/lib/shared/*.test.mjs"
import test from 'node:test';
import assert from 'node:assert/strict';
import { distM, bearingDeg, compass8, walkMinutes, metresText, createWalkJudge, signalWords, ARRIVE_M } from './walk-judge.mjs';

const STORE = { lat: 37.540524, lng: 127.069418 };           // 건대 맛의거리 한가운데(시험용 점)
// 가게에서 남쪽으로 m 미터 떨어진 점(위도 1도 ≈ 111,195m)
const south = (m) => ({ lat: STORE.lat - m / 111195, lng: STORE.lng });

test('distM: 위도 0.001도 ≈ 111m · 같은 점 0 · 좌표 없으면 null', () => {
  const d = distM({ lat: 37.5, lng: 127 }, { lat: 37.501, lng: 127 });
  assert.ok(Math.abs(d - 111.2) < 0.5, String(d));
  assert.equal(distM(STORE, STORE), 0);
  assert.equal(distM(null, STORE), null);
  assert.equal(distM({ lat: NaN, lng: 1 }, STORE), null);
});

test('bearingDeg · compass8: 북 · 동 · 남 · 서', () => {
  const o = { lat: 37.5, lng: 127 };
  assert.ok(Math.abs(bearingDeg(o, { lat: 37.51, lng: 127 }) - 0) < 0.01);
  assert.ok(Math.abs(bearingDeg(o, { lat: 37.5, lng: 127.01 }) - 90) < 0.1);
  assert.ok(Math.abs(bearingDeg(o, { lat: 37.49, lng: 127 }) - 180) < 0.01);
  assert.ok(Math.abs(bearingDeg(o, { lat: 37.5, lng: 126.99 }) - 270) < 0.1);
  assert.equal(compass8(0), '북');
  assert.equal(compass8(44), '북동');
  assert.equal(compass8(100), '동');
  assert.equal(compass8(359), '북');
  assert.equal(compass8(-90), '서');
  assert.equal(compass8(NaN), '');
});

test('walkMinutes · metresText: 카드와 같은 식(직선 × 1.3 ÷ 67 올림)', () => {
  assert.equal(walkMinutes(240), 5);      // 240 × 1.3 ÷ 67 = 4.66 → 5
  assert.equal(walkMinutes(10), 1);
  assert.equal(walkMinutes(NaN), null);
  assert.equal(metresText(27), '25m');
  assert.equal(metresText(243), '240m');
  assert.equal(metresText(1260), '1.3km');
});

test('멀리 → 가까이 → 30m 안: 신호가 approach 1번 · arrive 1번', () => {
  const j = createWalkJudge(STORE);
  const ev = [];
  for (const m of [300, 295, 270, 200, 120, 60, 28, 10, 5]) { const r = j.step({ ...south(m), acc: 10 }); if (r.event) ev.push([r.event, m]); }
  assert.deepEqual(ev, [['approach', 270], ['arrive', 28]]);
  assert.equal(j.arrived, true);
});

test('처음부터 도착 거리 안이면 arrive 만 한 번', () => {
  const j = createWalkJudge(STORE);
  assert.equal(j.step({ ...south(ARRIVE_M - 5), acc: 8 }).event, 'arrive');
  assert.equal(j.step({ ...south(3), acc: 8 }).event, null);
  assert.equal(j.approached, false);
});

test('멀어지면 away · 다시 가까워져도 approach 는 다시 안 울림', () => {
  const j = createWalkJudge(STORE);
  const seq = [200, 170, 175, 215, 230, 205, 150].map((m) => j.step({ ...south(m), acc: 10 }));
  assert.equal(seq[0].trend, 'start');
  assert.equal(seq[1].event, 'approach');
  assert.equal(seq[3].trend, 'away');
  assert.equal(seq[5].trend, 'closer');
  assert.equal(seq.filter((r) => r.event === 'approach').length, 1);
});

test('반대로 먼저 걸었다 돌아와도(가장 멀었던 곳 기준) approach 가 울림', () => {
  const j = createWalkJudge(STORE);
  const seq = [200, 220, 240, 235, 210].map((m) => j.step({ ...south(m), acc: 10 }));
  assert.deepEqual(seq.map((r) => r.event), [null, null, null, null, 'approach']);
});

test('정확도가 나쁜 위치(acc > 80m)는 신호 판단에서 빠짐 · 거리는 돌려줌', () => {
  const j = createWalkJudge(STORE);
  j.step({ ...south(300), acc: 10 });
  const bad = j.step({ ...south(10), acc: 400 });
  assert.equal(bad.event, null);
  assert.equal(bad.weak, true);
  assert.ok(bad.dist < 12);
  assert.equal(j.arrived, false);
  assert.equal(j.step({ ...south(250), acc: 15 }).event, 'approach');
});

test('GPS 가 조금 튀는 정도(20m 미만)로는 approach 가 안 울림', () => {
  const j = createWalkJudge(STORE);
  const ev = [200, 190, 205, 195, 188].map((m) => j.step({ ...south(m), acc: 12 }).event);
  assert.deepEqual(ev, [null, null, null, null, null]);
});

test('signalWords: 쓴 수단 그대로', () => {
  assert.equal(signalWords({ screen: true }), '화면 번쩍');
  assert.equal(signalWords({ vibrate: true, screen: true }), '진동 + 화면 번쩍');
  assert.equal(signalWords({ torch: true, screen: true }), '손전등 + 화면 번쩍');
  assert.equal(signalWords({}), '신호를 못 냈어요');
});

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

// ─── 길 안내 불빛(J34) ───
import { relAngle, edge8, createEdgePicker, createHeadingSmoother, compassHeading, pickHeading, edgeWords, basisWords, EDGE_KEYS } from './walk-judge.mjs';

test('relAngle · edge8: 가게 방위 − 휴대폰 방위 → 여덟 칸(0 위 · 시계 방향)', () => {
  assert.equal(relAngle(90, 90), 0);
  assert.equal(relAngle(0, 90), 270);
  assert.equal(relAngle(10, 350), 20);
  assert.equal(relAngle(90, 0, 90), 0);            // 화면을 90도 돌려 든 만큼 뺌
  assert.equal(relAngle(null, 0), null);
  assert.equal(relAngle(0, NaN), null);
  assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315].map(edge8), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(edge8(22), 0); assert.equal(edge8(23), 1); assert.equal(edge8(337), 7); assert.equal(edge8(338), 0); assert.equal(edge8(-45), 7); assert.equal(edge8(720), 0);
  assert.equal(edge8(NaN), null);
  assert.equal(EDGE_KEYS.length, 8);
  // 가게가 북쪽(0)일 때 휴대폰을 돌리면: 동쪽을 보면 가게는 왼쪽(6) · 남쪽을 보면 뒤(4) · 서쪽을 보면 오른쪽(2)
  assert.deepEqual([0, 90, 180, 270].map((h) => edge8(relAngle(0, h))), [0, 6, 4, 2]);
});

test('createEdgePicker: 칸 경계를 8도 넘게 지나야 옮김 · 0도 둘레도 같음', () => {
  const p = createEdgePicker(8);
  assert.equal(p.pick(0), 0);
  assert.equal(p.pick(25), 0);      // 경계(22.5)를 조금 넘음 → 그대로
  assert.equal(p.pick(30), 0);      // 30.5 까지는 그대로
  assert.equal(p.pick(31), 1);      // 넘음 → 오른쪽 위
  assert.equal(p.pick(20), 1);      // 돌아와도 14.5 아래로 내려가야 위 칸
  assert.equal(p.pick(14), 0);
  assert.equal(p.pick(335), 0);     // 0도 둘레: 329.5 까지 그대로
  assert.equal(p.pick(329), 7);
  assert.equal(p.pick(NaN), 7);     // 값이 없으면 지금 칸
  assert.equal(p.pick(180), 4);     // 크게 바뀌면 바로 그 칸
  p.reset(); assert.equal(p.current, null);
});

test('createHeadingSmoother: 0.4초 평균 · 359도와 1도의 평균은 0도', () => {
  const s = createHeadingSmoother(400);
  assert.equal(s.value, null);
  s.push(359, 1000);
  const v = s.push(1, 1100);
  assert.ok(v < 0.01 || v > 359.99, String(v));
  assert.ok(Math.abs(s.push(90, 1200) - 30) < 16);      // 튀는 값 하나에 다 끌려가지 않음
  const late = s.push(90, 2000);                          // 0.4초가 지나면 옛 값은 빠짐
  assert.ok(Math.abs(late - 90) < 0.01, String(late));
  assert.ok(Math.abs(s.push(NaN, 2100) - 90) < 0.01);   // 이상한 값은 무시
});

test('compassHeading: 아이폰 값 그대로 · 안드로이드는 눕혀 들어도 세워 들어도 같은 방위', () => {
  assert.equal(compassHeading({ webkitCompassHeading: 123 }), 123);
  assert.equal(compassHeading({ webkitCompassHeading: -1 }), null);
  assert.equal(compassHeading({ alpha: 10, beta: 0, gamma: 0 }), null);                 // 북 기준이 아닌 값은 안 씀
  assert.equal(compassHeading(null), null);
  const near = (a, b) => Math.abs(((a - b + 540) % 360) - 180) < 0.01;
  assert.ok(near(compassHeading({ absolute: true, alpha: 0, beta: 0, gamma: 0 }), 0));
  assert.ok(near(compassHeading({ absolute: true, alpha: 90, beta: 0, gamma: 0 }), 270));  // alpha 는 반시계 → 방위는 360 − alpha
  assert.ok(near(compassHeading({ absolute: true, alpha: 270, beta: 0, gamma: 0 }), 90));
  for (const beta of [20, 45, 70, 90, 110]) assert.ok(near(compassHeading({ absolute: true, alpha: 300, beta, gamma: 0 }), 60), `beta ${beta}`);   // 기울여도 같음
  assert.ok(Math.abs(((compassHeading({ absolute: true, alpha: 300, beta: 45, gamma: 10 }) - 60 + 540) % 360) - 180) < 15);                  // 옆으로 조금 기울어도 크게 안 틀어짐
});

test('pickHeading: 방향 센서 → 걷는 방향 → 위가 북쪽', () => {
  const now = 100000;
  assert.deepEqual(pickHeading({ compass: 370, compassAt: now - 500, course: 90, courseAt: now, now }), { src: 'compass', heading: 10 });
  assert.deepEqual(pickHeading({ compass: 10, compassAt: now - 3001, course: 90, courseAt: now - 1000, now }), { src: 'course', heading: 90 });
  assert.deepEqual(pickHeading({ compass: null, course: 90, courseAt: now - 5001, now }), { src: 'north', heading: 0 });
  assert.deepEqual(pickHeading({ now }), { src: 'north', heading: 0 });
});

test('edgeWords · basisWords', () => {
  assert.equal(edgeWords(0), '이 방향이에요 · 그대로 가세요');
  assert.equal(edgeWords(1), '가게는 오른쪽 앞이에요');
  assert.equal(edgeWords(4), '뒤쪽이에요');
  assert.equal(edgeWords(7), '가게는 왼쪽 앞이에요');
  assert.equal(edgeWords(8), ''); assert.equal(edgeWords(null), '');
  assert.equal(basisWords('compass'), '휴대폰 방향 기준');
  assert.equal(basisWords('course'), '걷는 방향 기준');
  assert.equal(basisWords('x'), '위가 북쪽 기준');
});

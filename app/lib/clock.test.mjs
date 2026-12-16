// 시연 시계 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createClock, bizDate, serviceDay, dowKst, isJustLit, minutesLeft, shiftIso, needRewind, kstIso, dowOfDate,
} from './clock.mjs';

const at = (iso) => new Date(iso);

test('시연 시계 — 앵커부터 1배속', () => {
  let real = Date.parse('2026-12-15T14:00:00+09:00');
  const c = createClock({ on: true, anchorReal: real, realNow: () => real });
  assert.equal(c.nowIso(), '2026-12-18T21:30:00+09:00');
  real += 10 * 1000;
  assert.equal(c.nowIso(), '2026-12-18T21:30:10+09:00');
  assert.equal(c.on, true);
  assert.equal(c.offsetMs, Date.parse('2026-12-18T21:30:00+09:00') - Date.parse('2026-12-15T14:00:00+09:00'));
  c.setOn(false);
  assert.equal(c.offsetMs, 0);
  assert.equal(c.now().getTime(), real);
  c.setOn(true).setAnchor(real, '2026-12-19T00:30:00+09:00');
  assert.equal(c.nowIso(), '2026-12-19T00:30:00+09:00');
  assert.deepEqual(c.toJSON(), { on: true, anchorReal: real, anchorDemo: '2026-12-19T00:30:00+09:00' });
});

test('꺼진 시계는 실제 시각', () => {
  const c = createClock();
  assert.equal(c.on, false);
  assert.ok(Math.abs(c.now().getTime() - Date.now()) < 1000);
});

test('방금 켠 불 — 앵커 뒤 9분 true · 11분 false', () => {
  let real = Date.parse('2026-12-15T14:00:00+09:00');
  const c = createClock({ on: true, anchorReal: real, realNow: () => real });
  const lit = c.nowIso();
  real += 9 * 60 * 1000;
  assert.equal(isJustLit(lit, c.now()), true);
  real += 2 * 60 * 1000;
  assert.equal(isJustLit(lit, c.now()), false);
  assert.equal(isJustLit('엉터리', c.now()), false);
});

test('밤 장사 날짜(06시 경계) · 지하철 운행일(04시 경계)', () => {
  assert.equal(bizDate(at('2026-12-19T00:30:00+09:00')), '2026-12-18');
  assert.equal(bizDate(at('2026-12-19T05:59:00+09:00')), '2026-12-18');
  assert.equal(bizDate(at('2026-12-19T06:00:00+09:00')), '2026-12-19');
  assert.equal(serviceDay(at('2026-12-19T00:30:00+09:00')), '2026-12-18');
  assert.equal(serviceDay(at('2026-12-19T04:00:00+09:00')), '2026-12-19');
});

test('시연 12/19 00:30 의 운행일 = 2026-12-18', () => {
  const real = Date.parse('2026-12-15T14:00:00+09:00');
  const c = createClock({ on: true, anchorReal: real, anchorDemo: '2026-12-19T00:30:00+09:00', realNow: () => real });
  assert.equal(serviceDay(c.now()), '2026-12-18');
});

test('요일', () => {
  assert.equal(dowKst(at('2026-12-18T21:30:00+09:00')), '금');
  assert.equal(dowKst(at('2026-12-19T00:30:00+09:00')), '토'); // 달력 요일
  assert.equal(dowOfDate(bizDate(at('2026-12-19T00:30:00+09:00'))), '금'); // 밤 장사 요일
  assert.equal(dowKst(at('2026-12-14T12:00:00+09:00')), '월');
  assert.equal(dowKst(at('2026-12-20T12:00:00+09:00')), '일');
});

test('남은 분 — 시연 12/18 23:00 에서 24:22 까지 82분', () => {
  assert.equal(minutesLeft('24:22', at('2026-12-18T23:00:00+09:00')), 82);
  assert.equal(minutesLeft('00:22', at('2026-12-18T23:00:00+09:00')), 82); // 새벽으로 적어도 같음
  assert.equal(minutesLeft('23:00', at('2026-12-18T21:30:00+09:00')), 90);
  assert.equal(minutesLeft('24:22', at('2026-12-19T00:30:00+09:00')), -8); // 자정 넘어 지남
  assert.equal(minutesLeft('25:00', at('2026-12-19T00:30:00+09:00')), 30);
  assert.equal(minutesLeft('엉터리', at('2026-12-18T23:00:00+09:00')), null);
});

test('되감기 — 22:31 true · 22:30 false · 00:30 true', () => {
  assert.equal(needRewind(at('2026-12-18T22:31:00+09:00')), true);
  assert.equal(needRewind(at('2026-12-18T22:30:00+09:00')), false);
  assert.equal(needRewind(at('2026-12-18T21:30:00+09:00')), false);
  assert.equal(needRewind(at('2026-12-19T00:30:00+09:00')), true);
  assert.equal(needRewind(at('2026-12-19T00:30:00+09:00'), '25:00'), false);
});

test('shiftIso · kstIso', () => {
  assert.equal(shiftIso('2026-12-18T23:50:00+09:00', 20), '2026-12-19T00:10:00+09:00');
  assert.equal(shiftIso('2026-12-18T21:30:00+09:00', -90), '2026-12-18T20:00:00+09:00');
  assert.equal(kstIso(at('2026-12-18T12:30:00Z')), '2026-12-18T21:30:00+09:00');
  assert.equal(shiftIso('엉터리', 5), null);
});

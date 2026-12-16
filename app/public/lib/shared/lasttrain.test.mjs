// lasttrain.mjs · lasttrain-8.json 시험(MM7 · 메인 20261215-130320 에서 옮김) — 실행: node --test "app/public/lib/shared/*.test.mjs"
// 기대값 = 반대 검토가 12/15 11시 API 로 확인한 값(성수 0211 평일 · 토요일)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as L from './lasttrain.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const table = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', '..', '..', 'data', 'build', 'lasttrain-8.json'), 'utf8'));
const S = table.stations['0211'];
const late = (type, dir) => S.days[type].late[dir].map(x => `${x.t} ${x.dest}`);

test('모듈은 노드 전용 import 가 없다(브라우저 공용)', () => {
  const src = fs.readFileSync(path.join(HERE, 'lasttrain.mjs'), 'utf8');
  assert.ok(!/from\s+['"]node:/.test(src) && !/require\(/.test(src) && !/^\s*import\s/m.test(src));
});

test('성수 평일 방향 1 · 2 늦은 줄(반대 검토 값)', () => {
  const d1 = late('weekday', '1'), d2 = late('weekday', '2');
  for (const x of ['24:11 신도림', '24:24 서울대입구', '24:44 삼성']) assert.ok(d1.includes(x), '방향 1 에 ' + x);
  for (const x of ['24:08 서울대입구', '24:22 신도림', '24:33 홍대입구', '24:45 을지로입구']) assert.ok(d2.includes(x), '방향 2 에 ' + x);
  assert.deepEqual(S.days.weekday.branch_latest, { t: '24:51', dest: '신설동' });
});

test('lastTo · latest · branch_latest', () => {
  assert.equal(L.lastTo(table, '0211', '신도림', 'weekday').t, '24:22');
  assert.equal(L.lastTo(table, '0211', '강남', 'weekday').t, '24:24');
  assert.equal(L.lastTo(table, '0211', '홍대입구', 'weekday').t, '24:33');
  assert.deepEqual(S.days.weekday.latest['1'], { t: '24:44', dest: '삼성' });
  assert.deepEqual(S.days.weekday.latest['2'], { t: '24:45', dest: '을지로입구' });
  assert.equal(S.days.weekday.branch_latest.t, '24:51');
  assert.equal(L.lastTo(table, '0211', '없는허브', 'weekday'), null);
});

test('종착 00:00 줄 없음 · 한 바퀴(행선지 성수) 줄 없음 · 본선에 지선 없음', () => {
  for (const type of ['weekday', 'sat', 'holiday']) for (const dir of ['1', '2']) {
    for (const x of S.days[type].late[dir]) {
      assert.notEqual(x.t, '00:00');
      assert.notEqual(x.dest, '성수', '성수 한 바퀴 줄');
      assert.notEqual(x.dest, '신설동', '지선 줄이 본선에');
      assert.ok(L.toMinutes(x.t) >= 23 * 60);
    }
  }
});

test('토요일 막차가 평일보다 이름(토 방향 1 막차 23:42)', () => {
  assert.equal(S.days.sat.latest['1'].t, '23:42');
  assert.ok(L.toMinutes(S.days.sat.latest['1'].t) < L.toMinutes(S.days.weekday.latest['1'].t));
});

test('seongsu_stn band_default = 신도림 24:22 · 시연 12/18 21:30 → 172분', () => {
  const b = L.bandDefault(table, 'seongsu_stn', '2026-12-18T21:30');
  assert.equal(b.hub, '신도림'); assert.equal(b.t, '24:22'); assert.equal(b.station, '성수'); assert.equal(b.line, '02호선');
  assert.equal(b.minsLeft, 172); assert.equal(b.passed, false); assert.equal(b.dayType, 'weekday');
  assert.deepEqual(b.latest, { dest: '을지로입구', t: '24:45' });
  assert.deepEqual(L.bandDefault(table, 'seongsu_cafe', '2026-12-18T21:30').t, '24:22');
  // JS Date 도 한국 시각으로 읽는다(기계 시간대와 무관)
  const dt = new Date(Date.UTC(2026, 11, 18, 12, 30));       // = 한국 21:30
  assert.equal(L.bandDefault(table, 'seongsu_stn', dt).minsLeft, 172);
});

test('시연 12/19 00:30 은 12/18(금) 평일 표 · 이미 지남 아님(−8분은 지남)', () => {
  const b = L.bandDefault(table, 'seongsu_stn', '2026-12-19T00:30');
  assert.equal(b.serviceDate, '2026-12-18'); assert.equal(b.dayType, 'weekday');
  assert.equal(b.minsLeft, 1462 - 1470); assert.equal(b.passed, true);
  const early = L.bandDefault(table, 'seongsu_stn', '2026-12-19T00:10');
  assert.equal(early.passed, false); assert.equal(early.minsLeft, 12);
  const sat = L.bandDefault(table, 'seongsu_stn', '2026-12-19T21:00');   // 토요일 저녁 = 토요일 표
  assert.equal(sat.dayType, 'sat');
});

test('dayType · 휴일', () => {
  const h = table.meta.holidays;
  assert.deepEqual(h, ['2026-12-25', '2027-01-01']);
  assert.equal(L.dayType('2026-12-18', h), 'weekday');
  assert.equal(L.dayType('2026-12-19', h), 'sat');
  assert.equal(L.dayType('2026-12-20', h), 'holiday');
  assert.equal(L.dayType('2026-12-25', h), 'holiday');
  assert.equal(L.dayType('2027-01-01', h), 'holiday');
  assert.equal(L.serviceDay('2026-12-18T03:59').date, '2026-12-17');
  assert.equal(L.serviceDay('2026-12-18T04:00').date, '2026-12-18');
});

test('걷기 · 일어날 시각 · 마지막 주문(가정값)', () => {
  assert.equal(L.walkMinutes(500), 10);                 // 500 × 1.3 ÷ 67 = 9.7 → 올림 10
  assert.equal(L.walkMinutes(0), 0);
  assert.equal(L.wakeTime('24:22', 10), '24:00');       // 24:22 − 10 − 5 − 5 = 24:02 → 5분 단위 내림
  assert.equal(L.wakeTime('24:22', 0), '24:10');
  assert.equal(L.lastOrder('24:22'), '23:50');          // 23:52 → 23:50
  assert.equal(L.clockLabel('24:22'), '00:22'); assert.equal(L.isNextDay('24:22'), true); assert.equal(L.isNextDay('23:59'), false);
  assert.equal(L.fromMinutes(L.toMinutes('24:22') + 8), '24:30');
});

test('가까운 역 · 같은 이름은 한 줄', () => {
  const r = L.nearestStations(table, 37.5446, 127.0560, 2);
  assert.equal(r.length, 2); assert.equal(r[0].name, '성수'); assert.equal(r[1].name, '뚝섬');
  assert.ok(r[0].dist_m < 50);
  const k = L.nearestStations(table, 37.5405, 127.0700, 1)[0];
  assert.equal(k.name, '건대입구'); assert.deepEqual([...k.lines].sort(), ['02호선', '07호선']);
});

test('표 구조 · 빠진 호선 · 구역', () => {
  assert.equal(Object.keys(table.stations).length, 10);
  assert.deepEqual(Object.keys(table.areas).sort(), ['changdong', 'kondae', 'sadang1', 'sadang_ogak', 'seongsu_cafe', 'seongsu_stn', 'sinsa', 'sangbong'].sort());
  assert.deepEqual(table.meta.missing_lines.map(x => x.line).sort(), ['경의중앙선', '경춘선', '신분당선'].sort());
  for (const [k, a] of Object.entries(table.areas)) {
    assert.equal(a.band_station, a.stations[0], k);
    assert.ok(table.stations[a.band_station], k);
    for (const type of ['weekday', 'sat', 'holiday']) {
      const b = L.bandDefault(table, k, { weekday: '2026-12-18T21:00', sat: '2026-12-19T21:00', holiday: '2026-12-20T21:00' }[type]);
      assert.ok(b && b.t && b.hub, `${k} ${type}`);
      assert.deepEqual({ hub: b.hub, t: b.t }, { hub: a.band_default[type].hub, t: a.band_default[type].t }, `${k} ${type} 미리 계산한 값과 같음`);
    }
  }
  for (const s of Object.values(table.stations)) {
    assert.ok(Number.isFinite(s.lat) && Number.isFinite(s.lng));
    for (const type of ['weekday', 'sat', 'holiday']) assert.ok(s.days[type].latest['1'] && s.days[type].latest['2'], s.name + type);
  }
  assert.ok(!/[내외]선|방면/.test(JSON.stringify(table.stations)), '방향 말 없음');
});

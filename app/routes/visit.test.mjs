// J29 시험 — 들어온 사람 세기(메모리 DB · 서버 없이) · 세는 법 ①~⑤ 고정
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call } from '../lib/testkit.mjs';
import visitRoutes, { mergeDevices, VISIT } from './visit.mjs';

const KEY = 'k'.repeat(20);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';
const GALAXY = 'Mozilla/5.0 (Linux; Android 15; SM-S916N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const vid = (s) => (s + 'x'.repeat(22)).slice(0, 22).replace(/[^A-Za-z0-9]/g, 'x');
const out = (ip, ua = IPHONE, extra = {}) => ({ origin: 'http://localhost:8766', 'content-type': 'application/json', 'x-forwarded-for': ip, 'user-agent': ua, ...extra });
const hit = (R, v, page, headers, inv) => call(R, 'POST', '/api/visit', { body: { vid: v, page, ...(inv ? { inv } : {}) }, headers });
const stats = async (R) => (await call(R, 'GET', '/api/ops/visits', { headers: { 'x-ops-key': KEY } })).body;

test('① 기기 값마다 한 사람 · 같은 기기가 다시 오면 n 만 · 화면마다 한 줄 · 204 · 원문 없음', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } }); const R = visitRoutes(ctx);
  const r = await hit(R, vid('A1'), '/', out('203.0.113.1'));
  assert.equal(r.status, 204);
  await hit(R, vid('A1'), '/', out('203.0.113.1')); await hit(R, vid('A1'), '/near', out('203.0.113.1'));
  await hit(R, vid('B1'), '/near', out('203.0.113.2', GALAXY), 'mentor1');
  const rows = ctx.db.prepare('SELECT * FROM visits').all();
  assert.equal(rows.length, 3);
  assert.ok(!JSON.stringify(rows).includes('203.0.113') && !JSON.stringify(rows).includes(vid('A1')) && !JSON.stringify(rows).includes('iPhone'));
  const s = (await stats(R)).today;
  assert.deepEqual([s.devices, s.devices_raw, s.ips, s.views], [2, 2, 2, 4]);
  assert.match(s.summary, /^\d\d\/\d\d 들어온 기기 2대\(적어도 2명\) · 화면 4번$/);
  assert.deepEqual(s.by_page.find((p) => p.page === '/near'), { page: '/near', devices: 2, views: 2 });
  assert.deepEqual(s.by_inv, [{ inv: 'mentor1', devices: 1, views: 1 }]);
  assert.equal(s.by_hour.reduce((a, h) => a + h.new_devices, 0), 2);
});

test('② 기기 값을 지우고 10분 안에 다시 온 사람(같은 IP + 같은 UA · 앞 값이 그 뒤로 안 보임)은 한 사람', async () => {
  let real = Date.parse('2026-12-18T11:00:00Z');
  const ctx = makeCtx({ env: { OPS_KEY: KEY }, realNow: () => real }); const R = visitRoutes(ctx);
  await hit(R, vid('OLD'), '/', out('198.51.100.9'));
  real += 4 * 60000; await hit(R, vid('NEW'), '/', out('198.51.100.9'));   // 비밀 탭 · 4분 뒤
  let s = (await stats(R)).today; assert.deepEqual([s.devices, s.devices_raw], [1, 2]);
  real += 11 * 60000; await hit(R, vid('NEW2'), '/', out('198.51.100.9'));   // 마지막으로 보인 뒤 11분 = 다른 사람
  s = (await stats(R)).today; assert.deepEqual([s.devices, s.devices_raw], [2, 3]);
});

test('② 같은 와이파이 · 같은 아이폰이라도 둘 다 계속 쓰면 합치지 않음 · ③ IP 만으로는 안 합침', async () => {
  let real = Date.parse('2026-12-18T11:00:00Z');
  const ctx = makeCtx({ env: { OPS_KEY: KEY }, realNow: () => real }); const R = visitRoutes(ctx);
  // 심사위원 셋 · 행사장 같은 IP · 같은 아이폰 UA · 1분 간격으로 들어와 같이 둘러봄
  for (const [i, v] of ['J1', 'J2', 'J3'].entries()) { real = Date.parse('2026-12-18T11:00:00Z') + i * 60000; await hit(R, vid(v), '/', out('100.64.0.1')); }
  real = Date.parse('2026-12-18T11:05:00Z'); for (const v of ['J1', 'J2', 'J3']) await hit(R, vid(v), '/near', out('100.64.0.1'));
  // 같은 IP 다른 기종 열 명(UA 앞 60자 안에서 기종이 다름)
  for (let i = 0; i < 10; i++) await hit(R, vid('G' + i), '/', out('100.64.0.1', `Mozilla/5.0 (Linux; Android 15; SM-S9${i}0N) AppleWebKit/537.36`));
  const s = (await stats(R)).today;
  assert.deepEqual([s.devices, s.devices_raw, s.ips], [13, 13, 1]);
});

test('② 알고 두는 한계 — 같은 IP · 같은 기종(UA 같음)이 앞 사람이 나간 뒤 10분 안에 한 번씩만 보면 합쳐짐 → devices 는 최소, devices_raw 는 최대', async () => {
  let real = Date.parse('2026-12-18T11:00:00Z');
  const ctx = makeCtx({ env: { OPS_KEY: KEY }, realNow: () => real }); const R = visitRoutes(ctx);
  for (let i = 0; i < 5; i++) { real = Date.parse('2026-12-18T11:00:00Z') + i * 3 * 60000; await hit(R, vid('S' + i), '/', out('100.64.0.1')); }
  const s = (await stats(R)).today;
  assert.deepEqual([s.devices, s.devices_raw], [1, 5]);
  assert.match(s.summary, /들어온 기기 5대\(적어도 1명\) · 화면 5번$/);
});

test('④ 숫자 셋(사람 · IP · 화면 연 횟수) · ⑤ 이 PC 에서 연 것은 안쪽으로 따로 · 주 지표에서 뺌', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } }); const R = visitRoutes(ctx);
  const inner = { origin: 'http://localhost:8766', 'content-type': 'application/json', 'user-agent': 'film' };
  await hit(R, vid('FILM'), '/owner', inner); await hit(R, vid('FILM'), '/owner', inner);
  await call(R, 'POST', '/api/visit', { body: { vid: vid('LOOP'), page: '/' }, headers: inner });
  await hit(R, vid('P1'), '/', out('192.0.2.10')); await hit(R, vid('P1'), '/try', out('192.0.2.10')); await hit(R, vid('P1'), '/try', out('192.0.2.10'));
  const s = (await stats(R)).today;
  assert.deepEqual([s.devices, s.ips, s.views], [1, 1, 3]);
  assert.deepEqual(s.inner, { devices: 2, views: 3 });
  assert.ok(!s.by_page.some((p) => p.page === '/owner'));
});

test('막는 것 — Origin(없으면 Referer) · JSON(text/plain 도) · vid 꼴 · 한도(기기 200줄 · 하루 2만 줄은 조용히 버림)', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } }); const R = visitRoutes(ctx);
  assert.equal((await hit(R, vid('X'), '/', out('1.1.1.1', IPHONE, { origin: 'https://evil.example' }))).status, 403);
  assert.equal((await hit(R, vid('X'), '/', { 'content-type': 'text/plain', 'x-forwarded-for': '1.1.1.1', referer: 'http://localhost:8766/near' })).status, 204);   // sendBeacon 꼴
  assert.equal((await hit(R, vid('X'), '/', { 'content-type': 'text/plain', 'x-forwarded-for': '1.1.1.1', referer: 'https://evil.example/' })).status, 403);
  assert.equal((await hit(R, vid('X'), '/', out('1.1.1.1', IPHONE, { 'content-type': 'application/x-www-form-urlencoded' }))).status, 415);
  assert.equal((await hit(R, 'short', '/', out('1.1.1.1'))).status, 400);
  // 이상한 page · inv 는 비움
  await hit(R, vid('Y'), 'javascript:x', out('1.1.1.2'), 'bad inv!');
  const y = ctx.db.prepare("SELECT page, inv FROM visits WHERE page = '' AND inv IS NULL").all(); assert.ok(y.length >= 1);
  // 기기당 200줄
  for (let i = 0; i < VISIT.deviceRows + 5; i++) await hit(R, vid('Z'), `/p${i}`, out('1.1.1.3'));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM visits WHERE page LIKE ?').get('/p%').n, VISIT.deviceRows);
  // 하루 2만 줄 — 채워 두고 새 줄은 버림(204) · 있던 줄의 n 은 오름
  const day = ctx.kstIso().slice(0, 10); const ins = ctx.db.prepare('INSERT INTO visits (day, vid_h, page, first_at, last_at) VALUES (?, ?, ?, ?, ?)');
  const have = ctx.db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day = ?').get(day).n;
  for (let i = have; i < VISIT.dayRows; i++) ins.run(day, `fill${i}`, '/', ctx.kstIso(), ctx.kstIso());
  assert.equal((await hit(R, vid('LATE'), '/', out('1.1.1.4'))).status, 204);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM visits WHERE day = ?').get(day).n, VISIT.dayRows);
});

test('운영 읽기 — 열쇠 없으면 403 · 오늘 · 어제 따로', async () => {
  let real = Date.parse('2026-12-18T11:00:00Z');
  const ctx = makeCtx({ env: { OPS_KEY: KEY }, realNow: () => real }); const R = visitRoutes(ctx);
  await hit(R, vid('D1'), '/', out('203.0.113.50'));
  real += 24 * 3600000; await hit(R, vid('D2'), '/', out('203.0.113.51')); await hit(R, vid('D3'), '/', out('203.0.113.52'));
  assert.equal((await call(R, 'GET', '/api/ops/visits')).status, 403);
  const s = await stats(R);
  assert.deepEqual([s.today.day, s.today.devices, s.yesterday.day, s.yesterday.devices], ['2026-12-19', 2, '2026-12-18', 1]);
});

test('합치기 함수 — 시간 순서 · 10분 경계', () => {
  const v = (id, ip, ua, f, l = f) => ({ vid_h: id, ip_h: ip, ua_h: ua, first: `2026-12-18T20:${f}:00+09:00`, last: `2026-12-18T20:${l}:00+09:00` });
  assert.equal(mergeDevices([v('a', 'i', 'u', '00'), v('b', 'i', 'u', '10')]), 1);   // 딱 10분 = 합침
  assert.equal(mergeDevices([v('a', 'i', 'u', '00'), v('b', 'i', 'u', '11')]), 2);
  assert.equal(mergeDevices([v('a', 'i', 'u', '00', '20'), v('b', 'i', 'u', '05')]), 2);   // 앞 값이 계속 보임 = 다른 사람
  assert.equal(mergeDevices([v('a', 'i', 'u', '00'), v('b', 'j', 'u', '01'), v('c', 'i', 'w', '01')]), 3);
});

// 예약기 시험 — 메모리 DB · 가짜 발송기 · 시계 주입(진짜 알림은 안 나감)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev } from './testkit.mjs';
import { createScheduler } from './scheduler.mjs';
import ownerRoutes from '../routes/owner.mjs';
import lightsRoutes from '../routes/lights.mjs';
import coreRoutes from '../routes/core.mjs';
import opsRoutes from '../routes/ops.mjs';
import guestLoopRoutes from '../routes/guest-loop.mjs';

const at = (iso) => Date.parse(iso);
function setup({ real, demoAt = null, port = 8765 }) {
  let now = at(real);
  const ctx = makeCtx({ demoAt, port, realNow: () => now });
  const sent = [];
  const send = async (db, sub, msg, o) => { sent.push({ device: sub.device, title: msg.title, body: msg.body, kind: o.kind, test: !!o.test }); db.prepare('INSERT INTO push_log (device, kind, biz_date, sent_at, status, title) VALUES (?, ?, ?, ?, 201, ?)').run(sub.device, o.kind, o.biz_date, o.nowIso, msg.title); return { ok: true, status: 201 }; };
  const sched = createScheduler(ctx, { send, realNow: () => now });
  const sub = (device, role = 'owner') => ctx.db.prepare('INSERT INTO push_subs (device, role, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(device, role, `https://fcm.googleapis.com/x/${device}${role}`, 'p', 'a', 'now');
  return { ctx, sched, sent, sub, go: (iso) => { now = at(iso); } };
}
const A = dev('schedA'); const B = dev('schedB');
const body = (device, store) => ({ device, store, close: 22, staff: 2, wage: 25000, util: 10000, ingredient: 0.35, tables: '2~3', per_table: 60000 });

test('18:03(금)에 켜짐 → 한 번만 보냄 · 신호 고정(사장님 가게 + 체험 후보) · 18:00 뒤 /api/signal 은 고정값', async () => {
  const t = setup({ real: '2026-12-18T18:03:00+09:00' });
  const R = [...ownerRoutes(t.ctx), ...coreRoutes(t.ctx)];
  await call(R, 'POST', '/api/owner/profile', { body: body(A, 'K1') });
  await call(R, 'POST', '/api/owner/profile', { body: body(B, 'K2') }); // 구독 없는 사장님
  t.sub(A);
  const r1 = await t.sched.tick();
  assert.equal(r1.sent18.owners, 2);
  assert.equal(r1.sent18.sent, 1);
  assert.equal(r1.sent18.why['알림 구독 없음'], 1);
  assert.equal(r1.fix18.pool, 6);
  assert.equal(t.sent.length, 1);
  assert.match(t.sent[0].title, /^오늘 밤 신호 · /);
  assert.equal(t.sent[0].kind, 'signal18');
  const v = t.sched.view();
  assert.equal(v.last_sent_date, '2026-12-18');
  assert.equal(v.fix_date, '2026-12-18');
  assert.equal(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM signal_fix WHERE biz_date = '2026-12-18'").get().n, 8);
  // 20초 뒤 · 18:09 · 다시 켠 것처럼 새 예약기 — 더 안 보냄
  t.go('2026-12-18T18:03:20+09:00');
  assert.deepEqual(await t.sched.tick(), {});
  t.go('2026-12-18T18:09:00+09:00');
  const again = createScheduler(t.ctx, { send: async () => { throw new Error('또 보내면 안 됨'); }, realNow: () => at('2026-12-18T18:09:00+09:00') });
  assert.deepEqual(await again.tick(), {});
  assert.equal(t.sent.length, 1);
  // 고정값: 18:03 뒤 사장님이 숫자를 바꿔도 그날 신호는 그대로
  const s = await call(R, 'GET', `/api/signal?device=${A}`);
  assert.equal(s.body.fixed_at, '2026-12-18T18:03:00+09:00');
  assert.equal('fixed_for' in s.body, false);
  // 사장님 숫자로 고정한 값은 남(가게만 아는 요청)에게 안 나감 · 체험 후보(예시 값 고정)는 나감
  assert.equal((await call(R, 'GET', '/api/signal?store=K1')).body.fixed_at, null);
  assert.equal((await call(R, 'GET', '/api/signal?store=K1')).body.B.source, 'alley');
  assert.equal((await call(R, 'GET', '/api/signal?store=S1')).body.fixed_at, '2026-12-18T18:03:00+09:00');
  // 사장님이 숫자를 고치면 새로 계산
  t.go('2026-12-18T18:20:00+09:00');
  await call(R, 'POST', '/api/owner/profile', { body: { ...body(A, 'K1'), per_table: 90000 } });
  const s2 = await call(R, 'GET', `/api/signal?device=${A}`);
  assert.equal(s2.body.fixed_at, null);
  assert.equal(s2.body.B.per_table, 90000);
});

test('평일(수) — 평소와 비슷하면 안 보냄 · 매일 받기는 보냄 · 17:59 · 18:10 에는 안 돎', async () => {
  const t = setup({ real: '2026-12-16T17:59:40+09:00' });
  const R = ownerRoutes(t.ctx);
  await call(R, 'POST', '/api/owner/profile', { body: body(A, 'K1') });
  await call(R, 'POST', '/api/owner/profile', { body: { ...body(B, 'K2'), daily: true } });
  t.sub(A); t.sub(B);
  assert.deepEqual(await t.sched.tick(), {});
  t.go('2026-12-16T18:00:05+09:00');
  const r = await t.sched.tick();
  assert.equal(r.sent18.sent, 1);
  assert.equal(r.sent18.why['평소와 비슷'], 1);
  assert.equal(t.sent[0].device, B);
  // 다음 날 18:10 정각은 창 밖(알림 없음) · 고정만
  t.go('2026-12-17T18:10:00+09:00');
  const late = await t.sched.tick();
  assert.equal(late.sent18, undefined);
  assert.equal(late.fix18.late_owners, 2);
  assert.equal(t.sent.length, 1);
});

test('하루 3번 넘으면 안 보냄', async () => {
  const t = setup({ real: '2026-12-18T18:00:30+09:00' });
  await call(ownerRoutes(t.ctx), 'POST', '/api/owner/profile', { body: body(A, 'K1') });
  t.sub(A);
  for (let i = 0; i < 3; i++) t.ctx.db.prepare("INSERT INTO push_log (device, kind, biz_date, sent_at, status, title) VALUES (?, 'lasttrain', '2026-12-18', 'x', 201, 't')").run(A);
  const r = await t.sched.tick();
  assert.equal(r.sent18.sent, 0);
  assert.equal(r.sent18.why['하루 3번 넘음'], 1);
});

test('시연 22:31 → 60분 되감기 1번 · 켠 불 시각도 같이 · 다음 tick 은 그대로', async () => {
  const t = setup({ real: '2026-12-19T09:00:00+09:00', demoAt: '2026-12-18T21:30:00+09:00' });
  const R = lightsRoutes(t.ctx);
  const p = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: '23:00' } });
  assert.equal(p.body.light.lit_at, '2026-12-18T21:30:00+09:00');
  assert.deepEqual(await t.sched.tick(), {}); // 21:30 — 아직
  t.go('2026-12-19T10:01:00+09:00'); // 시연 22:31
  assert.equal(t.ctx.nowIso(), '2026-12-18T22:31:00+09:00');
  const r = await t.sched.tick();
  assert.equal(r.rewind, true);
  assert.equal(t.ctx.nowIso(), '2026-12-18T21:31:00+09:00');
  assert.equal(t.ctx.clock.anchor.demo, '2026-12-18T21:30:00+09:00'); // 화면 글 '밤 9:30부터' 는 되감아도 그대로
  assert.equal(t.ctx.db.prepare('SELECT lit_at FROM lights').get().lit_at, '2026-12-18T20:30:00+09:00');
  assert.equal(t.ctx.db.prepare("SELECT v FROM kv WHERE k = 'demo_rewinds'").get().v, '1');
  t.go('2026-12-19T10:01:20+09:00');
  assert.deepEqual(await t.sched.tick(), {});
  const g = await call(R, 'GET', '/api/lights');
  assert.equal(g.body.counts.all, 1);
  assert.equal(g.body.now, '2026-12-18T21:31:20+09:00');
});

test('12/19 13:00 뒤 — 체험 · 시연 · demo 줄을 한 번만 지움(진짜 불은 남김)', async () => {
  const t = setup({ real: '2026-12-19T12:59:00+09:00' });
  const ins = t.ctx.db.prepare("INSERT INTO lights (id, store, area, kind, until_hm, lit_at, biz_date, demo) VALUES (?, ?, 'kondae', ?, '23:00', 'x', '2026-12-18', ?)");
  ins.run('a', 'K1', 'real', 0); ins.run('b', 'K2', 'real', 1); ins.run('c', 'S1', 'trial', 0); ins.run('d', 'S2', 'seed', 1);
  t.ctx.db.prepare("INSERT INTO try_holds (device, store, until, shared) VALUES ('x', 'S1', 'x', 0)").run();
  assert.deepEqual(await t.sched.tick(), {});
  t.go('2026-12-19T13:00:10+09:00');
  const r = await t.sched.tick();
  assert.equal(r.purge.lights, 3);
  assert.equal(r.purge.holds, 1);
  assert.deepEqual(t.ctx.db.prepare('SELECT id FROM lights').all().map((x) => x.id), ['a']);
  t.go('2026-12-19T13:00:30+09:00');
  assert.equal((await t.sched.tick()).purge, undefined);
});

test('12/19 13:00 정리 — 손님 고리(J51) 표 넷도 비움 · 표가 없으면(스위치 꺼짐) 오류 없이 넘어감', async () => {
  const off = setup({ real: '2026-12-19T13:00:10+09:00' });   // 표 없음
  const r0 = await off.sched.tick();
  assert.deepEqual([r0.purge.guest, r0.purge_error], [0, undefined]);
  const on = setup({ real: '2026-12-19T13:00:10+09:00', port: 8766 });   // 시험 포트 = 손님 고리가 붙는 자리(타이머는 안 돎)
  guestLoopRoutes(on.ctx);   // 진짜 표 꼴 그대로(길 파일이 만듦)
  const d = on.ctx.db;
  d.prepare("INSERT INTO guest_alley (dev_h, area, created_at, created_ms) VALUES ('h1', 'kondae', 'x', 1)").run();
  d.prepare("INSERT INTO guest_alley (dev_h, area, created_at, created_ms) VALUES ('h2', 'kondae', 'x', 1)").run();
  d.prepare("INSERT INTO guest_visits (dev_h, light, biz_date, at_ms) VALUES ('h1', 'a', '2026-12-18', 1)").run();
  d.prepare("INSERT INTO guest_alert_log (dev_h, area, biz_date, at_ms) VALUES ('h1', 'kondae', '2026-12-18', 1)").run();
  d.prepare("INSERT INTO guest_looks (dev_h, area, at_ms) VALUES ('h1', 'kondae', 1)").run();
  const r = await on.sched.tick();
  assert.deepEqual([r.purge.guest, r.purge_error], [5, undefined]);
  for (const t of ['guest_alley', 'guest_visits', 'guest_alert_log', 'guest_looks']) assert.equal(d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n, 0);
});

test('예약 알림 시험 — 잡은 시각이 되면 구독 있는 기기 모두(사장님 = 신호 글 · 그 밖 = 시험 글) · 규칙 건너뜀', async () => {
  const t = setup({ real: '2026-12-16T23:00:00+09:00' }); // 조용한 시간 · 수요일
  await call(ownerRoutes(t.ctx), 'POST', '/api/owner/profile', { body: body(A, 'K1') });
  t.sub(A); t.sub(B, 'guest');
  const s = t.sched.scheduleTest(120);
  assert.equal(s.in_sec, 120);
  assert.equal(s.at, '2026-12-16T23:02:00+09:00');
  assert.equal((await t.sched.tick()).test, undefined);
  t.go('2026-12-16T23:02:01+09:00');
  const r = await t.sched.tick();
  assert.equal(r.test.sent, 2);
  assert.equal(t.sent.every((x) => x.test && x.kind === 'test'), true);
  assert.match(t.sent.find((x) => x.device === A).title, /^오늘 밤 신호/);
  assert.equal(t.ctx.db.prepare("SELECT COUNT(*) AS n FROM signal_fix").get().n, 7); // 23:00 이라 늦은 고정(사장님 가게 1 + 체험 후보 6)만 · 시험 발송은 고정을 안 건드림
  t.sched.stop();
});

test('시험 포트(8766)는 예약기 끔 · 운영 API 는 열쇠 없으면 403 · 있으면 전부 칸', async () => {
  const ctx = makeCtx({ port: 8766, env: { OPS_KEY: 'k'.repeat(24) } });
  const R = opsRoutes(ctx);
  assert.equal(ctx.logs.some((l) => l.startsWith('예약기 끔')), true);
  assert.equal(ctx.scheduler.view().on, false);
  assert.equal((await call(R, 'GET', '/api/ops')).status, 403);
  assert.equal((await call(R, 'POST', '/api/ops/schedule-test', { body: { inSec: 5 } })).status, 403);
  const h = { 'x-ops-key': 'k'.repeat(24) };
  await call(ownerRoutes(ctx), 'POST', '/api/owner/profile', { body: body(A, 'K1') });
  await call(ownerRoutes(ctx), 'POST', '/api/owner/profile', { body: body(B, 'K1') });
  const o = await call(R, 'GET', '/api/ops', { headers: h });
  assert.equal(o.status, 200);
  for (const k of ['now', 'demo', 'scheduler', 'push', 'lights', 'try', 'reports', 'pending_owners', 'data', 'walk']) assert.ok(k in o.body, k);
  assert.equal(o.body.scheduler.alive, false);
  assert.equal(o.body.try.pool_left, 6);
  assert.deepEqual(o.body.pending_owners.map((p) => p.dev), [B.slice(0, 6)]);
  assert.equal(o.body.pending_owners[0].nm, '건대한식');
  // 확인
  const v = await call(R, 'POST', '/api/ops/verify', { headers: h, body: { device: B.slice(0, 8), ok: true } });
  assert.equal(v.body.owner.verified, true);
  assert.equal((await call(R, 'GET', '/api/ops', { headers: h })).body.pending_owners.length, 0);
  assert.equal((await call(R, 'POST', '/api/ops/verify', { headers: h, body: { store: 'K1', ok: true } })).status, 404);
  assert.equal((await call(R, 'POST', '/api/ops/verify', { headers: h, body: { device: B } })).status, 400);
  const s = await call(R, 'POST', '/api/ops/schedule-test', { headers: h, body: { inSec: 3000 } });
  assert.equal(s.body.ok, true);
  assert.equal(s.body.subs, 0);
  ctx.scheduler.stop();
});

test('시연 다시 시작 — 체험 · 시연 불을 지우고 시연 불을 심음(확인표 없으면 실제 상호 가림) · 진짜 불은 그대로 · 시계 21:30', async () => {
  const seeds = [
    { id: 'S1', area: 'seongsu_stn', nm_display: '성수가게1', real_name_ok: true, until: '24:00', lit_offset_min: -30 },
    { id: 'S2', area: 'seongsu_stn', nm_display: '성수가게2', real_name_ok: true, until: '23:00', lit_offset_min: -15 },
    { id: 'K2', area: 'kondae', nm_display: '건대 · 주점 ①', real_name_ok: false, until: '23:00', lit_offset_min: -55 },
    { id: 'KX', area: 'kondae', nm_display: '빼기', real_name_ok: false, until: '23:00', lit_offset_min: -5 },
  ];
  const ctx = makeCtx({ port: 8766, demoAt: null, env: { OPS_KEY: 'k'.repeat(24) }, files: { 'seed-lights.json': { seeds } } });
  const R = [...opsRoutes(ctx), ...lightsRoutes(ctx)];
  const h = { 'x-ops-key': 'k'.repeat(24) };
  assert.equal((await call(R, 'POST', '/api/ops/demo-reset', { body: {} })).status, 403);
  ctx.db.prepare("INSERT INTO lights (id, store, area, kind, until_hm, lit_at, biz_date, demo) VALUES ('old', 'S3', 'seongsu_stn', 'trial', '23:00', 'x', '2026-12-18', 1)").run();
  ctx.db.prepare("INSERT INTO lights (id, store, area, kind, until_hm, lit_at, biz_date, demo) VALUES ('real', 'K1', 'kondae', 'real', '23:00', '2026-12-18T21:00:00+09:00', '2026-12-18', 0)").run();
  const r = await call(R, 'POST', '/api/ops/demo-reset', { headers: h, body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.body.seeded, 3);
  assert.equal(r.body.skipped, 1);
  assert.equal(r.body.masked, 2);
  assert.equal(r.body.removed, 1);
  assert.equal(r.body.demo.on, true);
  assert.equal(r.body.now.slice(0, 16), '2026-12-18T21:30');
  const g = await call(R, 'GET', '/api/lights');
  assert.deepEqual(g.body.counts, { all: 4, seed: 3, real: 1, trial: 0, just: 0, try_people: 0, qr_visits: 0, tip: 0 });
  const names = g.body.lights.filter((l) => l.kind === 'seed').map((l) => l.nm).sort();
  assert.deepEqual(names, ['건대 · 주점 ①', '성수 · 한식 ①', '성수 · 한식 ②']);
  assert.equal(g.body.lights.find((l) => l.store === 'S1').lit_at, '2026-12-18T21:00:00+09:00');
  assert.equal(g.body.lights.find((l) => l.store === 'K2').flags.dalbit, 'match');
  // 두 번 눌러도 같은 수
  assert.equal((await call(R, 'POST', '/api/ops/demo-reset', { headers: h, body: {} })).body.seeded, 3);
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.seed, 3);
  ctx.scheduler.stop();
});

test('시연 다시 시작 — 시험 기록(맡김 · 숫자판 · 제보 · 시험 기기 줄 · 주인 없는 밤)을 지우고 진짜 사장님 것은 둠', async () => {
  const ctx = makeCtx({ port: 8766, demoAt: null, env: { OPS_KEY: 'k'.repeat(24) }, files: { 'seed-lights.json': { seeds: [] } } });
  const R = [...opsRoutes(ctx), ...lightsRoutes(ctx), ...ownerRoutes(ctx)];
  const h = { 'x-ops-key': 'k'.repeat(24) };
  const db = ctx.db;
  const real = dev('realOwner'); const tdev = dev('BtestBBB'); const orphan = dev('noOwner');
  const prof = { close: 22, staff: 1, wage: 12000, util: 5000, ingredient: 0.35, tables: '2~3', per_table: 40000 };
  await call(R, 'POST', '/api/owner/profile', { body: { device: real, store: 'K1', ...prof } });
  await call(R, 'POST', '/api/owner/profile', { body: { device: tdev, store: 'K2', ...prof } });
  const biz = '2026-12-18';
  const night = db.prepare("INSERT INTO nights (device, biz_date, decision, signal, at) VALUES (?, ?, 'open', 'green', 'x')");
  for (const d of [real, tdev, orphan]) night.run(d, '2026-12-17');
  db.prepare("INSERT INTO try_holds (device, store, until, shared) VALUES (?, 'S1', 'x', 0)").run(tdev);
  db.prepare("INSERT INTO counters (name, n) VALUES ('try_people', 2), ('qr_visits', 4)").run();
  const rp = db.prepare('INSERT INTO reports (store, biz_date, type, device, at) VALUES (?, ?, ?, ?, ?)');
  rp.run('K3', biz, 'lit', orphan, 'x');          // 시연 운행일 제보 → 지움
  rp.run('K3', '2026-12-10', 'closed', orphan, 'x'); // 다른 날 · 보통 기기 → 둠
  rp.run('K3', '2026-12-10', 'closed', tdev, 'x');   // 시험 기기 → 지움
  db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, biz_date) VALUES ('t1', 'K2', 'kondae', ?, 'real', '23:00', 'x', ?)").run(tdev, biz);
  db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, biz_date) VALUES ('r1', 'K1', 'kondae', ?, 'real', '23:00', 'x', ?)").run(real, biz);
  db.prepare("INSERT INTO store_profile (store, device, verified) VALUES ('K2', ?, 0), ('K1', ?, 1)").run(tdev, real);
  const r = await call(R, 'POST', '/api/ops/demo-reset', { headers: h, body: {} });
  assert.equal(r.body.ok, true);
  assert.deepEqual(r.body.cleared, { holds: 1, reports: 1, nights: 1, test: { owners: 1, nights: 1, lights: 1, reports: 1, store_profile: 1 }, promises: 0, joins: 0 });
  const n = (sql) => db.prepare(sql).get().n;
  assert.equal(n('SELECT COUNT(*) AS n FROM try_holds'), 0);
  assert.equal(n("SELECT SUM(n) AS n FROM counters WHERE name IN ('try_people', 'qr_visits')"), 0);
  assert.deepEqual(db.prepare('SELECT device FROM owners').all().map((x) => x.device), [real]);
  assert.deepEqual(db.prepare('SELECT device FROM nights').all().map((x) => x.device), [real]);
  assert.deepEqual(db.prepare('SELECT id FROM lights').all().map((x) => x.id), ['r1']);
  assert.deepEqual(db.prepare('SELECT biz_date, device FROM reports').all().map((x) => [x.biz_date, x.device]), [['2026-12-10', orphan]]);
  assert.deepEqual(db.prepare('SELECT store FROM store_profile').all().map((x) => x.store), ['K1']);
});

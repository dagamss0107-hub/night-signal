// A10 시험 — 신고 · 손님 제보 불 · 사장님 가게 카드 · 상인회 골목(메모리 DB · 서버 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev } from '../lib/testkit.mjs';
import lightsRoutes from './lights.mjs';
import ownerRoutes from './owner.mjs';
import coreRoutes from './core.mjs';
import reportRoutes from './report.mjs';
import ownerStoreRoutes from './owner-store.mjs';
import alleyRoutes from './alley.mjs';

const all = (ctx) => [...lightsRoutes(ctx), ...ownerRoutes(ctx), ...coreRoutes(ctx), ...reportRoutes(ctx), ...ownerStoreRoutes(ctx), ...alleyRoutes(ctx)];
const A = dev('repA'); const B = dev('repB'); const C = dev('repC'); const O = dev('ownerO');
const lights = async (R, qs = '') => (await call(R, 'GET', `/api/lights${qs}`)).body;

test('손님 제보(lit) — 불 없는 가게에 제보 불 · 같은 가게는 수만 · 기기마다 1번 · 운행일이 바뀌면 사라짐', async () => {
  let real = Date.parse('2026-12-18T12:00:00Z');
  const ctx = makeCtx({ demoAt: '2026-12-18T21:30:00+09:00', realNow: () => real });
  const R = all(ctx);
  let r = await call(R, 'POST', '/api/report', { body: { type: 'lit', store: 'K1', device: A } });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.ok, r.body.type, r.body.dup, r.body.light, r.body.tip_n], [true, 'lit', false, 'tip', 1]);
  // 같은 기기 두 번째 = dup · 수 그대로
  r = await call(R, 'POST', '/api/report', { body: { type: 'lit', store: 'K1', device: A } });
  assert.deepEqual([r.body.dup, r.body.tip_n], [true, 1]);
  real += 60 * 1000;
  r = await call(R, 'POST', '/api/report', { body: { type: 'lit', store: 'K1', device: B } });
  assert.deepEqual([r.body.dup, r.body.tip_n], [false, 2]);
  ctx.cache.clear();
  let j = await lights(R);
  const tip = j.lights.find((l) => l.store === 'K1');
  assert.equal(j.lights.filter((l) => l.store === 'K1').length, 1);
  assert.deepEqual([tip.kind, tip.id, tip.tip_n, tip.tip_last, tip.area, tip.until, tip.nm], ['tip', 'tip_K1', 2, '21:31', 'kondae', null, '건대한식']);
  assert.equal(tip.flags.onnuri, 'match');
  // 켠 불 수 · 골목 수 · 흐르는 줄에는 안 셈
  assert.deepEqual([j.counts.all, j.counts.tip, j.ticker.length], [0, 1, 0]);
  assert.equal(j.areas.find((a) => a.key === 'kondae').lights, 0);
  // 골목으로 좁혀도 그 골목 것만
  assert.equal((await lights(R, '?area=seongsu_stn')).lights.length, 0);
  // 다음 운행일(06시 뒤) = 사라짐
  real += 9 * 3600 * 1000;
  ctx.cache.clear();
  j = await lights(R);
  assert.deepEqual([j.date, j.lights.length, j.counts.tip], ['2026-12-19', 0, 0]);
});

test('켜진 불 — open_ok 확인 수 · closed 는 flags.reported + 그 밤 미션에서 빠짐 · 어긋난 종류는 맞는 쪽으로', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  let r = await call(R, 'POST', '/api/owner/profile', { body: { device: O, store: 'K2', close: 22, staff: 1, wage: 12000, util: 5000, ingredient: 0.35, tables: '2~3', per_table: 40000 } });
  assert.equal(r.body.ok, true);
  // 불이 없는 가게의 open_ok → lit(제보 불)
  r = await call(R, 'POST', '/api/report', { body: { type: 'open_ok', store: 'K2', device: A } });
  assert.deepEqual([r.body.type, r.body.light, r.body.tip_n], ['lit', 'tip', 1]);
  // 사장님이 불을 켬 → 제보 불은 없어지고 진짜 불 하나 · 앞선 제보는 확인 수로
  r = await call(R, 'POST', '/api/lights', { body: { device: O, store: 'K2', until: '23:30' } });
  assert.equal(r.body.light.flags.firstN, 1);
  assert.equal(r.body.mission.firstN, 1);
  let j = await lights(R);
  let k2 = j.lights.filter((l) => l.store === 'K2');
  assert.deepEqual([k2.length, k2[0].kind, k2[0].open_ok_n, k2[0].flags.reported, j.counts.tip], [1, 'real', 1, false, 0]);
  // 불이 켜진 가게의 lit → open_ok · 같은 기기(A)는 확인 수 한 번만
  r = await call(R, 'POST', '/api/report', { body: { type: 'lit', store: 'K2', device: A } });
  assert.deepEqual([r.body.type, r.body.light, r.body.open_ok_n, r.body.tip_n], ['open_ok', 'real', 1, 0]);
  r = await call(R, 'POST', '/api/report', { body: { type: 'open_ok', store: 'K2', device: B } });
  assert.deepEqual([r.body.type, r.body.dup, r.body.open_ok_n], ['open_ok', false, 2]);
  // 닫혀 있었어요 → reported · 미션에서 그 밤 빠짐
  r = await call(R, 'POST', '/api/report', { body: { type: 'closed', store: 'K2', device: C } });
  assert.deepEqual([r.body.type, r.body.reported], ['closed', true]);
  j = await lights(R); // 제보가 2초 캐시를 지움
  k2 = j.lights.find((l) => l.store === 'K2');
  assert.deepEqual([k2.flags.reported, k2.flags.firstN, k2.open_ok_n], [true, 0, 2]);
  r = await call(R, 'GET', `/api/owner?device=${O}`);
  assert.equal(r.body.mission.firstN, 0);
  // wrong 은 기록만
  r = await call(R, 'POST', '/api/report', { body: { type: 'wrong', store: 'K2', device: C } });
  assert.deepEqual([r.status, r.body.type], [200, 'wrong']);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 5);
});

test('제보 막기 — 꼴 틀림 400 · 모르는 가게 404 · 빼기 가게 403', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const post = (body) => call(R, 'POST', '/api/report', { body });
  assert.equal((await post({ type: 'lit', store: 'K1', device: 'short' })).status, 400);
  assert.equal((await post({ type: 'nope', store: 'K1', device: A })).status, 400);
  assert.equal((await post({ type: 'lit', device: A })).status, 400);
  assert.equal((await post({ type: 'lit', store: 'ZZ', device: A })).status, 404);
  assert.equal((await post({ type: 'lit', store: 'KX', device: A })).status, 403);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM reports').get().n, 0);
});

test('주 5밤 별 — 이번 주 정한 밤 5번 이상 + 금 · 토 밤 + 진짜 불', async () => {
  const ctx = makeCtx({ demoAt: '2026-12-18T21:30:00+09:00' }); // 금요일
  const R = all(ctx);
  await call(R, 'POST', '/api/owner/profile', { body: { device: O, store: 'K1', close: 22, staff: 1, wage: 12000, util: 5000, ingredient: 0.35, tables: '2~3', per_table: 40000 } });
  for (const d of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) {
    ctx.db.prepare("INSERT INTO nights (device, biz_date, decision, signal, at) VALUES (?, ?, 'rest', 'yellow', ?)").run(O, d, `${d}T18:10:00+09:00`);
  }
  const r = await call(R, 'POST', '/api/lights', { body: { device: O, store: 'K1', until: '23:00' } });
  assert.deepEqual([r.body.mission.weekNights, r.body.mission.star, r.body.mission.starTonight], [5, true, true]);
  assert.equal(r.body.light.flags.weekStar, true);
});

test('사장님 가게 카드 — 저장은 확인 전 · 확인 뒤 stores-all card 칸 · 온누리 대조', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const body = { device: O, menus: [{ nm: '생맥주 500', price: 5000 }, { nm: '먹태', price: 18000 }, { nm: '<b>감자튀김</b>', price: 'x' }, { nm: '넷째', price: 1 }], price_band: '1~2만 원', party: '2~4명', bar_mode: true, onnuri_claim: true };
  assert.equal((await call(R, 'POST', '/api/owner/store', { body })).status, 404); // 등록 전
  await call(R, 'POST', '/api/owner/profile', { body: { device: O, store: 'K2', close: 22, staff: 1, wage: 12000, util: 5000, ingredient: 0.35, tables: '2~3', per_table: 40000 } });
  let r = await call(R, 'POST', '/api/owner/store', { body });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.card.menus, [{ nm: '생맥주 500', price: 5000 }, { nm: '먹태', price: 18000 }, { nm: 'b감자튀김/b', price: null }]);
  assert.deepEqual([r.body.verified, r.body.card.bar_mode, r.body.onnuri.status, r.body.dalbit.status], [false, true, 'owner', 'match']);
  const card = async () => (await call(R, 'GET', '/api/stores-all')).body.stores.find((s) => s.id === 'K2').card;
  assert.equal(await card(), null); // 확인 전에는 손님 쪽에 안 나감
  // 상인회 확인(코드 없으면 403 · 틀려도 403)
  assert.equal((await call(R, 'POST', '/api/alley/kondae/verify', { body: { code: 'x', store: 'K2', ok: true } })).status, 403);
  ctx.ENV.ALLEY_CODE = 'ABCDEF2345';
  assert.equal((await call(R, 'POST', '/api/alley/kondae/verify', { body: { code: 'ABCDEF2346', store: 'K2', ok: true } })).status, 403);
  assert.equal((await call(R, 'POST', '/api/alley/seongsu_stn/verify', { body: { code: 'ABCDEF2345', store: 'K2', ok: true } })).status, 404);
  let a = await call(R, 'GET', '/api/alley/kondae');
  assert.deepEqual(a.body.pending, [{ store: 'K2', nm: '건대호프', what: 'card' }]);
  r = await call(R, 'POST', '/api/alley/kondae/verify', { body: { code: 'ABCDEF2345', store: 'K2', ok: true } });
  assert.deepEqual([r.body.ok, r.body.verified, r.body.changed.cards], [true, true, 1]);
  assert.deepEqual(await card(), { menus: body.menus.slice(0, 2).concat([{ nm: 'b감자튀김/b', price: null }]), price_band: '1~2만 원', party: '2~4명', src: '사장님' });
  // 같은 기기가 일부만 고침 → 확인 그대로 · 안 보낸 칸 그대로
  r = await call(R, 'POST', '/api/owner/store', { body: { device: O, party: '1~2명' } });
  assert.deepEqual([r.status, r.body.verified, r.body.card.party, r.body.card.price_band, r.body.card.menus.length, r.body.card.onnuri_claim], [200, true, '1~2명', '1~2만 원', 3, true]);
  r = await call(R, 'GET', `/api/owner/store?device=${O}`);
  assert.deepEqual([r.body.saved, r.body.store.id, r.body.card.party], [true, 'K2', '1~2명']);
  // 온누리 대조
  r = await call(R, 'GET', '/api/owner/onnuri-check?store=K1');
  assert.deepEqual([r.body.onnuri.status, r.body.onnuri.list_date], ['match', '2026-10-31']);
  assert.equal((await call(R, 'GET', '/api/owner/onnuri-check?store=K3')).body.onnuri.status, 'none'); // addr_only 는 match 아님
  assert.equal((await call(R, 'GET', '/api/owner/onnuri-check?store=K2')).body.onnuri.status, 'owner');
  // 골목 보기 · 응원 표시 끄기
  a = await call(R, 'GET', '/api/alley/kondae');
  assert.deepEqual(a.body.members.map((m) => [m.store, m.verified, m.onnuri, m.dalbit]), [['K2', true, 'owner', 'match']]);
  assert.equal(a.body.pending.length, 0);
  assert.ok(a.body.dalbit_line.includes('달빛'));
  assert.equal(JSON.stringify(a.body).includes(O), false); // 기기 열쇠는 안 나감
  r = await call(R, 'POST', '/api/alley/seongsu_stn/help', { body: { code: 'ABCDEF2345', off: true } });
  assert.deepEqual(r.body.help, { on: false, base: true, off: true });
  assert.equal((await call(R, 'GET', '/api/alley/seongsu_stn')).body.help.on, false);
  assert.equal((await call(R, 'GET', '/api/alley/nowhere')).status, 404);
});

test('제보 한도(12/18 보안 6번) — 같은 IP(행사장 와이파이)에서 100명이 제보해도 안 막힘 · 10분 150건을 넘기면 429 · 다시 누르기 · 다른 IP 는 그대로 · 하룻밤 전체 5,000건', async () => {
  const { REPORT_LIMIT } = await import('./report.mjs');
  let t = Date.parse('2026-12-18T21:00:00+09:00');
  const ctx = makeCtx({ realNow: () => t });
  ctx.realNow = () => t;
  const R = all(ctx);
  const H = { 'x-forwarded-for': '203.0.113.9' };
  const send = (device, store, type = 'lit', headers = H) => call(R, 'POST', '/api/report', { body: { device, store, type }, headers });
  // 100명이 한 가게씩(가게는 3곳을 돌아가며) — 전부 200
  for (let i = 0; i < 100; i++) assert.equal((await send(dev(`rp${i}`), ['K1', 'K2', 'K3'][i % 3])).status, 200, `${i}번째`);
  assert.equal((await lights(R, '?area=kondae')).lights.filter((l) => l.kind === 'tip').length, 3);
  for (let i = 100; i < REPORT_LIMIT.ipNew; i++) assert.equal((await send(dev(`rp${i}`), 'K1')).status, 200);
  const over = await send(dev('rpX'), 'K1');
  assert.equal(over.status, 429);
  assert.equal(over.body.why, 'too_many');
  assert.equal((await send(dev('rp0'), 'K1')).body.dup, true);                                     // 이미 알린 것을 다시 누름 = 200
  assert.equal((await send(dev('rpY'), 'K1', 'lit', { 'x-forwarded-for': '198.51.100.7' })).status, 200);   // 다른 IP
  t += 10 * 60000 + 1000;
  assert.equal((await send(dev('rpX'), 'K1')).status, 200);                                        // 10분 뒤 풀림
  // 하룻밤 전체 한도: 줄을 채우면 새 제보는 429(IP 를 바꿔도)
  const biz = ctx.bizNow();
  const ins = ctx.db.prepare('INSERT OR IGNORE INTO reports (store, biz_date, type, device, at) VALUES (?, ?, ?, ?, ?)');
  const n0 = ctx.db.prepare('SELECT COUNT(*) AS n FROM reports WHERE biz_date = ?').get(biz).n;
  for (let i = n0; i < REPORT_LIMIT.nightAll; i++) ins.run('K2', biz, 'lit', dev(`fill${i}`), 'x');
  const full = await send(dev('rpZ'), 'K3', 'lit', { 'x-forwarded-for': '192.0.2.1' });
  assert.equal(full.status, 429);
  assert.equal(full.body.why, 'night_full');
});

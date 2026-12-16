// A12 시험 — 골목 약속 참여 · 거두기 · 옛 꼴 올려 읽기 · 시험 약속 지우기 · 골목 가게 수(메모리 DB · 서버 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev } from '../lib/testkit.mjs';
import alleyRoutes from './alley.mjs';
import lightsRoutes from './lights.mjs';
import opsRoutes from './ops.mjs';
import { clearTestPromises, promiseView, normJoins } from '../lib/promises.mjs';

const A = dev('devA'); const B = dev('devB'); const T = dev('BtestScreen');
const mk = async (R, body) => (await call(R, 'POST', '/api/promises', { body })).body.promise;

test('참여 — device 를 남기고 같은 기기는 한 번만 · 기기 열쇠는 답에 안 나옴', async () => {
  const ctx = makeCtx();
  const R = alleyRoutes(ctx);
  let r = await call(R, 'POST', '/api/promises', { body: { target: 'kondae', date: '2026-12-19', by: '화양 상인회', device: A } });
  assert.equal(r.status, 201);
  const id = r.body.promise.id;
  assert.deepEqual([r.body.promise.area, r.body.promise.count, r.body.promise.past, r.body.promise.title], ['kondae', 0, false, '12/19(토) 같이 늦게까지 열어요']);
  assert.equal(ctx.state.promises[0].device, A);
  r = await call(R, 'POST', `/api/promises/${id}/join`, { body: { shop: '골목식당', device: A } });
  assert.deepEqual([r.status, r.body.already, r.body.dup, r.body.promise.count, r.body.promise.mine], [200, false, false, 1, true]);
  assert.deepEqual(Object.keys(r.body.promise.joins[0]).sort(), ['at', 'mine', 'shop']);
  assert.equal(ctx.state.promises[0].joins[0].device, A);
  // 같은 기기 · 다른 이름 = 막힘
  r = await call(R, 'POST', `/api/promises/${id}/join`, { body: { shop: '다른이름', device: A } });
  assert.deepEqual([r.status, r.body.already, r.body.dup, r.body.why, r.body.promise.count], [200, true, true, 'device', 1]);
  // 다른 기기 · 같은 이름 = 막힘(옛 규칙 그대로)
  r = await call(R, 'POST', `/api/promises/${id}/join`, { body: { shop: '골목식당', device: B } });
  assert.deepEqual([r.body.already, r.body.why, r.body.promise.count, r.body.promise.mine], [true, 'shop', 1, false]);
  r = await call(R, 'POST', `/api/promises/${id}/join`, { body: { shop: '옆집', device: B } });
  assert.deepEqual([r.body.already, r.body.promise.count], [false, 2]);
  // 골목 한 판 — mine 은 ?device 기준 · 기기 열쇠 글자는 어디에도 없음
  const g = await call(R, 'GET', `/api/alley/kondae?device=${B}`);
  const p = g.body.promises[0];
  assert.deepEqual([p.count, p.mine, p.joins.map((j) => j.mine)], [2, true, [false, true]]);
  assert.equal(JSON.stringify(g.body).includes(A) || JSON.stringify(g.body).includes(B), false);
  assert.equal(JSON.stringify((await call(lightsRoutes(ctx), 'GET', '/api/lights')).body).includes(A), false);
  assert.equal((await call(R, 'POST', '/api/promises/nope/join', { body: { shop: 'x' } })).status, 404);
  assert.equal((await call(R, 'POST', `/api/promises/${id}/join`, { body: {} })).status, 400);
});

test('거두기 — 참여한 그 기기만 · 기기 없는 옛 참여는 가게 이름으로', async () => {
  const ctx = makeCtx();
  const R = alleyRoutes(ctx);
  const p = await mk(R, { target: 'kondae', date: '2026-12-19' });
  await call(R, 'POST', `/api/promises/${p.id}/join`, { body: { shop: '골목식당', device: A } });
  // 남의 기기 = 403 · 숫자 그대로
  let r = await call(R, 'POST', `/api/promises/${p.id}/leave`, { body: { shop: '골목식당', device: B } });
  assert.equal(r.status, 403);
  r = await call(R, 'POST', `/api/promises/${p.id}/leave`, { body: { shop: '골목식당' } });
  assert.equal(r.status, 403);
  assert.equal(ctx.state.promises[0].joins.length, 1);
  // 참여 안 한 이름 = left false
  r = await call(R, 'POST', `/api/promises/${p.id}/leave`, { body: { shop: '없는집', device: B } });
  assert.deepEqual([r.status, r.body.left, r.body.promise.count], [200, false, 1]);
  // 그 기기 = 거둠(이름을 바꿔 적어도 기기로 찾음) · 다시 참여 됨
  r = await call(R, 'POST', `/api/promises/${p.id}/leave`, { body: { shop: '이름바뀜', device: A } });
  assert.deepEqual([r.status, r.body.left, r.body.promise.count, r.body.promise.mine], [200, true, 0, false]);
  r = await call(R, 'POST', `/api/promises/${p.id}/join`, { body: { shop: '골목식당', device: A } });
  assert.deepEqual([r.body.already, r.body.promise.count], [false, 1]);
  // 옛 꼴(글자 · device 없는 줄) = 올려 읽고, 이름이 같으면 어느 기기든 거둠
  ctx.state.promises.push({ id: 'pold', target: 'kondae', date: '2026-12-20', title: '옛', by: '상인회', created: '2026-12-15T10:00:00+09:00', joins: ['옛가게', { shop: '옛집', at: '2026-12-15T11:00:00+09:00' }] });
  const g = (await call(R, 'GET', '/api/alley/kondae')).body.promises.find((x) => x.id === 'pold');
  assert.deepEqual([g.count, g.joins.map((j) => j.shop), g.joins[1].at], [2, ['옛가게', '옛집'], '2026-12-15T11:00:00+09:00']);
  r = await call(R, 'POST', '/api/promises/pold/leave', { body: { shop: '옛집', device: B } });
  assert.deepEqual([r.body.left, r.body.promise.count], [true, 1]);
  assert.equal((await call(R, 'POST', '/api/promises/nope/leave', { body: { shop: 'x' } })).status, 404);
});

test('시험 약속 지우기 — 시험 제안자 · 시험 기기 약속과 시험 참여만 · 진짜는 그대로', async () => {
  const state = { promises: [
    { id: 'p1', target: 'kondae', date: '2026-12-19', title: '진짜', by: '화양 상인회', created: 'x', device: A, joins: [{ shop: '골목식당', device: A, at: 'x' }, { shop: 'Btest가게', device: B, at: 'x' }, { shop: '시험기기집', device: T, at: 'x' }, '옛가게'] },
    { id: 'p2', target: 'kondae', date: '2026-12-19', title: 't', by: 'Btest 상인회', created: 'x', joins: [{ shop: '골목식당', device: A, at: 'x' }] },
    { id: 'p3', target: 'kondae', date: '2026-12-19', title: 't', by: '상인회', created: 'x', device: T, joins: [] },
    { id: 'p4', target: 'kondae', date: '2026-12-19', title: 'Test 라는 제목', by: '테스트 상인회', created: 'x', joins: [] },
  ] };
  assert.deepEqual(clearTestPromises(state), { promises: 2, joins: 2 });
  assert.deepEqual(state.promises.map((p) => p.id), ['p1', 'p4']);
  assert.deepEqual(state.promises[0].joins.map((j) => j.shop), ['골목식당', '옛가게']);
  assert.deepEqual(clearTestPromises(state), { promises: 0, joins: 0 });
  assert.deepEqual(clearTestPromises({}), { promises: 0, joins: 0 });
  // 내보내는 꼴 · 옛 꼴
  const old = { id: 'o', target: 'k', date: '2026-12-01', joins: null };
  assert.equal(normJoins(old), true);
  assert.deepEqual([promiseView(old, '2026-12-18').count, promiseView(old, '2026-12-18').past], [0, true]);
});

test('demo-reset — 시험 약속 · 참여를 지우고 cleared 에 숫자', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: 'k'.repeat(20) } });
  const R = [...alleyRoutes(ctx), ...opsRoutes(ctx)];
  try {
    const real = await mk(R, { target: 'kondae', date: '2026-12-19', by: '화양 상인회', device: A });
    const t1 = await mk(R, { target: 'kondae', date: '2026-12-20', by: 'Btest 상인회', device: T });
    await call(R, 'POST', `/api/promises/${t1.id}/join`, { body: { shop: 'Btest가게', device: T } });
    await call(R, 'POST', `/api/promises/${real.id}/join`, { body: { shop: 'Btest가게', device: T } });
    await call(R, 'POST', `/api/promises/${real.id}/join`, { body: { shop: '골목식당', device: A } });
    const r = await call(R, 'POST', '/api/ops/demo-reset', { body: {}, headers: { 'x-ops-key': 'k'.repeat(20) } });
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.cleared.promises, r.body.cleared.joins], [1, 1]);
    // 진짜 약속은 남고 · 시연 약속(demo)이 오늘 밤으로 심어짐
    let g = (await call(R, 'GET', '/api/alley/kondae')).body;
    const keep = g.promises.filter((p) => !p.demo);
    assert.deepEqual([keep.length, keep[0].id, keep[0].count], [1, real.id, 1]);
    assert.deepEqual(g.promises.filter((p) => p.demo).map((p) => [p.date === g.date, p.count]), [[true, 5]]);
    assert.equal(r.body.demo_promises, 2);
    // 시연 시계를 끄면 시연 약속은 안 보임
    ctx.clock.setOn(false);
    g = (await call(R, 'GET', '/api/alley/kondae')).body;
    assert.deepEqual(g.promises.map((p) => p.id), [real.id]);
    // 장난 약속 지우기(운영 열쇠)
    const H = { 'x-ops-key': 'k'.repeat(20) };
    assert.equal((await call(R, 'POST', '/api/ops/promise-del', { body: { id: 'none' }, headers: H })).status, 404);
    assert.equal((await call(R, 'POST', '/api/ops/promise-del', { body: { id: real.id } })).status === 200, false);
    assert.equal((await call(R, 'POST', '/api/ops/promise-del', { body: { id: real.id }, headers: H })).body.removed, real.id);
  } finally { ctx.scheduler?.stop?.(); }
});

test('골목 가게 수(members_total) — 가게 자료에서 제외 업종 뺀 수 · 상인회가 넣은 수가 있으면 그 수', async () => {
  const ctx = makeCtx();
  const R = alleyRoutes(ctx);
  let g = (await call(R, 'GET', '/api/alley/kondae')).body;
  assert.deepEqual([g.members_total, g.members_total_src], [3, 'stores']); // K1 · K2 · K3(KX 유흥 제외)
  g = (await call(R, 'GET', '/api/alley/seongsu_stn')).body;
  assert.deepEqual([g.members_total, g.members_total_src], [6, 'stores']);
  ctx.db.prepare('INSERT INTO alley_settings (area, members_total) VALUES (?, ?)').run('kondae', 40);
  g = (await call(R, 'GET', '/api/alley/kondae')).body;
  assert.deepEqual([g.members_total, g.members_total_src], [40, 'setting']);
  // 가게 자료가 없으면 null(지어내지 않음)
  const c2 = makeCtx({ files: { 'stores-8.json': { meta: {}, stores: [] } } });
  g = (await call(alleyRoutes(c2), 'GET', '/api/alley/kondae')).body;
  assert.deepEqual([g.members_total, g.members_total_src], [null, null]);
});

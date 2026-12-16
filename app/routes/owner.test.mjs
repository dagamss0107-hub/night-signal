// 사장님 기록 API 시험(메모리 DB · 서버 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev } from '../lib/testkit.mjs';
import ownerRoutes from './owner.mjs';
import coreRoutes from './core.mjs';

const A = dev('ownerA'); const B = dev('ownerB'); const C = dev('ownerC');
const body = (device, store = 'K1') => ({ device, store, close: 22, staff: 2, wage: 25000, util: 10000, ingredient: 0.35, tables: '2~3', per_table: 60000 });

test('등록 → 보기 → 쉬어요 → 이번 주 1밤 → 다른 기기로 옮김', async () => {
  const ctx = makeCtx();
  const R = [...ownerRoutes(ctx), ...coreRoutes(ctx)];
  const p = await call(R, 'POST', '/api/owner/profile', { body: body(A) });
  assert.equal(p.status, 201);
  assert.equal(p.body.ok, true);
  assert.match(p.body.owner.resume_code, /^\d{6}$/);
  assert.equal(p.body.owner.verified, true);
  assert.equal(p.body.store.id, 'K1');
  assert.equal(p.body.store.onnuri, 'match');

  const g = await call(R, 'GET', `/api/owner?device=${A}`);
  assert.equal(g.status, 200);
  assert.equal(g.body.owner.store, 'K1');
  assert.deepEqual(g.body.mission, { firstN: 0, weekNights: 0, star: false, starTonight: false });
  assert.equal(g.body.tonight.decided, null);
  assert.equal(g.body.profile.tables, '2~3');

  // /api/signal ?device= — 사장님 숫자(테이블 2.5 × 6만)로 계산
  const s = await call(R, 'GET', `/api/signal?device=${A}`);
  assert.equal(s.status, 200);
  assert.equal(s.body.B.source, 'owner');
  assert.equal(s.body.store.id, 'K1');

  const r = await call(R, 'POST', '/api/owner/rest', { body: { device: A } });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.mission.weekNights, 1);
  assert.match(r.body.line, /평소대로 .*닫아요/);
  const g2 = await call(R, 'GET', `/api/owner?device=${A}`);
  assert.equal(g2.body.tonight.decided, 'rest');
  assert.equal(g2.body.tonight.signal, s.body.signal);
  // 같은 밤 다시 눌러도 1밤
  await call(R, 'POST', '/api/owner/rest', { body: { device: A } });
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).body.mission.weekNights, 1);

  const l = await call(R, 'POST', '/api/owner/link', { body: { code: p.body.owner.resume_code, device: B } });
  assert.equal(l.status, 200);
  assert.equal(l.body.owner.device, B);
  assert.equal(l.body.mission.weekNights, 1);
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).status, 404);
  assert.equal((await call(R, 'GET', `/api/owner?device=${B}`)).body.owner.resume_code, p.body.owner.resume_code);
});

test('같은 가게 둘째 사장님은 확인 대기 · 고쳐 써도 번호 그대로', async () => {
  const ctx = makeCtx();
  const R = ownerRoutes(ctx);
  const a = await call(R, 'POST', '/api/owner/profile', { body: body(A) });
  const b = await call(R, 'POST', '/api/owner/profile', { body: body(B) });
  assert.equal(b.body.owner.verified, false);
  assert.notEqual(a.body.owner.resume_code, b.body.owner.resume_code);
  const a2 = await call(R, 'POST', '/api/owner/profile', { body: { ...body(A), close: 23, daily: true } });
  assert.equal(a2.status, 200);
  assert.equal(a2.body.created, false);
  assert.equal(a2.body.owner.resume_code, a.body.owner.resume_code);
  assert.equal(a2.body.owner.verified, true);
  assert.equal(ctx.db.prepare('SELECT close_h, daily FROM owners WHERE device = ?').get(A).close_h, 23);
  assert.equal(ctx.db.prepare('SELECT daily FROM owners WHERE device = ?').get(A).daily, 1);
});

test('틀린 값 — 기기 · 가게 · 빼기 가게 · 번호', async () => {
  const ctx = makeCtx();
  const R = ownerRoutes(ctx);
  assert.equal((await call(R, 'POST', '/api/owner/profile', { body: { device: 'short', store: 'K1' } })).status, 400);
  assert.equal((await call(R, 'POST', '/api/owner/profile', { body: body(A, 'NOPE') })).status, 404);
  assert.equal((await call(R, 'POST', '/api/owner/profile', { body: body(A, 'KX') })).status, 403);
  assert.equal((await call(R, 'POST', '/api/owner/profile', { body: { device: A } })).status, 400);
  // 가게 번호 없이 골목만
  const p = await call(R, 'POST', '/api/owner/profile', { body: { device: C, store: null, area: 'kondae', close: 22 } });
  assert.equal(p.status, 201);
  assert.equal(p.body.owner.area, 'kondae');
  assert.equal(p.body.store, null);
  assert.equal((await call(R, 'POST', '/api/owner/link', { body: { code: '12', device: A } })).status, 400);
  assert.equal((await call(R, 'POST', '/api/owner/link', { body: { code: '000000', device: A } })).status, [404, 200][Number(p.body.owner.resume_code === '000000')]);
  assert.equal((await call(R, 'POST', '/api/owner/rest', { body: { device: A } })).status, 404);
  assert.equal((await call(R, 'GET', '/api/owner?device=bad')).status, 400);
});

test('지우기 — 기록 · 정한 밤이 사라짐', async () => {
  const ctx = makeCtx();
  const R = ownerRoutes(ctx);
  await call(R, 'POST', '/api/owner/profile', { body: body(A) });
  await call(R, 'POST', '/api/owner/rest', { body: { device: A } });
  const f = await call(R, 'POST', '/api/owner/forget', { body: { device: A } });
  assert.deepEqual(f.body, { ok: true, removed: 1 });
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).status, 404);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM nights').get().n, 0);
});

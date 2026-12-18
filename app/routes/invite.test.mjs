// J31 시험 — 초대(메모리 DB · 서버 없이) · 같은 사람 같은 code · 자기 초대 안 셈 · 번호 확인 전 403 · stats 숫자 · next 계산 · 오늘 손님 수
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call } from '../lib/testkit.mjs';
import inviteRoutes, { nextStep } from './invite.mjs';
import visitRoutes from './visit.mjs';

const dev = (s) => (s + 'Q'.repeat(22)).slice(0, 22);
const J = (ip = '203.0.113.1') => ({ origin: 'http://localhost:8766', 'content-type': 'application/json', 'x-forwarded-for': ip, 'user-agent': 'ua' });
const setup = (opts = {}) => {
  const ctx = makeCtx({ env: { NH_PUBLIC_URL: 'https://desktop-ns2ti4d.taile869cc.ts.net' }, ...opts });
  const R = [...inviteRoutes(ctx), ...visitRoutes(ctx)];
  const owner = (d, area = 'kondae', verified = true) => ctx.db.prepare('INSERT OR REPLACE INTO owners (device, store, area, phone_verified_at, created_at) VALUES (?, ?, ?, ?, ?)').run(d, 'K1', area, verified ? ctx.kstIso() : null, ctx.kstIso());
  const light = (id, area) => ctx.db.prepare("INSERT INTO lights (id, store, area, shop, kind, until_hm, lit_at, biz_date, demo) VALUES (?, NULL, ?, ?, 'real', '23:59', ?, ?, 0)").run(id, area, `시험 ${id}`, ctx.kstIso(), ctx.bizNow());   // 직접 적은 가게 불(목록에 없는 가게 번호로 심으면 지도와 같은 셈에서 빠짐)
  return { ctx, R, owner, light };
};

test('사장님 초대 — 번호 확인 전 · 등록 없음 403 phone_required · 확인 뒤 같은 사람은 늘 같은 code · url', async () => {
  const { ctx, R, owner } = setup();
  const A = dev('ownerA');
  let r = await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() });
  assert.equal(r.status, 403); assert.equal(r.body.why, 'phone_required');
  owner(A, 'kondae', false);
  assert.equal((await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() })).body.why, 'phone_required');
  owner(A, 'kondae', true);
  r = await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() });
  assert.equal(r.status, 200); assert.match(r.body.code, /^[A-Za-z0-9]{10}$/);
  assert.equal(r.body.url, `https://desktop-ns2ti4d.taile869cc.ts.net/owner?inv=${r.body.code}`); assert.equal(r.body.area, 'kondae');
  const again = await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() });
  assert.equal(again.body.code, r.body.code);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM invites').get().n, 1);
  assert.ok(!JSON.stringify(ctx.db.prepare('SELECT * FROM invites').all()).includes(A));
  assert.ok(!ctx.logs.join('\n').includes(A));
});

test('손님 초대 — vid 로 같은 code · /near?inv=&area= · 사장님 code 와 다름', async () => {
  const { R } = setup();
  const g = await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('guestG'), area: 'sadang1' }, headers: J() });
  assert.equal(g.status, 200); assert.match(g.body.url, /\/near\?inv=[A-Za-z0-9]{10}&area=sadang1$/);
  const g2 = await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('guestG') }, headers: J() });
  assert.equal(g2.body.code, g.body.code);
  assert.notEqual(g.body.code, (await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('guestH') }, headers: J() })).body.code);
});

test('받아들이기 — 번호 확인한 다른 사장님만 1번 셈 · 자기 초대 · 없는 code · 확인 전 · 두 번째는 조용히 counted:false', async () => {
  const { R, owner } = setup();
  const A = dev('ownerA'); const B = dev('ownerB'); const C = dev('ownerC');
  owner(A); const code = (await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() })).body.code;
  const acc = (d, c = code) => call(R, 'POST', '/api/invite/accept', { body: { device: d, code: c }, headers: J() });
  assert.deepEqual((await acc(A)).body, { ok: true, counted: false });   // 자기 초대
  assert.deepEqual((await acc(B, 'ZZZZZZZZZZ')).body, { ok: true, counted: false });   // 없는 code
  owner(B, 'kondae', false); assert.deepEqual((await acc(B)).body, { ok: true, counted: false });   // 번호 확인 전
  owner(B, 'kondae', true); assert.deepEqual((await acc(B)).body, { ok: true, counted: true });
  assert.deepEqual((await acc(B)).body, { ok: true, counted: false });   // 이미 센 기기
  owner(C); assert.equal((await acc(C)).body.counted, true);
  assert.equal((await call(R, 'GET', `/api/invite/stats?code=${code}`)).body.owners, 2);
});

test('숫자 — visits(그 꼬리표로 들어온 서로 다른 기기 · 안쪽 뺌) · owners · lit · next(3 · 5 · 10)', async () => {
  const { R, owner, light } = setup();
  const A = dev('ownerA'); owner(A, 'kondae');
  const code = (await call(R, 'POST', '/api/invite', { body: { kind: 'owner', device: A }, headers: J() })).body.code;
  const visit = (v, ip, inner = false) => call(R, 'POST', '/api/visit', { body: { vid: dev(v), page: '/owner', inv: code }, headers: inner ? { origin: 'http://localhost:8766', 'content-type': 'application/json' } : J(ip) });
  await visit('v1', '198.51.100.1'); await visit('v1', '198.51.100.1'); await visit('v2', '198.51.100.2'); await visit('film', null, true);
  for (const id of ['L1', 'L2', 'L3', 'L4']) light(id, 'kondae'); light('L9', 'sadang1');
  const s = (await call(R, 'GET', `/api/invite/stats?device=${A}`)).body;
  assert.deepEqual([s.code, s.visits, s.owners, s.area, s.lit], [code, 2, 0, 'kondae', 4]);
  assert.deepEqual(s.next, { step: 1, need: 1 });
  // 손님 code 는 area 가 없으면 lit · next 가 null
  const gv = dev('guestG'); await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: gv }, headers: J() });
  const gs = (await call(R, 'GET', `/api/invite/stats?vid=${gv}`)).body;
  assert.deepEqual([gs.visits, gs.area, gs.lit, gs.next], [0, null, null, null]);
  assert.equal((await call(R, 'GET', '/api/invite/stats?code=bad')).status, 400);
});

test('막는 것 — Origin 403 · JSON 415 · kind · id 꼴 400 · 사람당 하루 50번 429', async () => {
  const { R } = setup();
  assert.equal((await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('g') }, headers: { ...J(), origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('g') }, headers: { ...J(), 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await call(R, 'POST', '/api/invite', { body: { kind: 'boss', vid: dev('g') }, headers: J() })).status, 400);
  assert.equal((await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: 'short' }, headers: J() })).status, 400);
  let last;
  for (let i = 0; i < 51; i++) last = await call(R, 'POST', '/api/invite', { body: { kind: 'guest', vid: dev('spam') }, headers: J() });
  assert.equal(last.status, 429);
});

test('오늘 손님 수 — /near 를 연 서로 다른 기기 · 전체 기기 · 안쪽 뺌', async () => {
  const { R } = setup();
  const v = (id, page, inner = false) => call(R, 'POST', '/api/visit', { body: { vid: dev(id), page }, headers: inner ? { origin: 'http://localhost:8766', 'content-type': 'application/json' } : J('192.0.2.' + id.length) });
  await v('n1', '/near'); await v('n1', '/near'); await v('n2', '/near'); await v('o1', '/owner'); await v('film', '/near', true);
  assert.deepEqual((await call(R, 'GET', '/api/visit/today')).body, { ok: true, near_devices: 2, all_devices: 3 });
});

test('next 계산', () => {
  assert.deepEqual([nextStep(0), nextStep(2), nextStep(3), nextStep(5), nextStep(9), nextStep(10), nextStep(30)],
    [{ step: 0, need: 3 }, { step: 0, need: 1 }, { step: 1, need: 2 }, { step: 2, need: 5 }, { step: 2, need: 1 }, { step: 3, need: 0 }, { step: 3, need: 0 }]);
});

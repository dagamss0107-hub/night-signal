// 운영 API 시험 — 장난 불 찾기 · 끄기(12/18 · 1차 투표 대비) · 메모리 DB · 서버 없이
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev } from '../lib/testkit.mjs';
import lightsRoutes from './lights.mjs';
import opsRoutes from './ops.mjs';

const A = dev('devA'); const B = dev('devB');
const KEY = 'k'.repeat(20);
const H = { 'x-ops-key': KEY };

test('light-list · light-del — 열쇠 필요 · 불 번호 · 가게 번호 · 이름만 적은 장난 불 · 기록은 남음', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } });
  const R = [...lightsRoutes(ctx), ...opsRoutes(ctx)];
  try {
    // 진짜 가게(K1)를 남의 기기가 켬 + 목록에 없는 이름을 적어 켠 불
    const p1 = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', kind: 'real', until: '23:00' } });
    assert.equal(p1.status, 201);
    const p2 = await call(R, 'POST', '/api/lights', { body: { device: B, target: 'kondae', shop: '장난 가게', until: '23:30' } });
    assert.equal(p2.status, 201);
    const biz = ctx.bizNow();
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM nights WHERE device = ? AND biz_date = ?').get(A, biz).n, 1);

    // 열쇠 없으면 403
    assert.equal((await call(R, 'GET', '/api/ops/lights')).status, 403);
    assert.equal((await call(R, 'POST', '/api/ops/light-del', { body: { id: 'x' } })).status, 403);

    // 목록 · 이름으로 좁히기
    let l = await call(R, 'GET', '/api/ops/lights', { headers: H });
    assert.equal(l.status, 200);
    assert.equal(l.body.n, 2);
    const k1 = l.body.lights.find((x) => x.store === 'K1');
    assert.deepEqual([k1.kind, k1.nm, k1.dev], ['real', '건대한식', A.slice(0, 6)]);
    l = await call(R, 'GET', `/api/ops/lights?q=${encodeURIComponent('장난')}`, { headers: H });
    assert.deepEqual(l.body.lights.map((x) => x.nm), ['장난 가게']);
    const prank = l.body.lights[0];

    // 잘못된 요청
    assert.equal((await call(R, 'POST', '/api/ops/light-del', { body: {}, headers: H })).status, 400);
    assert.equal((await call(R, 'POST', '/api/ops/light-del', { body: { id: 'none' }, headers: H })).status, 404);

    // 이름만 적은 장난 불 = 불 번호로 끔
    let d = await call(R, 'POST', '/api/ops/light-del', { body: { id: prank.id }, headers: H });
    assert.equal(d.status, 200);
    assert.deepEqual([d.body.canceled, d.body.lights[0].nm], [1, '장난 가게']);
    // 진짜 가게 불 = 가게 번호를 id 칸에 넣어도 찾음 · 그 기기의 오늘 '엽니다' 기록도 거둠
    d = await call(R, 'POST', '/api/ops/light-del', { body: { id: 'K1' }, headers: H });
    assert.deepEqual([d.status, d.body.canceled, d.body.lights[0].kind], [200, 1, 'real']);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM nights WHERE device = ? AND biz_date = ?').get(A, biz).n, 0);

    // 손님 지도에서 사라짐 · 줄은 지우지 않고 canceled_at 이 찍힘 · 서버 기록 한 줄
    const g = await call(R, 'GET', '/api/lights?area=kondae');
    assert.equal(g.body.lights.filter((x) => x.kind !== 'tip').length, 0);
    assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM lights WHERE canceled_at IS NOT NULL').get().n, 2);
    assert.equal(ctx.logs.filter((x) => x.startsWith('운영 불 끔')).length, 2);
    // 다시 끄면 404 · 목록은 0
    assert.equal((await call(R, 'POST', '/api/ops/light-del', { body: { store: 'K1' }, headers: H })).status, 404);
    assert.equal((await call(R, 'GET', '/api/ops/lights', { headers: H })).body.n, 0);
  } finally { ctx.scheduler?.stop?.(); }
});

test('문자 운영(12/18 J21) — sms-list 는 가린 번호 · sms-resend 는 못 보낸 줄만 · sms-signal 은 ① 틀 · /api/ops 남은 수', async () => {
  const { createSmsWorker } = await import('../lib/sms.mjs');
  const { newPiiKey } = await import('../lib/pii.mjs');
  const ownerRoutes = (await import('./owner.mjs')).default;
  const P = (n) => '010' + String(n).padStart(8, '0');
  const ctx = makeCtx({ env: { OPS_KEY: KEY, NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0', NH_PII_KEY: newPiiKey(), NH_PUBLIC_URL: 'https://example.ts.net' } });
  let fail = true; let lastText = '';
  ctx._sms = createSmsWorker(ctx, { sender: async (_p, t) => { lastText = t; return fail ? { ok: false, why: '문자 폰이 못 보냄(폰 · 잠금 · 연결)', ms: 3 } : { ok: true, ms: 4 }; } });
  const R = [...lightsRoutes(ctx), ...opsRoutes(ctx), ...ownerRoutes(ctx)];
  const J = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  try {
    await call(R, 'POST', '/api/owner/profile', { body: { device: A, store: 'K1', close: 22, staff: 2, wage: 25000, util: 10000 } });
    // ⓪ 인증번호 — 못 보냄 · 운영 다시 보내기는 안 됨(새 번호로 다시 받기)
    const p = await call(R, 'POST', '/api/owner/phone', { body: { device: A, phone: P(1), agree: true }, headers: J });
    assert.deepEqual([p.body.sms.kind, p.body.phone_verified], ['code', false]);
    await ctx._sms.idle();
    assert.equal((await call(R, 'GET', '/api/ops/sms')).status, 403);
    let l = await call(R, 'GET', '/api/ops/sms', { headers: H });
    const c0 = l.body.rows.find((x) => x.kind === 'code');
    assert.deepEqual([c0.phone, c0.status, c0.verified, l.body.summary.failed_today], ['010-****-0001', 'failed', false, 1]);
    assert.equal(JSON.stringify(l.body).match(/010\d{8}/), null);
    assert.equal((await call(R, 'POST', '/api/ops/sms-resend', { body: { id: p.body.sms.id }, headers: H })).status, 409);
    // 확인 전에는 운영 신호 문자도 안 감
    assert.equal((await call(R, 'POST', '/api/ops/sms-signal', { body: { device: A.slice(0, 8) }, headers: H })).status, 409);
    // 다시 받기 → 보냄 → 문자로 온 숫자로 확인 → ① 은 못 보냄 → 운영이 다시 보냄
    fail = false;
    await call(R, 'POST', '/api/owner/phone', { body: { device: A, phone: P(1), agree: true }, headers: J });
    await ctx._sms.idle();
    const code = (lastText.match(/인증번호 (\d{6})/) || [])[1];
    assert.match(code || '', /^\d{6}$/);
    fail = true;
    const v = await call(R, 'POST', '/api/owner/phone/verify', { body: { device: A, code }, headers: J });
    assert.deepEqual([v.status, v.body.verified, v.body.sms.kind], [200, true, 'confirm']);
    await ctx._sms.idle();
    assert.equal(ctx.db.prepare('SELECT status FROM sms_queue WHERE id = ?').get(v.body.sms.id).status, 'failed');
    fail = false;
    const rs = await call(R, 'POST', '/api/ops/sms-resend', { body: { id: v.body.sms.id }, headers: H });
    assert.deepEqual([rs.status, rs.body.status], [200, 'queued']);
    await ctx._sms.idle();
    assert.equal(ctx.db.prepare('SELECT status FROM sms_queue WHERE id = ?').get(v.body.sms.id).status, 'sent');
    assert.equal((await call(R, 'POST', '/api/ops/sms-resend', { body: { id: v.body.sms.id }, headers: H })).status, 409);
    const sg = await call(R, 'POST', '/api/ops/sms-signal', { body: { device: A.slice(0, 8) }, headers: H });
    assert.equal(sg.status, 200);
    assert.match(sg.body.first_line, /^\[밤장사 신호등\] 오늘 밤 신호 · /);
    assert.equal(JSON.stringify(sg.body).match(/010\d{8}/), null);
    await ctx._sms.idle();
    assert.equal(ctx.db.prepare("SELECT status FROM sms_queue WHERE kind = 'signal'").get().status, 'sent');
    const s = await call(R, 'GET', '/api/ops', { headers: H });
    // 보냄 = ⓪(두 번째) · ① · 운영 신호 / 남은 수 = 200 − (보냄 3 + ② 대기 1)
    assert.deepEqual([s.body.sms.mode, s.body.sms.key, s.body.sms.sent_today, s.body.sms.remaining_today, s.body.sms.gate.why], ['main', true, 3, 196, 'off']);
    assert.equal(ctx.logs.some((x) => x.includes(code)), false);   // 기록에 인증번호 없음
    // sms-list 줄에 번호 확인 여부 · /api/ops 문 까닭 한 줄
    l = await call(R, 'GET', '/api/ops/sms', { headers: H });
    assert.deepEqual([l.body.rows.every((x) => x.verified === true), l.body.summary.gate.note, l.body.summary.gate.verified_owners], [true, '문 꺼짐(스위치 기본)', 1]);
  } finally { ctx.scheduler?.stop?.(); ctx._sms.stop(); }
});

test('문자만 끄고 켜기(12/18 J21 · sms-mode) — 서버를 안 끄고 off → 줄에 있던 문자 거둠 · 새 요청은 mode_off · [엽니다] 문 열림 → main 으로 되돌리면 다음 문자부터 나감', async () => {
  const { phoneGate } = await import('../lib/sms.mjs');
  const { newPiiKey } = await import('../lib/pii.mjs');
  const ownerRoutes = (await import('./owner.mjs')).default;
  const P = (n) => '010' + String(n).padStart(8, '0');
  const ctx = makeCtx({ env: { OPS_KEY: KEY, NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0', NH_PII_KEY: newPiiKey(), NH_PUBLIC_URL: 'https://example.ts.net', NH_OWNER_NEEDS_PHONE: '1' } });
  const sent = []; let hold = null;
  ctx._smsSender = async (_p, t) => { if (hold) await hold; sent.push(t); return { ok: true, ms: 1 }; };   // 일꾼을 다시 만들어도 진짜 ssh 는 안 나감
  const R = [...opsRoutes(ctx), ...ownerRoutes(ctx)];
  const J = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  const phone = (device, n, more = {}) => call(R, 'POST', '/api/owner/phone', { body: { device, phone: P(n), agree: true, ...more }, headers: J });
  const had = process.env.NH_SMS_MODE;
  try {
    assert.equal((await call(R, 'POST', '/api/ops/sms-mode', { body: { mode: 'off' } })).status, 403);              // 열쇠 없이는 안 됨
    assert.equal((await call(R, 'POST', '/api/ops/sms-mode', { body: { mode: 'x' }, headers: H })).status, 400);
    assert.equal(phoneGate(ctx).why, 'on');
    // 문자 폰이 한 건을 붙잡고 있고(보내는 중) 그 뒤에 한 건이 줄에 서 있음
    let go; hold = new Promise((r) => { go = r; });
    await phone(A, 1, { shop: '시연 식당' });
    const w0 = ctx._sms;
    const p2 = await phone(B, 2, { shop: '시연 주점' });
    assert.equal(p2.body.sms.status, 'queued');
    const off = await call(R, 'POST', '/api/ops/sms-mode', { body: { mode: 'off' }, headers: H });
    assert.deepEqual([off.status, off.body.before, off.body.mode, off.body.dropped, off.body.summary.mode, off.body.summary.queued, off.body.summary.gate.why],
      [200, 'main', 'off', 2, 'off', 0, 'sms_not_main']);
    go(); hold = null;
    await w0.idle();
    assert.equal(sent.length, 1);                                                                                   // 보내는 중이던 한 건만 끝까지 · 줄에 있던 것은 안 나감
    assert.deepEqual({ ...ctx.db.prepare('SELECT status, why, code_enc FROM sms_queue WHERE id = ?').get(p2.body.sms.id) }, { status: 'expired', why: 'mode_off', code_enc: null });
    // 꺼진 동안 — 새 요청은 저장만(mode_off) · 문은 열려 있음
    const p3 = await phone(B, 2);
    assert.deepEqual([p3.status, p3.body.sms.send, p3.body.sms.why, sent.length, phoneGate(ctx).closed], [200, false, 'mode_off', 1, false]);
    // 다시 켬 → 다음 문자부터 나감
    const on = await call(R, 'POST', '/api/ops/sms-mode', { body: { mode: 'main' }, headers: H });
    assert.deepEqual([on.body.before, on.body.mode, on.body.dropped, on.body.summary.gate.why], ['off', 'main', 0, 'on']);
    const p4 = await phone(B, 2);
    assert.equal(p4.body.sms.send, true);
    await ctx._sms.idle();
    assert.equal(sent.length, 2);
    assert.equal(ctx.logs.some((x) => /010\d{8}/.test(x)), false);
  } finally {
    if (had == null) delete process.env.NH_SMS_MODE; else process.env.NH_SMS_MODE = had;
    ctx.scheduler?.stop?.(); ctx._sms?.stop?.();
  }
});

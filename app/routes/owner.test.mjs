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
  // 옮기는 데 쓴 번호는 새 번호로 바뀜(12/18 보안 — 같은 번호로 또 옮기지 못하게)
  const moved = (await call(R, 'GET', `/api/owner?device=${B}`)).body.owner.resume_code;
  assert.match(moved, /^\d{6}$/);
  assert.notEqual(moved, p.body.owner.resume_code);
  assert.equal(l.body.owner.resume_code, moved);
});

test('이어 쓰기 번호 맞히기 막기 — 기기 5번 · 같은 IP 20번 / 10분 · 전체 100번 / 1시간 · 잠긴 동안은 맞는 번호도 안 받음 · 쓴 번호는 다시 못 씀', async () => {
  let t = Date.parse('2026-12-18T21:00:00+09:00');
  const ctx = makeCtx({ realNow: () => t });
  ctx.realNow = () => t;
  const R = ownerRoutes(ctx);
  const code = (await call(R, 'POST', '/api/owner/profile', { body: body(A) })).body.owner.resume_code;
  let seq = 0;
  const avoid = new Set([code]);   // 진짜 번호(옮긴 뒤 새 번호 포함)는 틀린 번호로 쓰지 않음
  const wrongCode = () => { let c; do { c = String(100000 + (seq++ % 800000)); } while (avoid.has(c)); return c; };
  let wrong = 0;   // 서버가 센 틀린 횟수(404)
  const tryWrong = async (device, ip) => {
    const r = await call(R, 'POST', '/api/owner/link', { body: { device, code: wrongCode() }, headers: ip ? { 'x-forwarded-for': ip } : {} });
    if (r.status === 404) wrong++;
    return r;
  };

  // ① 기기: 다섯 번 틀리면 여섯 번째부터 429 — 맞는 번호를 넣어도 잠긴 동안은 안 받음 · 다른 기기는 상관없음
  for (let i = 0; i < 5; i++) assert.equal((await tryWrong(B)).status, 404);
  const locked = await call(R, 'POST', '/api/owner/link', { body: { device: B, code } });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.why, 'too_many');
  assert.ok(locked.body.retry_after_s > 0 && locked.body.retry_after_s <= 600);
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).status, 200);   // 기록은 그대로 A 것
  assert.equal((await tryWrong(C)).status, 404);

  // ② 10분이 지나면 풀림 → 맞는 번호로 옮김 → 그 번호는 새 번호로 바뀌어 다시 못 씀
  t += 10 * 60000 + 1000;
  const ok = await call(R, 'POST', '/api/owner/link', { body: { device: B, code } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.owner.device, B);
  assert.notEqual(ok.body.owner.resume_code, code);
  avoid.add(ok.body.owner.resume_code);
  const again = await call(R, 'POST', '/api/owner/link', { body: { device: dev('reuse1'), code } });
  assert.equal(again.status, 404);
  wrong++;
  assert.equal((await call(R, 'GET', `/api/owner?device=${B}`)).status, 200);

  // ③ 같은 IP: 기기를 바꿔 가며 틀려도 20번까지 · 다른 IP 는 상관없음
  for (let i = 0; i < 20; i++) assert.equal((await tryWrong(dev(`ipa${i}`), '203.0.113.9')).status, 404);
  assert.equal((await tryWrong(dev('ipa20'), '203.0.113.9')).status, 429);
  assert.equal((await tryWrong(dev('ipb0'), '198.51.100.7')).status, 404);

  // ④ 서버 전체: 기기 · IP 를 다 바꿔도 1시간에 100번까지 → 그 뒤로는 누구든 429 · 1시간 뒤 풀림
  for (let i = 0; wrong < 100; i++) assert.equal((await tryWrong(dev(`all${i}`), `192.0.2.${i % 250}`)).status, 404);
  assert.equal(wrong, 100);
  const all = await tryWrong(dev('fresh1'), '192.0.2.251');
  assert.equal(all.status, 429);
  assert.ok(all.body.retry_after_s > 600);
  assert.equal((await call(R, 'POST', '/api/owner/link', { body: { device: dev('fresh2'), code: ok.body.owner.resume_code } })).status, 429);
  t += 60 * 60000 + 1000;
  assert.equal((await tryWrong(dev('fresh3'), '192.0.2.252')).status, 404);
  // 풀린 뒤에는 새 번호로 옮길 수 있음(자기 번호를 자기 기기에서 넣으면 그대로)
  const self = await call(R, 'POST', '/api/owner/link', { body: { device: B, code: ok.body.owner.resume_code } });
  assert.equal(self.status, 200);
  assert.equal(self.body.owner.resume_code, ok.body.owner.resume_code);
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

test('직접 적은 가게 — 고른 업종을 저장해 서버 셈(device 신호 · 예약기 길)이 그 업종 기준 · 틀린 업종은 조용히 무시(12/18 J12)', async () => {
  const { runSignal } = await import('../lib/signal-run.mjs');
  const ctx = makeCtx();
  const R = [...ownerRoutes(ctx), ...coreRoutes(ctx)];
  const mine = (device, extra = {}) => ({ device, store: null, area: 'kondae', close: 22, staff: 1, wage: 15000, util: 5000, ...extra });
  // 한식으로 등록(테이블 수 없음 → 골목 평균) → 서버가 혼자 부르는 신호도 한식 기준
  let p = await call(R, 'POST', '/api/owner/profile', { body: mine(A, { industry: '한식음식점' }) });
  assert.equal(p.status, 201);
  assert.deepEqual([p.body.owner.store, p.body.owner.area, p.body.owner.industry], [null, 'kondae', '한식음식점']);
  assert.equal(ctx.db.prepare('SELECT ind FROM owners WHERE device = ?').get(A).ind, '한식음식점');
  const s = await call(R, 'GET', `/api/signal?device=${A}`);
  assert.equal(s.status, 200);
  assert.deepEqual([s.body.store.ind, s.body.B.source], ['한식음식점', 'alley']);
  // 예약기(18:00)와 같은 부름 — 가게 없이 ownerRow 만
  const o = ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(A);
  const viaSched = runSignal(ctx, { st: null, target: ctx.findTarget('kondae'), ownerRow: o, useFix: false });
  assert.deepEqual([viaSched.store.ind, viaSched.B.source, viaSched.B.value], ['한식음식점', 'alley', s.body.B.value]);
  // 주소로 넘긴 업종이 있으면 그게 먼저(화면 미리 보기)
  const s2 = await call(R, 'GET', `/api/signal?device=${A}&industry=${encodeURIComponent('커피-음료')}`);
  assert.equal(s2.body.store.ind, '커피-음료');
  // 업종 없이 고쳐 써도(옛 화면) 전 업종 그대로 · 목록 밖 값도 무시(400 아님)
  p = await call(R, 'POST', '/api/owner/profile', { body: mine(A, { close: 23 }) });
  assert.deepEqual([p.status, p.body.owner.industry], [200, '한식음식점']);
  p = await call(R, 'POST', '/api/owner/profile', { body: mine(A, { industry: '모르는업종' }) });
  assert.deepEqual([p.status, p.body.owner.industry], [200, '한식음식점']);
  // 업종을 안 고른 직접 적은 가게 = 지금처럼 외식 전체
  p = await call(R, 'POST', '/api/owner/profile', { body: mine(B, { industry: '' }) });
  assert.deepEqual([p.status, p.body.owner.industry], [201, null]);
  assert.equal((await call(R, 'GET', `/api/signal?device=${B}`)).body.B.source, 'food_total');
  // 목록 가게로 바꾸면 가게 업종이 먼저(보낸 업종은 안 씀)
  p = await call(R, 'POST', '/api/owner/profile', { body: { ...body(A, 'K2'), industry: '한식음식점' } });
  assert.deepEqual([p.body.owner.store, p.body.owner.industry], ['K2', '호프-간이주점']);
});

test('시연 문자(12/18 J21 · 인증 먼저) — 한 요청 등록 · 잠근 번호 · ⓪ 인증번호만 · 맞으면 ① 바로 ② 1분 뒤 · 틀림 · 시간 지남 · 5번 · JSON · Origin · 기한 · 열쇠 · 지우기 · forget', async () => {
  const { createSmsWorker } = await import('../lib/sms.mjs');
  const { newPiiKey, openPhone, piiKeys } = await import('../lib/pii.mjs');
  const P = (n) => '010' + String(n).padStart(8, '0');   // 번호는 실행 중에 만듦(파일에 번호 꼴을 안 남김)
  const raw11 = /010\d{8}/;
  const KEY = newPiiKey();
  const CODE = String(246810);   // dry 시험 서버 전용 고정 인증번호(main 에서는 안 씀)
  const { fixtureFiles } = await import('../lib/testkit.mjs');
  const targets = [...fixtureFiles()['targets.json'], { key: 'sadang1', label: '사당1동 먹자골목', dalbit: '사당1동 먹자골목', trdar_cd: '3120053', gu: '동작구', dong: '사당1동', place: null, center: [37.48, 126.98] }];
  const ctx = makeCtx({ env: { NH_SMS_MODE: 'dry', NH_PII_KEY: KEY, NH_PUBLIC_URL: 'https://example.ts.net', NH_SMS_TEST_CODE: CODE }, files: { 'targets.json': targets } });   // 시연 시계 12/18 21:30
  ctx._sms = createSmsWorker(ctx);
  const R = [...ownerRoutes(ctx), ...coreRoutes(ctx)];
  const H = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  const post = (body, headers = H) => call(R, 'POST', '/api/owner/phone', { body, headers });
  const verify = (body, headers = H) => call(R, 'POST', '/api/owner/phone/verify', { body, headers });
  // 지킴: JSON 아님 415 · Origin 다름 403 · 꼴 · 동의 · 등록 전인데 가게 이름 없음
  assert.equal((await post({ device: A, phone: P(1), agree: true, shop: '시연 식당' }, { origin: H.origin })).status, 415);
  assert.equal((await post({ device: A, phone: P(1), agree: true, shop: '시연 식당' }, { ...H, origin: 'https://evil.example' })).status, 403);
  assert.equal((await post({ device: A, phone: P(1), agree: true, shop: '시연 식당' }, { 'content-type': 'application/json' })).status, 403);
  assert.equal((await post({ device: A, phone: '011' + '12345678', agree: true, shop: '시연 식당' })).status, 400);
  assert.deepEqual([(await post({ device: A, phone: P(1), shop: '시연 식당' })).body.error], ['문자 받기에 동의해 주세요']);
  assert.deepEqual([(await post({ device: A, phone: P(1), agree: true })).body.error], ['가게 이름을 넣어 주세요']);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM owners WHERE device = ?').get(A).n, 0);   // 실패한 요청은 아무것도 안 남김
  // 한 요청으로 등록 + 번호 + ⓪ 인증번호 한 건만(신호 · 불 안내 · 주소 없음)
  let r = await post({ device: A, phone: P(1), agree: true, shop: '시연 식당<b>', extra: 'x' });
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.registered_now, r.body.phone, r.body.shop, r.body.area, r.body.phone_verified, r.body.sms.kind, r.body.sms.send, r.body.verify.sent, r.body.verify.tries_left],
    [true, '010-****-0001', '시연 식당b', 'sadang1', false, 'code', true, true, 5]);
  assert.equal(JSON.stringify(r.body).match(raw11), null);
  let o = ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(A);
  assert.equal(JSON.stringify(o).match(raw11), null);                       // DB 줄에도 원문 없음
  assert.equal(JSON.stringify(o).includes(CODE), false);                     // 인증번호 원문도 없음(HMAC 만)
  assert.equal(openPhone(piiKeys({ NH_PII_KEY: KEY }), o.phone), P(1));      // 열쇠로만 풂
  assert.deepEqual([o.phone_mask, o.demo, o.ind, o.area, o.phone_verified_at], ['010-****-0001', 1, '한식음식점', 'sadang1', null]);
  let q = ctx.db.prepare('SELECT * FROM sms_queue WHERE device = ? ORDER BY id').all(A);
  assert.deepEqual(q.map((x) => x.kind), ['code']);
  assert.equal(q[0].text, '[밤장사 신호등] 인증번호 {{CODE}}\n10분 안에 화면에 넣어 주세요. 해커톤 시연이에요 · 직접 요청하지 않으셨다면 무시해 주세요.');
  await ctx._sms.idle();
  q = ctx.db.prepare('SELECT * FROM sms_queue WHERE device = ? ORDER BY id').all(A);
  assert.deepEqual([q[0].status, q[0].code_enc, JSON.stringify(q).includes(CODE)], ['dry', null, false]);   // 보낸 뒤 잠근 인증번호도 지움
  let g = await call(R, 'GET', `/api/owner/phone?device=${A}`);
  assert.deepEqual([g.body.phone, g.body.phone_verified, g.body.verify.pending, g.body.verify.tries_left], ['010-****-0001', false, true, 5]);
  // 틀림 → 남은 4번 · 꼴 아님 400
  assert.deepEqual([(await verify({ device: A, code: '12345' })).body.why], ['format']);
  r = await verify({ device: A, code: CODE === '000000' ? '111111' : '000000' });
  assert.deepEqual([r.status, r.body.why, r.body.tries_left], [400, 'wrong', 4]);
  assert.equal((await verify({ device: A, code: CODE }, { 'content-type': 'application/json', origin: 'https://evil.example' })).status, 403);
  // 맞음 → 확인 + ① 바로 · ② 1분 뒤
  r = await verify({ device: A, code: CODE });
  assert.deepEqual([r.status, r.body.verified, r.body.sms.kind, r.body.sms.send, r.body.sms.next.kind, r.body.sms.next.status], [200, true, 'confirm', true, 'near', 'queued']);
  q = ctx.db.prepare('SELECT * FROM sms_queue WHERE device = ? ORDER BY id').all(A);
  assert.deepEqual(q.map((x) => x.kind), ['code', 'confirm', 'near']);
  assert.equal(JSON.stringify(q).match(raw11), null);
  assert.match(q[1].text, /^\[밤장사 신호등\] 오늘 밤 신호 · (초록|노랑|빨강)\n'시연 식당b' 사장님, /);
  assert.match(q[1].text, /(대략 · 사당1동 한식 예시)/);
  assert.match(q[1].text, /근거 보기 https:\/\/example\.ts\.net\/owner\n※ 해커톤 시연 문자예요\.$/);
  assert.ok(q[2].due_at > q[1].created_at);                                // ② 는 보낼 시각이 1분 뒤
  assert.deepEqual([(await call(R, 'GET', `/api/owner?device=${A}`)).body.owner.phone_verified, (await verify({ device: A, code: CODE })).body.already], [true, true]);
  // 확인된 같은 번호 다시 → 문자 없음
  r = await post({ device: A, phone: P(1), agree: true, shop: '시연 식당b' });
  assert.deepEqual([r.body.already, r.body.phone_verified], [true, true]);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM sms_queue WHERE device = ?').get(A).n, 3);
  // 이미 등록한 사장님(목록 가게)은 그 가게 · 골목 기준
  await call(R, 'POST', '/api/owner/profile', { body: body(B) });
  r = await post({ device: B, phone: P(2), agree: true });
  assert.deepEqual([r.body.registered_now, r.body.shop, r.body.sms.why], [false, '건대한식', 'open']);
  assert.equal((await verify({ device: B, code: CODE })).status, 200);
  assert.match(ctx.db.prepare("SELECT text FROM sms_queue WHERE device = ? AND kind = 'confirm'").get(B).text, /대략 · 건대 맛의거리 한식 기준/);
  // 시간 지남 410 · 5번 틀림 429 · 다시 받기는 하루 2번(3번째 per_code)
  await call(R, 'POST', '/api/owner/profile', { body: body(C, 'K2') });
  r = await post({ device: C, phone: P(3), agree: true });
  ctx.db.prepare("UPDATE owners SET code_exp = '2000-01-01T00:00:00+09:00' WHERE device = ?").run(C);
  assert.deepEqual([(await verify({ device: C, code: CODE })).status], [410]);
  r = await post({ device: C, phone: P(3), agree: true });
  assert.deepEqual([r.body.sms.send, r.body.verify.tries_left], [true, 5]);
  for (let i = 0; i < 4; i++) assert.equal((await verify({ device: C, code: '999999' === CODE ? '888888' : '999999' })).status, 400);
  assert.deepEqual([(await verify({ device: C, code: '999999' === CODE ? '888888' : '999999' })).status, (await verify({ device: C, code: CODE })).status], [429, 400]);
  r = await post({ device: C, phone: P(3), agree: true });
  assert.deepEqual([r.body.sms.send, r.body.sms.why], [false, 'per_code']);
  // 지우기(아직 안 나간 ② 도 거둠 · 확인 풀림) · forget
  r = await post({ device: A, phone: null });
  assert.deepEqual([r.status, r.body.phone], [200, null]);
  assert.equal(ctx.db.prepare("SELECT status FROM sms_queue WHERE device = ? AND kind = 'near'").get(A).status, 'expired');
  assert.deepEqual({ ...ctx.db.prepare('SELECT phone, phone_mask, phone_verified_at FROM owners WHERE device = ?').get(A) }, { phone: null, phone_mask: null, phone_verified_at: null });
  await call(R, 'POST', '/api/owner/forget', { body: { device: B } });
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM sms_queue WHERE device = ?').get(B).n, 0);
  // 열쇠 없음 503 · 기한 지남 403
  const c2 = makeCtx({ env: { NH_SMS_MODE: 'dry', NH_PUBLIC_URL: 'https://example.ts.net' } });
  assert.equal((await call(ownerRoutes(c2), 'POST', '/api/owner/phone', { body: { device: C, phone: P(3), agree: true, shop: 'x' }, headers: H })).status, 503);
  const c3 = makeCtx({ env: { NH_SMS_MODE: 'dry', NH_PII_KEY: KEY, NH_PUBLIC_URL: 'https://example.ts.net', NH_SMS_UNTIL: '2000-01-01T00:00:00+09:00' } });
  assert.equal((await call(ownerRoutes(c3), 'POST', '/api/owner/phone', { body: { device: C, phone: P(3), agree: true, shop: 'x' }, headers: H })).status, 403);
  // 기록 어디에도 번호 원문 · 인증번호 없음
  assert.equal(ctx.logs.some((l) => raw11.test(l) || l.includes(CODE)), false);
  ctx._sms.stop();
});

test('[엽니다] 문(12/18 J21 · NH_OWNER_NEEDS_PHONE=1) — 확인 전 403 phone_required · 확인 뒤 켜짐 · 불 줄 test · phone_verified · 문자 길 막히면 저절로 열림 · 스위치 꺼지면 그대로', async () => {
  const { createSmsWorker, phoneGate, smsConfig } = await import('../lib/sms.mjs');
  const { newPiiKey } = await import('../lib/pii.mjs');
  const lightsRoutes = (await import('./lights.mjs')).default;
  const P = (n) => '010' + String(n).padStart(8, '0');
  const env = { NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0', NH_PII_KEY: newPiiKey(), NH_PUBLIC_URL: 'https://example.ts.net', NH_OWNER_NEEDS_PHONE: '1' };
  const ctx = makeCtx({ env });
  let lastText = ''; let fail = false;
  ctx._sms = createSmsWorker(ctx, { sender: async (_p, t) => { lastText = t; return fail ? { ok: false, why: 'x', ms: 1 } : { ok: true, ms: 1 }; } });
  const R = [...ownerRoutes(ctx), ...lightsRoutes(ctx), ...coreRoutes(ctx)];
  const J = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  try {
    await call(R, 'POST', '/api/owner/profile', { body: body(A) });
    assert.deepEqual(phoneGate(ctx), { needs: true, closed: true, why: 'on' });
    // 시험 길(J54): dry + 시험용 인증번호가 있으면 문을 닫은 채 둠(시험 포트에서 끝까지 보려고) · 시험용 인증번호가 없는 dry 는 전처럼 열림
    assert.deepEqual(phoneGate(ctx, smsConfig({ ...env, NH_SMS_MODE: 'dry', NH_SMS_TEST_CODE: '123456' })), { needs: true, closed: true, why: 'on' });
    assert.equal(phoneGate(ctx, smsConfig({ ...env, NH_SMS_MODE: 'dry' })).closed, false);
    assert.equal(phoneGate(ctx, smsConfig({ ...env, NH_SMS_MODE: 'off', NH_SMS_TEST_CODE: '123456' })).closed, false);
    let l = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: '23:00' } });
    assert.deepEqual([l.status, l.body.why, l.body.try], [403, 'phone_required', '/try']);   // 인증 못 하면 1분 체험 길을 같이 실어 줌
    assert.equal((await call(R, 'POST', '/api/lights', { body: { target: 'kondae', shop: '이름만', until: '23:00' } })).status, 403);   // 기기 없는 옛 꼴도 막힘
    await call(R, 'POST', '/api/owner/phone', { body: { device: A, phone: P(1), agree: true }, headers: J });
    await ctx._sms.idle();
    const code = (lastText.match(/인증번호 (\d{6})/) || [])[1];
    assert.equal((await call(R, 'POST', '/api/owner/phone/verify', { body: { device: A, code }, headers: J })).status, 200);
    l = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: '23:00' } });
    assert.equal(l.status, 201);
    assert.deepEqual([l.body.light.test, l.body.light.phone_verified], [true, true]);
    const list = await call(R, 'GET', '/api/lights?area=kondae');
    const mine = list.body.lights.find((x) => x.store === 'K1');
    assert.deepEqual([mine.test, mine.phone_verified], [true, true]);
    // 문자 길 막힘(최근 3건 연속 실패) → 문이 저절로 열림
    fail = true;
    const ins = ctx.db.prepare("INSERT INTO sms_queue (phone_h, phone_mask, kind, biz_date, text_hash, status, why, created_at, sent_at) VALUES (?, '010-****-0000', 'code', '2026-12-18', ?, 'failed', 'x', ?, ?)");
    for (let i = 0; i < 3; i++) ins.run(`h${i}`, `t${i}`, ctx.kstIso(), ctx.kstIso(new Date(Date.now() + (i + 1) * 1000)));
    assert.deepEqual(phoneGate(ctx), { needs: true, closed: false, why: 'sms_failing' });
    // dry · 스위치 꺼짐 = 문 열림
    assert.equal(phoneGate(ctx, smsConfig({ ...env, NH_SMS_MODE: 'dry' })).why, 'sms_not_main');
    assert.equal(phoneGate(ctx, smsConfig({ ...env, NH_OWNER_NEEDS_PHONE: '' })).closed, false);
    // 포트로 적으면 그 포트 서버만(촬영 · 장표 서버는 같은 .env 라도 꺼짐)
    assert.equal(phoneGate(ctx, smsConfig({ ...env, NH_OWNER_NEEDS_PHONE: String(Number(ctx.PORT) + 1) })).why, 'off');
    assert.equal(phoneGate({ ...ctx, PORT: 8765 }, smsConfig({ ...env, NH_OWNER_NEEDS_PHONE: '8765' })).needs, true);
    // 촬영 길(이 시험 서버 포트 8766 = 촬영 서버 · .env 에 NH_OWNER_NEEDS_PHONE=8765) — 번호 확인 없이 [엽니다]가 a26 과 같이 됨(tools/film.cjs 가 누르는 길)
    const film = makeCtx({ env: { ...env, NH_OWNER_NEEDS_PHONE: '8765' } });
    const RF = [...ownerRoutes(film), ...lightsRoutes(film)];
    await call(RF, 'POST', '/api/owner/profile', { body: body(B, 'K2') });
    const lf = await call(RF, 'POST', '/api/lights', { body: { device: B, store: 'K2', until: '23:00' } });
    assert.deepEqual([film.PORT, lf.status, lf.body.light.test, lf.body.light.phone_verified], [8766, 201, true, false]);
    film.scheduler?.stop?.();
  } finally { ctx.scheduler?.stop?.(); ctx._sms.stop(); }
});

test('사업자등록 확인(12/18 J21 · 국세청 진위확인) — 번호 검사 · 가짜 응답 01/02 · 401 biz_not_ready · 이름 · 개업일 저장 · 기록 안 함 · 하루 5번', async () => {
  const { newPiiKey } = await import('../lib/pii.mjs');
  const { normBizNo } = await import('../lib/biz.mjs');
  // 검증 숫자를 실행 중에 붙인 가짜 번호(실제 사업자 번호를 파일에 안 남김)
  const withCheck = (nine) => { const w = [1, 3, 7, 1, 3, 7, 1, 3, 5]; let s = 0; for (let i = 0; i < 9; i++) s += +nine[i] * w[i]; s += Math.floor((+nine[8] * 5) / 10); return nine + ((10 - (s % 10)) % 10); };
  const BNO = withCheck('987654321');
  assert.equal(normBizNo(BNO), BNO);
  assert.equal(normBizNo(BNO.slice(0, 9) + ((+BNO[9] + 1) % 10)), null);
  const NAME = '김시험'; const DATE = '2019-03-05';
  const ctx = makeCtx({ env: { NH_PII_KEY: newPiiKey(), DATA_GO_KR_KEY: 'test-key' } });
  let mode = 'ok'; let sent = null;
  ctx._fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    if (mode === '401') return { status: 401, ok: false, json: async () => ({}) };
    return { status: 200, ok: true, json: async () => ({ status_code: 'OK', data: [{ b_no: sent.body.businesses[0].b_no, valid: mode === 'ok' ? '01' : '02' }] }) };
  };
  const R = [...ownerRoutes(ctx), ...coreRoutes(ctx)];
  const H = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  const post = (b) => call(R, 'POST', '/api/owner/biz', { body: b, headers: H });
  await call(R, 'POST', '/api/owner/profile', { body: body(A) });
  assert.equal((await post({ device: A, biz_no: '1234', owner_name: NAME, open_date: DATE })).body.why, 'biz_no');
  assert.equal((await post({ device: A, biz_no: BNO, owner_name: 'x<1>', open_date: DATE })).body.why, 'owner_name');
  assert.equal((await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: '2019-02-30' })).body.why, 'open_date');
  // 키가 활용신청 전(401) → 503 biz_not_ready · GET ready false
  mode = '401';
  let r = await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: DATE });
  assert.deepEqual([r.status, r.body.why], [503, 'biz_not_ready']);
  assert.equal((await call(R, 'GET', `/api/owner/biz?device=${A}`)).body.ready, false);
  // 맞지 않음(02) → verified false · 맞음(01) → 가린 번호만 저장
  mode = 'bad';
  r = await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: DATE });
  assert.deepEqual([r.status, r.body.verified, r.body.why], [200, false, 'mismatch']);
  mode = 'ok';
  r = await post({ device: A, biz_no: BNO.slice(0, 3) + '-' + BNO.slice(3, 5) + '-' + BNO.slice(5), owner_name: NAME, open_date: DATE });
  assert.deepEqual([r.status, r.body.verified, r.body.biz], [200, true, `${BNO.slice(0, 3)}-${BNO.slice(3, 5)}-*****`]);
  assert.deepEqual(sent.body.businesses[0], { b_no: BNO, start_dt: '20190305', p_nm: NAME });   // 국세청에는 보냄
  assert.match(sent.url, /^https:\/\/api\.odcloud\.kr\/api\/nts-businessman\/v1\/validate\?serviceKey=test-key$/);
  const o = ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(A);
  const dump = JSON.stringify(o);
  assert.equal([dump.includes(NAME), dump.includes('20190305'), dump.includes(BNO)].some(Boolean), false);   // 이름 · 개업일 · 번호 원문 없음
  assert.equal(ctx.logs.some((l) => l.includes(NAME) || l.includes('20190305') || l.includes(BNO)), false);
  const g = await call(R, 'GET', `/api/owner?device=${A}`);
  assert.deepEqual([g.body.owner.biz_verified, g.body.owner.biz], [true, `${BNO.slice(0, 3)}-${BNO.slice(3, 5)}-*****`]);
  // 하루 5번(위에서 네 번 부름 · 검사에 걸린 셋은 안 셈) → 다섯 번째까지 되고 여섯 번째 429
  assert.equal((await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: DATE })).status, 200);
  assert.equal((await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: DATE })).status, 200);
  assert.deepEqual([(await post({ device: A, biz_no: BNO, owner_name: NAME, open_date: DATE })).body.why], ['biz_day_max']);
});

test('인증번호 줄(12/18 J21) — 10분은 문자가 나간 시각부터 · 줄에 서 있을 때 다시 받기는 같은 줄 · 한도로 못 보내면 받은 숫자를 살림 · 번호를 바꾸면 옛 줄을 거둠', async () => {
  const { createSmsWorker } = await import('../lib/sms.mjs');
  const { newPiiKey } = await import('../lib/pii.mjs');
  const P = (n) => '010' + String(n).padStart(8, '0');
  const { fixtureFiles } = await import('../lib/testkit.mjs');
  const targets = [...fixtureFiles()['targets.json'], { key: 'sadang1', label: '사당1동 먹자골목', dalbit: '사당1동 먹자골목', trdar_cd: '3120053', gu: '동작구', dong: '사당1동', place: null, center: [37.48, 126.98] }];
  const ctx = makeCtx({ env: { NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0', NH_PII_KEY: newPiiKey(), NH_PUBLIC_URL: 'https://example.ts.net' }, files: { 'targets.json': targets } });
  const sent = []; let hold = null;   // hold = 문자 폰이 바쁜 동안(보내기를 붙잡아 둠)
  const gate = () => { let go; const p = new Promise((r) => { go = r; }); return { p, go }; };
  ctx._sms = createSmsWorker(ctx, { sender: async (p, t) => { if (hold) await hold.p; sent.push([p, t]); return { ok: true, ms: 1 }; } });
  const R = [...ownerRoutes(ctx), ...coreRoutes(ctx)];
  const J = { 'content-type': 'application/json', origin: 'http://localhost:8766' };
  const post = (b) => call(R, 'POST', '/api/owner/phone', { body: b, headers: J });
  const verify = (b) => call(R, 'POST', '/api/owner/phone/verify', { body: b, headers: J });
  const own = (d) => ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(d);
  const rowOf = (id) => ({ ...ctx.db.prepare('SELECT status, why FROM sms_queue WHERE id = ?').get(id) });
  const codeOf = (t) => (t.match(/인증번호 (\d{6})/) || [])[1];
  const minLeft = (iso) => (Date.parse(iso) - Date.now()) / 60000;
  try {
    await call(R, 'POST', '/api/owner/profile', { body: body(A) });
    // 문자 폰이 바쁨 → ⓪ 이 줄에 서 있는 동안: 만료는 넉넉히(줄 30분 + 10분) · [다시 받기]는 새 줄을 안 만들고 같은 줄
    hold = gate();
    let r = await post({ device: A, phone: P(1), agree: true });
    assert.deepEqual([r.body.sms.kind, r.body.sms.status, r.body.sms.dup], ['code', 'queued', false]);
    const id1 = r.body.sms.id; const h1 = own(A).code_h;
    assert.ok(minLeft(own(A).code_exp) > 30);
    r = await post({ device: A, phone: P(1), agree: true });
    assert.deepEqual([r.body.sms.id, r.body.sms.dup, r.body.sms.send, r.body.verify.sent, r.body.phone_verified], [id1, true, true, true, false]);
    assert.deepEqual([own(A).code_h, ctx.db.prepare('SELECT COUNT(*) AS n FROM sms_queue WHERE device = ?').get(A).n], [h1, 1]);
    // 나감 → 그때부터 10분
    hold.go(); hold = null;
    await ctx._sms.idle();
    assert.equal(sent.length, 1);
    const m = minLeft(own(A).code_exp);
    assert.ok(m > 9 && m <= 10.01, `나간 뒤 남은 분 ${m}`);
    // 다시 받기(새 숫자 · 하루 2번째) → 세 번째는 한도(per_code)로 안 나감 — 손에 든 두 번째 숫자는 그대로 쓸 수 있음
    r = await post({ device: A, phone: P(1), agree: true });
    assert.deepEqual([r.body.sms.dup, r.body.sms.send], [false, true]);
    await ctx._sms.idle();
    assert.equal(sent.length, 2);
    const code2 = codeOf(sent[1][1]);
    const h2 = own(A).code_h;
    r = await post({ device: A, phone: P(1), agree: true });
    assert.deepEqual([r.body.sms.send, r.body.sms.why, sent.length, own(A).code_h], [false, 'per_code', 2, h2]);
    r = await verify({ device: A, code: code2 });
    assert.deepEqual([r.status, r.body.verified], [200, true]);
    await ctx._sms.idle();
    assert.equal(sent.length, 3);                                   // ① 바로(② 는 1분 뒤라 아직)
    // 번호를 바꾸면 — 아직 안 나간 옛 번호의 ⓪ 줄을 거두고 새 번호로만 보냄
    hold = gate();
    await post({ device: C, phone: P(5), agree: true, shop: '시연 주점' });   // 문자 폰이 이 줄을 붙잡고 있음
    r = await post({ device: B, phone: P(2), agree: true, shop: '시연 식당' });
    const idOld = r.body.sms.id;
    assert.equal(r.body.sms.ahead, 1);                               // 앞에 인증번호 1건
    r = await post({ device: B, phone: P(3), agree: true });
    assert.notEqual(r.body.sms.id, idOld);
    assert.deepEqual(rowOf(idOld), { status: 'expired', why: 'reverify' });
    hold.go(); hold = null;
    await ctx._sms.idle();
    assert.deepEqual(sent.slice(-2).map((x) => x[0]), [P(5), P(3)]);  // 옛 번호(P2)로는 안 나감
    assert.equal(own(B).phone_mask, '010-****-0003');
    // 옛 번호로 받은 숫자가 없으니 새 숫자로만 확인됨 · 기록에 번호 원문 · 인증번호 없음
    r = await verify({ device: B, code: codeOf(sent.at(-1)[1]) });
    assert.deepEqual([r.status, r.body.phone], [200, '010-****-0003']);
    assert.equal(ctx.logs.some((l) => /010\d{8}/.test(l) || l.includes(code2)), false);
  } finally { ctx.scheduler?.stop?.(); ctx._sms.stop(); }
});

test('새 등록 한도(12/18 보안 9번) — 같은 IP(행사장 와이파이)에서 100명이 등록해도 안 막힘 · 10분 150건을 넘기면 429 · 고쳐 쓰기 · 다른 IP 는 그대로 · 10분 뒤 풀림 · 하루 전체 한도', async () => {
  const { OWNER_LIMIT } = await import('./owner.mjs');
  let t = Date.parse('2026-12-18T21:00:00+09:00');
  const ctx = makeCtx({ realNow: () => t });
  ctx.realNow = () => t;
  const R = ownerRoutes(ctx);
  const H = { 'x-forwarded-for': '203.0.113.9' };
  const reg = (device, headers = H) => call(R, 'POST', '/api/owner/profile', { body: { device, area: 'kondae', shop: '우리집', close: 22 }, headers });
  for (let i = 0; i < 100; i++) assert.equal((await reg(dev(`reg${i}`))).status, 201, `${i}번째`);
  for (let i = 100; i < OWNER_LIMIT.ipNew; i++) assert.equal((await reg(dev(`reg${i}`))).status, 201);
  const over = await reg(dev('regX'));
  assert.equal(over.status, 429);
  assert.equal(over.body.why, 'too_many');
  assert.equal((await reg(dev('reg0'))).status, 200);                                            // 이미 등록한 기기가 고쳐 씀
  assert.equal((await reg(dev('regY'), { 'x-forwarded-for': '198.51.100.7' })).status, 201);     // 다른 IP
  t += 10 * 60000 + 1000;
  assert.equal((await reg(dev('regX'))).status, 201);                                            // 10분 뒤
  // 하루 전체 한도(IP 를 바꿔도) — 넘으면 1분 체험으로 안내
  const keep = OWNER_LIMIT.dayNew;
  try {
    OWNER_LIMIT.dayNew = ctx.db.prepare('SELECT COUNT(*) AS n FROM owners').get().n;
    const full = await reg(dev('regZ'), { 'x-forwarded-for': '192.0.2.1' });
    assert.equal(full.status, 429);
    assert.equal(full.body.why, 'day_full');
    assert.equal(full.body.try, '/try');
    assert.equal((await reg(dev('reg1'), { 'x-forwarded-for': '192.0.2.1' })).status, 200);      // 고쳐 쓰기는 그대로
  } finally { OWNER_LIMIT.dayNew = keep; }
});

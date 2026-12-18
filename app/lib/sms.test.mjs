// 시연 문자(12/18 J21) 시험 — 실제로 보내지 않음(가짜 보내는 쪽 · dry) · 메모리 DB
// 번호는 실행 중에 만들어 씀(파일에 번호 꼴을 남기지 않음 · 공개 사본 검사가 막음)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeCtx } from './testkit.mjs';
import {
  normPhone, maskPhone, scrubPhones, smsConfig, enqueue, createSmsWorker, smsSummary, purgeSms, signalSmsText, nearSmsText, cleanShopName,
  publicUrl, sshSender, clientIp, originOk, inWindow, aheadOf, testPortSmsMode,
} from './sms.mjs';
import { piiKeys, sealPhone, openPhone, phoneHash, newPiiKey } from './pii.mjs';

const P = (n) => '010' + String(n).padStart(8, '0');            // 01000000001 꼴
const dash = (p) => `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}`;
const raw11 = /010\d{8}/;
const KEY = newPiiKey();
const URL0 = 'https://example.ts.net';
const env = (more = {}) => ({ NH_PII_KEY: KEY, NH_PUBLIC_URL: URL0, ...more });

test('번호 다듬기(010 만) · 가리기 · 글 속 번호 가리기', () => {
  assert.equal(normPhone(dash(P(1))), P(1));
  assert.equal(normPhone(` ${P(1).slice(0, 3)} ${P(1).slice(3, 7)} ${P(1).slice(7)} `), P(1));
  assert.equal(normPhone('+82 ' + P(1).slice(1)), P(1));
  assert.equal(normPhone('011' + '12345678'), null);   // 010 만
  assert.equal(normPhone('0212345678'), null);
  assert.equal(normPhone(P(1) + '9'), null);
  assert.equal(normPhone(null), null);
  assert.equal(maskPhone(P(1234)), '010-****-1234');
  assert.equal(scrubPhones(`실패 ${dash(P(77))} 끝`), '실패 010-****-0077 끝');
});

test('번호 잠그기 — AES-256-GCM 왕복 · 매번 다른 값 · 열쇠가 다르면 못 풂 · HMAC 은 같은 번호 같은 값 · 열쇠 없으면 null', () => {
  const k = piiKeys({ NH_PII_KEY: KEY });
  const a = sealPhone(k, P(1)); const b = sealPhone(k, P(1));
  assert.notEqual(a, b);
  assert.equal(raw11.test(a), false);
  assert.equal(openPhone(k, a), P(1));
  assert.equal(openPhone(piiKeys({ NH_PII_KEY: newPiiKey() }), a), null);
  assert.equal(openPhone(k, a.slice(0, -2) + 'AA'), null);              // 고친 값은 못 풂(GCM 태그)
  assert.equal(phoneHash(k, P(1)), phoneHash(k, P(1)));
  assert.notEqual(phoneHash(k, P(1)), phoneHash(k, P(2)));
  assert.equal(piiKeys({}), null);
  assert.equal(piiKeys({ NH_PII_KEY: 'short' }), null);
});

test('대기열 — DB 에 원문 없음(잠근 값 · HMAC · 가린 꼴) · 판정(모두 열기 · 꺼짐 · 열쇠 · 주소 · 번호당 · 기기당 · IP 당 · 하루 한도)', () => {
  const ctx = makeCtx({ env: env({ NH_SMS_MODE: 'dry' }) });
  const cfg = smsConfig(ctx.ENV);
  assert.deepEqual([cfg.open, cfg.dayMax, cfg.deviceMax, cfg.ipMax, cfg.gapMs], [true, 200, 2, 3, 8000]);
  const a = enqueue(ctx, { device: 'devA', phone: P(1), ip: '1.2.3.4', kind: 'confirm', text: '하나' }, cfg);
  assert.deepEqual([a.status, a.why, a.mask], ['queued', 'open', '010-****-0001']);
  const row = ctx.db.prepare('SELECT * FROM sms_queue WHERE id = ?').get(a.id);
  assert.equal(JSON.stringify(row).match(raw11), null);              // 줄 어디에도 원문 없음
  assert.equal(openPhone(cfg.keys, row.phone_enc), P(1));
  // 같은 번호 · 같은 종류 하루 1건
  assert.equal(enqueue(ctx, { device: 'devA', phone: P(1), kind: 'confirm', text: '다른 글' }, cfg).why, 'per_number');
  // 같은 기기 번호 2개까지
  enqueue(ctx, { device: 'devA', phone: P(2), kind: 'confirm', text: 'x' }, cfg);
  assert.equal(enqueue(ctx, { device: 'devA', phone: P(3), kind: 'confirm', text: 'x' }, cfg).why, 'device_max');
  // 같은 IP 번호 3개까지(기기가 달라도)
  enqueue(ctx, { device: 'devB', phone: P(4), ip: '1.2.3.4', kind: 'confirm', text: 'x' }, cfg);
  enqueue(ctx, { device: 'devC', phone: P(5), ip: '1.2.3.4', kind: 'confirm', text: 'x' }, cfg);
  assert.equal(enqueue(ctx, { device: 'devD', phone: P(6), ip: '1.2.3.4', kind: 'confirm', text: 'x' }, cfg).why, 'ip_max');
  // 하루 한도
  const small = smsConfig({ ...ctx.ENV, NH_SMS_DAY_MAX: '4' });
  assert.equal(enqueue(ctx, { device: 'devE', phone: P(7), kind: 'confirm', text: 'x' }, small).why, 'day_max');
  // 꺼짐 · 모두 열기 끔 · 열쇠 · 주소
  assert.equal(enqueue(ctx, { phone: P(8), kind: 'confirm', text: 'x' }, smsConfig({ ...ctx.ENV, NH_SMS_MODE: 'off' })).why, 'mode_off');
  assert.equal(enqueue(ctx, { phone: P(8), kind: 'confirm', text: 'y' }, smsConfig({ ...ctx.ENV, NH_SMS_OPEN: '0' })).why, 'not_listed');
  assert.equal(enqueue(ctx, { phone: P(8), kind: 'confirm', text: 'z' }, smsConfig({ ...ctx.ENV, NH_PUBLIC_URL: '' })).why, 'no_url');
  const nokey = enqueue(ctx, { phone: P(8), kind: 'confirm', text: 'w' }, smsConfig({ NH_SMS_MODE: 'dry', NH_PUBLIC_URL: URL0 }));
  assert.deepEqual([nokey.why, nokey.id], ['no_key', null]);        // 열쇠 없으면 줄도 안 넣음
  // 허용 목록 번호는 하루 5묶음까지
  const al = smsConfig({ ...ctx.ENV, NH_SMS_ALLOW: P(9) });
  for (let i = 0; i < 5; i++) assert.equal(enqueue(ctx, { device: 'devZ', phone: P(9), kind: 'confirm', text: `t${i}` }, al).why, 'allow');
  assert.equal(enqueue(ctx, { device: 'devZ', phone: P(9), kind: 'confirm', text: 't5' }, al).why, 'per_number');
  // 막힌 것도 기록(가린 꼴) · 기록에 원문 없음
  assert.ok(ctx.db.prepare("SELECT COUNT(*) AS n FROM sms_queue WHERE status = 'blocked'").get().n >= 6);
  assert.equal(ctx.logs.some((l) => raw11.test(l)), false);
});

test('일꾼 — 보낼 시각이 된 것만 · 보내기 직전에만 풂 · 못 보냄 · 같은 글 한 번 · ② 는 보낼 때 다시 셈', async () => {
  const ctx = makeCtx({ env: env({ NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0' }) });
  const sent = [];
  const sender = async (phone, text) => { sent.push([phone, text]); return phone === P(2) ? { ok: false, why: `폰 잠김 ${P(2)}`, ms: 5 } : { ok: true, ms: 12 }; };
  const w = createSmsWorker(ctx, { sender });
  const a = enqueue(ctx, { device: 'devA', phone: P(1), kind: 'confirm', text: '①' });
  assert.equal(enqueue(ctx, { device: 'devA', phone: P(1), kind: 'confirm', text: '①' }).dup, true);
  const b = enqueue(ctx, { device: 'devB', phone: P(2), kind: 'confirm', text: '①' });
  const later = new Date(Date.now() + 60000);
  const c = enqueue(ctx, { device: 'devA', phone: P(1), kind: 'near', area: 'kondae', dueAt: ctx.kstIso(later) });
  assert.equal(aheadOf(ctx, b.id), 1);
  await w.kick();
  assert.equal(sent.length, 2);                                   // ② 는 아직(1분 뒤)
  assert.equal(sent[0][0], P(1));                                  // 보내는 쪽에는 원문(풀어서)
  const st = (id) => ctx.db.prepare('SELECT status, why, text FROM sms_queue WHERE id = ?').get(id);
  assert.deepEqual([st(a.id).status, st(b.id).status, st(b.id).why, st(c.id).status], ['sent', 'failed', '폰 잠김 010-****-0002', 'queued']);
  // 보낼 시각을 지나게 하고 다시
  ctx.db.prepare('UPDATE sms_queue SET due_at = ? WHERE id = ?').run(ctx.kstIso(new Date(Date.now() - 1000)), c.id);
  await w.kick();
  assert.equal(st(c.id).status, 'sent');
  assert.match(st(c.id).text, /^\[밤장사 신호등\] 근처 불 안내\n시연용 안내예요 · 건대 맛의거리에 켜진 불은 아직 없어요\n/);   // 이 시험 DB 에는 켜진 불이 없음 → '켰어요'라고 하지 않음
  assert.match(st(c.id).text, /\/near\?area=kondae\n/);
  assert.equal(ctx.logs.some((l) => raw11.test(l)), false);
  const sum = smsSummary(ctx);
  assert.deepEqual([sum.mode, sum.key, sum.url, sum.sent_today, sum.failed_today, sum.remaining_today], ['main', true, true, 2, 1, 198]);
  assert.equal(JSON.stringify(sum).match(raw11), null);
  w.stop();
});

test('줄 서는 순서 — 인증번호(⓪)가 ①② 보다 먼저 · 앞에 남은 수 · 문 까닭 한 줄', async () => {
  const ctx = makeCtx({ env: env({ NH_SMS_MODE: 'main', NH_SMS_GAP_S: '0' }) });
  const cfg = smsConfig(ctx.ENV);
  const sent = [];
  const w = createSmsWorker(ctx, { sender: async (phone, text) => { sent.push([phone, text]); return { ok: true, ms: 1 }; } });
  const a = enqueue(ctx, { device: 'devA', phone: P(1), kind: 'confirm', text: '① 먼저 넣음' });
  const b = enqueue(ctx, { device: 'devA', phone: P(1), kind: 'near', area: 'kondae', dueAt: ctx.kstIso(new Date(Date.now() - 1000)) });
  const c = enqueue(ctx, { device: 'devB', phone: P(2), kind: 'code', text: '인증번호 {{CODE}}', codeEnc: sealPhone(cfg.keys, '135790'), uniq: 'u1' });
  const d = enqueue(ctx, { device: 'devC', phone: P(3), kind: 'code', text: '인증번호 {{CODE}}', codeEnc: sealPhone(cfg.keys, '246801'), uniq: 'u2' });
  assert.deepEqual([aheadOf(ctx, c.id), aheadOf(ctx, d.id), aheadOf(ctx, a.id), aheadOf(ctx, b.id)], [0, 1, 2, 3]);
  await w.kick();
  assert.deepEqual(sent.map((x) => x[0]), [P(2), P(3), P(1), P(1)]);       // 인증번호 둘 → 그 밖은 보낼 시각 순(② 의 보낼 시각이 ① 넣은 시각보다 앞)
  assert.deepEqual([sent[0][1], sent[1][1]], ['인증번호 135790', '인증번호 246801']);
  assert.equal(JSON.stringify(ctx.db.prepare('SELECT * FROM sms_queue').all()).includes('135790'), false);   // 줄에는 숫자가 안 남음
  const g = smsSummary(ctx).gate;
  assert.deepEqual([g.needs, g.closed, g.why, g.note, g.verified_owners], [false, false, 'off', '문 꺼짐(스위치 기본)', 0]);
  w.stop();
});

test('dry · 오래 밀린 줄 거둠 · 13:00 정리(번호 · 가린 꼴 · 대기열)', async () => {
  const ctx = makeCtx({ env: env({ NH_SMS_MODE: 'dry' }) });
  const w = createSmsWorker(ctx);
  const a = enqueue(ctx, { phone: P(1), kind: 'confirm', text: 'dry 글' });
  await w.kick();
  assert.equal(ctx.db.prepare('SELECT status FROM sms_queue WHERE id = ?').get(a.id).status, 'dry');
  const old = enqueue(ctx, { phone: P(2), kind: 'near', area: 'kondae', dueAt: ctx.kstIso(new Date(Date.now() - 31 * 60000)) });
  await w.kick();
  assert.equal(ctx.db.prepare('SELECT status FROM sms_queue WHERE id = ?').get(old.id).status, 'expired');
  const k = smsConfig(ctx.ENV).keys;
  ctx.db.prepare("INSERT INTO owners (device, area, phone, phone_mask, phone_ok, phone_at) VALUES ('d1', 'kondae', ?, '010-****-0001', 1, 'x')").run(sealPhone(k, P(1)));
  assert.deepEqual(purgeSms(ctx.db), { phones: 1, rows: 2 });
  assert.deepEqual({ ...ctx.db.prepare("SELECT phone, phone_mask, phone_ok FROM owners WHERE device = 'd1'").get() }, { phone: null, phone_mask: null, phone_ok: 0 });
  w.stop();
});

test('보내는 길 — 원격 명령은 고정 글 + 숫자 11자리 · 셸 특수 글자 든 설정은 안 씀 · 번호 꼴 아님은 띄우지 않음', async () => {
  assert.equal(smsConfig({ NH_SMS_REMOTE: 'node x.cjs; rm -rf /' }).remote, 'node C:/Users/user/nh/tools/sms.cjs');
  assert.equal(smsConfig({ NH_SMS_REMOTE: 'node C:/Users/user/nh/tools/sms.cjs' }).remote, 'node C:/Users/user/nh/tools/sms.cjs');
  assert.equal(smsConfig({ NH_SMS_HOST: 'main;x' }).host, 'main');
  assert.equal((await sshSender(smsConfig({}))('12345', 'a')).why, '번호 꼴이 아니에요');
  const src = fs.readFileSync(new URL('./sms.mjs', import.meta.url), 'utf8');
  assert.match(src, /spawn\('ssh', \[/);                          // 인자 배열
  assert.match(src, /\$\{cfg\.remote\} \$\{phone\} \$\{REMOTE_TAIL\}/); // 원격 명령 = 고정 글 + 번호 + 고정 꼬리(글은 표준 입력)
  assert.match(src, /ch\.stdin\.end\(b64/);
});

test('SQL 은 자리표만 — 이 모듈 · 사장님 경로 · 운영 경로의 prepare 안에 글자 이어 붙이기(${ · " +) 없음', () => {
  for (const f of ['./sms.mjs', './pii.mjs', '../routes/owner.mjs', '../routes/ops.mjs']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    const calls = [...src.matchAll(/prepare\((`[\s\S]*?`|'[^']*'|"[^"]*")\)/g)].map((m) => m[1]);
    for (const q of calls) {
      if (!/sms_queue|phone|owners/.test(q)) continue;
      assert.equal(/\$\{/.test(q), false, `${f}: ${q.slice(0, 60)}`);
    }
    assert.equal(/prepare\([^)]*\+\s*[A-Za-z_]/.test(src), false, `${f}: prepare 안 + 이어 붙이기`);
  }
});

test('손님 IP — X-Forwarded-For 는 이 PC(공개 주소 중계)에서 온 요청일 때만 믿음 · 와이파이에서 바로 붙으면 붙은 주소가 IP(12/18 보안)', () => {
  const req = (remote, xff) => ({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress: remote } });
  // 공개 주소 중계(이 PC)가 붙인 값은 그대로 믿음
  assert.equal(clientIp(req('127.0.0.1', '9.9.9.9, 1.2.3.4')), '1.2.3.4');
  assert.equal(clientIp(req('::1', '1.2.3.4')), '1.2.3.4');
  assert.equal(clientIp(req('::ffff:127.0.0.1', '1.2.3.4')), '1.2.3.4');
  assert.equal(clientIp(req('127.0.0.1')), null);   // 이 PC 의 도구 · 화면(안쪽)
  // 와이파이에서 바로 붙은 요청: 지어낸 머리줄은 버리고 붙은 주소로 셈 · 머리줄이 없어도 IP 가 있음(IP 한도가 걸림)
  assert.equal(clientIp(req('192.168.0.23', '8.8.8.8')), '192.168.0.23');
  assert.equal(clientIp(req('192.168.0.23')), '192.168.0.23');
  assert.equal(clientIp(req('::ffff:10.0.0.7', '8.8.8.8')), '10.0.0.7');
  assert.equal(clientIp(req('fe80::1%12', '8.8.8.8')), 'fe80::1');
});

test('시험 서버(8765 가 아닌 포트)는 .env 의 실제 문자 모드를 물려받지 않음 — 명령에 따로 준 때만(12/18 보안)', () => {
  assert.equal(testPortSmsMode(8775, 'main', undefined), 'dry');
  assert.equal(testPortSmsMode(8775, 'main', ''), 'dry');
  assert.equal(testPortSmsMode('8776', 'main', undefined), 'dry');
  assert.equal(testPortSmsMode(8765, 'main', undefined), null);     // 8765 는 그대로 실제 발송
  assert.equal(testPortSmsMode(8778, 'main', 'main'), null);        // 일부러 붙인 main 은 그대로
  assert.equal(testPortSmsMode(8775, 'main', 'off'), null);
  assert.equal(testPortSmsMode(8775, 'dry', undefined), null);      // .env 가 main 이 아니면 건드리지 않음
  assert.equal(testPortSmsMode(8775, undefined, undefined), null);
});

test('받는 요청 지킴 — 손님 IP(마지막 X-Forwarded-For) · Origin · 기한', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '9.9.9.9, 1.2.3.4' } }), '1.2.3.4');
  assert.equal(clientIp({ headers: {} }), null);
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '<script>' } }), null);
  const ctx = makeCtx({ env: env() });
  assert.equal(originOk({ headers: { origin: 'http://localhost:8766' } }, ctx), true);
  assert.equal(originOk({ headers: { origin: URL0 } }, ctx), true);
  assert.equal(originOk({ headers: { origin: 'https://evil.example' } }, ctx), false);
  assert.equal(originOk({ headers: {} }, ctx), false);
  assert.equal(inWindow(smsConfig({ NH_SMS_UNTIL: '2000-01-01T00:00:00+09:00' })), false);
  assert.equal(inWindow(smsConfig({ NH_SMS_UNTIL: '2999-01-01T00:00:00+09:00' })), true);
  assert.equal(publicUrl({}), null);
  assert.equal(publicUrl({ NH_PUBLIC_URL: 'http://x' }), null);  // https 만
});

test('글 틀(조종석 확정) — 색 넷 · 이름 거름 · 예시 · 0곳 · 시연 포함', () => {
  const base = { areaLabel: '사당1동 먹자골목', indLabel: '한식', url: URL0 };
  const green = signalSmsText({ ...base, shop: '시연 식당', sig: { signal: 'green', headline: '오늘은 밤 11시까지 여세요', profit: 118000 } });
  assert.deepEqual(green.split('\n'), [
    '[밤장사 신호등] 오늘 밤 신호 · 초록',
    "'시연 식당' 사장님, 오늘은 밤 11시까지 여세요.",
    '한 시간 더 열면 약 +11.8만 원 남아요(대략 · 사당1동 먹자골목 한식 기준)',
    `근거 보기 ${URL0}/owner`,
    '※ 해커톤 시연 문자예요.',
  ]);
  const yellow = signalSmsText({ ...base, shop: '', sig: { signal: 'yellow', headline: '평소대로 밤 10시에 닫으세요', profit: 8000 } });
  assert.equal(yellow.split('\n')[0], '[밤장사 신호등] 오늘 밤 신호 · 노랑');
  assert.equal(yellow.split('\n')[1], '사장님, 평소대로 밤 10시에 닫으세요.');
  assert.equal(yellow.split('\n')[2], '한 시간 더 열어도 남는 돈 +0.8만 원 안팎이에요(대략 · 사당1동 먹자골목 한식 기준)');
  const red = signalSmsText({ ...base, example: true, shop: 'A', sig: { signal: 'red', headline: '오늘은 연장하지 마세요', profit: -8000 } });
  assert.equal(red.split('\n')[2], '한 시간 더 열면 약 0.8만 원 모자라요(대략 · 사당1동 한식 예시)');
  const grey = signalSmsText({ ...base, shop: 'A', sig: { signal: 'grey', headline: '이 골목 · 업종 밤 매출 자료가 없어 계산 못 해요', profit: null } });
  assert.equal(grey.split('\n').length, 4);
  assert.equal(grey.split('\n')[0], '[밤장사 신호등] 오늘 밤 신호 · 회색');
  // 이름 거름
  assert.equal(cleanShopName('시연 식당!!'), '시연 식당');
  assert.equal(cleanShopName('www.spam.com'), null);
  assert.equal(cleanShopName('https://x'), null);
  assert.equal(cleanShopName('가게\n줄바꿈'), null);
  assert.equal(cleanShopName('가나다라마바사아자차카타파하가나다라'), '가나다라마바사아자차카타파하가나');
  assert.equal(cleanShopName('🍺🍺'), null);
  // ②
  assert.deepEqual(nearSmsText({ areaLabel: '건대 맛의거리', areaKey: 'kondae', n: 7, hasSeed: true, url: URL0 }).split('\n'), [
    '[밤장사 신호등] 근처 가게가 불을 켰어요',
    '건대 맛의거리에 지금 불 켜진 가게 7곳(시연 포함) · 같이 켜면 골목이 더 밝아져요',
    `지도에서 보기 ${URL0}/near?area=kondae`,
    '※ 해커톤 시연 문자예요. 더 보내지 않아요.',
  ]);
  assert.equal(nearSmsText({ areaLabel: 'x', areaKey: 'k', n: 2, hasSeed: false, url: URL0 }).split('\n')[1], 'x에 지금 불 켜진 가게 2곳 · 같이 켜면 골목이 더 밝아져요');
  assert.equal(nearSmsText({ areaLabel: 'x', areaKey: 'k', n: 0, url: URL0 }).split('\n')[1], '시연용 안내예요 · x에 켜진 불은 아직 없어요');
  assert.equal(nearSmsText({ areaLabel: 'x', areaKey: 'k', n: 0, url: URL0 }).split('\n')[0], '[밤장사 신호등] 근처 불 안내');   // 켜진 불이 없으면 '켰어요'라고 하지 않음
});

// J28 시험 — 한마디 남기기(메모리 DB · 서버 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call } from '../lib/testkit.mjs';
import feedbackRoutes, { cleanFeedback, cleanPage, cleanWho, FEEDBACK } from './feedback.mjs';

const KEY = 'k'.repeat(20);
const H = (ip, extra = {}) => ({ origin: 'http://localhost:8766', 'content-type': 'application/json', 'x-forwarded-for': ip, ...extra });
const send = (R, body, headers = H('203.0.113.7')) => call(R, 'POST', '/api/feedback', { body, headers });

test('남기기 — 200 · 다듬은 글 · who/page 거르기 · IP 원문 · 본문은 기록에 없음', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } }); const R = feedbackRoutes(ctx);
  const r = await send(R, { text: '  골목 약속이 좋아요\u0007\u202e!\r\n\r\n\r\n다음엔 지도도  ', who: 'mentor', page: '/try' });
  assert.equal(r.status, 200); assert.deepEqual(r.body, { ok: true });
  const row = ctx.db.prepare('SELECT * FROM feedback').get();
  assert.equal(row.text, '골목 약속이 좋아요!\n\n다음엔 지도도');
  assert.deepEqual([row.who, row.page], ['mentor', '/try']);
  assert.match(row.ip_h, /^[A-Za-z0-9_-]{32}$/); assert.ok(!JSON.stringify(row).includes('203.0.113.7'));
  assert.ok(ctx.logs.some((l) => /한마디 · mentor · \/try · \d+자/.test(l)));
  assert.ok(!ctx.logs.join('\n').includes('골목 약속'));
  // 모르는 who · 이상한 page 는 null
  await send(R, { text: '좋아요', who: 'admin', page: 'https://x.example' });
  const r2 = ctx.db.prepare('SELECT who, page FROM feedback ORDER BY id DESC').get();
  assert.deepEqual([r2.who, r2.page], [null, null]);
});

test('막는 것 — Origin 403 · JSON 아님 415 · 빈 글 · 300자 넘음 400', async () => {
  const ctx = makeCtx(); const R = feedbackRoutes(ctx);
  assert.equal((await send(R, { text: '안녕' }, H('1.1.1.1', { origin: 'https://evil.example' }))).status, 403);
  assert.equal((await send(R, { text: '안녕' }, { 'content-type': 'application/json' })).status, 403);   // Origin 없음
  assert.equal((await send(R, { text: '안녕' }, H('1.1.1.1', { 'content-type': 'text/plain' }))).status, 415);
  assert.equal((await send(R, { text: '   \u200b ' })).status, 400);
  assert.equal((await send(R, { text: '가'.repeat(301) })).status, 400);
  assert.equal((await send(R, { text: '가'.repeat(300) })).status, 200);
  assert.equal((await send(R, { text: '😀'.repeat(300) })).status, 200);   // 글자 수는 그림 문자도 한 자
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback').get().n, 2);
});

test('한도 — 같은 IP 하루 60건(행사장 와이파이는 모두 같은 IP 라 12/18 밤 5 → 60 · X-Forwarded-For 마지막 값) · 다른 IP 는 따로 · 전체 하루 500건 · 날이 바뀌면 다시', async () => {
  let real = Date.parse('2026-12-18T12:00:00Z');
  const ctx = makeCtx({ realNow: () => real }); const R = feedbackRoutes(ctx);
  for (let i = 0; i < FEEDBACK.ipDay; i++) assert.equal((await send(R, { text: `의견 ${i}` }, H('9.9.9.9, 198.51.100.5'))).status, 200);
  assert.ok(FEEDBACK.ipDay >= 60);   // 심사위원님 · 멘토님 수십 명이 같은 와이파이에서 남겨도 막히지 않게
  const r = await send(R, { text: '한도 다음' }, H('8.8.8.8, 198.51.100.5'));   // 앞에 써 넣은 값은 안 믿음 · 마지막 값이 같으면 같은 사람
  assert.equal(r.status, 429); assert.match(r.body.error, /60번까지/);
  assert.equal((await send(R, { text: '다른 사람' }, H('198.51.100.6'))).status, 200);
  // 전체 500 — 오늘 줄을 채움
  const at = ctx.kstIso(); const ins = ctx.db.prepare('INSERT INTO feedback (at, text, ip_h) VALUES (?, ?, ?)');
  for (let i = 0; i < FEEDBACK.allDay; i++) ins.run(at, 'x', `h${i}`);
  const full = await send(R, { text: '새 사람' }, H('192.0.2.1'));
  assert.equal(full.status, 429); assert.equal(full.body.error, '오늘은 의견을 충분히 받았어요 · 고맙습니다');
  // 다음 날 = 다시 받음
  real += 24 * 3600 * 1000;
  assert.equal((await send(R, { text: '다음 날' }, H('9.9.9.9, 198.51.100.5'))).status, 200);
});

test('운영 읽기 — 열쇠 없으면 403 · 있으면 최근 100건(새 것 먼저) · 오늘 · 전체 수 · IP 값은 안 내보냄', async () => {
  const ctx = makeCtx({ env: { OPS_KEY: KEY } }); const R = feedbackRoutes(ctx);
  const ins = ctx.db.prepare('INSERT INTO feedback (at, page, who, text, ip_h) VALUES (?, ?, ?, ?, ?)');
  for (let i = 1; i <= 120; i++) ins.run(ctx.kstIso(), '/near', 'judge', `글 ${i}`, 'h');
  assert.equal((await call(R, 'GET', '/api/ops/feedback')).status, 403);
  assert.equal((await call(R, 'GET', '/api/ops/feedback', { headers: { 'x-ops-key': 'x'.repeat(20) } })).status, 403);
  const r = await call(R, 'GET', '/api/ops/feedback', { headers: { 'x-ops-key': KEY } });
  assert.equal(r.status, 200); assert.equal(r.body.items.length, 100);
  assert.deepEqual([r.body.items[0].text, r.body.items[99].text, r.body.today, r.body.total], ['글 120', '글 21', 120, 120]);
  assert.ok(!('ip_h' in r.body.items[0]));
});

test('다듬기 함수', () => {
  assert.equal(cleanFeedback('\ufeff  a\u0000b \n\n\n\nc\u2066 '), 'ab\n\nc');
  assert.deepEqual([cleanPage('/try'), cleanPage('/alley/sadang1'), cleanPage('try'), cleanPage('/' + 'a'.repeat(40)), cleanPage(3)], ['/try', '/alley/sadang1', null, null, null]);
  assert.deepEqual([cleanWho('judge'), cleanWho('x'), cleanWho(null)], ['judge', null, null]);
});

test('GET /api/feedback — 누구나 200 {ok:true} · 저장 안 함 · 빈 글 · 너무 긴 글(400)은 하루 한도 셈에 안 들어감', async () => {
  const ctx = makeCtx(); const R = feedbackRoutes(ctx);
  const g = await call(R, 'GET', '/api/feedback');
  assert.equal(g.status, 200); assert.deepEqual(g.body, { ok: true });
  for (let i = 0; i < 8; i++) assert.equal((await send(R, { text: i % 2 ? '' : '가'.repeat(301) }, H('203.0.113.77'))).status, 400);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM feedback').get().n, 0);
  for (let i = 0; i < FEEDBACK.ipDay; i++) assert.equal((await send(R, { text: `진짜 ${i}` }, H('203.0.113.77'))).status, 200);
  assert.equal((await send(R, { text: '여섯째' }, H('203.0.113.77'))).status, 429);
});

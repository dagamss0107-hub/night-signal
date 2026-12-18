// 횟수 한도 시험(12/18 보안 점검 4~9번)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLimiter, limiterOf, ipOf, limited, WIN_10MIN } from './limit.mjs';

test('시간 창 한도 — max 번까지 통과 · 넘으면 남은 초 · 창이 지나면 풀림 · 막힌 요청은 안 셈', () => {
  let t = 1_000_000;
  const L = createLimiter({ now: () => t });
  for (let i = 0; i < 3; i++) { assert.equal(L.take('a', 3, 60000), 0); t += 1000; }
  assert.equal(L.take('a', 3, 60000), 57);          // 첫 것이 나갈 때까지 57초
  assert.equal(L.left('a', 3, 60000), 57);
  assert.equal(L.take('b', 3, 60000), 0);           // 다른 열쇠는 따로
  t += 57_000;
  assert.equal(L.take('a', 3, 60000), 0);           // 하나 빠져서 통과
  assert.ok(L.take('a', 3, 60000) > 0);
  t += 120_000;
  assert.equal(L.left('a', 3, 60000), 0);
  assert.equal(L.size(), 1);                        // 다 지난 열쇠는 볼 때 치움('b' 만 남음 → left 는 안 세므로 a 는 지워짐)
});

test('열쇠가 아주 많아져도 메모리를 지킴(maxKeys)', () => {
  let t = 0;
  const L = createLimiter({ now: () => t, maxKeys: 100 });
  for (let i = 0; i < 1000; i++) { L.take(`k${i}`, 5, 60000); t += 1; }
  assert.ok(L.size() <= 100);
});

test('길에서 쓰는 꼴 — 같은 IP 는 max 번 뒤 429 · IP 를 모르면 건너뜀 · 공개 주소 손님은 X-Forwarded-For 마지막 값', () => {
  let t = 0;
  const ctx = { realNow: () => t, sendJson: (res, status, obj) => { res.status = status; res.body = obj; } };
  const req = (ip) => ({ headers: { 'x-forwarded-for': ip } });
  for (let i = 0; i < 40; i++) assert.equal(limited(ctx, {}, req('203.0.113.9'), 'x', 40), false);
  const res = {};
  assert.equal(limited(ctx, res, req('203.0.113.9'), 'x', 40), true);
  assert.equal(res.status, 429);
  assert.equal(res.body.why, 'too_many');
  assert.ok(res.body.retry_after_s > 0 && res.body.retry_after_s <= 600);
  assert.equal(limited(ctx, {}, req('203.0.113.10'), 'x', 40), false);   // 다른 IP
  assert.equal(limited(ctx, {}, req('203.0.113.9'), 'y', 40), false);    // 다른 길
  for (let i = 0; i < 200; i++) assert.equal(limited(ctx, {}, { headers: {} }, 'x', 40), false);   // IP 모름 = 안쪽 도구 · 시험
  t += WIN_10MIN + 1;
  assert.equal(limited(ctx, {}, req('203.0.113.9'), 'x', 40), false);
  assert.equal(ipOf({ headers: {}, socket: { remoteAddress: '192.168.0.5' } }), '192.168.0.5');   // 와이파이에서 바로 붙음
  assert.equal(ipOf({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), '');               // 이 PC 안쪽 도구 = IP 한도 건너뜀
  assert.equal(ipOf({ headers: { 'x-forwarded-for': '1.2.3.4' }, socket: { remoteAddress: '127.0.0.1' } }), '1.2.3.4');   // 공개 주소 손님
  assert.equal(limiterOf(ctx), limiterOf(ctx));
});

// 바깥으로 나가는 답 다듬기 시험(12/18 보안 점검 11 · 12번)
import test from 'node:test';
import assert from 'node:assert/strict';
import { publicError, asObject, securityHeaders, GENERIC_ERROR } from './http-safe.mjs';

test('오류 답 — 코드 속 오류 글 · 경로는 바깥에 안 나감 · 우리가 붙인 4xx 글만 그대로', () => {
  const inner = new TypeError("The argument 'path' must be a string without null bytes. Received 'D:\\\\site\\\\app\\\\public\\\\x'");   // 가짜 경로(이 PC 경로 꼴이 아니게 — 공개용 사본 검사)
  assert.deepEqual(publicError(inner), { status: 500, error: GENERIC_ERROR });
  assert.deepEqual(publicError(new TypeError("Cannot read properties of null (reading 'device')")), { status: 500, error: GENERIC_ERROR });
  assert.deepEqual(publicError(Object.assign(new Error('SQLITE_ERROR: no such table'), { status: 500 })), { status: 500, error: GENERIC_ERROR });
  assert.deepEqual(publicError(Object.assign(new Error('본문이 너무 큼'), { status: 413 })), { status: 413, error: '본문이 너무 큼' });
  assert.deepEqual(publicError(Object.assign(new Error('JSON 꼴이 아님'), { status: 400 })), { status: 400, error: 'JSON 꼴이 아님' });
  assert.deepEqual(publicError(undefined), { status: 500, error: GENERIC_ERROR });
  assert.equal(/site|public|null bytes|SQLITE|properties/.test(JSON.stringify([publicError(inner), publicError(null)])), false);
});

test('본문이 객체가 아니면 빈 객체 — null · 숫자 · 글자 · 배열', () => {
  assert.deepEqual(asObject(null), {});
  assert.deepEqual(asObject(7), {});
  assert.deepEqual(asObject('x'), {});
  assert.deepEqual(asObject([1, 2]), {});
  const b = { device: 'd' };
  assert.equal(asObject(b), b);
});

test('응답 머리줄 — 늘 셋 · 틀 막기는 공개 주소에서만(같은 출처는 됨) · 우리가 쓰는 기기 권한은 막지 않음', () => {
  const pub = securityHeaders('example.ts.net');
  assert.equal(pub['X-Content-Type-Options'], 'nosniff');
  assert.equal(pub['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.equal(pub['X-Frame-Options'], 'SAMEORIGIN');
  // 위치 · 카메라(손전등) · 방향 센서 · 화면 켜 두기 · 공유 · 복사는 머리줄에 이름이 없어야 함(없으면 우리 화면에서 그대로 됨)
  for (const used of ['geolocation', 'camera', 'accelerometer', 'gyroscope', 'magnetometer', 'screen-wake-lock', 'web-share', 'clipboard']) {
    assert.equal(pub['Permissions-Policy'].includes(used), false, used);
  }
  assert.match(pub['Permissions-Policy'], /microphone=\(\)/);
  // 이 PC 에서 여는 화면(촬영 · 자동 시연 · 장표 도구가 틀에 넣음)은 틀 막기 없음
  for (const host of ['localhost:8765', '127.0.0.1:8768', 'localhost', '[::1]:8765']) {
    const h = securityHeaders(host);
    assert.equal('X-Frame-Options' in h, false, host);
    assert.equal(h['X-Content-Type-Options'], 'nosniff');
  }
  // 와이파이 주소로 바로 붙은 때 · 머리줄이 없을 때도 공개 주소처럼
  assert.equal(securityHeaders('192.168.0.23:8765')['X-Frame-Options'], 'SAMEORIGIN');
  assert.equal(securityHeaders(undefined)['X-Frame-Options'], 'SAMEORIGIN');
  assert.equal(securityHeaders('localhost.evil.example')['X-Frame-Options'], 'SAMEORIGIN');
});

test('이 PC 안 연결만 — 127.x · ::1 은 받고 와이파이 · 테일넷 · 빈 값은 안 받음(12/19)', async () => {
  const { isLoopback } = await import('./http-safe.mjs');
  for (const a of ['127.0.0.1', '127.0.1.5', '::1', '::ffff:127.0.0.1']) assert.equal(isLoopback(a), true, a);
  for (const a of ['192.168.0.23', '::ffff:192.168.0.23', '10.0.0.7', '100.64.0.1', 'fe80::1', '127.0.0.1.evil', '', null, undefined]) assert.equal(isLoopback(a), false, String(a));
});

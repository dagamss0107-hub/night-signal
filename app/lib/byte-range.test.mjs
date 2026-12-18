// 정적 파일 이어 받기(Range) 풀이 시험(12/18)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRange } from './byte-range.mjs';

test('이어 받기 범위 — 앞 두 바이트 · 끝까지 · 끝에서 n · 끝을 넘으면 줄임', () => {
  assert.deepEqual(parseRange('bytes=0-1', 1000), { start: 0, end: 1, length: 2 });
  assert.deepEqual(parseRange('bytes=0-', 1000), { start: 0, end: 999, length: 1000 });
  assert.deepEqual(parseRange('bytes=500-', 1000), { start: 500, end: 999, length: 500 });
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999, length: 100 });
  assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999, length: 1000 });
  assert.deepEqual(parseRange('bytes=990-2000', 1000), { start: 990, end: 999, length: 10 });
  assert.deepEqual(parseRange(' BYTES=10-19 ', 1000), { start: 10, end: 19, length: 10 });
});

test('이어 받기 범위 — 파일 밖은 416(bad) · 틀린 꼴 · 여러 범위 · 거꾸로 된 범위는 무시(통째로 200)', () => {
  assert.equal(parseRange('bytes=1000-', 1000), 'bad');
  assert.equal(parseRange('bytes=5000-6000', 1000), 'bad');
  assert.equal(parseRange('bytes=-0', 1000), 'bad');
  assert.equal(parseRange('bytes=0-1,5-9', 1000), null);
  assert.equal(parseRange('bytes=9-1', 1000), null);
  assert.equal(parseRange('bytes=-', 1000), null);
  assert.equal(parseRange('bytes=a-b', 1000), null);
  assert.equal(parseRange('items=0-1', 1000), null);
  assert.equal(parseRange('bytes=0-1234567890123456', 1000), null);
  assert.equal(parseRange(undefined, 1000), null);
  assert.equal(parseRange('bytes=0-1', 0), null);
});

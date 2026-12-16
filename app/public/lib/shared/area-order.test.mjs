import test from 'node:test';
import assert from 'node:assert/strict';
import { lessCrowdedFirst, calmerThan, mergeCongest, congestTime } from './area-order.mjs';

const c = (rank) => ({ rank, lvl: ['', '여유', '보통', '약간 붐빔', '붐빔'][rank], time: '2026-12-16 16:35' });
const L = [
  { key: 'kondae', congest: c(2), n: 2 }, { key: 'sinsa', congest: c(3), n: 3 }, { key: 'sangbong', congest: null, n: 2 },
  { key: 'sadang1', congest: c(1), n: 2 }, { key: 'sadang_ogak', congest: c(1), n: 3 }, { key: 'dark', congest: c(1), n: 0 },
];

test('덜 붐비는 골목부터 — 같은 혼잡도면 불 많은 곳 · 모르는 곳은 뒤 · 불 없는 골목은 맨 뒤', () => {
  assert.deepEqual(lessCrowdedFirst(L).map((a) => a.key), ['sadang_ogak', 'sadang1', 'kondae', 'sinsa', 'sangbong', 'dark']);
  assert.equal(L[0].key, 'kondae'); // 원본 그대로
});
test('더 여유로운 골목 — 지금보다 낮은 곳만 · 가장 여유로운 곳에 있으면 없음 · 모르는 곳에서는 여유만', () => {
  assert.equal(calmerThan(L, 'kondae').key, 'sadang_ogak');
  assert.equal(calmerThan(L, 'sadang1'), null);
  assert.equal(calmerThan(L, 'sangbong').key, 'sadang_ogak');
  assert.equal(calmerThan([{ key: 'a', congest: null, n: 1 }, { key: 'b', congest: c(2), n: 1 }], 'a'), null);
  assert.equal(calmerThan([], 'a'), null);
});
test('성수 묶음 · 시각 글', () => {
  assert.equal(mergeCongest([null, c(2), c(3)]).rank, 3);
  assert.equal(mergeCongest([null, undefined]), null);
  assert.equal(congestTime(c(1)), '16:35');
  assert.equal(congestTime(null), '');
});

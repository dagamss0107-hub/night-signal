// 카카오맵 장소 번호(J20 · 12/18) — /api/stores-all 가게 줄의 kakao 칸 시험(메모리 DB · 서버 없이)
//   data/sub/kakao-places.json 이 없으면(공개용 사본) 칸이 없고 오류도 없음 → 화면은 이름표 + 좌표 지도 핀으로 넘어감
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCtx, call } from '../lib/testkit.mjs';
import coreRoutes from './core.mjs';

test('카카오 장소 번호 — 파일이 없으면 칸 없음(오류 0) · 생기면 맞춘 가게에만 · 이상한 번호는 버림 · 파일이 바뀌면 다시 읽음', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-kakao-'));
  const ctx = makeCtx();
  ctx.SUB_DIR = dir;
  const R = coreRoutes(ctx);
  let r = await call(R, 'GET', '/api/stores-all');
  const by = (id) => r.body.stores.find((s) => s.id === id);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.stores.some((s) => 'kakao' in s), false);
  assert.deepEqual(r.body.marks.kakao, { stores: 0, fetched: null });
  // 받아 둔 파일이 생김: K1 맞춤 · K2 못 맞춤(kid null) · K3 이상한 값 · 목록에 없는 가게
  fs.writeFileSync(path.join(dir, 'kakao-places.json'), JSON.stringify({
    meta: { fetched_to: '2026-12-18T09:10:00.000Z' },
    stores: { K1: { kid: '16052698', lv: 'A', d: 1, y: 37.5, x: 127.0 }, K2: { kid: null }, K3: { kid: 'https://evil.example/1' }, ZZ: { kid: '999999' } },
  }));
  r = await call(R, 'GET', '/api/stores-all');
  assert.equal(by('K1').kakao, '16052698');
  assert.equal('kakao' in by('K2'), false);
  assert.equal('kakao' in by('K3'), false);
  assert.deepEqual(r.body.marks.kakao, { stores: 1, fetched: '2026-12-18' });
  // 골목별로 나눠 받아도 같은 칸
  const part = await call(R, 'GET', '/api/stores-all?area=kondae');
  assert.equal(part.body.stores.find((s) => s.id === 'K1').kakao, '16052698');
  // 받는 중이라 파일이 커짐 → 다음 요청에 반영 · 숫자로 적혀 있어도 글자로 내보냄
  fs.writeFileSync(path.join(dir, 'kakao-places.json'), JSON.stringify({ meta: { fetched_to: '2026-12-18T09:20:00.000Z' }, stores: { K1: { kid: '16052698' }, K2: { kid: 717120718 } } }));
  r = await call(R, 'GET', '/api/stores-all');
  assert.equal(by('K2').kakao, '717120718');
  assert.equal(r.body.marks.kakao.stores, 2);
  // 파일이 깨져 있어도 목록은 나옴(이전 것을 씀)
  fs.writeFileSync(path.join(dir, 'kakao-places.json'), '{"stores": {');
  r = await call(R, 'GET', '/api/stores-all');
  assert.equal(r.body.ok, true);
  assert.equal(by('K1').kakao, '16052698');
  fs.rmSync(dir, { recursive: true, force: true });
});

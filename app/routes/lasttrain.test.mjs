// 막차 표 API · 막차 근거 줄 시험(진짜 data/build/lasttrain-8.json 이 있으면 그 값으로)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeCtx, call } from '../lib/testkit.mjs';
import lasttrainRoutes from './lasttrain.mjs';
import coreRoutes from './core.mjs';

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'build', 'lasttrain-8.json');
const real = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;

test('막차 표 — 시연 00:30 은 12/18 평일 표 · 골목 역만 · 근거 줄', { skip: !real && 'lasttrain-8.json 없음' }, async () => {
  const ctx = makeCtx({ demoAt: '2026-12-19T00:30:00+09:00', files: { 'lasttrain-8.json': real } });
  const R = [...lasttrainRoutes(ctx), ...coreRoutes(ctx)];
  const r = await call(R, 'GET', '/api/lasttrain/table?area=seongsu_stn');
  assert.equal(r.status, 200);
  assert.equal(r.body.service_day, '2026-12-18');
  assert.equal(r.body.day_type, 'weekday');
  assert.deepEqual(r.body.area.stations, ['0211']);
  assert.equal(r.body.stations[0].name, '성수');
  assert.equal(r.body.band_default.hub, '신도림');
  assert.equal(r.body.band_default.t, '24:22');
  assert.equal((await call(R, 'GET', '/api/lasttrain/table?area=nope')).status, 404);
  assert.equal((await call(R, 'GET', '/api/lasttrain/table')).body.area.key, 'kondae');
  // 신호 근거 줄(금요일 12/18 · 성수역 가게)
  const s = await call(R, 'GET', '/api/signal?store=S1&date=2026-12-18');
  assert.match(s.body.lasttrain_line, /^성수역 신도림까지 막차 0:22 · 마지막 주문 /);
  // 토요일은 다른 표
  const sat = await call(R, 'GET', '/api/signal?store=S1&date=2026-12-19');
  assert.match(sat.body.lasttrain_line, /사당까지 막차 .*토요일은 막차가 약 1시간 빨라요/);
});

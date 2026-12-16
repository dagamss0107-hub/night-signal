// 불 기록 v3 · 체험 배정 · 범례 · 가게 목록 시험(메모리 DB · 서버 없이)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeCtx, call, dev } from '../lib/testkit.mjs';
import lightsRoutes from './lights.mjs';
import tryRoutes from './try.mjs';
import ownerRoutes from './owner.mjs';
import coreRoutes from './core.mjs';
import legendRoutes, { sampleRate } from './legend.mjs';

const all = (ctx) => [...lightsRoutes(ctx), ...tryRoutes(ctx), ...ownerRoutes(ctx), ...coreRoutes(ctx), ...legendRoutes(ctx)];
const A = dev('devA'); const B = dev('devB');

test('가게 목록 — 빼기 0 · 온누리 · 달빛은 addr_name 만 · 네이버 파일이 바뀌면 다시 읽음', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nh-sub-'));
  const ctx = makeCtx();
  ctx.SUB_DIR = dir;
  const R = all(ctx);
  let r = await call(R, 'GET', '/api/stores-all');
  assert.equal(r.body.ok, true);
  assert.equal(r.body.count, 9);
  assert.equal(r.body.excluded_count, 1);
  assert.equal(r.body.stores.some((s) => s.id === 'KX'), false);
  const by = (id) => r.body.stores.find((s) => s.id === id);
  assert.equal(by('K1').onnuri, 'match');
  assert.equal(by('K3').onnuri, null); // addr_only 는 표시 안 함
  assert.equal(by('K2').dalbit, 'match');
  assert.equal(by('K3').dalbit, null);
  assert.equal(by('K1').t, 'kondae');
  assert.equal(by('K1').area, 'kondae');
  assert.equal(by('S1').help, true);
  assert.deepEqual(by('K1').goodprice, { menus: [['백반', 8000]] });
  assert.equal(by('K1').naver, null);
  // 네이버 수집 파일이 생김 → 다음 요청에 반영 · 메뉴는 앞 3개
  const menus = [1, 2, 3, 4].map((i) => ({ name: `메뉴${i}`, price: i * 1000, repr: i === 1 }));
  fs.writeFileSync(path.join(dir, 'naver-places.json'), JSON.stringify({ meta: { collected_to: 't1' }, stores: { K1: { url: 'https://m.place.naver.com/restaurant/1/home', hours: { 금: { start: '11:00', end: '22:00', lastOrder: null } }, menus, at: '2026-12-15 13:00:00' } } }));
  r = await call(R, 'GET', '/api/stores-all');
  assert.equal(by('K1').naver.menus.length, 3);
  assert.equal(by('K1').naver.hours['금'].end, '22:00');
  assert.equal('url' in by('K1').naver, false); // 원본 페이지 주소는 내보내지 않음(12/16)
  assert.equal(by('K1').naver.at, '2026-12-15 13:00:00');
  assert.equal(r.body.naver.stores, 1);
  // 파일이 커짐(수집 중)
  fs.writeFileSync(path.join(dir, 'naver-places.json'), JSON.stringify({ meta: { collected_to: 't2' }, stores: { K1: { url: 'u', menus }, K2: { url: 'u2', menus: menus.slice(0, 1) } } }));
  r = await call(R, 'GET', '/api/stores-all');
  assert.equal(by('K2').naver.menus.length, 1);
  assert.equal(r.body.naver.stores, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('사장님 불 — 켜면 2초 캐시가 지워져 바로 보임 · flags · 다시 누르면 마감만 고침 · 끄기', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const empty = await call(R, 'GET', '/api/lights');
  assert.equal(empty.body.counts.all, 0);
  assert.equal(empty.body.date, '2026-12-18');
  assert.equal(empty.body.demo, true);
  await call(R, 'POST', '/api/owner/profile', { body: { device: A, store: 'K2', close: 22 } });
  const p = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K2', kind: 'real', until: '23:00', target: 'kondae', shop: '건대호프' } });
  assert.equal(p.status, 201);
  assert.equal(p.body.ok, true);
  assert.equal(p.body.firstN, 1);
  assert.equal(p.body.shared, false);
  assert.equal(p.body.today_count, 1);
  assert.deepEqual(p.body.mission, { firstN: 1, weekNights: 1, star: false, starTonight: false });
  // 캐시(2초)를 기다리지 않고 바로
  const g = await call(R, 'GET', `/api/lights?area=kondae&device=${A}`);
  assert.equal(g.body.counts.all, 1);
  assert.equal(g.body.counts.real, 1);
  const L = g.body.lights[0];
  assert.equal(L.store, 'K2');
  assert.equal(L.nm, '건대호프');
  assert.equal(L.kind, 'real');
  assert.equal(L.until, '23:00');
  assert.equal(L.target, 'kondae');
  assert.equal(typeof L.lat, 'number');
  assert.deepEqual(L.flags, { justLit: true, firstN: 1, weekStar: false, help: false, onnuri: null, dalbit: 'match', bar: true, closingSoon: false, reported: false, promiseDay: false, mine: true });
  assert.equal('_device' in L, false);
  assert.equal(g.body.ticker[0].area_label, '건대 맛의거리');
  assert.equal(g.body.areas[0].lights, 1);
  assert.equal((await call(R, 'GET', `/api/lights?device=${B}`)).body.lights[0].flags.mine, false);
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).body.tonight.decided, 'open');
  // 다시 누름 → 같은 불 · 마감만
  const p2 = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K2', until: '24:00' } });
  assert.equal(p2.status, 200);
  assert.equal(p2.body.updated, true);
  assert.equal(p2.body.light.id, p.body.light.id);
  assert.equal(p2.body.light.until, '24:00');
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.all, 1);
  // 남은 못 끔 · 사장님은 끔
  assert.equal((await call(R, 'POST', '/api/lights/cancel', { body: { device: B, store: 'K2' } })).status, 403);
  const c = await call(R, 'POST', '/api/lights/cancel', { body: { device: A, store: 'K2' } });
  assert.deepEqual(c.body, { ok: true, canceled: 1 });
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.all, 0);
  assert.equal((await call(R, 'GET', `/api/owner?device=${A}`)).body.tonight.decided, null);
});

test('틀린 값 — 빼기 가게 403 · 모르는 가게 404 · 체험은 받은 가게만 · 옛 꼴도 받음 · 마감 지난 불은 안 보임', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: A, store: 'KX' } })).status, 403);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: A, store: 'NOPE' } })).status, 404);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: A, store: 'S1', kind: 'trial' } })).status, 409);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: 'abc' } })).status, 400);
  assert.equal((await call(R, 'GET', '/api/lights?area=nope')).status, 404);
  const old = await call(R, 'POST', '/api/lights', { body: { target: 'kondae', shop: '목록에 없는 집', until: '23:30', lat: 37.54, lng: 127.07 } });
  assert.equal(old.status, 201);
  assert.equal(old.body.light.store, null);
  assert.equal(old.body.light.nm, '목록에 없는 집');
  assert.equal(old.body.light.lat, 37.54);
  // 시연 21:30 — 22:00 까지인 불은 곧 닫힘 · 21:00 까지인 불은 안 보임
  const soon = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: '22:00' } });
  assert.equal(soon.body.light.flags.closingSoon, true);
  assert.equal(soon.body.light.flags.onnuri, 'match');
  const gone = await call(R, 'POST', '/api/lights', { body: { device: B, store: 'K3', until: '21:00' } });
  assert.equal(gone.body.light, null);
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.all, 2);
});

test('체험 — 기기마다 다른 가게(초록 먼저) · 켜면 justLit · firstN 1 · 다 떨어지면 함께 체험', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const got = new Map();
  // 가게 6곳(S1~S4 초록 · S5 · S6 빨강) — 기기 4대는 초록 4곳을 겹치지 않게
  for (let i = 0; i < 4; i++) {
    const d = dev(`t${i}`);
    const r = await call(R, 'POST', '/api/try', { body: { device: d } });
    assert.equal(r.status, 200);
    assert.equal(r.body.shared, false);
    assert.equal(r.body.store.area, 'seongsu_stn');
    assert.equal(r.body.signal.signal, 'green');
    assert.equal(r.body.hold_sec, 600);
    assert.equal(r.body.note, '체험은 초록 · 노랑 가게부터 나눠 드려요');
    got.set(d, r.body.store.id);
  }
  assert.equal(new Set(got.values()).size, 4);
  // 같은 기기가 다시 부르면 같은 가게
  assert.equal((await call(R, 'POST', '/api/try', { body: { device: dev('t0') } })).body.store.id, got.get(dev('t0')));
  // 불 켬
  const lit = await call(R, 'POST', '/api/lights', { body: { device: dev('t0'), store: got.get(dev('t0')), kind: 'trial', until: '23:00' } });
  assert.equal(lit.status, 201);
  assert.equal(lit.body.light.flags.justLit, true);
  assert.equal(lit.body.light.flags.firstN, 1);
  assert.equal(lit.body.light.flags.help, true);
  assert.equal(lit.body.light.kind, 'trial');
  // 초록이 다 떨어짐 → 켜진 체험 불에 함께
  const s = await call(R, 'POST', '/api/try', { body: { device: dev('t9') } });
  assert.equal(s.body.shared, true);
  assert.equal(s.body.store.id, got.get(dev('t0')));
  const j = await call(R, 'POST', '/api/lights', { body: { device: dev('t9'), store: s.body.store.id, kind: 'trial' } });
  assert.equal(j.status, 200);
  assert.equal(j.body.shared, true);
  assert.equal(j.body.light.shared_n, 1);
  // 함께 체험을 또 눌러도 숫자는 그대로
  const j2 = await call(R, 'POST', '/api/lights', { body: { device: dev('t9'), store: s.body.store.id, kind: 'trial' } });
  assert.equal(j2.body.light.shared_n, 1);
  const again = await call(R, 'POST', '/api/try', { body: { device: dev('t9') } });
  assert.equal(again.body.lit, true);
  assert.equal(again.body.shared, true);
  const g = await call(R, 'GET', '/api/lights');
  assert.equal(g.body.counts.trial, 1);
  assert.equal(g.body.counts.try_people, 2);
  assert.equal(g.body.counts.qr_visits, 7);
  // 켠 기기는 바꾸기 못 함 · 안 켠 기기는 바꾸면 다른 가게
  assert.equal((await call(R, 'POST', '/api/try/swap', { body: { device: dev('t0') } })).status, 409);
  const sw = await call(R, 'POST', '/api/try/swap', { body: { device: dev('t1') } });
  assert.equal(sw.status, 200);
  assert.notEqual(sw.body.store.id, got.get(dev('t1')));
});

test('체험 200번 — 켜진 불이 없으면 겹침 0 · 후보가 다 떨어지면 409', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const seen = [];
  let none = 0;
  for (let i = 0; i < 200; i++) {
    const r = await call(R, 'POST', '/api/try', { body: { device: dev(`m${i}`) } });
    if (r.status === 200) seen.push(r.body.store.id); else none++;
  }
  assert.equal(seen.length, 6);
  assert.equal(new Set(seen).size, 6);
  assert.equal(none, 194);
});

test('범례 — 규칙 파일 · 온누리 · 달빛 기준일 · 견본 맞음 비율', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const r = await call(R, 'GET', '/api/legend');
  assert.equal(r.status, 200);
  assert.equal(r.body.onnuri.list_date, '2026-10-31');
  assert.equal(r.body.onnuri.sample, null);
  assert.equal(r.body.dalbit.list_date, '2026-08-10');
  assert.deepEqual(sampleRate('id,상호,level,맞음(Y/N)\n1,"가,나",addr_name,Y\n2,다,addr_name,N\n3,라,addr_name,\n4,마,addr_name,y\n'), { checked: 3, hit: 2, rate: 0.667 });
  assert.equal(sampleRate('id,맞음\n1,\n'), null);
  const h = await call(R, 'GET', '/api/help-alleys');
  assert.deepEqual(h.body.off, []);
  assert.equal(h.body.areas.seongsu_stn.help, true);
});

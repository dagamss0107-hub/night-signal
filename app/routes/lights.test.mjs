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
  // 골목별로 나눠 받기(손님 지도 첫 화면) — 그 골목 것만 · 모르는 골목은 빈 목록
  const part = await call(R, 'GET', '/api/stores-all?area=kondae');
  assert.equal(part.body.ok, true);
  assert.equal(part.body.stores.length, r.body.stores.filter((s) => s.area === 'kondae').length);
  assert.equal(part.body.stores.every((s) => s.area === 'kondae'), true);
  assert.equal((await call(R, 'GET', '/api/stores-all?area=nowhere')).body.count, 0);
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
  assert.deepEqual(L.flags, { justLit: true, firstN: 1, weekStar: false, help: false, onnuri: null, dalbit: 'match', bar: true, closingSoon: false, reported: false, promiseDay: false, mine: true, by_me: true });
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
  // 시연 21:30 — 22:00 까지인 불은 곧 닫힘 · 이미 지난 21:00 까지로는 못 켬(400 · 다음 시각을 알려 줌)
  const soon = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', until: '22:00' } });
  assert.equal(soon.body.light.flags.closingSoon, true);
  assert.equal(soon.body.light.flags.onnuri, 'match');
  const gone = await call(R, 'POST', '/api/lights', { body: { device: B, store: 'K3', until: '21:00' } });
  assert.equal(gone.status, 400);
  assert.deepEqual([gone.body.why, gone.body.until_next], ['until_passed', '23:00']);
  assert.match(gone.body.error, /밤 11시까지로 다시 켜 주세요/);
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

test('체험 200번 — 가게가 남아 있는 동안은 겹침 0 · 다 맡겨져도 409 없이 맡아 둔 가게를 같이 받음(12/18 보안 4번)', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const seen = [];
  let none = 0;
  for (let i = 0; i < 200; i++) {
    const r = await call(R, 'POST', '/api/try', { body: { device: dev(`m${i}`) } });
    if (r.status === 200) seen.push(r.body.store.id); else none++;
  }
  assert.equal(none, 0);                               // 지어낸 기기 200대가 가게를 다 맡아도 아무도 안 막힘
  assert.equal(seen.length, 200);
  assert.equal(new Set(seen.slice(0, 6)).size, 6);     // 처음 6대는 겹치지 않게 6곳
  assert.equal(new Set(seen).size, 6);
  assert.ok(['S1', 'S2', 'S3', 'S4'].includes(seen[6]));   // 일곱째부터는 초록 가게부터 같이
  const perStore = ['S1', 'S2', 'S3', 'S4'].map((id) => seen.filter((v) => v === id).length);
  assert.ok(Math.max(...perStore) - Math.min(...perStore) <= 1, `한 가게에 몰리지 않음 ${perStore}`);   // 초록 4곳에 고르게
  // 같이 받은 두 기기: 먼저 켠 쪽이 불 · 다음은 함께 체험(불은 하나)
  const first = await call(R, 'POST', '/api/lights', { body: { device: dev('m6'), store: seen[6], kind: 'trial' } });
  assert.equal(first.status, 201);
  const owner6 = seen.indexOf(seen[6]);                // 그 가게를 처음 맡은 기기
  const second = await call(R, 'POST', '/api/lights', { body: { device: dev(`m${owner6}`), store: seen[6], kind: 'trial' } });
  assert.equal(second.status, 200);
  assert.equal(second.body.shared, true);
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.trial, 1);
});

test('체험 한도 — 같은 IP(행사장 와이파이)에서 80명이 한꺼번에 받아도 안 막힘 · 한 IP 가 10분에 새 가게 300번을 넘기면 429 · 이미 받은 사람 · 다른 IP 는 그대로 · 10분 뒤 풀림', async () => {
  let t = Date.parse('2026-12-18T21:00:00+09:00');
  const ctx = makeCtx({ realNow: () => t });
  ctx.realNow = () => t;
  const R = all(ctx);
  const H = { 'x-forwarded-for': '203.0.113.9' };
  for (let i = 0; i < 80; i++) {
    const r = await call(R, 'POST', '/api/try', { body: { device: dev(`w${i}`) }, headers: H });
    assert.equal(r.status, 200, `${i}번째`);
  }
  for (let i = 80; i < 300; i++) assert.equal((await call(R, 'POST', '/api/try', { body: { device: dev(`w${i}`) }, headers: H })).status, 200);
  const over = await call(R, 'POST', '/api/try', { body: { device: dev('w300') }, headers: H });
  assert.equal(over.status, 429);
  assert.equal(over.body.why, 'too_many');
  assert.equal((await call(R, 'POST', '/api/try', { body: { device: dev('w0') }, headers: H })).status, 200);                         // 이미 받은 사람이 다시 여는 것
  assert.equal((await call(R, 'POST', '/api/try', { body: { device: dev('z1') }, headers: { 'x-forwarded-for': '198.51.100.7' } })).status, 200);   // 다른 IP
  t += 10 * 60000 + 1000;
  assert.equal((await call(R, 'POST', '/api/try', { body: { device: dev('w300') }, headers: H })).status, 200);
});

test('진짜 불 한도(12/18 보안 7번) — 같은 IP(행사장 와이파이)에서 80명이 내 가게 불을 켜도 안 막힘 · 욕설 · 광고 · 그림 글자 이름 400 · 한 휴대폰 3곳 · 직접 적은 가게 100개', async () => {
  const { LIGHT_LIMIT } = await import('./lights.mjs');
  const ctx = makeCtx();
  const R = all(ctx);
  const H = { 'x-forwarded-for': '203.0.113.9' };
  const typed = (device, shop, headers = H) => call(R, 'POST', '/api/lights', { body: { device, target: 'kondae', shop, until: '23:00' }, headers });
  // 80명이 직접 적은 내 가게를 하나씩 — 전부 켜지고 손님 지도에 그 이름으로 보임
  for (let i = 0; i < 80; i++) assert.equal((await typed(dev(`ow${i}`), `우리집 ${i}호`)).status, 201, `${i}번째`);
  const g = await call(R, 'GET', '/api/lights?area=kondae');
  assert.equal(g.body.lights.filter((l) => l.kind === 'real').length, 80);
  // 무대 띠 · 지도에 뜨는 글: 욕설 · 광고 · 주소 · 전화번호 · 그림 글자는 안 받음
  for (const bad of ['씨발집', '무료 대출 상담', 'www.example.kr', '문의 010-1234-5678', '맛집🍺', '★최고★']) {
    assert.equal((await typed(dev('badname'), bad)).status, 400, bad);
  }
  assert.equal(g.body.lights.some((l) => /대출|씨발|www/.test(l.nm)), false);
  // 한 휴대폰: 진짜 불 3곳까지 · 내가 켠 불을 다시 누르는(마감 고치기) 것은 그대로
  const one = dev('three');
  for (const st of ['K1', 'K2', 'K3']) assert.equal((await call(R, 'POST', '/api/lights', { body: { device: one, store: st, kind: 'real' }, headers: H })).status, 201);
  const fourth = await typed(one, '넷째 가게');
  assert.equal(fourth.status, 429);
  assert.equal(fourth.body.why, 'device_full');
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: one, store: 'K1', kind: 'real', until: '23:30' }, headers: H })).status, 200);
  // 직접 적은 가게 불은 하룻밤 100개까지(IP 를 바꿔도) · 목록 가게는 상관없음
  for (let i = 80; i < LIGHT_LIMIT.typedNight; i++) assert.equal((await typed(dev(`ow${i}`), `우리집 ${i}호`, { 'x-forwarded-for': `198.51.100.${i}` })).status, 201);
  const tf = await typed(dev('owX'), '하나 더', { 'x-forwarded-for': '198.51.100.250' });
  assert.equal(tf.status, 429);
  assert.equal(tf.body.why, 'typed_full');
  assert.equal((await typed(dev('ow5'), '우리집 5호', H)).status, 200);                     // 이미 켠 사람이 다시 누름
  // 체험 불은 이 한도와 상관없음
  const t = await call(R, 'POST', '/api/try', { body: { device: one }, headers: H });
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: one, store: t.body.store.id, kind: 'trial' }, headers: H })).status, 201);
});

test('진짜 불 한도 — 같은 IP 10분 150번 · 다른 IP · 10분 뒤 · 하룻밤 전체 1,000개', async () => {
  const { LIGHT_LIMIT } = await import('./lights.mjs');
  let t = Date.parse('2026-12-18T21:00:00+09:00');
  const ctx = makeCtx({ realNow: () => t });
  ctx.realNow = () => t;
  const R = all(ctx);
  const H = { 'x-forwarded-for': '203.0.113.9' };
  const light = (device, store, headers = H) => call(R, 'POST', '/api/lights', { body: { device, store, kind: 'real' }, headers });
  for (let i = 0; i < LIGHT_LIMIT.ipNew; i++) assert.ok([200, 201].includes((await light(dev(`ip${i}`), 'K1')).status), `${i}번째`);
  const over = await light(dev('ipX'), 'K1');
  assert.equal(over.status, 429);
  assert.equal(over.body.why, 'too_many');
  assert.ok([200, 201].includes((await light(dev('ipY'), 'K1', { 'x-forwarded-for': '198.51.100.7' })).status));
  t += 10 * 60000 + 1000;
  assert.ok([200, 201].includes((await light(dev('ipX'), 'K1')).status));
  // 하룻밤 전체: 줄을 채우면 아직 안 켜진 가게의 새 불은 429
  const biz = ctx.bizNow();
  const n0 = ctx.db.prepare("SELECT COUNT(*) AS n FROM lights WHERE biz_date = ? AND kind = 'real' AND canceled_at IS NULL").get(biz).n;
  const ins = ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, canceled_at, demo, shared_n, shop, lat, lng) VALUES (?, NULL, 'kondae', ?, 'real', '23:00', 'x', 'x', ?, NULL, 0, 0, ?, NULL, NULL)");
  for (let i = n0; i < LIGHT_LIMIT.realNight; i++) ins.run(`fill${i}`, dev(`f${i}`), biz, `채움 ${i}`);
  const nf = await light(dev('late'), 'K2', { 'x-forwarded-for': '192.0.2.9' });
  assert.equal(nf.status, 429);
  assert.equal(nf.body.why, 'night_full');
});

test('남의 불 끄기 막기(12/18 보안 8번) — 그 가게를 둘째로 등록만 한(확인 전) 기기는 [불 끄기] · [오늘은 쉬어요] · 기록 지우기로 진짜 사장님 불을 못 끔 · 확인된 사장님은 끔', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const own = dev('realOwner'); const grief = dev('second'); const helper = dev('helper');
  const prof = (device) => call(R, 'POST', '/api/owner/profile', { body: { device, store: 'K2', close: 22, staff: 1, wage: 20000, util: 5000, ingredient: 0.4 } });
  assert.equal((await prof(own)).body.owner.verified, true);
  assert.equal((await prof(grief)).body.owner.verified, false);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: own, store: 'K2', kind: 'real' } })).status, 201);
  const lit = async () => (await call(R, 'GET', '/api/lights?area=kondae')).body.lights.filter((l) => l.store === 'K2' && l.kind === 'real').length;
  assert.equal((await call(R, 'POST', '/api/lights/cancel', { body: { device: grief, store: 'K2' } })).status, 403);
  assert.equal((await call(R, 'POST', '/api/owner/rest', { body: { device: grief } })).body.lights_off, 0);
  await call(R, 'POST', '/api/owner/forget', { body: { device: grief } });
  assert.equal(await lit(), 1);
  // 확인된 사장님은 다른 기기(직원 휴대폰)가 켠 자기 가게 불도 끌 수 있음(전과 같음)
  assert.equal((await call(R, 'POST', '/api/lights/cancel', { body: { device: own, store: 'K2' } })).body.canceled, 1);
  assert.equal((await call(R, 'POST', '/api/lights', { body: { device: helper, store: 'K2', kind: 'real' } })).status, 201);
  assert.equal((await call(R, 'POST', '/api/lights/cancel', { body: { device: own, store: 'K2' } })).body.canceled, 1);
  assert.equal(await lit(), 0);
});

test('직접 적은 같은 이름 — 두 사람이 같은 가게 이름을 적어도 불은 따로 · mine 은 켠 사람에게만 · 같은 사람이 다시 누르면 고쳐 씀(12/18 J54)', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const A = dev('sameA'); const B = dev('sameB');
  const on = (device, until = '23:00') => call(R, 'POST', '/api/lights', { body: { device, target: 'kondae', shop: '우리집', until } });
  assert.equal((await on(A)).status, 201);
  const beforeB = (await call(R, 'GET', `/api/lights?area=kondae&device=${B}`)).body.lights;
  assert.equal(beforeB.some((l) => l.flags.mine), false);           // B 는 아직 안 켰음
  assert.equal((await on(B)).status, 201);                          // B 의 불은 새로 하나
  assert.equal((await on(A, '23:30')).status, 200);                 // A 가 다시 누르면 A 것만 고침
  const mineOf = async (d) => (await call(R, 'GET', `/api/lights?area=kondae&device=${d}`)).body.lights.filter((l) => l.flags.mine).map((l) => l.until);
  assert.deepEqual(await mineOf(A), ['23:30']);
  assert.deepEqual(await mineOf(B), ['23:00']);
});

test('by_me — 이 휴대폰이 직접 켠 불만 참 · 같은 가게를 등록한 다른 휴대폰은 mine 만 참 · 24시는 00:00 · 24:00 둘 다 안 지난 시각(12/18 밤)', async () => {
  const ctx = makeCtx();
  const R = all(ctx);
  const own = dev('bymeA'); const other = dev('bymeB');
  for (const d of [own, other]) await call(R, 'POST', '/api/owner/profile', { body: { device: d, store: 'K2', close: 22 } });
  const on = await call(R, 'POST', '/api/lights', { body: { device: own, store: 'K2', kind: 'real', until: '24:00' } });
  assert.deepEqual([on.status, on.body.light.flags.mine, on.body.light.flags.by_me], [201, true, true]);
  const see = async (d) => { const f = (await call(R, 'GET', `/api/lights?area=kondae${d ? `&device=${d}` : ''}`)).body.lights.find((l) => l.store === 'K2').flags; return [f.mine, f.by_me]; };
  assert.deepEqual(await see(own), [true, true]);
  assert.deepEqual(await see(other), [true, false]);
  assert.deepEqual(await see(null), [false, false]);
  for (const until of ['00:00', '24:00', '01:00']) assert.equal((await call(R, 'POST', '/api/lights', { body: { device: own, store: 'K2', kind: 'real', until } })).status, 200, until);
});

test('지난 닫는 시각 — 사장님은 400(지도에 없는 불을 켜졌다고 하지 않음) · 안 보낸 시각 · 1분 체험은 다음 시각으로 켜져 지도에 뜸(12/18 밤)', async () => {
  const { nextUntil } = await import('../lib/lights.mjs');
  const at = (hm) => new Date(`2026-12-${hm < '06' ? 19 : 18}T${hm}:00+09:00`);
  for (const [now, next] of [['22:05', '24:00'], ['22:00', '23:00'], ['23:30', '01:00'], ['00:10', '02:00'], ['05:30', '05:59']]) assert.equal(nextUntil(at(now)), next, now);
  // 시연 23:10 — 평소 마감 + 1시간(23:00)이 지남
  const ctx = makeCtx({ demoAt: '2026-12-18T23:10:00+09:00' });
  const R = all(ctx);
  const A = dev('late1'); const T = dev('lateT'); const T2 = dev('lateT2');
  const no = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', kind: 'real', until: '23:00' } });
  assert.deepEqual([no.status, no.body.why, no.body.until_next], [400, 'until_passed', '01:00']);
  assert.equal((await call(R, 'GET', '/api/lights')).body.counts.all, 0);                       // 기록도 안 남음
  const yes = await call(R, 'POST', '/api/lights', { body: { device: A, store: 'K1', kind: 'real', until: no.body.until_next } });
  assert.deepEqual([yes.status, yes.body.light.until], [201, '01:00']);
  const none = await call(R, 'POST', '/api/lights', { body: { device: dev('late2'), target: 'kondae', shop: '직접 적은 집' } });
  assert.equal(none.body.light.until, '01:00');                                                  // 시각을 안 보내면 다음 시각
  // 1분 체험: 가게 기본 23:00 이 지나도 나눠 줄 때 · 켠 뒤 시각이 같고 지도에 뜸
  const t = await call(R, 'POST', '/api/try', { body: { device: T } });
  assert.equal(t.body.until_default, '01:00');
  const lit = await call(R, 'POST', '/api/lights', { body: { device: T, store: t.body.store.id, kind: 'trial', until: '23:00' } });
  assert.deepEqual([lit.status, lit.body.light.until], [201, '01:00']);
  assert.equal((await call(R, 'POST', '/api/try', { body: { device: T } })).body.until_default, '01:00');
  // 마감이 지난 남의 불(시연 불)이 있는 가게도 체험으로 켜면 지도에 뜸
  ctx.db.prepare('INSERT INTO try_holds (device, store, until, shared) VALUES (?, ?, ?, 0)').run(T2, 'S5', ctx.kstIso(new Date(Date.now() + 600000)));
  ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, canceled_at, demo, shared_n, shop, lat, lng) VALUES ('seedOld', 'S5', 'seongsu_stn', NULL, 'seed', '23:00', ?, ?, ?, NULL, 1, 0, NULL, NULL, NULL)").run(ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  const on = await call(R, 'POST', '/api/lights', { body: { device: T2, store: 'S5', kind: 'trial' } });
  assert.equal(on.body.light?.until, '01:00');
  // 손님 제보는 닫는 시각이 없어 그대로
  const { default: reportRoutes } = await import('./report.mjs');
  assert.equal((await call(reportRoutes(ctx), 'POST', '/api/report', { body: { device: dev('lateR'), store: 'K3', type: 'lit' } })).status, 200);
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

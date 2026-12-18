// 손님 · 사장님 고리(J51) 시험 — 메모리 DB · 서버 없이 · 알림 보내기는 가짜
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCtx, call, dev, fixtureFiles } from '../lib/testkit.mjs';
import lightsRoutes from './lights.mjs';
import guestRoutes, { createGuestLoop, guestLoopOn, timeWords, alleyMessage, crowdWords, peopleWords, usualAt, GUEST_RULE } from './guest-loop.mjs';

const T0 = Date.parse('2026-12-18T21:30:00+09:00');   // 금요일 밤
const H = { origin: 'http://localhost:8766', 'content-type': 'application/json' };
const G1 = dev('guest1'); const G2 = dev('guest2'); const O1 = dev('owner1'); const O2 = dev('owner2');

function setup({ at = T0, demoAt = '2026-12-18T21:30:00+09:00', crowd = null, live = undefined, port = 8766, files = {} } = {}) {
  const clk = { t: at };
  const ctx = makeCtx({ demoAt, realNow: () => clk.t, files, port });
  const sent = [];
  // 가짜 보내기 — 진짜 sendTo 처럼 push_log 한 줄을 남김
  const send = async (db, sub, msg, o) => {
    sent.push({ device: sub.device, msg, kind: o.kind });
    db.prepare('INSERT INTO push_log (device, kind, biz_date, sent_at, status, title) VALUES (?, ?, ?, ?, 201, ?)').run(sub.device, o.kind, o.biz_date, o.nowIso, msg.title);
    return { ok: true, status: 201 };
  };
  const g = createGuestLoop(ctx, { send, ready: () => true, crowdOf: crowd ? async () => crowd : undefined, liveNow: typeof live === 'function' ? async (x) => live(x) : live !== undefined ? async () => live : undefined });
  const R = [...g.routes, ...lightsRoutes(ctx)];
  const post = (url, body) => call(R, 'POST', url, { body, headers: H });
  const get = (url) => call(R, 'GET', url);
  const pushSub = (device, role = 'guest') => ctx.db.prepare('INSERT INTO push_subs (device, role, endpoint, p256dh, auth, created_at, fail_count) VALUES (?, ?, ?, ?, ?, ?, 0)')
    .run(device, role, `https://fcm.googleapis.com/fcm/send/${device}`, 'p'.repeat(60), 'a'.repeat(16), ctx.kstIso());
  const light = (device, store, until = '23:00') => post('/api/lights', { device, store, until });
  return { ctx, clk, g, sent, post, get, pushSub, light };
}

test('글 도우미 — 시각 말 · 알림 글(테스트 매장 · 체험 불은 가게 이름 없이) · 견준 말', () => {
  assert.equal(timeWords('23:00'), '밤 11시');
  assert.equal(timeWords('24:00'), '밤 12시');
  assert.equal(timeWords('25:00'), '새벽 1시');
  assert.equal(timeWords('23:30'), '밤 11시 30분');
  const R1 = (nm, until = '23:00') => ({ nm, kind: 'real', test: false, until });
  const T1 = (nm, until = '23:00') => ({ nm, kind: 'real', test: true, until });
  const P1 = (nm, until = '23:00', kind = 'trial') => ({ nm, kind, test: false, until });
  // 실제 매장 불만 이름을 씀
  const real = alleyMessage('건대 맛의거리', [R1('가나식당'), R1('다라호프'), R1('마바')], 'kondae');
  assert.equal(real.title, '건대 맛의거리에 불 3곳이 켜졌어요');
  assert.equal(real.body, '가나식당, 다라호프 외 1곳. 밤 11시까지 열어요.');
  assert.equal(real.url, '/near?area=kondae');
  assert.equal(alleyMessage('건대 맛의거리', [R1('가나식당'), R1('다라호프', '24:00')], 'kondae').body, '가나식당, 다라호프. 가장 늦은 곳은 밤 12시까지 열어요.');
  // 테스트 매장 = 맨 앞에 '테스트 매장' · 이름 없음 · '연다'고 하지 않고 가게에 확인하라고 함
  const t = alleyMessage('건대 맛의거리', [T1('진짜이름')], 'kondae');
  assert.equal(t.title, '테스트 매장 1곳이 건대 맛의거리에 불을 켰어요');
  assert.equal(t.body, '불은 밤 11시까지 켜져 있어요. 휴대폰 번호만 확인한 테스트 매장이라, 실제로 여는지는 가게에 확인해 주세요.');
  assert.equal(t.n_test, 1);
  // 테스트 매장 + 체험 = 테스트 매장 수만 제목에 · 체험은 본문에 따로
  const tp = alleyMessage('건대 맛의거리', [T1('진짜이름'), P1('체험가게')], 'kondae');
  assert.equal(tp.title, '테스트 매장 1곳이 건대 맛의거리에 불을 켰어요');
  assert.match(tp.body, /체험 불도 1곳 켜졌어요\. 휴대폰 번호만/);
  // 체험 · 시연 불 = 맨 앞에 [시연]
  const p = alleyMessage('성수역 · 카페거리', [P1('성수가게1'), P1('x', '25:00', 'seed')], 'seongsu');
  assert.equal(p.title, '[시연] 성수역 · 카페거리에 체험과 시연 불 2곳이 켜졌어요');
  assert.equal(p.body, '가장 늦은 불은 새벽 1시까지 켜져 있어요. 체험과 시연용 불이라 실제 영업과는 상관없어요.');
  // 체험만 · 시연만이면 저마다 맞는 말로(시연 불을 '체험으로 켠 불'이라고 하지 않음)
  const onlyP = alleyMessage('건대 맛의거리', [P1('체험가게')], 'kondae');
  assert.equal(onlyP.title, '[시연] 건대 맛의거리에 체험 불 1곳이 켜졌어요');
  assert.equal(onlyP.body, '불은 밤 11시까지 켜져 있어요. 체험으로 켠 불이라 실제 영업과는 상관없어요.');
  const onlyS = alleyMessage('건대 맛의거리', [P1('x', '23:00', 'seed'), P1('y', '23:00', 'seed')], 'kondae');
  assert.equal(onlyS.title, '[시연] 건대 맛의거리에 시연 불 2곳이 켜졌어요');
  assert.equal(onlyS.body, '불은 밤 11시까지 켜져 있어요. 시연용 불이라 실제 영업과는 상관없어요.');
  assert.match(alleyMessage('건대 맛의거리', [T1('a'), P1('x', '23:00', 'seed')], 'kondae').body, /시연 불도 1곳 켜졌어요\./);
  assert.match(alleyMessage('건대 맛의거리', [R1('가나식당'), T1('a'), P1('b'), P1('x', '23:00', 'seed')], 'kondae').body, /테스트 매장, 체험, 시연 불도 3곳 켜졌어요\./);
  // 실제 + 테스트 + 체험이 섞이면 제목은 실제 매장 수만
  const mix = alleyMessage('건대 맛의거리', [R1('가나식당'), T1('진짜이름'), P1('y')], 'kondae');
  assert.equal(mix.title, '건대 맛의거리에 불 1곳이 켜졌어요');
  assert.equal(mix.body, '가나식당. 밤 11시까지 열어요. 테스트 매장과 체험 불도 2곳 켜졌어요.');
  // 본문에 가운뎃점 · 괄호 없음(다감님 기준 12/18) · 알림 한도(240자) 안 · 테스트 매장 · 체험 가게 이름 없음
  for (const x of [real, t, tp, p, mix, onlyP, onlyS]) { assert.equal(/[·()]/.test(x.body), false, x.body); assert.ok(x.body.length <= 240); assert.equal(/진짜이름|체험가게|성수가게1/.test(x.title + x.body), false); }

  assert.deepEqual(crowdWords(11800, 10000, '금요일'), { pct: 18, word: '평소 금요일 이 시각보다 18% 많아요' });
  assert.equal(crowdWords(8800, 10000, '금요일').word, '평소 금요일 이 시각보다 12% 적어요');
  assert.equal(crowdWords(10400, 10000, '평일').word, '평소 평일 이 시각과 비슷해요');
  assert.equal(crowdWords(10000, null, '금요일'), null);
});

test('평소 이 시각 — 월~목 같은 시각 평균 × 생활인구 요일 비율 · 이틀 치보다 적으면 모름', () => {
  const by = new Map([
    ['2026-12-14 21:30', 10000], ['2026-12-15 21:35', 12000], ['2026-12-16 21:20', 14000], ['2026-12-17 21:30', 12000],
    ['2026-12-13 21:30', 99999],   // 일요일은 안 씀
  ]);
  const wd = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, () => (d === 4 ? 1500 : 1000)));   // 금요일 = 월~목의 1.5배
  const u = usualAt(by, '2026-12-18 21:30', wd);
  assert.equal(u.days, 4);
  assert.equal(u.dayLabel, '금요일');
  assert.equal(Math.round(u.usual), 18000);
  assert.match(u.basis, /최근 월~목 4일 같은 시각 실측 평균 × 생활인구 금요일 비율 1\.50/);
  // 금요일인데 요일 비율을 모르면 '평소 금요일'이라고 하지 않음
  assert.equal(usualAt(by, '2026-12-18 21:30', null), null);
  // 평일이면 비율 없이
  const w = usualAt(by, '2026-12-17 21:30', null);
  assert.equal(w.dayLabel, '평일');
  assert.equal(w.days, 3);
  // 기록이 하루뿐이면 모름
  assert.equal(usualAt(new Map([['2026-12-17 21:30', 1]]), '2026-12-18 21:30', wd), null);
});

test('골목 불 알림 — 켜기 · 끄기 · 기기당 3곳 · 우리 주소에서 온 JSON 만', async () => {
  const extra = fixtureFiles()['targets.json'].concat([
    { key: 'sadang1', label: '사당1동 먹자골목', trdar_cd: '9990001', gu: '동작구', dong: '사당1동', place: '사당역', center: [37.48, 126.98] },
    { key: 'changdong', label: '창동역 상점가', trdar_cd: '9990002', gu: '도봉구', dong: '창4동', place: null, center: [37.65, 127.05] },
  ]);
  const { ctx, post, get } = setup({ files: { 'targets.json': extra } });
  // Origin 없음 → 403 · JSON 아님 → 415
  const R = createGuestLoop(ctx).routes;
  assert.equal((await call(R, 'POST', '/api/guest/alley', { body: { device: G1, area: 'kondae' } })).status, 403);
  assert.equal((await call(R, 'POST', '/api/guest/alley', { body: { device: G1, area: 'kondae' }, headers: { origin: H.origin } })).status, 415);
  assert.equal((await post('/api/guest/alley', { device: 'short', area: 'kondae' })).status, 400);
  assert.equal((await post('/api/guest/alley', { device: G1, area: 'nowhere' })).status, 404);

  let r = await post('/api/guest/alley', { device: G1, area: 'kondae' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.areas, ['kondae']);
  assert.equal(r.body.waiting, 1);
  // 성수 두 골목은 한 묶음(손님 지도와 같음)
  r = await post('/api/guest/alley', { device: G1, area: 'seongsu_stn' });
  assert.equal(r.body.area, 'seongsu');
  assert.equal(r.body.label, '성수역 · 카페거리');
  r = await post('/api/guest/alley', { device: G1, area: 'sadang1' });
  assert.equal(r.body.areas.length, 3);
  // 네 번째는 409 · 이미 켠 골목을 다시 켜는 것은 그대로 200
  r = await post('/api/guest/alley', { device: G1, area: 'changdong' });
  assert.equal(r.status, 409);
  assert.equal(r.body.why, 'max_alleys');
  assert.equal((await post('/api/guest/alley', { device: G1, area: 'kondae' })).status, 200);
  // 다른 기기가 켜면 기다리는 손님 수가 늘어남
  r = await post('/api/guest/alley', { device: G2, area: 'kondae' });
  assert.equal(r.body.waiting, 2);
  // 끄기는 한 번
  r = await post('/api/guest/alley', { device: G1, area: 'kondae', on: false });
  assert.deepEqual(r.body.areas, ['seongsu', 'sadang1']);
  assert.equal(r.body.waiting, 1);
  const lp = await get(`/api/guest/loop?device=${G1}`);
  assert.equal(lp.body.ok, true);
  assert.deepEqual(lp.body.areas, ['seongsu', 'sadang1']);
  assert.equal(lp.body.max, 3);
  assert.equal(lp.body.alleys.some((a) => a.key === 'seongsu'), true);
  // 표에는 기기 열쇠 원문이 없음
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM guest_alley WHERE dev_h = ?').get(G1).n, 0);
});

test('골목 불 알림 — 불이 켜지면 묶어서 한 번 · 30분에 한 번 · 하루 4번 · 화면 띠용 소식', async () => {
  const { ctx, clk, g, sent, post, get, pushSub, light } = setup();
  await post('/api/guest/alley', { device: G1, area: 'kondae' });
  pushSub(G1);
  // 켜기 전에 이미 켜져 있던 불은 알리지 않음
  let d = await g.tick();
  assert.equal(d.alley.batches, 0);
  clk.t += 60000;
  assert.equal((await light(O1, 'K1')).status, 201);
  // 묶는 중(15초) — 아직 안 보냄
  clk.t += 5000;
  d = await g.tick();
  assert.equal(d.alley.batches, 0);
  assert.equal(d.alley.skipped['묶는 중'], 1);
  // 그 사이 한 곳 더 켜짐 → 한 묶음으로
  await light(O2, 'K2');
  clk.t += 16000;
  d = await g.tick();
  assert.equal(d.alley.batches, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].device, G1);
  assert.equal(sent[0].kind, 'guest_alley');
  // 본선 동안 사장님 불은 모두 테스트 매장 → 가게 이름 없이 '테스트 매장'
  assert.equal(sent[0].msg.title, '테스트 매장 2곳이 건대 맛의거리에 불을 켰어요');
  assert.equal(/건대한식|건대호프/.test(sent[0].msg.title + sent[0].msg.body), false);
  assert.equal(sent[0].msg.url, '/near?area=kondae');
  // 같은 불로 또 보내지 않음
  clk.t += 20000;
  d = await g.tick();
  assert.equal(d.alley.batches, 0);
  // 화면 띠용 소식(구독이 없는 기기도 지도를 연 동안 봄)
  let lp = await get(`/api/guest/loop?device=${G1}`);
  assert.equal(lp.body.news.length, 1);
  assert.equal(lp.body.news[0].label, '건대 맛의거리');
  assert.equal((await get(`/api/guest/loop?device=${G1}&after=${lp.body.news[0].id}`)).body.news.length, 0);
  assert.equal((await get(`/api/guest/loop?device=${G2}`)).body.news.length, 0);
  // 30분 안에 새 불 → 기다렸다가 30분 뒤에 한 번
  clk.t += 5 * 60000;
  await light(dev('owner3'), 'K3');
  clk.t += 60000;
  d = await g.tick();
  assert.equal(d.alley.batches, 0);
  assert.equal(d.alley.skipped['30분 안'], 1);
  clk.t += 30 * 60000;
  d = await g.tick();
  assert.equal(d.alley.batches, 1);
  assert.equal(sent.length, 2);
  assert.match(sent[1].msg.title, /테스트 매장 1곳이/);
  // 하루 4번까지 — 기록 넷을 채우면 다음 것은 안 보냄
  const h = ctx.db.prepare('SELECT dev_h FROM guest_alley').get().dev_h;
  for (let i = 0; i < 2; i++) ctx.db.prepare("INSERT INTO guest_alert_log (dev_h, area, biz_date, at, at_ms, n, n_test, title, body, url) VALUES (?, 'kondae', ?, '', ?, 1, 1, '', '', '')").run(h, ctx.bizNow(), clk.t);
  ctx.db.prepare('UPDATE guest_alley SET last_sent_ms = 1').run();
  ctx.db.prepare("UPDATE lights SET lit_at_real = ? WHERE store = 'K3'").run(ctx.kstIso(new Date(clk.t - 60000)));
  d = await g.tick();
  assert.equal(d.alley.batches, 0);
  assert.equal(d.alley.skipped['하루 4번 넘음'], 1);
});

test('골목 불 알림 — 밤 12시~오후 4시에는 안 보냄(시연 시계 기준) · 알림 구독이 없어도 소식은 남김', async () => {
  // 실제 시각은 밤이지만 시연 시계가 오후 3시 → 안 보냄
  const a = setup({ demoAt: '2026-12-18T15:00:00+09:00' });
  await a.post('/api/guest/alley', { device: G1, area: 'kondae' });
  a.clk.t += 1000;
  await a.light(O1, 'K1');
  a.clk.t += 60000;
  let d = await a.g.tick();
  assert.equal(d.alley.batches, 0);
  assert.equal(d.alley.skipped['조용한 시간'], 1);
  // 구독 없는 기기(아이폰 사파리 등) — 묶음 기록만 남고 푸시는 0
  const b = setup();
  await b.post('/api/guest/alley', { device: G2, area: 'kondae' });
  b.clk.t += 1000;
  await b.light(O1, 'K1');
  b.clk.t += 60000;
  d = await b.g.tick();
  assert.equal(d.alley.batches, 1);
  assert.equal(d.alley.pushed, 0);
  assert.equal(b.sent.length, 0);
  assert.equal((await b.get(`/api/guest/loop?device=${G2}`)).body.news.length, 1);
});

test('[지금 갈게요] — 인원만 · 기기당 하나 · 옮기기 · 취소 · 도착 · 30분 뒤 사라짐 · 사장님 화면 숫자', async () => {
  const { ctx, clk, post, get, light } = setup();
  await ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
  await light(O1, 'K1');
  await light(O2, 'K2');
  // 불이 없는 가게 · 틀린 인원
  assert.equal((await post('/api/guest/visit', { device: G1, store: 'K3', party: '2' })).status, 404);
  assert.equal((await post('/api/guest/visit', { device: G1, store: 'K1', party: '10' })).status, 400);
  let r = await post('/api/guest/visit', { device: G1, store: 'K1', party: '2' });
  assert.equal(r.status, 200);
  assert.equal(r.body.visit.store, 'K1');
  assert.equal(r.body.visit.left_min, 30);
  assert.equal(r.body.kind, 'test');
  assert.match(r.body.note, /예약 확정이 아니에요/);
  r = await post('/api/guest/visit', { device: G2, store: 'K1', party: '3-4' });
  assert.deepEqual(r.body.coming, { teams: 2, people: 6, arrived: 0, window_min: 30 });
  // 사장님 화면: 오고 있는 손님 2팀 · 6명쯤
  let o = await get(`/api/guest/owner?device=${O1}`);
  assert.equal(o.body.lit, true);
  assert.equal(o.body.area, 'kondae');
  assert.deepEqual(o.body.coming, { teams: 2, people: 6, arrived: 0, window_min: 30 });
  // 같은 가게를 다시 누르면 인원만 고침(줄이 늘지 않음)
  r = await post('/api/guest/visit', { device: G1, store: 'K1', party: '1' });
  assert.equal(r.body.moved, false);
  assert.equal((await get(`/api/guest/owner?device=${O1}`)).body.coming.people, 5);
  // 다른 가게를 누르면 옮김
  r = await post('/api/guest/visit', { device: G1, store: 'K2', party: '2' });
  assert.equal(r.body.moved, true);
  assert.equal(r.body.moved_from, '건대한식');
  o = await get(`/api/guest/owner?device=${O1}`);
  assert.equal(o.body.coming.teams, 1);
  assert.equal((await get(`/api/guest/owner?device=${O2}`)).body.coming.teams, 1);
  // 내 방문 예고 보기
  assert.equal((await get(`/api/guest/loop?device=${G1}`)).body.visit.store, 'K2');
  // 도착(가게가 다르면 안 셈) → 오고 있는 팀에서 빠지고 도착으로
  assert.equal((await post('/api/guest/visit/arrive', { device: G2, store: 'K2' })).body.arrived, false);
  r = await post('/api/guest/visit/arrive', { device: G2, store: 'K1' });
  assert.equal(r.body.arrived, true);
  assert.equal(r.body.first, true);
  o = await get(`/api/guest/owner?device=${O1}`);
  assert.deepEqual([o.body.coming.teams, o.body.coming.arrived], [0, 1]);
  // 취소
  r = await post('/api/guest/visit/cancel', { device: G1 });
  assert.equal(r.body.canceled, 1);
  assert.equal((await get(`/api/guest/owner?device=${O2}`)).body.coming.teams, 0);
  // 30분 뒤 사라짐
  await post('/api/guest/visit', { device: G1, store: 'K2', party: '5+' });
  assert.equal((await get(`/api/guest/owner?device=${O2}`)).body.coming.people, 5);
  clk.t += 31 * 60000;
  assert.equal((await get(`/api/guest/owner?device=${O2}`)).body.coming.teams, 0);
  assert.equal((await get(`/api/guest/loop?device=${G1}`)).body.visit, null);
  // 표에는 기기 열쇠 원문 · 번호 · 이름 칸이 없음
  const cols = ctx.db.prepare('PRAGMA table_info(guest_visits)').all().map((c) => c.name);
  assert.equal(cols.includes('device'), false);
  assert.equal(cols.some((c) => /phone|name|lat|lng|ip/.test(c)), false);
});

test('사장님 화면 — 이 골목 불 알림을 켠 손님 수 · 견준 말 · 사장님 기록이 없으면 골목 이름으로', async () => {
  const crowd = { place: '건대입구역', lvl: '약간 붐빔', time: '2026-12-18 21:25', now: 33000, usual: 28000, pct: 18, word: '평소 금요일 이 시각보다 18% 많아요', basis: '어림' };
  const { ctx, post, get } = setup({ crowd });
  await post('/api/guest/alley', { device: G1, area: 'kondae' });
  await post('/api/guest/alley', { device: G2, area: 'kondae' });
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
  let o = await get(`/api/guest/owner?device=${O1}`);
  assert.equal(o.body.waiting, 2);
  assert.equal(o.body.lit, false);
  assert.equal(o.body.crowd.word, '평소 금요일 이 시각보다 18% 많아요');
  // 등록 전(예시 화면) — 화면에 보이는 골목 이름으로
  o = await get(`/api/guest/owner?device=${O2}&label=${encodeURIComponent('건대 맛의거리')}`);
  assert.equal(o.body.area, 'kondae');
  assert.equal(o.body.waiting, 2);
  o = await get(`/api/guest/owner?device=${O2}`);
  assert.equal(o.body.area, null);
});

test('지금 붐빔 알림 — 평소보다 뚜렷이 많고 아직 안 켠 사장님께 하룻밤 한 번', async () => {
  const crowd = { place: '건대입구역', lvl: '약간 붐빔', time: '2026-12-18 21:25', now: 33000, usual: 28000, pct: 18, word: '', basis: '' };
  const { ctx, clk, g, sent, pushSub, light } = setup({ crowd });
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O2, 'K2', 'kondae');
  pushSub(O1, 'owner'); pushSub(O2, 'owner');
  await light(O2, 'K2');   // 이미 켠 사장님은 빼고
  let d = await g.tickBusy();
  assert.equal(d.sent, 1);
  assert.equal(sent[0].device, O1);
  assert.equal(sent[0].kind, 'busy_now');
  assert.equal(sent[0].msg.title, '지금 건대입구역 일대에 사람이 평소보다 18% 많아요');
  assert.match(sent[0].msg.body, /오늘 밤 신호를 다시 봐 주세요\. .*내 가게 매출 예측은 아니에요\./);
  assert.equal(sent[0].msg.url, '/owner');
  // 5분 안에는 다시 안 봄 · 5분 뒤에 봐도 하룻밤 한 번
  d = await g.tickBusy();
  assert.equal(d.owners, 0);
  clk.t += 6 * 60000;
  d = await g.tickBusy();
  assert.equal(d.sent, 0);
  assert.equal(d.skipped['오늘 보냄'], 1);
  assert.equal(d.skipped['이미 켬'], 1);
});

test('지금 붐빔 알림 — 문턱 밑 · 여유 · 밤 11시 뒤 · 저녁 6시 10분 전에는 안 보냄', async () => {
  const mk = async (crowd, demoAt) => {
    const s = setup({ crowd, demoAt, at: Date.parse(demoAt) });
    s.ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
    s.pushSub(O1, 'owner');
    return (await s.g.tickBusy()).sent;
  };
  const base = { place: '건대입구역', lvl: '보통', time: '', now: 0, usual: 0, word: '', basis: '' };
  assert.equal(await mk({ ...base, pct: GUEST_RULE.busyPct - 1 }, '2026-12-18T21:30:00+09:00'), 0);
  assert.equal(await mk({ ...base, pct: 40, lvl: '여유' }, '2026-12-18T21:30:00+09:00'), 0);
  assert.equal(await mk({ ...base, pct: 40 }, '2026-12-18T23:05:00+09:00'), 0);
  assert.equal(await mk({ ...base, pct: 40 }, '2026-12-18T18:05:00+09:00'), 0);
  assert.equal(await mk({ ...base, pct: 40 }, '2026-12-18T22:35:00+09:00'), 0);   // 조용한 시간(밤 10시 30분부터)
  assert.equal(await mk({ ...base, pct: 40 }, '2026-12-18T19:00:00+09:00'), 1);
});

test('스위치 — 8765 는 NH_GUEST_LOOP=1 일 때만 붙고 시험 포트는 늘 붙음 · 기기 없이 부르면 길이 있다는 것만', async () => {
  assert.equal(guestLoopOn(8765, {}, {}), false);
  assert.equal(guestLoopOn(8765, { NH_GUEST_LOOP: '1' }, {}), true);
  assert.equal(guestLoopOn(8765, {}, { NH_GUEST_LOOP: '1' }), true);
  assert.equal(guestLoopOn(8765, { NH_GUEST_LOOP: '1' }, { NH_GUEST_LOOP: '0' }), false);   // 명령에 준 값이 먼저
  assert.equal(guestLoopOn(8785, {}, {}), true);
  // 꺼진 8765 = '꺼짐'이라고 답하는 길 하나뿐(화면 조각은 아무것도 안 그림) · 알림 · 갈게요 길 없음 · 표도 안 만듦
  const off = makeCtx({ port: 8765 });
  const offR = guestRoutes(off);
  assert.equal(offR.length, 1);
  assert.deepEqual((await call(offR, 'GET', '/api/guest/loop')).body, { ok: true, on: false });
  assert.equal((await call(offR, 'POST', '/api/guest/alley', { body: { device: G1, area: 'kondae' }, headers: H })).status, 404);
  assert.equal(off.guestLoop, undefined);
  assert.equal(off.db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE 'guest_%'").get().n, 0);
  // 시험 포트 = 붙음 · 기기 없이 부르면 200(골목 목록만 · 기기별 값 없음) · 기기 꼴이 틀리면 400
  const on = makeCtx();
  const R = guestRoutes(on);
  on.guestLoop.stop();
  assert.equal(R.length, 9);
  const p = await call(R, 'GET', '/api/guest/loop');
  assert.equal(p.status, 200);
  assert.equal(p.body.ok, true);
  assert.equal(p.body.on, true);
  assert.equal('areas' in p.body || 'visit' in p.body || 'news' in p.body, false);
  assert.equal((await call(R, 'GET', '/api/guest/loop?device=short')).status, 400);
});

test('하루 4번 — 시연 시계가 같은 밤을 계속 돌아도 진짜 날짜(아침 6시)가 바뀌면 다시 0번부터', async () => {
  const { ctx, clk, g, sent, post, pushSub, light } = setup();
  await post('/api/guest/alley', { device: G1, area: 'kondae' });
  pushSub(G1);
  const h = ctx.db.prepare('SELECT dev_h FROM guest_alley').get().dev_h;
  for (let i = 0; i < 4; i++) ctx.db.prepare("INSERT INTO guest_alert_log (dev_h, area, biz_date, at, at_ms, n, n_test, title, body, url) VALUES (?, 'kondae', ?, '', ?, 1, 1, '', '', '')").run(h, ctx.bizNow(), clk.t);
  clk.t += 60000;
  await light(O1, 'K1');
  clk.t += 20000;
  let d = await g.tick();
  assert.equal(d.alley.skipped['하루 4번 넘음'], 1);
  // 새벽 5시 59분 = 아직 같은 밤
  const rewind = (iso) => { clk.t = Date.parse(iso); ctx.clock.setAnchor(clk.t, '2026-12-18T21:40:00+09:00'); };
  rewind('2026-12-19T05:59:00+09:00');
  d = await g.tick();
  assert.equal(d.alley.skipped['하루 4번 넘음'], 1);
  // 다음 날 아침 10시(발표) — 시연 시계 날짜는 그대로 12/18 인데 알림은 감
  rewind('2026-12-19T10:00:00+09:00');
  assert.equal(ctx.bizNow(), '2026-12-18');
  d = await g.tick();
  assert.equal(d.alley.batches, 1);
  assert.equal(sent.length, 1);
});

test('지금 켜면 약 N명 — 지도를 연 기기 + 알림 켠 기기(겹치면 한 번) · 자기는 빼고 · 60분 · 5명부터 · 일대 값', async () => {
  const live = { place: '건대입구역', lvl: '보통', time: '2026-12-18 21:25', date: '2026-12-18', mid: 29000 };
  const { ctx, clk, post, get } = setup({ live });
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
  const reach = async (dv = O1) => (await get(`/api/guest/owner?device=${dv}`)).body.reach;
  let r = await reach();
  assert.deepEqual([r.n, r.enough, r.window_min], [0, false, 60]);
  assert.deepEqual(r.area, { place: '건대입구역', about: 29000, words: '2만 9천 명', time: '2026-12-18 21:25' });
  // 지도만 연 손님(기기 열쇠 없음 · 방문 번호만) 세 분 · 다시 열어도 한 번
  for (const v of ['v1', 'v2', 'v3']) assert.equal((await post('/api/guest/look', { vid: dev(v), area: 'kondae' })).body.counted, true);
  await post('/api/guest/look', { vid: dev('v1'), area: 'kondae' });
  assert.equal((await reach()).n, 3);
  // 알림만 켠 손님 한 분 → 4 · v1 이 종을 켜서 기기 열쇠가 생기면(둘 다 보냄) 여전히 한 사람
  await post('/api/guest/alley', { device: G2, area: 'kondae' });
  assert.equal((await reach()).n, 4);
  await post('/api/guest/alley', { device: G1, area: 'kondae' });
  await post('/api/guest/look', { vid: dev('v1'), device: G1, area: 'kondae' });
  assert.equal((await reach()).n, 4);
  // 사장님 자신이 지도를 열어 본 것은 안 셈 · 다른 사장님께는 셈
  await post('/api/guest/look', { device: O1, area: 'kondae' });
  r = await reach();
  assert.deepEqual([r.n, r.enough], [4, false]);
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O2, 'K2', 'kondae');
  r = await reach(O2);
  assert.deepEqual([r.n, r.enough], [5, true]);
  // 다른 골목은 따로 · 성수 두 골목은 한 묶음
  await post('/api/guest/look', { vid: dev('v9'), area: 'seongsu_stn' });
  assert.equal((await reach()).n, 4);
  assert.equal((await get(`/api/guest/owner?device=${dev('x')}&label=${encodeURIComponent('성수역')}`)).body.reach.n, 1);
  // 60분이 지나면 지도를 연 것은 빠지고 알림 켠 손님(둘)만 남음
  clk.t += 61 * 60000;
  assert.equal((await reach()).n, 2);
  // 표에 원문 없음 · 이름 · 번호 · 위치 칸 없음
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM guest_looks WHERE dev_h IN (?, ?, ?)').get(dev('v1'), G1, O1).n, 0);
  assert.deepEqual(ctx.db.prepare('PRAGMA table_info(guest_looks)').all().map((c) => c.name), ['dev_h', 'area', 'at_ms']);
});

test('지도 연 기기 세기 — 틀린 값 · 남의 주소는 안 받음 · 8765 안쪽 요청은 안 셈 · 실시간 장소가 없으면 일대 값 없음', async () => {
  const { post, get, ctx, g } = setup({ live: null });
  assert.equal((await post('/api/guest/look', { area: 'kondae' })).status, 400);
  assert.equal((await post('/api/guest/look', { vid: dev('v1'), area: 'nowhere' })).status, 404);
  assert.equal((await call(g.routes, 'POST', '/api/guest/look', { body: { vid: dev('v1'), area: 'kondae' }, headers: { 'content-type': 'application/json', origin: 'https://example.com' } })).status, 403);
  assert.equal((await get(`/api/guest/owner?device=${dev('x')}&label=${encodeURIComponent('건대 맛의거리')}`)).body.reach.area, null);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM guest_looks').get().n, 0);
  const p = setup({ live: null, port: 8765 });
  const h = { origin: 'http://localhost:8765', 'content-type': 'application/json' };
  const body = { vid: dev('v1'), area: 'kondae' };
  assert.equal((await call(p.g.routes, 'POST', '/api/guest/look', { body, headers: h })).body.counted, false);   // 무대 · 촬영 · 점검
  assert.equal((await call(p.g.routes, 'POST', '/api/guest/look', { body, headers: { ...h, 'x-forwarded-for': '203.0.113.7' } })).body.counted, true);   // 공개 주소로 온 손님
  assert.equal(peopleWords(29000), '2만 9천 명');
  assert.equal(peopleWords(30000), '3만 명');
  assert.equal(peopleWords(9700), '1만 명');
  assert.equal(peopleWords(8540), '8,500명');
  assert.equal(peopleWords(0), '');
});

test('[지금 갈게요] 글 — 시연 불은 시연용 · 체험 불은 체험으로 켠 불', async () => {
  const { ctx, post } = setup();
  const ins = ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, demo, shared_n) VALUES (?, ?, 'kondae', NULL, ?, '23:00', ?, ?, ?, 1, 0)");
  ins.run('ls1', 'K1', 'seed', ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  ins.run('lt1', 'K2', 'trial', ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  const a = await post('/api/guest/visit', { device: G1, store: 'K1', party: '2' });
  assert.deepEqual([a.body.kind, a.body.note], ['seed', '시연용 불이라 실제 가게에는 전해지지 않아요.']);
  const b = await post('/api/guest/visit', { device: G2, store: 'K2', party: '2' });
  assert.deepEqual([b.body.kind, b.body.note], ['trial', '체험으로 켠 불이라 실제 가게에는 전해지지 않아요.']);
});

test('골목 불 알림 — 미리 심은 시연 불은 안 알림(하루 4번도 안 씀) · 사장님이 켠 불과 체험 불은 알림', async () => {
  const { ctx, clk, g, sent, post, get, pushSub, light } = setup();
  await post('/api/guest/alley', { device: G1, area: 'kondae' });
  pushSub(G1);
  clk.t += 1000;
  // [시연 다시 시작]처럼 시연 불 셋을 한꺼번에 심음
  const ins = ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, demo, shared_n) VALUES (?, ?, 'kondae', NULL, 'seed', '23:00', ?, ?, ?, 1, 0)");
  for (const [id, st] of [['s1', 'K1'], ['s2', 'K2'], ['s3', 'K3']]) ins.run(id, st, ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  clk.t += 60000;
  let d = await g.tick();
  assert.equal(d.alley.batches, 0);
  assert.equal(sent.length, 0);
  assert.equal((await get(`/api/guest/loop?device=${G1}`)).body.news.length, 0);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM guest_alert_log').get().n, 0);
  // 그 위에 사장님이 한 곳을 켜고(시연 불을 덮음) 손님이 한 곳을 체험으로 켬 → 그 둘만
  assert.equal((await light(O1, 'K1')).status, 200);
  ctx.db.prepare("UPDATE lights SET kind = 'trial', lit_at_real = ? WHERE id = 's2'").run(ctx.kstIso());
  clk.t += 20000;
  d = await g.tick();
  assert.equal(d.alley.batches, 1);
  assert.equal(sent[0].msg.title, '테스트 매장 1곳이 건대 맛의거리에 불을 켰어요');
  assert.match(sent[0].msg.body, /체험 불도 1곳 켜졌어요\./);
  assert.equal(/시연 불/.test(sent[0].msg.body), false);
});

test('오늘 밤 이 골목에 [지금 갈게요]를 누른 손님 수 — 시연 불은 안 셈 · 한 사람은 한 번 · 취소하면 빠짐 · 골목마다 따로', async () => {
  const { ctx, clk, post, get, light } = setup();
  await light(O1, 'K1'); await light(O2, 'K2');
  ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, demo, shared_n) VALUES ('ls3', 'K3', 'kondae', NULL, 'seed', '23:00', ?, ?, ?, 1, 0)").run(ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  const go = async (dv, store) => (await post('/api/guest/visit', { device: dv, store, party: '2' })).body.visit.alley_n;
  assert.equal(await go(G1, 'K1'), 1);                 // 내 것 포함
  assert.equal(await go(G2, 'K2'), 2);
  assert.equal(await go(G1, 'K2'), 2);                 // 다른 가게로 옮겨도 한 사람
  assert.equal(await go(dev('g3'), 'K3'), null);       // 시연 불에 누른 본인에게는 값 없음
  assert.equal((await get(`/api/guest/loop?device=${G1}`)).body.visit.alley_n, 2);   // 시연 불은 안 셈
  await post('/api/guest/visit/cancel', { device: G2 });
  assert.equal((await get(`/api/guest/loop?device=${G1}`)).body.visit.alley_n, 1);
  // 30분이 지난 방문 예고도 오늘 밤 수에는 남음 · 다른 골목 불은 따로
  clk.t += 31 * 60000;
  await light(dev('owner4'), 'S1', '24:00');
  assert.equal(await go(G2, 'S1'), 1);
  assert.equal(await go(dev('g4'), 'K1'), 2);
});

test('사장님 화면 — 보고 있는 골목이 먼저: 다른 골목에 켠 체험 불의 사람 수 · 손님이 섞이지 않음(등록한 사장님 · 체험만 한 기기 · 아무것도 안 한 기기)', async () => {
  const extra = fixtureFiles()['targets.json'].concat([{ key: 'sadang1', label: '사당1동 먹자골목', trdar_cd: '9990001', gu: '동작구', dong: '사당1동', place: '사당역', center: [37.48, 126.98] }]);
  const live = (x) => ({ place: x.place, lvl: '보통', time: '2026-12-18 21:25', date: '2026-12-18', mid: x.key === 'sadang1' ? 21000 : x.key === 'kondae' ? 33000 : 7800 });
  const { ctx, post, get, light } = setup({ live, files: { 'targets.json': extra } });
  const ins = ctx.db.prepare("INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, demo, shared_n) VALUES (?, ?, ?, ?, 'trial', '23:00', ?, ?, ?, 1, 0)");
  const trial = (id, store, area, device) => ins.run(id, store, area, device, ctx.nowIso(), ctx.kstIso(), ctx.bizNow());
  const owner = async (d, label) => (await get(`/api/guest/owner?device=${d}${label ? `&label=${encodeURIComponent(label)}` : ''}`)).body;
  const T = dev('tried'); const N = dev('nothing');
  await post('/api/guest/look', { vid: dev('v1'), area: 'seongsu_stn' });
  await post('/api/guest/look', { vid: dev('v2'), area: 'seongsu_stn' });
  await post('/api/guest/look', { vid: dev('v3'), area: 'sadang1' });
  await post('/api/guest/alley', { device: dev('g9'), area: 'seongsu_stn' });

  // ① 성수에서 체험만 한 기기가 사당1동 예시를 봄 → 사당1동 값만 · 체험 불에 온 손님도 안 나옴
  trial('t1', 'S1', 'seongsu_stn', T);
  await post('/api/guest/visit', { device: G1, store: 'S1', party: '2' });
  let o = await owner(T, '사당1동 먹자골목');
  assert.deepEqual([o.area, o.label, o.lit, o.waiting, o.coming.teams], ['sadang1', '사당1동 먹자골목', false, 0, 0]);
  assert.deepEqual([o.reach.n, o.reach.area.place, o.reach.area.about], [1, '사당역', 21000]);
  //   체험한 그 골목을 보면(성수 두 골목은 한 묶음) 체험 불을 반영
  o = await owner(T, '성수역');
  assert.deepEqual([o.area, o.lit, o.waiting, o.coming.teams, o.reach.n, o.reach.area.about], ['seongsu_stn', true, 1, 1, 3, 7800]);
  //   골목 이름이 아직 없으면 체험 불로 골목을 짐작하지 않음
  o = await owner(T);
  assert.deepEqual([o.area, o.lit, o.reach], [null, false, null]);

  // ② 건대 가게를 등록한 사장님이 성수에서 체험도 함 → 건대 값 · 내 가게 손님만
  ctx.db.prepare('INSERT INTO owners (device, store, area) VALUES (?, ?, ?)').run(O1, 'K1', 'kondae');
  trial('t2', 'S2', 'seongsu_stn', O1);
  await post('/api/guest/visit', { device: G2, store: 'S2', party: '5+' });
  for (const lb of ['건대 맛의거리', '']) {
    o = await owner(O1, lb);
    assert.deepEqual([o.area, o.lit, o.coming.teams, o.reach.n, o.reach.area.place], ['kondae', false, 0, 0, '건대입구역']);
  }
  await light(O1, 'K1');
  trial('t3', 'K2', 'kondae', O1);   // 같은 골목에서 체험까지 했어도 내 가게 불에 온 손님만
  await post('/api/guest/visit', { device: dev('g3'), store: 'K1', party: '2' });
  await post('/api/guest/visit', { device: dev('g4'), store: 'K2', party: '2' });
  o = await owner(O1, '건대 맛의거리');
  assert.deepEqual([o.area, o.lit, o.coming.teams, o.coming.people], ['kondae', true, 1, 2]);
  //   다른 골목 예시를 보는 동안에는 그 골목 값만(내 가게 불 · 손님을 그 골목 것처럼 안 보임)
  o = await owner(O1, '사당1동 먹자골목');
  assert.deepEqual([o.area, o.lit, o.coming.teams, o.reach.area.place], ['sadang1', false, 0, '사당역']);

  // ③ 아무것도 안 한 기기 → 화면에 보이는 골목 · 이름이 없거나 모르는 이름이면 빈 답
  o = await owner(N, '사당1동 먹자골목');
  assert.deepEqual([o.area, o.lit, o.reach.n, o.reach.area.place], ['sadang1', false, 1, '사당역']);
  assert.equal((await owner(N)).area, null);
  assert.equal((await owner(N, '없는 골목')).area, null);
});

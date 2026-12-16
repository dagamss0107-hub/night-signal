// 밤장사 신호등 · 불 기록 v3(A05 · 12/15) — 옛 /api/lights(state.json)를 덮음 · 기록은 lights 표
//   GET  /api/lights?area|target=키[&device=기기열쇠]
//        → {now, date, demo, counts:{all, seed, real, trial, just, try_people, qr_visits}, lights:[{id, store, nm, area, target, shop, lat, lng,
//           kind, until, lit_at, shared_n, flags:{justLit, firstN, weekStar, help, onnuri, dalbit, bar, closingSoon, reported, promiseDay, mine}}],
//           ticker:[{t, area_label, nm, until, kind}], areas:[옛 칸], promises_today:[옛 칸], ready, sources}
//        · 2초 메모리 캐시(무대 2초 폴링) — 불을 켜거나 끄면 바로 지움 · 시간 상태는 시연 시계 · 마감 지난 불 · 끈 불 · 빼기 가게 없음
//        · areas[].congest 는 뒤에서 60초마다 채움(응답을 기다리게 하지 않음 · 처음엔 null)
//        · A10: lights[] 끝에 손님 제보 불(kind 'tip' · id 'tip_가게' · tip_n · tip_last 'HH:MM' · until null)이 붙음 — counts.all · areas[].lights · ticker 에는 안 셈(counts.tip 따로)
//               불 줄마다 open_ok_n(손님이 열려 있음 확인 수) · flags.reported(닫혀 있었다는 신고) · flags.weekStar
//   POST /api/lights {device, store, until:'23:00', kind:'real|trial'} (옛 {target, shop, until[, lat, lng]}도 받음 → kind real · store null)
//        → {ok, light, firstN, shared, mission:{firstN, weekNights, star}, updated, today_count}
//        · 빼기(ex) 가게 403 · trial 은 /api/try 로 받은 가게만(아니면 409)
//        · 같은 가게 · 같은 운행일 두 번째 = until 고치고 lit_at 을 시연 지금으로 다시 찍음(다른 기기의 체험이면 shared_n +1 · shared:true)
//        · real 이고 기기가 있으면 nights 에 open(+ 신호 색) · 체험 불을 처음 켠 기기마다 counters.try_people +1
//   POST /api/lights/cancel {device, store} → {ok, canceled} — 켠 기기 · 그 가게 사장님만 · real 이면 오늘 open 기록도 지움
import crypto from 'node:crypto';
import { buildStoreIndex, lightsView, bustLights, normUntil, mission, storeName, bump } from '../lib/lights.mjs';
import { signalColor, targetOfStore, SRC } from '../lib/signal-run.mjs';

import { promiseView as promView, openPromises } from '../lib/promises.mjs';
const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const CACHE_MS = 2000;
const CONGEST_MS = 60 * 1000;
const CONGEST_RANK = { 여유: 1, 보통: 2, '약간 붐빔': 3, 붐빔: 4 };

export default (ctx) => {
  const noDb = (res) => ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 불 기록을 쓸 수 없어요' });
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const newId = () => `l${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
  const promiseView = (p, biz) => promView(p, biz); // 기기 열쇠는 안 내보냄(lib/promises.mjs)

  // 골목 혼잡도 — 뒤에서 채움(바깥 API 는 server.mjs 가 5분 캐시)
  function congest() {
    const c = ctx.cache.get('lights:congest') || { at: 0, by: {}, busy: false };
    if (!c.busy && Date.now() - c.at > CONGEST_MS && typeof ctx.getLive === 'function') {
      c.busy = true;
      ctx.cache.set('lights:congest', c);
      Promise.all(ctx.getTargets().map(async (t) => {
        try {
          const lv = await ctx.getLive(t);
          return [t.key, lv?.ppltn ? { lvl: lv.ppltn.lvl, rank: CONGEST_RANK[lv.ppltn.lvl] ?? null, min: lv.ppltn.min, max: lv.ppltn.max, time: lv.ppltn.time, from: lv.src?.ppltn?.from } : null];
        } catch { return [t.key, null]; }
      })).then((list) => { c.by = Object.fromEntries(list); }).catch(() => {}).finally(() => { c.at = Date.now(); c.busy = false; });
    }
    return c.by;
  }

  if (typeof ctx.getLive === 'function') setTimeout(() => { try { congest(); } catch { /* 다음 요청 때 다시 */ } }, 1500).unref();   // 서버를 켜자마자 미리 받음(첫 손님도 봄)

  function build(area) {
    const v = lightsView(ctx, { area });
    const biz = v.biz;
    const all = area ? lightsView(ctx, {}).rows : v.rows;
    const byArea = {};
    for (const r of all) byArea[r.area] = (byArea[r.area] || 0) + 1;
    const proms = openPromises(ctx.state, !!ctx.clock?.on).filter((p) => !area || p.target === area).map((p) => promiseView(p, biz));
    const cg = congest();
    const areas = ctx.getTargets().filter((t) => !area || t.key === area).map((t) => ({
      key: t.key, area: t.key, label: t.label, gu: t.gu, dong: t.dong, center: t.center || null, place: t.place, dalbit: t.dalbit || null,
      congest: cg[t.key] || null,
      lights: byArea[t.key] || 0,
      promise_today: proms.find((p) => p.target === t.key && p.date === biz) || null,
      promise_next: proms.filter((p) => p.target === t.key && p.date >= biz).sort((a, b) => a.date.localeCompare(b.date))[0] || null,
    }));
    // 혼잡도 낮은 곳부터 · 모르는 곳은 뒤(옛 순서 그대로)
    areas.sort((a, b) => (a.congest?.rank ?? 9) - (b.congest?.rank ?? 9) || (b.lights - a.lights));
    return {
      now: ctx.nowIso(), date: biz, demo: !!ctx.clock?.on, counts: v.counts, lights: [...v.rows, ...v.tips], ticker: v.ticker,
      areas, promises_today: proms.filter((p) => p.date === biz),
      ready: { db: !!ctx.db, stores: buildStoreIndex(ctx).list.length > 0 }, sources: [SRC.citydata, SRC.stores],
    };
  }

  async function list(req, res, q) {
    const area = ctx.targetKey(q);
    if (area && !ctx.findTarget(area)) return bad(res, `모르는 골목: ${ctx.clean(area, 40)}`, 404);
    const key = `lights:resp:${area || ''}`;
    let c = ctx.cache.get(key);
    if (!c || Date.now() - c.at >= CACHE_MS) {
      c = { at: Date.now(), data: build(area) };
      ctx.cache.set(key, c);
    }
    const device = q.get('device');
    let ownStore = null;
    if (device && DEVICE_RE.test(device) && ctx.db) {
      try { ownStore = ctx.db.prepare('SELECT store FROM owners WHERE device = ?').get(device)?.store ?? null; } catch { ownStore = null; }
    }
    const mineOf = (r) => !!device && (r._device === device || (ownStore != null && r.store === ownStore));
    const lights = c.data.lights.map(({ _device, ...r }) => ({ ...r, flags: { ...r.flags, mine: mineOf({ ...r, _device }) } }));
    ctx.sendJson(res, 200, { ...c.data, lights });
  }

  const publicRow = (id) => {
    const r = lightsView(ctx, {}).rows.find((x) => x.id === id);
    if (!r) return null;
    const { _device, ...rest } = r;
    return { ...rest, flags: { ...rest.flags, mine: true } };
  };

  async function create(req, res) {
    const db = ctx.db;
    if (!db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const device = typeof b.device === 'string' && b.device ? b.device : null;
    if (device && !DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자) 꼴이 아니에요');
    const kind = b.kind === 'trial' ? 'trial' : b.kind == null || b.kind === 'real' ? 'real' : null;
    if (!kind) return bad(res, "kind 는 'real' 또는 'trial'");
    const until = b.until == null || b.until === '' ? '23:00' : normUntil(b.until);
    if (!until) return bad(res, "until 은 '23:00' 꼴이어야 해요");
    const biz = ctx.bizNow();
    const now = ctx.nowIso();
    const idx = buildStoreIndex(ctx);

    let line = null;
    let area = null;
    let shop = null;
    let lat = null;
    let lng = null;
    if (b.store != null && b.store !== '') {
      const id = String(b.store);
      const raw = idx.raw.get(id);
      if (!raw) return bad(res, `모르는 가게: ${ctx.clean(id, 30)}`, 404);
      if (raw.ex) return bad(res, '이 가게는 밤장사 신호등에 올리지 않는 업종이에요', 403);
      line = idx.byId.get(id);
      if (!line) return bad(res, '대상 골목 밖 가게예요', 404);
      area = line.area;
    } else {
      // 옛 꼴 {target, shop, until} — 가게 번호 없이(목록에 없는 가게)
      if (kind === 'trial') return bad(res, '체험 불은 가게(store)가 필요해요');
      const t = ctx.needTarget(res, ctx.targetKey(null, b));
      if (!t) return;
      shop = ctx.clean(b.shop, 40);
      if (!shop) return bad(res, '가게(store) 또는 가게 이름(shop)이 필요해요');
      area = t.key;
      const la = ctx.num(b.lat); const lo = ctx.num(b.lng);
      lat = la > 33 && la < 39 ? la : null;
      lng = lo > 124 && lo < 132 ? lo : null;
    }
    let joined = false; // 이 기기가 이 가게 함께 체험을 이미 눌렀음(try_holds.shared 2)
    if (kind === 'trial') {
      if (!device) return bad(res, '체험 불은 기기 열쇠(device)가 필요해요');
      const hold = db.prepare('SELECT store, shared FROM try_holds WHERE device = ?').get(device);
      if (!hold || hold.store !== line.id) return bad(res, '체험 가게를 먼저 받아 주세요(/try)', 409);
      joined = hold.shared === 2;
    }

    const had = line
      ? db.prepare('SELECT * FROM lights WHERE biz_date = ? AND store = ? AND canceled_at IS NULL').get(biz, line.id)
      : db.prepare('SELECT * FROM lights WHERE biz_date = ? AND store IS NULL AND area = ? AND shop = ? AND canceled_at IS NULL').get(biz, area, shop);
    let id;
    let shared = false;
    let firstTime = true; // 이 기기가 이 불을 처음 켬(체험한 사람 수)
    if (had) {
      id = had.id;
      const other = !!device && had.device !== device; // 남이 켠 불(시연 불 포함)
      firstTime = other && !joined;
      if (kind === 'trial') {
        // 남이 켠 불에 얹는 체험 = 함께 체험(불은 하나 · 숫자만) · 사장님이 켠 진짜 불이면 종류 · 마감은 그대로 두고 다시 번지게만
        shared = other;
        if (other) db.prepare('UPDATE try_holds SET shared = 2 WHERE device = ?').run(device);
        if (had.kind === 'real') {
          db.prepare('UPDATE lights SET lit_at = ?, lit_at_real = ?, shared_n = COALESCE(shared_n, 0) + ? WHERE id = ?').run(now, ctx.kstIso(), firstTime ? 1 : 0, id);
        } else {
          db.prepare(`UPDATE lights SET until_hm = ?, lit_at = ?, lit_at_real = ?, shared_n = COALESCE(shared_n, 0) + ?,
            kind = 'trial', device = COALESCE(device, ?) WHERE id = ?`).run(other ? had.until_hm : until, now, ctx.kstIso(), firstTime ? 1 : 0, device, id);
        }
      } else {
        // 진짜 불이 체험 · 시연 불을 덮음
        db.prepare("UPDATE lights SET until_hm = ?, lit_at = ?, lit_at_real = ?, kind = 'real', device = COALESCE(?, device), shop = COALESCE(?, shop) WHERE id = ?")
          .run(until, now, ctx.kstIso(), device, line ? null : shop, id);
      }
    } else {
      id = newId();
      db.prepare(`INSERT INTO lights (id, store, area, device, kind, until_hm, lit_at, lit_at_real, biz_date, canceled_at, demo, shared_n, shop, lat, lng)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?)`)
        .run(id, line?.id ?? null, area, device, kind, until, now, ctx.kstIso(), biz, ctx.clock?.on ? 1 : 0, shop, lat, lng);
    }
    if (kind === 'trial' && firstTime) bump(db, 'try_people');
    if (kind === 'real' && device) {
      let color = null;
      const ownerRow = db.prepare('SELECT * FROM owners WHERE device = ?').get(device) || null;
      const st = line ? idx.raw.get(line.id) : null;
      const target = targetOfStore(ctx, st) || ctx.findTarget(area);
      if (target) color = signalColor(ctx, { st, target, ownerRow: ownerRow && (ownerRow.store ?? null) === (line?.id ?? null) ? ownerRow : null });
      db.prepare(`INSERT INTO nights (device, biz_date, decision, signal, at) VALUES (?, ?, 'open', ?, ?)
        ON CONFLICT(device, biz_date) DO UPDATE SET decision = 'open', signal = excluded.signal, at = excluded.at`).run(device, biz, color, now);
    }
    bustLights(ctx);
    const light = publicRow(id);
    const m = mission(ctx, device, line?.id ?? null);
    const todayCount = db.prepare('SELECT COUNT(*) AS n FROM lights WHERE biz_date = ? AND area = ? AND canceled_at IS NULL').get(biz, area).n;
    ctx.log(`불 ${had ? '다시' : '켬'} ${area} · ${kind}${shared ? ' · 함께' : ''} · ${until}까지${device ? ` · ${device.slice(0, 6)}` : ''}`);
    ctx.sendJson(res, had ? 200 : 201, {
      ok: true, light, firstN: light?.flags.firstN ?? 0, shared, mission: m, updated: !!had, today_count: todayCount,
      nm: light?.nm ?? storeName(line) ?? shop,
    });
  }

  async function cancel(req, res) {
    const db = ctx.db;
    if (!db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const biz = ctx.bizNow();
    const store = b.store == null || b.store === '' ? null : String(b.store);
    const rows = store
      ? db.prepare('SELECT * FROM lights WHERE biz_date = ? AND store = ? AND canceled_at IS NULL').all(biz, store)
      : db.prepare('SELECT * FROM lights WHERE biz_date = ? AND device = ? AND store IS NULL AND canceled_at IS NULL').all(biz, device);
    if (!rows.length) return ctx.sendJson(res, 200, { ok: true, canceled: 0 });
    const own = db.prepare('SELECT store, verified FROM owners WHERE device = ?').get(device);
    const mine = rows.filter((r) => r.device === device || (own?.store && own.store === r.store));
    if (!mine.length) return bad(res, '이 불을 켠 기기 · 그 가게 사장님만 끌 수 있어요', 403);
    const now = ctx.nowIso();
    for (const r of mine) db.prepare('UPDATE lights SET canceled_at = ? WHERE id = ?').run(now, r.id);
    if (mine.some((r) => r.kind === 'real')) db.prepare("DELETE FROM nights WHERE device = ? AND biz_date = ? AND decision = 'open'").run(device, biz);
    bustLights(ctx);
    ctx.log(`불 끔 ${mine[0].area} · ${mine.length}개 · ${device.slice(0, 6)}`);
    ctx.sendJson(res, 200, { ok: true, canceled: mine.length });
  }

  return [
    ['GET', /^\/api\/lights$/, list],
    ['POST', /^\/api\/lights$/, create],
    ['POST', /^\/api\/lights\/cancel$/, cancel],
  ];
};

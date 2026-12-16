// 밤장사 신호등 · 체험 가게 나눠 주기(A05 · 12/15) — /try 에서 심사위원 · 관객 휴대폰마다 성수 가게 1곳
//   POST /api/try {device}      → {ok, store(가게 줄), signal(/api/signal 꼴), hold_until, hold_sec, shared, lit, until_default, note}
//   POST /api/try/swap {device} → 같은 꼴(지금 받은 가게를 내려놓고 다른 가게) · 이미 불을 켰으면 409
//   · 후보 = data/build/trial-pool.json pool(빼기 가게 없음) · 기기마다 1곳 · 10분 맡김(try_holds · 실제 시각)
//   · 신호는 시연 운행일로 가게마다 매김(18:00 고정값이 있으면 그것 · 5분 캐시) → 초록 → 노랑 순 · 불 켜진 가게 · 남이 맡은 가게는 건너뜀
//   · 초록 · 노랑이 다 떨어지면 체험 불이 켜진 가게 중 함께한 사람이 가장 적은 곳을 함께 체험으로(shared:true · 불은 하나 · 숫자만 오름)
//     켜진 체험 불도 없으면 남은 가게(회색 → 빨강)에서
//   · /api/try 를 부를 때마다 counters.qr_visits +1 (try_people 은 [엽니다] 때 routes/lights.mjs 가 +1)
import { buildStoreIndex, activeRows, bump } from '../lib/lights.mjs';
import { runSignal, signalColor, targetOfStore } from '../lib/signal-run.mjs';
import { shiftIso } from '../lib/clock.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const HOLD_MIN = 10;
const COLOR_TTL = 5 * 60 * 1000;
const NOTE = '체험은 초록 · 노랑 가게부터 나눠 드려요';

export default (ctx) => {
  const noDb = (res) => ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 체험을 쓸 수 없어요' });
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const realNow = () => (typeof ctx.realNow === 'function' ? ctx.realNow() : Date.now());

  const pool = () => {
    const idx = buildStoreIndex(ctx);
    return (ctx.buildFile('trial-pool.json')?.pool || []).filter((p) => p && idx.byId.has(String(p.id)));
  };
  // 후보 가게 신호 색(시연 운행일) — 5분 캐시
  function colors() {
    const biz = ctx.bizNow();
    const src = ctx.buildFile('trial-pool.json');
    const c = ctx.cache.get('try:colors');
    if (c && c.biz === biz && c.src === src && Date.now() - c.at < COLOR_TTL) return c.map;
    const idx = buildStoreIndex(ctx);
    const map = new Map();
    for (const p of pool()) {
      const st = idx.raw.get(String(p.id));
      map.set(String(p.id), signalColor(ctx, { st, target: targetOfStore(ctx, st) }) || 'grey');
    }
    ctx.cache.set('try:colors', { biz, src, at: Date.now(), map });
    return map;
  }

  function pick(device, exclude) {
    const db = ctx.db;
    const lit = activeRows(ctx);
    const litStores = new Set(lit.map((r) => r.store).filter(Boolean));
    const nowMs = realNow();
    const held = new Set(db.prepare('SELECT store, until FROM try_holds WHERE device != ?').all(device)
      .filter((h) => Date.parse(h.until) > nowMs).map((h) => h.store));
    const free = pool().filter((p) => !litStores.has(String(p.id)) && !held.has(String(p.id)) && !exclude.has(String(p.id)));
    const col = colors();
    const of = (c) => free.find((p) => col.get(String(p.id)) === c);
    const good = of('green') || of('yellow');
    if (good) return { store: String(good.id), shared: false };
    const trial = lit.filter((r) => r.kind === 'trial' && r.store && !exclude.has(r.store))
      .sort((a, b) => (a.shared_n || 0) - (b.shared_n || 0) || String(a.lit_at).localeCompare(String(b.lit_at)));
    if (trial.length) return { store: trial[0].store, shared: true };
    const rest = of('grey') || of('red') || free[0];
    return rest ? { store: String(rest.id), shared: false } : null;
  }

  function answer(res, device, got, extra = {}) {
    const idx = buildStoreIndex(ctx);
    const line = idx.byId.get(got.store);
    const st = idx.raw.get(got.store);
    let signal = null;
    try { signal = runSignal(ctx, { st, target: targetOfStore(ctx, st) }); } catch (e) { ctx.log(`체험 신호 계산 실패: ${e.message}`); }
    const p = (ctx.buildFile('trial-pool.json')?.pool || []).find((x) => String(x.id) === got.store);
    ctx.sendJson(res, 200, {
      ok: true, store: line, signal, hold_until: shiftIso(ctx.nowIso(), HOLD_MIN), hold_sec: HOLD_MIN * 60,
      shared: !!got.shared, lit: !!extra.lit, until_default: p?.until_default || '23:00', note: NOTE,
    });
  }
  function hold(device, got) {
    const until = ctx.kstIso(new Date(realNow() + HOLD_MIN * 60 * 1000));
    ctx.db.prepare(`INSERT INTO try_holds (device, store, until, shared) VALUES (?, ?, ?, ?)
      ON CONFLICT(device) DO UPDATE SET store = excluded.store, until = excluded.until, shared = excluded.shared`).run(device, got.store, until, got.shared ? 1 : 0);
  }
  // 이 기기가 오늘 켠 체험 불(혼자 = lights.device · 함께 체험 = try_holds.shared 2)
  function myLit(device) {
    const rows = activeRows(ctx);
    const own = rows.find((r) => r.kind === 'trial' && r.device === device);
    if (own) return { store: own.store, shared: false };
    const h = ctx.db.prepare('SELECT store FROM try_holds WHERE device = ? AND shared = 2').get(device);
    if (h && rows.some((r) => r.store === h.store)) return { store: h.store, shared: true };
    return null;
  }

  async function tryNow(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    bump(ctx.db, 'qr_visits');
    const mine = myLit(device);
    if (mine) return answer(res, device, mine, { lit: true });
    const idx = buildStoreIndex(ctx);
    const h = ctx.db.prepare('SELECT * FROM try_holds WHERE device = ?').get(device);
    if (h && idx.byId.has(h.store) && Date.parse(h.until) > realNow()) {
      const row = activeRows(ctx).find((r) => r.store === h.store);
      // 맡은 가게가 그대로 비어 있거나(혼자) · 함께 체험으로 받은 체험 불이 아직 켜져 있으면 그대로
      if ((!row && !h.shared) || (row && row.kind === 'trial' && h.shared)) return answer(res, device, { store: h.store, shared: !!h.shared });
    }
    const got = pick(device, new Set());
    if (!got) return bad(res, '지금은 나눠 드릴 가게가 없어요 · 잠시 뒤 다시 눌러 주세요', 409);
    hold(device, got);
    answer(res, device, got);
  }

  async function swap(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    if (myLit(device)) return bad(res, '이미 불을 켰어요 · 다른 가게로 바꾸려면 먼저 불을 꺼 주세요', 409);
    const h = ctx.db.prepare('SELECT store FROM try_holds WHERE device = ?').get(device);
    const exclude = new Set(h ? [h.store] : []);
    let got = pick(device, exclude);
    if (!got && h) got = pick(device, new Set()); // 바꿀 가게가 없으면 그대로
    if (!got) return bad(res, '지금은 나눠 드릴 가게가 없어요 · 잠시 뒤 다시 눌러 주세요', 409);
    hold(device, got);
    answer(res, device, got);
  }

  return [
    ['POST', /^\/api\/try$/, tryNow],
    ['POST', /^\/api\/try\/swap$/, swap],
  ];
};

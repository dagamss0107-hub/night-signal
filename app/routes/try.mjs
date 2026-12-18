// 밤장사 신호등 · 체험 가게 나눠 주기(A05 · 12/15) — /try 에서 심사위원 · 관객 휴대폰마다 성수 가게 1곳
//   POST /api/try {device}      → {ok, store(가게 줄), signal(/api/signal 꼴), hold_until, hold_sec, shared, lit, until_default, note}
//   POST /api/try/swap {device} → 같은 꼴(지금 받은 가게를 내려놓고 다른 가게) · 이미 불을 켰으면 409
//   · 후보 = data/build/trial-pool.json pool(빼기 가게 없음) · 기기마다 1곳 · 10분 맡김(try_holds · 실제 시각)
//   · 신호는 시연 운행일로 가게마다 매김(18:00 고정값이 있으면 그것 · 5분 캐시) → 초록 → 노랑 순 · 불 켜진 가게 · 남이 맡은 가게는 건너뜀
//   · 초록 · 노랑이 다 떨어지면 체험 불이 켜진 가게 중 함께한 사람이 가장 적은 곳을 함께 체험으로(shared:true · 불은 하나 · 숫자만 오름)
//     켜진 체험 불도 없으면 남은 가게(회색 → 빨강)에서
//   · /api/try 를 부를 때마다 counters.qr_visits +1 (try_people 은 [엽니다] 때 routes/lights.mjs 가 +1)
//   · 12/18 보안 4번: 가게가 다 맡겨져도 409 로 돌려보내지 않고 남이 맡아 둔 가게를 같이 받음(맡김이 먼저 끝나는 가게 · 초록 · 노랑 먼저) — 지어낸 기기로 가게를 바닥내도 체험이 안 막힘
//     맡김 표는 안 끝난 줄만 읽음 · 6시간 넘게 지난 맡김은 지움 · 새 가게 받기는 같은 IP 에서 10분에 300번까지(행사장 와이파이 = 모두 같은 IP 라 넉넉히)
import { buildStoreIndex, activeRows, untilPassed, nextUntil, bump } from '../lib/lights.mjs';
import { runSignal, signalColor, targetOfStore } from '../lib/signal-run.mjs';
import { shiftIso } from '../lib/clock.mjs';
import { limited } from '../lib/limit.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const HOLD_MIN = 10;
const COLOR_TTL = 5 * 60 * 1000;
const NOTE = '체험은 초록 · 노랑 가게부터 나눠 드려요';
export const TRY_LIMIT = { ipNew: 300, keepMs: 6 * 3600000 };   // 같은 IP 새 가게 받기 / 10분 · 지난 맡김을 지우는 때

export default (ctx) => {
  const noDb = (res) => ctx.sendJson(res, 503, { error: '지금 서버 기록을 열지 못했어요 · 잠시 뒤 다시 해 주세요' });
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const realNow = () => (typeof ctx.realNow === 'function' ? ctx.realNow() : Date.now());
  if (ctx.db) { try { ctx.db.exec('CREATE INDEX IF NOT EXISTS try_holds_until ON try_holds (until)'); } catch { /* 표가 아직 없으면 다음에 */ } }
  // 오래 지난 맡김 지우기(1분에 한 번 · 함께 체험 표시(shared 2)는 그 밤 동안 둠)
  function purge() {
    const c = ctx.cache.get('try:purge') || 0;
    if (realNow() - c < 60000) return;
    ctx.cache.set('try:purge', realNow());
    try { ctx.db.prepare('DELETE FROM try_holds WHERE until < ? AND shared != 2').run(ctx.kstIso(new Date(realNow() - TRY_LIMIT.keepMs))); } catch { /* 다음에 */ }
  }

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
    const holds = db.prepare('SELECT store, until FROM try_holds WHERE device != ? AND until > ?').all(device, ctx.kstIso(new Date(nowMs)));   // 안 끝난 맡김만
    const held = new Set(holds.map((h) => h.store));
    const free = pool().filter((p) => !litStores.has(String(p.id)) && !held.has(String(p.id)) && !exclude.has(String(p.id)));
    const col = colors();
    const of = (c) => free.find((p) => col.get(String(p.id)) === c);
    const good = of('green') || of('yellow');
    if (good) return { store: String(good.id), shared: false };
    const trial = lit.filter((r) => r.kind === 'trial' && r.store && !exclude.has(r.store))
      .sort((a, b) => (a.shared_n || 0) - (b.shared_n || 0) || String(a.lit_at).localeCompare(String(b.lit_at)));
    if (trial.length) return { store: trial[0].store, shared: true };
    const rest = of('grey') || of('red') || free[0];
    if (rest) return { store: String(rest.id), shared: false };
    // 가게가 다 맡겨짐 → 남이 맡아 둔 가게를 같이 받음(초록 · 노랑 먼저 · 맡김이 먼저 끝나는 가게부터) — 둘 중 먼저 켠 쪽이 불 · 다음은 함께 체험
    //   한 가게에 몰리지 않게: 맡은 사람이 가장 적은 가게 → 맡김이 먼저 끝나는 가게 순
    const until = new Map();
    const heldN = new Map();
    for (const h of holds) { const u = until.get(h.store); if (!u || h.until < u) until.set(h.store, h.until); heldN.set(h.store, (heldN.get(h.store) || 0) + 1); }
    const rank = { green: 0, yellow: 1, grey: 2, red: 3 };
    const again = pool().filter((p) => held.has(String(p.id)) && !litStores.has(String(p.id)) && !exclude.has(String(p.id)))
      .sort((a, b) => (rank[col.get(String(a.id))] ?? 2) - (rank[col.get(String(b.id))] ?? 2) || (heldN.get(String(a.id)) || 0) - (heldN.get(String(b.id)) || 0)
        || String(until.get(String(a.id))).localeCompare(String(until.get(String(b.id)))));
    return again[0] ? { store: String(again[0].id), shared: false } : null;
  }

  function answer(res, device, got, extra = {}) {
    const idx = buildStoreIndex(ctx);
    const line = idx.byId.get(got.store);
    const st = idx.raw.get(got.store);
    let signal = null;
    try { signal = runSignal(ctx, { st, target: targetOfStore(ctx, st) }); } catch (e) { ctx.log(`체험 신호 계산 실패: ${e.message}`); }
    const p = (ctx.buildFile('trial-pool.json')?.pool || []).find((x) => String(x.id) === got.store);
    // 몇 시까지 = 이미 켜진 불이면 그 불의 시각 · 아니면 가게 기본 시각 · 그 시각이 지났으면 다음 시각([엽니다]를 누른 뒤와 같은 시각)
    const clk = ctx.clock ? ctx.clock.now() : new Date();
    const base = p?.until_default || '23:00';
    const until = activeRows(ctx).find((r) => r.store === got.store)?.until_hm || (untilPassed(base, clk) ? nextUntil(clk) : base);
    ctx.sendJson(res, 200, {
      ok: true, store: line, signal, hold_until: shiftIso(ctx.nowIso(), HOLD_MIN), hold_sec: HOLD_MIN * 60,
      shared: !!got.shared, lit: !!extra.lit, until_default: until, note: NOTE,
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
    if (limited(ctx, res, req, 'try-new', TRY_LIMIT.ipNew)) return;
    purge();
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
    if (limited(ctx, res, req, 'try-new', TRY_LIMIT.ipNew)) return;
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

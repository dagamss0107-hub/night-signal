// 밤장사 신호등 · 사장님 기록 API(A07 · 12/15) — 등록 · 이어 쓰기 · 쉬어요 · 미션 수 간이판(A10 에서 MM8 mission.mjs 로)
//   POST /api/owner/profile {device, store, close, staff, wage, util, ingredient, tables, per_table, daily[, area]}
//        → {ok:true, owner:{device, store, area, resume_code, verified}, store(가게 줄), mission, created}
//        · 가게(store)가 없으면 골목(area|target)만으로도 저장(목록에 없는 가게) · 빼기(ex) 가게 403 · 모르는 가게 404
//        · 이어 쓰기 번호 6자리(겹치면 다시 뽑음 · 한 번 정하면 안 바뀜)
//        · 그 가게에 이미 확인된(verified) 다른 사장님이 있으면 새 줄은 verified 0(운영이 /api/ops/verify 로 풀어 줌) · 없으면 1
//   GET  /api/owner?device=        → {ok, owner, store, mission:{firstN, weekNights, star}, tonight:{decided:'open|rest|null', signal, until}} · 없으면 404
//   POST /api/owner/link {code, device} → {ok, owner, store} — 6자리 번호의 사장님 기록을 이 기기로 옮김(정한 밤 · 오늘 불도 같이)
//   POST /api/owner/forget {device}     → {ok} — 사장님 기록 · 정한 밤 · 알림 구독을 지우고 오늘 켠 불을 끔
//   POST /api/owner/rest {device}       → {ok, mission, line, signal} — 오늘 밤 '쉬어요'(nights rest + 신호 색) · 오늘 켠 불이 있으면 끔
import crypto from 'node:crypto';
import { buildStoreIndex, mission, bustLights } from '../lib/lights.mjs';
import { runSignal, targetOfStore } from '../lib/signal-run.mjs';
import { restLine } from '../lib/reasons.mjs';

const DEVICE_RE = /^[A-Za-z0-9]{22}$/;
const TABLES = ['none', '0~1', '2~3', '4~5', '6+'];

export default (ctx) => {
  const noDb = (res) => ctx.sendJson(res, 503, { error: '앱 DB 를 못 열어 사장님 기록을 쓸 수 없어요' });
  const bad = (res, msg, status = 400) => ctx.sendJson(res, status, { error: msg });
  const getOwner = (device) => ctx.db.prepare('SELECT * FROM owners WHERE device = ?').get(device) || null;
  const ownerView = (o) => ({ device: o.device, store: o.store ?? null, area: o.area ?? null, resume_code: o.resume_code, verified: !!o.verified });
  const intIn = (v, lo, hi) => {
    const n = ctx.num(v);
    return n == null ? null : Math.min(hi, Math.max(lo, Math.round(n)));
  };
  function newCode() {
    for (let i = 0; i < 50; i++) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      if (!ctx.db.prepare('SELECT 1 AS x FROM owners WHERE resume_code = ?').get(code)) return code;
    }
    throw new Error('이어 쓰기 번호를 못 만들었어요');
  }
  const tonight = (device) => {
    const biz = ctx.bizNow();
    const n = ctx.db.prepare('SELECT decision, signal FROM nights WHERE device = ? AND biz_date = ?').get(device, biz);
    const l = ctx.db.prepare("SELECT until_hm FROM lights WHERE device = ? AND biz_date = ? AND canceled_at IS NULL AND kind = 'real' ORDER BY lit_at DESC").get(device, biz);
    return { decided: n?.decision ?? null, signal: n?.signal ?? null, until: l?.until_hm ?? null };
  };
  // 사장님 가게의 오늘 신호(고정값이 있으면 그것) — 못 내면 null
  function ownerSignal(o) {
    try {
      const idx = buildStoreIndex(ctx);
      const st = o.store ? idx.raw.get(String(o.store)) || null : null;
      const target = targetOfStore(ctx, st) || (o.area ? ctx.findTarget(o.area) : null);
      if (!target) return null;
      return runSignal(ctx, { st, target, ownerRow: o });
    } catch (e) { ctx.log(`사장님 신호 계산 실패: ${e.message}`); return null; }
  }

  async function profile(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 4096);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const idx = buildStoreIndex(ctx);
    let line = null;
    let area = null;
    if (b.store != null && b.store !== '') {
      const id = String(b.store);
      const raw = idx.raw.get(id);
      if (!raw) return bad(res, `모르는 가게: ${ctx.clean(id, 30)}`, 404);
      if (raw.ex) return bad(res, '이 가게는 밤장사 신호등에 올리지 않는 업종이에요', 403);
      line = idx.byId.get(id) || null;
      if (!line) return bad(res, '대상 골목 밖 가게예요', 404);
      area = line.area;
    } else {
      const t = ctx.findTarget(ctx.targetKey(null, b));
      if (!t) return bad(res, '가게(store) 또는 골목(area)이 필요해요');
      area = t.key;
    }
    let ing = ctx.num(b.ingredient);
    if (ing != null) { if (ing > 1) ing /= 100; ing = Math.min(0.95, Math.max(0, ing)); }
    const tables = TABLES.includes(b.tables) && b.tables !== 'none' ? b.tables : null;
    const v = {
      close_h: intIn(b.close ?? b.close_h, 0, 29), staff: intIn(b.staff, 0, 30), wage: intIn(b.wage, 0, 500000), util: intIn(b.util, 0, 5000000),
      ingredient: ing, tables_band: tables, per_table: tables ? intIn(b.per_table, 0, 5000000) : null,
      daily: b.daily == null ? null : (b.daily === true || b.daily === 1 || b.daily === '1' ? 1 : 0),
    };
    const now = ctx.kstIso();
    const had = getOwner(device);
    // 같은 가게에 이미 확인된 다른 사장님이 있으면 확인 대기
    const other = line ? ctx.db.prepare('SELECT 1 AS x FROM owners WHERE store = ? AND device != ? AND verified = 1').get(line.id, device) : null;
    const sameStore = had && (had.store ?? null) === (line?.id ?? null);
    const verified = sameStore ? (had.verified ? 1 : 0) : (other ? 0 : 1);
    if (had) {
      ctx.db.prepare(`UPDATE owners SET store = ?, area = ?, ind = ?, close_h = ?, staff = ?, wage = ?, util = ?, ingredient = ?,
        tables_band = ?, per_table = ?, daily = COALESCE(?, daily), verified = ?, updated_at = ? WHERE device = ?`)
        .run(line?.id ?? null, area, line?.ind ?? null, v.close_h, v.staff, v.wage, v.util, v.ingredient, v.tables_band, v.per_table, v.daily, verified, now, device);
    } else {
      ctx.db.prepare(`INSERT INTO owners (device, store, area, ind, close_h, staff, wage, util, ingredient, tables_band, per_table, daily,
        resume_code, verified, demo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(device, line?.id ?? null, area, line?.ind ?? null, v.close_h, v.staff, v.wage, v.util, v.ingredient, v.tables_band, v.per_table, v.daily ?? 0,
          newCode(), verified, ctx.clock?.on ? 1 : 0, now, now);
    }
    const o = getOwner(device);
    ctx.log(`사장님 ${had ? '고침' : '등록'} ${device.slice(0, 6)} · ${area}${line ? '' : ' · 가게 번호 없음'}${verified ? '' : ' · 확인 대기'}`);
    ctx.sendJson(res, had ? 200 : 201, { ok: true, owner: ownerView(o), store: line, mission: mission(ctx, device, o.store), created: !had });
  }

  async function ownerGet(req, res, q) {
    if (!ctx.db) return noDb(res);
    const device = q.get('device') || '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const line = o.store ? buildStoreIndex(ctx).byId.get(String(o.store)) || null : null;
    ctx.sendJson(res, 200, {
      ok: true, owner: ownerView(o), store: line,
      profile: { close: o.close_h, staff: o.staff, wage: o.wage, util: o.util, ingredient: o.ingredient, tables: o.tables_band, per_table: o.per_table, daily: !!o.daily },
      mission: mission(ctx, device, o.store), tonight: tonight(device), business_date: ctx.bizNow(), now: ctx.nowIso(),
    });
  }

  async function link(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    const code = String(b.code ?? '').trim();
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    if (!/^\d{6}$/.test(code)) return bad(res, '이어 쓰기 번호 6자리를 넣어 주세요');
    const from = ctx.db.prepare('SELECT * FROM owners WHERE resume_code = ?').get(code);
    if (!from) return bad(res, '그 번호의 사장님 기록이 없어요', 404);
    if (from.device !== device) {
      const db = ctx.db;
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM owners WHERE device = ?').run(device);
        db.prepare('DELETE FROM nights WHERE device = ?').run(device);
        db.prepare('UPDATE owners SET device = ?, updated_at = ? WHERE device = ?').run(device, ctx.kstIso(), from.device);
        db.prepare('UPDATE nights SET device = ? WHERE device = ?').run(device, from.device);
        db.prepare('UPDATE lights SET device = ? WHERE device = ?').run(device, from.device);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      bustLights(ctx);
      ctx.log(`사장님 기기 옮김 ${from.device.slice(0, 6)} → ${device.slice(0, 6)}`);
    }
    const o = getOwner(device);
    const line = o.store ? buildStoreIndex(ctx).byId.get(String(o.store)) || null : null;
    ctx.sendJson(res, 200, {
      ok: true, owner: ownerView(o), store: line,
      profile: { close: o.close_h, staff: o.staff, wage: o.wage, util: o.util, ingredient: o.ingredient, tables: o.tables_band, per_table: o.per_table, daily: !!o.daily },
      mission: mission(ctx, device, o.store), tonight: tonight(device),
    });
  }

  function cancelTonight(device, store) {
    const biz = ctx.bizNow();
    const r = ctx.db.prepare(`UPDATE lights SET canceled_at = ? WHERE biz_date = ? AND canceled_at IS NULL AND kind = 'real'
      AND (device = ? OR (? IS NOT NULL AND store = ?))`).run(ctx.nowIso(), biz, device, store ?? null, store ?? null);
    if (Number(r.changes)) bustLights(ctx);
    return Number(r.changes);
  }

  async function forget(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (o) cancelTonight(device, o.store);
    const n = Number(ctx.db.prepare('DELETE FROM owners WHERE device = ?').run(device).changes);
    ctx.db.prepare('DELETE FROM nights WHERE device = ?').run(device);
    ctx.db.prepare('DELETE FROM push_subs WHERE device = ?').run(device);
    ctx.db.prepare('DELETE FROM lasttrain_alerts WHERE device = ?').run(device);
    if (n) ctx.log(`사장님 기록 지움 ${device.slice(0, 6)}`);
    ctx.sendJson(res, 200, { ok: true, removed: n });
  }

  async function rest(req, res) {
    if (!ctx.db) return noDb(res);
    const b = await ctx.readBody(req, 2048);
    const device = typeof b.device === 'string' ? b.device : '';
    if (!DEVICE_RE.test(device)) return bad(res, '기기 열쇠(device · 22자)가 필요해요');
    const o = getOwner(device);
    if (!o) return bad(res, '등록한 사장님 기기가 아니에요(가게 등록 먼저)', 404);
    const sig = ownerSignal(o);
    const biz = ctx.bizNow();
    ctx.db.prepare(`INSERT INTO nights (device, biz_date, decision, signal, at) VALUES (?, ?, 'rest', ?, ?)
      ON CONFLICT(device, biz_date) DO UPDATE SET decision = 'rest', signal = excluded.signal, at = excluded.at`)
      .run(device, biz, sig?.signal ?? null, ctx.nowIso());
    const off = cancelTonight(device, o.store);
    const m = mission(ctx, device, o.store);
    ctx.sendJson(res, 200, {
      ok: true, mission: m, signal: sig?.signal ?? null, lights_off: off,
      line: `${restLine({ close_h: o.close_h ?? sig?.close_h ?? 22, signal: sig?.signal })}(이번 주 ${m.weekNights}밤)`,
    });
  }

  return [
    ['POST', /^\/api\/owner\/profile$/, profile],
    ['GET', /^\/api\/owner$/, ownerGet],
    ['POST', /^\/api\/owner\/link$/, link],
    ['POST', /^\/api\/owner\/forget$/, forget],
    ['POST', /^\/api\/owner\/rest$/, rest],
  ];
};
